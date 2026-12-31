(function (root) {
  'use strict';
  const { snapshot, doubles, context, ref, same } = root.BVMatchTools;
  const { el, button, icon } = root.BVUI;

  function create(host) {
    let local = {};
    function rememberFocus(panel, page) {
      const selector = 'button,select,textarea,summary';
      function identity(node) {
        const row = node.closest('[data-review-row]');
        const action = node.closest('.bv-bookmark-toggle') ? 'toggle' : node.classList.contains('bv-doubles-pad') ? 'target' :
          node.getAttribute('aria-label') || (node.tagName === 'TEXTAREA' ? 'question' : node.closest('label')?.firstChild?.textContent || node.textContent);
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
        if (matches.length === 1) matches[0].focus({ preventScroll: true });
        else if (page.focus[1] && page.open.Bookmarks && page.focus[1].startsWith('bookmark:')) fallback?.focus({ preventScroll: true });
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
      const panel = el('div', { className: 'bv-match-tools' });
      panel.inert = !!page.busy;
      const status = el('div', { role: 'status' }, page.notice || '');
      function notice(text) { page.notice = status.textContent = text; return false; }
      function questionConflict() {
        return page.draft && page.draft.base !== (match.annotations.bookmarks?.question || '');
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
        panel.inert = page.busy = true;
        const questionOnly = kind === 'bookmarks' && !undo && value.question !== undefined;
        if (questionOnly) status.textContent = 'Saving…';
        else notice('Saving…');
        function finish(ok) {
          page.busy = false;
          if (!ok && questionOnly) {
            // The draft owns its retry. A separate failed edit still owns the general warning.
            status.textContent = page.notice || '';
          } else if (!ok) {
            page.failed = command;
            notice('Not saved. Check the latest rally and try again.');
          } else {
            page.failed = null;
            page.notice = '';
            if (kind === 'bookmarks' && value.question !== undefined && page.draft?.text === value.question) delete page.draft;
            page.undo[kind] = undo ? null : { previous, id, key, after: next[kind] };
          }
          if (local === page) {
            panel.inert = false;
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
        const select = el('select', { 'aria-label': label, onChange: e => onPick(e.target.value) }, match.rallies.map(r =>
          el('option', { value: r.id }, `Rally ${r.number} · ${root.BVRallyLabeler.formatSeconds(r.startMs / 1000)}`)));
        select.value = current;
        return select;
      }
      function open(rally, seek = false) {
        if (!rally || !host.ready(match)) return notice('Check the current rally first.');
        return host.open(rally, match, seek, notice);
      }
      const actions = { openEditor: r => open(r), goToServe: r => open(r, true) };
      const questionFeedback = el('div');
      function clearQuestion() {
        delete page.draft;
        questionFeedback.replaceChildren();
      }
      const marks = {
        question: host.question,
        draft(text, saved) {
          if (text === saved) clearQuestion();
          else page.draft = { text, base: page.draft?.base ?? saved };
        },
        restore(field, count, saved) {
          if (!page.draft) return;
          if (page.draft.text === saved) { clearQuestion(); return; }
          field.value = page.draft.text;
          count.textContent = `${field.value.length}/120`;
        },
        editAnnotation: (_, kind, value) => save(kind, value), undoBookmarks: () => undo('bookmarks'),
        openEditor: (_, link) => open(match.rallies.find(r => same(link, ref(match, r)))),
        compare: (_, refs) => compare(...refs.map(link => link.intervalId))
      };
      const comparison = el('div', { tabindex: '-1' });
      function compare(a, b) {
        comparison.replaceChildren(root.BVOpenings.renderComparison(match, [a, b], actions),
          button('Close comparison', { icon: 'x', onClick: () => comparison.replaceChildren() }));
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
        if (page.draft) view.appendChild(questionFeedback);
        if (page.draft && !questionConflict()) {
          questionFeedback.appendChild(el('p', { role: 'status' }, 'Practice question not saved.'));
          questionFeedback.appendChild(button('Retry note', { onClick() {
            return page.draft && save('bookmarks', { question: page.draft.text });
          } }));
        } else if (page.draft) {
          questionFeedback.appendChild(el('p', { role: 'alert' }, ['Question changed in another tab. Saved: ', match.annotations.bookmarks?.question || '(empty)']));
          questionFeedback.appendChild(button('Use saved question', { onClick() { clearQuestion(); host.refresh(); } }));
        }
        return el('div', {}, [match.rallies.length ? pick('Rally to bookmark', current?.id || '', show) : null, toggle, view]);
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
            selectRally: key => show(key.rallyId), selectShot: (_, eventId) => {
              const rows = rally.shots.map((s, i) => el('li', { tabindex: '-1', 'aria-current': s.eventId === eventId },
                `${s.eventId === eventId ? 'Pressure · ' : ''}Shot ${i + 1} · ${s.hitter || 'Unknown'} ${s.label} · ${root.BVRallyLabeler.formatSeconds(s.timeMs / 1000)}`));
              shot.replaceChildren(...rows);
              rows[rally.shots.findIndex(s => s.eventId === eventId)]?.focus();
            }
          }), shot);
        }
        show(match.rallies.find(r => r.id === page.error)?.id || match.rallies.find(r => r.scoreValid && ['A','B'].includes(r.result))?.id || match.rallies[0].id);
        return el('div', {}, [picker, detail]);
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
        panel.appendChild(button(page.draft ? 'Retry other edit' : 'Retry note', { onClick() {
          return save(failed.kind, failed.value, failed.id, failed.key, failed.remove);
        } }));
      }
      panel.appendChild(comparison);
      rememberFocus(panel, page);
      return panel;
    }
    return { mount };
  }
  root.BVReviewView = { create };
})(globalThis);
