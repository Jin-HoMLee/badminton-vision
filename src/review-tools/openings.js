(function (root) {
  'use strict';
  const { el, icon, button, field, playerCode, shotName, shotIcon, reviewState } = root.BVUI;
  const fields = { game: 'Scope', format: 'Format', side: 'Serving side', type: 'Serve', placement: 'Placement', reply: 'Return', third: 'Third shot' };

  // Each rally pairs a groupLabels group (ms bounds) with its scoreRows row.
  // Recheck the signature on every snapshot: a score edit need not change any shot.
  function classify(snapshot, rally) {
    const { group, score } = rally;
    const opening = root.BVAnalysis.opening(group, snapshot.videoKey, snapshot.confirmations, snapshot.pendingHits);
    const [serve, reply, third] = opening.shots;
    const current = score?.id === group.id && score.stale === false && score.eligible === true &&
      Math.round(score.bounds?.startSec * 1000) === group.start && Math.round(score.bounds?.endSec * 1000) === group.end;
    const row = {
      rally, opening, game: current ? score.game ?? null : null, format: opening.format, side: opening.side,
      type: serve?.type || '', placement: serve?.placement || '', reply: reply?.shot || '', third: third?.shot || ''
    };
    if (rally.removed) row.reason = 'Removed rally';
    else if (rally.conflict || score?.conflict) row.reason = 'Conflicting records';
    else if (!opening.confirmed) row.reason = opening.reason;
    else if (score && !current) row.reason = 'Check score';
    else if (score?.result === 'let') row.reason = 'Let';
    else if (!['A', 'B'].includes(score?.result)) row.reason = 'No result';
    else row.won = score.result === opening.side;
    return row;
  }

  function selectOutcomes(snapshot, filters = {}) {
    const patterns = new Map(), excluded = [], rows = [];
    const scope = { game: snapshot.game ?? undefined, ...snapshot.filters, ...filters };
    for (const rally of snapshot.rallies) {
      const row = classify(snapshot, rally);
      if (Object.keys(fields).some(key => scope[key] !== undefined && scope[key] !== row[key])) continue;
      rows.push(row);
      if (row.reason) excluded.push(row);
      if (!row.opening.signature || rally.removed || rally.conflict) continue;
      // Match scope pools games; a blank service detail is a value, not a wildcard.
      const key = JSON.stringify([row.format, row.side, row.type, row.placement, row.reply, row.third]);
      if (!patterns.has(key)) patterns.set(key, { key, rows: [], matches: [], wins: 0, losses: 0, decided: 0 });
      const pattern = patterns.get(key);
      pattern.matches.push(row);
      if (!row.opening.confirmed) continue;
      pattern.rows.push(row);
      if (!row.reason) {
        pattern.decided++;
        if (row.won) pattern.wins++;
        else pattern.losses++;
      }
    }
    return { rows, excluded, patterns: [...patterns.values()].filter(p => p.rows.length).sort((a, b) => b.decided - a.decided) };
  }

  function time(ms) {
    if (!Number.isSafeInteger(ms) || ms < 0) return 'Time unknown';
    return root.BVRallyLabeler.formatSeconds(ms / 1000);
  }

  function title(row) { return 'Rally ' + (row.rally.number ?? row.rally.group.id); }
  function result(row) { return row.reason || (row.won ? 'Won' : 'Lost'); }
  function controls(row, actions) {
    if (row.rally.removed || row.rally.conflict) return null;
    const buttons = [];
    function add(action, label, glyph) {
      if (action) buttons.push(button(label, { icon: glyph, ariaLabel: label + ' — ' + title(row), onClick: () => action(row.rally) }));
    }
    add(actions.openEditor, 'Open editor', 'pencil');
    add(actions.bookmark, 'Bookmark', 'plus');
    add(actions.goToServe, 'Go to serve', 'play');
    return buttons.length ? el('div', { className: 'bo-actions' }, buttons) : null;
  }

  function contacts(row) {
    const group = row.rally.group;
    return group.items.map(({ record }) => ({
      id: record.eventId, player: root.BVAnalysis.hitter(record.original), label: shotName(record.label, record.original?.serveType),
      ms: record.startSec == null ? NaN : Math.round(record.startSec * 1000)
    }));
  }

  function pendingNotes(snapshot, row) {
    const { start, end } = row.rally.group;
    return (snapshot.pendingHits || []).filter(hit => hit.timeMs >= start && hit.timeMs < end)
      .map(hit => el('div', {}, [reviewState('Pending hit at ' + time(hit.timeMs), 'pending')]));
  }

  // Bookmarks can compare incomplete rallies. Re-resolve both IDs against this
  // snapshot rather than using a display number or the previous selection's data.
  function renderComparison(snapshot, ids, actions = {}) {
    const pair = ids.map(id => snapshot.rallies.find(r => r.group.id === id));
    if (pair.length !== 2 || pair[0] === pair[1] || pair.some(r => !r || r.removed || r.conflict)) {
      return el('p', { role: 'status' }, ['Choose two different available rallies.']);
    }
    const rows = pair.map(r => classify(snapshot, r));
    const lists = rows.map(contacts);
    const count = Math.max(1, ...lists.map(list => list.length));
    const heads = rows.map(row => el('div', {}, [
      el('strong', {}, [title(row)]), ' — ', row.reason || `${row.side} ${result(row).toLowerCase()} on serve`, controls(row, actions),
      ...pendingNotes(snapshot, row)
    ]));
    const columns = lists.map((list, i) => el('ol', {
      'aria-label': title(rows[i]) + ' shots', style: { gridArea: `2 / ${i + 1} / span ${count}` }
    }, Array.from({ length: count }, (_, n) => {
      const shot = list[n];
      return el('li', { 'data-event-id': shot?.id }, shot ? [
        playerCode(shot.player), ' ', shotIcon(shot.label), shot.label,
        el('div', { className: 'bo-clock' }, [icon('clock', 13), time(shot.ms)])
      ] : ['No shot recorded']);
    })));
    return el('section', { className: 'bv-openings bo-compare', 'aria-label': 'Compare by shot number' }, [...heads, ...columns]);
  }

  function choice(label, options, value, change) {
    const select = field(label, { onChange: () => change(options[select.selectedIndex][0]) },
      options.map(([key, text]) => el('option', { selected: key === value }, [text])));
    return el('label', {}, [label, select]);
  }

  function drillDown(snapshot, pattern, actions) {
    const rows = pattern.matches;
    const list = el('div', { className: 'bo-list' });
    function show(filter) {
      const matches = rows.filter(row => filter === 'All' || (row.reason ? 'Excluded' : result(row)) === filter);
      list.replaceChildren(...matches.map(row => {
        const label = title(row) + ' at ' + time(row.rally.group.start);
        const game = row.game ? 'Game ' + row.game : 'No game marked';
        return el('div', { className: 'bo-row' }, [
          actions.select ? button(label, { onClick: () => actions.select(row.rally) }) : el('span', {}, [label]),
          el('span', {}, [game]), el('span', {}, row.opening.shots.flatMap((s, i) => [i ? ' → ' : '', playerCode(s.player)])),
          el('strong', {}, [result(row)]), controls(row, actions)
        ]);
      }));
    }
    const options = ['All', ...new Set(rows.map(row => row.reason ? 'Excluded' : result(row)))];
    show('All');
    const content = [choice('Show rallies', options.map(v => [v, v]), 'All', show), list];
    const decided = rows.filter(row => !row.reason);
    if (decided.length >= 2) {
      const first = decided.find(row => row.won) || decided[0];
      const second = decided.find(row => row.won !== first.won) || decided[1];
      const pair = [first, second];
      const output = el('div', { 'aria-live': 'polite' });
      const picks = pair.map((selected, i) => choice(i ? 'Second rally' : 'First rally',
        decided.map(row => [row, title(row) + ' — ' + result(row)]), selected, row => {
          pair[i] = row;
          output.replaceChildren();
        }));
      const compare = button('Compare', { icon: 'layout', onClick: () => {
        output.replaceChildren(renderComparison(snapshot, pair.map(row => row.rally.group.id), actions));
        if (pair[0] !== pair[1]) actions.compare?.(...pair.map(row => row.rally));
      } });
      content.unshift(el('div', { className: 'bo-actions' }, [...picks, compare]), output);
    }
    return content;
  }

  function render(snapshot, actions = {}) {
    const filters = { game: snapshot.game ?? undefined, ...snapshot.filters };
    const all = selectOutcomes({ ...snapshot, game: null, filters: {} }).rows;
    const output = el('div', {});
    const status = el('div', { role: 'status' });
    function refresh() {
      const { patterns, excluded, rows } = selectOutcomes(snapshot, filters);
      status.textContent = rows.length ? `${patterns.length} ${patterns.length === 1 ? 'opening' : 'openings'} across ${rows.length} ${rows.length === 1 ? 'rally' : 'rallies'}` : 'No rallies match these filters.';
      const views = patterns.map(pattern => {
        const { wins, losses, decided, rows } = pattern;
        const { side, format, type, placement, reply, third } = rows[0];
        const headline = decided ? `${wins} of ${decided} won, ${losses} lost` : 'No decided points';
        const details = el('details', {}, [el('summary', {}, [
          el('strong', {}, [headline]), decided > 0 && decided < 5 ? ' (small sample)' : '',
          el('div', {}, [format + ', ' + side + ' serves: ', shotIcon(shotName('Serve', type)), type ? shotName('Serve', type) : 'Serve (type unknown)', ', ', placement || 'placement unknown',
            ' → ', shotIcon(reply), reply, ' → ', shotIcon(third), third]),
          `${rows.length} confirmed, ${pattern.matches.length - decided} excluded`
        ])]);
        details.addEventListener('toggle', () => {
          if (details.open && details.children.length === 1) details.append(...drillDown(snapshot, pattern, actions));
        });
        return details;
      });
      if (excluded.length) {
        const counts = new Map();
        for (const row of excluded) {
          const reason = row.reason.startsWith('Label the hit at ') ? 'Pending hit' : row.reason;
          counts.set(reason, (counts.get(reason) || 0) + 1);
        }
        views.push(el('details', {}, [el('summary', {}, [`All exclusions (${excluded.length}): `,
          [...counts].map(([reason, n]) => `${reason} (${n})`).join(', ')]),
          ...excluded.map(row => el('div', { className: 'bo-row' }, [el('strong', {}, [title(row)]), reviewState(row.reason, ['Let', 'Removed rally'].includes(row.reason) ? 'neutral' : 'pending'), controls(row, actions)]))]));
      }
      output.replaceChildren(...views);
    }
    const filterControls = [];
    for (const [key, label] of Object.entries(fields)) {
      const values = [...new Set(all.map(row => row[key]))];
      if (filters[key] !== undefined && !values.includes(filters[key])) values.push(filters[key]);
      if (values.length < 2 && filters[key] === undefined && (key !== 'game' || !values[0])) continue;
      const options = values.map(value => [value, key === 'game' ? value ? 'Game ' + value : 'No game marked' : value || 'Not marked']);
      options.unshift([undefined, key === 'game' ? 'Match' : 'All']);
      filterControls.push(choice(label, options, filters[key], value => {
        filters[key] = value;
        refresh();
        actions.filter?.({ ...filters });
      }));
    }
    refresh();
    return el('section', { className: 'bv-openings', 'aria-label': 'Opening outcomes' }, [
      el('h3', {}, [icon('racket'), ' Points won on serve']),
      el('div', { className: 'bo-filters' }, filterControls), status, output
    ]);
  }

  root.BVOpenings = { selectOutcomes, renderComparison, render };
})(globalThis);
