(function (root) {
  'use strict';

  const limit = 3;
  const questionLimit = 120;

  // reviewId identifies a review incarnation, not its mutable write version.
  // The host checks the context again at dispatch and before committing an edit.
  function context(snapshot) {
    const { videoKey, reviewId, version } = snapshot;
    return { videoKey, reviewId, version };
  }

  function reference(snapshot, rally) {
    const { intervalId, startMs, endMs } = rally;
    return { reviewId: snapshot.reviewId, intervalId, startMs, endMs };
  }

  function sameReference(a, b) {
    return a.reviewId === b.reviewId && a.intervalId === b.intervalId &&
      a.startMs === b.startMs && a.endMs === b.endMs;
  }

  function project(snapshot) {
    const saved = snapshot.annotations?.bookmarks;
    const list = saved && saved.videoKey === snapshot.videoKey ? saved : { items: [], question: '' };
    const rows = list.items.map(ref => {
      const rally = snapshot.rallies.find(r => r.intervalId === ref.intervalId);
      if (!rally) return { ref, status: 'missing' };
      if (!snapshot.reviewId || !sameReference(ref, reference(snapshot, rally))) return { ref, status: 'stale' };
      const incomplete = rally.complete !== true || rally.pendingHits?.length > 0;
      return { ref, rally, status: incomplete ? 'incomplete' : 'current' };
    });
    return { rows, question: list.question || '' };
  }

  function name(rally) {
    return `Rally ${rally.number}`;
  }

  function time(ms) {
    return root.BVRallyLabeler.formatSeconds(ms / 1000).replace(/\.000$/, '');
  }

  function edit(snapshot, actions, change) {
    actions.editAnnotation(context(snapshot), 'bookmarks', change);
  }

  // Mount beside a rally in either host view. A stale ID is not a toggle for its replacement.
  function renderToggle(snapshot, actions, intervalId) {
    const ui = root.BVUI;
    const rally = snapshot.rallies.find(r => r.intervalId === intervalId);
    if (!rally || !snapshot.reviewId) return null;
    const { rows } = project(snapshot);
    const existing = rows.find(row => row.ref.intervalId === intervalId);
    const feedback = ui.el('span', { role: 'status' });
    const button = ui.button(existing?.rally ? 'Remove bookmark' : 'Bookmark', {
      size: 'sm', icon: existing?.rally ? 'check' : 'plus',
      ariaLabel: existing?.rally ? `Remove bookmark for ${name(rally)}` : `Bookmark ${name(rally)}`,
      onClick() {
        if (existing && !existing.rally) {
          feedback.textContent = 'Reconnect the old bookmark in Bookmarks first.';
        } else if (!existing && rows.length >= limit) {
          feedback.textContent = 'Three rallies bookmarked. Remove one to make room.';
        } else {
          const items = rows.filter(row => row !== existing).map(row => row.ref);
          if (!existing) items.push(reference(snapshot, rally));
          edit(snapshot, actions, { items });
        }
      }
    });
    return ui.el('span', { className: 'bv-bookmark-toggle', 'data-review-row': 'bookmark:' + intervalId }, [button, feedback]);
  }

  function reconnect(snapshot, rows, row, replace) {
    const { el, button } = root.BVUI;
    const candidates = snapshot.rallies.filter(rally => !rows.some(other =>
      other !== row && other.ref.intervalId === rally.intervalId));
    if (!snapshot.reviewId || !candidates.length) return null;
    const picker = root.BVUI.field(`New rally for bookmark at ${time(row.ref.startMs)}`, {}, [
      el('option', { value: '' }, 'Choose rally'),
      ...candidates.map(rally => el('option', { value: rally.intervalId }, `${name(rally)} at ${time(rally.startMs)}`))
    ]);
    const connect = button('Reconnect', { size: 'sm', disabled: true, onClick() {
      const rally = candidates.find(r => r.intervalId === picker.value);
      if (rally) replace(rows.map(other => other === row ? reference(snapshot, rally) : other.ref));
    } });
    picker.addEventListener('change', () => { connect.disabled = !picker.value; });
    return el('div', { className: 'bv-mark-line' }, [el('label', {}, ['New rally', picker]), connect]);
  }

  function comparison(snapshot, actions, rows) {
    const { el, button } = root.BVUI;
    const available = rows.filter(row => row.rally);
    if (available.length < 2) return null;
    const pairs = available.flatMap((first, i) => available.slice(i + 1).map(second =>
      button(`${first.rally.number} and ${second.rally.number}`, {
        size: 'sm', ariaLabel: `Compare ${name(first.rally)} and ${name(second.rally)}`,
        onClick: () => actions.compare(context(snapshot), [first.ref, second.ref])
      })));
    return el('div', { className: 'bv-mark-line' }, ['Compare rallies', ...pairs]);
  }

  function render(snapshot, actions) {
    const { el, button, tool, icon } = root.BVUI;
    const { rows, question } = project(snapshot);
    const replace = items => edit(snapshot, actions, { items });
    function move(row, delta) {
      const items = rows.map(other => other.ref);
      const index = items.indexOf(row.ref);
      items.splice(index, 1);
      items.splice(index + delta, 0, row.ref);
      replace(items);
    }
    function entry(row, index) {
      const { ref, rally, status } = row;
      const stamp = time(ref.startMs);
      const label = rally ? name(rally) : `Bookmark at ${stamp}`;
      const winner = { A: 'Side A won', B: 'Side B won', let: 'Let' };
      const result = rally?.scoreValid && rally.result ? winner[rally.result] || rally.result : 'Result unknown';
      return el('li', { 'data-review-row': 'bookmark:' + ref.intervalId }, [
        el('div', { className: 'bv-mark-line' }, [
          rally && el('strong', {}, label), icon('clock', 14), el('span', {}, stamp),
          rally ? result : root.BVUI.reviewState(status === 'missing' ? 'Rally missing' : 'Rally changed', 'pending'),
          status === 'incomplete' && el('strong', {}, 'Incomplete')
        ]),
        !rally && reconnect(snapshot, rows, row, replace),
        el('div', { className: 'bv-mark-line' }, [
          rally && button('Open editor', { size: 'sm', icon: 'pencil', ariaLabel: `Open editor for ${label}`,
            onClick: () => actions.openEditor(context(snapshot), ref) }),
          index > 0 && tool('chevron-up', `Move ${label} up`, { onClick: () => move(row, -1) }),
          index < rows.length - 1 && tool('chevron-down', `Move ${label} down`, { onClick: () => move(row, 1) }),
          tool('x', `Remove ${label}`, { onClick: () => replace(rows.filter(r => r !== row).map(r => r.ref)) })
        ])
      ]);
    }
    function practiceQuestion() {
      if (actions.question) return button('Practice question in Match summary', { icon: 'pencil', onClick: actions.question });
      const count = el('span', {}, `${question.length}/${questionLimit}`);
      const field = el('textarea', { className: 'bv-field', rows: 2, maxlength: questionLimit, spellcheck: 'false' });
      field.value = question;
      field.addEventListener('input', () => {
        count.textContent = `${field.value.length}/${questionLimit}`;
        actions.draft?.(field.value, question);
      });
      field.addEventListener('change', () => {
        if (field.value !== question && field.value.length <= questionLimit) edit(snapshot, actions, { question: field.value });
      });
      actions.restore?.(field, count, question);
      return el('label', {}, [el('span', { className: 'bv-mark-line' }, ['Practice question (optional)', count]), field]);
    }
    return el('section', { className: 'bv-bookmarks', 'aria-label': 'Bookmarks' }, [
      el('div', { className: 'bv-mark-line' }, [icon('list'), el('strong', {}, 'Bookmarks'), `${rows.length} of ${limit}`, el('span', {}, 'Private')]),
      practiceQuestion(),
      rows.length ? el('ol', {}, rows.map(entry)) : 'Bookmark a rally in the match to review it here.',
      comparison(snapshot, actions, rows),
      el('div', { className: 'bv-mark-line' }, [
        snapshot.canUndoBookmarks && button('Undo', { size: 'sm', icon: 'undo', onClick: () => actions.undoBookmarks(context(snapshot)) }),
        rows.length > 0 && button('Clear bookmarks', { size: 'sm', variant: 'ghost', onClick: () => replace([]) })
      ])
    ]);
  }

  root.BVBookmarks = { render, renderToggle, project };
})(globalThis);
