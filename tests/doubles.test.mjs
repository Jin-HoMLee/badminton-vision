import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../src/review-tools/doubles.js';

const doubles = globalThis.BVDoubles;
// Approved Doubles review example: the host supplies filtered outcomes, not scores.
function opening(number, player, servingWon, server = 'A1') {
  const startMs = 12000 * number;
  const shots = [['Serve', server], ['Lift', server[0] === 'A' ? 'B2' : 'A2'], ['Smash', player]];
  return {
    rallyId: `interval-${startMs}`, number, startMs, endMs: startMs + 7400,
    format: 'Doubles', side: server[0], servingWon,
    shots: shots.map(([shot, player], i) => ({ id: `hit-${startMs}-${i}`, shot, player, start: startMs / 1000 + [0, .86, 1.95][i] }))
  };
}
const snapshot = {
  videoKey: 'youtube:practice', reviewId: 'practice-match', version: 3,
  eligibleOpenings: [opening(4, 'A2', true), opening(8, 'A2', true), opening(15, 'A2', false),
    opening(18, 'B1', true, 'B2'), opening(20, 'B2', true, 'B1'),
    opening(6, 'A1', true), opening(7, 'A1', false), opening(12, 'B2', true, 'B2'), opening(14, 'B1', false, 'B1')]
};

test('Doubles split follows the filtered openings when rally 22 is decided and undone', () => {
  const counts = input => doubles.split(input).map(({ role, wins, rows }) => [role, wins, rows.length]);
  const before = [['partner', 4, 5], ['server', 2, 4]];
  assert.deepEqual(counts(snapshot), before);
  const after = { ...snapshot, eligibleOpenings: [...snapshot.eligibleOpenings, opening(22, 'A2', true)] };
  assert.deepEqual(counts(after), [['partner', 5, 6], ['server', 2, 4]]);
  assert.deepEqual(counts(snapshot), before);
});

test('Doubles hides singles and separates unknown or opposing hitters from either role', () => {
  const singles = { ...opening(1, 'A', true, 'A'), format: 'Singles' };
  assert.equal(doubles.render({ eligibleOpenings: [singles] }, {}), null);
  const unknown = [opening(2, '', true), opening(3, 'B2', false), opening(5, 'A2', true, '')];
  const excluded = opening(17, 'A2', undefined);
  assert.deepEqual(doubles.split({ eligibleOpenings: [singles, ...unknown], unknownHitters: [excluded] }),
    [{ role: 'unknown', rows: [...unknown, excluded], wins: null }]);
});

test('Doubles notes follow identities across ends, not numbers, replaced shots or changed bounds', () => {
  const row = opening(18, 'B1', true, 'B2');
  const target = { player: 'B2', x: .6, y: .25 };
  const note = { ref: doubles.reference(snapshot, row), formation: 'unsure', suggestedTarget: target };
  const saved = { ...snapshot, version: 4, annotations: { doubles: { [row.rallyId]: note } } };
  assert.deepEqual(doubles.annotation(saved, { ...row, number: 19, end: 'far' }), { formation: 'unsure', suggestedTarget: target });
  for (const change of [{ startMs: row.startMs + 100 }, { endMs: row.endMs - 100 }, { rallyId: 'other' },
    { shots: opening(18, 'B2', true, 'B2').shots }, { shots: row.shots.map(s => ({ ...s, id: 'new-' + s.id })) }]) {
    assert.equal(doubles.annotation(saved, { ...row, ...change }), null);
  }
  assert.equal(doubles.annotation({ ...saved, reviewId: 'replacement' }, row), null);
  for (const change of [{ player: 'B1' }, { y: 1.2 }]) {
    note.suggestedTarget = { ...target, ...change };
    assert.equal(doubles.annotation(saved, row).suggestedTarget, null);
  }
});

test('Suggested cover stays inside the serving half with the net above the baseline', () => {
  const court = { left: 20, top: 100, width: 183, height: 201 };
  assert.deepEqual(doubles.courtPoint(court, 20, 100), { x: 0, y: 0 });
  assert.deepEqual(doubles.courtPoint(court, 111.5, 150.25), { x: .5, y: .25 });
  assert.deepEqual(doubles.courtPoint(court, 250, 320), { x: 1, y: 1 });
});
