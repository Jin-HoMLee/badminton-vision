(function (root) {
  "use strict";

  const calls = { unsure: "Not sure", unforced: "Unforced", forced: "Forced" };
  const known = value => typeof value === "string" && value.trim() !== "";
  const side = value => value === "A" || value === "B";
  const matches = (saved, current) => saved && Object.keys(current).every(key => saved[key] === current[key]);

  // The host normalizes reviewed intervals and current score rows. Review identity
  // changes on replacement, not on each edit to a private annotation.
  function identity(snapshot, rally) {
    const { videoKey, reviewId } = snapshot;
    const { id: rallyId, startMs, endMs, result } = rally;
    return { videoKey, reviewId, rallyId, startMs, endMs, result };
  }

  function reference({ eventId, timeMs, side, hitter, label }) {
    return { eventId, timeMs, side, hitter, label };
  }

  function evidence(rally) {
    const shots = rally.shots || [];
    const seen = new Set(), ambiguous = new Set();
    // Pending contacts can make a timestamp ambiguous but cannot supply a label.
    for (const shot of shots.concat(rally.pendingHits || [])) {
      for (const key of [shot.eventId, shot.timeMs]) {
        if (seen.has(key)) ambiguous.add(key);
        seen.add(key);
      }
    }
    // Hitter codes are canonical across changes of ends; display names are not identities.
    return shots.map((shot, i) => ({ ...reference(shot), number: i + 1, valid: shot.valid }))
      .filter(s => s.valid === true && known(s.eventId) && !ambiguous.has(s.eventId) &&
        Number.isSafeInteger(s.timeMs) && !ambiguous.has(s.timeMs) && s.timeMs >= rally.startMs &&
        s.timeMs < rally.endMs && side(s.side) && known(s.hitter) &&
        s.hitter === root.BVAnalysis.hitter({ player: s.hitter }) && s.hitter[0] === s.side &&
        root.BVAnalysis.families.includes(s.label));
  }

  function inspect(snapshot, rally) {
    const key = identity(snapshot, rally);
    const saved = rally.annotations?.error;
    const eligible = [key.videoKey, key.reviewId, key.rallyId].every(known) &&
      Number.isSafeInteger(key.startMs) && key.startMs >= 0 && Number.isSafeInteger(key.endMs) &&
      key.endMs > key.startMs && rally.reviewed === true && rally.scoreValid === true && side(key.result);
    const canClear = eligible && Boolean(matches(saved, { videoKey: key.videoKey, reviewId: key.reviewId, rallyId: key.rallyId }));
    const shots = eligible ? evidence(rally) : [];
    const choices = shots.filter(s => s.side !== key.result);
    const miss = matches(saved, key) ? choices.find(s => matches(saved.miss, reference(s))) : undefined;
    const call = miss && Object.hasOwn(calls, saved.call) ? saved.call : null;
    const opponents = miss && call === "forced" ? shots.filter(s =>
      s.side === key.result && s.hitter.length === miss.hitter.length && s.timeMs < miss.timeMs) : [];
    const pressure = opponents.find(s => matches(saved.pressure, reference(s)));
    const stale = Boolean(saved && (!miss || (saved.pressure && !pressure) || (saved.call != null && !call)));
    return { key, eligible, canClear, choices, miss, call, opponents, pressure, stale };
  }

  function select(snapshot) {
    const counts = { forced: 0, unforced: 0, unsure: 0, unreviewed: 0 };
    const rows = snapshot.rallies.map(rally => inspect(snapshot, rally));
    for (const row of rows) {
      if (row.miss) counts[row.call || "unreviewed"]++;
    }
    const index = rows.findIndex(row => row.key.rallyId === snapshot.rallyId);
    const next = rows.slice(index + 1).concat(rows.slice(0, Math.max(0, index)))
      .find(row => row.miss && !row.call);
    return { current: rows[index], counts, next: next?.key };
  }

  // The host checks snapshot version and evidence before applying a proposal.
  // Undefined rejects the edit; null removes just the error annotation, never a shot or the point result.
  function edit(snapshot, change) {
    const rally = snapshot.rallies.find(r => r.id === snapshot.rallyId);
    if (!rally) return;
    const row = inspect(snapshot, rally);
    if (!row.eligible) return;
    if (change.type === "clear") return row.canClear ? null : undefined;
    if (change.type === "miss") {
      const shot = row.choices.find(s => s.eventId === change.eventId);
      if (shot) return { ...row.key, miss: reference(shot), call: null, pressure: null };
      return;
    }
    if (!row.miss) return;
    const note = { ...row.key, miss: reference(row.miss), call: row.call, pressure: null };
    if (change.type === "call" && Object.hasOwn(calls, change.call)) {
      return { ...note, call: change.call, pressure: change.call === "forced" && row.pressure ? reference(row.pressure) : null };
    }
    if (change.type === "pressure" && row.call === "forced") {
      if (change.eventId === null) return note;
      const shot = row.opponents.find(s => s.eventId === change.eventId);
      if (shot) return { ...note, pressure: reference(shot) };
    }
  }

  function describe(shot) {
    const ms = shot.timeMs;
    const minutes = String(Math.floor(ms / 60000)).padStart(2, "0");
    const seconds = ((ms % 60000) / 1000).toFixed(3).padStart(6, "0");
    return `Shot ${shot.number}  ${shot.hitter} ${shot.label}  ${minutes}:${seconds}`;
  }

  function render(snapshot, actions) {
    const { el, button } = root.BVUI;
    const { current: row, counts, next } = select(snapshot);
    const group = (...children) => el("div", { className: "bv-errors-row" }, children);
    const view = el("section", { className: "bv-errors", "aria-label": "Errors" });
    const save = change => {
      const value = edit(snapshot, change);
      if (value !== undefined) actions.setError(row.key, value);
    };
    const rally = snapshot.rallies.find(r => r.id === snapshot.rallyId);
    if (row?.stale) view.append(el("strong", { role: "status" }, "The rally or its shots changed. Check the miss and pressure shot again."));
    if (!row?.eligible) {
      view.append("Choose a reviewed rally with a confirmed winner.");
    } else {
      view.append(group(el("strong", {}, `Rally ${rally.number}`), `Side ${row.key.result} won`));
      if (row.canClear && !row.miss) {
        view.append(button("Remove miss", { variant: "ghost", onClick: () => save({ type: "clear" }) }));
      }
      if (!row.choices.length) view.append("No confirmed shot to mark as a miss.");
      else {
        const picker = el("select", { "aria-label": "Which shot was missed?", onChange: event => {
          const eventId = event.target.value;
          save(eventId ? { type: "miss", eventId } : { type: "clear" });
        } }, [el("option", { value: "" }, row.miss ? "Remove miss" : "Mark a miss…"),
          ...row.choices.map(s => el("option", { value: s.eventId, selected: s === row.miss }, describe(s)))]);
        view.append(el("label", {}, ["Which shot was missed?", picker]));
      }
      if (row.miss) {
        view.append(group(...Object.entries(calls).map(([call, label]) => button(label, {
          pressed: call === row.call, onClick: () => save({ type: "call", call })
        }))));
        if (row.call === "forced") {
          view.append(row.opponents.length ? "Pressure shot (optional)" : "No earlier opponent shot confirmed.");
          if (row.opponents.length > 3) {
            view.append(el("select", { "aria-label": "Pressure shot", onChange: event =>
              save({ type: "pressure", eventId: event.target.value || null })
            }, [el("option", { value: "" }, row.pressure ? "Remove pressure shot" : "Choose a shot…"),
              ...row.opponents.map(s => el("option", { value: s.eventId, selected: s === row.pressure }, describe(s)))]));
          } else {
            for (const shot of row.opponents) {
              const linked = shot === row.pressure;
              view.append(button(describe(shot), { icon: shot.label, pressed: linked,
                onClick: () => save({ type: "pressure", eventId: linked ? null : shot.eventId }) }));
            }
          }
          if (row.pressure) view.append(button("Select pressure shot", { icon: "crosshair", variant: "ghost",
            onClick: () => actions.selectShot(row.key, row.pressure.eventId) }));
        }
      }
    }
    const totals = group(...Object.entries({ ...calls, unreviewed: "Not reviewed" }).map(([key, label]) =>
      el("span", {}, [label + " ", el("b", {}, counts[key])])));
    totals.setAttribute("role", "status");
    view.append(totals, group(
      next && button("Next unreviewed miss", { iconRight: "arrow-right", variant: "primary", onClick: () => actions.selectRally(next) }),
      snapshot.canUndoError && button("Undo", { icon: "undo", onClick: () => actions.undoError() })
    ));
    return view;
  }

  root.BVReviewErrors = { select, edit, render };
})(globalThis);
