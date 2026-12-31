(function (root) {
  'use strict';
  const { snapshot, doubles, context, ref, same } = root.BVMatchTools;
  const { el, button, icon } = root.BVUI;

  function create(host) {
    let local = {};
    function rememberFocus(panel, page) {
      const selector = 'button,select,textarea,summary';
      panel.addEventListener('focusin', e => {
        const controls = Array.from(panel.querySelectorAll(selector));
        page.focus = { index: controls.indexOf(e.target), tag: e.target.tagName, name: e.target.getAttribute('aria-label'), className: e.target.className };
      });
      panel.addEventListener('focusout', e => {
        if (e.relatedTarget && !panel.contains(e.relatedTarget)) page.focus = null;
      });
      if (page.restore && page.focus != null) {
        queueMicrotask(() => {
          if (!panel.isConnected || page !== local) return;
          const focus = page.focus;
          const node = focus && panel.querySelectorAll(selector)[focus.index];
          if (node?.tagName === focus?.tag && node && node.className === focus.className &&
              (node.getAttribute('aria-label') === focus.name || node.classList.contains('bv-doubles-pad'))) node.focus({ preventScroll: true });
          page.restore = false;
        });
      }
    }
    function mount(raw, videoKey, selected, game) {
      const match = snapshot(raw, videoKey, host.editor ? 'specified' : 'active');
      if (!match) return null;
      if (local.review !== match.reviewId || local.video !== videoKey) {
        local = { review: match.reviewId, video: videoKey, open: {}, undo: {}, filters: {}, drafts: {} };
      }
      const page = local;
      if (page.game !== game) { page.game = game; page.filters = {}; }
      match.game = game;
      match.filters = page.filters;
      const panel = el('div', { className: 'bv-match-tools' });
      const status = el('div', { role: 'status' }, page.notice || '');
      function notice(text) { page.notice = status.textContent = text; return false; }
      function save(kind, value, id, key, undo = false) {
        if (page !== local || !host.ready(match) || page.busy) return notice('Finish the current save first.');
        const command = { context: context(match), kind, value, id, key, remove: undo };
        const next = root.BVMatchTools.update(match, command);
        if (!next) return notice('Check the latest rally before saving.');
        const old = match.annotations;
        const previous = kind === 'bookmarks' ? old.bookmarks || { items: [], question: '' } :
          kind === 'errors' ? old.errors?.[id] || null : value;
        page.restore = page.busy = true;
        notice('Saving…');
        chrome.runtime.sendMessage({ type: 'REVIEW_NOTE', key: videoKey, command }, ok => {
          page.busy = false;
          if (chrome.runtime.lastError || !ok) {
            notice('Not saved. Check the latest rally and try again.');
          } else {
            page.notice = '';
            if (kind === 'bookmarks' && value.question !== undefined && page.drafts.question === value.question) delete page.drafts.question;
            page.undo[kind] = undo ? null : { previous, id, key, after: next[kind] };
          }
          if (local === page) { page.restore = true; host.refresh(); }
        });
        return true;
      }
      function canUndo(kind) {
        const item = page.undo[kind];
        return item && same(item.after, match.annotations[kind]);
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
      const marks = {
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
              save('doubles', value, page.role);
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
          filter(filters) { match.filters = page.filters = filters; drawRoles(); }
        }));
        drawRoles();
        panel.appendChild(roles);
      }
      fold('Bookmarks', 'list', () => {
        const current = match.rallies.find(r => r.id === selected) || match.rallies[0];
        const toggle = el('div');
        function show(id) { toggle.replaceChildren(root.BVBookmarks.renderToggle(match, marks, id)); }
        if (current) show(current.id);
        const view = root.BVBookmarks.render({ ...match, canUndoBookmarks: canUndo('bookmarks') }, marks);
        const field = view.querySelector('textarea');
        field.addEventListener('input', () => { page.drafts.question = field.value; });
        if (page.drafts.question != null) {
          field.value = page.drafts.question;
          field.dispatchEvent(new Event('input'));
        }
        return el('div', {}, [current && pick('Rally to bookmark', current.id, show), toggle, view]);
      });
      if (!host.editor && match.rallies.length) fold('Errors', 'pencil', () => {
        const detail = el('div');
        const picker = pick('Review a miss', selected, show);
        function show(id) {
          picker.value = page.error = id;
          const rally = match.rallies.find(r => r.id === id);
          const shot = el('p', { role: 'status' });
          detail.replaceChildren(root.BVReviewErrors.render({ ...match, rallyId: id, canUndoError: canUndo('errors') && page.undo.errors.id === id }, {
            setError: (key, value) => save('errors', value, id, key), undoError: () => undo('errors'),
            selectRally: key => show(key.rallyId), selectShot: (_, eventId) => {
              const i = rally.shots.findIndex(s => s.eventId === eventId);
              const s = rally.shots[i];
              if (s) shot.textContent = `Shot ${i + 1} · ${s.hitter} ${s.label} · ${root.BVRallyLabeler.formatSeconds(s.timeMs / 1000)}`;
            }
          }), shot);
        }
        show(match.rallies.find(r => r.id === page.error)?.id || match.rallies.find(r => r.scoreValid && ['A','B'].includes(r.result))?.id || match.rallies[0].id);
        return el('div', {}, [picker, detail]);
      });
      panel.appendChild(status);
      panel.appendChild(comparison);
      rememberFocus(panel, page);
      return panel;
    }
    return { mount };
  }
  root.BVReviewView = { create };
})(globalThis);
