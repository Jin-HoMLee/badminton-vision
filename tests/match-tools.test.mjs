import test from 'node:test';
import assert from 'node:assert/strict';
import { savedPractice } from './review-match.mjs';
import { matchWorker } from './match-worker.mjs';
import '../src/fixtures.js';
import '../src/state.js';
import '../src/ui.js';
import '../src/review-tools/openings.js';
import '../src/review-tools/bookmarks.js';
import '../src/review-tools/doubles.js';
import '../src/review-tools/errors.js';
import '../src/review-tools/rally-check.js';
import '../src/review-tools/match.js';

const { snapshot, doubles, context, ref } = BVMatchTools;
function session() {
  const storage = { bvState: savedPractice() };
  const key = storage.bvState.videoKey;
  const { send } = matchWorker(storage);
  const read = () => snapshot(storage.bvState, key, 'active');
  const note = (kind, value, extra = {}) => ({ type: 'REVIEW_NOTE', key, command: { context: context(read()), kind, value, ...extra } });
  function edit(state, version) {
    return { type: 'STORE_MATCH', key, state, checks: read().confirmations, previous: read().version, version };
  }
  return { storage, key, read, send, note, edit };
}

// Approved combined match: both tools use the same confirmed and decided points.
test('confirming and scoring 22 updates only the partner split, then score undo restores both totals', async () => {
  const { storage, key, read, send, edit } = session();
  function counts() {
    const saved = read();
    const [opening] = BVOpenings.selectOutcomes(saved).patterns;
    return [[opening.wins, opening.decided], ...BVDoubles.split(doubles(saved)).map(g => [g.role, g.wins, g.rows.length])];
  }
  const original = [[6, 9], ['partner', 4, 5], ['server', 2, 4]];
  assert.deepEqual(counts(), original);
  const rally = read().rallies[21];
  assert.equal(await send({ type: 'CHECK_OPENING', key, rally: rally.id, version: '', previous: '',
    signature: BVAnalysis.opening(rally.group, key).signature }), true);
  const before = structuredClone(storage.bvState);
  const scored = structuredClone(before);
  scored.scoresByVideo[key] = BVRallyLabeler.recordScore(scored.rallyReviewsByVideo[key], scored.scoresByVideo[key], rally.id, { result: 'A' });
  assert.equal(await send(edit(scored, 'scored')), true);
  assert.deepEqual(counts(), [[7, 10], ['partner', 5, 6], ['server', 2, 4]]);
  assert.equal(await send(edit(before, 'undo')), true);
  assert.deepEqual(counts(), original);
});

// Approved private review: overlapping saves must not replace another tab's notes or silently reconnect them.
test('queued bookmark, timing edit and review replacement preserve the question and reject stale identities', async () => {
  const { storage, key, read, send, note, edit } = session();
  const question = 'When should I move forward as my partner smashes?';
  const items = [4, 8, 15].map(n => ref(read(), read().rallies[n - 1]));
  const late = note('bookmarks', { question: 'Old tab' });
  const changed = structuredClone(storage.bvState);
  changed.rallyReviewsByVideo[key] = BVRallyLabeler.resizeInterval(changed.rallyReviewsByVideo[key], items[1].intervalId, 'end', 200.1);
  const saves = [send(note('bookmarks', { items, question })), send(edit(changed, 'cut')), send(late)];
  assert.deepEqual(await Promise.all(saves), [true, true, false]);
  const marks = () => BVBookmarks.project(read());
  assert.deepEqual(marks().rows.map(row => row.status), ['current', 'stale', 'current']);
  assert.ok(await send(note('bookmarks', { items: [] })));
  assert.equal(await send(note('bookmarks', { items: items.slice(1) }, { remove: true })), false);
  assert.ok(await send(note('bookmarks', { items }, { remove: true })));
  assert.equal(marks().rows[1].status, 'stale');
  assert.equal(marks().rows[1].rally, undefined);
  const stale = note('bookmarks', { items: [] });
  const imported = savedPractice();
  imported.reviewEpochs = { [key]: 'new-import' };
  assert.equal(await send(edit(imported, 'replace')), true);
  assert.equal(await send(stale), false);
  assert.equal(marks().question, question);
  assert.ok(marks().rows.every(row => row.status === 'stale'));
  const rejected = note('bookmarks', { question: '' });
  const other = { videoKey: 'youtube:other', videoUrl: 'https://www.youtube.com/watch?v=other' };
  assert.equal(await send({ type: 'STORE_MATCH', state: other }), true);
  assert.equal(await send(rejected), false);
  assert.equal(read(), null);
  assert.equal(await send({ type: 'STORE_MATCH', state: imported }), true);
  delete storage.bvState.rallyReviewsByVideo[key];
  assert.equal(await send(rejected), false);
  assert.equal(storage.bvState.reviewNotesByVideo[key].bookmarks.question, question);
});

// Approved example: private court suggestions and the reason for a miss never rewrite evidence.
test('formation, cover, breaks and two pressure links survive unrelated edits, not changed shots', async () => {
  const { storage, key, read, send, note, edit } = session();
  const before = structuredClone(storage.bvState);
  const gap = BVRallyCheck.inspect(read()).find(check => check.gap).gap;
  assert.equal(await send(note('breaks', gap)), true);
  assert.ok(!BVRallyCheck.inspect(read()).some(c => c.gap?.leftId === gap.leftId));
  for (const number of [6, 7]) {
    const row = doubles(read()).eligibleOpenings.find(r => r.number === number);
    const target = { player: number === 6 ? 'A1' : 'A2', x: 0.6, y: 0.4 };
    const value = { ref: BVDoubles.reference(read(), row), patch: { formation: 'front-back', suggestedTarget: target } };
    assert.equal(await send(note('doubles', value, { id: row.rallyId })), true);
    assert.deepEqual(BVDoubles.annotation(read(), row), value.patch);
  }
  for (const number of [15, 28]) {
    const rally = read().rallies[number - 1], id = rally.id;
    const current = () => ({ ...read(), rallyId: id });
    async function change(action) {
      const value = BVReviewErrors.edit(current(), action);
      assert.equal(await send(note('errors', value, { id, key: BVReviewErrors.select(current()).current.key })), true);
    }
    await change({ type: 'miss', eventId: rally.shots[4].eventId });
    await change({ type: 'call', call: 'forced' });
    await change({ type: 'pressure', eventId: rally.shots[3].eventId });
    assert.equal(BVReviewErrors.select(current()).current.pressure.label, 'Block');
    if (number === 28) {
      await change({ type: 'call', call: 'unforced' });
      assert.equal(read().annotations.errors[id].pressure, null);
    }
  }
  const revised = structuredClone(storage.bvState);
  const unchanged = structuredClone(revised);
  delete unchanged.reviewNotesByVideo[key];
  assert.deepEqual(unchanged, before);
  for (const labels of [revised.manualLabelsByVideo[key], revised.manualLabels]) {
    labels.find(r => r.eventId === 'hit-464.66').shot = 'Drive';
  }
  assert.equal(await send(edit(revised, 'relabel')), true);
  assert.equal(BVReviewErrors.select({ ...read(), rallyId: 'serve-462' }).current.stale, true);
});

// Rally check: a break has its own revision, so checking the match version alone misses this race.
test('only the first queued decision for a gap commits in either order', async () => {
  for (const breakFirst of [true, false]) {
    const { storage, key, read, send, note, edit } = session();
    const { gap } = BVRallyCheck.inspect(read()).find(check => check.gap);
    const state = structuredClone(storage.bvState);
    const start = gap.startMs / 1000 + 1;
    state.rallyReviewsByVideo[key] = BVRallyLabeler.addInterval(state.rallyReviewsByVideo[key], start, start + 2, { id: 'pending' });
    const add = { ...edit(state, 'added'), gaps: [{ id: 'pending', gap }] };
    const mark = note('breaks', gap);
    assert.deepEqual(await Promise.all((breakFirst ? [mark, add] : [add, mark]).map(send)), [true, false]);
    assert.equal(read().rallies.some(row => row.id === 'pending'), !breakFirst);
    assert.equal(read().breaks.length, Number(breakFirst));
  }
});
