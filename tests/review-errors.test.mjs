import test from "node:test";
import assert from "node:assert/strict";
import "../src/analysis.js";
import "../src/review-tools/errors.js";

const { select, edit } = globalThis.BVReviewErrors;

// Approved Errors example: the saved choice on both rallies is the lift, not the block.
function rally(id, number, startMs, attacker, finisher) {
  const shots = [
    ["serve", 0, "A1", "Serve"], ["return", 800, "B1", "Lift"],
    ["attack", 1950, attacker, "Smash"], ["defence", 2660, "B2", "Block"],
    ["finish", 3320, finisher, "Net Shot"]
  ].map(([event, offset, hitter, label]) => ({ eventId: `${id}-${event}`, timeMs: startMs + offset,
    side: hitter[0], hitter, label, valid: true }));
  return { id, number, startMs, endMs: startMs + 3970, shots, reviewed: true, scoreValid: true,
    result: "B", annotations: {}, pendingHits: [] };
}

function match() {
  return { videoKey: "practice-final", reviewId: "first-cut", rallyId: "net",
    rallies: [rally("net", 15, 462000, "A2", "A1"), rally("wide", 28, 786000, "A1", "A2")] };
}

function adapter(snapshot) {
  const history = [];
  return {
    save(change) {
      const row = snapshot.rallies.find(r => r.id === snapshot.rallyId);
      const value = edit(snapshot, change);
      assert.notEqual(value, undefined);
      history.push([row, row.annotations]);
      row.annotations = { ...row.annotations, error: value };
    },
    undo() {
      const [row, annotations] = history.pop();
      row.annotations = annotations;
    }
  };
}

function linked() {
  const snapshot = match();
  const { save } = adapter(snapshot);
  save({ type: "miss", eventId: "net-finish" });
  save({ type: "call", call: "forced" });
  save({ type: "pressure", eventId: "net-return" });
  return snapshot;
}

test("Errors: pick the miss explicitly and distinguish pressure shots 2 and 4 on rallies 15 and 28", () => {
  const snapshot = match();
  const original = structuredClone(snapshot);
  const { save, undo } = adapter(snapshot);
  assert.deepEqual(select(snapshot).counts, { forced: 0, unforced: 0, unsure: 0, unreviewed: 0 });
  assert.equal(edit(snapshot, { type: "call", call: "unforced" }), undefined);
  for (const id of ["net", "wide"]) {
    snapshot.rallyId = id;
    save({ type: "miss", eventId: `${id}-finish` });
    assert.equal(edit(snapshot, { type: "pressure", eventId: `${id}-return` }), undefined);
    save({ type: "call", call: "forced" });
    assert.equal(select(snapshot).current.pressure, undefined);
    save({ type: "pressure", eventId: `${id}-defence` });
    assert.equal(select(snapshot).current.pressure.label, "Block");
    save({ type: "pressure", eventId: `${id}-return` });
    assert.equal(select(snapshot).current.pressure.hitter, "B1");
    save({ type: "call", call: "unforced" });
    assert.equal(snapshot.rallies.find(r => r.id === id).annotations.error.pressure, null);
    undo();
    assert.equal(select(snapshot).current.pressure.eventId, `${id}-return`);
  }
  assert.deepEqual(snapshot.rallies.map(r => r.annotations.error.pressure.timeMs), [462800, 786800]);
  assert.equal(select(snapshot).counts.forced, 2);
  snapshot.rallies.forEach((row, i) => assert.deepEqual({ ...row, annotations: {} }, original.rallies[i]));
});

test("Errors: next wraps to recorded misses only; Not sure is reviewed, not forced or untouched", () => {
  const snapshot = linked();
  const { save } = adapter(snapshot);
  assert.equal(select(snapshot).next, undefined);
  save({ type: "call", call: "unsure" });
  assert.equal(snapshot.rallies[0].annotations.error.pressure, null);
  save({ type: "miss", eventId: "net-attack" });
  snapshot.rallyId = "wide";
  save({ type: "miss", eventId: "wide-finish" });
  save({ type: "call", call: "unsure" });
  assert.equal(select(snapshot).next.rallyId, "net");
  assert.deepEqual(select(snapshot).counts, { forced: 0, unforced: 0, unsure: 1, unreviewed: 1 });
  snapshot.rallyId = "net";
  save({ type: "clear" });
  assert.equal(select(snapshot).counts.unreviewed, 0);
});

test("Errors: winner, let, unchecked score, missing or replaced evidence cannot carry a miss", () => {
  for (const change of [{ result: "A" }, { result: "let" }, { result: null }, { reviewed: false },
    { scoreValid: false }, { startMs: 462100 }, { endMs: 466000 }, { shots: [] }]) {
    const snapshot = linked();
    Object.assign(snapshot.rallies[0], change);
    assert.equal(select(snapshot).current.stale, true);
    assert.equal(select(snapshot).counts.forced, 0);
    assert.equal(edit(snapshot, { type: "call", call: "unforced" }), undefined);
    if (!change.startMs && !change.endMs) {
      assert.equal(edit(snapshot, { type: "miss", eventId: "net-finish" }), undefined);
    }
  }
  for (const replacement of [{ videoKey: "other" }, { reviewId: "new-cut" }]) {
    assert.equal(select({ ...linked(), ...replacement }).current.stale, true);
  }
  const snapshot = linked();
  snapshot.rallies[0].shots.pop();
  assert.equal(select(snapshot).counts.forced, 0);
});

test("Errors: a pressure link requires current, uniquely timed, earlier opponent evidence", () => {
  for (const change of [{ label: "Drive" }, { hitter: "B2" }, { timeMs: 462810 }, { timeMs: 465320 },
    { eventId: "net-defence" }, { valid: false }, { side: "A" }, { hitter: "" }, { label: null },
    { hitter: "Unknown" }, { hitter: "A1" }, { label: "Unknown" }]) {
    const snapshot = linked();
    Object.assign(snapshot.rallies[0].shots[1], change);
    const { current } = select(snapshot);
    if (["Unknown", "A1"].includes(change.hitter) || change.label === "Unknown") {
      assert.equal(edit(snapshot, { type: "pressure", eventId: "net-return" }), undefined);
    }
    assert.equal(current.stale, true);
    assert.equal(current.pressure, undefined);
  }
  const snapshot = linked();
  const row = snapshot.rallies[0];
  row.shots.splice(1, 1);
  assert.equal(select(snapshot).current.pressure, undefined);
  assert.equal(select(snapshot).current.stale, true);
  row.pendingHits.push({ timeMs: 464660 });
  assert.deepEqual(select(snapshot).current.opponents, []);
  const { save } = adapter(snapshot);
  save({ type: "miss", eventId: "net-attack" });
  save({ type: "call", call: "forced" });
  row.pendingHits = [];
  for (const eventId of ["net-serve", "net-defence", "wide-return"]) {
    assert.equal(edit(snapshot, { type: "pressure", eventId }), undefined);
  }
});

test("Errors: the editor assigns a shared endpoint to the next rally, never both", () => {
  const snapshot = linked();
  const [first, next] = snapshot.rallies;
  const shot = first.shots.at(-1);
  first.endMs = shot.timeMs;
  first.annotations.error.endMs = first.endMs;
  assert.equal(select(snapshot).current.stale, true);
  const pick = { type: "miss", eventId: shot.eventId };
  assert.equal(edit(snapshot, pick), undefined);
  next.startMs = shot.timeMs;
  next.shots = [shot];
  snapshot.rallyId = next.id;
  assert.equal(edit(snapshot, pick).miss.eventId, "net-finish");
});

test("Errors: pressure links require the same hitter format as the miss, including on restore", () => {
  for (const [finisher, opponent, other] of [["A1", "B", "B2"], ["A", "B1", "B"]]) {
    const snapshot = linked();
    const { shots, annotations: { error } } = snapshot.rallies[0];
    shots[4].hitter = error.miss.hitter = finisher;
    shots[1].hitter = error.pressure.hitter = opponent;
    shots[3].hitter = other;
    const { current } = select(snapshot);
    assert.deepEqual(current.opponents.map(s => s.eventId), ["net-defence"]);
    assert.equal(current.stale, true);
    assert.equal(current.pressure, undefined);
    assert.equal(edit(snapshot, { type: "pressure", eventId: "net-return" }), undefined);
  }
});

test("Errors: clear a removed miss without a replacement only in its original review and rally", () => {
  const snapshot = linked();
  const row = snapshot.rallies[0];
  row.shots = [];
  const clear = { type: "clear" };
  for (const key of ["videoKey", "reviewId", "rallyId"]) {
    const saved = row.annotations.error;
    row.annotations.error = { ...saved, [key]: "replacement" };
    assert.equal(edit(snapshot, clear), undefined);
    row.annotations.error = saved;
  }
  assert.equal(select(snapshot).current.canClear, true);
  adapter(snapshot).save(clear);
  assert.equal(select(snapshot).current.stale, false);
  assert.equal(row.result, "B");
});
