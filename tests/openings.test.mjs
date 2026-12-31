import assert from 'node:assert/strict';
import test from 'node:test';
import { match } from './openings-match.mjs';
import '../src/ui.js';
import '../src/review-tools/openings.js';

const { selectOutcomes, renderComparison } = BVOpenings;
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
  assert.equal(patterns[0].matches.length, 14);
  assert.deepEqual(patterns[0].matches.filter(row => row.reason).map(row => row.rally.number), [19, 22, 26, 35, 37]);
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

// Exercise the actual UI builders; browser layout and keyboard navigation need a browser.
function element(tag) {
  return {
    nodeType: 1, tag, children: [], style: {},
    appendChild(child) { this.children.push(child); },
    setAttribute(key, value) { this[key] = value; },
    addEventListener(key, listener) { this[key] = listener; },
    get textContent() { return this.children.map(child => child.textContent).join(''); }
  };
}

test('comparison keeps pending hits unnumbered and only the explicit serve buttons request a jump', t => {
  globalThis.document = { createElement: element, createElementNS: (_, tag) => element(tag), createTextNode: textContent => ({ textContent }) };
  t.after(() => { delete globalThis.document; });
  const snapshot = match();
  const pair = snapshot.rallies.filter(r => [8, 15].includes(r.number));
  snapshot.pendingHits.push({ timeMs: 198200 });
  const { group, score } = pair[1];
  group.start = 3601000;
  group.end = 3605000;
  score.bounds = { startSec: 3601, endSec: 3605 };
  for (const { record } of group.items) record.startSec += 3139;
  snapshot.confirmations[group.id] = BVAnalysis.opening(group, snapshot.videoKey).signature;
  group.items[4].record.startSec = null;
  const jumps = [];
  const view = renderComparison(snapshot, pair.map(r => r.group.id), {
    openEditor() {}, bookmark() {}, goToServe: rally => jumps.push(rally.group.id)
  });
  const [left, right, first, second] = view.children;
  assert.match(left.textContent, /Pending hit.*3:18\.200/);
  assert.equal(first.children.length, 5);
  assert.equal(first.children[2]['data-event-id'], 'hit-197.95');
  assert.match(first.children[2].textContent, /A2 Smash.*3:17\.950/);
  for (const list of [first, second]) assert.match(list.children[3].textContent, /Block/);
  assert.match(second.children[4].textContent, /Time unknown/);
  assert.match(second.children[0].textContent, /1:00:01\.000/);
  const buttons = [left, right].map(head => head.children.find(child => child.className === 'bo-actions').children);
  for (const group of buttons) {
    for (const control of group.filter(b => b.textContent !== 'Go to serve')) control.click();
  }
  assert.deepEqual(jumps, []);
  for (const group of buttons) group.find(b => b.textContent === 'Go to serve').click();
  assert.deepEqual(jumps, ['serve-196', 'serve-462']);
  const shorter = renderComparison(snapshot, ['serve-196', 'serve-550']).children[3];
  assert.equal(shorter.children[3].textContent, 'No shot recorded');
});

// Approved review design: a comparison uses the recorded serve, never the other rally’s type.
test('comparison pairs each named serve with its own mark and keeps an untyped shuttle plain', t => {
  globalThis.document = { createElement: element, createElementNS: (_, tag) => element(tag), createTextNode: textContent => ({ textContent }) };
  t.after(() => { delete globalThis.document; });
  const snapshot = match();
  const [first, second] = snapshot.rallies;
  delete second.group.items[0].record.original.serveType;
  const [, , left, right] = renderComparison(snapshot, [first.group.id, second.group.id]).children;
  const icons = list => list.children.map(row => row.children.find(child => child.tag === 'svg'));
  assert.match(left.children[0].textContent, /Short serve/);
  assert.deepEqual(icons(left).map(node => node['data-bso-icon']), ['Short serve', 'Lift', 'Smash', 'Block', 'Net Kill']);
  assert.equal(icons(left)[0].children[1]['data-serve'], 'S');
  assert.equal(icons(right)[0]['data-bso-icon'], 'Serve');
  assert.equal(icons(right)[0].children.length, 1);
});
