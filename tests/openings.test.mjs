import assert from 'node:assert/strict';
import test from 'node:test';
import { match } from './openings-match.mjs';
import '../src/ui.js';
import '../src/review-tools/openings.js';

const { selectOutcomes, contacts } = BVOpenings;
function tally(snapshot, filters) {
  return selectOutcomes(snapshot, filters).patterns.map(p => [p.wins, p.decided, p.losses]);
}

// Approved Openings example: score changes, undo and comparison must use the current review.
test('partner and server share a pattern; checking 22 and changing only its score refreshes the count', () => {
  const initial = match();
  const before = structuredClone(initial);
  const { patterns, excluded } = selectOutcomes(initial);
  assert.deepEqual(tally(initial), [[6, 9, 3]]);
  assert.equal(patterns[0].rows.length, 12);
  assert.deepEqual(excluded.map(row => row.reason), ['Let', 'Not confirmed', 'No result', 'No result', 'Not confirmed']);
  assert.deepEqual(initial, before);
  const edited = structuredClone(initial);
  const rally = edited.rallies.find(r => r.number === 22);
  edited.confirmations[rally.group.id] = BVAnalysis.opening(rally.group, edited.videoKey).signature;
  assert.deepEqual(tally(edited), [[6, 9, 3]]);
  rally.score.result = 'A';
  assert.deepEqual(tally(edited), [[7, 10, 3]]);
  rally.score.result = 'B';
  assert.deepEqual(tally(edited), [[6, 10, 4]]);
  assert.deepEqual(tally(initial), [[6, 9, 3]]);
});

test('B serving counts B points, not the last hitter; game includes undecided rows but not unassigned ones', () => {
  const snapshot = match({ side: 'B', singles: true });
  assert.deepEqual(tally(snapshot, { side: 'B', format: 'Singles' }), [[3, 9, 6]]);
  snapshot.game = 1;
  assert.deepEqual(tally(snapshot), [[1, 6, 5]]);
  assert.deepEqual(selectOutcomes(snapshot).excluded.map(row => row.rally.number), [19, 22]);
  assert.deepEqual(selectOutcomes(snapshot, { game: 2 }).excluded.map(row => row.rally.number), [26, 37]);
  assert.deepEqual(tally(snapshot, { game: null }), [[0, 0, 0]]);
  assert.deepEqual(tally(snapshot, { game: 3 }), []);
});

test('blank service details, return, third shot and format split otherwise identical patterns', () => {
  const snapshot = match();
  const variants = [match({ placement: '' }), match({ type: '' }), match({ singles: true }), match(), match()];
  variants.forEach((source, i) => {
    const row = source.rallies[i];
    if (i === 3) row.group.items[1].record.label = 'Drive';
    if (i === 4) row.group.items[2].record.label = 'Drop';
    snapshot.rallies[i] = row;
    snapshot.confirmations[row.group.id] = BVAnalysis.opening(row.group, snapshot.videoKey).signature;
  });
  assert.equal(selectOutcomes(snapshot).patterns.length, 6);
  for (const [filters, number] of [[{ placement: '' }, 6], [{ type: '' }, 7], [{ format: 'Singles' }, 8], [{ reply: 'Drive' }, 15], [{ third: 'Drop' }, 19]]) {
    assert.deepEqual(selectOutcomes(snapshot, filters).rows.map(row => row.rally.number), [number]);
  }
});

test('edits, missing shots, conflicts, removed rallies and pending hits through contact three stay out', () => {
  const snapshot = match();
  const [cut, label, missing, pending, , conflict, removed, , , stale, absent, later] = snapshot.rallies;
  cut.group.start--;
  label.group.items[2].record.eventId = 'replacement';
  missing.group.items.length = 2;
  snapshot.pendingHits.push({ timeMs: pending.group.start + 1950 }, { timeMs: later.group.start + 1951 });
  conflict.conflict = true;
  removed.removed = true;
  stale.score.stale = true;
  delete absent.score;
  assert.deepEqual(tally(snapshot), [[0, 1, 1]]);
  const reasons = new Map(selectOutcomes(snapshot).excluded.map(row => [row.rally, row.reason]));
  assert.equal(reasons.get(cut), 'Not confirmed');
  assert.equal(reasons.get(label), 'Not confirmed');
  assert.match(reasons.get(missing), /third shot/);
  assert.match(reasons.get(pending), /Label the hit/);
  assert.equal(reasons.get(conflict), 'Conflicting records');
  assert.equal(reasons.get(removed), 'Removed rally');
  assert.equal(reasons.get(stale), 'Check score');
  assert.equal(reasons.get(absent), 'No result');
});

test('comparison keeps event identities, real times, and a pending contact in its place', () => {
  const snapshot = match();
  const rows = selectOutcomes(snapshot).rows;
  snapshot.pendingHits.push({ timeMs: 197000 });
  assert.deepEqual(contacts(snapshot, rows[2]).slice(2, 4), [
    { ms: 197000, label: 'Pending hit' }, { ms: 197950, id: 'hit-197.95', label: 'Smash', player: 'A2' }
  ]);
  assert.equal(contacts(snapshot, rows[4]).length, 3);
});
