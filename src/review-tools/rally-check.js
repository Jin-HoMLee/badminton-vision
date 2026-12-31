(function (root) {
  "use strict";

  // Review prompts, not detection thresholds. One second catches a nearby stroke
  // but can include a practice swing. Twelve seconds also catches ordinary pauses
  // between points; shorter gaps without an edge hit deliberately stay quiet.
  const EDGE_MS = 1000;
  const GAP_MS = 12000;
  const id = value => typeof value === "string" && value.trim().length > 0;
  const range = ({ startMs, endMs }) => ({ startMs, endMs });
  const valid = value => value && Number.isSafeInteger(value.startMs) && Number.isSafeInteger(value.endMs) &&
    value.startMs >= 0 && value.startMs < value.endMs;
  const within = (value, outer) => valid(value) && value.startMs >= outer.startMs && value.endMs <= outer.endMs;
  const byTime = (a, b) => a.atMs - b.atMs;

  // The host supplies saved effective (not preview) bounds for all active rallies,
  // including pending ones. shots and pendingHits are disjoint saved event lists.
  function inspect(snapshot) {
    if (!snapshot) return null;
    const { videoKey, reviewId, version, window, rallies, shots, pendingHits, breaks = [] } = snapshot;
    if (!id(videoKey) || !id(reviewId) || typeof version !== "string" || !valid(window) ||
        ![rallies, shots, pendingHits, breaks].every(Array.isArray)) return null;
    const rows = rallies.slice().sort((a, b) => a?.startMs - b?.startMs);
    const ids = new Set();
    for (const [i, row] of rows.entries()) {
      if (!within(row, window) || !id(row.id) || ids.has(row.id) || rows[i - 1]?.endMs > row.startMs) return null;
      ids.add(row.id);
    }
    const events = new Set();
    const hits = [];
    for (const hit of [...shots, ...pendingHits]) {
      if (!id(hit?.eventId)) continue;
      if (events.has(hit.eventId)) return null;
      events.add(hit.eventId);
      if (!Number.isSafeInteger(hit.atMs) ||
          hit.atMs < window.startMs || hit.atMs >= window.endMs) continue;
      if (hit.rallyId == null) hits.push({ eventId: hit.eventId, atMs: hit.atMs, label: hit.label || "Unlabelled hit" });
    }
    hits.sort(byTime);
    const checks = [];
    let cursor = 0;
    // As in BVAnalysis.groupLabels, a shared endpoint belongs to the later row.
    for (let i = 0; i <= rows.length; i++) {
      const left = rows[i - 1], right = rows[i];
      const startMs = left?.endMs ?? window.startMs, endMs = right?.startMs ?? window.endMs;
      const nearby = [], before = [], after = [];
      while (cursor < hits.length && hits[cursor].atMs < endMs) {
        const hit = hits[cursor++];
        if (hit.atMs < startMs) continue;
        nearby.push(hit);
        const toStart = endMs - hit.atMs, fromEnd = hit.atMs - startMs;
        // Attribute a hit only once in a short gap. A serve is never evidence
        // that the previous point's finish was cut off.
        const serve = hit.label === "Serve";
        if (right && toStart <= EDGE_MS && (serve || !left || toStart <= fromEnd)) before.push(hit);
        else if (left && !serve && fromEnd <= EDGE_MS) after.push(hit);
      }
      function edge(row, kind, evidence) {
        if (!evidence.length) return;
        checks.push({ kind, rallyId: row.id, saved: range(row), hits: evidence });
      }
      edge(left, "end", after);
      if (left && right && endMs - startMs >= GAP_MS) {
        const gap = { videoKey, reviewId, leftId: left.id, rightId: right.id, startMs, endMs };
        if (!breaks.some(mark => Object.keys(gap).every(key => mark?.[key] === gap[key]))) {
          checks.push({ kind: "gap", gap, hits: nearby });
        }
      }
      edge(right, "start", before);
    }
    return checks;
  }

  // Keep the ticket from preview start through save. The serialized editor writer
  // still has to compare its version and evidence at commit, not just at click.
  function ticketFor(snapshot, check) {
    const { videoKey, reviewId, version } = snapshot;
    return { videoKey, reviewId, version, check };
  }

  function request(snapshot, ticket, type, bounds, fields) {
    if (!snapshot || !ticket || snapshot.videoKey !== ticket.videoKey || snapshot.reviewId !== ticket.reviewId || snapshot.version !== ticket.version) return null;
    const expected = JSON.stringify(ticket.check);
    const check = inspect(snapshot)?.find(item => JSON.stringify(item) === expected);
    if (!check) return null;
    const action = { type, ...ticketFor(snapshot, check) };
    if (type === "select") return action;
    if (check.kind === "gap") {
      if (type === "markBreak") return action;
      if (type !== "addPending" || !within(bounds, check.gap)) return null;
      return { ...action, bounds: range(bounds), status: "pending" };
    }
    if (type === "preview") return action;
    if (!["adjust", "save"].includes(type) || !within(bounds, snapshot.window)) return null;
    if (snapshot.rallies.some(row => row.id !== check.rallyId && row.startMs < bounds.endMs && bounds.startMs < row.endMs)) return null;
    if (type === "save") {
      if (bounds.startMs === check.saved.startMs && bounds.endMs === check.saved.endMs) return null;
      if (!fields) return null;
      const { comment, verifier, verifiedAt } = fields;
      action.evidence = { comment, verifier, verifiedAt };
      if (root.BVRallyLabeler.missingMetadataFields(action.evidence).length) return null;
    }
    return { ...action, bounds: range(bounds), recheckOpening: true, recheckResult: true };
  }

  // The host retains the exact accepted preview action as activePreview(). A
  // separate hit save can change the version without replacing this draft. Only
  // discarding that same draft may bypass the saved evidence and version guard.
  function timeline(ticket, actions) {
    let closed = false;
    function send(type, bounds, fields) {
      if (closed || actions.activePreview() !== ticket) return false;
      const current = actions.current();
      if (current?.videoKey !== ticket.videoKey || current.reviewId !== ticket.reviewId) return false;
      const action = type === "cancel" ? { type, ...ticketFor(ticket, ticket.check) } : request(current, ticket, type, bounds, fields);
      if (!action || actions.dispatch(action) === false) return false;
      if (type === "cancel" || type === "save") closed = true;
      return true;
    }
    return {
      adjust: bounds => send("adjust", bounds),
      nudge(bounds, edge, deltaMs) {
        if (!valid(bounds) || !["start", "end"].includes(edge) || ![-100, 100].includes(deltaMs)) return false;
        const key = edge + "Ms";
        return send("adjust", { ...bounds, [key]: bounds[key] + deltaMs });
      },
      cancel: () => send("cancel"),
      save: (bounds, fields) => send("save", bounds, fields)
    };
  }

  // History is match-scoped rather than warning-scoped: saving can remove the
  // selected warning. Bind the editor toolbar to the new snapshot after each edit.
  function history(snapshot, actions) {
    const { videoKey, reviewId, version } = snapshot;
    function send(type) {
      const current = actions.current();
      if (!current || current.videoKey !== videoKey || current.reviewId !== reviewId || current.version !== version) return false;
      return actions.dispatch({ type, videoKey, reviewId, version }) !== false;
    }
    return { undo: () => send("undo"), redo: () => send("redo") };
  }

  function clock(ms) {
    return root.BVRallyLabeler.formatSeconds(ms / 1000).replace(/0{1,2}$/, "");
  }

  // actions.current reads the latest saved snapshot. actions.dispatch selects
  // without seeking or opens the existing timeline with the ticket above. Its
  // drag, keyboard and 0.1 s controls pass proposed bounds through request;
  // cancel, undo and redo remain available there even after a warning disappears.
  function render(snapshot, actions) {
    const ui = root.BVUI;
    const checks = inspect(snapshot);
    const panel = ui.el("section", { className: "bv-rally-check", "aria-label": "Rally check" });
    const status = ui.el("div", { role: "status" });
    if (!checks?.length) {
      status.textContent = checks ? "No cuts or gaps flagged." : "Check rally times and shot records on the timeline.";
      panel.appendChild(status);
      return panel;
    }
    const key = check => JSON.stringify(check.gap ?? [check.rallyId, check.kind]);
    const select = ui.el("select", { className: "bv-field", "aria-label": "Timing to check" }, checks.map(check => {
      const row = snapshot.rallies.find(item => item.id === check.rallyId);
      const title = row ? `Rally ${row.number ?? row.id} ${check.kind}` : `${(check.gap.endMs - check.gap.startMs) / 1000} s gap`;
      return ui.el("option", { value: key(check) }, [title + " at " + clock(row ? row[check.kind + "Ms"] : check.gap.startMs)]);
    }));
    const body = ui.el("div", { className: "bv-check-body" });
    let selected;
    function show(check, navigate) {
      const ticket = ticketFor(snapshot, check);
      function send(type, bounds) {
        const action = request(actions.current(), ticket, type, bounds);
        if (!action) {
          status.textContent = "Timing or shots changed. Reopen Rally check.";
          return false;
        }
        status.textContent = "";
        if (type === "select") action.selectedCheckKey = key(check);
        return actions.dispatch(action, type === "preview" ? timeline(action, actions) : undefined) !== false;
      }
      if (navigate && !send("select")) {
        select.value = key(selected);
        return;
      }
      selected = check;
      const { gap, saved, hits, kind } = check;
      const span = gap || saved;
      const title = gap ? "Break or missing rally?" : kind === "end" ? "Finish cut short?" :
        hits.some(hit => hit.label === "Serve") ? "Serve cut off?" : "Start cut short?";
      const controls = ui.el("div", { className: "bv-check-actions" });
      function button(label, icon, type, bounds, variant) {
        controls.appendChild(ui.button(label, { icon, size: "sm", variant, onClick: () => send(type, bounds) }));
      }
      if (gap) {
        button("Show on timeline", "clock", "select", null, "primary");
        button("Mark break", "pause", "markBreak");
        button("Add pending rally", "plus", "addPending", gap);
      } else button("Preview timing", "clock", "preview", null, "primary");
      const describe = hit => `${hit.label} at ${clock(hit.atMs)}`;
      const list = ui.el("div", {}, [hits.slice(0, 3).map(describe).join(", ") || "No saved hits in this gap."]);
      if (hits.length > 3) {
        list.appendChild(ui.el("details", {}, [
          ui.el("summary", {}, [`Show ${hits.length - 3} more`]),
          ui.el("div", {}, [hits.slice(3).map(describe).join(", ")])
        ]));
      }
      body.replaceChildren(ui.el("strong", {}, [title]),
        ui.el("div", {}, [(gap ? "Gap " : "Saved cut ") + clock(span.startMs) + "–" + clock(span.endMs)]),
        list, controls);
    }
    select.addEventListener("change", () => show(checks[select.selectedIndex], true));
    const initial = checks.find(item => key(item) === snapshot.selectedCheckKey) || checks[0];
    select.value = key(initial);
    show(initial, false);
    panel.append(ui.el("label", {}, ["Timing to check", select]), body, status);
    return panel;
  }

  root.BVRallyCheck = { inspect, ticketFor, request, timeline, history, render };
})(globalThis);
