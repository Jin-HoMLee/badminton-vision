(function (root) {
  'use strict';
  const ms = seconds => Math.round(seconds * 1000);
  // Extension storage may reorder object keys, but bookmark order is meaningful.
  function same(a, b) {
    if (a === b) return true;
    if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length && keys.every(k => Object.hasOwn(b, k) && same(a[k], b[k]));
  }

  function snapshot(raw, videoKey, scope) {
    const doc = root.BVState.lookupSavedReview(raw, videoKey, scope).document;
    if (!doc) return null;
    const api = root.BVRallyLabeler, analysis = root.BVAnalysis;
    const notes = raw.reviewNotesByVideo?.[videoKey];
    const annotations = notes?.schema === 1 ? notes : {};
    const reviewId = JSON.stringify([doc.source.id, raw.reviewEpochs?.[videoKey] || '']);
    const records = analysis.normalizeManualLabels(raw, { videoKey, manualScope: analysis.videoScope(videoKey), fixtureRows: root.BVFixtures.strokes });
    const scores = api.scoreRows(doc, raw.scoresByVideo?.[videoKey]);
    const rows = api.shotRows(doc, false);
    const groups = analysis.groupLabels(rows, records).groups;
    const byId = new Map(groups.map(g => [g.id, g]));
    const rallies = scores.filter(row => row.bounds).map(score => {
      const { id, number, bounds, eligible, result } = score;
      const startMs = ms(bounds.startSec), endMs = ms(bounds.endSec);
      const group = byId.get(id) || { id, start: startMs, end: endMs, items: [] };
      return { id, intervalId: id, number, startMs, endMs, score, group, conflict: !byId.has(id),
        reviewed: eligible, complete: eligible, scoreValid: eligible && !score.stale, result,
        shots: [], pendingHits: [], annotations: { error: annotations.errors?.[id] } };
    });
    const owners = new Map();
    for (const rally of rallies) for (const item of rally.group.items) owners.set(item.record, rally);
    const shots = records.filter(r => !r.invalidStart && Number.isFinite(r.startSec)).map(record => {
      const owner = owners.get(record), hitter = analysis.hitter(record.original), atMs = ms(record.startSec);
      const shot = { eventId: record.eventId, timeMs: atMs, atMs, hitter, side: hitter?.[0], label: record.label,
        rallyId: owner?.id, valid: !!owner && !record.invalidEnd };
      owner?.shots.push(shot);
      return shot;
    });
    const pendingHits = root.BVState.hitsForVideo(raw, videoKey).map(hit => {
      const owner = rallies.find(r => hit.timeMs >= r.startMs && hit.timeMs < r.endMs);
      const event = { eventId: hit.id, atMs: hit.timeMs, timeMs: hit.timeMs, rallyId: owner?.id };
      owner?.pendingHits.push(event);
      return event;
    });
    for (const rally of rallies) rally.shots.sort((a, b) => a.timeMs - b.timeMs);
    const range = doc.source.reviewWindow;
    return { videoKey, reviewId, version: raw.matchVersions?.[videoKey] || '', revision: annotations.revision || 0,
      confirmations: raw.openingsByVideo?.[videoKey] || {}, annotations, breaks: annotations.breaks || [],
      rallies, shots, pendingHits, window: { startMs: ms(range.startSec), endMs: ms(range.endSec) } };
  }

  function doubles(match) {
    const eligibleOpenings = [], unknownHitters = [];
    for (const row of root.BVOpenings.selectOutcomes(match).rows) {
      const { rally, opening, format, side, won } = row;
      const item = { rallyId: rally.id, number: rally.number, startMs: rally.startMs, endMs: rally.endMs,
        shots: opening.shots, format, side, servingWon: won };
      if (!row.reason) eligibleOpenings.push(item);
      else if (rally.reviewed && format === 'Doubles' && opening.shots.length === 3 && !opening.shots[2].player) unknownHitters.push(item);
    }
    return { ...match, eligibleOpenings, unknownHitters };
  }

  function context(match) {
    const { videoKey, reviewId, version, revision, confirmations } = match;
    return { videoKey, reviewId, version, revision, confirmations };
  }

  function ref(match, rally) {
    return { reviewId: match.reviewId, intervalId: rally.id, startMs: rally.startMs, endMs: rally.endMs };
  }

  // The worker and the editor must distinguish a rejected stale write from a
  // storage failure on the same base, including note-only changes to a gap.
  function matchesEditBase(raw, message) {
    const { key, reviewBase, previous, checks, replacement, gaps } = message;
    if (previous !== (raw.matchVersions?.[key] || '') || !same(checks, raw.openingsByVideo?.[key] || {})) return false;
    if (reviewBase && !same(reviewBase, [raw.reviewEpochs?.[key] || '', raw.rallyReviewsByVideo?.[key] || null])) return false;
    if (replacement) {
      const saved = raw.reviewNotesByVideo?.[key];
      if ((saved?.revision || 0) !== replacement.base || (saved && saved.schema !== 1)) return false;
    }
    if (!gaps?.length) return true;
    const match = snapshot(raw, key, 'specified');
    const available = match && root.BVRallyCheck.inspect(match);
    return gaps.every(({ gap }) => available?.some(item => item.gap && same(item.gap, gap)));
  }

  // Reconstruct proposals from the worker's saved evidence, not the sender's view.
  function update(match, command) {
    if (!match || !same(context(match), command.context)) return null;
    const { kind, id, value } = command;
    const notes = { ...match.annotations, schema: 1, revision: match.revision + 1 };
    if (kind === 'bookmarks') {
      const list = notes.bookmarks?.videoKey === match.videoKey ? notes.bookmarks : { videoKey: match.videoKey, items: [], question: '' };
      const { items = list.items, question = list.question } = value;
      if (!Array.isArray(items) || items.length > 3 || new Set(items.map(i => i.intervalId)).size !== items.length ||
          typeof question !== 'string' || question.length > 120) return null;
      if (command.remove && !same(items, notes.previousBookmarks)) return null;
      if (!command.remove && !items.every(item => list.items.some(old => same(old, item)) || match.rallies.some(r => same(ref(match, r), item)))) return null;
      if (command.remove) delete notes.previousBookmarks;
      else notes.previousBookmarks = list.items;
      notes.bookmarks = { videoKey: match.videoKey, items, question };
    } else if (kind === 'breaks') {
      if (!root.BVRallyCheck.inspect({ ...match, breaks: [] })?.some(check => check.gap && same(check.gap, value))) return null;
      notes.breaks = match.breaks.filter(gap => !same(gap, value));
      if (!command.remove) notes.breaks.push(value);
    } else if (kind === 'doubles') {
      const row = doubles(match).eligibleOpenings.find(r => r.rallyId === id && r.format === 'Doubles');
      if (!row || !value.ref || !same(root.BVDoubles.reference(match, row), value.ref)) return null;
      const old = root.BVDoubles.annotation(match, row);
      const { formation = old?.formation ?? null, suggestedTarget = old?.suggestedTarget ?? null } = value.patch;
      const target = suggestedTarget && { player: suggestedTarget.player, x: suggestedTarget.x, y: suggestedTarget.y };
      const note = { ref: value.ref, formation, suggestedTarget: target };
      notes.doubles = { ...notes.doubles, [id]: note };
      if (!same(root.BVDoubles.annotation({ ...match, annotations: notes }, row), { formation, suggestedTarget: target })) return null;
    } else if (kind === 'errors') {
      const rally = match.rallies.find(r => r.id === id);
      if (!rally) return null;
      const probe = { ...match, rallyId: id, rallies: [{ ...rally, annotations: { error: value } }] };
      const row = root.BVReviewErrors.select(probe).current;
      if (!row.eligible || !same(row.key, command.key)) return null;
      notes.errors = { ...notes.errors };
      if (value === null) delete notes.errors[id];
      else {
        if (row.stale || !row.miss) return null;
        const normalized = root.BVReviewErrors.edit(probe, { type: 'miss', eventId: row.miss.eventId });
        if (row.call) Object.assign(normalized, root.BVReviewErrors.edit(probe, { type: 'call', call: row.call }));
        if (!same(normalized, value)) return null;
        notes.errors[id] = normalized;
      }
    } else return null;
    return notes;
  }
  root.BVMatchTools = { snapshot, doubles, context, ref, update, same, matchesEditBase };
})(globalThis);
