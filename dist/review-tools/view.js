(function (root) {
  'use strict';
  const { snapshot, doubles, context, ref, same } = root.BVMatchTools;
  const { el, button, icon, field, reviewState } = root.BVUI;

  function questionState(question, saved) {
    if (!question) return { phase: 'clean' };
    const { base, draft, submitted, result } = question;
    if (submitted !== undefined && result === undefined) return { phase: 'pending', text: 'Saving…', tone: 'pending' };
    if (draft === saved) return result && submitted === draft
      ? { phase: 'saved', text: 'Practice question saved.', tone: 'approved' } : { phase: 'clean' };
    if (base !== saved) return { phase: 'conflict', text: 'Question changed in another tab. Saved: ' + (saved || '(empty)'), tone: 'failed' };
    if (submitted === draft && result === false) return { phase: 'rejected', text: 'Practice question not saved.', tone: 'failed' };
    return { phase: 'editing', text: 'Unsaved practice question', tone: 'pending' };
  }

  function create(host) {
    let local = {};
    // Both hosts replace the review subtree on storage notifications, sometimes before the reply.
    const announcer = el('div', { className: 'bv-sr-only', role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true' });
    function announce(text) { announcer.textContent = text; }
    function rememberFocus(panel, page) {
      const selector = 'button,select,textarea,summary';
      function identity(node) {
        const row = node.closest('[data-review-row]');
        let action = node.getAttribute('data-focus-action') || node.getAttribute('aria-label');
        if (node.closest('.bv-bookmark-toggle')) action = 'toggle';
        else if (node.classList.contains('bv-doubles-pad')) action = 'target';
        else if (node.tagName === 'TEXTAREA') action = 'question';
        else if (!action) action = node.closest('label')?.firstChild?.textContent || node.textContent;
        return [node.tagName, row?.getAttribute('data-review-row'), action];
      }
      panel.addEventListener('focusin', e => { page.focus = identity(e.target); });
      panel.addEventListener('focusout', e => {
        if (e.relatedTarget && !panel.contains(e.relatedTarget)) page.focus = null;
      });
      if (page.focus) queueMicrotask(() => {
        if (!panel.isConnected || page !== local || page.busy || !page.focus) return;
        const matches = Array.from(panel.querySelectorAll(selector)).filter(node => same(identity(node), page.focus));
        const fallback = panel.querySelector('[aria-label="Rally to bookmark"]');
        const [tag, row, action] = page.focus;
        if (matches.length === 1 && !matches[0].disabled) matches[0].focus({ preventScroll: true });
        else if (tag === 'BUTTON') {
          if (row?.startsWith('error:') || action === 'retry:errors') panel.querySelector('[aria-label="Review a miss"]')?.focus();
          else if (['Save question', 'Retry question', 'Use saved question'].includes(action)) panel.querySelector('textarea')?.focus();
          else if (['Undo break', 'Mark break', 'retry:breaks'].includes(action)) panel.querySelector('summary')?.focus();
          else if (['Clear target', 'retry:doubles'].includes(action)) panel.querySelector('.bv-doubles-pad')?.focus();
          else if (action === 'retry:formation') panel.querySelector('[aria-label="Formation you saw at shot three"]')?.focus();
          else if (page.open.Bookmarks && (row?.startsWith('bookmark:') || ['Undo', 'Clear bookmarks', 'retry:bookmarks'].includes(action) || action.startsWith('Bookmark —'))) fallback?.focus();
        }
      });
    }
    function mount(raw, videoKey, selected, game) {
      const match = snapshot(raw, videoKey, host.editor ? 'specified' : 'active');
      if (!match) return null;
      if (local.review !== match.reviewId || local.video !== videoKey) {
        local = { review: match.reviewId, video: videoKey, open: { Bookmarks: !host.editor && root.location?.hash === '#bookmarks' }, undo: {}, filters: {} };
      }
      const page = local;
      if (page.game !== game) { page.game = game; page.filters = { ...page.filters, game }; }
      match.game = game;
      match.filters = page.filters;
      const panel = el('div', { className: host.editor ? 'bv-match-tools bv-product' : 'bv-match-tools' });
      function busy(value) {
        panel.inert = value;
        panel.setAttribute('aria-busy', String(value));
      }
      busy(!!page.busy);
      const status = el('div');
      function notice(text, tone = 'pending') {
        page.notice = text;
        page.tone = tone;
        status.replaceChildren(...(text ? [reviewState(text, tone)] : []));
        if (panel.isConnected && !panel.inert && local === page) announce(text);
        return false;
      }
      if (page.notice) {
        status.replaceChildren(reviewState(page.notice, page.tone));
        if (page.tone === 'approved') page.notice = '';
      }
      const savedQuestion = match.annotations.bookmarks?.question || '';
      const feedback = el('div', { className: 'bv-mark-line' });
      function questionConflict() {
        return questionState(page.question, savedQuestion).phase === 'conflict';
      }
      const restoredDraft = page.question?.draft;
      function showQuestion() {
        const { phase, text, tone } = questionState(page.question, savedQuestion);
        feedback.replaceChildren();
        if (text) feedback.appendChild(reviewState(text, tone));
        if (phase === 'conflict') {
          feedback.appendChild(button('Use saved question', { onClick() { page.question = null; host.refresh(); } }));
        } else if (phase === 'rejected' || (phase === 'editing' && page.question.draft === restoredDraft)) {
          // Restoring value programmatically resets the browser's change-on-blur baseline.
          const retry = phase === 'rejected';
          const action = button(retry ? 'Retry note' : 'Save question', { icon: retry ? 'redo' : 'check', onClick() {
            return page.question && save('bookmarks', { question: page.question.draft });
          } });
          action.setAttribute('data-focus-action', retry ? 'Retry question' : 'Save question');
          feedback.appendChild(action);
        }
        if (page.question && page.question.announced !== text) {
          announce(text || '');
          page.question.announced = text;
        }
        if (phase === 'clean' || phase === 'saved') page.question = null;
      }
      function save(kind, value, id, key, undo = false) {
        if (page !== local || !host.ready(match) || page.busy) return notice('Finish the current save first.');
        if (kind === 'bookmarks' && value.question !== undefined && questionConflict()) return false;
        const command = { context: context(match), kind, value, id, key, remove: undo };
        const next = root.BVMatchTools.update(match, command);
        if (!next) return notice('Check the latest rally before saving.');
        const old = match.annotations;
        const previous = kind === 'bookmarks' ? old.bookmarks || { items: [], question: '' } :
          kind === 'errors' ? old.errors?.[id] || null : value;
        page.busy = true;
        busy(true);
        announce('');
        const questionOnly = kind === 'bookmarks' && !undo && value.question !== undefined;
        if (questionOnly) {
          page.question.submitted = value.question;
          page.question.result = undefined;
          showQuestion();
        } else notice('Saving…');
        function finish(ok) {
          page.busy = false;
          if (questionOnly) {
            page.question.result = !!ok;
          } else if (!ok) {
            page.failed = command;
            notice('Not saved. Check the latest rally and try again.', 'failed');
          } else {
            page.failed = null;
            const saved = { bookmarks: 'Bookmarks saved.', errors: 'Miss review saved.', doubles: 'Doubles note saved.', breaks: 'Break saved.' };
            notice(undo ? 'Change undone.' : saved[kind], 'approved');
          }
          if (ok) page.undo[kind] = undo ? null : { previous, id, key, after: next[kind] };
          if (local === page) {
            busy(false);
            if (!questionOnly) announce(page.notice);
            host.refresh();
          }
        }
        try {
          chrome.runtime.sendMessage({ type: 'REVIEW_NOTE', key: videoKey, command }, ok => finish(!chrome.runtime.lastError && ok));
        } catch {
          finish(false);
          return false;
        }
        return true;
      }
      function canUndo(kind) {
        const item = page.undo[kind];
        if (kind === 'bookmarks' && questionConflict()) return false;
        return item && same(item.after, match.annotations[kind]) && Boolean(root.BVMatchTools.update(match, {
          context: context(match), kind, value: item.previous, id: item.id, key: item.key, remove: true
        }));
      }
      function undo(kind) {
        const item = page.undo[kind];
        return canUndo(kind) && save(kind, item.previous, item.id, item.key, true);
      }
      function fold(name, glyph, build) {
        const box = el('details', {}, [el('summary', {}, [icon(glyph), ' ' + name])]);
        function show() {
          page.open[name] = box.open;
          if (box.open && box.children.length === 1) box.appendChild(build());
        }
        box.addEventListener('toggle', show);
        if (page.open[name]) { box.open = true; show(); }
        panel.appendChild(box);
      }
      function pick(label, current, onPick) {
        const select = field(label, { onChange: e => onPick(e.target.value) }, match.rallies.map(r =>
          el('option', { value: r.id }, `Rally ${r.number} · ${root.BVRallyLabeler.formatSeconds(r.startMs / 1000)}`)));
        select.value = current;
        return select;
      }
      function open(rally, seek = false) {
        if (!rally || !host.ready(match)) return notice('Check the current rally first.');
        return host.open(rally, match, seek, notice);
      }
      const actions = { openEditor: r => open(r), goToServe: r => open(r, true) };
      const marks = {
        question: host.question,
        draft(text, saved) {
          if (page.tone === 'approved') {
            status.replaceChildren();
            page.tone = null;
            page.notice = '';
          }
          page.question ??= { base: saved };
          page.question.draft = text;
          showQuestion();
        },
        restore(field, count) {
          if (!page.question) return;
          field.value = page.question.draft;
          count.textContent = `${field.value.length}/120`;
          showQuestion();
        },
        editAnnotation: (_, kind, value) => {
          // A native change may fire while the old focused subtree is being removed.
          if (value.question !== undefined && (page !== local || page.panel !== panel ||
              questionState(page.question, savedQuestion).phase !== 'editing')) return;
          return save(kind, value);
        },
        undoBookmarks: () => undo('bookmarks'),
        openEditor: (_, link) => open(match.rallies.find(r => same(link, ref(match, r)))),
        compare: (_, refs) => compare(...refs.map(link => link.intervalId))
      };
      const comparison = el('div', { tabindex: '-1' });
      function compare(a, b) {
        const origin = panel.getRootNode().activeElement;
        comparison.replaceChildren(root.BVOpenings.renderComparison(match, [a, b], actions),
          button('Close comparison', { icon: 'x', onClick() {
            comparison.replaceChildren();
            origin?.focus();
          } }));
        comparison.focus();
      }
      if (host.editor) {
        fold('Rally check', 'clock', () => {
          const box = el('div', {}, [host.check(match, gap => save('breaks', gap))]);
          if (canUndo('breaks')) box.appendChild(button('Undo break', { icon: 'undo', onClick: () => undo('breaks') }));
          return box;
        });
      } else {
        const roles = el('div');
        function drawRoles() {
          const split = doubles(match);
          const view = root.BVDoubles.render({ ...split, selectedRallyId: page.role, doublesOpen: page.open.roles }, {
            compare, select: id => { page.role = id; }, annotate: value => {
              page.role = value.ref.rallyId;
              return save('doubles', value, page.role);
            }
          });
          if (view) view.addEventListener('toggle', () => { page.open.roles = view.open; });
          roles.replaceChildren(...(view ? [view] : []));
        }
        panel.appendChild(root.BVOpenings.render(match, { ...actions, select: r => host.select(r.id),
          bookmark(r) {
            const items = match.annotations.bookmarks?.items || [];
            if (items.some(i => i.intervalId === r.id)) return notice('Already in Bookmarks. Check the saved rally there.');
            if (items.length >= 3) return notice('Remove a bookmark to make room.');
            page.open.Bookmarks = true;
            save('bookmarks', { items: [...items, ref(match, r)] });
          },
          filter(filters) {
            match.filters = page.filters = filters;
            if (filters.game !== game) host.scope(filters.game);
            else drawRoles();
          }
        }));
        drawRoles();
        panel.appendChild(roles);
      }
      fold('Bookmarks', 'list', () => {
        const current = page.bookmark ? match.rallies.find(r => r.id === page.bookmark) :
          match.rallies.find(r => r.id === selected) || match.rallies[0];
        const toggle = el('div');
        function show(id) { page.bookmark = id; toggle.replaceChildren(root.BVBookmarks.renderToggle(match, marks, id)); }
        if (current) show(current.id);
        const view = root.BVBookmarks.render({ ...match, canUndoBookmarks: canUndo('bookmarks') }, marks);
        view.id = 'bookmarks';
        if (!host.editor) view.appendChild(feedback);
        return el('div', {}, [match.rallies.length ? el('label', {}, ['Rally to bookmark', pick('Rally to bookmark', current?.id || '', show)]) : null, toggle, view]);
      });
      if (!host.editor && match.rallies.length) fold('Errors', 'pencil', () => {
        const detail = el('div');
        const picker = pick('Review a miss', selected, show);
        function show(id) {
          picker.value = page.error = id;
          detail.setAttribute('data-review-row', 'error:' + id);
          const rally = match.rallies.find(r => r.id === id);
          const shot = el('ol', { 'aria-label': `Rally ${rally.number} shots` });
          detail.replaceChildren(root.BVReviewErrors.render({ ...match, rallyId: id, canUndoError: canUndo('errors') && page.undo.errors.id === id }, {
            setError: (key, value) => save('errors', value, id, key), undoError: () => undo('errors'),
            selectRally: key => { show(key.rallyId); picker.focus(); }, selectShot: (_, eventId) => {
              const rows = rally.shots.map((s, i) => el('li', { tabindex: '-1', 'aria-current': s.eventId === eventId },
                [`${s.eventId === eventId ? 'Pressure · ' : ''}Shot ${i + 1} · `, root.BVUI.playerCode(s.hitter), ` ${s.label} · ${root.BVRallyLabeler.formatSeconds(s.timeMs / 1000)}`]));
              shot.replaceChildren(...rows);
              rows[rally.shots.findIndex(s => s.eventId === eventId)]?.focus();
            }
          }), shot);
        }
        show(match.rallies.find(r => r.id === page.error)?.id || match.rallies.find(r => r.scoreValid && ['A','B'].includes(r.result))?.id || match.rallies[0].id);
        return el('div', {}, [el('label', {}, ['Review a miss', picker]), detail]);
      });
      panel.appendChild(status);
      const failed = page.failed;
      if (failed && same(failed.context, context(match)) && (failed.remove || failed.value?.question === undefined)) {
        const patch = failed.kind === 'doubles' && failed.value.patch;
        if (patch) {
          const point = patch.suggestedTarget;
          panel.appendChild(el('p', {}, point ? `Unsaved target for ${point.player}: ${Math.round(point.x * 100)}% from left, ${Math.round(point.y * 100)}% from net` :
            'formation' in patch ? `Unsaved formation: ${patch.formation || 'Not marked'}` : 'Target removal not saved.'));
        }
        const retry = button(page.question ? 'Retry other edit' : 'Retry note', { icon: 'redo', onClick() {
          return save(failed.kind, failed.value, failed.id, failed.key, failed.remove);
        } });
        retry.setAttribute('data-focus-action', 'retry:' + (patch && 'formation' in patch ? 'formation' : failed.kind));
        panel.appendChild(retry);
      }
      panel.appendChild(comparison);
      page.panel = panel;
      rememberFocus(panel, page);
      return panel;
    }
    return { mount, announcer, announce };
  }
  root.BVReviewView = { create };
})(globalThis);
