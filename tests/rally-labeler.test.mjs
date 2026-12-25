import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { test } from "node:test";
import model from "../src/rally-labeler.js";

function fixture() {
  return model.normalizeDocument({
    source: {
      id: "bwf-ws-2026",
      label: "BWF women's singles 2026",
      videoKey: "youtube:declared-match",
      videoUrl: "https://www.youtube.com/watch?v=declared-match",
      reviewWindow: { start: 100, end: 220 }
    },
    intervals: [
      { id: "bwf-ws-2026:rally-001", start: 110, end: 114.5 },
      { id: "bwf-ws-2026:rally-002", start: 130, end: 137 }
    ],
    controls: [
      { id: "club-fixed-cam:empty", kind: "empty-set", label: "Club source has no rallies" },
      { id: "negative-basketball:inactive", kind: "inactive", label: "Basketball source stays inactive" }
    ]
  });
}

const evidence = { comment: "Reviewed against the visible serve and shuttle-down transition.", verifier: "developer@example.test", verifiedAt: "2026-09-20" };

test("canonical normalization keeps stable source/interval identities and proposed values", () => {
  const document = fixture();
  assert.equal(document.schema, "badminton-vision.rally-review");
  assert.equal(document.version, 1);
  assert.equal(document.source.id, "bwf-ws-2026");
  assert.equal(document.source.videoKey, "youtube:declared-match");
  assert.equal(document.controls[0].sourceId, "bwf-ws-2026");
  assert.deepEqual(document.intervals[0].original, { startSec: 110, endSec: 114.5 });
  assert.equal(document.intervals[0].corrected, null);
  assert.equal(document.intervals[0].action, "unresolved");
  assert.equal(model.formatSeconds(114.5), "1:54.500");
  assert.equal(model.parseSeconds("1:54.500"), 114.5);
});

test("clock parse/format accepts hours:minutes:seconds and minutes:seconds", () => {
  assert.equal(model.parseSeconds("1:02:03.250"), 3723.25);
  assert.equal(model.parseSeconds("62:03.250"), null, "minutes overflow is rejected outside the hours form");
  assert.equal(model.parseSeconds("1:02:03"), 3723);
  assert.equal(model.parseSeconds("2:03.5"), 123.5);
  assert.equal(model.parseSeconds("114.500"), 114.5);
  assert.equal(model.formatSeconds(3723.25), "1:02:03.250");
  assert.equal(model.formatSeconds(123.5), "2:03.500");
});

test("edge resize snaps to the playhead guide within the threshold", () => {
  const document = fixture();
  const view = model.createTimelineView(document, 600, 5, 0);
  const snapped = model.pointerEdit(document, "bwf-ws-2026:rally-001", "end", 20, view, {
    snapGuideSec: 115.2,
    snapThresholdSec: 0.5
  });
  assert.deepEqual(model.effectiveBounds(snapped.intervals[0]), { startSec: 110, endSec: 115.2 });
  assert.equal(model.snapSeconds(115.05, 115.2, 0.2), 115.2);
  assert.equal(model.snapSeconds(114.0, 115.2, 0.2), 114.0);
});

test("setEdgeFromPlayhead and clampPlayheadSeconds keep start before end", () => {
  let document = fixture();
  document = model.setEdgeFromPlayhead(document, "bwf-ws-2026:rally-001", "start", 112.5);
  assert.deepEqual(model.effectiveBounds(document.intervals[0]), { startSec: 112.5, endSec: 114.5 });
  document = model.setEdgeFromPlayhead(document, "bwf-ws-2026:rally-001", "end", 113.25);
  assert.deepEqual(model.effectiveBounds(document.intervals[0]), { startSec: 112.5, endSec: 113.25 });
  assert.equal(model.clampPlayheadSeconds(document, 90), 100);
  assert.equal(model.clampPlayheadSeconds(document, 240), 220);
  assert.equal(model.clampPlayheadSeconds(document, 160.125), 160.125);
});

test("timeline packing keeps non-overlapping rallies on one horizontal lane", () => {
  const packed = model.packTimelineLanes(fixture());
  assert.equal(packed.laneCount, 1);
  assert.equal(packed.lanesById["bwf-ws-2026:rally-001"], 0);
  assert.equal(packed.lanesById["bwf-ws-2026:rally-002"], 0);

  let overlapping = model.addInterval(fixture(), 112, 116);
  overlapping = model.packTimelineLanes(overlapping);
  assert.equal(overlapping.laneCount, 2, "only true time overlap opens a second lane");
  assert.equal(overlapping.lanesById["bwf-ws-2026:rally-001"], 0);
  assert.equal(overlapping.lanesById["bwf-ws-2026:addition-001"], 1);
});

test("editable keyboard targets are detected for focus-scoped shortcut isolation", () => {
  assert.equal(model.isEditableKeyboardTarget({ tagName: "TEXTAREA" }), true);
  assert.equal(model.isEditableKeyboardTarget({ tagName: "INPUT", type: "text" }), true);
  assert.equal(model.isEditableKeyboardTarget({ tagName: "INPUT", type: "button" }), false);
  assert.equal(model.isEditableKeyboardTarget({ tagName: "BUTTON" }), false);
  assert.equal(model.isEditableKeyboardTarget({ tagName: "DIV", isContentEditable: true }), true);
});

test("zoom preserves the anchored review second and explicit scrolling is clamped", () => {
  const document = fixture();
  const view = model.createTimelineView(document, 600, 1, 0);
  assert.equal(view.contentWidth, 600);
  assert.equal(view.maxScroll, 0);
  const zoomed = model.zoomTimeline(document, view, 8, 300);
  assert.equal(zoomed.contentWidth, 4800);
  assert.equal(zoomed.scrollLeft, 2100);
  assert.equal(model.pixelsToSeconds(zoomed, zoomed.scrollLeft + 300), 160, "the center remains on the same media second");
  const right = model.scrollTimeline(document, zoomed, 99999);
  assert.equal(right.scrollLeft, right.maxScroll);
  const left = model.scrollTimeline(document, right, -99999);
  assert.equal(left.scrollLeft, 0);
});

test("pointer move and edge resize enforce review bounds and start < end", () => {
  const document = fixture();
  const view = model.createTimelineView(document, 600, 5, 0);
  const moved = model.pointerEdit(document, "bwf-ws-2026:rally-001", "move", 250, view);
  assert.deepEqual(model.effectiveBounds(moved.intervals[0]), { startSec: 120, endSec: 124.5 });
  assert.deepEqual(document.intervals[0].original, { startSec: 110, endSec: 114.5 }, "pointer edits never overwrite the proposal");
  assert.equal(moved.intervals[0].action, "correction");

  const collapsedStart = model.resizeInterval(moved, moved.intervals[0].id, "start", 999);
  const startBounds = model.effectiveBounds(collapsedStart.intervals[0]);
  assert.ok(startBounds.startSec < startBounds.endSec);
  assert.ok(Math.abs((startBounds.endSec - startBounds.startSec) - model.MIN_INTERVAL_SECONDS) < 1e-9);

  const clampedEnd = model.resizeInterval(document, document.intervals[0].id, "end", -1);
  const endBounds = model.effectiveBounds(clampedEnd.intervals[0]);
  assert.ok(endBounds.startSec < endBounds.endSec);
  assert.ok(Math.abs((endBounds.endSec - endBounds.startSec) - model.MIN_INTERVAL_SECONDS) < 1e-9);
  assert.throws(() => model.normalizeDocument({ source: { id: "bad", reviewWindow: { start: 0, end: 5 } }, intervals: [{ id: "bad:1", start: 2, end: 2 }] }), /start < end/);
});

test("zero-delta pointer edits preserve action and evidence", () => {
  const reviewed = model.reviewInterval(fixture(), "bwf-ws-2026:rally-001", { action: "approve", ...evidence });
  const view = model.createTimelineView(reviewed, 600, 1, 0);
  const moved = model.pointerEdit(reviewed, "bwf-ws-2026:rally-001", "move", 0, view);
  const interval = moved.intervals[0];
  assert.equal(interval.action, "approve");
  assert.deepEqual({ comment: interval.comment, verifier: interval.verifier, verifiedAt: interval.verifiedAt }, evidence);
});

test("keyboard/numeric edge updates use the same invariant-preserving model", () => {
  let document = fixture();
  document = model.resizeInterval(document, document.intervals[0].id, "start", 109.125);
  document = model.resizeInterval(document, document.intervals[0].id, "end", 115.875);
  assert.deepEqual(model.effectiveBounds(document.intervals[0]), { startSec: 109.125, endSec: 115.875 });
  assert.deepEqual(document.intervals[0].original, { startSec: 110, endSec: 114.5 });
});

test("addition and removal are first-class durable actions", () => {
  let document = fixture();
  document = model.addInterval(document, 145, 149.25, evidence);
  const added = document.intervals.find((interval) => interval.action === "addition");
  assert.equal(added.id, "bwf-ws-2026:addition-001");
  assert.equal(added.original, null);
  assert.deepEqual(added.corrected, { startSec: 145, endSec: 149.25 });

  document = model.removeInterval(document, "bwf-ws-2026:rally-002", evidence);
  const removed = document.intervals.find((interval) => interval.id === "bwf-ws-2026:rally-002");
  assert.equal(removed.action, "removal");
  assert.equal(model.effectiveBounds(removed), null);
  assert.deepEqual(removed.original, { startSec: 130, endSec: 137 });

  document = model.removeInterval(document, added.id, evidence);
  assert.equal(document.intervals.find((interval) => interval.id === added.id).action, "removal", "an added bar can be removed too");
  document = model.restoreInterval(document, added.id);
  assert.equal(document.intervals.find((interval) => interval.id === added.id).action, "addition");
});

test("removed intervals reject edits until explicit restoration", () => {
  const removed = model.removeInterval(fixture(), "bwf-ws-2026:rally-002", evidence);
  assert.equal(removed.intervals[1].comment, evidence.comment);
  assert.throws(() => model.resizeInterval(removed, "bwf-ws-2026:rally-002", "start", 131), /must be restored/);
  assert.throws(() => model.moveInterval(removed, "bwf-ws-2026:rally-002", 1), /must be restored/);
  assert.throws(() => model.pointerEdit(removed, "bwf-ws-2026:rally-002", "move", 20, model.createTimelineView(removed, 600, 1, 0)), /must be restored/);

  const restored = model.restoreInterval(removed, "bwf-ws-2026:rally-002");
  assert.equal(restored.intervals[1].action, "unresolved");
  assert.equal(restored.intervals[1].comment, "");
  assert.equal(restored.intervals[1].verifier, "");
  assert.equal(restored.intervals[1].verifiedAt, "");
  const edited = model.resizeInterval(restored, "bwf-ws-2026:rally-002", "start", 131);
  assert.equal(edited.intervals[1].action, "correction");
});

test("false-positive removal keeps explicit comment evidence and allows tombstone updates", () => {
  let document = model.reviewInterval(fixture(), "bwf-ws-2026:rally-001", { action: "approve", ...evidence });
  const removalEvidence = {
    comment: "Camera cut made this proposed rally a false positive.",
    verifier: "developer@example.test",
    verifiedAt: "2026-09-21"
  };
  document = model.removeInterval(document, "bwf-ws-2026:rally-001", removalEvidence);
  let interval = document.intervals.find((item) => item.id === "bwf-ws-2026:rally-001");
  assert.equal(interval.action, "removal");
  assert.deepEqual({ comment: interval.comment, verifier: interval.verifier, verifiedAt: interval.verifiedAt }, removalEvidence);
  assert.equal(model.effectiveBounds(interval), null);

  const revised = {
    comment: "Revised: replay showed the shuttle was already down.",
    verifier: "developer@example.test",
    verifiedAt: "2026-09-21"
  };
  document = model.removeInterval(document, "bwf-ws-2026:rally-001", revised);
  interval = document.intervals.find((item) => item.id === "bwf-ws-2026:rally-001");
  assert.deepEqual({ comment: interval.comment, verifier: interval.verifier, verifiedAt: interval.verifiedAt }, revised);

  document = model.reviewControl(document, "club-fixed-cam:empty", { state: "confirmed", ...evidence });
  document = model.reviewControl(document, "club-fixed-cam:empty", { state: "rejected", ...evidence });
  const control = document.controls.find((item) => item.id === "club-fixed-cam:empty");
  assert.deepEqual({ comment: control.comment, verifier: control.verifier, verifiedAt: control.verifiedAt }, { comment: "", verifier: "", verifiedAt: "" });
  assert.equal(model.completion(document).complete, false);
});

test("approval comments are optional but corrections and removals require them", () => {
  const approved = model.reviewInterval(fixture(), "bwf-ws-2026:rally-001", { action: "approve", verifier: "developer@example.test", verifiedAt: "2026-09-22" });
  assert.deepEqual(model.missingMetadataFields(approved.intervals[0]), [], "an approval with verifier/date is complete without a comment");
  let exportable = fixture();
  for (const interval of exportable.intervals) exportable = model.reviewInterval(exportable, interval.id, { action: "approve", verifier: "developer@example.test", verifiedAt: "2026-09-22" });
  exportable = model.reviewControl(exportable, "club-fixed-cam:empty", { state: "rejected", ...evidence });
  exportable = model.reviewControl(exportable, "negative-basketball:inactive", { state: "rejected", ...evidence });
  assert.equal(model.completion(exportable).complete, true, "verified export allows approved intervals without comments");
  assert.throws(() => model.reviewInterval(fixture(), "bwf-ws-2026:rally-001", { action: "correction", verifier: "developer@example.test", verifiedAt: "2026-09-22" }), /comment is required/);
  assert.throws(() => model.removeInterval(fixture(), "bwf-ws-2026:rally-001", { verifier: "developer@example.test", verifiedAt: "2026-09-22" }), /comment is required/);
});

test("validation cases have clear outcome semantics and are reversible", () => {
  let document = model.createDocument({ sourceId: "validation-source", videoKey: "youtube:validation", startSec: 0, endSec: 30 });
  document = model.addControl(document, "empty-set");
  document = model.addControl(document, "inactive");
  assert.match(document.controls.find((control) => control.kind === "empty-set").label, /fixed-camera badminton/);
  assert.match(document.controls.find((control) => control.kind === "inactive").label, /basketball/);
  const emptyId = document.controls.find((control) => control.kind === "empty-set").id;
  document = model.removeControl(document, emptyId);
  assert.equal(document.controls.some((control) => control.kind === "empty-set"), false);
  assert.throws(() => model.removeControl(document, emptyId), /unknown control id/);
});

test("an empty review requires an explicit confirmed empty-set control", () => {
  let document = model.createDocument({ sourceId: "empty-source", videoKey: "youtube:empty", startSec: 0, endSec: 30 });
  assert.equal(model.completion(document).complete, false);
  document = model.addControl(document, "empty-set");
  assert.equal(model.completion(document).complete, false, "an unresolved empty-set control still blocks completion");
  const control = document.controls[0];
  document = model.reviewControl(document, control.id, { state: "confirmed", ...evidence });
  assert.equal(model.completion(document).complete, true, "explicitly confirming the empty set completes the empty review");
});

test("completion is blocked by unresolved evidence and contradictory controls", () => {
  let document = fixture();
  let result = model.completion(document);
  assert.equal(result.complete, false);
  assert.equal(result.unresolved.length, 4);

  for (const interval of document.intervals.slice()) {
    document = model.reviewInterval(document, interval.id, { action: "approve", ...evidence });
  }
  document = model.reviewControl(document, "club-fixed-cam:empty", { state: "rejected", ...evidence });
  document = model.reviewControl(document, "negative-basketball:inactive", { state: "rejected", ...evidence });
  result = model.completion(document);
  assert.equal(result.complete, true);
  assert.deepEqual(result.unresolved, []);
  assert.deepEqual(result.contradictions, []);

  document = model.reviewControl(document, "club-fixed-cam:empty", { state: "confirmed", ...evidence });
  result = model.completion(document);
  assert.equal(result.complete, false);
  assert.deepEqual(result.contradictions, ["club-fixed-cam:empty:active-intervals"]);
});

test("canonical JSON round-trips source/start/end semantics without media", () => {
  let document = fixture();
  document = model.reviewInterval(document, document.intervals[0].id, { action: "correction", ...evidence });
  document = model.resizeInterval(document, document.intervals[0].id, "end", 115.125);
  document = model.reviewInterval(document, document.intervals[0].id, { action: "correction", ...evidence });
  const json = model.serialize(document);
  const parsed = model.parse(json, { videoKey: "youtube:declared-match" });
  assert.equal(parsed.ok, true);
  assert.equal(model.serialize(parsed.document), json);
  assert.deepEqual(parsed.document.intervals[0].original, { startSec: 110, endSec: 114.5 });
  assert.deepEqual(parsed.document.intervals[0].corrected, { startSec: 110, endSec: 115.125 });
  assert.doesNotMatch(json, /video\/|audio\/|frame|data:/i);

  const corpusShape = model.parse(JSON.stringify({
    source: "legacy-source",
    videoKey: "youtube:legacy",
    reviewWindow: { start: 10, end: 30 },
    rallies: [{ id: "stable-1", start: 12.25, end: 16.5 }]
  }), { videoKey: "youtube:legacy" });
  assert.equal(corpusShape.ok, true);
  assert.equal(corpusShape.document.source.id, "legacy-source");
  assert.deepEqual(corpusShape.document.intervals[0].original, { startSec: 12.25, endSec: 16.5 });
  assert.equal(model.parse(json, { videoKey: "youtube:other" }).ok, false, "a review cannot leak into another video's store");
});

test("URL-only imports bind only to the canonical active video identity", () => {
  const document = {
    schema: "badminton-vision.rally-review",
    version: 1,
    source: {
      id: "url-only",
      videoUrl: "https://youtu.be/declared-match?si=tracking",
      reviewWindow: { startSec: 0, endSec: 10 }
    },
    intervals: [{ id: "url-only:rally-001", start: 2, end: 4 }],
    controls: []
  };
  const sameVideo = model.parse(JSON.stringify(document), {
    videoKey: "youtube:declared-match",
    videoUrl: "https://www.youtube.com/watch?v=declared-match"
  });
  assert.equal(sameVideo.ok, true);
  assert.equal(sameVideo.document.source.videoKey, "youtube:declared-match");

  const mismatch = model.parse(JSON.stringify(Object.assign({}, document, {
    source: Object.assign({}, document.source, { videoUrl: "https://www.youtube.com/watch?v=other-match" })
  })), { videoKey: "youtube:declared-match" });
  assert.equal(mismatch.ok, false);
  assert.match(mismatch.error, /different video/);

  const unparseable = model.parse(JSON.stringify(Object.assign({}, document, {
    source: Object.assign({}, document.source, { videoUrl: "not-a-url" })
  })), { videoKey: "youtube:declared-match" });
  assert.equal(unparseable.ok, false);
  assert.match(unparseable.error, /absolute HTTP\(S\) URL/);
});

test("normalization rejects invalid calendar dates in evidence", () => {
  const parsed = model.parse(JSON.stringify({
    source: { id: "invalid-date", reviewWindow: { startSec: 0, endSec: 10 } },
    intervals: [{ id: "invalid-date:rally-001", start: 2, end: 4, action: "approve", comment: "checked", verifier: "worker", verifiedAt: "2026-02-31" }],
    controls: []
  }));
  assert.equal(parsed.ok, false);
  assert.match(parsed.error, /ISO date or UTC timestamp/);
});

test("normalization rejects invalid declared review windows without disabling defaults", () => {
  assert.throws(() => model.normalizeDocument({
    source: { id: "invalid-window", reviewWindow: { startSec: 100, endSec: 50 } },
    intervals: [],
    controls: []
  }), /source\.reviewWindow must satisfy start < end/);

  const inferred = model.normalizeDocument({ source: { id: "absent-window" }, intervals: [], controls: [] }, { fallbackEndSec: 30 });
  assert.deepEqual(inferred.source.reviewWindow, { startSec: 0, endSec: 30 });
});

test("verified review rejects every active overlap but permits touching and evidenced removal", () => {
  const { source, intervals: [first, second] } = fixture();
  const review = model.normalizeDocument({ source, intervals: [
    { ...first, action: "approve", ...evidence },
    { ...second, corrected: { startSec: 112, endSec: 116 }, action: "correction", ...evidence }
  ] });
  const gate = model.completion(review);
  assert.deepEqual(gate.unresolved, []);
  assert.equal(gate.complete, false);
  assert.deepEqual(gate.overlaps, [[{ id: first.id, startSec: 110, endSec: 114.5 }, { id: second.id, startSec: 112, endSec: 116 }]]);
  const touching = model.resizeInterval(review, first.id, "end", 112);
  assert.equal(model.completion(touching).complete, false, "correction still needs evidence");
  assert.equal(model.completion(model.reviewInterval(touching, first.id, { action: "correction", ...evidence })).complete, true);
  assert.equal(model.completion(model.removeInterval(review, second.id, evidence)).complete, true);

  const nested = model.normalizeDocument({ source, intervals: [
    { ...first, original: { startSec: 110, endSec: 116 } },
    { ...second, original: { startSec: 112, endSec: 113 } },
    { id: "rally-003", original: { startSec: 113, endSec: 114 } },
    { id: "rally-004", original: { startSec: 113, endSec: 114 } }
  ] });
  assert.deepEqual(model.completion(nested).overlaps.map(pair => pair.map(item => item.id)), [
    [first.id, second.id], [first.id, "rally-003"], [first.id, "rally-004"], ["rally-003", "rally-004"]
  ], "original bounds include non-adjacent containment and identical pairs, not touching endpoints");
});

test("verified review overlap check excludes the three published bwf-md-2018 removals", async () => {
  const ledger = JSON.parse(await readFile(new URL("../corpus/rally-review.json", import.meta.url), "utf8"));
  const { broadcast, url, evidence } = ledger.broadcasts.find(row => row.broadcast === "bwf-md-2018");
  for (const suffixes of [["004", "005"], ["007", "008"], ["010", "011"]]) {
    const intervals = suffixes.map(suffix => evidence.find(row => row.id === `${broadcast}:rally-${suffix}`));
    const review = model.normalizeDocument({ source: { id: broadcast, videoUrl: url, reviewWindow: { start: 0, end: 3600 } }, intervals });
    assert.equal(model.completion(review).complete, true);
    assert.equal(model.completion(review).activeIntervalCount, 1);
    review.intervals[0].action = "correction";
    assert.equal(model.completion(review).complete, false, "retaining the removed proposal would overlap");
  }
});
