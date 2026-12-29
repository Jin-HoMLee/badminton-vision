import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import api from '../src/rally-labeler.js';

// Manual score lookup: the deciding-game example starts mid-game, without a prior point history.
const { broadcasts: [sample] } = JSON.parse(readFileSync('corpus/rally-review.json'));
const doc = api.normalizeDocument({ source: { id: sample.broadcast, videoKey: `youtube:${new URL(sample.url).searchParams.get('v')}` }, intervals: sample.evidence.filter(row => row.action !== 'removal') });
const ids = doc.intervals.map(row => row.id);
const anchor = { game: 3, before: [20, 20] };
const mark = (book, i, change, rule) => api.recordScore(doc, book, ids[i], change, rule);

test('score at serve counts points at the end, not during play or on rewind', () => {
  const book = mark(mark(null, 0, anchor), 0, { result: 'A' });
  const rows = api.scoreRows(doc, book);
  const { startSec, endSec } = doc.intervals[0].original;
  for (const [time, expected] of [[startSec - 1, null], [startSec, [20, 20]], [endSec, [21, 20]], [endSec + 1, [21, 20]], [endSec - 1, [20, 20]]]) {
    assert.deepEqual(api.scoreAt(rows, 3, time), expected);
  }
  assert.deepEqual(rows[1].hint, [21, 20]);
  assert.equal(rows[1].before, null);
  assert.equal(rows[2].hint, null);
  assert.equal(api.scoreRows(doc, book, 'blank')[1].hint, null);
  assert.equal(api.scoreRows(doc, mark(book, 1, { result: 'B' }, 'blank'))[1].before, null);
});

test('let repeats, corrections stop at independent entries, and clear breaks lookup', () => {
  let book = mark(null, 0, { ...anchor, result: 'let' });
  book = mark(book, 1, { result: 'B' });
  book = mark(book, 2, { result: 'A' });
  book = mark(book, 3, { game: 3, before: [25, 24] });
  const before = b => api.scoreRows(doc, b).slice(0, 4).map(row => row.before);
  assert.deepEqual(before(book), [[20, 20], [20, 20], [20, 21], [25, 24]]);
  assert.deepEqual(before(mark(book, 0, { result: 'A' })), [[20, 20], [21, 20], [21, 21], [25, 24]]);
  assert.deepEqual(before(mark(book, 0, { result: null })), [[20, 20], null, null, [25, 24]]);
  assert.equal(api.scoreRows(doc, mark(book, 1, { result: null }))[1].before, null);
});

test('a link cannot follow an ordinal across changed timing, a gap, overlap or another review', () => {
  const book = mark(mark(null, 0, { ...anchor, result: 'A' }), 1, { result: 'B' });
  for (const edit of [
    d => d.intervals[0].corrected.endSec--,
    d => d.intervals[0].action = 'unresolved',
    d => d.intervals[0].action = 'removal',
    d => d.intervals[0].corrected.endSec = d.intervals[1].original.startSec + 1,
    d => d.intervals[0].id = 'replacement',
    d => d.source.id = 'other-review',
    d => d.source.videoKey = 'youtube:other'
  ]) {
    const changed = structuredClone(doc);
    edit(changed);
    const rows = api.scoreRows(api.normalizeDocument(changed), book);
    assert.equal(rows[1].before, null, String(edit));
    assert.equal(rows[1].after, null);
  }
});

// A review undo can put a removed game back after the prior game was corrected.
test('restored game order conflicts and dependent points cannot enter lookup', () => {
  const second = mark(null, 1, { game: 2, before: [8, 7], result: 'B' });
  const linked = mark(second, 2, { result: 'A' });
  const removed = api.removeInterval(doc, ids[1], { comment: 'Replay' });
  const changed = api.recordScore(removed, linked, ids[0], anchor);
  const restored = api.scoreRows(doc, changed);
  assert.deepEqual(restored.slice(1, 3).map(row => [row.game, row.before, row.stale]), [[null, null, true], [null, null, true]]);
  assert.equal(api.scoreAt(restored, 2, Infinity), null);
});
