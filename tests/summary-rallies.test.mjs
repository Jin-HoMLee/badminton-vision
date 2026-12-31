import { savedPractice } from "./review-match.mjs";
import { reviewCases } from "./saved-review-cases.mjs";
import { matchWorker } from "./match-worker.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";
import labeler from "../src/rally-labeler.js";

const read = file => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
const { broadcasts } = JSON.parse(read("corpus/rally-review.json"));
const [singles, doubles] = broadcasts;
function saved(sample = singles) {
  const { broadcast: id, url: videoUrl, evidence, controls } = sample;
  const videoKey = `youtube:${new URL(videoUrl).searchParams.get("v")}`;
  const reviewWindow = JSON.parse(read(`corpus/timelines/${id}.json`)).window;
  const doc = { source: { id, videoUrl, videoKey, reviewWindow }, intervals: evidence, controls };
  return { videoKey, videoUrl, settings: { rallyLabelerEnabled: true }, rallyReviewsByVideo: { [videoKey]: structuredClone(doc) } };
}

class Element {
  nodeType = 1;
  disabled = false;
  children = [];
  style = {};
  constructor(tag) { this.tag = tag; }
  appendChild(child) { this.children.push(child); }
  append(...children) { this.children.push(...children); }
  focus() { this.focused = true; }
  get childNodes() { return this.children; }
  replaceChild(node, previous) { this.children.splice(this.children.indexOf(previous), 1, node); }
  replaceChildren(...children) { this.children = children; }
  setAttribute(name, value) { this[name] = value; }
  getAttribute(name) { return this[name] ?? null; }
  querySelector(tag) { return this.nodes.find(node => node.tag === tag) || null; }
  addEventListener(name, fn) {
    const prior = this[name];
    this[name] = prior ? event => { prior.call(this, event); fn.call(this, event); } : fn;
  }
  dispatchEvent(event) { this[event.type]?.(event); return !event.defaultPrevented; }
  get text() { return this.children.map(child => child.text).join(""); }
  get nodes() { return [this, ...this.children.flatMap(child => child.nodes || [])]; }
}

function summary(initial = saved()) {
  const app = new Element("main");
  const files = [];
  const announcements = [];
  let notify;
  const storage = { bvState: initial, bvRuntimeStatus: { resultKind: "runtime-integration-probe" } };
  const reads = [];
  const context = vm.createContext({ URL, URLSearchParams, Blob, Event, setTimeout,
    location: { search: `?from=${encodeURIComponent(initial.videoUrl)}` },
    chrome: { storage: { local: { get: (_, callback) => reads.push(callback) }, onChanged: { addListener: fn => { notify = fn; } } } },
    document: {
      body: { appendChild(node) {
        Object.defineProperty(node, "textContent", { set(text) { if (text) announcements.push(text); } });
      } },
      getElementById: () => app,
      createElementNS: (_, tag) => new Element(tag), createTextNode: text => ({ nodeType: 3, text }),
      createElement(tag) {
        const node = new Element(tag);
        if (tag === "a") node.click = () => files.push({ name: node.download, body: fetch(node.href).then(response => response.text()) });
        return node;
      }
    }
  });
  context.window = context;
  for (const [, file] of read("src/summary.html").matchAll(/<script src="([^"]+)"/g)) {
    vm.runInContext(read(`src/${file}`), context, { filename: file });
  }
  const respond = () => reads.shift()(storage);
  respond();
  const button = (name = "Rallies CSV") => app.nodes.find(node => node.tag === "button" && node.text === name);
  return { app, files, announcements, storage, respond, button, tools: context.BVMatchTools, errors: context.BVReviewErrors, chrome: context.chrome, model: context.BVSummary.reviewedRallies, analysis: context.BVAnalysis,
    refresh(key = "bvState") { notify({ [key]: {} }, "local"); respond(); } };
}

// The reviewed-rallies contract uses ledger evidence as input and independent accepted boundaries as the oracle.
test("all five reviewed timelines count only effective retained intervals in milliseconds", () => {
  const { model } = summary();
  for (const sample of broadcasts) {
    const state = saved(sample);
    state.rallyReviewsByVideo[state.videoKey].intervals.reverse();
    const result = model(state, state.videoKey);
    assert.equal(result.complete, true, sample.broadcast);
    const durations = sample.boundaries.map(row => Math.round(row.end * 1000) - Math.round(row.start * 1000));
    assert.deepEqual(Array.from(result.rows, row => [row.rally_id, Number(row.start_sec), Number(row.end_sec), row.duration]),
      sample.boundaries.map(({ id, start, end }, i) => [id, start, end, durations[i]]));
    assert.equal(result.count, durations.length);
    if (!durations.length) {
      assert.match(result.reason, /No rallies retained/);
      assert.equal(result.totals, undefined);
    } else {
      const total = durations.reduce((sum, duration) => sum + duration, 0);
      assert.deepEqual({ ...result.totals }, { total, longest: Math.max(...durations), mean: Math.round(total / durations.length) });
    }
  }
});

test("provisional totals exclude pending and unevidenced entries and stop on conflicts", () => {
  const { model } = summary();
  const state = saved();
  const doc = state.rallyReviewsByVideo[state.videoKey];
  const review = () => model(state, state.videoKey);
  doc.intervals[0].action = "unresolved";
  doc.intervals[3].verifier = "";
  assert.equal(review().totals.total, 50408);
  assert.equal(review().rows.length, 0);
  assert.match(review().reason, /unresolved decisions/);
  assert.match(review().reason, /missing review evidence/);
  doc.intervals[0].corrected.end = 1180;
  assert.equal(review().totals, undefined);
  assert.match(review().reason, /overlap/);
  doc.controls = broadcasts[3].controls;
  assert.match(review().reason, /overlap.*conflict/);
  doc.intervals.shift();
  assert.equal(review().totals, undefined);
  assert.match(review().reason, /conflict/);
});

test("review is opt-in and cannot borrow another video's identity or an unbound draft", () => {
  const state = saved();
  const doc = state.rallyReviewsByVideo[state.videoKey];
  const page = summary(state);
  const reject = () => { page.refresh(); assert.ok(page.button().disabled); assert.doesNotMatch(page.app.text, /104\.408/); };
  const { videoKey, videoUrl } = state;
  delete state.videoKey;
  delete state.videoUrl;
  reject();
  Object.assign(state, { videoKey, videoUrl });
  doc.source.videoUrl = doubles.url;
  reject();
  delete doc.source.videoUrl;
  delete doc.source.videoKey;
  reject();
  page.storage.bvState = saved(doubles);
  reject();
  page.storage.bvState = { get rallyReviewsByVideo() { throw Error("read while disabled"); } };
  page.refresh();
  assert.doesNotMatch(page.app.text, /Reviewed rallies/);
  assert.match(page.app.text, /Ranked \(demo\) · 12 rows/);
});

test("one button rejects stale edits and source changes, then exports reviewed or full ranked rows separately", async () => {
  const state = saved();
  const map = state.rallyReviewsByVideo;
  const key = state.videoKey;
  const doc = labeler.normalizeDocument(map[key]);
  const page = summary(state);
  assert.equal(page.app.nodes.filter(node => node.tag === "button" && node.text === "Rallies CSV").length, 1);
  assert.match(page.app.text, /Reviewed · 7 rows/);
  const stale = page.button();
  stale.click();
  map[key] = labeler.resizeInterval(doc, doc.intervals[0].id, "start", 1058);
  page.respond();
  assert.ok(page.button().disabled);
  assert.match(page.app.text, /Provisional totals/);
  map[key] = doc;
  page.refresh();
  stale.click();
  page.button().click();
  page.button("Ranked (demo)").click();
  page.respond();
  assert.equal(page.files.length, 0);
  page.button().click();
  page.respond();
  const ranked = (await page.files[0].body).trim().split("\n");
  const header = "rally_id,start_sec,end_sec,shot_count,winner,lose_reason,highlight_index,aggregate_confidence";
  assert.equal(ranked[0], header);
  assert.equal(ranked.length, 13);
  assert.equal(ranked[3], "9,435,471.1,27,false,forced error,89,0.86");
  page.button("Reviewed").click();
  page.button().click();
  page.respond();
  assert.equal(page.files[1].name, "badminton-vision-rallies.csv");
  assert.deepEqual((await page.files[1].body).trim().split("\n"), [header, ...singles.boundaries.map(row =>
    `${row.id},${row.start.toFixed(3)},${row.end.toFixed(3)},,,,,`)]);
  map[key] = { ...doc, intervals: [doc.intervals[0]] };
  page.refresh();
  assert.match(page.app.text, /Reviewed · 1 row/);
  map[key] = labeler.addInterval(map[key], 1177, 1184, doc.intervals[3]);
  page.refresh();
  assert.match(page.app.text, /Reviewed · 2 rows/);
  assert.match(page.app.text, /Added/);
  delete map[key];
  page.refresh();
  assert.ok(page.button().disabled);
  assert.match(page.app.text, /No saved review/);
});

test("a complete same-count edit during the download read requires a fresh click", async () => {
  const state = saved();
  const page = summary(state);
  page.button().click();
  const row = state.rallyReviewsByVideo[state.videoKey].intervals[4];
  row.corrected.start = row.original.start;
  page.respond();
  assert.equal(page.files.length, 0);
  assert.match(page.app.text, /Reviewed · 7 rows/);
  page.button().click();
  page.respond();
  assert.match(await page.files[0].body, /rally-005,1191\.000,1207\.500/);
});

test("malformed and contradictory replacements invalidate an open reviewed export", () => {
  for (const change of [{ version: -1 }, { controls: broadcasts[3].controls }]) {
    const state = saved();
    const page = summary(state);
    page.button().click();
    Object.assign(state.rallyReviewsByVideo[state.videoKey], change);
    page.respond();
    assert.equal(page.files.length, 0);
    assert.ok(page.button().disabled);
    assert.doesNotMatch(page.app.text, /104\.408/);
    assert.match(page.app.text, change.controls ? /conflicting review controls/ : /Check the saved review/);
  }
});

test("an imported carriage return stays inside one quoted reviewed ID", async () => {
  const state = saved();
  const doc = state.rallyReviewsByVideo[state.videoKey];
  doc.intervals = [doc.intervals[0]];
  doc.intervals[0].id = "bwf-ws-2026:\rrally-001";
  const page = summary(state);
  page.button().click();
  page.respond();
  const csv = await page.files[0].body;
  assert.equal(csv.slice(csv.indexOf("\n") + 1), '"bwf-ws-2026:\rrally-001",1057.000,1104.000,,,,,\n');
});

test("formula-like retained IDs block only Reviewed downloads without rewriting saved decisions", () => {
  const state = saved();
  const doc = state.rallyReviewsByVideo[state.videoKey];
  const page = summary(state);
  for (const id of ["=1+1", "+1", "-1", "@SUM(A1)", "＝1+1"]) {
    doc.intervals[0].id = id;
    page.refresh();
    assert.ok(page.button().disabled);
    assert.match(page.app.text, /spreadsheet formula/);
    assert.match(page.app.text, /104\.408/);
    assert.equal(doc.intervals[0].id, id);
  }
  page.button("Ranked (demo)").click();
  assert.equal(page.button().disabled, false);
  page.button("Reviewed").click();
  doc.intervals[0].id = singles.evidence[0].id;
  page.refresh();
  assert.equal(page.button().disabled, false);
});

// Match summary: the two reviewed singles intervals and seven labels from the approved comparison.
function comparison() {
  const state = saved();
  const doc = state.rallyReviewsByVideo[state.videoKey];
  doc.intervals = doc.intervals.slice(3, 5);
  doc.controls = [];
  const labels = [
    ["serve-b", "Serve", 1177.2, "B"], ["clear", "Clear", 1178.36, "A"],
    ["drive", "Drive", 1194, "B"], ["serve-a", "Serve", 1196.592, "A"],
    ["lift", "Lift", 1197.46, "B"], ["smash", "Smash", 1198.12, "A"], ["block", "Block", 1207.2, null, 1207.8]
  ].map(([eventId, shot, startSec, player, endSec]) => ({ eventId, shot, startSec, player, endSec, source: "manual" }));
  state.manualLabelsByVideo = { [state.videoKey]: labels };
  return { state, doc, labels };
}

function manualPage(state) {
  const page = summary(state);
  page.storage.bvRuntimeStatus = null;
  page.refresh();
  const reviewed = () => page.app.nodes.find(node => node.className === "bv-reviewed");
  const controls = () => reviewed()?.nodes.filter(node => node.tag === "button" && node["aria-controls"]?.startsWith("saved-labels-")) || [];
  const open = index => {
    if (controls()[index]["aria-expanded"] !== "true") controls()[index].click();
    assert.deepEqual(controls().map(node => node["aria-expanded"]), controls().map((_, i) => String(i === index)));
    return reviewed().nodes.find(node => node.id === controls()[index]["aria-controls"]).text;
  };
  const csv = async name => {
    page.button(name + " CSV").click();
    if (name === "Rallies") page.respond();
    return page.files.at(-1).body;
  };
  return { ...page, controls, open, csv };
}

test("opening video owns manual statistics, details and both shot export paths before resolving shared IDs", async () => {
  const other = saved(doubles);
  for (const eventId of ["drop", "smash"]) for (const reverse of [false, true]) {
    const { state, labels } = comparison();
    const drop = { eventId, shot: "Drop", startSec: 1199, source: "manual" };
    const buckets = [[state.videoKey, labels], [other.videoKey, [drop]]];
    state.manualLabelsByVideo = Object.fromEntries(reverse ? buckets.reverse() : buckets);
    state.manualLabels = structuredClone(labels);
    const page = manualPage(state);
    assert.match(page.app.text, /7 manual labels/);
    assert.match(page.open(1), /Smash/);
    const expected = labels.map(({ eventId, shot, startSec, endSec, player }) =>
      [state.videoUrl, eventId, startSec, endSec, shot, "", "", "", "", "", "", player, "manual"].join(","));
    const shots = await page.csv("Shots");
    assert.deepEqual(shots.trim().split("\n").slice(1), expected);
    state.settings.rallyLabelerEnabled = false;
    page.refresh();
    assert.match(page.app.text, /First 3 shots/);
    assert.equal(await page.csv("Shots"), shots);
    const second = manualPage({ ...other, manualLabelsByVideo: state.manualLabelsByVideo });
    assert.match(second.app.text, /1 manual label ·/);
    assert.deepEqual((await second.csv("Shots")).trim().split("\n").slice(1), [`${other.videoUrl},${eventId},1199,,Drop,,,,,,,,manual`]);
  }
});

test("saved legacy corrections survive conflicting identities and nonmanual evidence without changing export metadata", async () => {
  const { state } = comparison();
  const other = saved(doubles);
  const record = { eventId: "legacy", shot: "Lift", startSec: 1197, player: "B", source: "manual" };
  state.manualLabels = [record, { ...record, shot: "Smash", provenance: "manual-edit", axes: { Timing: "late" } }];
  state.manualLabelsByVideo = {
    [other.videoKey]: [{ ...record, eventId: "foreign-bucket", videoKey: state.videoKey, videoUrl: state.videoUrl }],
    [state.videoKey]: [
      { ...record, eventId: "foreign-url", videoUrl: other.videoUrl },
      { ...record, eventId: "foreign-key", videoKey: other.videoKey, videoUrl: state.videoUrl },
      { ...record, eventId: "automatic", source: "automatic" }, { ...record, eventId: "suggested", status: "suggested" },
      { ...record, eventId: "accepted", source: "auto-accepted" }, { ...record, eventId: "demo", demo: true }
    ]
  };
  const page = manualPage(state);
  assert.match(page.app.text, /1 manual label ·/);
  assert.match(page.app.text, /None/);
  assert.match(page.open(0), /Smash/);
  assert.deepEqual((await page.csv("Shots")).trim().split("\n").slice(1), [`${state.videoUrl},legacy,1197,,Smash,,,late,,,,B,manual-edit`]);
});

test("incomplete labels fit, overruns stay apart, and correcting or undoing a boundary never rewrites labels or Rallies CSV", async () => {
  const { state, doc, labels } = comparison();
  const original = structuredClone(labels);
  const page = manualPage(state);
  const counts = () => page.controls().map(node => node.text);
  assert.deepEqual(counts(), ["2 labels", "3 labels", "Not grouped (2)"]);
  assert.ok(page.controls().every(node => node["aria-expanded"] === "false"));
  assert.match(page.open(0), /Player BServe19:37.200 – 19:38.360Player AClear19:38.360 – 19:44.000/);
  assert.match(page.open(1), /Serve19:56.592.*Lift19:57.460.*Smash19:58.120/);
  assert.match(page.open(2), /Drive19:54.000Outside.*Player unknownBlock20:07.200 – 20:07.800Ends after.*005/);
  assert.match(page.app.text, /17\.908/);
  assert.equal(await page.csv("Rallies"), "rally_id,start_sec,end_sec,shot_count,winner,lose_reason,highlight_index,aggregate_confidence\nbwf-ws-2026:rally-004,1177.000,1184.000,,,,,\nbwf-ws-2026:rally-005,1196.592,1207.500,,,,,\n");
  doc.intervals[1].corrected.start = 1191;
  page.refresh();
  assert.deepEqual(counts(), ["2 labels", "4 labels", "Not grouped (1)"]);
  doc.intervals[1].corrected.start = 1196.592;
  page.refresh();
  assert.deepEqual(labels, original);
  labels.at(-1).endSec = 1207.4;
  page.refresh();
  assert.match(page.open(1), /Block20:07.200 – 20:07.500/);
  assert.match(page.app.text, /17\.908/);
  assert.equal(labels.at(-1).endSec, 1207.4);
  labels.at(-1).endSec = 1207.5;
  page.refresh();
  assert.match(page.open(1), /Block20:07.200 – 20:07.500/);
  assert.equal(labels.at(-1).endSec, 1207.5);
  assert.doesNotMatch(page.open(2), /Block/);
  doc.intervals[1].action = "unresolved";
  page.refresh();
  assert.equal(page.controls().length, 0);
  assert.match(page.app.text, /Provisional totals/);
});

test("touching, added and removed rallies use stable start order and keep invalid labels separate", () => {
  const { state, doc, labels } = comparison();
  const added = labeler.addInterval(labeler.normalizeDocument(doc), 1184, 1191, { ...doc.intervals[0], id: "added" });
  state.rallyReviewsByVideo[state.videoKey] = added;
  labels.push({ eventId: "point", startSec: 1184 }, { eventId: "tie", shot: "Lift", startSec: 1184 },
    { eventId: "missing", shot: "Net" }, { eventId: "bad", shot: "Clear", startSec: 1185, endSec: "bad" },
    { eventId: "backwards", shot: "Drive", startSec: 1186, endSec: 1185 });
  const page = manualPage(state);
  assert.match(page.open(1), /Player unknownUnclassified19:44.000.*Lift19:44.000/);
  assert.match(page.open(3), /Clear.*Invalid.*Drive.*Invalid.*Net.*Missing/);
  added.intervals[1].action = "removal";
  page.refresh();
  assert.match(page.open(2), /Lift19:44.000Outside/);
  state.manualLabelsByVideo[state.videoKey] = [];
  page.refresh();
  assert.equal(page.controls().length, 0);
});

// Summary review regressions: preserve current storage, separate evidence sources and keep a press live.
test("current label store wins over retained legacy stores after an edit or deletion", async () => {
  const { state, labels } = comparison();
  const old = [{ ...labels[5], shot: "Drop" }];
  state.labelsByVideo = { [state.videoKey]: old };
  state.manualLabelStore = { videos: { [state.videoKey]: old } };
  const page = manualPage(state);
  assert.match(page.open(1), /Smash/);
  labels.length = 0;
  page.refresh();
  assert.match(page.app.text, /0 manual labels/);
  assert.equal((await page.csv("Shots")).trim().split("\n").length, 1);
  delete state.manualLabelsByVideo;
  page.refresh();
  assert.match(page.open(0), /Drop/);
});

test("switching active videos retains the opening bucket without foreign flat or runtime strokes", async () => {
  const { state } = comparison();
  const page = manualPage(state);
  const other = saved(doubles);
  const drop = { eventId: "smash", shot: "Drop", startSec: 1198 };
  Object.assign(state, { videoKey: other.videoKey, videoUrl: other.videoUrl, manualLabels: [drop] });
  page.storage.bvRuntimeStatus = { videoKey: other.videoKey, result: { strokeEvents: [{ ...drop, eventId: "foreign" }] } };
  page.refresh();
  assert.equal(page.controls().length, 0);
  assert.match(page.app.text, /7 manual labels/);
  const shots = await page.csv("Shots");
  assert.match(shots, /smash,1198.12,,Smash/);
  assert.doesNotMatch(shots, /Drop/);
});

test("accepted suggestions remain only in Shots CSV with their provenance", async () => {
  const { state, labels } = comparison();
  labels.push({ eventId: "accepted", shot: "Push", startSec: 1199, endSec: 1200, source: "auto", status: "accepted", provenance: "suggestion" });
  const page = manualPage(state);
  assert.match(await page.csv("Shots"), /,accepted,1199,1200,Push,,,,,,,,suggestion\n/);
  assert.match(page.app.text, /7 manual labels/);
  assert.doesNotMatch(page.open(1), /Push/);
});

test("imported automatic records do not replace manual IDs or inflate totals", async () => {
  const { state, labels } = comparison();
  labels.push({ ...labels[5], shot: "Drop", provenance: "auto-accepted" }, { ...labels[5], eventId: "model", provenance: "cv" });
  const page = manualPage(state);
  assert.match(page.app.text, /7 manual labels/);
  assert.match(page.open(1), /Smash/);
  assert.doesNotMatch(await page.csv("Shots"), /Drop/);
});

test("elapsed minutes are valid after one hour without permitting invalid seconds or hour components", async () => {
  const { state, labels } = comparison();
  labels.splice(0, labels.length, { eventId: "late", shot: "Clear", time: "60:01.000" },
    { eventId: "invalid", shot: "Block", time: "60:60" }, { eventId: "minutes", shot: "Drive", time: "1:60:01" });
  const page = manualPage(state);
  assert.match(page.open(0), /Clear1:00:01.000Outside.*BlockTime unknownInvalid.*DriveTime unknownInvalid/);
  assert.match(await page.csv("Shots"), /,late,3601,,Clear/);
});

test("unrelated updates keep the pressed disclosure mounted until release", () => {
  const { state } = comparison();
  const page = manualPage(state);
  const pressed = page.controls()[2];
  page.storage.bvRuntimeStatus = { phase: "fallback" };
  page.refresh();
  assert.ok(page.controls()[2] === pressed);
  pressed.click();
  assert.equal(pressed["aria-expanded"], "true");
  assert.match(page.app.text, /Local analysis fallback/);
});

test("reviewed label counts explain partial shot coverage only with the breakdown", () => {
  const { state, labels } = comparison();
  const page = manualPage(state);
  assert.match(page.app.text, /Saved labels may cover only some shots/);
  labels.length = 0;
  page.refresh();
  assert.doesNotMatch(page.app.text, /Saved labels may cover only some shots/);
});

test("elapsed minutes in Match summary do not change overlay import duplicate detection", () => {
  const { analysis } = summary();
  const imported = analysis.normalizeImportedShots([{ eventId: "late", shot: "Clear", startSec: "60:01.000" }], {
    existing: [{ eventId: "earlier", shot: "Clear", startSec: 3601 }]
  });
  assert.equal(imported.imported, 1);
  assert.equal(imported.records[0].startSec, null);
});

test("mixed manual and accepted Shots CSV ties keep saved order", async () => {
  const { state, labels } = comparison();
  labels.splice(1, 0, { eventId: "return", shot: "Lift", startSec: 1177.2, source: "auto", status: "accepted", provenance: "suggestion" });
  const page = manualPage(state);
  const ids = (await page.csv("Shots")).trim().split("\n").slice(1).map(row => row.split(",")[1]);
  assert.deepEqual(ids, labels.map(label => label.eventId));
});

test("malformed runtime strokes cannot hide player review or hide valid shot rows", async () => {
  const { state } = comparison();
  const page = manualPage(state);
  page.open(0);
  state.settings.rallyLabelerEnabled = false;
  page.storage.bvRuntimeStatus = { result: { strokeEvents: [null, "invalid", { eventId: "runtime", shot: "Drop", startSec: 1193 }] } };
  page.refresh();
  assert.match(page.app.text, /Reviewed rallies/);
  const rows = (await page.csv("Shots")).trim().split("\n").slice(1);
  assert.equal(rows.length, 8);
  assert.match(rows[2], /,runtime,1193,1193.4,Drop/);
});

// First-three review: the checked opening is a separate assertion, not a result of saving labels.
test("only an exact confirmed opening counts, including on confirmation-only refresh", () => {
  const { state, doc, labels } = comparison();
  const page = manualPage(state);
  const api = page.analysis;
  const key = state.videoKey;
  const rows = page.model(state, key).rows;
  const openings = () => api.groupLabels(rows, api.normalizeManualLabels(state, { videoKey: key })).groups
    .map(group => api.opening(group, key, state.openingsByVideo?.[key]));
  assert.match(page.app.text, /0 of 1 openings confirmed/);
  const excluded = page.button("Not counted (1)");
  excluded.click();
  assert.equal(excluded["aria-expanded"], "true");
  page.open(0);
  assert.equal(excluded["aria-expanded"], "false");
  assert.match(openings()[0].reason, /third shot/);
  const id = doc.intervals[1].id;
  const signature = openings()[1].signature;
  state.openingsByVideo = { [key]: { [id]: signature } };
  page.refresh();
  assert.match(page.app.text, /1 of 1 openings confirmed/);
  assert.ok(page.button("Lift1"));
  const serve = labels[3];
  for (const change of [{ serveType: "High" }, { servePlacement: "Outside" }, { eventId: "replacement" },
    { startSec: 1196.6 }, { endSec: 1197 }, { player: "B" }, { shot: "Clear" }]) {
    labels[3] = { ...serve, ...change };
    assert.equal(Boolean(openings()[1].confirmed), false);
  }
  labels[3] = serve;
  labels.push({ ...labels[5], eventId: "fourth", startSec: 1198.1201 });
  assert.match(openings()[1].reason, /share a time/);
  labels.at(-1).startSec = 1200;
  assert.equal(openings()[1].confirmed, true);
  for (const [player, shot] of [["A", "Lift"], ["B1", "Lift"], [null, "Lift"], ["B", "Serve"], ["B", "Unknown"]]) {
    Object.assign(labels[4], { player, shot });
    assert.equal(openings()[1].signature, undefined);
  }
  Object.assign(labels[4], { player: "Player B", shot: "Lift" });
  assert.equal(openings()[1].confirmed, true);
  delete state.openingsByVideo[key][id];
  page.refresh();
  assert.equal(page.button("Lift1"), undefined);
});

// Approved Game to 21 example: filtering the return does not change the serving-side denominator.
test("twelve lifts out of 21 lead to nine smashes and three drops, with a wrapping pager", () => {
  const { state, doc, labels } = comparison();
  const key = state.videoKey;
  labels.length = 0;
  const template = doc.intervals[0];
  doc.source.reviewWindow = { startSec: 0, endSec: 300 };
  doc.intervals = Array.from({ length: 21 }, (_, i) => {
    const start = 10 * i;
    const response = i < 12 ? "Lift" : i < 17 ? "Net Shot" : i < 20 ? "Push" : "Drive";
    ["Serve", response, i < 9 ? "Smash" : "Drop"].forEach((shot, j) => labels.push({
      eventId: `r${i}-${j}`, source: "manual", shot, player: j === 1 ? "B" : "A", startSec: start + j
    }));
    return { ...template, id: `r${i}`, action: "approve", original: { start, end: start + 7 }, corrected: null };
  });
  const page = manualPage(state);
  const api = page.analysis;
  const groups = api.groupLabels(page.model(state, key).rows, api.normalizeManualLabels(state, { videoKey: key })).groups;
  assert.equal(groups.length, 21);
  state.openingsByVideo = { [key]: Object.fromEntries(groups.map(group => [group.id, api.opening(group, key).signature])) };
  page.refresh();
  page.button("Lift12").click();
  assert.match(page.app.text, /Pattern 1 of 2.*Smash9 of 21/);
  page.button("Next").click();
  assert.match(page.app.text, /Pattern 2 of 2.*Drop3 of 21/);
  page.button("Next").click();
  assert.match(page.app.text, /Pattern 1 of 2/);
  page.button("Lift12").click();
  assert.match(page.app.text, /Pattern 1 of 5/);
});

// The approved CSV example preserves a quick reply only when both hitters are unambiguous.
test("350 ms drives survive either import order, without weakening duplicate checks", () => {
  const { normalizeImportedShots: load, parseShotsCsv } = summary().analysis;
  const first = { eventId: "return", player: "B2", startSec: 10.6, shot: "Drive" };
  const reply = { eventId: "reply", player: "A2", startSec: 10.95, shot: "Drive" };
  for (const pair of [[first, reply], [reply, first]]) {
    const result = load(pair);
    assert.equal(result.imported, 2);
    assert.equal(load(pair, { existing: result.records }).imported, 0);
    assert.equal(load([pair[1]], { existing: [pair[0]] }).imported, 1);
  }
  for (const change of [{ player: "Player B2" }, { player: "A" }, { player: "Unknown" }, { player: null }, { eventId: "return" }]) {
    assert.equal(load([first, { ...reply, ...change }]).skipped, 1);
  }
  assert.equal(load([first, { ...reply, player: "B2", startSec: 11.1 }]).imported, 2);
  const ambiguous = parseShotsCsv(`shot_id,label,start_sec,player,player_id
reply,Drive,10.95,A2,B2`).rows[0];
  assert.equal(load([ambiguous], { existing: [first] }).skipped, 1);
  assert.equal(load([ambiguous, first]).skipped, 1);
});

// A server and partner can play the same stroke. The approved doubles comparison keeps them separate.
test("doubles patterns distinguish partner replies and every marked or unspecified serve detail", () => {
  const { state, labels } = comparison();
  const page = manualPage(state);
  const api = page.analysis;
  const key = state.videoKey;
  const rows = page.model(state, key).rows;
  labels.splice(0, labels.length, ...["Serve", "Net Shot", "Lift"].map((shot, i) => ({
    eventId: `d${i}`, startSec: 1177 + i, shot, player: ["A1", "B2", "A2"][i], source: "manual"
  })));
  const entries = [];
  for (const serveType of [null, "Short", "Flick", "High"]) {
    for (const servePlacement of [null, "To the T", "Middle", "Across", "Outside"]) {
      Object.assign(labels[0], { serveType, servePlacement });
      for (const player of ["A2", "A1"]) {
        labels[2].player = player;
        const group = api.groupLabels(rows, api.normalizeManualLabels(state, { videoKey: key })).groups[0];
        const signature = api.opening(group, key).signature;
        assert.ok(signature);
        const checked = { [group.id]: signature };
        assert.equal(api.opening({ ...group, end: group.end - 1 }, key, checked).confirmed, false);
        assert.equal(api.opening(group, "youtube:another-game", checked).confirmed, false);
        entries.push(api.opening(group, key, checked));
      }
    }
  }
  const [side] = api.compareOpenings(entries).sides;
  assert.equal(side.patterns.length, 40);
  assert.equal(side.returns.length, 1);
  assert.equal(side.total, 40);
});

// Match editor and Match summary share one local review, even with Developer tools off.
test("summary checks only the chosen rally and rejects a stale edit from another editor", async () => {
  const { state, labels, doc } = comparison();
  const key = state.videoKey;
  const id = doc.intervals[1].id;
  state.settings.rallyLabelerEnabled = false;
  const page = summary(state);
  const worker = matchWorker(page.storage);
  const { send } = worker;
  let response;
  page.chrome.runtime = { sendMessage(message, callback) { response = send(message).then(callback); } };
  assert.equal(page.button("Confirm first 3 shots"), undefined, "the first rally has only two contacts");
  page.button("Next unchecked").click();
  worker.failNext();
  page.button("Confirm first 3 shots").click();
  await response;
  page.respond();
  assert.match(page.app.text, /Opening check not saved/);
  page.button("Confirm first 3 shots").click();
  await response;
  page.respond();
  assert.match(page.app.text, /1 of 1 openings confirmed/);
  assert.deepEqual(Object.keys(page.storage.bvState.openingsByVideo[key]), [id]);
  const signature = page.storage.bvState.openingsByVideo[key][id];
  const queued = { type: "CHECK_OPENING", key, rally: id, previous: signature, signature: "", version: "" };
  const other = saved(doubles);
  assert.equal(await send({ type: "STORE_MATCH", state: other }), true);
  assert.equal(await send(queued), false, "another video took over before the confirmation was written");
  assert.equal(await send({ type: "STORE_MATCH", state }), true);
  const stale = { type: "STORE_MATCH", key, state, checks: {}, previous: "", version: "second-editor" };
  assert.equal(await send(stale), false, "a save based on unchecked labels cannot erase the check");
  page.button("Undo confirmation").click();
  await response;
  page.respond();
  assert.deepEqual(page.storage.bvState.openingsByVideo[key], {});
  assert.deepEqual(page.storage.bvState.manualLabelsByVideo[key], labels);
  assert.equal(await send(stale), true);
  page.button("Confirm first 3 shots").click();
  await response;
  page.respond();
  assert.match(page.app.text, /Opening check not saved/);
  assert.equal(page.storage.bvState.openingsByVideo[key]?.[id], undefined);
});

// A pending review gates comparison and export, not checking an independent rally.
test("an eligible opening can be checked while another rally is pending", async () => {
  const { state, doc } = comparison();
  doc.intervals[0].action = "unresolved";
  const page = summary(state);
  const { send } = matchWorker(page.storage);
  let response;
  page.chrome.runtime = { sendMessage(message, callback) { response = send(message).then(callback); } };
  assert.match(page.app.text, /Provisional totals/);
  assert.match(page.app.nodes.find(node => node["aria-label"] === "Check rally").text, /Rally 2 · 19:56.592/);
  page.button("Confirm first 3 shots").click();
  await response;
  page.respond();
  assert.ok(page.button("Undo confirmation"));
  assert.doesNotMatch(page.app.text, /Patterns in the first 3 shots/);
  assert.equal(page.button().disabled, true);
});

// A popup opening a second video must preserve pre-map labels and undo on the first.
test("unversioned writes migrate the prior video without projecting foreign labels", async () => {
  const { state, labels } = comparison();
  const key = state.videoKey;
  const other = saved(doubles);
  const storage = { bvState: { videoKey: key, manualLabels: labels, lastEdit: { eventId: labels[0].eventId } } };
  const { send } = matchWorker(storage);
  await send({ type: "STORE_MATCH", state: other });
  assert.deepEqual(storage.bvState.manualLabels, []);
  assert.equal(storage.bvState.labelUndoByVideo[key].eventId, labels[0].eventId);
  storage.bvState.manualLabelsByVideo[key].push({ ...labels[0], eventId: "foreign", videoKey: other.videoKey });
  await send({ type: "STORE_MATCH", state: { videoKey: key } });
  assert.deepEqual(storage.bvState.manualLabels.map(row => row.eventId), labels.map(row => row.eventId));
  assert.equal(storage.bvState.lastEdit.eventId, labels[0].eventId);
});

// Match summary scopes the existing reviewed table and opening check, not the exported review.
test("game selection filters reviewed rallies and openings, Match restores unscored rows", () => {
  const state = saved(doubles), key = state.videoKey;
  const doc = labeler.normalizeDocument(state.rallyReviewsByVideo[key]);
  const rows = doubles.boundaries;
  const first = labeler.recordScore(doc, null, rows[0].id, { game: 1, before: [0, 0], result: "A" });
  state.scoresByVideo = { [key]: labeler.recordScore(doc, first, rows[1].id, { game: 2, before: [9, 8], result: "let" }) };
  const { app, button } = summary(state);
  const options = () => app.nodes.find(n => n["aria-label"] === "Check rally").children.map(n => n.value);
  const table = () => app.nodes.find(n => n["aria-label"] === "Reviewed rallies").text;
  app.nodes.find(n => n["data-score-game"] === "2").click();
  assert.deepEqual(options(), [rows[1].id]);
  assert.match(table(), /9–8/);
  assert.doesNotMatch(table(), /0–0/);
  const scope = app.nodes.find(n => n["aria-label"] === "Scope");
  scope.selectedIndex = scope.children.findIndex(option => option.text === "Game 1");
  scope.change();
  assert.deepEqual(options(), [rows[0].id]);
  assert.match(table(), /0–0/);
  button("Match").click();
  assert.deepEqual(options(), rows.map(row => row.id));
  assert.ok(table().includes(rows.at(-1).id));
});

// A tie with contact three is still an opening gap: the order is unknown.
test("one-tap review: the summary and worker both exclude gaps through contact three only", async () => {
  const { state, doc } = comparison();
  const key = state.videoKey, id = doc.intervals[1].id;
  const page = manualPage(state);
  const worker = matchWorker(page.storage);
  const group = page.analysis.groupLabels(page.model(state, key).rows, page.analysis.normalizeManualLabels(state, { videoKey: key })).groups[1];
  const signature = page.analysis.opening(group, key).signature;
  const check = { type: "CHECK_OPENING", key, rally: id, previous: "", signature, version: "" };
  const hit = (timeMs, order) => ({ id: `tap-${order}`, timeMs, order });
  state.hitsByVideo = { [key]: [null, { id: "missing-time", order: 0 }, hit(1198121, 1)] };
  assert.equal(await worker.send(check), true);
  page.refresh();
  assert.match(page.app.text, /1 of 1 openings confirmed/);
  const changed = structuredClone(page.storage.bvState);
  changed.hitsByVideo[key].push(hit(1198120, 2));
  assert.ok(await worker.send({ type: "STORE_MATCH", state: changed, key, checks: { [id]: signature }, previous: "", version: "tied" }));
  assert.equal(page.storage.bvState.openingsByVideo[key][id], undefined);
  assert.equal(await worker.send({ ...check, version: "tied" }), false);
  page.storage.bvState.hitsByVideo[key].push(hit(1197100, 3));
  page.refresh();
  page.button("Not counted (1)").click();
  assert.match(page.app.text, /Label the hit at 19:57.100 first/);
  assert.doesNotMatch(page.app.text, /1 of 1 openings confirmed/);
  assert.equal(await worker.send({ ...check, version: "tied" }), false);
});

test("one-tap review: a late burst keeps a confirmed opening when the active video has changed", async () => {
  const { state, doc } = comparison();
  const key = state.videoKey, id = doc.intervals[1].id;
  const page = manualPage(state);
  const worker = matchWorker(page.storage);
  const group = page.analysis.groupLabels(page.model(state, key).rows, page.analysis.normalizeManualLabels(state, { videoKey: key })).groups[1];
  const signature = page.analysis.opening(group, key).signature;
  const check = { type: "CHECK_OPENING", key, rally: id, previous: "", signature, version: "" };
  assert.ok(await worker.send(check));
  const next = structuredClone(page.storage.bvState);
  const other = saved(doubles);
  next.videoKey = other.videoKey; next.videoUrl = other.videoUrl;
  Object.assign(next.rallyReviewsByVideo, other.rallyReviewsByVideo);
  next.hitsByVideo = { [key]: [{ id: "late", timeMs: 1198500, order: 1 }] };
  const checks = { [id]: signature };
  assert.ok(await worker.send({ type: "STORE_MATCH", key, state: next, previous: "", version: "later", checks }));
  assert.equal(page.storage.bvState.openingsByVideo[key][id], signature);
  assert.equal(await worker.send({ ...check, previous: signature, signature: "", version: "later" }), false);
});

// Saved review ownership: both download and queued confirmation re-read the
// latest review, even when the previous signature and version still match.
test("saved review lookup rechecks export and queued opening ownership", async () => {
  const { state, doc } = comparison();
  const key = state.videoKey, rally = doc.intervals[1].id;
  const page = manualPage(state);
  const worker = matchWorker(page.storage);
  const group = page.analysis.groupLabels(page.model(state, key).rows, page.analysis.normalizeManualLabels(state, { videoKey: key })).groups[1];
  const signature = page.analysis.opening(group, key).signature;
  const other = saved(doubles);
  for (const [name, review, active] of [
    ["changed active key", doc, { videoKey: other.videoKey }],
    ["changed active URL", doc, { videoUrl: other.videoUrl }],
    ...reviewCases(doc)
  ]) {
    page.storage.bvState = structuredClone(state);
    page.refresh();
    page.button().click();
    const pending = worker.send({ type: "CHECK_OPENING", key, rally, previous: "", signature, version: "" });
    Object.assign(page.storage.bvState, active);
    page.storage.bvState.rallyReviewsByVideo = review ? { [key]: review } : {};
    page.respond();
    assert.equal(await pending, name === "usable", name);
    assert.equal(page.files.length, name === "usable" ? 1 : 0, name);
  }
});

test("summary rechecks the partner split on score undo and protects a queued note across a video switch", async () => {
  const initial = savedPractice(), key = initial.videoKey;
  const page = summary(initial);
  const { send } = matchWorker(page.storage);
  const rally = initial.rallyReviewsByVideo[key].intervals[21];
  const pick = page.app.nodes.find(n => n["aria-label"] === "Check rally");
  pick.change({ target: { value: rally.id } });
  let response;
  page.chrome.runtime = { sendMessage(message, callback) { response = send(message).then(callback); } };
  page.button("Confirm first 3 shots").click();
  await response;
  page.respond();
  const confirmed = structuredClone(page.storage.bvState);
  const edit = (state, previous, version) => send({ type: "STORE_MATCH", key, state, previous, version, checks: confirmed.openingsByVideo[key] });
  const scored = structuredClone(confirmed);
  scored.scoresByVideo[key] = labeler.recordScore(scored.rallyReviewsByVideo[key], scored.scoresByVideo[key], rally.id, { result: "A" });
  assert.equal(await edit(scored, "", "point"), true);
  page.refresh();
  assert.match(page.app.text, /7 of 10 won/);
  assert.ok(page.button("Partner · 5/6 won"));
  assert.ok(page.button("Server · 2/4 won"));
  assert.equal(await edit(confirmed, "point", "undo"), true);
  page.refresh();
  assert.ok(page.button("Partner · 4/5 won"));
  assert.match(page.app.text, /6 of 9 won/);
  const pattern = page.app.nodes.find(n => n.tag === "details" && n.text.includes("6 of 9 won"));
  pattern.open = true;
  pattern.toggle();
  page.button("Bookmark").click();
  const leaving = send({ type: "STORE_MATCH", state: saved() });
  await response;
  assert.equal(await leaving, true);
  assert.equal(page.storage.bvState.reviewNotesByVideo[key].bookmarks.items[0].intervalId, initial.rallyReviewsByVideo[key].intervals[5].id);
  assert.deepEqual(page.storage.bvState.scoresByVideo[key], confirmed.scoresByVideo[key]);
  assert.deepEqual(page.storage.bvState.manualLabelsByVideo[key], initial.manualLabelsByVideo[key]);
  page.respond();
  assert.doesNotMatch(page.app.text, /Points won on serve/);
});

// Practice question recovery: a storage redraw isn't a submission or a worker reply.
for (const update of ["score", "version"]) test(`a ${update} refresh keeps the question editable until an explicit save`, async () => {
  const state = savedPractice(), key = state.videoKey;
  const page = summary(state), worker = matchWorker(page.storage);
  const fold = page.app.nodes.find(n => n.tag === "details" && n.text.includes("Bookmarks"));
  fold.open = true; fold.toggle();
  const field = () => page.app.querySelector("textarea");
  const saved = () => page.storage.bvState.reviewNotesByVideo?.[key]?.bookmarks.question;
  const question = "Who covers?";
  const requests = [];
  page.chrome.runtime = { sendMessage(message, reply) { requests.push({ message, reply }); } };
  const original = field();
  original.value = question;
  original.dispatchEvent(new Event("input"));
  page.refresh("bvRuntimeStatus");
  assert.match(page.app.text, /Unsaved practice question/);
  if (update === "score") {
    const doc = state.rallyReviewsByVideo[key];
    state.scoresByVideo[key] = labeler.recordScore(doc, null, doc.intervals[0].id, { game: 1, before: [0, 0], result: "A" });
  }
  state.matchVersions = { [key]: "next" };
  page.refresh();
  original.change();
  assert.equal(requests.length, 0);
  assert.equal(field().value, question);
  assert.match(page.app.text, /Unsaved practice question/);
  assert.doesNotMatch(page.app.text, /Retry note|not saved|Finish the current save/);
  assert.equal(saved(), undefined);
  assert.deepEqual(page.announcements, ["Unsaved practice question"]);
  page.button("Save question").click();
  page.refresh();
  assert.equal(requests.length, 1);
  assert.match(page.app.text, /Saving…/);
  assert.doesNotMatch(page.app.text, /not saved|Retry note/);
  worker.failNext();
  requests[0].reply(await worker.send(requests[0].message)); page.respond();
  page.refresh();
  assert.equal(requests.length, 1);
  assert.equal(field().value, question);
  assert.equal(saved(), undefined);
  assert.match(page.app.text, /Practice question not saved/);
  page.button("Retry note").click();
  assert.equal(requests.length, 2);
  const ok = await worker.send(requests[1].message);
  page.refresh();
  assert.equal(saved(), question);
  assert.match(page.app.text, /Saving…/);
  requests[1].reply(ok); page.respond();
  assert.equal(field().value, question);
  assert.match(page.app.text, /Practice question saved/);
  assert.doesNotMatch(page.app.text, /Unsaved practice question|Retry note/);
  assert.deepEqual(page.announcements.slice(1), ["Saving…", "Practice question not saved.", "Saving…", "Practice question saved."]);
});

// A late rejection cannot offer a retry over a newer question or save a separate failed bookmark.
test("question recovery follows the saved text while bookmark retry stays independent", async () => {
  const state = savedPractice(), key = state.videoKey;
  const page = summary(state), worker = matchWorker(page.storage);
  const fold = page.app.nodes.find(n => n.tag === "details" && n.text.includes("Bookmarks"));
  fold.open = true; fold.toggle();
  let request;
  page.chrome.runtime = { sendMessage(message, reply) { request = { message, reply }; } };
  const field = () => page.app.querySelector("textarea");
  const type = text => { field().value = text; field().dispatchEvent(new Event("input")); };
  const reject = async () => {
    worker.failNext();
    request.reply(await worker.send(request.message)); page.respond();
  };
  page.button("Bookmark").click(); await reject();
  type("Who takes the lift?"); field().change(); await reject();
  assert.ok(page.button("Retry note"));
  assert.ok(page.button("Retry other edit"));
  page.button("Retry other edit").click();
  request.reply(await worker.send(request.message)); page.respond();
  const notes = page.storage.bvState.reviewNotesByVideo[key];
  assert.equal(notes.bookmarks.items.length, 1);
  assert.equal(notes.bookmarks.question, "");
  page.button("Retry note").click();
  notes.bookmarks.question = "Who covers the net?";
  notes.revision++;
  page.refresh();
  assert.match(page.app.text, /Saving…/);
  request.reply(await worker.send(request.message)); page.respond();
  assert.equal(field().value, "Who takes the lift?");
  assert.equal(page.button("Retry note"), undefined);
  assert.equal(page.button("Undo"), undefined);
  page.button("Use saved question").click(); page.respond();
  assert.equal(field().value, "Who covers the net?");
  assert.equal(page.storage.bvState.reviewNotesByVideo[key].bookmarks.question, "Who covers the net?");
});

// Private question edits must keep the original saved base across summary refreshes.
test("bookmark picker survives refresh and a dirty question cannot overwrite another tab", () => {
  const state = savedPractice(), key = state.videoKey;
  const page = summary(state);
  const fold = page.app.nodes.find(n => n.tag === "details" && n.text.includes("Bookmarks"));
  fold.open = true; fold.toggle();
  const picker = () => page.app.nodes.find(n => n["aria-label"] === "Rally to bookmark");
  const field = () => page.app.querySelector("textarea");
  const type = text => { field().value = text; field().dispatchEvent(new Event("input")); };
  picker().change({ target: { value: "serve-196" } });
  type("Draft"); type("");
  state.reviewNotesByVideo = { [key]: { schema: 1, revision: 1, bookmarks: { videoKey: key, items: [], question: "Who covers?" } } };
  page.refresh();
  assert.equal(field().value, "Who covers?");
  assert.equal(picker().value, "serve-196");
  type("At the net?");
  state.reviewNotesByVideo[key].bookmarks.question = "When do I move?";
  state.reviewNotesByVideo[key].revision++;
  page.refresh();
  assert.equal(field().value, "At the net?");
  assert.match(page.app.text, /Saved: When do I move/);
  let sends = 0;
  page.chrome.runtime = { sendMessage() { sends++; throw Error("Disconnected"); } };
  type("On the smash?"); field().change();
  assert.equal(sends, 0);
  page.button("Use saved question").click(); page.respond();
  type("Where do I move?"); field().change(); page.respond();
  assert.equal(sends, 1);
  assert.equal(field().value, "Where do I move?");
  let reply;
  page.chrome.runtime.sendMessage = (_, done) => { reply = done; };
  page.button("Retry note").click();
  const panel = () => page.app.nodes.find(n => n.className === "bv-match-tools");
  assert.equal(panel().inert, true);
  reply(false); page.respond();
  assert.equal(panel().inert, false);
  assert.equal(field().value, "Where do I move?");
});

// Errors and Bookmarks share a saved result, not a navigation command.
test("selecting pressure reveals its neighbours and a bookmark names the winning side", () => {
  const state = savedPractice(), key = state.videoKey;
  const page = summary(state);
  const read = () => page.tools.snapshot(state, key, "active");
  const point = read().rallies[14];
  const id = point.id;
  const items = [page.tools.ref(read(), point)];
  state.reviewNotesByVideo = { [key]: { schema: 1, bookmarks: { videoKey: key, items, question: "" } } };
  for (const change of [{ type: "miss", eventId: point.shots[4].eventId }, { type: "call", call: "forced" },
    { type: "pressure", eventId: point.shots[3].eventId }]) {
    state.reviewNotesByVideo[key].errors = { [id]: page.errors.edit({ ...read(), rallyId: id }, change) };
  }
  page.refresh();
  function open(name) {
    const fold = page.app.nodes.find(n => n.tag === "details" && n.text.includes(name));
    fold.open = true; fold.toggle();
    return fold;
  }
  assert.match(open("Bookmarks").text, /Side B won/);
  open("Errors");
  page.app.nodes.find(n => n["aria-label"] === "Review a miss").change({ target: { value: id } });
  page.button("Select pressure shot").click();
  const list = page.app.nodes.find(n => n["aria-label"] === "Rally 15 shots");
  assert.equal(list.children.length, 5);
  assert.match(list.children[3].text, /Pressure · Shot 4 · B2 Block/);
  assert.equal(list.children[3].focused, true);
});

// A successful bookmark edit acknowledges the order only, not a previously rejected question.
test("an unsaved question keeps its own retry after a bookmark succeeds", async () => {
  const state = savedPractice(), key = state.videoKey;
  const page = summary(state), worker = matchWorker(page.storage);
  let response;
  page.chrome.runtime = { sendMessage(message, callback) { response = worker.send(message).then(callback); } };
  const fold = page.app.nodes.find(n => n.tag === "details" && n.text.includes("Bookmarks"));
  fold.open = true; fold.toggle();
  const field = page.app.querySelector("textarea");
  const question = "When should I cover the net?";
  field.value = question;
  field.dispatchEvent(new Event("input"));
  worker.failNext();
  field.change(); await response; page.respond();
  page.button("Bookmark").click(); await response; page.respond();
  const saved = () => page.storage.bvState.reviewNotesByVideo[key].bookmarks;
  assert.equal(saved().items.length, 1);
  assert.equal(saved().question, "");
  assert.match(page.app.text, /Practice question not saved/);
  page.button("Retry note").click(); await response; page.respond();
  assert.equal(saved().question, question);
  assert.equal(saved().items.length, 1);
  assert.doesNotMatch(page.app.text, /Practice question not saved/);
  const edited = page.app.querySelector("textarea");
  assert.match(page.app.text, /Practice question saved/);
  edited.value = "When should I move back?";
  edited.dispatchEvent(new Event("input"));
  assert.doesNotMatch(page.app.text, /Practice question saved/);
  assert.match(page.app.text, /Unsaved practice question/);
  assert.equal(saved().question, question);
});

// A clean question emits no change event on blur, so the input event must retire its own recovery controls.
test("reverting a failed question clears its retry without discarding a failed bookmark", async () => {
  const state = savedPractice(), key = state.videoKey;
  state.reviewNotesByVideo = { [key]: { schema: 1, bookmarks: { videoKey: key, items: [], question: "Cover the net?" } } };
  const page = summary(state), worker = matchWorker(page.storage);
  let response;
  page.chrome.runtime = { sendMessage(message, callback) { response = worker.send(message).then(callback); } };
  const fold = page.app.nodes.find(n => n.tag === "details" && n.text.includes("Bookmarks"));
  fold.open = true; fold.toggle();
  const field = () => page.app.querySelector("textarea");
  const type = text => { field().value = text; field().dispatchEvent(new Event("input")); };
  worker.failNext();
  type("Who takes the lift?"); field().change(); await response; page.respond();
  assert.ok(page.button("Retry note"));
  type("Cover the net?");
  assert.equal(page.button("Retry note"), undefined);
  assert.doesNotMatch(page.app.text, /not saved/i);
  worker.failNext();
  page.button("Bookmark").click(); await response; page.respond();
  type("Move forward?"); type("Cover the net?");
  page.button("Retry note").click(); await response; page.respond();
  const saved = page.storage.bvState.reviewNotesByVideo[key].bookmarks;
  assert.equal(saved.items.length, 1);
  assert.equal(saved.question, "Cover the net?");
});

// Reviewed rallies use the same number as the editor; exports retain the immutable addition ID.
test("added rallies show a number and time while CSV keeps the saved identity", async () => {
  const { state, doc, labels } = comparison();
  const id = crypto.randomUUID();
  state.rallyReviewsByVideo[state.videoKey] = labeler.addInterval(labeler.normalizeDocument(doc), 1184, 1191, { ...doc.intervals[0], id });
  labels.push({ eventId: "serve-added", startSec: 1184, shot: "Serve", player: "A" },
    { eventId: "overrun", startSec: 1189, endSec: 1192, shot: "Lift", player: "B" });
  const page = manualPage(state);
  const table = page.app.nodes.find(n => n["aria-label"] === "Reviewed rallies");
  const rally = table.nodes.find(node => node.tag === "tr" && node.children[0]?.text === "Rally 2");
  assert.equal(rally?.children[1].text, "19:44.000");
  assert.match(page.controls()[1]["aria-label"], /Rally 2 · 19:44\.000/);
  assert.match(page.open(3), /Ends after Rally 2/);
  assert.ok(!page.app.text.includes(id));
  assert.ok((await page.csv("Rallies")).includes(`${id},1184.000,1191.000,`));
});

// Approved summary design: preserve the recorded type even when it needs a correction.
test("an unfamiliar imported serve stays readable without borrowing a typed shuttle", () => {
  const { state, labels } = comparison();
  labels.find(row => row.eventId === "serve-a").serveType = "Wide";
  const page = manualPage(state);
  const picker = page.app.nodes.find(node => node["aria-label"] === "Check rally");
  picker.change({ target: { value: picker.children[1].value } });
  const opening = page.app.nodes.find(node => node.className === "bv-opening-check");
  assert.match(opening.text, /Wide/);
  assert.match(opening.text, /Check the serve details/);
  assert.ok(opening.querySelector("li").nodes.some(node => node["data-bso-icon"] === "Serve"));
  assert.ok(!opening.nodes.some(node => node["data-serve"]));
  assert.match(page.open(1), /Wide/);
  const list = page.app.nodes.find(node => node.className === "bv-saved-labels" && node.text.includes("Wide"));
  assert.deepEqual(list.nodes.filter(node => node["data-review-side"]).map(node => node["data-review-side"]), ["A", "B", "A"]);
});
