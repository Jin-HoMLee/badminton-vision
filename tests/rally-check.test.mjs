import assert from "node:assert/strict";
import { test } from "node:test";
import model from "../src/rally-labeler.js";
import "../src/review-tools/rally-check.js";

const check = globalThis.BVRallyCheck;
const saved = "897fdadc-7dc7-4b19-8f8e-db56a5b74c04";
const edited = "2788781d-df43-42ce-9882-75ba78fa020a";
const undone = "ab503f4b-4183-4436-a976-b4f3c38f53af";
// Approved Rally check example: the saved start of 22 now includes the serve,
// the next pause is 14 s, and 37 still stops just before the block.
function match() {
  return {
    videoKey: "youtube:club-final", reviewId: "club-final", version: saved,
    window: { startMs: 630000, endMs: 690000 },
    rallies: [
      { id: "short-serve", number: 22, startMs: 634000, endMs: 638000, result: "A", openingConfirmed: true },
      { id: "flat-return", number: 23, startMs: 652000, endMs: 657000 },
      { id: "smash", number: 37, startMs: 660000, endMs: 662600 }
    ],
    shots: [
      { eventId: "service", label: "Serve", atMs: 634000 },
      { eventId: "attack", label: "Smash", atMs: 661950, rallyId: "smash" },
      { eventId: "reply", label: "Block", atMs: 662660 }
    ],
    pendingHits: [{ eventId: "last", atMs: 663320 }]
  };
}

function editor(snapshot) {
  const sent = [];
  return {
    sent, current: () => snapshot, activePreview() { return this.active; },
    open(ticket) {
      this.active = ticket;
      return check.timeline(ticket, this);
    },
    dispatch(action, controls) {
      if (this.refuse === action.type) return false;
      if (controls) { this.active = action; this.controls = controls; }
      sent.push(action);
    }
  };
}

function ticket(snapshot, kind) {
  return check.ticketFor(snapshot, check.inspect(snapshot).find(item => item.kind === kind));
}

const evidence = { comment: "The final contact follows the block.", verifier: "Match reviewer", verifiedAt: "2026-12-30" };

test("Rally check: corrected 22 drops out; truncated 37 keeps ordered, ungrouped evidence", () => {
  const snapshot = match();
  const checks = check.inspect(snapshot);
  assert.deepEqual(checks.map(item => item.kind), ["gap", "end"]);
  assert.deepEqual(checks[1], { kind: "end", rallyId: "smash", saved: { startMs: 660000, endMs: 662600 }, hits: [
    { eventId: "reply", label: "Block", atMs: 662660 }, { eventId: "last", label: "Unlabelled hit", atMs: 663320 }
  ] });
  snapshot.rallies[0].startMs += 1000;
  assert.equal(check.inspect(snapshot)[0].hits[0].eventId, "service");
  snapshot.rallies[0].startMs++;
  assert.equal(check.inspect(snapshot)[0].kind, "gap");
});

test("Rally check: the one-second window excludes distant, grouped and next-serve false finishes", () => {
  const snapshot = match();
  snapshot.shots[2].rallyId = "other";
  snapshot.pendingHits[0].atMs = 663600;
  snapshot.shots.push({ eventId: "next", label: "Serve", atMs: 662700 });
  assert.deepEqual(check.inspect(snapshot)[1].hits.map(hit => hit.eventId), ["last"]);
  snapshot.pendingHits[0].atMs++;
  assert.equal(check.inspect(snapshot).length, 1);
  snapshot.pendingHits[0].atMs = 662600;
  assert.equal(check.inspect(snapshot)[1].kind, "end");
  snapshot.rallies.push({ id: "next-point", startMs: 662600, endMs: 668000 });
  assert.equal(check.inspect(snapshot).length, 1, "shared edge belongs to the later rally");
});

test("Rally check: no hits and a long pause offer separate break and pending requests, never a point", () => {
  const snapshot = match();
  snapshot.shots = snapshot.pendingHits = [];
  const before = structuredClone(snapshot);
  const gap = ticket(snapshot, "gap");
  const mark = check.request(snapshot, gap, "markBreak");
  assert.deepEqual(mark.check.gap, { videoKey: snapshot.videoKey, reviewId: snapshot.reviewId,
    leftId: "short-serve", rightId: "flat-return", startMs: 638000, endMs: 652000 });
  assert.deepEqual(mark.check.hits, []);
  const bounds = { startMs: 640000, endMs: 650000 };
  assert.deepEqual(check.request(snapshot, gap, "addPending", bounds), { ...gap, type: "addPending", status: "pending", bounds });
  assert.equal(check.request(snapshot, gap, "addPending", { ...bounds, endMs: 652001 }), null);
  assert.deepEqual(snapshot, before);
  snapshot.breaks = [mark.check.gap];
  assert.deepEqual(check.inspect(snapshot), []);
  assert.equal(check.request(snapshot, gap, "addPending", bounds), null);
  for (const change of [{ id: "replacement" }, { startMs: 651999 }]) {
    const changed = structuredClone(snapshot);
    Object.assign(changed.rallies[1], change);
    assert.equal(check.inspect(changed)[0].kind, "gap");
    assert.equal(check.request(changed, gap, "markBreak"), null);
  }
  snapshot.rallies[0].endMs = 640000;
  assert.equal(check.inspect(snapshot)[0].kind, "gap");
  snapshot.rallies[0].endMs++;
  assert.deepEqual(check.inspect(snapshot), []);
});

test("Rally check: refuse overlapping, invalid, stale or unevidenced adjustments", () => {
  const snapshot = match(), host = editor(snapshot);
  const preview = host.open(ticket(snapshot, "end"));
  const corrected = { startMs: 660000, endMs: 664000 };
  for (const startMs of [656999, -1, NaN, 660000.5, 664000, 665000]) {
    assert.equal(preview.adjust({ ...corrected, startMs }), false);
  }
  assert.equal(preview.adjust({ ...corrected, endMs: 690001 }), false);
  assert.equal(preview.save(corrected, { ...evidence, comment: "" }), false);
  for (const replacement of [{ videoKey: "other" }, { reviewId: "import" }, { version: edited }]) {
    const stale = editor({ ...snapshot, ...replacement }).open(ticket(snapshot, "end"));
    assert.equal(stale.save(corrected, evidence), false);
  }
  snapshot.shots[2].eventId = "relabelled";
  assert.equal(preview.save(corrected, evidence), false);
  snapshot.rallies[1].endMs = 660001;
  assert.equal(check.inspect(snapshot), null);
  assert.deepEqual(host.sent, []);
});

test("Rally check: timeline requests include review evidence and versioned, score-free history", () => {
  const snapshot = match(), host = editor(snapshot);
  const end = ticket(snapshot, "end");
  const preview = host.open(end);
  preview.nudge(end.check.saved, "end", 100);
  preview.cancel();
  const corrected = { startMs: 660000, endMs: 664000 };
  assert.equal(preview.save(corrected, evidence), false, "cancelled preview cannot save");
  const reopened = host.open(end);
  reopened.adjust(corrected);
  reopened.save(corrected, { ...evidence, result: "B", action: "approve" });
  assert.deepEqual(host.sent.map(action => action.type), ["adjust", "cancel", "adjust", "save"]);
  assert.equal(host.sent[0].bounds.endMs, 662700);
  const save = host.sent.at(-1);
  assert.deepEqual(save, { ...end, type: "save", bounds: corrected, evidence, recheckOpening: true, recheckResult: true });
  const doc = model.normalizeDocument({ source: { id: snapshot.reviewId, videoKey: snapshot.videoKey, reviewWindow: { start: 630, end: 690 } },
    intervals: snapshot.rallies.map(row => ({ id: row.id, start: row.startMs / 1000, end: row.endMs / 1000, action: "approve", ...evidence })) });
  const scores = model.recordScore(doc, null, "smash", { game: 2, before: [15, 16], result: "B" });
  const resized = model.resizeInterval(doc, save.check.rallyId, "end", save.bounds.endMs / 1000);
  assert.equal(resized.intervals.at(-1).comment, "");
  const changed = model.reviewInterval(resized, save.check.rallyId, save.evidence);
  assert.equal(model.scoreRows(changed, scores).at(-1).stale, true);
  Object.assign(snapshot.rallies[2], save.bounds);
  snapshot.version = edited;
  assert.equal(check.inspect(snapshot).some(item => item.kind === "end"), false);
  const history = check.history(snapshot, host);
  history.undo();
  snapshot.version = undone;
  assert.equal(history.redo(), false, "old toolbar cannot cross another edit");
  check.history(snapshot, host).redo();
  assert.deepEqual(host.sent.slice(4), [
    { type: "undo", videoKey: "youtube:club-final", reviewId: "club-final", version: edited },
    { type: "redo", videoKey: "youtube:club-final", reviewId: "club-final", version: undone }
  ]);
});

test("Rally check: refused review can be corrected; only the active preview cancels after a hit save", () => {
  const snapshot = match(), host = editor(snapshot);
  const original = ticket(snapshot, "end");
  const bounds = { startMs: 660000, endMs: 664000 };
  const preview = host.open(original);
  host.refuse = "save";
  assert.equal(preview.save(bounds, { ...evidence, verifiedAt: "yesterday" }), false);
  host.refuse = "undo";
  assert.equal(preview.save(bounds, evidence), true);
  assert.equal(check.history(snapshot, host).undo(), false);
  const previous = host.open(original);
  const active = host.open(ticket(snapshot, "end"));
  snapshot.pendingHits.push({ eventId: "net", atMs: 663450 });
  snapshot.version = edited;
  assert.equal(previous.cancel(), false);
  assert.equal(active.save(bounds, evidence), false);
  assert.equal(active.cancel(), true);
  assert.deepEqual(host.sent.slice(1), [{ type: "cancel", ...original }]);
});

// Exercise the standalone view's control wiring without mounting the editor.
function view(snapshot, host) {
  const el = (tag, attrs, children = []) => ({
    tag, ...attrs, children,
    append(...items) { this.children.push(...items); },
    appendChild(item) { this.append(item); },
    replaceChildren(...items) { this.children = items; },
    addEventListener(name, listener) { this[name] = listener; },
    find(tag, label) {
      if (this.tag === tag && (!label || this.children.includes(label))) return this;
      for (const child of this.children) {
        const found = child.find?.(tag, label);
        if (found) return found;
      }
    }
  });
  const previous = globalThis.BVUI;
  globalThis.BVUI = { el, button: (label, options) => el("button", options, [label]) };
  try { return check.render(snapshot, host); }
  finally { globalThis.BVUI = previous; }
}

test("Rally check: show the missed serve, preview 22 without seeking and clear it after correction", () => {
  const snapshot = match(), host = editor(snapshot);
  snapshot.version = "";
  snapshot.rallies[0].startMs = 634100;
  const panel = view(snapshot, host);
  assert.ok(panel.find("strong", "Serve cut off?"));
  assert.ok(panel.find("div", "Serve at 10:34.0"));
  panel.find("button", "Preview timing").onClick();
  assert.deepEqual(host.sent, [{ type: "preview", videoKey: snapshot.videoKey, reviewId: snapshot.reviewId, version: "",
    check: { kind: "start", rallyId: "short-serve", saved: { startMs: 634100, endMs: 638000 }, hits: [snapshot.shots[0]] } }]);
  host.controls.nudge(host.active.check.saved, "start", -100);
  assert.equal(host.sent[1].bounds.startMs, 634000);
  Object.assign(snapshot.rallies[0], host.sent[1].bounds);
  snapshot.version = saved;
  assert.equal(check.inspect(snapshot).some(item => item.rallyId === "short-serve"), false);
});

test("Rally check: inspect a sole gap without deciding and retain a refused selection with expandable hit times", () => {
  const snapshot = match(), host = editor(snapshot);
  snapshot.pendingHits = [];
  snapshot.shots = [];
  const gap = view(snapshot, host);
  gap.find("button", "Show on timeline").onClick();
  assert.deepEqual(host.sent, [{ ...ticket(snapshot, "gap"), type: "select", selectedCheckKey: gap.find("select").value }]);
  snapshot.pendingHits = [633200, 633400, 633650].map((atMs, i) => ({ eventId: `contact-${i}`, atMs }));
  snapshot.shots = [{ eventId: "service", label: "Serve", atMs: 633900 }];
  const panel = view(snapshot, host);
  const select = panel.find("select"), initial = select.value;
  host.refuse = "select";
  select.selectedIndex = 1;
  select.value = select.children[1].value;
  select.change();
  assert.equal(select.value, initial);
  assert.ok(panel.find("strong", "Serve cut off?"));
  const details = panel.find("details");
  assert.ok(details.find("summary", "Show 1 more"));
  assert.ok(details.find("div", "Serve at 10:33.9"));
});
