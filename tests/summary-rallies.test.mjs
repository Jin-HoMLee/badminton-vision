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
  replaceChildren(...children) { this.children = children; }
  setAttribute(name, value) { this[name] = value; }
  addEventListener(name, fn) { this[name] = fn; }
  get text() { return this.children.map(child => child.text).join(""); }
  get nodes() { return [this, ...this.children.flatMap(child => child.nodes || [])]; }
}

function summary(initial = saved()) {
  const app = new Element("main");
  const files = [];
  let notify;
  const storage = { bvState: initial, bvRuntimeStatus: { resultKind: "runtime-integration-probe" } };
  const reads = [];
  const context = vm.createContext({ URL, URLSearchParams, Blob, setTimeout,
    location: { search: `?from=${encodeURIComponent(initial.videoUrl)}` },
    chrome: { storage: { local: { get: (_, callback) => reads.push(callback) }, onChanged: { addListener: fn => { notify = fn; } } } },
    document: {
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
  return { app, files, storage, respond, button, model: context.BVSummary.reviewedRallies,
    refresh() { notify({ bvState: {} }, "local"); respond(); } };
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
