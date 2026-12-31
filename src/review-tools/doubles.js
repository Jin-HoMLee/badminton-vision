(function (root) {
  "use strict";

  const roles = { partner: "Partner", server: "Server", unknown: "Unknown hitter" };
  const formations = { "front-back": "Front and back", "side-by-side": "Side by side", unsure: "Not sure" };

  function teammate(id) {
    return typeof id === "string" && /^[AB][12]$/.test(id) ? id[0] + (id[1] === "1" ? "2" : "1") : null;
  }

  // Openings owns filters and results. Its excluded unknown hitters can be
  // supplied separately because they cannot normally pass opening confirmation.
  function split(snapshot) {
    const groups = { partner: [], server: [], unknown: [] };
    function add(row, excluded) {
      if (row.format !== "Doubles") return;
      const server = row.shots[0]?.player;
      const hitter = row.shots[2]?.player;
      let role = "unknown";
      if (!excluded && teammate(server) && server[0] === row.side) {
        if (hitter === server) role = "server";
        if (hitter === teammate(server)) role = "partner";
      }
      groups[role].push(row);
    }
    snapshot.eligibleOpenings.forEach(row => add(row, false));
    (snapshot.unknownHitters || []).forEach(row => add(row, true));
    return Object.entries(groups).filter(([, rows]) => rows.length).map(([role, rows]) => ({
      role, rows, wins: role === "unknown" ? null : rows.filter(row => row.servingWon).length
    }));
  }

  // A new save version guards writes, not reads: unrelated saves must not
  // orphan notes. Compare the effective interval and opening instead of its number.
  function reference(snapshot, row) {
    const shots = row.shots.slice(0, 3);
    if (shots.length !== 3 || new Set(shots.map(s => s.id)).size !== 3 || shots.some(s => !s.id)) return null;
    return { videoKey: snapshot.videoKey, reviewId: snapshot.reviewId, rallyId: row.rallyId,
      startMs: row.startMs, endMs: row.endMs,
      opening: JSON.stringify(shots.map(s => [s.id, s.player, s.shot, s.start, s.end, s.type, s.placement])) };
  }

  function annotation(snapshot, row) {
    const ref = reference(snapshot, row);
    const note = snapshot.annotations?.doubles?.[row.rallyId];
    if (!ref || !note || !Object.keys(ref).every(key => note.ref?.[key] === ref[key])) return null;
    const target = note.suggestedTarget;
    return {
      formation: Object.hasOwn(formations, note.formation) ? note.formation : null,
      suggestedTarget: target && target.player === teammate(row.shots[2].player) &&
        [target.x, target.y].every(n => Number.isFinite(n) && n >= 0 && n <= 1) ? target : null
    };
  }

  const clamp = n => Math.max(0, Math.min(1, n));
  // Half-court fractions from the serving pair's perspective, facing the net:
  // x runs left to right, y from net to baseline, regardless of camera end.
  function courtPoint(rect, x, y) {
    return { x: clamp((x - rect.left) / rect.width), y: clamp((y - rect.top) / rect.height) };
  }

  function targetEditor(ui, player, name, initial, edit) {
    const el = ui.el;
    const court = ui.courtDiagram();
    // Crop BVUI's padded 6.10 x 13.40 m diagram at its net and doubles lines.
    court.setAttribute("viewBox", "0.55 7.25 6.1 6.7");
    court.setAttribute("aria-hidden", "true");
    const marker = el("span", { className: "bv-doubles-marker", "aria-hidden": true });
    const pad = el("button", { type: "button", className: "bv-doubles-pad" }, [court, marker]);
    const status = el("output");
    const clear = ui.button("Clear target", { icon: "x", onClick() { commit(null); pad.focus(); } });
    let saved = initial, pointer = null;
    function paint(point) {
      marker.hidden = !point;
      if (point) {
        marker.style.left = point.x * 100 + "%";
        marker.style.top = point.y * 100 + "%";
      }
    }
    function show() {
      paint(saved);
      clear.disabled = !saved;
      status.textContent = saved ? `${Math.round(saved.x * 100)}% from left, ${Math.round(saved.y * 100)}% from net` : "No target";
      pad.setAttribute("aria-label", `Suggested target for ${name}. ${status.textContent}. Enter to centre, arrows to move, Delete to clear.`);
    }
    function commit(point) {
      const suggestedTarget = point ? { player, x: point.x, y: point.y } : null;
      if (edit({ suggestedTarget }) !== false) saved = suggestedTarget;
      show();
    }
    const position = e => courtPoint(pad.getBoundingClientRect(), e.clientX, e.clientY);
    pad.onpointerdown = e => {
      if (pointer !== null || e.button !== 0) return;
      pad.setPointerCapture(e.pointerId);
      pointer = e.pointerId;
      paint(position(e));
    };
    pad.onpointermove = e => { if (pointer === e.pointerId) paint(position(e)); };
    pad.onpointerup = e => {
      if (pointer !== e.pointerId) return;
      pointer = null;
      commit(position(e));
    };
    pad.onpointercancel = pad.onlostpointercapture = e => {
      if (pointer !== e.pointerId) return;
      pointer = null;
      paint(saved);
    };
    pad.onclick = e => { if (e.detail === 0) commit({ x: .5, y: .5 }); };
    pad.onkeydown = e => {
      const delta = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (!delta && e.key !== "Delete" && e.key !== "Backspace") return;
      e.preventDefault();
      e.stopPropagation();
      const { x, y } = saved || { x: .5, y: .5 };
      commit(delta ? { x: clamp(x + delta[0] / 20), y: clamp(y + delta[1] / 20) } : null);
    };
    show();
    return el("div", { className: "bv-doubles-target" }, [pad, el("div", {}, [
      el("strong", {}, [ui.reviewState(`Suggested cover for ${name}`, "suggested")]),
      el("p", {}, ["Serving pair facing the net at the top. Tap, drag or use arrow keys. This is a suggestion, not a tracked position."]), status, clear
    ])]);
  }

  function render(snapshot, actions) {
    const groups = split(snapshot);
    if (!groups.length) return null;
    const ui = root.BVUI, el = ui.el;
    const name = id => snapshot.playerNames?.[id] || id;
    const heading = el("summary", {}, [ui.icon("racket", 16), " Doubles: who played the third shot?"]);
    const filters = el("div", { className: "bv-doubles-filters" });
    const detail = el("div", { className: "bv-doubles-detail" });
    const view = el("details", { className: "bv-doubles" }, [heading, filters, detail]);
    const selected = groups.find(g => g.rows.some(r => r.rallyId === snapshot.selectedRallyId));
    view.open = !!snapshot.doublesOpen;

    function picker(label, rows, current, onChange) {
      const select = ui.field(label, {}, rows.map(row => el("option", { value: row.rallyId }, [
        `Rally ${row.number} · ${row.shots[2]?.shot || "Third shot"}${typeof row.servingWon === "boolean" ? row.servingWon ? " · Won" : " · Lost" : ""}`
      ])));
      select.value = current.rallyId;
      select.onchange = () => onChange(rows.find(r => String(r.rallyId) === select.value));
      return el("label", {}, [label, select]);
    }

    function inspect(group, notify) {
      const row = group.current;
      detail.setAttribute("data-review-row", "doubles:" + row.rallyId);
      filters.childNodes.forEach((button, i) => button.setAttribute("aria-pressed", String(group === groups[i])));
      const point = picker("Rally", group.rows, row, next => {
        group.current = next;
        inspect(group, true);
        detail.querySelector("select").focus();
      });
      detail.replaceChildren(point);
      if (group.role === "unknown") {
        detail.append(el("p", {}, ["Check the hitters before comparing this rally."]));
      } else {
        const server = row.shots[0].player, hitter = row.shots[2].player, other = teammate(hitter);
        detail.append(el("strong", {}, [`${name(server)} served. ${name(hitter)} played shot three.`]));
        const opposite = groups.find(g => g.role !== group.role && g.role !== "unknown");
        if (opposite) {
          detail.append(el("div", { className: "bv-doubles-pair" }, [
            picker(`Compare with ${roles[opposite.role].toLowerCase()}`, opposite.rows, opposite.current, next => { opposite.current = next; }),
            ui.button("Compare", { icon: "layout", onClick: () => actions.compare(row.rallyId, opposite.current.rallyId) })
          ]));
        }
        const ref = reference(snapshot, row);
        if (ref) {
          const note = annotation(snapshot, row);
          const edit = patch => actions.annotate({ ref, version: snapshot.version, patch });
          const formation = ui.field("Formation you saw at shot three", { onChange: e => {
            if (edit({ formation: e.target.value || null }) === false) e.target.value = note?.formation || "";
          } }, [
            el("option", { value: "" }, ["Not marked"]),
            ...Object.entries(formations).map(([value, text]) => el("option", { value }, [text]))
          ]);
          formation.value = note?.formation || "";
          detail.append(el("label", {}, ["Formation you saw at shot three", formation]),
            targetEditor(ui, other, name(other), note?.suggestedTarget, edit));
        }
      }
      if (notify) actions.select(row.rallyId);
    }
    groups.forEach(group => {
      const { role, wins, rows } = group;
      group.current = rows.find(row => row.rallyId === snapshot.selectedRallyId) || rows[0];
      const count = wins === null ? `${rows.length} excluded` : `${wins}/${rows.length} won`;
      filters.append(ui.button(`${roles[role]} · ${count}`, { onClick: () => inspect(group, true) }));
    });
    inspect(selected || groups[0], false);
    return view;
  }

  root.BVDoubles = { split, reference, annotation, courtPoint, render };
})(globalThis);
