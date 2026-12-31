import assert from 'node:assert/strict';
import test from 'node:test';
import '../src/ui.js';
import '../src/rally-labeler.js';
import '../src/review-tools/bookmarks.js';

// The approved Bookmarks example uses these rally numbers, times and point winners.
const question = 'When should I move forward as my partner smashes?';
function match() {
  const rallies = [[4, 84, 'B'], [8, 196, 'A'], [15, 462, 'B'], [22, 634, '']].map(([number, seconds, winner]) => ({
    intervalId: `cut-${number}`, number, startMs: seconds * 1000, endMs: seconds * 1000 + 4000,
    complete: Boolean(winner), pendingHits: [], scoreValid: Boolean(winner), result: winner && `Pair ${winner} won`
  }));
  return { videoKey: 'youtube:practice', reviewId: 'first-review', version: 1, rallies, annotations: {} };
}

class Element {
  nodeType = 1;
  children = [];
  attributes = {};
  events = {};
  textContent = '';
  constructor(tag) { this.tag = tag; }
  appendChild(node) { this.children.push(node); }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  addEventListener(name, fn) {
    const prior = this.events[name];
    this.events[name] = prior ? event => { prior(event); fn(event); } : fn;
  }
  get text() { return this.textContent + this.children.map(node => node.text).join(''); }
  all() { return [this, ...this.children.flatMap(child => child.all())]; }
  find(label) {
    const node = this.all().find(n => n.attributes['aria-label'] === label || n.tag === label || (n.tag === 'button' && n.text === label));
    assert.ok(node, `Expected ${label} in ${this.text}`);
    return node;
  }
  click(label) {
    const button = this.find(label);
    assert.ok(!button.disabled);
    button.events.click();
  }
}

globalThis.document = {
  createElement: tag => new Element(tag), createElementNS: (_, tag) => new Element(tag),
  createTextNode: text => Object.assign(new Element('#text'), { textContent: text })
};

function host(snapshot = match()) {
  const history = [], requests = [];
  const actions = {
    editAnnotation(context, key, patch) {
      assert.deepEqual(context, { videoKey: snapshot.videoKey, reviewId: snapshot.reviewId, version: snapshot.version });
      assert.equal(key, 'bookmarks');
      history.push(snapshot.annotations[key]);
      snapshot.annotations[key] = { videoKey: snapshot.videoKey, items: [], ...snapshot.annotations[key], ...patch };
      snapshot.version++;
    },
    undoBookmarks(context) {
      requests.push(['undo', context]);
      snapshot.annotations.bookmarks = history.pop();
    },
    compare: (...args) => requests.push(['compare', ...args]),
    openEditor: (...args) => requests.push(['open', ...args])
  };
  const view = () => BVBookmarks.render({ ...snapshot, canUndoBookmarks: history.length > 0 }, actions);
  function toggle(number) {
    const node = BVBookmarks.renderToggle(snapshot, actions, `cut-${number}`);
    node.click('button');
    return node;
  }
  function ask(value) {
    const field = view().find('textarea');
    field.value = value;
    field.events.input();
    field.events.change();
  }
  const order = () => BVBookmarks.project(snapshot).rows.map(row => row.ref.intervalId);
  return { snapshot, requests, view, toggle, ask, order };
}

test('Bookmarks: compare the original pair and reorder the submitted three without replacing one on overflow', () => {
  const { snapshot, view, toggle, requests, order } = host();
  assert.deepEqual(order(), []);
  toggle(8);
  toggle(15);
  snapshot.rallies.reverse();
  assert.match(view().text, /3:16Pair A won.*7:42Pair B won/);
  view().click('Compare Rally 8 and Rally 15');
  const context = { videoKey: 'youtube:practice', reviewId: 'first-review', version: 3 };
  const eight = { reviewId: 'first-review', intervalId: 'cut-8', startMs: 196000, endMs: 200000 };
  view().click('Open editor for Rally 8');
  assert.deepEqual(requests, [
    ['compare', context, [eight, { ...eight, intervalId: 'cut-15', startMs: 462000, endMs: 466000 }]],
    ['open', context, eight]
  ]);
  toggle(4);
  assert.equal(view().find('Move Rally 4 up').text, 'Move Rally 4 up', 'Approved review tools include a visible-name alternative');
  view().click('Move Rally 4 up');
  view().click('Move Rally 4 up');
  assert.match(toggle(22).text, /Remove one to make room/);
  assert.deepEqual(order(), ['cut-4', 'cut-8', 'cut-15']);
  view().click('Compare Rally 4 and Rally 15');
  assert.deepEqual(requests.at(-1)[2].map(ref => ref.intervalId), ['cut-4', 'cut-15']);
  view().click('Move Rally 4 down');
  toggle(15);
  assert.deepEqual(order(), ['cut-8', 'cut-4']);
});

test('Bookmarks: reload literal questions, keep them on clear and request undo for this video only', () => {
  const h = host();
  h.toggle(8);
  h.toggle(22);
  const literal = `<img src=x onerror="alert(1)"> & ${question}`.padEnd(120, '?');
  h.ask(literal);
  h.ask(literal + '!');
  const { snapshot, view, requests, order } = host(JSON.parse(JSON.stringify(h.snapshot)));
  assert.equal(view().find('textarea').value, literal);
  assert.ok(!view().all().some(node => node.tag === 'img'));
  assert.match(view().text, /Result unknownIncomplete/);
  view().click('Remove Rally 8');
  view().click('Clear bookmarks');
  assert.deepEqual(order(), []);
  assert.equal(view().find('textarea').value, literal);
  view().click('Undo');
  assert.deepEqual(requests, [['undo', { videoKey: 'youtube:practice', reviewId: 'first-review', version: 6 }]]);
  assert.deepEqual(order(), ['cut-22']);
  snapshot.videoKey = 'youtube:another';
  assert.deepEqual(order(), []);
  assert.equal(view().find('textarea').value, '');
});

test('Bookmarks: retiming, removal and replacement with reused IDs require explicit reconnection', () => {
  const h = host();
  h.toggle(8);
  h.toggle(15);
  h.ask(question);
  h.snapshot.rallies.find(r => r.number === 8).endMs += 100;
  h.snapshot.rallies = h.snapshot.rallies.filter(r => r.number !== 15);
  const { snapshot, view, toggle, requests } = host(structuredClone(h.snapshot));
  assert.match(view().text, /Rally changed.*Rally missing/);
  assert.doesNotMatch(view().text, /Open editor|Compare/);
  snapshot.rallies = match().rallies;
  snapshot.reviewId = 'imported';
  assert.match(toggle(8).text, /Reconnect/);
  assert.doesNotMatch(view().text, /Open editor|Compare/);
  const list = view();
  const picker = list.find('New rally for bookmark at 3:16');
  assert.ok(list.find('Reconnect').disabled);
  assert.doesNotMatch(picker.text, /Rally 15/);
  picker.value = 'cut-4';
  picker.events.change();
  list.click('Reconnect');
  assert.equal(requests.length, 0);
  assert.equal(view().find('textarea').value, question);
  view().click('Open editor for Rally 4');
  assert.deepEqual(requests[0][2], { reviewId: 'imported', intervalId: 'cut-4', startMs: 84000, endMs: 88000 });
  assert.match(view().text, /7:42Rally changed/);
});
