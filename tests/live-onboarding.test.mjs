import { savedPractice } from "./review-match.mjs";
import { reviewCases } from "./saved-review-cases.mjs";
import { matchWorker } from "./match-worker.mjs";
import rallyModel from "../src/rally-labeler.js";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import { test } from "node:test";

const contentBundleSources = [
  "src/extension/common/protocol.js",
  "src/extension/common/player-tracking.js",
  "src/extension/common/frame-transport.js",
  "src/extension/common/capabilities.js",
  "src/extension/common/synchronization.js",
  "src/extension/content/capture.js",
  "src/extension/content/video-discovery.js",
  "src/extension/content/runtime.js",
  "src/runtime.js",
  "src/analysis.js",
  "analysis/index.js",
  "src/calibration.js",
  "src/panel-layout.js",
  "src/seed-card.js",
  "src/fixtures.js",
  "src/review.js",
  "src/provenance.js",
  "src/rally-labeler.js",
  "src/state.js",
  "src/ui.js",
  ...["openings", "doubles", "bookmarks", "errors", "rally-check", "match", "view"].map(name => `src/review-tools/${name}.js`),
  "src/hough-guidance.js",
  "src/content.js"
];

async function loadContentBundle() {
  try { return await readFile("dist/content.bundle.js", "utf8"); } catch (_) {
    const sources = await Promise.all(contentBundleSources.map((file) => readFile(file, "utf8")));
    return [
      "(function (root) {",
      "  if (root.__BV_CONTENT_BUNDLE_LOADED__) return;",
      "  root.__BV_CONTENT_BUNDLE_LOADED__ = true;",
      ...sources,
      "})(typeof globalThis === \"object\" ? globalThis : self);"
    ].join("\n");
  }
}

class FakeNode {
  constructor(tagName = "div", nodeType = 1) {
    this.tagName = tagName.toUpperCase();
    this.nodeType = nodeType;
    this.children = [];
    this.parentNode = null;
    this.style = {};
    this.attributes = Object.create(null);
    this.listeners = Object.create(null);
    this.className = "";
    this.textContent = "";
    this.isConnected = true;
    this.capturedPointerId = null;
    this.releasedPointerId = null;
  }

  setPointerCapture(pointerId) { this.capturedPointerId = pointerId; }
  hasPointerCapture(pointerId) { return this.capturedPointerId === pointerId; }
  releasePointerCapture(pointerId) { this.releasedPointerId = pointerId; this.capturedPointerId = null; }

  appendChild(child) {
    if (child == null) return child;
    if (child.parentNode && child.parentNode.children) {
      const index = child.parentNode.children.indexOf(child);
      if (index >= 0) child.parentNode.children.splice(index, 1);
    }
    this.children.push(child);
    child.parentNode = this;
    return child;
  }

  contains(node) {
    return this === node || this.children.some((child) => child === node || child.contains?.(node));
  }

  insertBefore(child, reference) {
    if (!reference) return this.appendChild(child);
    if (child === reference) return child;
    child.remove();
    this.children.splice(this.children.indexOf(reference), 0, child);
    child.parentNode = this;
    return child;
  }

  append(...children) { children.forEach(child => this.appendChild(child)); }
  replaceWith(node) {
    this.parentNode.insertBefore(node, this);
    this.remove();
  }
  replaceChildren(...children) {
    this.children = [];
    children.forEach((child) => this.appendChild(child));
  }

  setAttribute(name, value) {
    this.attributes[name] = String(value);
    if (name === "class") this.className = String(value);
  }

  getAttribute(name) { return this.attributes[name] ?? null; }

  addEventListener(name, listener) {
    (this.listeners[name] ||= []).push(listener);
  }

  dispatchEvent(event) {
    event = Object.assign({
      target: this,
      defaultPrevented: false,
      preventDefault() { this.defaultPrevented = true; },
      stopPropagation() {}
    }, event);
    for (const listener of this.listeners[event.type] || []) listener.call(this, event);
  }

  click() { this.dispatchEvent({ type: "click", target: this }); }

  getBoundingClientRect() {
    return this.rect || { left: 0, top: 0, width: 640, height: 360 };
  }

  attachShadow() {
    this.shadowRoot = new FakeNode("shadow-root");
    return this.shadowRoot;
  }

  focus() { this.focused = true; }

  remove() {
    if (!this.parentNode) return;
    this.parentNode.children = this.parentNode.children.filter((child) => child !== this);
    this.parentNode = null;
  }

  matches(selector) {
    if (selector === "video") return this.tagName === "VIDEO";
    if (selector === "button") return this.tagName === "BUTTON";
    if (selector.startsWith(".")) return this.className.split(/\s+/).includes(selector.slice(1));
    const attribute = selector.match(/^\[([^=\]]+)(?:=["']?([^\]"']+)["']?)?\]$/);
    if (attribute) return Object.hasOwn(this.attributes, attribute[1]) && (attribute[2] == null || this.attributes[attribute[1]] === attribute[2]);
    return this.tagName.toLowerCase() === selector.toLowerCase();
  }

  querySelector(selector) {
    for (const child of this.children) {
      if (child.matches?.(selector)) return child;
      const nested = child.querySelector?.(selector);
      if (nested) return nested;
    }
    return null;
  }

  querySelectorAll(selector) {
    const result = [];
    for (const child of this.children) {
      if (child.matches?.(selector)) result.push(child);
      if (child.querySelectorAll) result.push(...child.querySelectorAll(selector));
    }
    return result;
  }
}

class FakeDocument extends FakeNode {
  constructor() {
    super("document");
    this.created = [];
    this.documentElement = new FakeNode("html");
    this.body = new FakeNode("body");
    this.documentElement.appendChild(this.body);
    this.appendChild(this.documentElement);
  }

  createElement(tagName) {
    const node = new FakeNode(tagName);
    this.created.push(node);
    return node;
  }
  createElementNS(_namespace, tagName) { return new FakeNode(tagName); }
  createTextNode(text) { const node = new FakeNode("#text", 3); node.textContent = String(text); return node; }
  getElementById(id) {
    return this.querySelector(`[id="${id}"]`);
  }
}

async function createSession({ useWorker = false, videoUrl = "https://www.youtube.com/watch?v=real-match", bundle = false, storedState = { videoKey: "youtube:real-match", enabled: false, seeded: false }, runtimeError = null, videoPresent = true } = {}) {
  const documentRef = new FakeDocument();
  const video = videoPresent ? new FakeNode("video") : null;
  if (video) {
    Object.assign(video, { currentTime: 12, paused: false, muted: false, playbackRate: 1, readyState: 4, videoWidth: 640, videoHeight: 360 });
    const videoContainer = new FakeNode("div");
    documentRef.body.appendChild(videoContainer);
    videoContainer.appendChild(video);
  }
  const retiredOverlay = new FakeNode("div");
  retiredOverlay.setAttribute("data-bso-runtime-overlay", "true");
  documentRef.body.appendChild(retiredOverlay);
  if (bundle) {
    const staleContentHost = new FakeNode("div");
    staleContentHost.setAttribute("data-badminton-vision", "overlay");
    documentRef.body.appendChild(staleContentHost);
  }
  const storageReads = [];
  const storageWrites = [];
  const windowListeners = Object.create(null);
  let onMessage;
  const messageListeners = [];
  let runtimeStarts = 0;
  let runtimeChange = null, mediaFrame;
  let runtimeStops = 0;
  let mutationObserverCallback = null;
  let runtimeOnChange = null;
  const chromeApi = {
    runtime: {
      lastError: null,
      getURL: (path) => `chrome-extension://test/${path}`,
      getManifest: () => ({ name: "Badminton Vision", version: "0.1.0" }),
      sendMessage: (_message, callback) => callback?.(),
      onMessage: { addListener: (listener) => { onMessage = listener; messageListeners.push(listener); } }
    },
    storage: {
      local: {
        get: (_keys, callback) => storageReads.push(callback),
        set: (value, callback) => { storageWrites.push(value); callback?.(); }
      }
    }
  };
  const storage = { bvState: structuredClone(storedState) };
  let notify, worker, pending = [];
  if (useWorker) {
    worker = matchWorker(storage, (...args) => notify(...args));
    chromeApi.storage.onChanged = { addListener(fn) { notify = fn; } };
    chromeApi.runtime.id = "offline";
    let hydrated = false;
    chromeApi.storage.local.get = (_keys, callback) => {
      if (hydrated) callback(structuredClone(storage));
      else { hydrated = true; storageReads.push(callback); }
    };
    chromeApi.runtime.sendMessage = (message, callback) => {
      if (!["STORE_MATCH", "REVIEW_NOTE"].includes(message.type)) return callback?.();
      pending.push(worker.send(message).then(callback));
    };
  }
  const context = vm.createContext({
    console,
    document: documentRef,
    window: null,
    chrome: chromeApi,
    location: { href: videoUrl },
    URL,
    Blob,
    setTimeout,
    clearTimeout,
    MutationObserver: class {
      constructor(callback) { mutationObserverCallback = callback; }
      observe() {}
      disconnect() {}
    },
    ResizeObserver: class { observe() {} disconnect() {} },
    crypto: useWorker ? globalThis.crypto : { randomUUID: () => "test-session" }
  });
  context.window = context;
  context.addEventListener = (name, listener) => { (windowListeners[name] ||= []).push(listener); };
  context.removeEventListener = (name, listener) => { windowListeners[name] = (windowListeners[name] || []).filter((item) => item !== listener); };
  const files = bundle
    ? []
    : ["src/rally-labeler.js", "src/state.js", "analysis/index.js", "src/calibration.js", "src/panel-layout.js", "src/seed-card.js", "src/fixtures.js", "src/review.js", "src/provenance.js", "src/analysis.js", "src/ui.js", ...contentBundleSources.filter(file => file.includes("review-tools/")), "src/hough-guidance.js", "src/content.js"];
  if (!bundle) {
    context.BVRuntime = {
      startIntegratedRuntime: (options = {}) => {
        mediaFrame = options.onMediaTime;
        runtimeChange = options.onChange || null;
        runtimeStarts += 1;
        runtimeOnChange = options && options.onChange;
        return { controller: { sessionId: "test-session", stop: () => { runtimeStops += 1; } } };
      }
    };
  }
  for (const file of files) {
    vm.runInContext(await readFile(file, "utf8"), context, { filename: file });
  }
  if (bundle) {
    vm.runInContext(await loadContentBundle(), context, { filename: "dist/content.bundle.js" });
  }
  if (bundle) {
    context.BVRuntime.startIntegratedRuntime = (options = {}) => {
      runtimeChange = options.onChange || null;
      runtimeStarts += 1;
      runtimeOnChange = options && options.onChange;
      if (runtimeError) throw new Error(runtimeError);
      return { controller: { sessionId: "test-session", stop: () => { runtimeStops += 1; } } };
    };
  }

  return {
    documentRef,
    video,
    storageReads,
    storageWrites,
    context,
    worker, storage,
    async drain() { while (pending.length) await Promise.all(pending.splice(0)); },
    messageListeners,
    get onMessage() { return onMessage; },
    get runtimeStarts() { return runtimeStarts; },
    get runtimeStops() { return runtimeStops; },
    runtimeUpdate(view) { runtimeChange?.(view); },
    mediaFrame(time) { mediaFrame(time); },
    runtimePublisher() { return runtimeOnChange; },
    publishRuntimeView(view) { assert.equal(typeof runtimeOnChange, "function"); runtimeOnChange(view); },
    emitWindow(name, event = {}) { (windowListeners[name] || []).slice().forEach((listener) => listener(Object.assign({ type: name }, event))); },
    emitMutations(records) { mutationObserverCallback?.(records); },
    emitKey(key, { target = null } = {}) {
      let prevented = false;
      const event = { type: "keydown", key, target, preventDefault() { prevented = true; } };
      (windowListeners.keydown || []).slice().forEach((listener) => listener(event));
      return prevented;
    },
    flushStorage(value = storedState) {
      assert.equal(storageReads.length, 1);
      storageReads.shift()({ bvState: value });
    },
    host() { return documentRef.querySelector("[data-badminton-vision]"); },
    overlayRoot() { return this.host().shadowRoot.querySelector(".bv-overlay-root"); }
  };
}

async function createPopupSession({ deferStorage = false, failInjection = false, receiver = null, missingReceiver = !receiver, tabUrl = "https://www.youtube.com/watch?v=real-match", tabTitle = "Real Match Title - YouTube", tabSnapshots = null, videoInfo = null, initialVideoKey = "youtube:real-match", runtimeStatus = null, storedState = null } = {}) {
  const documentRef = new FakeDocument();
  const app = new FakeNode("main");
  app.setAttribute("id", "app");
  documentRef.body.appendChild(app);
  const manifest = JSON.parse(await readFile("manifest.json", "utf8"));
  const sent = [];
  let injection = null;
  let closed = false;
  const storageReads = [];
  const snapshots = Array.isArray(tabSnapshots) && tabSnapshots.length ? tabSnapshots : [{ url: tabUrl, title: tabTitle }];
  let tabQueryCount = 0;
  const stored = Object.assign({ bvState: storedState || { videoKey: initialVideoKey, enabled: false, seeded: false }, bvVideoInfo: videoInfo }, runtimeStatus ? { bvRuntimeStatus: runtimeStatus } : {});
  const runtime = {
    lastError: null,
    getURL: (path) => `chrome-extension://test/${path}`,
    getManifest: () => manifest
  };
  const chromeApi = {
    runtime,
    tabs: {
      query: (_query, callback) => {
        const snapshot = snapshots[Math.min(tabQueryCount++, snapshots.length - 1)];
        callback(snapshot && snapshot.url ? [{ id: 7, url: snapshot.url, title: snapshot.title }] : []);
      },
      sendMessage: (tabId, message, callback) => {
        sent.push({ tabId, message });
        function fail(reason) {
          runtime.lastError = { message: reason };
          callback?.();
          runtime.lastError = null;
        }
        if (missingReceiver && !injection) return fail("Could not establish connection. Receiving end does not exist.");
        if (!receiver) return callback?.({ ok: true });
        // Chrome closes an unanswered callback port unless the listener returns literal true.
        let replied = false;
        const keepOpen = receiver(message, {}, (response) => {
          replied = true;
          callback?.(response);
        });
        if (!replied && keepOpen !== true) fail("The message port closed before a response was received.");
      }
    },
    scripting: {
      executeScript: (details, callback) => {
        injection = details;
        runtime.lastError = failInjection ? { message: "Chrome rejected content bundle injection." } : null;
        callback?.();
        runtime.lastError = null;
      }
    },
    storage: { local: {
      get: (_keys, callback) => {
        if (deferStorage) storageReads.push(callback);
        else callback(stored);
      },
      set: (_value, callback) => callback?.()
    } }
  };
  const context = vm.createContext({
    console,
    document: documentRef,
    window: null,
    chrome: chromeApi,
    location: { href: "chrome-extension://test/popup.html" },
    URL,
    Blob,
    setTimeout,
    clearTimeout,
    close: () => { closed = true; }
  });
  context.window = context;
  context.addEventListener = () => {};
  context.removeEventListener = () => {};
  for (const file of ["src/fixtures.js", "src/review.js", "src/state.js", "src/ui.js", "src/extension/content/video-discovery.js", "src/popup.js"]) {
    vm.runInContext(await readFile(file, "utf8"), context, { filename: file });
  }
  return {
    app, context, sent, storageReads,
    flushStorage() { storageReads.shift()(stored); },
    get injection() { return injection; }, get closed() { return closed; }
  };
}

test("Live Step 1 replays an early ENABLE after storage hydration instead of losing the overlay", async () => {
  const session = await createSession();
  const host = session.host();
  assert.equal(session.documentRef.querySelector("[data-bso-runtime-overlay]"), null, "the retired text overlay is removed during content startup");
  assert.equal(host.getAttribute("data-bso-enabled"), "false");

  // Counterfactual for the report: the toolbar action arrives before the
  // content script's initial storage callback, which is the masking condition.
  session.onMessage({ type: "ENABLE" });
  assert.equal(host.getAttribute("data-bso-enabled"), "false", "the action waits for initial state hydration");

  session.flushStorage();
  assert.equal(host.getAttribute("data-bso-enabled"), "true");
  assert.equal(host.getAttribute("data-bso-court-state"), "not-seeded");
  assert.equal(host.getAttribute("data-bso-court-map-state"), "uncalibrated");
  assert.equal(session.overlayRoot().querySelector("[data-bso-court-seeding]"), null, "enabling inference does not force court setup");
  assert.ok(session.overlayRoot().querySelector(".bv-runtime-evidence"), "the raw evidence layer is available before calibration");
  session.publishRuntimeView(resultView(evidenceResult({ mediaTime: 12, includeRacketHands: true })));
  const uncalibratedDrawing = session.overlayRoot().querySelector(".bv-runtime-evidence");
  assert.equal(uncalibratedDrawing.querySelectorAll(".bv-pose-keypoint").length, 18, "uncalibrated raw pose evidence is rendered");
  assert.equal(uncalibratedDrawing.querySelectorAll(".bv-shuttle-trajectory").length, 1, "uncalibrated shuttle evidence is rendered");
  assert.equal(uncalibratedDrawing.querySelectorAll(".bv-racket-signal").length, 1, "uncalibrated racket evidence is rendered");
  assert.equal(session.runtimeStarts, 1);

  // Court setup remains an explicit optional action and is layered over the
  // running inference surface rather than replacing it.
  session.onMessage({ type: "START_SEED", requestId: "optional-court-setup" });
  assert.ok(session.overlayRoot().querySelector("[data-bso-court-seeding]"));
  assert.ok(session.overlayRoot().querySelector(".bv-runtime-evidence"), "raw evidence remains mounted during setup");
  assert.equal(session.runtimeStarts, 1, "starting court setup does not restart inference");

  // Disconfirming check: when storage is already hydrated (the normal manual
  // path), OPEN_LABELING still responds directly and remains playback-neutral.
  const manual = await createSession();
  manual.flushStorage();
  manual.onMessage({ type: "OPEN_LABELING" });
  assert.ok(manual.overlayRoot().querySelector(".bv-label-panel"), "manual labeling remains a working comparison path");
  assert.equal(manual.runtimeStarts, 0, "manual labeling does not start the live runtime");
  assert.equal(manual.video.paused, false);
  assert.equal(manual.video.muted, false);
  assert.equal(manual.video.playbackRate, 1);
});

test("content anchor follows YouTube geometry changes without moving playback", async () => {
  const session = await createSession();
  session.flushStorage();
  session.video.rect = { left: 24, top: 30, width: 640, height: 360 };
  session.emitWindow("resize");
  assert.equal(session.host().style.left, "24px");
  assert.equal(session.host().style.top, "30px");
  assert.equal(session.host().style.width, "640px");
  assert.equal(session.host().style.height, "360px");

  session.video.rect = { left: 0, top: 0, width: 1920, height: 1080 };
  session.documentRef.dispatchEvent({ type: "fullscreenchange" });
  assert.equal(session.host().style.width, "1920px");
  assert.equal(session.host().style.height, "1080px");
  assert.equal(session.video.paused, false);
  assert.equal(session.video.currentTime, 12);
});

test("content geometry ignores unrelated DOM churn while retaining video ancestor updates", async () => {
  const session = await createSession();
  session.flushStorage();
  let positionCalls = 0;
  const originalGeometry = session.video.getBoundingClientRect.bind(session.video);
  session.video.getBoundingClientRect = () => { positionCalls += 1; return originalGeometry(); };
  session.emitMutations([{ type: "childList", target: session.documentRef.body, addedNodes: [new FakeNode("span")], removedNodes: [] }]);
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(positionCalls, 0, "an unrelated YouTube DOM mutation does not remeasure the overlay");
  session.video.rect = { left: 91, top: 30, width: 640, height: 360 };
  session.emitMutations([{ type: "childList", target: session.video.parentNode, addedNodes: [new FakeNode("span")], removedNodes: [] }]);
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(positionCalls, 1, "a video ancestor mutation reanchors after a same-size shift");
  assert.equal(session.host().style.left, "91px");
  session.emitMutations([{ type: "attributes", target: session.video, attributeName: "class" }]);
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(positionCalls, 2, "a video geometry mutation still reanchors the overlay");
});

test("a direct video insertion after startup attaches the overlay and media listeners", async () => {
  const session = await createSession({ videoPresent: false });
  session.flushStorage();
  const video = new FakeNode("video");
  Object.assign(video, { currentTime: 19, paused: false, muted: false, playbackRate: 1, readyState: 4, videoWidth: 640, videoHeight: 360 });
  session.documentRef.body.appendChild(video);
  session.emitMutations([{ type: "childList", target: session.documentRef.body, addedNodes: [video], removedNodes: [] }]);
  assert.equal(session.host().style.display, "block");
  assert.equal(session.host().style.width, "640px");
  video.currentTime = 23;
  video.dispatchEvent({ type: "timeupdate", target: video });
  session.onMessage({ type: "OPEN_LABELING", requestId: "late-video-label" });
  assert.equal(session.overlayRoot().querySelector(".bv-label-panel").getAttribute("data-bso-media-time"), "00:23.000");
  assert.equal(session.host().getAttribute("data-bso-enabled"), "false");
});

test("Live Step 1 injects the declared content path when the tab predates extension installation", async () => {
  const popup = await createPopupSession();
  const primary = popup.app.querySelector('[data-bso-action="enable"]');
  assert.ok(primary, "the detected watch page exposes the onboarding action");

  primary.dispatchEvent({ type: "click" });

  assert.ok(popup.injection, "a missing content-script receiver triggers recovery injection");
  assert.deepEqual(popup.injection.files, ["content.bundle.js"], "recovery injects one guarded content entrypoint");
  assert.equal(popup.sent.length, 2);
  assert.equal(popup.sent[1].message.type, "ENABLE");
  assert.equal(popup.closed, true);
});

function textOf(node) {
  if (!node) return "";
  if (node.nodeType === 3) return node.textContent;
  return (node.children || []).map(textOf).join("") || node.textContent || "";
}

// The manual file menus must dispatch only the chosen format, not the trigger.
function fileChoice(root, action, format) {
  const box = root.querySelector(`[data-files="${action}"]`);
  assert.ok(box, `${action} offers one file menu`);
  const trigger = buttonWithText(box, action);
  trigger.dispatchEvent({ type: "click", target: trigger });
  assert.equal(trigger.getAttribute("aria-expanded"), "true");
  return buttonWithText(box, format);
}

function buttonWithText(root, label) {
  return root.querySelectorAll("button").find((button) => textOf(button).trim().includes(label));
}

test("starting a rally review waits for metadata before persisting its full duration", async () => {
  const session = await createSession({ storedState: { videoKey: "youtube:real-match", settings: { rallyLabelerEnabled: true } } });
  session.flushStorage();
  let panel = session.overlayRoot().querySelector('[data-bso-panel="rallyLabeler"]');
  const writesBefore = session.storageWrites.length;
  buttonWithText(panel, "Start review for this video").dispatchEvent({ type: "click" });
  assert.equal(session.storageWrites.length, writesBefore, "unknown duration does not persist a truncated review");
  assert.match(textOf(panel.querySelector("[data-bso-rally-notice]")), /duration is unavailable/);
  assert.equal(panel.querySelector("[data-bso-rally-scroll]"), null);

  session.video.duration = 180;
  buttonWithText(panel, "Start review for this video").dispatchEvent({ type: "click" });
  panel = session.overlayRoot().querySelector('[data-bso-panel="rallyLabeler"]');
  const created = session.storageWrites.at(-1).bvState.rallyReviewsByVideo["youtube:real-match"];
  assert.ok(panel.querySelector("[data-bso-rally-scroll]"));
  assert.equal(created.source.reviewWindow.endSec, 180, "retry uses the full duration once metadata is available");
});

test("fresh rally initialization creates a complete empty workspace before import", async () => {
  const session = await createSession({ storedState: { videoKey: "youtube:real-match", settings: { rallyLabelerEnabled: true } } });
  session.flushStorage();
  let panel = session.overlayRoot().querySelector('[data-bso-panel="rallyLabeler"]');
  assert.equal(panel.querySelector("[data-bso-rally-scroll]"), null, "metadata-gated initialization does not invent a duration");
  session.video.duration = 180;
  session.video.dispatchEvent({ type: "loadedmetadata", target: session.video });
  panel = session.overlayRoot().querySelector('[data-bso-panel="rallyLabeler"]');
  const created = session.storageWrites.at(-1).bvState.rallyReviewsByVideo["youtube:real-match"];
  assert.equal(created.source.videoKey, "youtube:real-match", "fresh state uses the active canonical video identity");
  assert.equal(created.source.reviewWindow.endSec, 180, "fresh state uses the active video's duration");
  assert.equal(created.intervals.length, 0, "fresh state starts with no intervals");
  assert.equal(panel.querySelectorAll("[data-bso-rally-interval]").length, 0);
  assert.equal(panel.querySelector("[data-bso-rally-complete]").getAttribute("data-bso-rally-complete"), "false", "zero intervals are not silently complete");
  assert.ok(buttonWithText(panel, "Add missing rally"), "the complete workspace is available before import");
  assert.ok(buttonWithText(panel, "Add no-rally case"), "the expected no-rally validation case is available before import");
  assert.ok(buttonWithText(panel, "Export draft JSON"), "fresh state can be exported before import");
  buttonWithText(panel, "Add no-rally case").dispatchEvent({ type: "click" });
  panel = session.overlayRoot().querySelector('[data-bso-panel="rallyLabeler"]');
  assert.match(textOf(panel.querySelector("[data-bso-rally-control]")), /fixed-camera badminton/);
  assert.ok(buttonWithText(panel, "Remove no-rally case"), "the same validation case action becomes a clear removal toggle");
  buttonWithText(panel, "Remove no-rally case").dispatchEvent({ type: "click" });
  panel = session.overlayRoot().querySelector('[data-bso-panel="rallyLabeler"]');
  assert.equal(panel.querySelector("[data-bso-rally-control]"), null, "removing a validation case clears its evidence card");
  buttonWithText(panel, "Add missing rally").dispatchEvent({ type: "click" });
  panel = session.overlayRoot().querySelector('[data-bso-panel="rallyLabeler"]');
  assert.equal(panel.querySelectorAll("[data-bso-rally-interval]").length, 1, "the first rally can be created in fresh state");
});

// Replay regression: the BWF live link must open the same saved match without switching tabs.
test("YouTube replay and watch popups reach the editor with the same saved rally", async () => {
  const { broadcasts: [sample, other] } = JSON.parse(await readFile("corpus/rally-review.json", "utf8"));
  const id = new URL(sample.url).searchParams.get("v");
  const videoKey = `youtube:${id}`;
  const review = rallyModel.normalizeDocument({
    source: { id: sample.broadcast, videoKey, videoUrl: sample.url, reviewWindow: { startSec: 1177, endSec: 1184 } },
    intervals: [sample.evidence[3]]
  });
  const storedState = { videoKey, rallyReviewsByVideo: { [videoKey]: review } };
  const replay = `https://www.youtube.com/live/${id}`;
  const conflicting = `${replay}?v=${new URL(other.url).searchParams.get("v")}`;
  for (const videoUrl of [replay, sample.url, conflicting]) {
    const live = await createSession({ bundle: true, videoUrl, storedState });
    live.flushStorage();
    const popup = await createPopupSession({ tabUrl: videoUrl, receiver: live.onMessage, storedState });
    assert.equal(live.host().getAttribute("data-bso-youtube-detected"), "true", videoUrl);
    assert.equal(popup.context.BVState.videoKeyForUrl(videoUrl), videoKey);
    buttonWithText(popup.app, "Label it myself").dispatchEvent({ type: "click" });
    assert.equal(popup.closed, true, videoUrl);
    assert.equal(popup.injection, null);
    assert.ok(live.overlayRoot().querySelector(".bv-label-panel"));
    const saved = live.storageWrites.filter(write => write.bvState).at(-1).bvState;
    assert.equal(saved.videoKey, videoKey);
    assert.equal(saved.rallyReviewsByVideo[videoKey].intervals[0].id, review.intervals[0].id);
  }
  const source = { ...review.source, videoKey: "", videoUrl: conflicting };
  assert.equal(rallyModel.normalizeDocument({ ...review, source }, { videoKey }).source.videoKey, videoKey);
});

// Toolbar regression: Chrome reported a closed port even though the editor opened.
test("Label it myself dismisses on the editor's reply without injecting or repeating the action", async () => {
  const live = await createSession({ bundle: true });
  live.flushStorage();
  const popup = await createPopupSession({ receiver: live.onMessage });
  buttonWithText(popup.app, "Label it myself").dispatchEvent({ type: "click" });

  const panel = live.overlayRoot().querySelector(".bv-label-panel");
  assert.ok(panel);
  assert.equal(popup.closed, true);
  assert.equal(popup.injection, null);
  assert.equal(popup.sent.length, 1);
  assert.equal(live.runtimeStarts, 0);
  const replies = [];
  live.onMessage(popup.sent[0].message, {}, (reply) => replies.push(reply.ok));
  assert.deepEqual(replies, [true]);
  assert.equal(live.overlayRoot().querySelector(".bv-label-panel"), panel, "a duplicate must not rebuild the editor");
});

test("Label it myself retries a missing receiver once and waits for the recovered editor to hydrate", async () => {
  const live = await createSession({ bundle: true });
  const popup = await createPopupSession({ receiver: live.onMessage, missingReceiver: true });
  buttonWithText(popup.app, "Label it myself").dispatchEvent({ type: "click" });
  assert.equal(popup.sent.length, 2);
  const [first, retry] = popup.sent;
  assert.ok(first.message.requestId);
  assert.equal(retry.message.requestId, first.message.requestId);
  assert.equal(popup.closed, false);
  assert.equal(live.overlayRoot().querySelector(".bv-label-panel"), null);
  const replies = [];
  assert.equal(live.onMessage(first.message, {}, (reply) => replies.push(reply.ok)), true);
  assert.deepEqual(replies, [], "a pending duplicate must not report success early");

  live.flushStorage();
  assert.equal(popup.closed, true);
  assert.deepEqual(replies, [true]);
  assert.equal(live.storageWrites.filter((write) => write.bvState?.labeling).length, 1);
  assert.ok(live.overlayRoot().querySelector(".bv-label-panel"));
  assert.equal(live.runtimeStarts, 0);
});

test("Label it myself keeps a genuinely closed port visible without injecting over the listener", async () => {
  const popup = await createPopupSession({ receiver() {} });
  buttonWithText(popup.app, "Label it myself").dispatchEvent({ type: "click" });
  assert.equal(popup.closed, false);
  assert.match(textOf(popup.app), /Could not reach the YouTube tab/);
  assert.match(textOf(popup.app), /The message port closed before a response was received/);
  assert.equal(popup.injection, null);
  assert.equal(popup.sent.length, 1);
});

test("Label it myself does not dismiss on an empty reply after recovery", async () => {
  const popup = await createPopupSession({ missingReceiver: true, receiver(_message, _sender, reply) { reply(null); } });
  buttonWithText(popup.app, "Label it myself").dispatchEvent({ type: "click" });
  assert.equal(popup.closed, false);
  assert.match(textOf(popup.app), /Could not reach the YouTube tab/);
  assert.equal(popup.sent.length, 2);
});

test("popup keeps a failed recovery injection visible instead of closing silently", async () => {
  const popup = await createPopupSession({ failInjection: true });
  const primary = popup.app.querySelector('[data-bso-action="enable"]');
  primary.dispatchEvent({ type: "click" });
  assert.equal(popup.closed, false);
  assert.ok(textOf(popup.app).includes("Could not reach the YouTube tab"));
  assert.ok(textOf(popup.app).includes("Chrome rejected content bundle injection."));
});

test("popup mode and panel controls are single-activation and visibly stateful", async () => {
  const popup = await createPopupSession();
  const radioButtons = () => popup.app.querySelectorAll("button").filter((button) => button.getAttribute("role") === "radio");
  assert.equal(radioButtons().find((button) => button.getAttribute("aria-checked") === "true").children.at(-1).textContent, "Minimal");

  buttonWithText(popup.app, "Balanced").dispatchEvent({ type: "click" });
  assert.equal(radioButtons().find((button) => button.getAttribute("aria-checked") === "true").children.at(-1).textContent, "Balanced");
  buttonWithText(popup.app, "Full").dispatchEvent({ type: "click" });
  assert.equal(radioButtons().find((button) => button.getAttribute("aria-checked") === "true").children.at(-1).textContent, "Full");

  // Expand Panel Controls disclosure to access panel toggles
  let panelControlsToggle = popup.app.querySelector("[data-bso-panel-controls-toggle]");
  assert.equal(panelControlsToggle.getAttribute("aria-expanded"), "false", "panel controls start collapsed");
  panelControlsToggle.dispatchEvent({ type: "click" });
  panelControlsToggle = popup.app.querySelector("[data-bso-panel-controls-toggle]");
  assert.equal(panelControlsToggle.getAttribute("aria-expanded"), "true", "panel controls expand on toggle");

  let switchButton = popup.app.querySelector('[aria-label="Toggle Shots this rally"]');
  assert.equal(switchButton.getAttribute("aria-checked"), "true");
  switchButton.dispatchEvent({ type: "click" });
  switchButton = popup.app.querySelector('[aria-label="Toggle Shots this rally"]');
  assert.equal(switchButton.getAttribute("aria-checked"), "false", "one switch click is not cancelled by label activation");
  for (const label of ["Rally stats", "Court map"]) {
    switchButton = popup.app.querySelector(`[aria-label="Toggle ${label}"]`);
    const before = switchButton.getAttribute("aria-checked");
    switchButton.dispatchEvent({ type: "click" });
    switchButton = popup.app.querySelector(`[aria-label="Toggle ${label}"]`);
    assert.notEqual(switchButton.getAttribute("aria-checked"), before, `${label} switch changes state`);
  }

  // Evidence visibility is one compact, keyboard-operable disclosure in the
  // popup rather than a fourth on-video panel.
  let disclosureToggle = popup.app.querySelector("[data-bso-evidence-disclosure-toggle]");
  const disclosureId = disclosureToggle.getAttribute("aria-controls");
  assert.equal(disclosureToggle.getAttribute("aria-expanded"), "false");
  assert.equal(disclosureToggle.getAttribute("aria-label"), "Expand Evidence visibility controls");
  assert.equal(popup.app.querySelector(`[id="${disclosureId}"]`).getAttribute("hidden") !== null, true);
  disclosureToggle.dispatchEvent({ type: "click" });
  disclosureToggle = popup.app.querySelector("[data-bso-evidence-disclosure-toggle]");
  assert.equal(disclosureToggle.getAttribute("aria-expanded"), "true");
  assert.equal(popup.app.querySelector(`[id="${disclosureId}"]`).getAttribute("hidden"), null);
  assert.equal(popup.app.querySelector(`[data-bso-evidence-control="body"]`).querySelector("button").getAttribute("aria-label"), "Toggle Pose keypoints + skeleton");
  assert.ok(popup.app.querySelector(`[data-bso-evidence-control="players"]`));
  assert.ok(popup.app.querySelector(`[data-bso-evidence-control="racket"]`));
  assert.ok(popup.app.querySelector(`[data-bso-evidence-control="shuttle"]`));
  assert.ok(popup.app.querySelector("[data-bso-court-projection-toggle]"));
  const firstEvidenceControl = popup.app.querySelector(`[data-bso-evidence-control="body"]`).querySelector("button");
  assert.equal(firstEvidenceControl.focused, true, "opening the disclosure moves focus to its first available control");
  const bodyBefore = firstEvidenceControl.getAttribute("aria-checked");
  firstEvidenceControl.dispatchEvent({ type: "click" });
  assert.notEqual(popup.app.querySelector(`[data-bso-evidence-control="body"]`).querySelector("button").getAttribute("aria-checked"), bodyBefore);
  assert.equal(popup.app.querySelector("[data-bso-evidence-disclosure-toggle]").getAttribute("aria-expanded"), "true", "normal evidence setting rerenders keep the disclosure expanded");
  disclosureToggle = popup.app.querySelector("[data-bso-evidence-disclosure-toggle]");
  disclosureToggle.dispatchEvent({ type: "click" });
  assert.equal(popup.app.querySelector("[data-bso-evidence-disclosure-toggle]").getAttribute("aria-expanded"), "false");
  assert.equal(popup.app.querySelector("[data-bso-evidence-disclosure-toggle]").focused, true, "closing the disclosure returns focus to its trigger");
});

test("popup quick wins: Panel Controls lead, live labels stay honest, Close stays explicit", async () => {
  const popup = await createPopupSession({
    storedState: { videoKey: "youtube:real-match", enabled: true, seeded: false },
    runtimeStatus: {
      phase: "live", inference: true, analyzer: "lightweight-openpose-lite-256-v1",
      backend: "wasm", stale: false, frameTransport: "request-video-frame-callback",
      result: { kind: "tracking", state: "tracked", rally: { state: "unknown", reason: "rally-segmentation-not-available" } }
    }
  });
  // Section flow follows containers-before-content: Panel Controls renders
  // above Evidence visibility, with density and pose model below both.
  const sectionOf = (selector) => popup.app.children.findIndex((child) => child.querySelector(selector));
  assert.ok(sectionOf("[data-bso-panel-controls-toggle]") >= 0, "Panel Controls renders its section");
  assert.ok(
    sectionOf("[data-bso-panel-controls-toggle]") < sectionOf("[data-bso-evidence-disclosure-toggle]"),
    "Panel Controls renders above Evidence visibility"
  );
  assert.ok(sectionOf("[data-bso-evidence-disclosure-toggle]") < sectionOf("[data-bso-model-selector]"), "Evidence visibility renders above the pose model section");
  // The fixture-era default rally count never passes as live match state: a
  // production session without rally segmentation reads as live analysis and
  // the accelerator token is spelled out as a capability.
  const chip = popup.app.querySelector(".bv-status-chip");
  assert.equal(textOf(chip.querySelector(".bv-status-label")).trim(), "Live analysis", "a live session without a runtime rally id does not fake a count");
  assert.equal(textOf(chip.querySelector(".bv-status-detail")).trim(), "WASM (software)", "backend tokens are shown as user-facing capabilities");
  assert.doesNotMatch(textOf(chip), /Rally\s*\d+/, "the fixture-era count is absent from the live chip");
  assert.ok(textOf(popup.app).includes("local pose + bounded shuttle candidate · WASM (software)"), "tracker summary uses the same capability label");
  // Panel Controls help text names its role next to the overlay quick surface.
  popup.app.querySelector("[data-bso-panel-controls-toggle]").dispatchEvent({ type: "click" });
  const panelCopy = textOf(popup.app);
  assert.ok(panelCopy.includes("saved for this video"), "panel choices stay per-video");
  assert.ok(panelCopy.includes("the Panels button over the video offers the same panels as quick shortcuts"), "help text distinguishes the popup setup role from the overlay quick shortcuts");
  // The header keeps its explicit, accessible Close affordance (audit: keep).
  const closeButton = popup.app.querySelectorAll("button").find((button) => button.getAttribute("aria-label") === "Close");
  assert.ok(closeButton, "the header keeps a labeled Close button");
  assert.equal(closeButton.getAttribute("title"), "Close");
  closeButton.dispatchEvent({ type: "click" });
  assert.equal(popup.closed, true, "Close still closes the popup");
  // A runtime-reported rally id is the one case the count label appears.
  const tracked = await createPopupSession({
    storedState: { videoKey: "youtube:real-match", enabled: true, seeded: false },
    runtimeStatus: {
      phase: "live", inference: true, analyzer: "lightweight-openpose-lite-256-v1",
      backend: "webgpu", stale: false,
      result: { kind: "tracking", state: "tracked", rally: { state: "tracked", id: 7 } }
    }
  });
  assert.equal(textOf(tracked.app.querySelector(".bv-status-label")).trim(), "Rally #7", "a runtime-reported rally id is shown as the count");
  assert.equal(textOf(tracked.app.querySelector(".bv-status-detail")).trim(), "WebGPU acceleration");
});

test("popup chip never renders the fixture-era count or timestamp as state", async () => {
  // A fixture-probe analyzer session renders no static count: the fixture-era
  // state.rally default (14) must not pass as a live value, so the chip names
  // the fixture analyzer instead.
  const fixture = await createPopupSession({
    storedState: { videoKey: "youtube:real-match", enabled: true, seeded: false },
    runtimeStatus: {
      phase: "live", inference: true, analyzer: "fixture-probe-v1",
      backend: null, stale: false, frameTransport: "request-video-frame-callback",
      result: { kind: "runtime-integration-probe", state: "partial", rally: { state: "unknown", reason: "rally-segmentation-not-available" } }
    }
  });
  assert.equal(textOf(fixture.app.querySelector(".bv-status-label")).trim(), "Fixture analysis", "the fixture-probe chip names the analyzer without a static count");
  assert.doesNotMatch(textOf(fixture.app.querySelector(".bv-status-chip")), /Rally\s*14/, "the fixture-era rally default never renders as a count");
  assert.equal(textOf(fixture.app.querySelector(".bv-status-detail")).trim(), "fixture probe · not production CV", "the fixture detail stays explicit");
  // Runtime still starting with no status published and an unwritten media
  // clock: the fixture-era timestamp default is suppressed, not shown.
  const starting = await createPopupSession({
    storedState: { videoKey: "youtube:real-match", enabled: true, seeded: false }
  });
  assert.equal(textOf(starting.app.querySelector(".bv-status-label")).trim(), "Analysis starting", "a session without runtime status reads as starting");
  assert.equal(starting.app.querySelector(".bv-status-detail"), null, "the fixture-era timestamp default is not shown before the media clock writes state.time");
  // The same starting state keeps a genuinely written media clock value.
  const clocked = await createPopupSession({
    storedState: { videoKey: "youtube:real-match", enabled: true, seeded: false, time: "05:12.480" }
  });
  assert.equal(textOf(clocked.app.querySelector(".bv-status-detail")).trim(), "05:12.480", "a media clock value written into state stays visible while starting");
});

test("minimal live overlay keeps only detection evidence and one on-demand access point", async () => {
  const live = await createSession({ storedState: { videoKey: "youtube:real-match", enabled: true, seeded: false } });
  live.flushStorage();
  let root = live.overlayRoot();
  assert.equal(root.querySelector("[data-bso-density]").getAttribute("data-bso-density"), "minimal");
  assert.equal(root.querySelectorAll("[data-bso-overlay-access]").length, 1, "minimal mode has one compact access point");
  assert.equal(root.querySelector("[data-bso-overlay-access]").getAttribute("aria-expanded"), "false");
  assert.equal(root.querySelector("[data-bso-overlay-menu]").getAttribute("hidden") !== null, true, "the shortcut menu is on demand");
  for (const panel of ["stats", "map", "feed", "evidence", "controls", "settings"]) {
    assert.equal(root.querySelector(`[data-bso-panel="${panel}"]`), null, `${panel} stays off the video by default`);
  }
  assert.equal(root.querySelector(".bv-runtime-note"), null);
  assert.equal(root.querySelector(".bv-runtime-signal"), null);

  live.publishRuntimeView(resultView(evidenceResult({ includeBox: true })));
  root = live.overlayRoot();
  const drawing = root.querySelector(".bv-runtime-evidence");
  assert.equal(drawing.querySelectorAll(".bv-pose-keypoint").length, 18, "pose keypoints remain visible");
  assert.ok(drawing.querySelectorAll(".bv-pose-bone").length >= 10, "the pose skeleton remains visible");
  assert.equal(drawing.querySelectorAll(".bv-shuttle-trajectory").length, 1, "the shuttle path remains visible");
  assert.equal(drawing.querySelectorAll(".bv-shuttle-point").length, 1, "the shuttle candidate remains visible");
  assert.equal(drawing.querySelectorAll(".bv-racket-signal").length, 1, "available racket evidence remains visible");
  assert.equal(drawing.querySelectorAll(".bv-player-box").length, 0, "player boxes require an explicit opt-in");

  root.querySelector("[data-bso-overlay-access]").dispatchEvent({ type: "click" });
  root = live.overlayRoot();
  assert.equal(root.querySelector("[data-bso-overlay-access]").getAttribute("aria-expanded"), "true");
  assert.equal(root.querySelector("[data-bso-overlay-menu]").getAttribute("hidden"), null);
  assert.ok(root.querySelector('[data-bso-overlay-shortcut="stats"]'));
  assert.ok(root.querySelector('[data-bso-overlay-shortcut="feed"]'));
  assert.ok(root.querySelector('[data-bso-overlay-shortcut="map"]'));
  assert.equal(root.querySelector('[data-bso-overlay-shortcut="evidence"]'), null, "the retired standalone evidence panel is not an overlay shortcut");
  assert.ok(root.querySelector('[data-bso-overlay-shortcut="manual"]'), "manual labeling is available from the same access point");
  root.querySelector('[data-bso-overlay-shortcut="stats"]').dispatchEvent({ type: "click" });
  root = live.overlayRoot();
  assert.ok(root.querySelector('[data-bso-panel="stats"]'), "the access point opens a panel on demand");
  assert.equal(root.querySelector("[data-bso-overlay-access]").getAttribute("aria-expanded"), "false", "opening a panel closes the shortcut menu");
  assert.equal(live.storageWrites.at(-1).bvState.panelsByVideo["youtube:real-match"].stats, true, "the opened panel preference is saved for this video");
});

test("court map exposes optional first-use setup, calibrated mapping, and recalibration without stopping inference", async () => {
  const live = await createSession({ storedState: { videoKey: "youtube:real-match", enabled: true, seeded: false } });
  live.flushStorage();
  live.onMessage({ type: "SET_PANELS", panels: { map: true }, requestId: "court-map-open" });
  let root = live.overlayRoot();
  let map = root.querySelector('[data-bso-panel="map"]');
  assert.equal(map.getAttribute("data-bso-court-map-state"), "uncalibrated");
  assert.equal(map.getAttribute("data-bso-mapped-player-count"), "0");
  assert.ok(buttonWithText(map, "Set up court"), "first use has a clear court setup action");
  assert.match(textOf(map), /Set up the court to project live coordinates/);

  // Setup is an explicit map action and is layered over the still-running raw
  // evidence surface rather than gating or restarting inference.
  buttonWithText(map, "Set up court").dispatchEvent({ type: "click", target: buttonWithText(map, "Set up court") });
  root = live.overlayRoot();
  assert.ok(root.querySelector("[data-bso-court-seeding]"));
  assert.ok(root.querySelector(".bv-runtime-evidence"));
  assert.equal(live.host().getAttribute("data-bso-court-map-state"), "setup");
  assert.equal(live.runtimeStarts, 1);

  const corners = [[64, 324], [576, 324], [576, 36], [64, 36]];
  for (const [clientX, clientY] of corners) {
    const layer = live.overlayRoot().querySelector("[data-bso-court-seeding]");
    layer.dispatchEvent({ type: "click", target: layer, clientX, clientY, defaultPrevented: false });
  }
  root = live.overlayRoot();
  buttonWithText(root, "Lock court").dispatchEvent({ type: "click", target: buttonWithText(root, "Lock court") });
  root = live.overlayRoot();
  map = root.querySelector('[data-bso-panel="map"]');
  assert.equal(map.getAttribute("data-bso-court-map-state"), "calibrated");
  assert.ok(buttonWithText(map, "Recalibrate court"), "an existing configuration exposes recalibration");
  assert.equal(map.getAttribute("data-bso-mapped-player-count"), "0", "no detections means no mapped players");

  live.publishRuntimeView(resultView(evidenceResult({ mediaTime: 12 })));
  map = live.overlayRoot().querySelector('[data-bso-panel="map"]');
  assert.equal(map.getAttribute("data-bso-court-map-state"), "calibrated");
  assert.equal(map.getAttribute("data-bso-mapped-player-count"), "1", "calibration enables map projection without changing inference");

  // Starting recalibration immediately withdraws mapped output; the previous
  // fit is not reused while the new draft is incomplete.
  buttonWithText(map, "Recalibrate court").dispatchEvent({ type: "click", target: buttonWithText(map, "Recalibrate court") });
  root = live.overlayRoot();
  map = root.querySelector('[data-bso-panel="map"]');
  assert.equal(map.getAttribute("data-bso-court-map-state"), "recalibrating");
  assert.equal(map.getAttribute("data-bso-mapped-player-count"), "0");
  assert.equal(root.querySelector(".bv-calibration-court"), null, "old projected lines are cleared during recalibration");
  assert.ok(root.querySelector(".bv-runtime-evidence"), "raw detections remain visible during recalibration");

  buttonWithText(root, "Skip to manual").dispatchEvent({ type: "click", target: buttonWithText(root, "Skip to manual") });
  assert.ok(root.querySelector(".bv-label-panel"), "recalibration can hand off to manual labeling");
  root.querySelector('[aria-label="Close manual labeling"]').dispatchEvent({ type: "click", target: root.querySelector('[aria-label="Close manual labeling"]') });
  root = live.overlayRoot();
  map = root.querySelector('[data-bso-panel="map"]');
  assert.equal(map.getAttribute("data-bso-court-map-state"), "calibrated", "manual handoff restores the prior court mapping");
  assert.equal(map.getAttribute("data-bso-mapped-player-count"), "1", "restored mapping remains available after manual labeling");

  buttonWithText(map, "Recalibrate court").dispatchEvent({ type: "click", target: buttonWithText(map, "Recalibrate court") });
  live.onMessage({ type: "OPEN_LABELING", requestId: "recalibration-popup-manual" });
  root = live.overlayRoot();
  assert.ok(root.querySelector(".bv-label-panel"), "popup labeling also leaves recalibration safely");
  root.querySelector('[aria-label="Close manual labeling"]').dispatchEvent({ type: "click", target: root.querySelector('[aria-label="Close manual labeling"]') });
  root = live.overlayRoot();
  map = root.querySelector('[data-bso-panel="map"]');
  assert.equal(map.getAttribute("data-bso-court-map-state"), "calibrated", "all manual entry points restore the prior court mapping");
  assert.equal(map.getAttribute("data-bso-mapped-player-count"), "1");

  buttonWithText(map, "Recalibrate court").dispatchEvent({ type: "click", target: buttonWithText(map, "Recalibrate court") });
  root = live.overlayRoot();
  buttonWithText(root, "Reset court").dispatchEvent({ type: "click", target: buttonWithText(root, "Reset court") });
  root = live.overlayRoot();
  map = root.querySelector('[data-bso-panel="map"]');
  assert.equal(map.getAttribute("data-bso-court-map-state"), "setup");
  assert.equal(map.getAttribute("data-bso-mapped-player-count"), "0");
  assert.equal(root.querySelector(".bv-calibration-court"), null);
  buttonWithText(root, "Cancel").dispatchEvent({ type: "click", target: buttonWithText(root, "Cancel") });
  assert.equal(live.host().getAttribute("data-bso-enabled"), "true", "cancelling optional setup leaves inference enabled");
  assert.equal(live.host().getAttribute("data-bso-court-map-state"), "uncalibrated");
  assert.ok(live.overlayRoot().querySelector(".bv-runtime-evidence"));
});

test("popup actions survive an in-flight storage read", async () => {
  const popup = await createPopupSession({ deferStorage: true });
  const primary = popup.app.querySelector('[data-bso-action="enable"]');
  assert.ok(primary, "page detection renders actions before hydration");
  primary.dispatchEvent({ type: "click" });
  assert.equal(popup.sent.length, 0, "the action waits for the stored state");
  popup.flushStorage();
  assert.equal(popup.sent.length, 2, "the queued action uses the normal recovery path once");
  assert.equal(popup.app.querySelector('[data-bso-action="open-overlay"]') != null, true);
  assert.equal(popup.closed, true);
});

test("the bundled content entrypoint is parse-safe and mounts one host, listener, court layer, and runtime", async () => {
  const session = await createSession({ bundle: true });
  const firstHost = session.host();
  assert.equal(session.documentRef.querySelectorAll("[data-badminton-vision]").length, 1);
  assert.equal(session.messageListeners.length, 1);

  const bundleSource = await loadContentBundle();
  assert.doesNotThrow(() => vm.runInContext(bundleSource, session.context, { filename: "dist/content.bundle.js#second-evaluation" }));
  assert.equal(session.host(), firstHost, "a second bundle evaluation is a no-op");
  assert.equal(session.documentRef.querySelectorAll("[data-badminton-vision]").length, 1);
  assert.equal(session.messageListeners.length, 1);

  session.flushStorage();
  const request = { type: "START_SEED", requestId: "popup-seed-1" };
  session.onMessage(request);
  session.onMessage(request);
  assert.equal(session.overlayRoot().querySelectorAll("[data-bso-court-seeding]").length, 1);
  assert.equal(session.runtimeStarts, 1);
});

test("all overlay panels expose independent move and resize semantics", async () => {
  const live = await createSession({ storedState: { videoKey: "youtube:real-match", enabled: true, seeded: false } });
  live.flushStorage();
  live.onMessage({ type: "SET_DENSITY", value: "full", requestId: "layout-full-1" });
  let root = live.overlayRoot();
  const panelIds = root.querySelectorAll("[data-bso-panel-layout]").map((panel) => panel.getAttribute("data-bso-panel"));
  assert.deepEqual(panelIds.sort(), ["controls", "feed", "map", "stats"]);
  for (const panelId of panelIds) {
    const panel = root.querySelector(`[data-bso-panel="${panelId}"]`);
    assert.ok(panel.querySelector("[data-bso-panel-drag-handle]"), `${panelId} has a natural header drag surface`);
    assert.ok(panel.querySelector("[data-bso-panel-resize-handle]"), `${panelId} has a resize affordance`);
  }
  live.onMessage({ type: "OPEN_LABELING", requestId: "layout-manual-1" });
  root = live.overlayRoot();
  const manual = root.querySelector('[data-bso-panel="manual"]');
  assert.ok(manual, "manual labeling is a movable panel");
  assert.ok(manual.querySelector("[data-bso-panel-drag-handle]"));
  assert.ok(manual.querySelector("[data-bso-panel-resize-handle]"));
});

test("panel movement and controls remain separate, with layout retained across rerender", async () => {
  const live = await createSession({ storedState: { videoKey: "youtube:real-match", enabled: true, seeded: false } });
  live.flushStorage();
  live.onMessage({ type: "SET_DENSITY", value: "balanced", requestId: "layout-balanced-1" });
  let root = live.overlayRoot();
  const feed = root.querySelector('[data-bso-panel="feed"]');
  const header = feed.querySelector("[data-bso-panel-drag-handle]");
  const pointer = (node, type, x, y, id = 7, target = node) => node.dispatchEvent({
    type, target, pointerId: id, button: 0, clientX: x, clientY: y,
    preventDefault() { this.defaultPrevented = true; }, stopPropagation() { this.stopped = true; }
  });
  pointer(header, "pointerdown", 10, 10);
  pointer(header, "pointermove", 110, 70);
  pointer(header, "pointerup", 110, 70);
  const savedAfterMove = live.storageWrites.at(-1).bvState;
  assert.ok(savedAfterMove.panelLayoutsByVideo["youtube:real-match"].feed.x > 0, "header drag stores a video-local position");

  const beforeControl = JSON.stringify(savedAfterMove.panelLayouts.feed);
  const densityButton = buttonWithText(root, "Density: balanced");
  pointer(header, "pointerdown", 10, 10, 8, densityButton);
  pointer(header, "pointermove", 300, 200, 8, densityButton);
  pointer(header, "pointerup", 300, 200, 8, densityButton);
  assert.equal(JSON.stringify(live.storageWrites.at(-1).bvState.panelLayouts.feed), beforeControl, "a control click does not start a panel drag");

  live.onMessage({ type: "SET_DENSITY", value: "full", requestId: "layout-rerender-1" });
  root = live.overlayRoot();
  const rerenderedFeed = root.querySelector('[data-bso-panel="feed"]');
  assert.equal(rerenderedFeed.style.left, "68px", "saved feed placement is applied after rerender and clamped");

  const resize = rerenderedFeed.querySelector("[data-bso-panel-resize-handle]");
  pointer(resize, "pointerdown", 10, 10, 9);
  pointer(resize, "pointermove", 2000, 2000, 9);
  pointer(resize, "pointerup", 2000, 2000, 9);
  const resized = live.storageWrites.at(-1).bvState.panelLayouts.feed;
  assert.ok(resized.width <= 0.875 && resized.height <= 1, "resize is capped to the video bounds");

  assert.equal(root.querySelector('[data-bso-panel="evidence"]'), null, "evidence visibility is not movable on-video furniture");
});

test("court setup keeps corners clickable without a visible drag instruction", async () => {
  const live = await createSession();
  live.flushStorage();
  live.onMessage({ type: "START_SEED", requestId: "layout-seed-1" });
  const root = live.overlayRoot();
  const layer = root.querySelector("[data-bso-court-seeding]");
  const card = layer.querySelector("[data-bso-seed-card]");
  const header = card.querySelector("[data-bso-panel-drag-handle]");
  assert.equal(card.querySelector(".bv-seed-card-handle-text"), null);
  assert.equal(card.querySelectorAll("button").some((button) => button.getAttribute("data-bso-seed-card-handle") === "true"), false);
  assert.doesNotMatch(textOf(card), /Drag to move/);
  const pointer = (node, type, x, y, id = 11) => node.dispatchEvent({
    type, target: node, pointerId: id, button: 0, clientX: x, clientY: y,
    preventDefault() {}, stopPropagation() {}
  });
  pointer(header, "pointerdown", 20, 20);
  pointer(header, "pointermove", 250, 120);
  pointer(header, "pointerup", 250, 120);
  assert.equal(live.host().getAttribute("data-bso-seed-count"), "0", "moving the setup header does not seed a point");
  layer.dispatchEvent({ type: "click", target: layer, clientX: 80, clientY: 280 });
  assert.equal(live.host().getAttribute("data-bso-seed-count"), "1", "a click on the layer remains a court-corner action");
});

test("runtime results do not replace the active court setup while seeding", async () => {
  const session = await createSession();
  session.flushStorage();
  session.onMessage({ type: "START_SEED", requestId: "seed-runtime-1" });
  const root = session.overlayRoot();
  const layer = root.querySelector("[data-bso-court-seeding]");
  let structuralRenders = 0;
  const replaceChildren = root.replaceChildren.bind(root);
  root.replaceChildren = (...children) => { structuralRenders += 1; return replaceChildren(...children); };
  session.publishRuntimeView(resultView(evidenceResult({ mediaTime: 12.1 })));
  assert.equal(structuralRenders, 0, "a playing runtime result leaves the court setup DOM intact");
  assert.equal(session.overlayRoot().querySelector("[data-bso-court-seeding]"), layer);
  layer.dispatchEvent({ type: "click", target: layer, clientX: 80, clientY: 280 });
  assert.equal(session.host().getAttribute("data-bso-seed-count"), "1", "corner input remains available after a runtime result");
});

test("a runtime camera cut during playback swaps the overlay into court setup once", async () => {
  const session = await createLiveEvidenceSession();
  const root = session.overlayRoot();
  assert.ok(root.querySelector(".bv-calibration-court"), "the seeded session projects the fitted court before the cut");
  let structuralRenders = 0;
  const replaceChildren = root.replaceChildren.bind(root);
  root.replaceChildren = (...children) => { structuralRenders += 1; return replaceChildren(...children); };
  session.publishRuntimeView(resultView(Object.assign(evidenceResult({ mediaTime: 12.1 }), { cameraCut: true })));
  assert.equal(structuralRenders, 1, "the camera-cut view renders the reseed flow once");
  const layer = session.overlayRoot().querySelector("[data-bso-court-seeding]");
  assert.ok(layer, "a playing camera cut enters the court-setup flow");
  assert.equal(session.overlayRoot().querySelector(".bv-calibration-court"), null, "the pre-cut court projection is not carried onto the new camera angle");
  assert.equal(session.overlayRoot().querySelector(".bv-runtime-evidence"), null, "the pre-cut evidence layer is not left frozen over the new angle");
  assert.equal(session.host().getAttribute("data-bso-court-state"), "seeding");
  const saved = session.storageWrites.slice().reverse().find((write) => write.bvState).bvState;
  assert.equal(saved.cameraCut, true, "the cut is persisted as a camera-cut state");
  assert.equal(saved.seeding, true, "the cut pauses analysis until the court is reseeded");
  session.publishRuntimeView(resultView(evidenceResult({ mediaTime: 12.2, keypointOffset: 0.005 })));
  assert.equal(structuralRenders, 1, "later playing results leave the reseed layer intact");
  assert.equal(session.overlayRoot().querySelector("[data-bso-court-seeding]"), layer);
  layer.dispatchEvent({ type: "click", target: layer, clientX: 80, clientY: 280 });
  assert.equal(session.host().getAttribute("data-bso-seed-count"), "1", "corner input resumes while later results keep arriving");
});

test("content runtime initialization failures remain visible and keep manual UI available", async () => {
  const live = await createSession({
    bundle: true,
    storedState: { videoKey: "youtube:real-match", enabled: true, seeded: false },
    runtimeError: "runtime-start-failed"
  });
  live.flushStorage();
  const host = live.host();
  assert.equal(host.getAttribute("data-bso-runtime-phase"), "fallback");
  assert.equal(host.getAttribute("data-bso-runtime-analyzer"), "none");
  assert.match(host.getAttribute("data-bso-fallback"), /^content-runtime-initialization-failed,runtime-start-failed$/);
  assert.equal(live.overlayRoot().querySelector('[data-bso-overlay-state="fallback"]') != null, true);
  live.onMessage({ type: "OPEN_LABELING", requestId: "runtime-failure-label" });
  assert.ok(live.overlayRoot().querySelector(".bv-label-panel"), "manual labeling remains available after runtime failure");
});

test("manual labeling survives three sequential saves, rerenders, reload, and CRUD", async () => {
  const live = await createSession({ storedState: { videoKey: "youtube:real-match", enabled: true, seeded: false } });
  live.flushStorage();
  live.onMessage({ type: "OPEN_LABELING", requestId: "manual-three-open" });
  let root = live.overlayRoot();
  let panel = root.querySelector(".bv-label-panel");
  assert.ok(panel, "the real manual-label entry path opens the panel");
  const playbackBefore = { paused: live.video.paused, muted: live.video.muted, playbackRate: live.video.playbackRate, src: live.video.currentSrc || live.video.src };

  function setTime(seconds) {
    live.video.currentTime = seconds;
    live.video.dispatchEvent({ type: "timeupdate", target: live.video });
  }
  function clickData(node, attribute, value) {
    const button = node.querySelectorAll(`[${attribute}]`).find((item) => value == null || item.getAttribute(attribute) === value);
    assert.ok(button, `control ${attribute}=${value || ""} exists`);
    button.dispatchEvent({ type: "click", target: button });
    return button;
  }
  function savedRows(node) {
    const saved = node.querySelector(".bv-manual-saved");
    return saved ? saved.querySelectorAll('[data-bso-label-source="manual"]') : [];
  }
  function saveCurrent(node) {
    clickData(node, "data-bso-label-save", "true");
    return live.overlayRoot();
  }
  function markSegment(start, end, shot) {
    setTime(start);
    assert.ok(root.querySelector("[data-bso-label-window]"), "the segment display survives the clock update");
    const startButton = buttonWithText(root, "Start");
    assert.ok(startButton);
    startButton.dispatchEvent({ type: "click", target: startButton });
    setTime(end);
    const endButton = buttonWithText(root, "End");
    assert.ok(endButton);
    endButton.dispatchEvent({ type: "click", target: endButton });
    clickData(root, "data-bso-shot", shot);
    root = live.overlayRoot();
  }

  // First successful interaction: no runtime result is allowed to replace the
  // panel while the user marks the first segment.
  markSegment(20, 20.5, "Serve");
  assert.equal(root.querySelector(".bv-label-panel"), panel, "the first control keeps the live panel node");
  root = saveCurrent(root);
  assert.ok(root.querySelector(".bv-label-panel"), "saving the first label keeps Manual labeling open");
  assert.equal(savedRows(root).length, 1);

  markSegment(22, 22.5, "Clear");
  root = saveCurrent(root);
  assert.equal(savedRows(root).length, 2, "the second save appends a per-video record");

  // Captain-reported failure reproduction: the third interaction is masked by
  // an asynchronous media/runtime update. Before this fix, publishRuntimeView
  // and timeupdate called render(), replacing the form between pointerdown and
  // pointerup; the visible symptom was that Start/End or a picker click did
  // nothing, usually from the third shot onward. The first click could pass
  // when it happened between render ticks.
  panel = root.querySelector(".bv-label-panel");
  live.runtimeUpdate({ phase: "result", message: "new runtime frame", reason: "", analyzer: "test", inference: false, fallbacks: [], capabilities: {}, stale: false, ageSeconds: null, result: { kind: "test", state: "unknown", players: [], tracking: null, shuttle: null, strokeEvents: [], rally: { state: "unknown" }, rallyEnd: { state: "unknown" }, winner: { state: "unknown" } } });
  assert.equal(root.querySelector(".bv-label-panel"), panel, "a runtime result does not replace an in-flight manual form");
  markSegment(24, 24.75, "Drive");
  panel = root.querySelector(".bv-label-panel");
  assert.equal(panel.getAttribute("data-bso-draft-state"), "dirty");

  // Exercise every third-label control without allowing one control's handler
  // to invalidate the next control's DOM reference.
  const shotButtons = root.querySelectorAll("[data-bso-shot]");
  assert.equal(shotButtons.length, 11);
  shotButtons.forEach((button) => {
    button.dispatchEvent({ type: "click", target: button });
    assert.equal(root.querySelector(".bv-label-panel"), panel);
  });
  clickData(root, "data-bso-shot", "Drive");
  assert.equal(root.querySelector('[data-bso-shot="Drive"]').getAttribute("aria-pressed"), "true");
  const playerButtons = root.querySelectorAll("[data-bso-player-id]");
  assert.deepEqual(playerButtons.map(button => button.getAttribute("data-bso-player-id")), ["A", "B"]);
  playerButtons.forEach((button) => {
    button.dispatchEvent({ type: "click", target: button });
    assert.equal(root.querySelector(".bv-label-panel"), panel);
  });
  assert.equal(root.querySelector('[data-bso-player-id="B"]').getAttribute("aria-checked"), "true");
  const axisNodes = root.querySelectorAll("[data-bso-axis]");
  assert.equal(axisNodes.length, 6);
  axisNodes.forEach((axis) => {
    const options = axis.querySelectorAll("[data-bso-axis-option]");
    assert.equal(options.length, 3);
    options.forEach((button) => {
      button.dispatchEvent({ type: "click", target: button });
      assert.equal(root.querySelector(".bv-label-panel"), panel);
    });
    assert.equal(axis.querySelectorAll(".selected").length, 1);
  });
  root = saveCurrent(root);
  assert.ok(root.querySelector(".bv-label-panel"), "the third save leaves the panel open");
  assert.equal(root.querySelector("[data-bso-label-mode]").getAttribute("data-bso-label-mode"), "create", "a new save exits edit mode");
  assert.equal(root.querySelector("[data-bso-draft-state]").getAttribute("data-bso-draft-state"), "ready", "the next-label draft is clean");
  assert.equal(root.querySelectorAll("[data-bso-shot]").filter((button) => button.className.split(/\s+/).includes("selected")).length, 0, "the next draft has no selected shot");
  assert.equal(root.querySelector("[data-bso-label-save]").disabled, true, "the next draft cannot save until a shot is chosen");
  assert.equal(savedRows(root).length, 3);
  const persisted = live.storageWrites.at(-1).bvState;
  const videoKey = "youtube:real-match";
  assert.equal(persisted.manualLabelsByVideo[videoKey].length, 3, "all three labels are stored under the active video");
  assert.deepEqual(JSON.parse(JSON.stringify(persisted.manualLabelsByVideo[videoKey].map((label) => label.shot))), ["Serve", "Clear", "Drive"]);
  assert.equal(persisted.manualLabelsByVideo[videoKey][2].playerId, "B");
  assert.equal(Object.keys(persisted.manualLabelsByVideo[videoKey][2].axes).length, 6);

  // A fresh content instance must reload the same per-video records and a
  // clean draft at the current media time, rather than leaking another video.
  const reloaded = await createSession({ storedState: JSON.parse(JSON.stringify(persisted)) });
  reloaded.flushStorage();
  root = reloaded.overlayRoot();
  assert.ok(root.querySelector(".bv-label-panel"), "the persisted labeling panel remains available after reload");
  assert.equal(savedRows(root).length, 3);
  assert.equal(root.querySelector("[data-bso-draft-state]").getAttribute("data-bso-draft-state"), "ready");
  assert.match(textOf(root.querySelector("[data-bso-label-window]")), /^00:12\.000 → —$/);

  // Existing-label edit preserves the event id and remains an intentional edit
  // mode; deleting then undoing restores the deterministic saved record.
  let rows = savedRows(root);
  const editedId = rows[0].getAttribute("data-bso-event-id");
  rows[0].dispatchEvent({ type: "click", target: rows[0] });
  root = reloaded.overlayRoot();
  assert.equal(root.querySelector("[data-bso-label-mode]").getAttribute("data-bso-label-mode"), "edit");
  clickData(root, "data-bso-shot", "Drop");
  clickData(root, "data-bso-label-save", "true");
  root = reloaded.overlayRoot();
  assert.equal(savedRows(root).length, 3);
  assert.equal(savedRows(root)[0].getAttribute("data-bso-event-id"), editedId);
  assert.equal(root.querySelector("[data-bso-draft-state]").getAttribute("data-bso-draft-state"), "ready");

  rows = savedRows(root);
  rows[1].dispatchEvent({ type: "click", target: rows[1] });
  root = reloaded.overlayRoot();
  const deleteButton = buttonWithText(root, "Delete label");
  assert.ok(deleteButton);
  deleteButton.dispatchEvent({ type: "click", target: deleteButton });
  root = reloaded.overlayRoot();
  assert.equal(savedRows(root).length, 2, "delete removes only the selected manual record");
  const undoButton = buttonWithText(root, "Undo");
  assert.ok(undoButton);
  undoButton.dispatchEvent({ type: "click", target: undoButton });
  root = reloaded.overlayRoot();
  assert.equal(savedRows(root).length, 3, "undo restores the deleted record");
  assert.doesNotThrow(() => fileChoice(root, "Export", "CSV").dispatchEvent({ type: "click", target: root }));
  assert.ok(reloaded.documentRef.created.some((node) => node.tagName === "A" && node.download === "badminton-vision-shots.csv"));

  const closeButton = buttonWithText(root, "Close");
  assert.ok(closeButton);
  closeButton.dispatchEvent({ type: "click", target: closeButton });
  assert.equal(reloaded.overlayRoot().querySelector(".bv-label-panel"), null, "only explicit Close closes the normal labeling session");
  const playbackAfter = { paused: reloaded.video.paused, muted: reloaded.video.muted, playbackRate: reloaded.video.playbackRate, src: reloaded.video.currentSrc || reloaded.video.src };
  assert.deepEqual(playbackAfter, playbackBefore, "manual labeling never mutates playback");
});

test("popup and content controls visibly change density, panels, and manual labels", async () => {
  const live = await createSession({ storedState: { videoKey: "youtube:real-match", enabled: true, seeded: false } });
  live.flushStorage();
  let root = live.overlayRoot();
  assert.ok(root, "live overlay root exists");
  assert.equal(root.querySelectorAll("[data-bso-density]").length, 1);
  assert.equal(root.querySelector("[data-bso-density]").getAttribute("data-bso-density"), "minimal");
  assert.equal(root.querySelector(".bv-runtime-note"), null);

  buttonWithText(root, "Density: minimal").dispatchEvent({ type: "click" });
  root = live.overlayRoot();
  assert.equal(root.querySelector("[data-bso-density]").getAttribute("data-bso-density"), "balanced");
  assert.ok(root.querySelector(".bv-runtime-note"));
  assert.ok(root.querySelector(".bv-overlay-feed"));
  assert.ok(root.querySelector(".bv-stat-grid"));
  assert.equal(root.querySelector(".bv-overlay-map"), null);

  buttonWithText(root, "Density: balanced").dispatchEvent({ type: "click" });
  root = live.overlayRoot();
  assert.equal(root.querySelector("[data-bso-density]").getAttribute("data-bso-density"), "full");
  assert.ok(root.querySelector(".bv-overlay-map"));
  assert.ok(root.querySelector(".bv-runtime-signal"));
  const hideMap = root.querySelector('[aria-label="Hide court map"]');
  hideMap.dispatchEvent({ type: "click" });
  assert.equal(live.overlayRoot().querySelector(".bv-overlay-map"), null, "an overlay panel switch changes the visible panel");

  live.onMessage({ type: "OPEN_LABELING", requestId: "label-open-1" });
  root = live.overlayRoot();
  assert.ok(root.querySelector(".bv-label-panel"));
  live.video.currentTime = 20;
  live.video.dispatchEvent({ type: "timeupdate", target: live.video });
  buttonWithText(root, "Start").dispatchEvent({ type: "click" });
  live.video.currentTime = 21;
  live.video.dispatchEvent({ type: "timeupdate", target: live.video });
  buttonWithText(root, "End").dispatchEvent({ type: "click" });
  root = live.overlayRoot();
  buttonWithText(root, "Smash").dispatchEvent({ type: "click" });
  buttonWithText(root, "late").dispatchEvent({ type: "click" });
  buttonWithText(root, "Save label").dispatchEvent({ type: "click" });
  const saved = live.storageWrites.at(-1).bvState;
  assert.equal(saved.manualLabels.length, 1);
  assert.equal(saved.manualLabels[0].shot, "Smash");
  assert.equal(saved.manualLabels[0].axes.Timing, "late");
  assert.equal(saved.manualLabels[0].startSec, 20);
  assert.equal(saved.manualLabels[0].endSec, 21);

  live.onMessage({ type: "OPEN_LABELING", requestId: "label-edit-1" });
  root = live.overlayRoot();
  root.querySelector('[data-bso-label-source="manual"]').dispatchEvent({ type: "click" });
  root = live.overlayRoot();
  buttonWithText(root, "Clear").dispatchEvent({ type: "click" });
  buttonWithText(root, "Save correction").dispatchEvent({ type: "click" });
  const edited = live.storageWrites.at(-1).bvState.manualLabels;
  assert.equal(edited.length, 1, "editing replaces one manual record");
  assert.equal(edited[0].eventId, saved.manualLabels[0].eventId);
  assert.equal(edited[0].shot, "Clear");

  live.onMessage({ type: "OPEN_LABELING", requestId: "label-export-1" });
  root = live.overlayRoot();
  assert.doesNotThrow(() => fileChoice(root, "Export", "CSV").dispatchEvent({ type: "click" }));
  assert.ok(live.documentRef.created.some((node) => node.tagName === "A" && node.download === "badminton-vision-shots.csv"));
});

test("manual labels drive the live feed and stats panels in real time with an honest source", async () => {
  const live = await createSession({ storedState: { videoKey: "youtube:real-match", enabled: true, seeded: false } });
  live.flushStorage();
  live.onMessage({ type: "SET_PANELS", panels: { feed: true }, requestId: "live-manual-stats-feed" });
  live.onMessage({ type: "OPEN_LABELING", requestId: "live-manual-stats-open" });
  let root = live.overlayRoot();
  function setTime(seconds) { live.video.currentTime = seconds; live.video.dispatchEvent({ type: "timeupdate", target: live.video }); }
  function markSegment(start, end, shot) {
    setTime(start);
    buttonWithText(root, "Start").dispatchEvent({ type: "click" });
    setTime(end);
    buttonWithText(root, "End").dispatchEvent({ type: "click" });
    root.querySelector(`[data-bso-shot="${shot}"]`).dispatchEvent({ type: "click" });
    root = live.overlayRoot();
    root.querySelector("[data-bso-label-save]").dispatchEvent({ type: "click" });
    root = live.overlayRoot();
  }
  markSegment(20, 20.5, "Serve");
  markSegment(22, 22.75, "Clear");
  const saved = live.storageWrites.at(-1).bvState;
  assert.equal(saved.manualLabelsByVideo["youtube:real-match"].length, 2);

  // The live stroke feed shows each labeled shot as it is saved, while the
  // labeling panel stays open for the next label.
  const feed = root.querySelector('[data-bso-panel="feed"]');
  const feedRows = feed.querySelectorAll('[data-bso-label-source="manual"]');
  assert.equal(feedRows.length, 2, "the feed reflects both saved manual labels");
  assert.equal(feedRows[0].getAttribute("data-bso-event-id"), saved.manualLabels[0].eventId);
  assert.match(textOf(feed), /Serve/);
  assert.match(textOf(feed), /Clear/);
  assert.ok(root.querySelector(".bv-label-panel"), "manual labeling stays open after each save");

  // The rally stats panel derives honest statistics from the labeled shots
  // through the same analysis core used by the summary/CSV path.
  live.onMessage({ type: "SET_DENSITY", value: "balanced", requestId: "live-manual-stats-density" });
  root = live.overlayRoot();
  const stats = root.querySelector('[data-bso-panel="stats"]');
  assert.ok(stats, "the stats panel opens in balanced density");
  assert.equal(stats.querySelector("[data-bso-stats-source]").getAttribute("data-bso-stats-source"), "manual", "no CV evidence means the source is manual");
  assert.match(textOf(stats), /manual labels/);
  assert.match(textOf(stats), /Length/);
  const manualStats = stats.querySelector("[data-bso-manual-stats]");
  assert.equal(manualStats.getAttribute("data-bso-manual-stats"), "2");
  assert.match(textOf(manualStats), /Serves/);
  assert.match(textOf(manualStats), /1/);
  assert.ok(manualStats.querySelector(".bv-mix-bar"), "the shot mix comes from the saved labels");
  assert.match(textOf(manualStats), /Serve/);
  assert.match(textOf(manualStats), /Clear/);

  // A CV backend result is preferred when it arrives; manual labels remain in
  // the feed and stats as seed/fallback, never as invented evidence.
  buttonWithText(root, "Close").dispatchEvent({ type: "click" });
  live.publishRuntimeView(resultView({
    kind: "lightweight-openpose-pose-shuttle",
    state: "tracked",
    players: [], tracking: { state: "tracked", accepted: true, players: [] },
    shuttle: { state: "unknown", confidence: null, accepted: false, trajectory: [], candidate: null },
    rally: { state: "known", id: "rally-9", start_media_time: 18, end_media_time: 25 },
    rallyEnd: { state: "unknown" }, winner: { state: "unknown" },
    strokeEvents: [{ eventId: "auto-9", sequence: 1, shot: "Smash", time: "00:19.000", startSec: 19, endSec: 19.4, status: "accepted", source: "auto", confidence: 0.8 }]
  }));
  root = live.overlayRoot();
  const statsAfter = root.querySelector('[data-bso-panel="stats"]');
  assert.equal(statsAfter.querySelector("[data-bso-stats-source]").getAttribute("data-bso-stats-source"), "cv", "real evidence is preferred once a CV backend supplies it");
  assert.match(textOf(statsAfter), /rally-9/);
  assert.match(textOf(statsAfter), /live evidence/);
  assert.ok(statsAfter.querySelector("[data-bso-manual-stats]"), "manual labels stay available as seed");
  const feedAfter = root.querySelector('[data-bso-panel="feed"]');
  assert.equal(feedAfter.querySelectorAll('[data-bso-label-source="manual"]').length, 2, "manual labels remain in the feed");
  assert.equal(feedAfter.querySelectorAll('[data-bso-event-id="auto-9"]').length, 1, "the CV stroke joins the feed");
});

test("CSV import restores exported labels with an identical round trip and de-duplicates", async () => {
  const live = await createSession({ storedState: { videoKey: "youtube:real-match", enabled: true, seeded: false } });
  live.flushStorage();
  live.onMessage({ type: "OPEN_LABELING", requestId: "csv-import-open" });
  let root = live.overlayRoot();
  function setTime(seconds) { live.video.currentTime = seconds; live.video.dispatchEvent({ type: "timeupdate", target: live.video }); }
  function markSegment(start, end, shot, player) {
    setTime(start);
    buttonWithText(root, "Start").dispatchEvent({ type: "click" });
    setTime(end);
    buttonWithText(root, "End").dispatchEvent({ type: "click" });
    root.querySelector(`[data-bso-shot="${shot}"]`).dispatchEvent({ type: "click" });
    if (player) root.querySelector(`[data-bso-player-id="${player}"]`).dispatchEvent({ type: "click" });
    root.querySelectorAll("[data-bso-axis-option]").find((button) => button.getAttribute("data-bso-axis-option") === "late").dispatchEvent({ type: "click" });
    root = live.overlayRoot();
    root.querySelector("[data-bso-label-save]").dispatchEvent({ type: "click" });
    root = live.overlayRoot();
  }
  markSegment(20, 20.5, "Serve", "A");
  markSegment(22, 22.75, "Clear");
  const persisted = JSON.parse(JSON.stringify(live.storageWrites.at(-1).bvState.manualLabelsByVideo["youtube:real-match"]));
  assert.equal(persisted.length, 2);
  assert.equal(persisted[0].playerId, "A");
  assert.deepEqual(persisted[1].axes, { Timing: "late" });

  // Export writes the CSV; the singleton seam keeps the exact text for the
  // round trip without reading a blob URL.
  fileChoice(root, "Export", "CSV").dispatchEvent({ type: "click" });
  const exportedCsv = live.context.__BV_CONTENT_SINGLETON_V1__.lastExportCsv;
  assert.ok(typeof exportedCsv === "string" && exportedCsv.length > 0, "export produced CSV text");
  assert.match(exportedCsv.split("\n")[0], /shot_id,start_sec,end_sec,label/);
  assert.match(exportedCsv, /,player,provenance$/m);

  // Import into a fresh session restores identical records for the current
  // video and surfaces them in the panel immediately.
  const restored = await createSession({ storedState: { videoKey: "youtube:real-match", enabled: true, seeded: false } });
  restored.flushStorage();
  restored.onMessage({ type: "OPEN_LABELING", requestId: "csv-import-restore-open" });
  root = restored.overlayRoot();
  const importButton = fileChoice(root, "Import", "CSV");
  assert.ok(importButton, "Import menu offers CSV");
  importButton.dispatchEvent({ type: "click" });
  let input = restored.documentRef.querySelector("[data-bso-import-csv-input]");
  assert.ok(input, "import opens a file picker input");
  input.files = [{ name: "badminton-vision-shots.csv", text: async () => exportedCsv }];
  input.dispatchEvent({ type: "change" });
  await new Promise((resolve) => setTimeout(resolve, 0));
  root = restored.overlayRoot();
  assert.match(textOf(root), /Imported 2 labels/);
  const restoredRows = root.querySelector(".bv-manual-saved").querySelectorAll('[data-bso-label-source="manual"]');
  assert.equal(restoredRows.length, 2, "imported rows appear in the panel immediately");
  const stored = restored.storageWrites.at(-1).bvState.manualLabelsByVideo["youtube:real-match"];
  assert.equal(stored.length, 2);
  stored.forEach((record, index) => {
    assert.equal(record.eventId, persisted[index].eventId);
    assert.equal(record.startSec, persisted[index].startSec);
    assert.equal(record.endSec, persisted[index].endSec);
    assert.equal(record.shot, persisted[index].shot);
    assert.equal(record.source, "manual");
    assert.equal(record.playerId, persisted[index].playerId);
    assert.deepEqual(JSON.parse(JSON.stringify(record.axes)), persisted[index].axes);
  });

  // Re-importing the same CSV is a no-op: event ids de-duplicate.
  fileChoice(root, "Import", "CSV").dispatchEvent({ type: "click" });
  input = restored.documentRef.querySelector("[data-bso-import-csv-input]");
  input.files = [{ name: "badminton-vision-shots.csv", text: async () => exportedCsv }];
  input.dispatchEvent({ type: "change" });
  await new Promise((resolve) => setTimeout(resolve, 0));
  root = restored.overlayRoot();
  assert.match(textOf(root), /Imported 0 labels · skipped 2 duplicates/);
  assert.equal(restored.storageWrites.at(-1).bvState.manualLabelsByVideo["youtube:real-match"].length, 2);

  // A foreign CSV is rejected without touching the store.
  fileChoice(root, "Import", "CSV").dispatchEvent({ type: "click" });
  input = restored.documentRef.querySelector("[data-bso-import-csv-input]");
  input.files = [{ name: "points.csv", text: async () => "player,score\nA,1" }];
  input.dispatchEvent({ type: "change" });
  await new Promise((resolve) => setTimeout(resolve, 0));
  root = restored.overlayRoot();
  assert.match(textOf(root), /Import failed/);
  assert.equal(restored.storageWrites.at(-1).bvState.manualLabelsByVideo["youtube:real-match"].length, 2, "a rejected import leaves the store untouched");
});

function storedSourceRecord(videoKey = "youtube:real-match") {
  return {
    schema: "bv-source-provenance/v1",
    videoKey,
    media: {
      owner: "Captain",
      rightsBasis: "owner-recorded",
      rightsStatus: "cleared",
      license: null,
      licenseUrl: null,
      mediaIncluded: true,
      captureMethod: "self-recorded",
      recordedAt: "2026-10-03"
    },
    contributor: "Captain",
    consent: { status: "obtained", evidenceReference: "release-123" },
    annotationLicense: "CC-BY-4.0",
    intendedShareability: "shareable",
    split: { strategy: "fnv1a-match-key-v1", unitKey: videoKey, assignment: "train" },
    createdAt: "2026-10-03T00:00:00.000Z",
    updatedAt: "2026-10-03T00:00:00.000Z"
  };
}

function unclearedSourceRecord(videoKey = "youtube:real-match") {
  return {
    schema: "bv-source-provenance/v1",
    videoKey,
    media: {
      owner: "BWF TV",
      rightsBasis: "public-url-reference",
      rightsStatus: "not-cleared",
      license: null,
      licenseUrl: null,
      mediaIncluded: false,
      captureMethod: "public-url-reference",
      recordedAt: null
    },
    contributor: "reference-only",
    consent: { status: "unknown", evidenceReference: null },
    annotationLicense: "CC-BY-4.0",
    intendedShareability: "reference-only",
    split: { strategy: "fnv1a-match-key-v1", unitKey: videoKey, assignment: "train" },
    createdAt: "2026-10-03T00:00:00.000Z",
    updatedAt: "2026-10-03T00:00:00.000Z"
  };
}

test("JSON dataset export/import carries source provenance alongside labels", async () => {
  const live = await createSession({ storedState: { videoKey: "youtube:real-match", enabled: true, seeded: false, sourceProvenanceByVideo: { "youtube:real-match": storedSourceRecord() } } });
  live.flushStorage();
  live.onMessage({ type: "OPEN_LABELING", requestId: "json-export-open" });
  let root = live.overlayRoot();

  const splitNode = root.querySelector("[data-bso-source-split]");
  assert.ok(splitNode, "the provenance section renders the deterministic split");
  assert.match(textOf(splitNode), /Deterministic match split/);
  assert.match(textOf(splitNode), /train/);
  assert.equal(root.querySelector("[data-bso-source-gate]").getAttribute("data-bso-source-gate"), "shareable");

  function setTime(seconds) { live.video.currentTime = seconds; live.video.dispatchEvent({ type: "timeupdate", target: live.video }); }
  setTime(20);
  buttonWithText(root, "Start").dispatchEvent({ type: "click" });
  setTime(20.5);
  buttonWithText(root, "End").dispatchEvent({ type: "click" });
  root.querySelector('[data-bso-shot="Serve"]').dispatchEvent({ type: "click" });
  root.querySelector('[data-detail="Short"]').click();
  root.querySelector('[data-detail="To the T"]').click();
  root = live.overlayRoot();
  root.querySelector("[data-bso-label-save]").dispatchEvent({ type: "click" });
  root = live.overlayRoot();
  assert.equal(root.querySelectorAll('[data-bso-label-source="manual"]').length, 1);

  fileChoice(root, "Export", "JSON").dispatchEvent({ type: "click" });
  const exported = JSON.parse(live.context.__BV_CONTENT_SINGLETON_V1__.lastExportDatasetJson);
  assert.equal(exported.schema, "bv-manual-label-package/v1");
  assert.equal(exported.source.media.owner, "Captain");
  assert.equal(exported.labels.length, 1);
  assert.equal(exported.labels[0].shot, "Serve");
  assert.equal(exported.labels[0].serveType, "Short");
  assert.equal(exported.labels[0].servePlacement, "To the T");

  const restored = await createSession({ storedState: { videoKey: "youtube:real-match", enabled: true, seeded: false } });
  restored.flushStorage();
  restored.onMessage({ type: "OPEN_LABELING", requestId: "json-import-open" });
  root = restored.overlayRoot();
  const importButton = fileChoice(root, "Import", "JSON");
  assert.ok(importButton, "Import menu offers JSON");
  importButton.dispatchEvent({ type: "click" });
  const input = restored.documentRef.querySelector("[data-bso-import-dataset-input]");
  assert.ok(input, "import opens a JSON file picker input");
  const wrongVideo = { ...exported.labels[0], videoUrl: "https://www.youtube.com/watch?v=other-match" };
  const mixed = { ...exported, labels: [wrongVideo, ...exported.labels] };
  input.files = [{ name: "mixed.json", text: async () => JSON.stringify(mixed) }];
  input.dispatchEvent({ type: "change" });
  await Promise.resolve();
  assert.match(textOf(restored.overlayRoot()), /another video.*nothing was imported/i);
  const unchanged = restored.storageWrites.at(-1).bvState;
  assert.equal(unchanged.sourceProvenanceByVideo["youtube:real-match"], undefined);
  assert.equal(unchanged.manualLabels.length, 0);
  fileChoice(restored.overlayRoot(), "Import", "JSON").click();
  const validInput = restored.documentRef.querySelector("[data-bso-import-dataset-input]");
  validInput.files = [{ name: "badminton-vision-label-package.json", text: async () => JSON.stringify(exported) }];
  validInput.dispatchEvent({ type: "change" });
  await Promise.resolve();
  root = restored.overlayRoot();
  assert.match(textOf(root), /Imported 1 label.*with source provenance/);
  const stored = restored.storageWrites.at(-1).bvState;
  assert.equal(stored.sourceProvenanceByVideo["youtube:real-match"].media.owner, "Captain");
  assert.equal(stored.manualLabelsByVideo["youtube:real-match"].length, 1);
  assert.equal(stored.manualLabelsByVideo["youtube:real-match"][0].shot, "Serve");
  assert.equal(stored.manualLabelsByVideo["youtube:real-match"][0].serveType, "Short");
  assert.equal(stored.manualLabelsByVideo["youtube:real-match"][0].servePlacement, "To the T");
});

test("an uncleared public URL source stays reference-only and never upgrades on import", async () => {
  const live = await createSession({ storedState: { videoKey: "youtube:real-match", enabled: true, seeded: false, sourceProvenanceByVideo: { "youtube:real-match": unclearedSourceRecord() } } });
  live.flushStorage();
  live.onMessage({ type: "OPEN_LABELING", requestId: "uncleared-open" });
  let root = live.overlayRoot();

  assert.equal(root.querySelector("[data-bso-source-gate]").getAttribute("data-bso-source-gate"), "blocked");
  assert.match(textOf(root.querySelector("[data-bso-source-gate]")), /public URL references are evaluation-only/);

  fileChoice(root, "Export", "JSON").dispatchEvent({ type: "click" });
  const exported = JSON.parse(live.context.__BV_CONTENT_SINGLETON_V1__.lastExportDatasetJson);
  assert.equal(exported.source.media.rightsStatus, "not-cleared");
  assert.equal(exported.source.media.mediaIncluded, false);
  assert.equal(exported.source.intendedShareability, "reference-only");

  const restored = await createSession({ storedState: { videoKey: "youtube:real-match", enabled: true, seeded: false } });
  restored.flushStorage();
  restored.onMessage({ type: "OPEN_LABELING", requestId: "uncleared-import-open" });
  root = restored.overlayRoot();
  fileChoice(root, "Import", "JSON").dispatchEvent({ type: "click" });
  const input = restored.documentRef.querySelector("[data-bso-import-dataset-input]");
  input.files = [{ name: "package.json", text: async () => JSON.stringify(exported) }];
  input.dispatchEvent({ type: "change" });
  await new Promise((resolve) => setTimeout(resolve, 0));
  root = restored.overlayRoot();
  const stored = restored.storageWrites.at(-1).bvState.sourceProvenanceByVideo["youtube:real-match"];
  assert.equal(stored.media.rightsStatus, "not-cleared", "import never upgrades an uncleared source");
  assert.equal(stored.media.mediaIncluded, false);
  assert.equal(stored.intendedShareability, "reference-only");
  assert.equal(root.querySelector("[data-bso-source-gate]").getAttribute("data-bso-source-gate"), "blocked");
});

function evidenceResult({ mediaTime = 12, keypointOffset = 0, includeRacket = true, includeRacketHands = false, includeRacketDetections = false, includeBox = true, unknown = false } = {}) {
  const names = ["nose", "neck", "left_shoulder", "left_elbow", "left_wrist", "right_shoulder", "right_elbow", "right_wrist", "left_hip", "left_knee", "left_ankle", "right_hip", "right_knee", "right_ankle", "left_eye", "right_eye", "left_ear", "right_ear"];
  const keypoints = unknown ? [] : names.map((name, index) => ({
    name,
    x: 0.18 + (index % 4) * 0.035 + keypointOffset,
    y: 0.18 + Math.floor(index / 4) * 0.045,
    confidence: 0.9
  }));
  const player = {
    trackId: "live-session:player-1",
    state: unknown ? "unknown" : "tracked",
    confidence: unknown ? null : 0.9,
    bbox: unknown || !includeBox ? null : { x: 0.15 + keypointOffset, y: 0.14, width: 0.2, height: 0.55 },
    keypoints
  };
  const result = {
    kind: "lightweight-openpose-pose-shuttle",
    state: unknown ? "unknown" : "tracked",
    players: [player],
    tracking: { state: unknown ? "unknown" : "tracked", accepted: true, players: [player] },
    shuttle: unknown
      ? { state: "unknown", confidence: null, accepted: false, trajectory: [], candidate: null }
      : { state: "tracked", confidence: 0.75, accepted: true, trajectory: [{ x: 0.4, y: 0.5 }, { x: 0.5, y: 0.4 }], candidate: { x: 0.5, y: 0.4, accepted: true } },
    rally: { state: "unknown" }, rallyEnd: { state: "unknown" }, winner: { state: "unknown" }, strokeEvents: []
  };
  if (includeRacket) result.racket = unknown
    ? { state: "unknown", confidence: null }
    : includeRacketDetections
      ? { state: "tracked", confidence: 0.71, detections: [
        { bbox: { x: 0.31, y: 0.28, width: 0.2, height: 0.3 }, confidence: 0.71, class: "tennis racket", classIndex: 42, state: "tracked" },
        { bbox: { x: 0.6, y: 0.1, width: 0.12, height: 0.18 }, confidence: 0.58, class: "tennis racket", classIndex: 42, state: "tracked" }
      ], detectionMethod: "efficientdet-lite0-tennis-racket", reason: "coco-tennis-racket-detections" }
      : includeRacketHands
        ? { state: "partial", confidence: 0.8, hands: [{ side: "right", wrist: { x: 0.39, y: 0.28 }, elbow: { x: 0.31, y: 0.33 }, confidence: 0.8 }] }
        : { state: "tracked", confidence: 0.8, segment: { start: { x: 0.31, y: 0.33 }, end: { x: 0.39, y: 0.28 } } };
  return result;
}

function resultView(result) {
  return {
    phase: "result", message: "Local analyzer result received", reason: "", analyzer: "lightweight-openpose-lite-256-v1",
    inference: true, fallbacks: [], capabilities: { inference: true, analyzer: "lightweight-openpose-lite-256-v1", backend: "wasm" },
    result, currentMediaTime: result.mediaTime || 12, ageSeconds: 0, stale: false
  };
}

async function createLiveEvidenceSession() {
  const session = await createSession();
  session.flushStorage();
  session.onMessage({ type: "START_SEED", requestId: "live-evidence-seed" });
  const corners = [[64, 324], [576, 324], [576, 36], [64, 36]];
  for (const [clientX, clientY] of corners) {
    const layer = session.overlayRoot().querySelector("[data-bso-court-seeding]");
    layer.dispatchEvent({ type: "click", target: layer, clientX, clientY, defaultPrevented: false });
  }
  const lock = buttonWithText(session.overlayRoot(), "Lock court");
  assert.ok(lock, "the fitted seed exposes a lock action");
  lock.dispatchEvent({ type: "click", target: lock });
  assert.equal(session.overlayRoot().querySelector("[data-bso-court-seeding]"), null);
  return session;
}

test("structural panel updates release pointer capture before replacing the surface", async () => {
  const session = await createSession({ storedState: {
    videoKey: "youtube:real-match",
    enabled: true,
    seeded: false,
    panels: { feed: true, stats: false, map: false, evidence: false, controls: false }
  } });
  session.flushStorage();
  session.onMessage({ type: "SET_PANELS", panels: { feed: true, stats: false, map: false, evidence: false, controls: false }, requestId: "capture-release-panels" });
  const feedPanel = session.overlayRoot().querySelector('[data-bso-panel="feed"]');
  const header = feedPanel.querySelector('[data-bso-panel-drag-handle]');
  header.dispatchEvent({ type: "pointerdown", target: header, pointerId: 41, button: 0, clientX: 10, clientY: 10, preventDefault() {}, stopPropagation() {} });
  assert.equal(header.capturedPointerId, 41);
  session.onMessage({ type: "SET_DENSITY", value: "full", requestId: "capture-release-1" });
  assert.equal(header.releasedPointerId, 41, "retired drag surfaces release capture");
  assert.equal(header.getAttribute("aria-grabbed"), "false");
});

test("resetting court setup releases pointer capture before replacing its card", async () => {
  const session = await createSession();
  session.flushStorage();
  session.onMessage({ type: "START_SEED", requestId: "seed-capture-1" });
  let layer = session.overlayRoot().querySelector("[data-bso-court-seeding]");
  layer.dispatchEvent({ type: "click", target: layer, clientX: 80, clientY: 280 });
  const card = session.overlayRoot().querySelector("[data-bso-seed-card]");
  const header = card.querySelector("[data-bso-panel-drag-handle]");
  header.dispatchEvent({ type: "pointerdown", target: header, pointerId: 43, button: 0, clientX: 10, clientY: 10, preventDefault() {}, stopPropagation() {} });
  assert.equal(header.capturedPointerId, 43);
  buttonWithText(session.overlayRoot(), "Reset court").dispatchEvent({ type: "click", target: buttonWithText(session.overlayRoot(), "Reset court") });
  assert.equal(header.releasedPointerId, 43, "resetting setup releases the retired header capture");
  assert.equal(header.getAttribute("aria-grabbed"), "false");
});

test("playing runtime updates preserve panel surfaces, focus, and scroll state", async () => {
  const session = await createSession({ storedState: {
    videoKey: "youtube:real-match",
    enabled: true,
    seeded: false,
    panels: { feed: true, stats: true, map: false, evidence: true, controls: false }
  } });
  session.flushStorage();
  session.onMessage({ type: "SET_PANELS", panels: { feed: true, stats: true, map: false, evidence: true, controls: false }, requestId: "playing-panels-1" });
  const root = session.overlayRoot();
  const feedPanel = root.querySelector('[data-bso-panel="feed"]');
  const header = feedPanel.querySelector('[data-bso-panel-drag-handle]');
  const feed = feedPanel.querySelector(".bv-feed");
  feed.scrollTop = 37;
  let structuralRenders = 0;
  const replaceChildren = root.replaceChildren.bind(root);
  root.replaceChildren = (...children) => { structuralRenders += 1; return replaceChildren(...children); };
  session.publishRuntimeView(resultView(evidenceResult({ mediaTime: 12 })));
  assert.equal(session.video.paused, false, "the regression exercises the playing path");
  assert.equal(structuralRenders, 0, "a playing result does not trigger a structural overlay render");
  assert.equal(session.overlayRoot(), root, "a runtime result does not replace the overlay root");
  assert.equal(feedPanel.querySelector('[data-bso-panel-drag-handle]'), header, "drag ownership survives a frame result");
  assert.equal(feedPanel.querySelector(".bv-feed"), feed, "the scroll surface survives a frame result");
  assert.equal(feed.scrollTop, 37, "a playing frame cannot reset feed scroll position");
  const pointer = (node, type, clientX, clientY) => node.dispatchEvent({
    type, target: node, pointerId: 42, button: 0, clientX, clientY,
    preventDefault() {}, stopPropagation() {}
  });
  pointer(header, "pointerdown", 10, 10);
  session.publishRuntimeView(resultView(evidenceResult({ mediaTime: 12.05, keypointOffset: 0.005 })));
  pointer(header, "pointermove", 110, 70);
  pointer(header, "pointerup", 110, 70);
  assert.ok(session.storageWrites.at(-1).bvState.panelLayoutsByVideo["youtube:real-match"].feed.x > 0, "a drag remains active while a playing result arrives");
  session.publishRuntimeView(resultView(evidenceResult({ mediaTime: 12.1, keypointOffset: 0.01 })));
  assert.equal(session.overlayRoot(), root, "subsequent playing results remain non-destructive");
  assert.equal(feedPanel.querySelector('[data-bso-panel-drag-handle]'), header, "panel controls remain attached across results");
  assert.equal(feed.scrollTop, 37, "scroll remains stable across subsequent results");
});

test("runtime results refresh open stats, court map, and full-density signals without replacing chrome", async () => {
  const session = await createLiveEvidenceSession();
  session.onMessage({ type: "SET_DENSITY", value: "full", requestId: "runtime-panels-full" });
  const root = session.overlayRoot();
  const stats = root.querySelector('[data-bso-panel="stats"]');
  const statsHeader = stats.querySelector("[data-bso-panel-drag-handle]");
  const map = root.querySelector('[data-bso-panel="map"]');
  const mapHeader = map.querySelector("[data-bso-panel-drag-handle]");
  const initialMapCircles = map.querySelector(".bv-court").querySelectorAll("circle").length;
  const signal = root.querySelector(".bv-runtime-signal");
  assert.ok(textOf(signal).includes("players 0"));
  session.publishRuntimeView(resultView(evidenceResult({ mediaTime: 12.2 })));
  assert.equal(session.overlayRoot(), root);
  assert.equal(stats.querySelector("[data-bso-panel-drag-handle]"), statsHeader, "stats chrome remains attached");
  assert.equal(map.querySelector("[data-bso-panel-drag-handle]"), mapHeader, "court chrome remains attached");
  assert.ok(textOf(stats).includes("tracked"), "stats reflects the tracked runtime result without stroke events");
  assert.ok(map.querySelector(".bv-court").querySelectorAll("circle").length > initialMapCircles, "court map reflects tracked player/shuttle positions without stroke events");
  assert.ok(textOf(root.querySelector(".bv-runtime-signal")).includes("players 1"), "full-density runtime signal reflects the tracked player");
  assert.ok(textOf(root.querySelector(".bv-runtime-signal")).includes("tracked"), "full-density runtime signal reflects the tracked shuttle");
});

test("runtime feed reconciliation removes, updates, reorders, and retains rows", async () => {
  const session = await createSession({ storedState: { videoKey: "youtube:real-match", enabled: true, seeded: false } });
  session.flushStorage();
  session.onMessage({ type: "SET_PANELS", panels: { feed: true }, requestId: "feed-reconcile-open" });
  const makeResult = (strokeEvents) => Object.assign(evidenceResult(), { strokeEvents });
  const first = [
    { eventId: "a", sequence: 1, shot_family: "Clear", hit_media_time: 12, status: "accepted", classification_confidence: 0.4 },
    { eventId: "b", sequence: 2, shot_family: "Drop", hit_media_time: 13, status: "accepted", classification_confidence: 0.5 },
    { eventId: "d", sequence: 3, shot_family: "Lift", hit_media_time: 14, status: "accepted", classification_confidence: 0.6 }
  ];
  session.publishRuntimeView(resultView(makeResult(first)));
  let feed = session.overlayRoot().querySelector(".bv-feed");
  const retained = feed.querySelector('[data-bso-event-id="d"]');
  const changed = feed.querySelector('[data-bso-event-id="b"]');
  const second = [
    { eventId: "c", sequence: 1, shot_family: "Serve", hit_media_time: 11, status: "accepted", classification_confidence: 0.7 },
    { eventId: "b", sequence: 2, shot_family: "Smash", hit_media_time: 13, status: "corrected", classification_confidence: 0.9 },
    { eventId: "d", sequence: 3, shot_family: "Lift", hit_media_time: 14, status: "accepted", classification_confidence: 0.6 }
  ];
  session.publishRuntimeView(resultView(makeResult(second)));
  feed = session.overlayRoot().querySelector(".bv-feed");
  assert.deepEqual(feed.querySelectorAll("[data-bso-event-id]").map((row) => row.getAttribute("data-bso-event-id")), ["c", "b", "d"]);
  assert.equal(feed.querySelector('[data-bso-event-id="a"]'), null, "removed runtime rows leave the feed");
  assert.notEqual(feed.querySelector('[data-bso-event-id="b"]'), changed, "changed runtime rows are replaced");
  assert.equal(feed.querySelector('[data-bso-event-id="d"]'), retained, "unchanged runtime rows retain their DOM node");
  assert.equal(feed.querySelector('[data-bso-event-id="b"]').querySelector(".bv-confidence").getAttribute("title"), "confidence 90%");
});

test("live result updates redraw accepted pose, shuttle, and supplied racket evidence without blocking input", async () => {
  const session = await createLiveEvidenceSession();
  const first = evidenceResult({ mediaTime: 12 });
  session.publishRuntimeView(resultView(first));
  let root = session.overlayRoot();
  let drawing = root.querySelector(".bv-runtime-evidence");
  assert.ok(drawing);
  assert.equal(drawing.getAttribute("pointer-events"), "none");
  assert.equal(drawing.style.pointerEvents, "none");
  assert.equal(drawing.querySelectorAll(".bv-pose-keypoint").length, 18);
  assert.ok(drawing.querySelectorAll(".bv-pose-bone").length >= 10, "named body points are connected");
  assert.equal(drawing.querySelectorAll(".bv-player-box").length, 0, "player boxes are opt-in in the minimal detection layer");
  session.onMessage({ type: "SET_TRACKER", tracker: "players", value: true, requestId: "live-players-on" });
  root = session.overlayRoot();
  drawing = root.querySelector(".bv-runtime-evidence");
  assert.equal(drawing.querySelectorAll(".bv-player-box").length, 1, "player boxes appear after an explicit opt-in");
  assert.equal(drawing.querySelectorAll(".bv-shuttle-trajectory").length, 1);
  assert.equal(drawing.querySelectorAll(".bv-shuttle-point").length, 1);
  assert.equal(drawing.querySelectorAll(".bv-racket-signal").length, 1);

  session.publishRuntimeView(resultView(evidenceResult({ mediaTime: 12.05, includeBox: false })));
  drawing = session.overlayRoot().querySelector(".bv-runtime-evidence");
  assert.equal(drawing.querySelectorAll(".bv-pose-keypoint").length, 18, "pose points remain available without a box");
  assert.equal(drawing.querySelectorAll(".bv-player-box").length, 0, "the renderer never synthesizes a box from keypoints");

  const second = evidenceResult({ mediaTime: 12.1, keypointOffset: 0.02 });
  session.publishRuntimeView(resultView(second));
  root = session.overlayRoot();
  drawing = root.querySelector(".bv-runtime-evidence");
  const nose = drawing.querySelectorAll(".bv-pose-keypoint").find((point) => point.getAttribute("data-keypoint") === "nose");
  assert.ok(Math.abs(Number(nose.getAttribute("cx")) - 0.2) < 1e-9, "a newer accepted result replaces the rendered pose");
  const box = drawing.querySelectorAll(".bv-player-box").find((node) => node.getAttribute("data-box-source") === "runtime");
  assert.equal(box.getAttribute("data-player-state"), "tracked");
});

test("live racket detections render as runtime racket boxes, not pose proxy lines", async () => {
  const session = await createLiveEvidenceSession();
  session.publishRuntimeView(resultView(evidenceResult({ mediaTime: 12, includeRacketDetections: true })));
  let drawing = session.overlayRoot().querySelector(".bv-runtime-evidence");
  const boxes = drawing.querySelectorAll(".bv-racket-box");
  assert.equal(boxes.length, 2, "each emitted tennis-racket detection is drawn as a box");
  assert.equal(drawing.querySelectorAll(".bv-racket-signal").length, 0, "no orange wrist/elbow proxy lines for real detector output");
  boxes.forEach((node) => {
    assert.equal(node.getAttribute("data-box-source"), "runtime");
    assert.equal(node.getAttribute("data-racket-state"), "tracked");
  });
  // The racket visibility toggle applies to detection boxes like any other
  // racket evidence layer.
  session.onMessage({ type: "SET_TRACKER", tracker: "racket", value: false, requestId: "racket-detections-off" });
  drawing = session.overlayRoot().querySelector(".bv-runtime-evidence");
  assert.equal(drawing.querySelectorAll(".bv-racket-box").length, 0, "racket boxes respect the evidence visibility toggle");
});


test("live overlay panels keep the native player control strip clear and stay movable", async () => {
  const live = await createSession({ storedState: { videoKey: "youtube:real-match", enabled: true, seeded: false } });
  live.flushStorage();
  live.onMessage({ type: "SET_DENSITY", value: "full", requestId: "strip-full-1" });
  const root = live.overlayRoot();
  const viewportHeight = 360;
  const stripReserve = 72;
  const pointer = (node, type, x, y, id = 31, target = node) => node.dispatchEvent({
    type, target, pointerId: id, button: 0, clientX: x, clientY: y,
    preventDefault() { this.defaultPrevented = true; }, stopPropagation() { this.stopped = true; }
  });
  const panelRects = root.querySelectorAll("[data-bso-panel-layout]").map((panel) => ({
    panel: panel.getAttribute("data-bso-panel"),
    left: parseFloat(panel.style.left), top: parseFloat(panel.style.top),
    width: parseFloat(panel.style.width), height: parseFloat(panel.style.height)
  }));
  assert.ok(panelRects.length >= 4, "the full live overlay renders its remaining panels");
  for (const rect of panelRects) {
    assert.ok(Number.isFinite(rect.left) && Number.isFinite(rect.top) && Number.isFinite(rect.width) && Number.isFinite(rect.height), `${rect.panel} has a clamped pixel placement`);
    assert.ok(rect.top + rect.height <= viewportHeight - stripReserve + 1e-9, `${rect.panel} never covers the player control strip`);
  }
  // The native strip (pause, time bar, settings) must not sit under any panel.
  for (const point of [{ x: 20, y: viewportHeight - 20 }, { x: 320, y: viewportHeight - 20 }, { x: 620, y: viewportHeight - 20 }]) {
    for (const rect of panelRects) {
      const covers = point.x >= rect.left && point.x <= rect.left + rect.width && point.y >= rect.top && point.y <= rect.top + rect.height;
      assert.equal(covers, false, `${rect.panel} does not intercept strip point ${point.x},${point.y}`);
    }
  }
  // Evidence layers stay click-transparent by declaration.
  const evidence = root.querySelector(".bv-runtime-evidence");
  assert.equal(evidence.getAttribute("pointer-events"), "none");
  assert.equal(evidence.style.pointerEvents, "none");

  // Panels remain draggable: dragging the court map toward the bottom clamps
  // it above the strip instead of letting it cover the player controls.
  const map = root.querySelector('[data-bso-panel="map"]');
  const mapHeader = map.querySelector("[data-bso-panel-drag-handle]");
  pointer(mapHeader, "pointerdown", 10, 10, 32);
  pointer(mapHeader, "pointermove", 10, 1000, 32);
  pointer(mapHeader, "pointerup", 10, 1000, 32);
  assert.ok(Number.parseFloat(map.style.top) + Number.parseFloat(map.style.height) <= viewportHeight - stripReserve + 1e-9, "a downward drag clamps the panel above the strip");
  const storedMap = live.storageWrites.at(-1).bvState.panelLayoutsByVideo["youtube:real-match"].map;
  assert.ok(storedMap, "the map drag still persists its video-local layout");
  // Panels remain resizable: the keyboard affordance still changes the size.
  const mapResize = map.querySelector("[data-bso-panel-resize-handle]");
  const beforeMapWidth = live.storageWrites.at(-1).bvState.panelLayouts.map.width;
  mapResize.dispatchEvent({ type: "keydown", target: mapResize, key: "ArrowRight", preventDefault() {}, stopPropagation() {} });
  assert.ok(live.storageWrites.at(-1).bvState.panelLayouts.map.width >= beforeMapWidth, "resize keyboard affordance still works on the map panel");
});

test("every live panel collapses to its header bar, re-expands, and persists per video", async () => {
  const live = await createSession({ storedState: { videoKey: "youtube:real-match", enabled: true, seeded: false } });
  live.flushStorage();
  live.onMessage({ type: "SET_DENSITY", value: "full", requestId: "collapse-full-1" });
  let root = live.overlayRoot();
  for (const id of ["feed", "stats", "map", "controls"]) {
    const panel = root.querySelector(`[data-bso-panel="${id}"]`);
    assert.ok(panel, `${id} panel renders`);
    const collapse = panel.querySelector("[data-bso-panel-collapse]");
    assert.ok(collapse, `${id} exposes a header collapse affordance`);
    assert.equal(collapse.getAttribute("aria-expanded"), "true");
    assert.equal(panel.getAttribute("data-bso-panel-collapsed"), "false");
    assert.ok(panel.querySelector(".bv-panel-body"), `${id} starts expanded`);
  }

  // Collapse the stroke feed: only the header bar remains and it can reopen.
  root.querySelector('[data-bso-panel="feed"]').querySelector("[data-bso-panel-collapse]").dispatchEvent({ type: "click" });
  root = live.overlayRoot();
  let collapsedFeed = root.querySelector('[data-bso-panel="feed"]');
  assert.equal(collapsedFeed.getAttribute("data-bso-panel-collapsed"), "true");
  assert.equal(collapsedFeed.querySelector(".bv-panel-body"), null, "a collapsed panel shows only its header bar");
  assert.equal(collapsedFeed.querySelector("[data-bso-panel-resize-handle]"), null, "a collapsed panel has no resize surface");
  assert.ok(collapsedFeed.querySelector("[data-bso-panel-drag-handle]"), "the header stays the move surface while collapsed");
  assert.deepEqual(JSON.parse(JSON.stringify(live.storageWrites.at(-1).bvState.collapsedPanelsByVideo["youtube:real-match"])), { feed: true }, "collapse state is stored per video");

  // A rerender keeps the collapsed presentation.
  live.onMessage({ type: "SET_DENSITY", value: "balanced", requestId: "collapse-rerender-1" });
  root = live.overlayRoot();
  collapsedFeed = root.querySelector('[data-bso-panel="feed"]');
  assert.equal(collapsedFeed.getAttribute("data-bso-panel-collapsed"), "true", "collapse survives a panel rerender");

  // Evidence visibility is not live overlay furniture. It remains available
  // through the popup disclosure while the feed can independently expand.
  assert.equal(root.querySelector('[data-bso-panel="evidence"]'), null);
  root.querySelector('[data-bso-panel="feed"]').querySelector("[data-bso-panel-collapse]").dispatchEvent({ type: "click" });
  root = live.overlayRoot();
  const expandedFeed = root.querySelector('[data-bso-panel="feed"]');
  assert.equal(expandedFeed.getAttribute("data-bso-panel-collapsed"), "false");
  assert.ok(expandedFeed.querySelector(".bv-panel-body"), "re-expanding restores the panel body");
  assert.ok(expandedFeed.querySelector("[data-bso-panel-resize-handle]"), "re-expanding restores the resize surface");

  // The manual labeling panel is collapsible too.
  live.onMessage({ type: "OPEN_LABELING", requestId: "collapse-manual-1" });
  root = live.overlayRoot();
  const manual = root.querySelector('[data-bso-panel="manual"]');
  assert.ok(manual.querySelector("[data-bso-panel-collapse]"), "manual labeling collapses from its header");
  manual.querySelector("[data-bso-panel-collapse]").dispatchEvent({ type: "click" });
  root = live.overlayRoot();
  const collapsedManual = root.querySelector('[data-bso-panel="manual"]');
  assert.equal(collapsedManual.getAttribute("data-bso-panel-collapsed"), "true");
  assert.equal(collapsedManual.querySelector(".bv-panel-body"), null);
  collapsedManual.querySelector("[data-bso-panel-collapse]").dispatchEvent({ type: "click" });
  root = live.overlayRoot();
  assert.ok(root.querySelector('[data-bso-panel="manual"]').querySelector(".bv-panel-body"), "manual labeling re-expands");

  // A reload restores the per-video collapse state.
  const persisted = JSON.parse(JSON.stringify(live.storageWrites.at(-1).bvState));
  const reloaded = await createSession({ storedState: persisted });
  reloaded.flushStorage();
  root = reloaded.overlayRoot();
  assert.equal(root.querySelector('[data-bso-panel="evidence"]'), null, "the retired evidence panel never comes back after reload");
  assert.equal(root.querySelector('[data-bso-panel="feed"]').getAttribute("data-bso-panel-collapsed"), "false", "expanded panels stay expanded after reload");
});

test("evidence visibility remains a single popup control surface while content stays panel-free", async () => {
  const live = await createLiveEvidenceSession();
  live.publishRuntimeView(resultView(evidenceResult({ mediaTime: 12 })));
  let root = live.overlayRoot();
  assert.equal(root.querySelector('[data-bso-panel="evidence"]'), null, "the evidence visibility panel is not mounted");
  assert.equal(root.querySelector('[data-bso-overlay-shortcut="evidence"]'), null, "the old overlay shortcut is retired");

  const has = (selector) => Boolean(live.overlayRoot().querySelector(".bv-runtime-evidence").querySelector(selector));
  const setTracker = (tracker, value, requestId) => live.onMessage({ type: "SET_TRACKER", tracker, value, requestId });
  setTracker("body", false, "evidence-body-off");
  assert.equal(has(".bv-pose-keypoint"), false);
  live.publishRuntimeView(resultView(evidenceResult({ mediaTime: 12.1, keypointOffset: 0.01 })));
  assert.equal(has(".bv-pose-keypoint"), false, "pose visibility survives a result rerender");

  setTracker("players", true, "evidence-players-on");
  assert.equal(has(".bv-player-box"), true, "player boxes still respond to the retained visibility setting");
  setTracker("shuttle", false, "evidence-shuttle-off");
  assert.equal(has(".bv-shuttle-trajectory"), false);
  assert.equal(has(".bv-shuttle-point"), false);
  setTracker("racket", false, "evidence-racket-off");
  assert.equal(has(".bv-racket-signal"), false);

  live.onMessage({ type: "SET_COURT_LINES", videoKey: "youtube:real-match", value: false, requestId: "evidence-court-off" });
  assert.equal(live.overlayRoot().querySelector(".bv-calibration-court"), null, "court projection keeps its one retained visibility setting");
  root = live.overlayRoot();
  assert.equal(root.querySelector('[data-bso-evidence-control="players"]'), null, "evidence controls do not leak into the content overlay");
  assert.equal(live.storageWrites.at(-1).bvState.trackerSettingsByVideo["youtube:real-match"].body, false);
});

test("the calibrated court projection renders in the bright highlight and has exactly one per-video toggle", async () => {
  // The seed layer draws its corner polyline and preview lines in the bright
  // setup highlight while the user is clicking the four corners.
  const seeding = await createSession();
  seeding.flushStorage();
  seeding.onMessage({ type: "START_SEED", requestId: "lines-seed-1" });
  let layer = seeding.overlayRoot().querySelector("[data-bso-court-seeding]");
  layer.dispatchEvent({ type: "click", target: layer, clientX: 64, clientY: 324, defaultPrevented: false });
  layer.dispatchEvent({ type: "click", target: layer, clientX: 576, clientY: 324, defaultPrevented: false });
  layer = seeding.overlayRoot().querySelector("[data-bso-court-seeding]");
  const polyline = layer.querySelector(".bv-seed-drawing").querySelector("polyline");
  assert.ok(polyline, "the corner polyline renders during setup");
  assert.equal(polyline.getAttribute("stroke"), "var(--court-setup-line)", "the setup polyline uses the bright highlight");

  const session = await createLiveEvidenceSession();
  let root = session.overlayRoot();
  let court = root.querySelector(".bv-calibration-court");
  assert.ok(court, "the fitted court projection draws after setup");
  const drawnLines = court.querySelectorAll("[data-court-line-role]");
  assert.ok(drawnLines.length > 0, "the projection includes the official court lines");
  for (const line of drawnLines) {
    const stroke = line.getAttribute("stroke");
    assert.match(stroke, /^var\(--court-setup-(?:line|net)\)$/, "drawn court lines use the bright setup highlight");
  }

  // The one clearly labeled projection toggle lives in the popup disclosure,
  // while its message changes the content renderer without mounting a panel.
  const popup = await createPopupSession();
  let popupRoot = popup.app;
  assert.equal(popupRoot.querySelector("[data-bso-evidence-disclosure]").getAttribute("hidden") !== null, true);
  popupRoot.querySelector("[data-bso-evidence-disclosure-toggle]").dispatchEvent({ type: "click" });
  const projectionToggle = popup.app.querySelector("[data-bso-court-projection-toggle]").querySelector("button");
  assert.equal(projectionToggle.getAttribute("aria-checked"), "true");
  assert.ok(textOf(popup.app.querySelector("[data-bso-court-projection-toggle]")).includes("Court projection"));
  assert.equal(textOf(popup.app).includes("Court setup lines"), false, "the retired second toggle is gone");
  projectionToggle.dispatchEvent({ type: "click" });
  assert.equal(popup.sent.at(-1).message.type, "SET_COURT_LINES");

  session.onMessage({ type: "SET_COURT_LINES", videoKey: "youtube:real-match", value: false, requestId: "lines-content-off" });
  assert.equal(session.overlayRoot().querySelector(".bv-calibration-court"), null, "hiding the projection removes the court polygon");
  assert.equal(session.storageWrites.at(-1).bvState.courtLinesByVideo["youtube:real-match"], false, "the hide is stored per video");
  session.publishRuntimeView(resultView(evidenceResult({ mediaTime: 12.1 })));
  assert.equal(session.overlayRoot().querySelector(".bv-calibration-court"), null, "hidden projection stays hidden after a result rerender");

  // Reload restores the per-video hide.
  const lastState = session.storageWrites.slice().reverse().find((write) => write.bvState).bvState;
  const persisted = JSON.parse(JSON.stringify(lastState));
  const reloaded = await createSession({ storedState: persisted });
  reloaded.flushStorage();
  assert.equal(reloaded.overlayRoot().querySelector(".bv-calibration-court"), null, "the projection hide survives reload");
  reloaded.onMessage({ type: "SET_COURT_LINES", videoKey: "youtube:real-match", value: true, requestId: "lines-reenable" });
  assert.ok(reloaded.overlayRoot().querySelector(".bv-calibration-court"), "re-enabling restores the projection");
  assert.equal(reloaded.storageWrites.at(-1).bvState.courtLinesByVideo["youtube:real-match"], undefined, "showing again clears the stored hide");
});

test("native player control points stay reachable while panels stay interactive", async () => {
  const live = await createSession({ storedState: { videoKey: "youtube:real-match", enabled: true, seeded: false } });
  live.flushStorage();
  live.onMessage({ type: "SET_DENSITY", value: "full", requestId: "strip-points-full-1" });
  live.onMessage({ type: "OPEN_LABELING", requestId: "strip-points-manual-1" });
  const root = live.overlayRoot();
  const rects = root.querySelectorAll("[data-bso-panel-layout]").map((panel) => ({
    panel: panel.getAttribute("data-bso-panel"),
    left: parseFloat(panel.style.left), top: parseFloat(panel.style.top),
    width: parseFloat(panel.style.width), height: parseFloat(panel.style.height)
  }));
  assert.ok(rects.length >= 5, "full density plus the manual panel renders all remaining panel surfaces");
  // The native strip (pause, seek bar, volume, settings) must never sit under
  // any panel surface, including the tall manual panel on a small player.
  const viewportHeight = 360;
  const stripPoints = [
    { name: "play/pause", x: 30, y: viewportHeight - 24 },
    { name: "volume", x: 60, y: viewportHeight - 24 },
    { name: "seek start", x: 120, y: viewportHeight - 6 },
    { name: "seek middle", x: 320, y: viewportHeight - 6 },
    { name: "seek end", x: 600, y: viewportHeight - 6 },
    { name: "settings", x: 610, y: viewportHeight - 24 }
  ];
  for (const point of stripPoints) {
    for (const rect of rects) {
      const covers = point.x >= rect.left && point.x <= rect.left + rect.width && point.y >= rect.top && point.y <= rect.top + rect.height;
      assert.equal(covers, false, `${rect.panel} does not intercept ${point.name} at ${point.x},${point.y}`);
    }
  }
  const pointer = (node, type, x, y, id = 41, target = node) => node.dispatchEvent({
    type, target, pointerId: id, button: 0, clientX: x, clientY: y,
    preventDefault() { this.defaultPrevented = true; }, stopPropagation() { this.stopped = true; }
  });
  // Panels remain fully interactive: drag the feed header, resize the map, and
  // collapse the stats panel all still work with the overlay active.
  const feed = root.querySelector('[data-bso-panel="feed"]');
  const feedHeader = feed.querySelector("[data-bso-panel-drag-handle]");
  pointer(feedHeader, "pointerdown", 10, 10, 42);
  pointer(feedHeader, "pointermove", 90, 40, 42);
  pointer(feedHeader, "pointerup", 90, 40, 42);
  assert.ok(live.storageWrites.at(-1).bvState.panelLayoutsByVideo["youtube:real-match"].feed, "the feed header drag persists");
  const map = root.querySelector('[data-bso-panel="map"]');
  const mapResize = map.querySelector("[data-bso-panel-resize-handle]");
  mapResize.dispatchEvent({ type: "keydown", target: mapResize, key: "ArrowRight", preventDefault() {}, stopPropagation() {} });
  assert.ok(live.storageWrites.at(-1).bvState.panelLayouts.map.width > 0, "map resize keyboard affordance still works");
  const stats = root.querySelector('[data-bso-panel="stats"]');
  stats.querySelector("[data-bso-panel-collapse]").dispatchEvent({ type: "click" });
  assert.equal(live.overlayRoot().querySelector('[data-bso-panel="stats"]').getAttribute("data-bso-panel-collapsed"), "true", "collapse still works");
});

test("court setup keeps the player strip reachable and guides near corners above it", async () => {
  // The fake-DOM video (and host) is 640x360, so the near-corner guides would
  // land inside the 72px player strip; they must clamp above it.
  const live = await createSession();
  live.flushStorage();
  live.onMessage({ type: "START_SEED", requestId: "seed-guide-1" });
  const root = live.overlayRoot();
  const layer = root.querySelector("[data-bso-court-seeding]");
  assert.ok(layer, "the setup surface renders");
  const guide = layer.querySelector("[data-bso-seed-guide]");
  assert.ok(guide, "the current-corner guide marker renders");
  const stripTop = 360 - 72;
  const guideTop = Number.parseFloat(guide.style.top);
  assert.ok(guideTop > 0 && guideTop < 100, "the guide stays inside the video");
  assert.ok(guideTop / 100 * 360 + 13 <= stripTop, `the near-corner guide (${guideTop}%) stays above the player strip`);
  assert.ok(guideTop < 82, "the guide is clamped above the nominal 82% near-corner position on small players");
  // The seed card is a normal reserved panel: its default placement is bounded
  // and a drag toward the bottom clamps above the strip.
  const card = layer.querySelector("[data-bso-seed-card]");
  assert.ok(Number.parseFloat(card.style.top) + Number.parseFloat(card.style.height) <= stripTop + 1e-9, "the setup card stays above the strip");
  const header = card.querySelector("[data-bso-panel-drag-handle]");
  const pointer = (node, type, x, y, id = 51) => node.dispatchEvent({
    type, target: node, pointerId: id, button: 0, clientX: x, clientY: y,
    preventDefault() {}, stopPropagation() {}
  });
  pointer(header, "pointerdown", 20, 20, 52);
  pointer(header, "pointermove", 20, 500, 52);
  pointer(header, "pointerup", 20, 500, 52);
  assert.ok(Number.parseFloat(card.style.top) + Number.parseFloat(card.style.height) <= stripTop + 1e-9, "dragging the setup card cannot cover the player strip");
});

test("court seeding offers tappable floating corner labels and 1-4 keyboard placement on small players", async () => {
  // The 640x360 host puts the 72px strip reserve at y=288, so the nominal
  // 82% near-corner row is inside the native controls. The floating pill and
  // the number keys place each corner at its clamped marked spot instead,
  // while direct layer clicks stay available for precise placement.
  const live = await createSession();
  live.flushStorage();
  live.onMessage({ type: "START_SEED", requestId: "corner-pill-1" });
  const root = () => live.overlayRoot();
  const host = live.host();
  const pill = () => root().querySelector("[data-bso-seed-corner-button]");
  let layer = root().querySelector("[data-bso-court-seeding]");
  assert.equal(layer.getAttribute("data-bso-seed-click-policy"), "layer-only");
  assert.equal(pill().getAttribute("data-bso-seed-corner-button"), "0");
  assert.equal(pill().getAttribute("data-bso-seed-corner"), "near-left");
  assert.equal(pill().getAttribute("aria-label"), "Place the near left outer corner at the marked spot");
  assert.equal(pill().getAttribute("aria-keyshortcuts"), "1");
  assert.equal(textOf(pill()).trim(), "Near left outer corner");
  assert.ok(Math.abs(Number.parseFloat(pill().style.top) - 239) < 0.01, "the near-corner pill floats above the strip");
  assert.ok(Math.abs(Number.parseFloat(pill().style.left) - 140.8) < 0.01, "the pill is pinned to the corner column");
  const card = layer.querySelector("[data-bso-seed-card]");
  const tip = card.querySelector("[data-bso-seed-shortcuts]");
  assert.ok(tip, "the seed card explains the corner number keys");
  assert.equal(tip.querySelectorAll("kbd").length, 4);
  assert.match(textOf(tip), /near left/);
  assert.match(textOf(tip), /marked spot/);
  // Number keys yield to focused card controls and only the current corner's
  // key places a point.
  const undo = buttonWithText(card, "Undo");
  assert.equal(live.emitKey("1", { target: undo }), false, "focused card controls keep native keys");
  assert.equal(host.getAttribute("data-bso-seed-count"), "0");
  assert.equal(live.emitKey("2"), false, "an out-of-order corner key is inert");
  assert.equal(host.getAttribute("data-bso-seed-count"), "0");
  assert.equal(live.emitKey("1"), true, "the current corner's number key places it");
  assert.equal(host.getAttribute("data-bso-seed-count"), "1");
  const placed = live.storageWrites.at(-1).bvState.seedDraftPoints[0];
  assert.ok(Math.abs(placed.x - 0.22) < 1e-9);
  assert.ok(Math.abs(placed.y - (1 - (72 + 24) / 360)) < 1e-9, "the near corner lands at the clamped marked spot");
  // The floating button advances to the next corner and flips to the
  // right-anchored geometry; tapping it seeds like the number key.
  let nextPill = pill();
  assert.equal(nextPill.getAttribute("data-bso-seed-corner"), "near-right");
  assert.ok(Math.abs(Number.parseFloat(nextPill.style.right) - 140.8) < 0.01);
  nextPill.dispatchEvent({ type: "click", target: nextPill });
  assert.equal(host.getAttribute("data-bso-seed-count"), "2");
  // Far corners keep their nominal marked spot (already above the strip) and
  // complete the flow through the 3/4 keys from the accessibility report.
  const farRight = pill();
  assert.equal(farRight.getAttribute("data-bso-seed-corner"), "far-right");
  assert.ok(Math.abs(Number.parseFloat(farRight.style.right) - 236.8) < 0.01);
  assert.ok(Math.abs(Number.parseFloat(farRight.style.top) - 93.8) < 0.01);
  assert.equal(live.emitKey("3"), true);
  assert.equal(host.getAttribute("data-bso-seed-count"), "3");
  const farLeft = pill();
  assert.equal(farLeft.getAttribute("data-bso-seed-corner"), "far-left");
  assert.ok(Math.abs(Number.parseFloat(farLeft.style.left) - 236.8) < 0.01);
  assert.equal(live.emitKey("4"), true);
  assert.equal(host.getAttribute("data-bso-seed-count"), "4");
  layer = root().querySelector("[data-bso-court-seeding]");
  assert.equal(layer.getAttribute("data-bso-seed-lockable"), "true", "marked-spot placement fits the court");
  assert.equal(pill(), null, "the floating button retires once every corner is placed");
  assert.equal(layer.querySelector("[data-bso-seed-guide]"), null);
  assert.equal(layer.querySelector("[data-bso-seed-shortcuts]"), null, "the shortcut tip retires with the last step");
  // Undo restores the floating affordance for the corner that was removed.
  buttonWithText(root(), "Undo").dispatchEvent({ type: "click", target: buttonWithText(root(), "Undo") });
  assert.equal(pill().getAttribute("data-bso-seed-corner"), "far-left", "undo brings the corner pill back");
  // Direct layer clicks remain untouched by the floating pill.
  layer = root().querySelector("[data-bso-court-seeding]");
  layer.dispatchEvent({ type: "click", target: layer, clientX: 120, clientY: 60 });
  layer = root().querySelector("[data-bso-court-seeding]");
  assert.equal(host.getAttribute("data-bso-seed-count"), "4");
  assert.equal(layer.querySelector("[data-bso-seed-guide]"), null);
});

test("the corner pill's advertised digit fires while the pill itself is focused", async () => {
  // Tab focus lands on the floating corner pill (the first focusable node in
  // the seed layer), and the pill's aria-keyshortcuts and title promise its
  // own digit, so that key must place the corner even though the pill is a
  // focused button. Out-of-order digits and every other focused control stay
  // inert, keeping the yield contract intact.
  const live = await createSession();
  live.flushStorage();
  live.onMessage({ type: "START_SEED", requestId: "pill-key-1" });
  const root = () => live.overlayRoot();
  const host = live.host();
  const pill = () => root().querySelector("[data-bso-seed-corner-button]");
  assert.equal(pill().getAttribute("aria-keyshortcuts"), "1");
  assert.equal(live.emitKey("2", { target: pill() }), false, "an out-of-order digit is inert while the pill is focused");
  assert.equal(host.getAttribute("data-bso-seed-count"), "0");
  assert.equal(live.emitKey("1", { target: pill() }), true, "the pill's advertised digit fires while the pill is focused");
  assert.equal(host.getAttribute("data-bso-seed-count"), "1");
  const placed = live.storageWrites.at(-1).bvState.seedDraftPoints[0];
  assert.ok(Math.abs(placed.x - 0.22) < 1e-9);
  assert.ok(Math.abs(placed.y - (1 - (72 + 24) / 360)) < 1e-9, "the focused-pill digit seeds the clamped marked spot");
  // The advanced pill advertises and fires its own next digit the same way.
  assert.equal(pill().getAttribute("data-bso-seed-corner-button"), "1");
  assert.equal(live.emitKey("2", { target: pill() }), true, "the next pill's advertised digit fires while it is focused");
  assert.equal(host.getAttribute("data-bso-seed-count"), "2");
  // Digits still yield to a focused card control: the step-2 pill's own digit
  // stays inert while the card's Undo button has focus.
  const undo = buttonWithText(root().querySelector("[data-bso-seed-card]"), "Undo");
  assert.equal(live.emitKey("3", { target: undo }), false, "digits still yield to a focused card control");
  assert.equal(host.getAttribute("data-bso-seed-count"), "2");
});

test("the floating corner pill paints above the seed card on small players", async () => {
  // At the default layout on the 640x360 player the setup card is clamped
  // against the control-strip reserve, so its opaque box covers the pill's
  // marked-spot band; the pill needs the higher stacking level (a declared
  // z-index contract, pinned in seed-card.test.mjs) to stay visible there.
  const live = await createSession();
  live.flushStorage();
  live.onMessage({ type: "START_SEED", requestId: "pill-above-card-1" });
  const root = live.overlayRoot();
  const layer = root.querySelector("[data-bso-court-seeding]");
  const pill = layer.querySelector("[data-bso-seed-corner-button]");
  const card = layer.querySelector("[data-bso-seed-card]");
  assert.ok(pill && card, "setup renders the floating pill and the instruction card");
  const pillLeft = Number.parseFloat(pill.style.left);
  const pillTop = Number.parseFloat(pill.style.top);
  const cardLeft = Number.parseFloat(card.style.left);
  const cardTop = Number.parseFloat(card.style.top);
  const cardRight = cardLeft + Number.parseFloat(card.style.width);
  const cardBottom = cardTop + Number.parseFloat(card.style.height);
  // translateY(-100%) lifts the 40px pill body above its top anchor, so its
  // visual box is [pillTop - 40, pillTop]; that whole band lies inside the
  // rendered card box at the default placement.
  assert.ok(pillTop - 40 >= cardTop - 1e-9, "the pill's visual band starts inside the card");
  assert.ok(pillTop <= cardBottom + 1e-9, "the pill's visual band ends inside the card");
  assert.ok(pillLeft >= cardLeft - 1e-9 && pillLeft <= cardRight + 1e-9, "the pill's corner column crosses the card");
  // The pill is overlapped by the card but still receives the click that
  // seeds the corner at its marked spot.
  pill.dispatchEvent({ type: "click", target: pill });
  assert.equal(live.host().getAttribute("data-bso-seed-count"), "1");
  const placed = live.storageWrites.at(-1).bvState.seedDraftPoints[0];
  assert.ok(Math.abs(placed.y - (1 - (72 + 24) / 360)) < 1e-9, "the click seeds the corner at the clamped marked spot");
});

test("seed markers re-anchor on mid-seeding geometry changes", async () => {
  // The pill is pixel-anchored and the guide ring percentage-anchored at
  // render time, so a mid-seeding resize or fullscreen toggle must re-derive
  // both in place from the new host box: they never disagree with the marked
  // spot and never disappear below the player strip in the shrink direction.
  const live = await createSession();
  live.flushStorage();
  live.onMessage({ type: "START_SEED", requestId: "seed-resize-1" });
  const root = live.overlayRoot();
  const host = live.host();
  const layer = root.querySelector("[data-bso-court-seeding]");
  const guide = layer.querySelector("[data-bso-seed-guide]");
  const pill = layer.querySelector("[data-bso-seed-corner-button]");
  assert.ok(guide && pill, "setup renders the guide ring and the floating pill");
  assert.equal(host.getAttribute("data-bso-seed-count"), "0");
  const spotY = (height) => 1 - (72 + 24) / height;
  assert.ok(Math.abs(Number.parseFloat(guide.style.left) - 22) < 1e-9, "the ring keeps the near-left corner column");
  assert.ok(Math.abs(Number.parseFloat(guide.style.top) - spotY(360) * 100) < 1e-9, "the ring clamps above the 640x360 strip");
  assert.ok(Math.abs(Number.parseFloat(pill.style.top) - (spotY(360) * 360 - 25)) < 0.01, "the pill floats above the 640x360 strip");
  assert.ok(Math.abs(Number.parseFloat(pill.style.left) - 140.8) < 0.01, "the pill pins to the corner column");
  // Grow to a fullscreen-size player: the same nodes re-anchor to the new
  // box. At 1080p the nominal 82% near-corner row is already above the strip,
  // so the marked spot is unclamped and the pill follows it upward.
  live.video.rect = { left: 0, top: 0, width: 1920, height: 1080 };
  host.rect = live.video.rect;
  live.emitWindow("resize");
  assert.equal(root.querySelector("[data-bso-court-seeding]"), layer, "a geometry change does not rebuild the seed layer");
  assert.equal(layer.querySelector("[data-bso-seed-guide]"), guide, "the guide ring node is refreshed in place");
  assert.equal(layer.querySelector("[data-bso-seed-corner-button]"), pill, "the floating pill node is refreshed in place");
  assert.equal(host.getAttribute("data-bso-seed-count"), "0", "a geometry change does not place a corner");
  assert.ok(Math.abs(Number.parseFloat(guide.style.left) - 22) < 1e-9, "the ring keeps its corner column fullscreen");
  assert.ok(Math.abs(Number.parseFloat(guide.style.top) - 82) < 1e-9, "the ring re-anchors to the fullscreen box");
  assert.ok(Math.abs(Number.parseFloat(pill.style.top) - (0.82 * 1080 - 25)) < 0.01, "the pill re-anchors to the unclamped marked spot");
  assert.ok(Math.abs(Number.parseFloat(pill.style.left) - 422.4) < 0.01, "the pill keeps its pinned column fullscreen");
  assert.ok(Number.parseFloat(pill.style.top) <= 1080 - 72, "the pill stays clear of the fullscreen strip");
  // The refreshed pill places the corner at the freshly recomputed fullscreen
  // marked spot, not at the stale small-player position it used to show.
  pill.dispatchEvent({ type: "click", target: pill });
  assert.equal(host.getAttribute("data-bso-seed-count"), "1");
  const placedFullscreen = live.storageWrites.at(-1).bvState.seedDraftPoints[0];
  assert.ok(Math.abs(placedFullscreen.x - 0.22) < 1e-9);
  assert.ok(Math.abs(placedFullscreen.y - 0.82) < 1e-9, "the pill click seeds the freshly recomputed marked spot");
  const nextGuide = root.querySelector("[data-bso-seed-guide]");
  const nextPill = root.querySelector("[data-bso-seed-corner-button]");
  assert.equal(nextPill.getAttribute("data-bso-seed-corner"), "near-right", "the flow advances to the next corner");
  // Shrink back to the small player: the markers re-anchor inside the
  // strip-free area instead of staying clipped below it or off-host.
  live.video.rect = { left: 0, top: 0, width: 640, height: 360 };
  host.rect = live.video.rect;
  live.emitWindow("resize");
  assert.equal(root.querySelector("[data-bso-court-seeding]")
    .querySelector("[data-bso-seed-guide]"), nextGuide, "the shrink refreshes the ring in place");
  assert.equal(root.querySelector("[data-bso-court-seeding]")
    .querySelector("[data-bso-seed-corner-button]"), nextPill, "the shrink refreshes the pill in place");
  assert.ok(Math.abs(Number.parseFloat(nextGuide.style.left) - 78) < 1e-9);
  assert.ok(Math.abs(Number.parseFloat(nextGuide.style.top) - spotY(360) * 100) < 1e-9, "the ring re-clamps on the shrink back");
  assert.ok(Math.abs(Number.parseFloat(nextPill.style.top) - 239) < 0.01, "the pill re-anchors on the shrink back");
  assert.ok(Math.abs(Number.parseFloat(nextPill.style.right) - 140.8) < 0.01, "the right corner pill re-pins its column");
  const pillTop = Number.parseFloat(nextPill.style.top);
  assert.ok(pillTop - 40 >= 0 && pillTop <= 360 - 72, "the pill visual band stays inside the strip-free area");
  nextPill.dispatchEvent({ type: "click", target: nextPill });
  assert.equal(host.getAttribute("data-bso-seed-count"), "2");
  const placedSmall = live.storageWrites.at(-1).bvState.seedDraftPoints[1];
  assert.ok(Math.abs(placedSmall.x - 0.78) < 1e-9);
  assert.ok(Math.abs(placedSmall.y - spotY(360)) < 1e-9, "the shrunk pill seeds the re-clamped marked spot");
});

test("collapse and close are visually distinct header affordances on every panel", async () => {
  const live = await createSession({ storedState: { videoKey: "youtube:real-match", enabled: true, seeded: false } });
  live.flushStorage();
  live.onMessage({ type: "SET_DENSITY", value: "full", requestId: "afford-full-1" });
  const root = live.overlayRoot();
  for (const id of ["feed", "stats", "map", "controls"]) {
    const panel = root.querySelector(`[data-bso-panel="${id}"]`);
    const collapse = panel.querySelector("[data-bso-panel-collapse]");
    const close = panel.querySelectorAll("button").find((button) => String(button.getAttribute("aria-label") || "").indexOf("Hide ") === 0);
    assert.ok(collapse, `${id} exposes a collapse affordance`);
    // The live controls panel only collapses; every hideable panel also has a
    // distinct close action that is never the collapse toggle.
    if (id === "controls") {
      assert.equal(close, undefined, "the controls panel has no separate close action");
      continue;
    }
    assert.ok(close, `${id} exposes a close affordance`);
    assert.match(collapse.getAttribute("aria-label"), /^(Collapse|Expand) /, `${id} collapse label is explicit`);
    assert.notEqual(collapse.getAttribute("aria-label"), close.getAttribute("aria-label"), `${id} collapse and close labels differ`);
    assert.equal(collapse.getAttribute("aria-expanded"), "true");
    assert.notEqual(collapse.getAttribute("data-bso-panel-collapse"), null);
    assert.equal(close.getAttribute("data-bso-panel-collapse"), null, "the close button is not the collapse toggle");
  }
  live.onMessage({ type: "OPEN_LABELING", requestId: "afford-manual-1" });
  const manual = live.overlayRoot().querySelector('[data-bso-panel="manual"]');
  assert.ok(manual.querySelector("[data-bso-panel-collapse]"), "manual labeling collapses from its header");
  assert.ok(manual.querySelector('[aria-label="Close manual labeling"]'), "manual labeling closes with an explicit close action");
});

test("the stroke feed renders every manual and runtime stroke in a scrollable list", async () => {
  const live = await createSession({ storedState: { videoKey: "youtube:real-match", enabled: true, seeded: false } });
  live.flushStorage();
  live.onMessage({ type: "SET_PANELS", panels: { feed: true }, requestId: "feed-all-panel" });
  live.onMessage({ type: "OPEN_LABELING", requestId: "feed-all-open" });
  let root = live.overlayRoot();
  function setTime(seconds) { live.video.currentTime = seconds; live.video.dispatchEvent({ type: "timeupdate", target: live.video }); }
  const shots = ["Serve", "Clear", "Drop", "Smash", "Lift", "Net Shot", "Drive", "Push", "Block", "Half Smash", "Net Kill", "Serve"];
  shots.forEach((shot, index) => {
    setTime(20 + index);
    buttonWithText(root, "Start").dispatchEvent({ type: "click" });
    setTime(20.5 + index);
    buttonWithText(root, "End").dispatchEvent({ type: "click" });
    root = live.overlayRoot();
    root.querySelector(`[data-bso-shot="${shot}"]`).dispatchEvent({ type: "click" });
    root = live.overlayRoot();
    root.querySelector("[data-bso-label-save]").dispatchEvent({ type: "click" });
    root = live.overlayRoot();
  });
  const feed = root.querySelector('[data-bso-panel="feed"]');
  const feedRows = feed.querySelectorAll('[data-bso-label-source="manual"]');
  assert.equal(feedRows.length, 12, "all twelve saved labels appear in the live feed (no silent 7-shot cap)");
  assert.equal(feed.querySelector(".bv-feed").children.length, 12, "the feed list container holds every row");
  const savedList = root.querySelector(".bv-manual-saved").querySelector(".bv-feed");
  assert.equal(savedList.querySelectorAll('[data-bso-label-source="manual"]').length, 12, "the manual panel lists every saved label in its scrollable feed");
  assert.equal(live.storageWrites.at(-1).bvState.manualLabelsByVideo["youtube:real-match"].length, 12);
});

test("popup shows the real tab video identity and keeps the fixture as a labeled fallback", async () => {
  const realTitle = "2026 All England — Men's Singles Final";
  const popup = await createPopupSession({
    tabTitle: realTitle + " - YouTube",
    videoInfo: { url: "https://www.youtube.com/watch?v=real-match", title: realTitle, channel: "Court Side Archive", duration: "1:12:40" }
  });
  assert.ok(textOf(popup.app).includes(realTitle), "the detected block shows the real tab title");
  assert.ok(textOf(popup.app).includes("Court Side Archive · 1:12:40"), "the detected block shows the real channel and duration");
  assert.equal(textOf(popup.app).includes("fixture preview"), false, "a real tab never shows the fixture fallback");
  assert.equal(textOf(popup.app).includes("Men's Singles Final — full match"), false, "the fixture title is not shown for a real tab");

  // Without a watch page the fixture block is clearly labeled as a preview.
  const other = await createPopupSession({ tabUrl: "https://example.com/", tabTitle: "Example", videoInfo: null });
  assert.ok(textOf(other.app).includes("fixture preview"), "the fallback fixture is labeled");
  assert.ok(textOf(other.app).includes("Court Side Archive"), "the fixture channel identifies the preview source");
  assert.equal(textOf(other.app).includes("Detecting video"), false);
});

test("the negative case never claims a badminton match for a confirmed non-badminton video", async () => {
  const basketballTitle = "UP vs UST | FULL GAME HIGHLIGHTS | UAAP SEASON 89 MEN'S BASKETBALL";
  const popup = await createPopupSession({
    tabTitle: basketballTitle + " - YouTube",
    videoInfo: { url: "https://www.youtube.com/watch?v=real-match", title: basketballTitle, badmintonDetected: false }
  });
  assert.ok(textOf(popup.app).includes("sport unconfirmed"), "the negative signal is shown as its own badge");
  assert.equal(textOf(popup.app).includes("badminton detected"), false, "the positive badge never appears for a confirmed non-badminton video");
  assert.equal(textOf(popup.app).includes("Badminton match found"), false, "the status line never claims a badminton match once the sport signal is confirmed negative");
  assert.ok(textOf(popup.app).includes("YouTube video found"), "the status line stays honest: a real watch page, unconfirmed as badminton");
});

test("popup ignores badminton metadata left over from a previous video navigation", async () => {
  const basketballUrl = "https://www.youtube.com/watch?v=basketball-match";
  const popup = await createPopupSession({
    tabUrl: basketballUrl,
    tabTitle: "Basketball highlights - YouTube",
    videoInfo: {
      url: "https://www.youtube.com/watch?v=badminton-match",
      title: "Badminton final",
      badmintonDetected: true
    }
  });
  assert.equal(popup.app.getAttribute("data-bso-badminton-detected"), "unknown");
  assert.equal(textOf(popup.app).includes("badminton detected"), false);
  assert.equal(textOf(popup.app).includes("Badminton match found"), false);
  assert.ok(textOf(popup.app).includes("YouTube video found"));
});

test("popup rechecks the active tab before applying metadata after hydration", async () => {
  const firstUrl = "https://www.youtube.com/watch?v=badminton-match";
  const currentUrl = "https://www.youtube.com/watch?v=basketball-match";
  const popup = await createPopupSession({
    deferStorage: true,
    tabSnapshots: [
      { url: firstUrl, title: "Badminton final - YouTube" },
      { url: currentUrl, title: "Basketball highlights - YouTube" }
    ],
    videoInfo: { url: firstUrl, title: "Badminton final", badmintonDetected: true }
  });
  assert.equal(popup.app.getAttribute("data-bso-badminton-detected"), "unknown");
  popup.flushStorage();
  assert.equal(popup.app.getAttribute("data-bso-badminton-detected"), "unknown");
  assert.equal(textOf(popup.app).includes("badminton detected"), false);
  assert.equal(textOf(popup.app).includes("Badminton match found"), false);
  assert.ok(textOf(popup.app).includes("YouTube video found"));
});

test("S and E keyboard shortcuts and the Start/End controls both capture the live video clock", async () => {
  const live = await createSession({ storedState: { videoKey: "youtube:real-match", enabled: true, seeded: false } });
  live.flushStorage();
  live.onMessage({ type: "OPEN_LABELING", requestId: "keyboard-shortcut-test" });
  let root = live.overlayRoot();
  assert.ok(root.querySelector(".bv-label-panel"), "manual labeling panel is open");

  // Playback advances the media clock between timeupdate callbacks, so the
  // cached mediaTime (seeded at 12s on attach) is stale at capture time.
  live.video.currentTime = 47;
  assert.equal(live.emitKey("s"), true, "the S shortcut is handled by the registered keydown listener");
  root = live.overlayRoot();
  assert.ok(root.querySelector("[data-bso-label-window]").textContent.includes("00:47.000"), `S captures the live clock: ${root.querySelector("[data-bso-label-window]").textContent}`);

  live.video.currentTime = 63.5;
  assert.equal(live.emitKey("e"), true, "the E shortcut is handled by the registered keydown listener");
  root = live.overlayRoot();
  assert.ok(root.querySelector("[data-bso-label-window]").textContent.includes("01:03.500"), `E captures the live clock: ${root.querySelector("[data-bso-label-window]").textContent}`);

  live.emitKey("4");
  live.emitKey("Enter");
  const saved = live.storageWrites.at(-1).bvState.manualLabelsByVideo["youtube:real-match"].at(-1);
  assert.equal(saved.shot, "Smash");
  assert.equal(saved.startSec, 47);
  assert.equal(saved.endSec, 63.5);

  // The equivalent Start/End controls share the same boundary.
  live.onMessage({ type: "OPEN_LABELING", requestId: "start-end-control-test" });
  root = live.overlayRoot();
  live.video.currentTime = 81;
  buttonWithText(root, "Start").dispatchEvent({ type: "click" });
  live.video.currentTime = 95.25;
  root = live.overlayRoot();
  buttonWithText(root, "End").dispatchEvent({ type: "click" });
  root = live.overlayRoot();
  const controlWindow = root.querySelector("[data-bso-label-window]").textContent;
  assert.ok(controlWindow.includes("01:21.000"), `Start captures the live clock: ${controlWindow}`);
  assert.ok(controlWindow.includes("01:35.250"), `End captures the live clock: ${controlWindow}`);
});

test("the settings panel mounts without inference and renders version, note, and links", async () => {
  const session = await createSession();
  session.flushStorage();
  assert.equal(session.overlayRoot().querySelector('[data-bso-panel="settings"]'), null, "settings starts closed");
  session.onMessage({ type: "SET_PANELS", panels: { settings: true }, requestId: "settings-open-1" });
  const root = session.overlayRoot();
  const panel = root.querySelector('[data-bso-panel="settings"]');
  assert.ok(panel, "the settings panel mounts while inference is off (About content needs no runtime)");
  assert.equal(session.runtimeStarts, 0, "opening settings never starts the analyzer runtime");
  assert.equal(root.querySelector('[data-bso-panel="feed"]'), null, "no other panel mounts with it");
  assert.ok(panel.querySelector(".bv-settings-about"), "the About block renders");
  assert.ok(panel.querySelector(".bv-settings-row"), "the version row renders");
  const version = panel.querySelector("[data-bso-extension-version]");
  assert.equal(version.getAttribute("data-bso-extension-version"), "0.1.0", "the version comes from the extension manifest");
  assert.equal(textOf(version), "0.1.0");
  assert.match(textOf(panel), /Local-first analysis\./);
  const link = panel.querySelector(".bv-settings-links").querySelectorAll("a")[0];
  assert.ok(link, "the About link list renders");
  assert.equal(link.getAttribute("href"), "https://github.com/Jin-HoMLee/badminton-vision");
  assert.equal(link.getAttribute("rel"), "noreferrer");
  assert.equal(link.getAttribute("target"), "_blank");
  assert.match(textOf(link), /Project source & licenses/);

  // The panel is standard movable furniture with collapse and close affordances.
  assert.ok(panel.querySelector("[data-bso-panel-drag-handle]"), "settings has a header drag surface");
  assert.ok(panel.querySelector("[data-bso-panel-resize-handle]"), "settings has a resize affordance");
  const collapse = panel.querySelector("[data-bso-panel-collapse]");
  assert.ok(collapse, "settings collapses from its header");
  assert.equal(collapse.getAttribute("aria-expanded"), "true");
  assert.equal(panel.getAttribute("data-bso-panel-collapsed"), "false");

  // Close (x) is the distinct hide action and persists per video.
  const close = panel.querySelector('[aria-label="Hide settings"]');
  assert.ok(close, "settings has an explicit close action");
  close.dispatchEvent({ type: "click" });
  assert.equal(session.overlayRoot().querySelector('[data-bso-panel="settings"]'), null, "closing removes the panel");
  assert.equal(session.storageWrites.at(-1).bvState.panelsByVideo["youtube:real-match"].settings, false, "the hide is stored for this video");
});

test("developer rally widget edits, zooms, scrolls, adds, removes, and seeks only via the playhead", async () => {
  const review = {
    schema: "badminton-vision.rally-review",
    version: 1,
    source: {
      id: "declared-bwf-source",
      label: "Declared BWF match",
      videoKey: "youtube:real-match",
      videoUrl: "https://www.youtube.com/watch?v=real-match",
      reviewWindow: { startSec: 0, endSec: 60 }
    },
    intervals: [{
      id: "declared-bwf-source:rally-001",
      sourceId: "declared-bwf-source",
      original: { startSec: 10, endSec: 20 },
      corrected: null,
      action: "unresolved",
      comment: "",
      verifier: "",
      verifiedAt: ""
    }],
    controls: []
  };
  const stored = {
    videoKey: "youtube:real-match",
    settings: { rallyLabelerEnabled: true },
    rallyReviewsByVideo: { "youtube:real-match": review }
  };
  const session = await createSession({ storedState: stored });
  session.flushStorage();
  let root = session.overlayRoot();
  let panel = root.querySelector('[data-bso-panel="rallyLabeler"]');
  assert.ok(panel, "the developer opt-in mounts the widget without inference");
  assert.equal(session.runtimeStarts, 0);
  assert.equal(panel.querySelectorAll(".bv-rally-interval").length, 1, "one proposed rally renders as one interval bar");
  assert.equal(panel.querySelectorAll(".bv-rally-edge").length, 2, "the bar's contained left/right edge zones are the only boundary affordances");
  assert.equal(Boolean(panel.querySelector("[data-bso-rally-undo]").disabled), true, "Undo starts disabled with no edit history");
  assert.equal(Boolean(panel.querySelector("[data-bso-rally-redo]").disabled), true, "Redo starts disabled with no edit history");
  assert.equal(panel.querySelector("[data-bso-rally-lane-count]").getAttribute("data-bso-rally-lane-count"), "1", "non-overlapping rallies share one horizontal lane");
  assert.equal(panel.querySelector(".bv-panel-body").style.pointerEvents, "auto", "every visible rally-panel pixel captures clicks so they never reach YouTube");
  assert.equal(panel.querySelector("[data-bso-rally-scroll]").style.pointerEvents, "auto", "the timeline remains an interactive surface under the cursor");
  assert.ok(panel.querySelector(".bv-callout"), "the developer playback help callout is part of the panel hit surface");
  const dismissHelp = panel.querySelector('[aria-label="Dismiss"]');
  assert.ok(dismissHelp, "developer playback help has a visible dismiss control");
  dismissHelp.dispatchEvent({ type: "click", target: dismissHelp });
  await new Promise((resolve) => setTimeout(resolve, 0));
  panel = session.overlayRoot().querySelector('[data-bso-panel="rallyLabeler"]');
  assert.ok(panel.querySelector("[data-bso-rally-show-help]"), "dismissed playback help can be restored");
  panel.querySelector("[data-bso-rally-show-help]").dispatchEvent({ type: "click", target: panel.querySelector("[data-bso-rally-show-help]") });
  await new Promise((resolve) => setTimeout(resolve, 0));
  panel = session.overlayRoot().querySelector('[data-bso-panel="rallyLabeler"]');
  assert.ok(panel.querySelector("[data-bso-rally-playback-help]"), "playback help can be restored without losing the widget");
  const timelineToolbar = panel.querySelector(".bv-rally-timeline-toolbar");
  assert.ok(timelineToolbar, "timeline actions share one compact toolbar directly above the timeline");
  assert.ok(timelineToolbar.querySelector("[data-bso-rally-undo]") && timelineToolbar.querySelector("[data-bso-rally-redo]"));
  assert.ok(timelineToolbar.querySelector("[data-bso-rally-set-start]") && timelineToolbar.querySelector("[data-bso-rally-set-end]"));
  assert.equal(timelineToolbar.querySelector("[data-bso-rally-pan-left]").disabled, true, "fit-width earlier pan is disabled");
  assert.equal(timelineToolbar.querySelector("[data-bso-rally-pan-right]").disabled, true, "fit-width later pan is disabled");
  assert.notEqual(timelineToolbar.querySelector("[data-bso-rally-pan-left]").getAttribute("aria-label"), timelineToolbar.querySelector("[data-bso-rally-set-start]").getAttribute("aria-label"), "navigation and edge controls have distinct accessible semantics");
  assert.equal(timelineToolbar.querySelector("[data-bso-rally-pan-left]").querySelector("[data-bso-icon]").getAttribute("data-bso-icon"), "pan-left");
  assert.equal(timelineToolbar.querySelector("[data-bso-rally-set-start]").querySelector("[data-bso-icon]").getAttribute("data-bso-icon"), "interval-start");
  assert.equal(panel.querySelectorAll("[data-bso-rally-exact]").length, 0, "the duplicate top-right current range is removed");
  assert.equal(panel.querySelectorAll(".bv-rally-comparison").length, 0, "unchanged original proposals do not repeat the current range");
  assert.ok(panel.querySelector(".bv-rally-interval"), "interval bars are present as foreground hit targets");
  const rallyBody = panel.querySelector(".bv-panel-body");
  assert.equal(rallyBody.children[rallyBody.children.length - 1], rallyBody.querySelector("[data-bso-rally-playback-help]"), "playback help sits after the primary review content");
  rallyBody.scrollTop = 140;
  rallyBody.dispatchEvent({ type: "scroll", target: rallyBody });
  panel.querySelector("[data-bso-rally-interval]").dispatchEvent({ type: "click", target: panel.querySelector("[data-bso-rally-interval]") });
  await new Promise((resolve) => setTimeout(resolve, 0));
  panel = session.overlayRoot().querySelector('[data-bso-panel="rallyLabeler"]');
  assert.equal(panel.querySelector(".bv-panel-body").scrollTop, 140, "button/selection rerenders keep the panel scrolled where the reviewer left it");
  assert.equal(panel.querySelector("[data-bso-rally-complete]").getAttribute("data-bso-rally-complete"), "false");

  // Native media time drives the playhead; playhead/timeline/bar seeks may
  // assign currentTime. Pause/mute/rate stay untouched.
  session.video.currentTime = 18.25;
  session.video.dispatchEvent({ type: "timeupdate", target: session.video });
  let playhead = panel.querySelector("[data-bso-rally-playhead]");
  assert.equal(playhead.getAttribute("data-bso-media-seconds"), "18.25");
  assert.equal(panel.querySelector("[data-bso-rally-clock]").textContent, "0:18.250");
  const playback = { paused: session.video.paused, muted: session.video.muted, rate: session.video.playbackRate, src: session.video.src };

  let bar = panel.querySelector("[data-bso-rally-interval]");
  session.video.currentTime = 18.25;
  let bodyStopped = false;
  let bodyPointer = { type: "pointerdown", target: bar, button: 0, clientX: 560, stopPropagation() { bodyStopped = true; } };
  bar.dispatchEvent(bodyPointer);
  assert.equal(bodyStopped, true, "bar body stops the generic timeline seek surface");
  assert.equal(session.video.currentTime, 18.25, "bar-body pointerdown does not seek to the pointer position");
  bar.dispatchEvent({ type: "click", target: bar, stopPropagation() {} });
  assert.equal(session.video.currentTime, 10, "clicking a labeled time bar seeks the player to that bar's start");
  await new Promise((resolve) => setTimeout(resolve, 0));
  panel = session.overlayRoot().querySelector('[data-bso-panel="rallyLabeler"]');
  session.video.dispatchEvent({ type: "timeupdate", target: session.video });
  assert.equal(panel.querySelector("[data-bso-rally-playhead]").getAttribute("data-bso-media-seconds"), "10");
  assert.equal(session.storageWrites.at(-1).bvState.rallyReviewsByVideo["youtube:real-match"].intervals[0].action, "unresolved", "selecting a bar does not mark it corrected");
  assert.match(panel.querySelector("[data-bso-rally-interval]").className, /unresolved/);
  assert.match(panel.querySelector("[data-bso-rally-interval]").className, /selected/);
  assert.match(panel.querySelector("[data-bso-rally-editor]").querySelector(".bv-badge").className, /warn/, "editor badge matches pending timeline color");
  const reviewActions = panel.querySelector("[data-bso-rally-editor]").querySelector(".bv-rally-editor-actions").querySelectorAll("button");
  assert.match(reviewActions[0].className, /bv-rally-action approve/, "Approve proposal uses the approved subordinate cue");
  assert.match(reviewActions[1].className, /bv-rally-action correction/, "Save correction uses the corrected subordinate cue");
  assert.match(reviewActions[2].className, /bv-rally-action removal/, "Remove false positive uses the removed subordinate cue");
  assert.doesNotMatch(reviewActions[0].className, /primary/, "approval does not borrow priority treatment");
  assert.match(reviewActions[1].className, /primary/, "save correction remains the single primary action");
  assert.doesNotMatch(reviewActions[2].className, /primary/, "removal does not borrow priority treatment");
  assert.equal(reviewActions[0].querySelector("[data-bso-icon]").getAttribute("data-bso-icon"), "check", "approval retains a non-color cue");
  assert.equal(reviewActions[1].querySelector("[data-bso-icon]").getAttribute("data-bso-icon"), "pencil", "correction retains a non-color cue");
  assert.equal(reviewActions[2].querySelector("[data-bso-icon]").getAttribute("data-bso-icon"), "x", "removal retains a non-color cue");
  buttonWithText(panel, "Save correction").dispatchEvent({ type: "click" });
  assert.match(textOf(panel.querySelector("[data-bso-rally-editor-error]")), /Fill in comment/, "correction validation identifies the required comment");

  buttonWithText(panel, "Zoom in").dispatchEvent({ type: "click" });
  panel = session.overlayRoot().querySelector('[data-bso-panel="rallyLabeler"]');
  assert.equal(panel.querySelector(".bv-rally-timeline-track").style.width, "200%");
  const scroller = panel.querySelector("[data-bso-rally-scroll]");
  assert.equal(Boolean(panel.querySelector("[data-bso-rally-pan-right]").disabled), false, "zoom exposes a useful later pan");
  const mediaBeforePan = session.video.currentTime;
  buttonWithText(panel, "Pan later").dispatchEvent({ type: "click" });
  assert.ok(scroller.scrollLeft > 0, "the explicit pan action advances the horizontal viewport");
  assert.equal(session.video.currentTime, mediaBeforePan, "panning does not seek the video");
  buttonWithText(panel, "Pan later").dispatchEvent({ type: "click" });
  assert.equal(panel.querySelector("[data-bso-rally-pan-right]").disabled, true, "the later pan disables at the right boundary");
  assert.equal(Boolean(panel.querySelector("[data-bso-rally-pan-left]").disabled), false, "the earlier pan enables away from the left boundary");
  buttonWithText(panel, "Pan earlier").dispatchEvent({ type: "click" });
  buttonWithText(panel, "Pan earlier").dispatchEvent({ type: "click" });
  assert.equal(panel.querySelector("[data-bso-rally-pan-left]").disabled, true, "the earlier pan disables at the left boundary");
  assert.ok(panel.querySelector(".bv-rally-interval").className.includes("selected"), "panning preserves interval selection");

  // Body is click-to-seek only. Edge hit zones alone resize. A body pointer
  // drag must not start a move or mark a correction.
  bar = panel.querySelector("[data-bso-rally-interval]");
  const writesBeforeBodyDrag = session.storageWrites.length;
  bar.dispatchEvent({ type: "pointerdown", target: bar, pointerId: 6, button: 0, clientX: 100, currentTarget: bar });
  session.emitWindow("pointermove", { pointerId: 6, clientX: 140 });
  session.emitWindow("pointerup", { pointerId: 6, clientX: 140 });
  assert.equal(session.storageWrites.length, writesBeforeBodyDrag, "bar body drag does not move or persist the interval");
  assert.equal(session.storageWrites.at(-1).bvState.rallyReviewsByVideo["youtube:real-match"].intervals[0].action, "unresolved");

  panel = session.overlayRoot().querySelector('[data-bso-panel="rallyLabeler"]');
  let startEdge = panel.querySelectorAll(".bv-rally-edge").find((edge) => edge.className.includes("start"));
  const writesBeforeSecondaryPointer = session.storageWrites.length;
  startEdge.dispatchEvent({ type: "pointerdown", target: startEdge, pointerId: 7, button: 2, clientX: 100, currentTarget: startEdge });
  session.emitWindow("pointermove", { pointerId: 7, clientX: 140 });
  session.emitWindow("pointerup", { pointerId: 7, clientX: 140 });
  assert.equal(startEdge.capturedPointerId, null, "a non-primary pointer cannot start an edge gesture");
  assert.equal(session.storageWrites.length, writesBeforeSecondaryPointer, "a non-primary pointer cannot persist a rally edit");
  startEdge.dispatchEvent({ type: "pointerdown", target: startEdge, pointerId: 8, clientX: 100, currentTarget: startEdge });
  session.emitWindow("pointermove", { pointerId: 8, clientX: 140 });
  assert.equal(startEdge.capturedPointerId, 8, "the start edge captures its active pointer");
  session.onMessage({ type: "SET_PANELS", panels: { settings: true }, requestId: "rally-structural-rerender" });
  assert.equal(startEdge.releasedPointerId, 8, "a structural rerender releases the retired rally pointer capture");
  panel = session.overlayRoot().querySelector('[data-bso-panel="rallyLabeler"]');
  assert.match(panel.querySelector("[data-bso-rally-interval]").getAttribute("aria-label"), /0:10\.000 to 0:20\.000/, "cancelling a drag restores the persisted bounds");
  const writesAfterRerender = session.storageWrites.length;
  session.emitWindow("pointermove", { pointerId: 8, clientX: 140 });
  session.emitWindow("pointerup", { pointerId: 8, clientX: 140 });
  assert.equal(session.storageWrites.length, writesAfterRerender, "a retired rally gesture cannot persist a stale edit");
  panel = session.overlayRoot().querySelector('[data-bso-panel="rallyLabeler"]');
  startEdge = panel.querySelectorAll(".bv-rally-edge").find((edge) => edge.className.includes("start"));
  startEdge.dispatchEvent({ type: "pointerdown", target: startEdge, pointerId: 9, clientX: 100, currentTarget: startEdge });
  session.emitWindow("pointermove", { pointerId: 9, clientX: 140 });
  session.emitWindow("pointerup", { pointerId: 9, clientX: 140 });
  panel = session.overlayRoot().querySelector('[data-bso-panel="rallyLabeler"]');
  let endEdge = panel.querySelectorAll(".bv-rally-edge").find((edge) => edge.className.includes("end"));
  endEdge.dispatchEvent({ type: "keydown", target: endEdge, key: "ArrowRight", shiftKey: false });
  panel = session.overlayRoot().querySelector('[data-bso-panel="rallyLabeler"]');
  assert.match(panel.querySelector("[data-bso-rally-editor]").querySelector(".bv-badge").className, /correction/, "editor badge matches corrected timeline color");
  const startInput = panel.querySelector("[data-bso-rally-start-input]");
  startInput.value = "0:12.345";
  startInput.dispatchEvent({ type: "change", target: startInput });
  let savedReview = session.storageWrites.at(-1).bvState.rallyReviewsByVideo["youtube:real-match"];
  assert.equal(savedReview.intervals[0].original.startSec, 10, "the original proposed edge is immutable");
  assert.equal(savedReview.intervals[0].corrected.startSec, 12.345);
  assert.ok(savedReview.intervals[0].corrected.startSec < savedReview.intervals[0].corrected.endSec);
  panel = session.overlayRoot().querySelector('[data-bso-panel="rallyLabeler"]');
  assert.equal(panel.querySelectorAll(".bv-rally-comparison").length, 1, "a changed interval shows one compact original-proposal comparison");

  panel = session.overlayRoot().querySelector('[data-bso-panel="rallyLabeler"]');
  let editor = panel.querySelector("[data-bso-rally-editor]");
  assert.equal(editor.querySelector("[data-bso-rally-start-input]").getAttribute("type"), "text", "start accepts human clock strings");
  session.video.currentTime = 14.5;
  session.video.dispatchEvent({ type: "timeupdate", target: session.video });
  buttonWithText(panel, "Set end").dispatchEvent({ type: "click" });
  savedReview = session.storageWrites.at(-1).bvState.rallyReviewsByVideo["youtube:real-match"];
  assert.equal(savedReview.intervals[0].corrected.endSec, 14.5, "set end copies the blue playhead time");
  panel = session.overlayRoot().querySelector('[data-bso-panel="rallyLabeler"]');
  editor = panel.querySelector("[data-bso-rally-editor]");
  buttonWithText(panel, "Set start").dispatchEvent({ type: "click" });
  savedReview = session.storageWrites.at(-1).bvState.rallyReviewsByVideo["youtube:real-match"];
  assert.ok(savedReview.intervals[0].corrected.startSec < savedReview.intervals[0].corrected.endSec, "set start clamps before end");

  panel = session.overlayRoot().querySelector('[data-bso-panel="rallyLabeler"]');
  playhead = panel.querySelector("[data-bso-rally-playhead]");
  const scrollerBox = { left: 0, width: 600 };
  panel.querySelector("[data-bso-rally-scroll]").getBoundingClientRect = () => scrollerBox;
  panel.querySelector("[data-bso-rally-scroll]").clientWidth = 600;
  playhead.dispatchEvent({ type: "pointerdown", target: playhead, pointerId: 21, button: 0, clientX: 300, currentTarget: playhead });
  session.emitWindow("pointermove", { pointerId: 21, clientX: 450 });
  session.emitWindow("pointerup", { pointerId: 21, clientX: 450 });
  assert.ok(session.video.currentTime > 18.25, "dragging the blue playhead seeks the YouTube video");
  assert.equal(session.video.paused, playback.paused);
  assert.equal(session.video.muted, playback.muted);
  assert.equal(session.video.playbackRate, playback.rate);
  assert.equal(session.video.src, playback.src);

  panel = session.overlayRoot().querySelector('[data-bso-panel="rallyLabeler"]');
  editor = panel.querySelector("[data-bso-rally-editor]");
  const commentField = editor.querySelector("[data-bso-rally-comment]");
  let stopped = false;
  const isolated = {
    type: "keydown",
    key: "k",
    target: commentField,
    preventDefault() {},
    stopPropagation() { stopped = true; },
    stopImmediatePropagation() { stopped = true; }
  };
  session.emitWindow("keydown", isolated);
  assert.equal(stopped, true, "focused comment fields stop page/widget shortcut propagation");
  assert.equal(session.emitKey("k", { target: commentField }), false, "focused rally text does not trigger extension shortcuts");

  assert.match(editor.querySelector("[data-bso-rally-date]").value, /^\d{4}-\d{2}-\d{2}T/, "empty review dates autofill with the current time");
  assert.equal(editor.querySelector("[data-bso-rally-verifier]").getAttribute("placeholder"), "Jin-Ho Lee");
  assert.match(textOf(editor.querySelector(".bv-rally-metadata")), /Reviewed by/, "verifier is labeled in plain language");

  editor.querySelector("[data-bso-rally-comment]").value = "";
  editor.querySelector("[data-bso-rally-verifier]").value = "worker-test";
  editor.querySelector("[data-bso-rally-date]").value = "2026-09-20";
  const blockedWrites = session.storageWrites.length;
  buttonWithText(editor, "Remove false positive").dispatchEvent({ type: "click" });
  assert.equal(session.storageWrites.length, blockedWrites, "empty removal evidence does not remove the interval");
  assert.match(editor.querySelector("[data-bso-rally-editor-error]").textContent, /Fill in comment before removing this false positive/i, "the panel names the exact empty field");
  assert.equal(panel.querySelectorAll(".bv-rally-interval").length, 1, "the proposed bar remains until removal evidence is complete");

  editor.querySelector("[data-bso-rally-comment]").value = "The visible serve begins after the provisional edge.";
  editor.querySelector("[data-bso-rally-verifier]").value = "worker-test";
  editor.querySelector("[data-bso-rally-date]").value = "2026-09-20";
  buttonWithText(editor, "Save correction").dispatchEvent({ type: "click" });
  panel = session.overlayRoot().querySelector('[data-bso-panel="rallyLabeler"]');
  savedReview = session.storageWrites.at(-1).bvState.rallyReviewsByVideo["youtube:real-match"];
  assert.equal(Boolean(panel.querySelector("[data-bso-rally-undo]").disabled), false, "a saved review/evidence edit enables Undo");
  buttonWithText(panel, "Undo").dispatchEvent({ type: "click" });
  savedReview = session.storageWrites.at(-1).bvState.rallyReviewsByVideo["youtube:real-match"];
  assert.equal(savedReview.intervals[0].comment, "", "Undo restores the prior evidence document");
  panel = session.overlayRoot().querySelector('[data-bso-panel="rallyLabeler"]');
  assert.equal(Boolean(panel.querySelector("[data-bso-rally-redo]").disabled), false, "Undo enables Redo");
  buttonWithText(panel, "Redo").dispatchEvent({ type: "click" });
  savedReview = session.storageWrites.at(-1).bvState.rallyReviewsByVideo["youtube:real-match"];
  assert.equal(savedReview.intervals[0].comment, "The visible serve begins after the provisional edge.", "Redo reapplies the evidence document and persists it");

  panel = session.overlayRoot().querySelector('[data-bso-panel="rallyLabeler"]');
  buttonWithText(panel, "Add missing rally").dispatchEvent({ type: "click" });
  panel = session.overlayRoot().querySelector('[data-bso-panel="rallyLabeler"]');
  assert.equal(panel.querySelectorAll(".bv-rally-interval").length, 2, "Add missing rally creates a real bar");
  editor = panel.querySelector("[data-bso-rally-editor]");
  assert.equal(editor.querySelector("[data-bso-rally-verifier]").value, "worker-test", "the last reviewed-by value is remembered for the next interval");
  assert.match(editor.querySelector("[data-bso-rally-date]").value, /^\d{4}-\d{2}-\d{2}T/, "a new interval still autofills an empty review date");
  assert.ok(panel.querySelector("[data-bso-rally-set-start]"), "added missing rallies expose set-start from playhead in the timeline toolbar");
  assert.ok(panel.querySelector("[data-bso-rally-set-end]"), "added missing rallies expose set-end from playhead in the timeline toolbar");
  const additionId = editor.getAttribute("data-bso-rally-editor");
  const addedBar = panel.querySelector('[data-bso-rally-interval="' + additionId + '"]');
  assert.deepEqual(addedBar.querySelectorAll(".bv-rally-edge").map(edge => edge.getAttribute("aria-label")),
    ["Resize start of Rally 2", "Resize end of Rally 2"]);
  const addedTime = editor.querySelector("[data-bso-rally-start-input]").value;
  assert.ok(textOf(editor.querySelector(".bv-rally-editor-heading")).includes("Rally 2 · " + addedTime));
  assert.ok(addedBar.getAttribute("aria-label").startsWith("Rally 2 from " + addedTime));
  assert.ok(!textOf(panel.querySelector("[data-bso-rally-unresolved-list]")).includes(additionId));
  editor.querySelector("[data-bso-rally-comment]").value = "A second rally is visible at this media time.";
  editor.querySelector("[data-bso-rally-verifier]").value = "worker-test";
  editor.querySelector("[data-bso-rally-date]").value = "2026-09-20";
  buttonWithText(editor, "Save addition").dispatchEvent({ type: "click" });

  panel = session.overlayRoot().querySelector('[data-bso-panel="rallyLabeler"]');
  editor = panel.querySelector("[data-bso-rally-editor]");
  editor.querySelector("[data-bso-rally-comment]").value = "Added in error; remove this false positive.";
  editor.querySelector("[data-bso-rally-verifier]").value = "worker-test";
  editor.querySelector("[data-bso-rally-date]").value = "2026-09-20";
  buttonWithText(editor, "Remove false positive").dispatchEvent({ type: "click" });
  panel = session.overlayRoot().querySelector('[data-bso-panel="rallyLabeler"]');
  assert.equal(panel.querySelectorAll(".bv-rally-interval").length, 2, "removed intervals stay visible in place on the timeline");
  const removedBar = panel.querySelectorAll(".bv-rally-interval").find((node) => String(node.className).includes("removal"));
  assert.ok(removedBar, "the removed bar turns red and stays labeled removed");
  assert.match(removedBar.getAttribute("aria-label"), /removed/);
  assert.equal(removedBar.getAttribute("data-bso-rally-action"), "removal");
  assert.equal(removedBar.querySelectorAll(".bv-rally-edge").length, 0, "removed bars are not resizable");
  const removedReview = session.storageWrites.at(-1).bvState.rallyReviewsByVideo["youtube:real-match"].intervals.find((item) => item.action === "removal");
  assert.ok(removedReview.corrected, "removal keeps corrected bounds");
  assert.ok(removedReview.corrected.endSec - removedReview.corrected.startSec < 10, "removal keeps the original short range instead of stretching");
  assert.ok(removedReview.corrected.startSec > 1, "removal stays at the original media time instead of jumping to the start of the video");
  editor = panel.querySelector("[data-bso-rally-editor]");
  assert.equal(editor.querySelector("[data-bso-rally-start-input]"), null, "removed bars have no editable start input");
  assert.equal(editor.querySelector("[data-bso-rally-end-input]"), null, "removed bars have no editable end input");
  assert.equal(editor.querySelector("[data-bso-rally-comment]").value, "Added in error; remove this false positive.", "false-positive removals keep their explanation");
  assert.ok(buttonWithText(editor, "Save removal evidence"), "removal evidence remains editable on the tombstone");
  buttonWithText(editor, "Restore").dispatchEvent({ type: "click" });
  panel = session.overlayRoot().querySelector('[data-bso-panel="rallyLabeler"]');
  assert.equal(panel.querySelectorAll(".bv-rally-interval").length, 2, "explicit Restore brings the interval back");
  assert.equal(panel.querySelectorAll(".bv-rally-interval").filter((node) => String(node.className).includes("removal")).length, 0, "restored intervals leave the removal style");
  editor = panel.querySelector("[data-bso-rally-editor]");
  assert.ok(editor.querySelector("[data-bso-rally-start-input]"), "restored intervals regain editable boundaries");
  assert.equal(editor.querySelector("[data-bso-rally-comment]").value, "", "restored intervals require fresh comments");
  assert.equal(editor.querySelector("[data-bso-rally-verifier]").value, "worker-test", "restored intervals keep the remembered reviewed-by default");
  assert.match(editor.querySelector("[data-bso-rally-date]").value, /^\d{4}-\d{2}-\d{2}T/, "restored intervals autofill a fresh review date when empty");
  editor.querySelector("[data-bso-rally-comment]").value = "Added in error; remove this false positive.";
  editor.querySelector("[data-bso-rally-verifier]").value = "worker-test";
  editor.querySelector("[data-bso-rally-date]").value = "2026-09-20";
  buttonWithText(editor, "Remove false positive").dispatchEvent({ type: "click" });
  panel = session.overlayRoot().querySelector('[data-bso-panel="rallyLabeler"]');
  assert.equal(panel.querySelectorAll(".bv-rally-interval").filter((node) => String(node.className).includes("removal")).length, 1, "the interval can be removed again after restoration");
  assert.equal(panel.querySelectorAll(".bv-rally-interval").length, 2, "the removed bar remains in place beside the active one");

  buttonWithText(panel, "Add no-rally case").dispatchEvent({ type: "click" });
  panel = session.overlayRoot().querySelector('[data-bso-panel="rallyLabeler"]');
  const control = panel.querySelector("[data-bso-rally-control]");
  control.querySelector("[data-bso-rally-comment]").value = "Rallies are present, so this empty-set control is explicitly false.";
  control.querySelector("[data-bso-rally-verifier]").value = "worker-test";
  control.querySelector("[data-bso-rally-date]").value = "2026-09-20";
  buttonWithText(control, "Not true").dispatchEvent({ type: "click" });
  panel = session.overlayRoot().querySelector('[data-bso-panel="rallyLabeler"]');
  assert.equal(panel.querySelector("[data-bso-rally-complete]").getAttribute("data-bso-rally-complete"), "true", "all interval/control evidence opens the completion gate");
  assert.equal(session.video.paused, playback.paused);
  assert.equal(session.video.muted, playback.muted);
  assert.equal(session.video.playbackRate, playback.rate);
  assert.equal(session.video.src, playback.src);

  const persisted = JSON.parse(JSON.stringify(session.storageWrites.at(-1).bvState));
  const restored = await createSession({ storedState: persisted });
  restored.flushStorage();
  const restoredPanel = restored.overlayRoot().querySelector('[data-bso-panel="rallyLabeler"]');
  assert.ok(restoredPanel);
  assert.equal(restoredPanel.querySelectorAll(".bv-rally-interval").length, 2);
  assert.ok(restoredPanel.querySelectorAll(".bv-rally-interval").some((node) => String(node.className).includes("removal")), "the added/removal action survives refresh in place");
  assert.equal(restoredPanel.querySelector("[data-bso-rally-complete]").getAttribute("data-bso-rally-complete"), "true");
});

test("rally timeline history covers additions, removals, restores, and persists undo/redo", async () => {
  const review = {
    schema: "badminton-vision.rally-review",
    version: 1,
    source: {
      id: "history-source",
      label: "History source",
      videoKey: "youtube:real-match",
      videoUrl: "https://www.youtube.com/watch?v=real-match",
      reviewWindow: { startSec: 0, endSec: 60 }
    },
    intervals: [{ id: "history-source:rally-001", original: { startSec: 10, endSec: 20 }, action: "unresolved" }],
    controls: []
  };
  const session = await createSession({ storedState: {
    videoKey: "youtube:real-match",
    settings: { rallyLabelerEnabled: true },
    rallyReviewsByVideo: { "youtube:real-match": review }
  } });
  session.flushStorage();
  let panel = session.overlayRoot().querySelector('[data-bso-panel="rallyLabeler"]');
  buttonWithText(panel, "Add missing rally").dispatchEvent({ type: "click" });
  panel = session.overlayRoot().querySelector('[data-bso-panel="rallyLabeler"]');
  assert.equal(panel.querySelectorAll(".bv-rally-interval").length, 2);
  buttonWithText(panel, "Undo").dispatchEvent({ type: "click" });
  assert.equal(session.storageWrites.at(-1).bvState.rallyReviewsByVideo["youtube:real-match"].intervals.length, 1, "Undo removes an added interval and persists the document");
  panel = session.overlayRoot().querySelector('[data-bso-panel="rallyLabeler"]');
  buttonWithText(panel, "Redo").dispatchEvent({ type: "click" });
  assert.equal(session.storageWrites.at(-1).bvState.rallyReviewsByVideo["youtube:real-match"].intervals.length, 2, "Redo restores an added interval");

  panel = session.overlayRoot().querySelector('[data-bso-panel="rallyLabeler"]');
  const addedEditor = panel.querySelector('[data-bso-rally-editor]');
  addedEditor.querySelector("[data-bso-rally-comment]").value = "The added interval is visible.";
  addedEditor.querySelector("[data-bso-rally-verifier]").value = "worker-test";
  addedEditor.querySelector("[data-bso-rally-date]").value = "2026-09-21";
  buttonWithText(addedEditor, "Save addition").dispatchEvent({ type: "click" });
  panel = session.overlayRoot().querySelector('[data-bso-panel="rallyLabeler"]');
  const selectedEditor = panel.querySelector('[data-bso-rally-editor]');
  selectedEditor.querySelector("[data-bso-rally-comment]").value = "The added interval is a false positive.";
  selectedEditor.querySelector("[data-bso-rally-verifier]").value = "worker-test";
  selectedEditor.querySelector("[data-bso-rally-date]").value = "2026-09-21";
  buttonWithText(selectedEditor, "Remove false positive").dispatchEvent({ type: "click" });
  let stored = session.storageWrites.at(-1).bvState.rallyReviewsByVideo["youtube:real-match"];
  assert.equal(stored.intervals.filter((item) => item.action === "removal").length, 1, "removal is a history entry");
  panel = session.overlayRoot().querySelector('[data-bso-panel="rallyLabeler"]');
  buttonWithText(panel, "Undo").dispatchEvent({ type: "click" });
  stored = session.storageWrites.at(-1).bvState.rallyReviewsByVideo["youtube:real-match"];
  assert.equal(stored.intervals.filter((item) => item.action === "removal").length, 0, "Undo restores the active addition");
  panel = session.overlayRoot().querySelector('[data-bso-panel="rallyLabeler"]');
  buttonWithText(panel, "Redo").dispatchEvent({ type: "click" });
  stored = session.storageWrites.at(-1).bvState.rallyReviewsByVideo["youtube:real-match"];
  assert.equal(stored.intervals.filter((item) => item.action === "removal").length, 1, "Redo reapplies the removal");
  panel = session.overlayRoot().querySelector('[data-bso-panel="rallyLabeler"]');
  buttonWithText(panel, "Restore").dispatchEvent({ type: "click" });
  panel = session.overlayRoot().querySelector('[data-bso-panel="rallyLabeler"]');
  buttonWithText(panel, "Undo").dispatchEvent({ type: "click" });
  stored = session.storageWrites.at(-1).bvState.rallyReviewsByVideo["youtube:real-match"];
  assert.equal(stored.intervals.filter((item) => item.action === "removal").length, 1, "Undo restores the removed tombstone");
  panel = session.overlayRoot().querySelector('[data-bso-panel="rallyLabeler"]');
  buttonWithText(panel, "Redo").dispatchEvent({ type: "click" });
  stored = session.storageWrites.at(-1).bvState.rallyReviewsByVideo["youtube:real-match"];
  assert.equal(stored.intervals.filter((item) => item.action === "removal").length, 0, "Redo restores the active interval");
});

test("rally widget collapse and close controls work without passing through to YouTube", async () => {
  const review = {
    schema: "badminton-vision.rally-review",
    version: 1,
    source: { id: "chrome-widget-controls", videoKey: "youtube:real-match", videoUrl: "https://www.youtube.com/watch?v=real-match", reviewWindow: { startSec: 0, endSec: 60 } },
    intervals: [{ id: "chrome-widget-controls:rally-001", original: { startSec: 10, endSec: 20 }, action: "unresolved" }],
    controls: []
  };
  const session = await createSession({ storedState: { videoKey: "youtube:real-match", settings: { rallyLabelerEnabled: true }, rallyReviewsByVideo: { "youtube:real-match": review } } });
  session.flushStorage();
  let panel = session.overlayRoot().querySelector('[data-bso-panel="rallyLabeler"]');
  panel.querySelector("[data-bso-rally-interval]").dispatchEvent({ type: "click", target: panel.querySelector("[data-bso-rally-interval]"), stopPropagation() {} });
  await new Promise((resolve) => setTimeout(resolve, 0));
  panel = session.overlayRoot().querySelector('[data-bso-panel="rallyLabeler"]');
  panel.querySelector(".bv-panel-body").scrollTop = 120;
  panel.querySelector(".bv-panel-body").dispatchEvent({ type: "scroll", target: panel.querySelector(".bv-panel-body") });
  let collapse = panel.querySelector("[data-bso-panel-collapse]");
  assert.ok(collapse);
  let collapsePointerStopped = false;
  collapse.dispatchEvent({ type: "pointerdown", target: collapse, stopPropagation() { collapsePointerStopped = true; } });
  assert.equal(collapsePointerStopped, true, "collapse control fences pointerdown from the draggable header");
  collapse.dispatchEvent({ type: "click", target: collapse, stopPropagation() {} });
  panel = session.overlayRoot().querySelector('[data-bso-panel="rallyLabeler"]');
  assert.equal(panel.getAttribute("data-bso-panel-collapsed"), "true", "collapse hides the widget body");
  assert.equal(panel.querySelector(".bv-panel-body"), null, "collapsed rally widget leaves only its header");
  assert.equal(session.storageWrites.at(-1).bvState.collapsedPanelsByVideo["youtube:real-match"].rallyLabeler, true, "collapse persists per video");
  collapse = panel.querySelector("[data-bso-panel-collapse]");
  assert.match(collapse.getAttribute("aria-label"), /^Expand /);
  collapse.dispatchEvent({ type: "click", target: collapse, stopPropagation() {} });
  panel = session.overlayRoot().querySelector('[data-bso-panel="rallyLabeler"]');
  assert.equal(panel.getAttribute("data-bso-panel-collapsed"), "false", "expand restores the widget");
  assert.ok(panel.querySelector("[data-bso-rally-editor]"), "the selected interval remains available after expand");
  assert.equal(panel.querySelector(".bv-panel-body").scrollTop, 120, "collapse and expand preserve widget scroll state");
  const close = panel.querySelector('[aria-label="Disable developer rally labeler"]');
  assert.ok(close);
  let closePointerStopped = false;
  close.dispatchEvent({ type: "pointerdown", target: close, stopPropagation() { closePointerStopped = true; } });
  assert.equal(closePointerStopped, true, "close control fences pointerdown from the draggable header");
  close.dispatchEvent({ type: "click", target: close, stopPropagation() {} });
  assert.equal(session.overlayRoot().querySelector('[data-bso-panel="rallyLabeler"]'), null, "close removes the widget");
});

test("rally panel bounds expand in fullscreen and clamp back to standard presentation", async () => {
  const review = {
    schema: "badminton-vision.rally-review",
    version: 1,
    source: { id: "fullscreen-rally", videoKey: "youtube:real-match", videoUrl: "https://www.youtube.com/watch?v=real-match", reviewWindow: { startSec: 0, endSec: 60 } },
    intervals: [{ id: "fullscreen-rally:rally-001", original: { startSec: 10, endSec: 20 }, action: "unresolved" }],
    controls: []
  };
  const session = await createSession({ storedState: { videoKey: "youtube:real-match", settings: { rallyLabelerEnabled: true }, rallyReviewsByVideo: { "youtube:real-match": review } } });
  session.flushStorage();
  const root = session.overlayRoot();
  const host = session.host();
  root.rect = { left: 0, top: 0, width: 640, height: 360 };
  host.rect = root.rect;
  let panel = root.querySelector('[data-bso-panel="rallyLabeler"]');
  let standardWidth = Number.parseFloat(panel.style.width);
  assert.ok(standardWidth <= 616 + 1e-6, "standard presentation keeps the small-player margin");
  panel.rect = { left: Number.parseFloat(panel.style.left), top: Number.parseFloat(panel.style.top), width: standardWidth, height: Number.parseFloat(panel.style.height) };

  // Fullscreen changes the actual presentation container and signals the
  // content script through the same document event as Chrome.
  session.video.rect = { left: 0, top: 0, width: 1920, height: 1080 };
  root.rect = { left: 0, top: 0, width: 1920, height: 1080 };
  host.rect = root.rect;
  session.documentRef.fullscreenElement = host;
  session.documentRef.dispatchEvent({ type: "fullscreenchange", target: session.documentRef });
  panel = root.querySelector('[data-bso-panel="rallyLabeler"]');
  assert.equal(Number.parseFloat(panel.style.width), standardWidth, "fullscreen preserves the user's existing panel size when it remains valid");

  // Resize the mounted panel toward the fullscreen edge. The dynamic bound
  // must exceed the theater-era 1100px ceiling without forcing full width.
  const resize = panel.querySelector("[data-bso-panel-resize-handle]");
  panel.rect = { left: Number.parseFloat(panel.style.left), top: Number.parseFloat(panel.style.top), width: standardWidth, height: Number.parseFloat(panel.style.height) };
  resize.dispatchEvent({ type: "pointerdown", target: resize, pointerId: 71, button: 0, clientX: 0, clientY: 0 });
  session.emitWindow("pointermove", { pointerId: 71, clientX: 1400, clientY: 0 });
  assert.ok(Number.parseFloat(panel.style.width) > 1100, "fullscreen permits resizing beyond the theater maximum");
  assert.ok(Number.parseFloat(panel.style.width) < 1920, "fullscreen keeps an outer margin instead of forcing full width");
  session.emitWindow("pointerup", { pointerId: 71, clientX: 1400, clientY: 0 });

  // Leaving fullscreen restores the normal bound and clamps the oversized
  // layout safely above the player controls.
  session.documentRef.fullscreenElement = null;
  session.video.rect = { left: 0, top: 0, width: 640, height: 360 };
  root.rect = { left: 0, top: 0, width: 640, height: 360 };
  host.rect = root.rect;
  session.documentRef.dispatchEvent({ type: "fullscreenchange", target: session.documentRef });
  panel = root.querySelector('[data-bso-panel="rallyLabeler"]');
  assert.ok(Number.parseFloat(panel.style.width) <= 616 + 1e-6, "leaving fullscreen clamps width to the standard player");
  assert.ok(Number.parseFloat(panel.style.left) >= 12 - 1e-6, "leaving fullscreen keeps the panel margin");
});

test("short rally bars keep both resize edges interactive", async () => {
  const review = {
    schema: "badminton-vision.rally-review",
    version: 1,
    source: {
      id: "short-bar-source",
      label: "Short bar source",
      videoKey: "youtube:real-match",
      videoUrl: "https://www.youtube.com/watch?v=real-match",
      reviewWindow: { startSec: 0, endSec: 180 }
    },
    intervals: [{
      id: "short-bar-source:rally-001",
      sourceId: "short-bar-source",
      original: { startSec: 30, endSec: 33 },
      corrected: null,
      action: "unresolved",
      comment: "",
      verifier: "",
      verifiedAt: ""
    }],
    controls: []
  };
  const session = await createSession({ storedState: {
    videoKey: "youtube:real-match",
    settings: { rallyLabelerEnabled: true },
    rallyReviewsByVideo: { "youtube:real-match": review }
  } });
  session.flushStorage();
  let panel = session.overlayRoot().querySelector('[data-bso-panel="rallyLabeler"]');
  let startEdge = panel.querySelectorAll(".bv-rally-edge").find((edge) => edge.className.includes("start"));
  let endEdge = panel.querySelectorAll(".bv-rally-edge").find((edge) => edge.className.includes("end"));
  assert.ok(startEdge && endEdge);

  startEdge.dispatchEvent({ type: "pointerdown", target: startEdge, pointerId: 31, clientX: 100 });
  session.emitWindow("pointermove", { pointerId: 31, clientX: 105 });
  session.emitWindow("pointerup", { pointerId: 31, clientX: 105 });
  let corrected = session.storageWrites.at(-1).bvState.rallyReviewsByVideo["youtube:real-match"].intervals[0].corrected;
  assert.ok(corrected.startSec > 30 && corrected.startSec < corrected.endSec);

  panel = session.overlayRoot().querySelector('[data-bso-panel="rallyLabeler"]');
  endEdge = panel.querySelectorAll(".bv-rally-edge").find((edge) => edge.className.includes("end"));
  endEdge.dispatchEvent({ type: "pointerdown", target: endEdge, pointerId: 32, clientX: 100 });
  session.emitWindow("pointermove", { pointerId: 32, clientX: 105 });
  session.emitWindow("pointerup", { pointerId: 32, clientX: 105 });
  corrected = session.storageWrites.at(-1).bvState.rallyReviewsByVideo["youtube:real-match"].intervals[0].corrected;
  assert.ok(corrected.endSec > corrected.startSec);
});

test("rendered rally bar bodies select and seek while empty space remains generic seek", async () => {
  const review = {
    schema: "badminton-vision.rally-review",
    version: 1,
    source: { id: "body-hit-source", videoKey: "youtube:real-match", videoUrl: "https://www.youtube.com/watch?v=real-match", reviewWindow: { startSec: 0, endSec: 60 } },
    intervals: [{ id: "body-hit-source:rally-001", sourceId: "body-hit-source", original: { startSec: 10, endSec: 20 }, corrected: null, action: "unresolved", comment: "", verifier: "", verifiedAt: "" }],
    controls: []
  };
  const session = await createSession({ storedState: { videoKey: "youtube:real-match", settings: { rallyLabelerEnabled: true }, rallyReviewsByVideo: { "youtube:real-match": review } } });
  session.flushStorage();
  const panel = session.overlayRoot().querySelector('[data-bso-panel="rallyLabeler"]');
  const bar = panel.querySelector(".bv-rally-interval");
  assert.ok(bar, "the regression targets the rendered interval element, not a direct handler");
  bar.rect = { left: 100, top: 100, width: 120, height: 22 };
  const center = bar.getBoundingClientRect().left + bar.getBoundingClientRect().width / 2;
  const pointerdown = { type: "pointerdown", target: bar, currentTarget: bar, clientX: center, clientY: 111, button: 0 };
  bar.dispatchEvent(pointerdown);
  bar.dispatchEvent({ type: "click", target: bar, currentTarget: bar, clientX: center, clientY: 111, button: 0 });
  assert.equal(session.video.currentTime, 10, "clicking the rendered body selects and seeks to its interval start");
  assert.match(session.overlayRoot().querySelector(".bv-rally-timeline-row").className, /selected/, "the rendered row becomes selected");

  const scroll = session.overlayRoot().querySelector('[data-bso-panel="rallyLabeler"]').querySelector("[data-bso-rally-scroll]");
  const track = scroll.querySelector(".bv-rally-timeline-track");
  track.dispatchEvent({ type: "pointerdown", target: scroll, currentTarget: track, clientX: 260, clientY: 111, button: 0 });
  assert.notEqual(session.video.currentTime, 10, "empty timeline space still uses generic playhead seeking");
});

test("long imported reviews keep every unresolved rally reachable while timeline pan advances", async () => {
  const starts = [1057, 1117, 1156, 1177, 1191, 1237, 1259, 1267.5, 1302, 1339.5];
  const ends = [1104, 1126, 1165.5, 1184, 1207.5, 1249.5, 1262.5, 1273.5, 1315, 1347.5];
  const review = {
    schema: "badminton-vision.rally-review",
    version: 1,
    source: { id: "bwf-ws-2026", label: "BWF World Championships 2026", videoKey: "youtube:99riPBazzfk", videoUrl: "https://www.youtube.com/watch?v=99riPBazzfk", reviewWindow: { startSec: 1050.5, endSec: 1351.7 } },
    intervals: starts.map((start, index) => ({ id: "bwf-ws-2026:rally-" + String(index + 1).padStart(3, "0"), sourceId: "bwf-ws-2026", original: { startSec: start, endSec: ends[index] }, corrected: { startSec: start, endSec: ends[index] }, action: ["approve", "removal", "removal", "approve", "correction", "approve", "removal", "approve", "approve", "approve"][index], comment: ["", "Replay of the last rally.", "Camera angle after the interval.", "", "Cropped replay start.", "", "Replay of last rally.", "", "", ""][index], verifier: ["", "Jin-Ho", "Jin-Ho", "", "Jin-Ho", "", "Jin-Ho", "", "", ""][index], verifiedAt: "2026-09-22T09:00:00Z" })),
    controls: []
  };
  const session = await createSession({ videoUrl: review.source.videoUrl, storedState: { videoKey: "youtube:99riPBazzfk", settings: { rallyLabelerEnabled: true }, rallyReviewsByVideo: { "youtube:99riPBazzfk": review } } });
  session.flushStorage();
  let panel = session.overlayRoot().querySelector('[data-bso-panel="rallyLabeler"]');
  const bars = panel.querySelectorAll(".bv-rally-interval");
  assert.equal(bars.length, 10, "all ten imported intervals render in the timeline");
  bars.forEach((bar) => {
    assert.ok(bar.style.left && bar.style.width, "every interval has a visible timeline geometry");
  });
  assert.match(textOf(panel.querySelector("[data-bso-rally-complete]")), /6 unresolved/, "the six empty-comment records remain explicit unresolved evidence");
  const lastId = "bwf-ws-2026:rally-010";
  const lastBar = bars.find((bar) => bar.getAttribute("data-bso-rally-interval") === lastId);
  lastBar.dispatchEvent({ type: "click", target: lastBar, stopPropagation() {} });
  await new Promise((resolve) => setTimeout(resolve, 0));
  panel = session.overlayRoot().querySelector('[data-bso-panel="rallyLabeler"]');
  assert.match(panel.querySelector('[data-bso-rally-interval="' + lastId + '"]').className, /selected/, "the final imported record is selectable");
  assert.equal(session.video.currentTime, 1339.5, "selecting the final record seeks to its start");
  buttonWithText(panel, "Zoom in").dispatchEvent({ type: "click" });
  panel = session.overlayRoot().querySelector('[data-bso-panel="rallyLabeler"]');
  const scroller = panel.querySelector("[data-bso-rally-scroll]");
  const beforePan = session.video.currentTime;
  buttonWithText(panel, "Pan later").dispatchEvent({ type: "click" });
  assert.ok(scroller.scrollLeft > 0, "pan advances the imported timeline beyond the initial viewport");
  assert.equal(session.video.currentTime, beforePan, "timeline navigation does not alter the selected media time");
  assert.equal(panel.querySelectorAll(".bv-rally-interval").length, 10, "panning preserves all imported records");
});

test("basketball validation cases explain the exact unresolved evidence", async () => {
  const review = {
    schema: "badminton-vision.rally-review",
    version: 1,
    source: { id: "basketball-check", label: "Basketball sample", videoKey: "youtube:real-match", videoUrl: "https://www.youtube.com/watch?v=real-match", reviewWindow: { startSec: 12, endSec: 72 } },
    intervals: [],
    controls: [{ id: "basketball-check:control-inactive", sourceId: "basketball-check", kind: "inactive", label: "Expected non-badminton content · basketball", state: "confirmed", comment: "This is basketball.", verifier: "", verifiedAt: "2026-09-22" }]
  };
  const session = await createSession({ storedState: { videoKey: "youtube:real-match", settings: { rallyLabelerEnabled: true }, rallyReviewsByVideo: { "youtube:real-match": review } } });
  session.flushStorage();
  const panel = session.overlayRoot().querySelector('[data-bso-panel="rallyLabeler"]');
  const list = panel.querySelector("[data-bso-rally-unresolved-list]");
  assert.ok(list, "the completion block exposes actionable unresolved items");
  const summary = textOf(list);
  assert.match(summary, /Validation case · Expected non-badminton content · basketball/);
  assert.match(summary, /review window 0:12\.000–1:12\.000/);
  assert.match(summary, /missing Reviewed by/, "the summary identifies the actual missing field");
  const unresolved = list.querySelector("button");
  unresolved.dispatchEvent({ type: "click", target: unresolved });
  const focusedControl = session.overlayRoot().querySelector('[data-bso-rally-control="basketball-check:control-inactive"]');
  assert.ok(focusedControl, "the unresolved item links back to its validation editor");
  assert.match(focusedControl.className, /bv-rally-unresolved-focus/, "the linked editor has an obvious visible focus highlight");
  assert.match(textOf(session.overlayRoot().querySelector("[data-bso-rally-unresolved-list]")), /missing Reviewed by/, "the exact missing requirement remains visible beside the focus target");
});

test("negative-basketball control confirmation resolves after the visible fields are filled", async () => {
  const review = {
    schema: "badminton-vision.rally-review",
    version: 1,
    source: { id: "negative-basketball", label: "Basketball", videoKey: "youtube:real-match", videoUrl: "https://www.youtube.com/watch?v=real-match", reviewWindow: { startSec: 0, endSec: 60 } },
    intervals: [],
    controls: [{ id: "negative-basketball:inactive", sourceId: "negative-basketball", kind: "inactive", label: "Expected non-badminton content · basketball", state: "unresolved", comment: "", verifier: "", verifiedAt: "" }]
  };
  const session = await createSession({ storedState: { videoKey: "youtube:real-match", settings: { rallyLabelerEnabled: true }, rallyReviewsByVideo: { "youtube:real-match": review } } });
  session.flushStorage();
  let panel = session.overlayRoot().querySelector('[data-bso-panel="rallyLabeler"]');
  assert.match(textOf(panel.querySelector("[data-bso-unresolved-count]")) || textOf(panel), /1 unresolved/);
  const control = panel.querySelector('[data-bso-rally-control="negative-basketball:inactive"]');
  control.querySelector("[data-bso-rally-comment]").value = "Confirmed basketball footage.";
  control.querySelector("[data-bso-rally-verifier]").value = "Jin-Ho";
  control.querySelector("[data-bso-rally-date]").value = "2026-09-22";
  buttonWithText(control, "Confirm expected result").dispatchEvent({ type: "click", target: control });
  panel = session.overlayRoot().querySelector('[data-bso-panel="rallyLabeler"]');
  assert.equal(panel.querySelector("[data-bso-rally-complete]").getAttribute("data-bso-rally-complete"), "true", "the control transitions to resolved completion");
  const exported = session.storageWrites.at(-1).bvState.rallyReviewsByVideo["youtube:real-match"];
  assert.equal(exported.controls[0].state, "confirmed");
  assert.equal(exported.controls[0].comment, "Confirmed basketball footage.");
  assert.equal(exported.controls[0].verifier, "Jin-Ho");
  assert.equal(exported.controls[0].verifiedAt, "2026-09-22");
  const restored = await createSession({ storedState: JSON.parse(JSON.stringify(session.storageWrites.at(-1).bvState)) });
  restored.flushStorage();
  assert.equal(restored.overlayRoot().querySelector("[data-bso-rally-complete]").getAttribute("data-bso-rally-complete"), "true", "reload/hydration preserves the resolved validation case");
});

test("an invalidated extension context shows an actionable reconnect error without losing in-page evidence", async () => {
  const review = {
    schema: "badminton-vision.rally-review",
    version: 1,
    source: { id: "basketball-check", label: "Basketball sample", videoKey: "youtube:real-match", videoUrl: "https://www.youtube.com/watch?v=real-match", reviewWindow: { startSec: 12, endSec: 72 } },
    intervals: [],
    controls: [{ id: "basketball-check:control-inactive", sourceId: "basketball-check", kind: "inactive", label: "Expected non-badminton content · basketball", state: "unresolved", comment: "This is basketball.", verifier: "Jin-Ho", verifiedAt: "2026-09-22" }]
  };
  const session = await createSession({ storedState: { videoKey: "youtube:real-match", settings: { rallyLabelerEnabled: true }, rallyReviewsByVideo: { "youtube:real-match": review } } });
  session.flushStorage();
  const panel = session.overlayRoot().querySelector('[data-bso-panel="rallyLabeler"]');
  const control = panel.querySelector("[data-bso-rally-control]");
  const writesBeforeFailure = session.storageWrites.length;
  session.context.chrome.storage.local.set = () => { throw new Error("Extension context invalidated."); };
  buttonWithText(control, "Confirm expected result").dispatchEvent({ type: "click", target: control });
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.match(textOf(session.overlayRoot()), /extension was reloaded or disconnected/i, "the failure explains the reconnect/reload action");
  assert.equal(session.storageWrites.length, writesBeforeFailure, "the invalidated context does not claim a successful save");
  assert.ok(session.overlayRoot().querySelector('[data-bso-rally-control="basketball-check:control-inactive"]'), "the reconnect-safe render keeps the in-page validation evidence visible");
});

test("runtime presentation leaves the rally clock owned by media time", async () => {
  const review = {
    schema: "badminton-vision.rally-review",
    version: 1,
    source: {
      id: "clock-source",
      label: "Clock source",
      videoKey: "youtube:real-match",
      videoUrl: "https://www.youtube.com/watch?v=real-match",
      reviewWindow: { startSec: 0, endSec: 60 }
    },
    intervals: [],
    controls: []
  };
  const session = await createSession({ storedState: {
    videoKey: "youtube:real-match",
    enabled: true,
    seeded: false,
    settings: { rallyLabelerEnabled: true },
    rallyReviewsByVideo: { "youtube:real-match": review }
  } });
  session.flushStorage();
  session.video.dispatchEvent({ type: "timeupdate", target: session.video });
  const panel = session.overlayRoot().querySelector('[data-bso-panel="rallyLabeler"]');
  assert.equal(panel.querySelector("[data-bso-rally-clock]").textContent, "0:12.000");
  session.publishRuntimeView(resultView(Object.assign(evidenceResult(), { mediaTime: 44 })));
  assert.equal(session.overlayRoot().querySelector("[data-bso-rally-clock]").textContent, "0:12.000");
});

test("video teardown releases an active rally pointer capture", async () => {
  const review = {
    schema: "badminton-vision.rally-review",
    version: 1,
    source: {
      id: "teardown-source",
      label: "Teardown source",
      videoKey: "youtube:real-match",
      videoUrl: "https://www.youtube.com/watch?v=real-match",
      reviewWindow: { startSec: 0, endSec: 60 }
    },
    intervals: [{
      id: "teardown-source:rally-001",
      sourceId: "teardown-source",
      original: { startSec: 10, endSec: 20 },
      corrected: null,
      action: "unresolved",
      comment: "",
      verifier: "",
      verifiedAt: ""
    }],
    controls: []
  };
  const session = await createSession({ storedState: {
    videoKey: "youtube:real-match",
    settings: { rallyLabelerEnabled: true },
    rallyReviewsByVideo: { "youtube:real-match": review }
  } });
  session.flushStorage();
  const startEdge = session.overlayRoot().querySelectorAll(".bv-rally-edge").find((edge) => edge.className.includes("start"));
  startEdge.dispatchEvent({ type: "pointerdown", target: startEdge, pointerId: 13, clientX: 100, currentTarget: startEdge });
  session.emitWindow("yt-navigate-start");
  assert.equal(startEdge.releasedPointerId, 13);
  const writesAfterTeardown = session.storageWrites.length;
  session.emitWindow("pointermove", { pointerId: 13, clientX: 160 });
  session.emitWindow("pointerup", { pointerId: 13, clientX: 160 });
  assert.equal(session.storageWrites.length, writesAfterTeardown);
});

test("rally JSON export/import round-trips canonical review evidence without media files", async () => {
  const canonical = {
    schema: "badminton-vision.rally-review",
    version: 1,
    source: { id: "round-trip", label: "Round trip", videoKey: "youtube:real-match", videoUrl: "https://www.youtube.com/watch?v=real-match", reviewWindow: { startSec: 0, endSec: 30 } },
    intervals: [{ id: "round-trip:rally-001", sourceId: "round-trip", original: { startSec: 4, endSec: 8 }, corrected: { startSec: 4.125, endSec: 8.25 }, action: "correction", comment: "Frame transition checked.", verifier: "worker-test", verifiedAt: "2026-09-20T12:34:56Z" }],
    controls: []
  };
  const source = await createSession({ storedState: { videoKey: "youtube:real-match", settings: { rallyLabelerEnabled: true }, rallyReviewsByVideo: { "youtube:real-match": canonical } } });
  source.flushStorage();
  let panel = source.overlayRoot().querySelector('[data-bso-panel="rallyLabeler"]');
  buttonWithText(panel, "Export verified JSON").dispatchEvent({ type: "click" });
  const exported = source.context.__BV_CONTENT_SINGLETON_V1__.lastRallyExportJson;
  assert.ok(exported);
  assert.equal(JSON.parse(exported).intervals[0].original.startSec, 4);
  assert.equal(JSON.parse(exported).intervals[0].corrected.startSec, 4.125);
  assert.doesNotMatch(exported, /data:|video\/(?:mp4|webm)|audio\//i);

  const target = await createSession({ storedState: { videoKey: "youtube:real-match", settings: { rallyLabelerEnabled: true } } });
  target.flushStorage();
  panel = target.overlayRoot().querySelector('[data-bso-panel="rallyLabeler"]');
  buttonWithText(panel, "Import review JSON").dispatchEvent({ type: "click" });
  const input = target.documentRef.querySelector("[data-bso-rally-import-input]");
  input.files = [{ name: "round-trip.rally-review.json", text: async () => exported }];
  input.dispatchEvent({ type: "change", target: input });
  await new Promise((resolve) => setTimeout(resolve, 0));
  const imported = target.storageWrites.at(-1).bvState.rallyReviewsByVideo["youtube:real-match"];
  assert.equal(target.context.BVRallyLabeler.serialize(imported), exported, "documented canonical normalization is byte-stable");
  assert.equal(target.overlayRoot().querySelectorAll(".bv-rally-interval").length, 1);
  panel = target.overlayRoot().querySelector('[data-bso-panel="rallyLabeler"]');
  assert.equal(panel.querySelector("[data-bso-rally-date]").value, "2026-09-20T12:34:56Z", "ISO UTC evidence remains visible in the editor");
  buttonWithText(panel.querySelector("[data-bso-rally-editor]"), "Save correction").dispatchEvent({ type: "click" });
  assert.equal(target.storageWrites.at(-1).bvState.rallyReviewsByVideo["youtube:real-match"].intervals[0].verifiedAt, "2026-09-20T12:34:56Z", "saving preserves the full ISO UTC evidence");
});

test("rally import discards delayed identity-free files after navigation", async () => {
  const session = await createSession({ storedState: { videoKey: "youtube:real-match", settings: { rallyLabelerEnabled: true } } });
  session.flushStorage();
  let panel = session.overlayRoot().querySelector('[data-bso-panel="rallyLabeler"]');
  buttonWithText(panel, "Import review JSON").dispatchEvent({ type: "click" });
  const input = session.documentRef.querySelector("[data-bso-rally-import-input]");
  let resolveText;
  input.files = [{ text: () => new Promise((resolve) => { resolveText = resolve; }) }];
  input.dispatchEvent({ type: "change", target: input });

  session.context.location.href = "https://www.youtube.com/watch?v=other-match";
  session.emitWindow("yt-navigate-start");
  const writesAfterNavigation = session.storageWrites.length;
  resolveText(JSON.stringify({
    source: { id: "delayed-source", label: "Delayed source", reviewWindow: { startSec: 0, endSec: 10 } },
    intervals: [{ id: "delayed-source:rally-001", start: 2, end: 4 }],
    controls: []
  }));
  await new Promise((resolve) => setTimeout(resolve, 0));

  assert.equal(session.storageWrites.length, writesAfterNavigation, "a delayed import does not persist after navigation");
  assert.equal(session.storageWrites.at(-1).bvState.rallyReviewsByVideo?.["youtube:other-match"], undefined);
  panel = session.overlayRoot().querySelector('[data-bso-panel="rallyLabeler"]');
  assert.match(textOf(panel), /video changed/);
});

test("rally import accepts same-video URL changes during a delayed read", async () => {
  const session = await createSession({ storedState: { videoKey: "youtube:real-match", settings: { rallyLabelerEnabled: true } } });
  session.flushStorage();
  let panel = session.overlayRoot().querySelector('[data-bso-panel="rallyLabeler"]');
  buttonWithText(panel, "Import review JSON").dispatchEvent({ type: "click" });
  const input = session.documentRef.querySelector("[data-bso-rally-import-input]");
  let resolveText;
  input.files = [{ text: () => new Promise((resolve) => { resolveText = resolve; }) }];
  input.dispatchEvent({ type: "change", target: input });

  session.context.location.href = "https://www.youtube.com/watch?v=real-match&list=playlist&t=123";
  session.emitWindow("yt-navigate-start");
  const writesAfterNavigation = session.storageWrites.length;
  resolveText(JSON.stringify({
    source: { id: "same-video-source", label: "Same video source", reviewWindow: { startSec: 0, endSec: 10 } },
    intervals: [{ id: "same-video-source:rally-001", start: 2, end: 4 }],
    controls: []
  }));
  await new Promise((resolve) => setTimeout(resolve, 0));

  assert.ok(session.storageWrites.length > writesAfterNavigation, "a same-video URL change does not discard the import");
  assert.equal(session.storageWrites.at(-1).bvState.rallyReviewsByVideo["youtube:real-match"].intervals.length, 1);
  panel = session.overlayRoot().querySelector('[data-bso-panel="rallyLabeler"]');
  assert.equal(panel.querySelectorAll(".bv-rally-interval").length, 1);
});

test("invalid rally evidence stays editable and shows a validation notice", async () => {
  const review = {
    schema: "badminton-vision.rally-review",
    version: 1,
    source: { id: "invalid-evidence", label: "Invalid evidence", videoKey: "youtube:real-match", videoUrl: "https://www.youtube.com/watch?v=real-match", reviewWindow: { startSec: 0, endSec: 30 } },
    intervals: [{ id: "invalid-evidence:rally-001", sourceId: "invalid-evidence", original: { startSec: 4, endSec: 8 }, corrected: null, action: "unresolved", comment: "", verifier: "", verifiedAt: "" }],
    controls: []
  };
  const session = await createSession({ storedState: { videoKey: "youtube:real-match", settings: { rallyLabelerEnabled: true }, rallyReviewsByVideo: { "youtube:real-match": review } } });
  session.flushStorage();
  let panel = session.overlayRoot().querySelector('[data-bso-panel="rallyLabeler"]');
  let editor = panel.querySelector("[data-bso-rally-editor]");
  editor.querySelector("[data-bso-rally-comment]").value = "Checked manually";
  editor.querySelector("[data-bso-rally-verifier]").value = "worker-test";
  editor.querySelector("[data-bso-rally-date]").value = "2026-02-31";
  const writesBefore = session.storageWrites.length;
  buttonWithText(editor, "Save correction").dispatchEvent({ type: "click" });
  assert.equal(session.storageWrites.length, writesBefore, "invalid evidence is not persisted");
  assert.equal(editor.querySelector("[data-bso-rally-date]").value, "2026-02-31", "the invalid draft remains editable");
  assert.match(textOf(panel), /verifiedAt must be an ISO date or UTC timestamp/);

  buttonWithText(panel, "Add no-rally case").dispatchEvent({ type: "click" });
  panel = session.overlayRoot().querySelector('[data-bso-panel="rallyLabeler"]');
  const control = panel.querySelector("[data-bso-rally-control]");
  control.querySelector("[data-bso-rally-comment]").value = "Checked manually";
  control.querySelector("[data-bso-rally-verifier]").value = "worker-test";
  control.querySelector("[data-bso-rally-date]").value = "2026-02-31";
  const controlWritesBefore = session.storageWrites.length;
  buttonWithText(control, "Not true").dispatchEvent({ type: "click" });
  assert.equal(session.storageWrites.length, controlWritesBefore, "invalid control evidence is not persisted");
  assert.equal(control.querySelector("[data-bso-rally-date]").value, "2026-02-31", "the invalid control draft remains editable");
  assert.match(panel.querySelector("[data-bso-rally-notice]").textContent, /verifiedAt must be an ISO date or UTC timestamp/);
});

test("the settings panel stays available during setup and withholds only for a camera-cut reseed", async () => {
  const live = await createSession({ storedState: { videoKey: "youtube:real-match", enabled: true, seeded: false } });
  live.flushStorage();
  live.onMessage({ type: "SET_PANELS", panels: { settings: true }, requestId: "settings-seed-1" });
  assert.ok(live.overlayRoot().querySelector('[data-bso-panel="settings"]'), "settings is open before setup");

  // User-initiated court setup is layered over the live surface; furniture
  // such as settings stays mounted (matching stats/feed during setup).
  live.onMessage({ type: "START_SEED", requestId: "settings-seed-2" });
  let root = live.overlayRoot();
  assert.ok(root.querySelector("[data-bso-court-seeding]"), "the setup surface renders");
  assert.ok(root.querySelector('[data-bso-panel="settings"]'), "settings stays mounted during user-initiated setup");
  buttonWithText(root, "Cancel").dispatchEvent({ type: "click", target: buttonWithText(root, "Cancel") });
  assert.ok(live.overlayRoot().querySelector('[data-bso-panel="settings"]'), "settings remains after cancelling setup");

  // A camera cut invalidates every stale layer over the new camera angle.
  live.onMessage({ type: "CAMERA_CUT", requestId: "settings-cut-1" });
  root = live.overlayRoot();
  assert.ok(root.querySelector("[data-bso-court-seeding]"), "the reseed flow renders after a camera cut");
  assert.equal(root.querySelector('[data-bso-panel="settings"]'), null, "settings withholds during the camera-cut reseed");
  assert.equal(root.querySelector(".bv-runtime-evidence"), null, "raw evidence withholds during the reseed too");
  buttonWithText(root, "Cancel").dispatchEvent({ type: "click", target: buttonWithText(root, "Cancel") });
  assert.ok(live.overlayRoot().querySelector('[data-bso-panel="settings"]'), "settings returns when the reseed resolves");
});

test("the overlay access point opens the settings panel from the video", async () => {
  const live = await createSession({ storedState: { videoKey: "youtube:real-match", enabled: true, seeded: false } });
  live.flushStorage();
  let root = live.overlayRoot();
  root.querySelector("[data-bso-overlay-access]").dispatchEvent({ type: "click" });
  root = live.overlayRoot();
  const shortcut = root.querySelector('[data-bso-overlay-shortcut="settings"]');
  assert.ok(shortcut, "the access point menu lists Settings");
  shortcut.dispatchEvent({ type: "click" });
  root = live.overlayRoot();
  assert.ok(root.querySelector('[data-bso-panel="settings"]'), "the shortcut opens the settings panel");
  assert.equal(root.querySelector("[data-bso-overlay-access]").getAttribute("aria-expanded"), "false", "opening a panel closes the shortcut menu");
  assert.equal(live.storageWrites.at(-1).bvState.panelsByVideo["youtube:real-match"].settings, true, "the opened panel preference is saved for this video");
});

test("the popup settings gear toggles the panel and the Panel Controls row stays wired", async () => {
  const popup = await createPopupSession();
  let gear = popup.app.querySelector("[data-bso-settings-toggle]");
  assert.ok(gear, "the header gear renders");
  assert.equal(Boolean(gear.disabled), false, "the gear is enabled on a watch page");
  assert.equal(gear.getAttribute("aria-label"), "Show settings panel");
  assert.equal(gear.className.includes("active"), false, "the gear is inactive while the panel is closed");
  gear.dispatchEvent({ type: "click" });
  assert.equal(popup.sent.at(-1).message.type, "SET_PANELS", "the gear messages the content script");
  assert.equal(popup.sent.at(-1).message.panels.settings, true, "the gear opens the settings panel");
  gear = popup.app.querySelector("[data-bso-settings-toggle]");
  assert.equal(gear.getAttribute("aria-label"), "Hide settings panel");
  assert.equal(gear.className.includes("active"), true, "the gear reflects the open panel");
  gear.dispatchEvent({ type: "click" });
  assert.equal(popup.sent.at(-1).message.panels.settings, false, "the gear closes the panel again");
  assert.equal(popup.app.querySelector("[data-bso-settings-toggle]").getAttribute("aria-label"), "Show settings panel");

  // The disclosure row is the same per-video toggle as the other panels.
  const toggle = popup.app.querySelector("[data-bso-panel-controls-toggle]");
  toggle.dispatchEvent({ type: "click" });
  const settingsToggle = popup.app.querySelector('[aria-label="Toggle Settings"]');
  assert.ok(settingsToggle, "Panel Controls lists a Settings toggle");
  assert.equal(settingsToggle.getAttribute("aria-checked"), "false");
  settingsToggle.dispatchEvent({ type: "click" });
  assert.equal(popup.app.querySelector('[aria-label="Toggle Settings"]').getAttribute("aria-checked"), "true", "the disclosure row opens settings");
  assert.equal(popup.sent.at(-1).message.panels.settings, true);

  // Outside a watch page the gear stays disabled with an honest label.
  const other = await createPopupSession({ tabUrl: "https://example.com/", tabTitle: "Example", videoInfo: null });
  const offPageGear = other.app.querySelector("[data-bso-settings-toggle]");
  assert.equal(Boolean(offPageGear.disabled), true, "settings is disabled without a watch page");
  assert.equal(offPageGear.getAttribute("aria-label"), "Settings unavailable here");
});

test("first-open settings placement cascades below an already-open feed panel", async () => {
  const slotRects = {
    feed: { left: 336, top: 16, width: 288, height: 180 },
    stats: { left: 16, top: 58, width: 288, height: 210 },
    settings: { left: 336, top: 58, width: 288, height: 170 }
  };
  const originalAppend = FakeNode.prototype.appendChild;
  FakeNode.prototype.appendChild = function (child) {
    originalAppend.call(this, child);
    if (child && typeof child.getAttribute === "function") {
      const panelId = child.getAttribute("data-bso-panel");
      if (panelId && slotRects[panelId]) child.rect = Object.assign({}, slotRects[panelId]);
      else if (child.getAttribute("data-bso-runtime-phase") != null) child.rect = { left: 0, top: 0, width: 640, height: 560 };
    }
    return child;
  };
  try {
    const live = await createSession({ storedState: { videoKey: "youtube:real-match", enabled: true, seeded: false } });
    live.overlayRoot().rect = { left: 0, top: 0, width: 640, height: 560 };
    live.flushStorage();
    live.onMessage({ type: "SET_PANELS", panels: { feed: true, settings: true }, requestId: "settings-stack-feed-1" });
    const root = live.overlayRoot();
    const settings = root.querySelector('[data-bso-panel="settings"]');
    const feed = root.querySelector('[data-bso-panel="feed"]');
    assert.ok(feed, "the stroke feed is open before settings");
    assert.ok(settings, "the settings panel mounts beside the feed");
    const rectOf = (node) => ({ left: parseFloat(node.style.left), top: parseFloat(node.style.top), width: parseFloat(node.style.width), height: parseFloat(node.style.height) });
    const intersects = (a, b) => a.left < b.left + b.width - 1e-9 && b.left < a.left + a.width - 1e-9 && a.top < b.top + b.height - 1e-9 && b.top < a.top + a.height - 1e-9;
    const feedRect = rectOf(feed);
    const settingsRect = rectOf(settings);
    assert.ok(settingsRect.top >= feedRect.top + feedRect.height + 12 - 1e-6, `settings stacks below the feed (settings top ${settingsRect.top}, feed bottom ${feedRect.top + feedRect.height})`);
    assert.equal(intersects(settingsRect, feedRect), false, "the first-open settings panel never covers the feed content");
    assert.ok(settingsRect.top + settingsRect.height <= 560 - 72 + 1e-9, "the stacked settings panel clears the player control strip");
    const stored = live.storageWrites.at(-1).bvState;
    assert.equal(stored.panelLayouts.settings, undefined, "the cascade never persists a settings layout");
    assert.ok(!stored.panelLayoutsByVideo["youtube:real-match"] || !stored.panelLayoutsByVideo["youtube:real-match"].settings, "the cascade writes no per-video settings layout");

    // The placement is deterministic per render while the feed stays open.
    live.onMessage({ type: "SET_PANELS", panels: { feed: true, settings: true }, requestId: "settings-stack-feed-2" });
    const rerendered = rectOf(live.overlayRoot().querySelector('[data-bso-panel="settings"]'));
    assert.equal(rerendered.top, settingsRect.top, "a rerender lands the settings panel at the same stacked spot");
    assert.equal(live.storageWrites.at(-1).bvState.panelLayouts.settings, undefined, "rerenders never persist the stacked offset either");
  } finally {
    FakeNode.prototype.appendChild = originalAppend;
  }
});

test("first-open settings placement stays in its own slot beside the open stats panel", async () => {
  const slotRects = {
    stats: { left: 16, top: 58, width: 288, height: 210 },
    settings: { left: 336, top: 58, width: 288, height: 170 }
  };
  const originalAppend = FakeNode.prototype.appendChild;
  FakeNode.prototype.appendChild = function (child) {
    originalAppend.call(this, child);
    if (child && typeof child.getAttribute === "function") {
      const panelId = child.getAttribute("data-bso-panel");
      if (panelId && slotRects[panelId]) child.rect = Object.assign({}, slotRects[panelId]);
      else if (child.getAttribute("data-bso-runtime-phase") != null) child.rect = { left: 0, top: 0, width: 640, height: 560 };
    }
    return child;
  };
  try {
    const live = await createSession({ storedState: { videoKey: "youtube:real-match", enabled: true, seeded: false } });
    live.overlayRoot().rect = { left: 0, top: 0, width: 640, height: 560 };
    live.flushStorage();
    live.onMessage({ type: "SET_PANELS", panels: { stats: true, settings: true }, requestId: "settings-stack-stats-1" });
    const root = live.overlayRoot();
    const settings = root.querySelector('[data-bso-panel="settings"]');
    const stats = root.querySelector('[data-bso-panel="stats"]');
    assert.ok(stats, "the rally stats panel is open first");
    assert.ok(settings, "the settings panel mounts beside the stats panel");
    const rectOf = (node) => ({ left: parseFloat(node.style.left), top: parseFloat(node.style.top), width: parseFloat(node.style.width), height: parseFloat(node.style.height) });
    const intersects = (a, b) => a.left < b.left + b.width - 1e-9 && b.left < a.left + a.width - 1e-9 && a.top < b.top + b.height - 1e-9 && b.top < a.top + a.height - 1e-9;
    const settingsRect = rectOf(settings);
    assert.equal(intersects(settingsRect, rectOf(stats)), false, "settings first-opens clear of the stats panel");
    assert.ok(Math.abs(settingsRect.top - 58) < 1e-6, "settings keeps its default slot when nothing occupies it");
    assert.ok(settingsRect.top + settingsRect.height <= 560 - 72 + 1e-9, "the slotted settings panel clears the player control strip");
    assert.equal(live.storageWrites.at(-1).bvState.panelLayouts.settings, undefined, "an unstacked first open persists no layout either");
  } finally {
    FakeNode.prototype.appendChild = originalAppend;
  }
});

test("first-open settings placement falls through to the free column when the below-occupant cascade cannot fit", async () => {
  const emulation = { width: 640, height: 560, feed: null, stats: null, manual: null };
  const originalAppend = FakeNode.prototype.appendChild;
  FakeNode.prototype.appendChild = function (child) {
    originalAppend.call(this, child);
    if (child && typeof child.getAttribute === "function") {
      const panelId = child.getAttribute("data-bso-panel");
      const rightColumnLeft = emulation.width - 16 - 288;
      let rect = null;
      if (panelId === "settings") rect = { left: rightColumnLeft, top: 58, width: 288, height: 190 };
      else if (panelId === "feed" && emulation.feed) rect = { left: rightColumnLeft, top: 16, width: 288, height: emulation.feed };
      else if (panelId === "stats" && emulation.stats) rect = { left: 16, top: 58, width: 288, height: emulation.stats };
      else if (panelId === "manual" && emulation.manual) rect = { left: emulation.width - 16 - 380, top: 16, width: 380, height: emulation.manual };
      if (rect) child.rect = Object.assign({}, rect);
      else if (child.getAttribute("data-bso-runtime-phase") != null) child.rect = { left: 0, top: 0, width: emulation.width, height: emulation.height };
    }
    return child;
  };
  const rectOf = (node) => ({ left: parseFloat(node.style.left), top: parseFloat(node.style.top), width: parseFloat(node.style.width), height: parseFloat(node.style.height) });
  const intersects = (a, b) => a.left < b.left + b.width - 1e-9 && b.left < a.left + a.width - 1e-9 && a.top < b.top + b.height - 1e-9 && b.top < a.top + a.height - 1e-9;
  const openWith = async ({ width, height, feed = null, stats = null, manual = null }) => {
    Object.assign(emulation, { width, height, feed, stats, manual });
    const live = await createSession({ storedState: { videoKey: "youtube:real-match", enabled: true, seeded: false } });
    live.overlayRoot().rect = { left: 0, top: 0, width, height };
    live.flushStorage();
    if (manual) live.onMessage({ type: "OPEN_LABELING", requestId: "settings-ladder-manual-1" });
    live.onMessage({ type: "SET_PANELS", panels: { feed: !!feed, stats: !!stats, settings: true }, requestId: "settings-ladder-open-1" });
    return live;
  };
  try {
    // A tall stroke feed on a mid-height player leaves no room below it, so
    // first-open settings must seed into the free left column instead.
    const mid = await openWith({ width: 640, height: 560, feed: 330 });
    const midRoot = mid.overlayRoot();
    const midSettings = rectOf(midRoot.querySelector('[data-bso-panel="settings"]'));
    const midFeed = rectOf(midRoot.querySelector('[data-bso-panel="feed"]'));
    assert.ok(Math.abs(midFeed.top - 16) < 1e-3, "the feed keeps its own slot");
    assert.ok(Math.abs(midSettings.left - 16) < 1e-3, `settings seeds into the free left column (left ${midSettings.left})`);
    assert.ok(Math.abs(midSettings.top - 58) < 1e-3, `settings uses the column's top slot (top ${midSettings.top})`);
    assert.equal(intersects(midSettings, midFeed), false, "the left-column settings panel never covers the feed");
    assert.ok(midSettings.top + midSettings.height <= 560 - 72 + 1e-9, "the left-column placement clears the player control strip");
    assert.equal(mid.storageWrites.at(-1).bvState.panelLayouts.settings, undefined, "the column fall-through persists no layout");

    // The same fall-through on a smaller player where even less room exists.
    const small = await openWith({ width: 640, height: 480, feed: 300 });
    const smallRoot = small.overlayRoot();
    const smallSettings = rectOf(smallRoot.querySelector('[data-bso-panel="settings"]'));
    const smallFeed = rectOf(smallRoot.querySelector('[data-bso-panel="feed"]'));
    assert.ok(Math.abs(smallSettings.left - 16) < 1e-3, `settings falls through to the free column on the small player (left ${smallSettings.left})`);
    assert.ok(Math.abs(smallSettings.top - 58) < 1e-3, "the fall-through keeps the column's top slot");
    assert.equal(intersects(smallSettings, smallFeed), false, "the small-player fall-through still never covers the feed");
    assert.ok(smallSettings.top + smallSettings.height <= 480 - 72 + 1e-9, "the small-player placement clears the player control strip");
    assert.equal(small.storageWrites.at(-1).bvState.panelLayouts.settings, undefined, "the small-player fall-through persists no layout");

    // Mid-labeling the full-height manual panel also leaves the left column
    // free on a wide player, so settings seeds there instead of over the form.
    const manual = await openWith({ width: 1280, height: 560, manual: 460 });
    const manualRoot = manual.overlayRoot();
    const manualSettings = rectOf(manualRoot.querySelector('[data-bso-panel="settings"]'));
    const manualPanel = rectOf(manualRoot.querySelector('[data-bso-panel="manual"]'));
    assert.ok(Math.abs(manualSettings.left - 16) < 1e-3, `settings seeds into the left column beside manual labeling (left ${manualSettings.left})`);
    assert.ok(Math.abs(manualSettings.top - 58) < 1e-3, "the manual-labeling fall-through uses the column's top slot");
    assert.equal(intersects(manualSettings, manualPanel), false, "settings never covers the manual labeling form");
    assert.ok(manualSettings.top + manualSettings.height <= 560 - 72 + 1e-9, "the manual-labeling placement clears the player control strip");
    assert.equal(manual.storageWrites.at(-1).bvState.panelLayouts.settings, undefined, "the manual-labeling fall-through persists no layout");
  } finally {
    FakeNode.prototype.appendChild = originalAppend;
  }
});

test("first-open settings placement cascades below the opposite column's occupant when its top slot is taken", async () => {
  const emulation = { width: 640, height: 560, feed: 330, stats: 210, manual: null };
  const originalAppend = FakeNode.prototype.appendChild;
  FakeNode.prototype.appendChild = function (child) {
    originalAppend.call(this, child);
    if (child && typeof child.getAttribute === "function") {
      const panelId = child.getAttribute("data-bso-panel");
      const rightColumnLeft = emulation.width - 16 - 288;
      let rect = null;
      if (panelId === "settings") rect = { left: rightColumnLeft, top: 58, width: 288, height: 190 };
      else if (panelId === "feed" && emulation.feed) rect = { left: rightColumnLeft, top: 16, width: 288, height: emulation.feed };
      else if (panelId === "stats" && emulation.stats) rect = { left: 16, top: 58, width: 288, height: emulation.stats };
      if (rect) child.rect = Object.assign({}, rect);
      else if (child.getAttribute("data-bso-runtime-phase") != null) child.rect = { left: 0, top: 0, width: emulation.width, height: emulation.height };
    }
    return child;
  };
  try {
    const live = await createSession({ storedState: { videoKey: "youtube:real-match", enabled: true, seeded: false } });
    live.overlayRoot().rect = { left: 0, top: 0, width: 640, height: 560 };
    live.flushStorage();
    live.onMessage({ type: "SET_PANELS", panels: { feed: true, stats: true, settings: true }, requestId: "settings-ladder-both-1" });
    const root = live.overlayRoot();
    const rectOf = (node) => ({ left: parseFloat(node.style.left), top: parseFloat(node.style.top), width: parseFloat(node.style.width), height: parseFloat(node.style.height) });
    const intersects = (a, b) => a.left < b.left + b.width - 1e-9 && b.left < a.left + a.width - 1e-9 && a.top < b.top + b.height - 1e-9 && b.top < a.top + a.height - 1e-9;
    const settingsRect = rectOf(root.querySelector('[data-bso-panel="settings"]'));
    const feedRect = rectOf(root.querySelector('[data-bso-panel="feed"]'));
    const statsRect = rectOf(root.querySelector('[data-bso-panel="stats"]'));
    assert.ok(Math.abs(settingsRect.left - 16) < 1e-3, `settings uses the opposite column (left ${settingsRect.left})`);
    assert.ok(Math.abs(settingsRect.top - (statsRect.top + statsRect.height + 12)) < 1e-3, `settings stacks below the opposite column's stats panel (top ${settingsRect.top}, stats bottom ${statsRect.top + statsRect.height})`);
    assert.equal(intersects(settingsRect, statsRect), false, "settings never covers the stats panel");
    assert.equal(intersects(settingsRect, feedRect), false, "settings never covers the feed panel");
    assert.ok(settingsRect.top + settingsRect.height <= 560 - 72 + 1e-9, "the below-stats placement clears the player control strip");
    assert.equal(live.storageWrites.at(-1).bvState.panelLayouts.settings, undefined, "the below-occupant mirror placement persists no layout");
  } finally {
    FakeNode.prototype.appendChild = originalAppend;
  }
});

test("first-open settings placement accepts the clamped opposite-column spot when it clears the occupant", async () => {
  const emulation = { width: 640, height: 560, feed: 330, stats: 222, manual: null };
  const originalAppend = FakeNode.prototype.appendChild;
  FakeNode.prototype.appendChild = function (child) {
    originalAppend.call(this, child);
    if (child && typeof child.getAttribute === "function") {
      const panelId = child.getAttribute("data-bso-panel");
      const rightColumnLeft = emulation.width - 16 - 288;
      let rect = null;
      if (panelId === "settings") rect = { left: rightColumnLeft, top: 58, width: 288, height: 190 };
      else if (panelId === "feed" && emulation.feed) rect = { left: rightColumnLeft, top: 16, width: 288, height: emulation.feed };
      else if (panelId === "stats" && emulation.stats) rect = { left: 16, top: 58, width: 288, height: emulation.stats };
      if (rect) child.rect = Object.assign({}, rect);
      else if (child.getAttribute("data-bso-runtime-phase") != null) child.rect = { left: 0, top: 0, width: emulation.width, height: emulation.height };
    }
    return child;
  };
  try {
    const live = await createSession({ storedState: { videoKey: "youtube:real-match", enabled: true, seeded: false } });
    live.overlayRoot().rect = { left: 0, top: 0, width: 640, height: 560 };
    live.flushStorage();
    live.onMessage({ type: "SET_PANELS", panels: { feed: true, stats: true, settings: true }, requestId: "settings-ladder-band-1" });
    const root = live.overlayRoot();
    const rectOf = (node) => ({ left: parseFloat(node.style.left), top: parseFloat(node.style.top), width: parseFloat(node.style.width), height: parseFloat(node.style.height) });
    const intersects = (a, b) => a.left < b.left + b.width - 1e-9 && b.left < a.left + a.width - 1e-9 && a.top < b.top + b.height - 1e-9 && b.top < a.top + a.height - 1e-9;
    const settingsRect = rectOf(root.querySelector('[data-bso-panel="settings"]'));
    const feedRect = rectOf(root.querySelector('[data-bso-panel="feed"]'));
    const statsRect = rectOf(root.querySelector('[data-bso-panel="stats"]'));
    const boundTop = 560 - 190 - 12 - 72;
    assert.ok(Math.abs(settingsRect.left - 16) < 1e-3, `settings uses the opposite column (left ${settingsRect.left})`);
    assert.ok(Math.abs(settingsRect.top - boundTop) < 1e-3, `the 12px-gap request clamps and is accepted at the bound (top ${settingsRect.top}, bound ${boundTop})`);
    assert.ok(settingsRect.top >= statsRect.top + statsRect.height - 1e-6, "the clamped spot still clears the stats occupant");
    assert.equal(intersects(settingsRect, statsRect), false, "settings never covers the stats panel");
    assert.equal(intersects(settingsRect, feedRect), false, "settings never covers the feed panel");
    assert.ok(settingsRect.top + settingsRect.height <= 560 - 72 + 1e-9, "the clamped spot clears the player control strip");
    assert.equal(live.storageWrites.at(-1).bvState.panelLayouts.settings, undefined, "the clamped-accepted placement persists no layout");
  } finally {
    FakeNode.prototype.appendChild = originalAppend;
  }
});

test("first-open settings placement opens above a mid-column occupant instead of covering it", async () => {
  const emulation = { width: 640, height: 560, feed: 160, feedTop: 210, stats: 230, manual: null };
  const originalAppend = FakeNode.prototype.appendChild;
  FakeNode.prototype.appendChild = function (child) {
    originalAppend.call(this, child);
    if (child && typeof child.getAttribute === "function") {
      const panelId = child.getAttribute("data-bso-panel");
      const rightColumnLeft = emulation.width - 16 - 288;
      let rect = null;
      if (panelId === "settings") rect = { left: rightColumnLeft, top: 58, width: 288, height: 190 };
      else if (panelId === "feed" && emulation.feed) rect = { left: rightColumnLeft, top: emulation.feedTop, width: 288, height: emulation.feed };
      else if (panelId === "stats" && emulation.stats) rect = { left: 16, top: 58, width: 288, height: emulation.stats };
      if (rect) child.rect = Object.assign({}, rect);
      else if (child.getAttribute("data-bso-runtime-phase") != null) child.rect = { left: 0, top: 0, width: emulation.width, height: emulation.height };
    }
    return child;
  };
  try {
    const live = await createSession({ storedState: { videoKey: "youtube:real-match", enabled: true, seeded: false } });
    live.overlayRoot().rect = { left: 0, top: 0, width: 640, height: 560 };
    live.flushStorage();
    live.onMessage({ type: "SET_PANELS", panels: { feed: true, stats: true, settings: true }, requestId: "settings-ladder-above-1" });
    const root = live.overlayRoot();
    const rectOf = (node) => ({ left: parseFloat(node.style.left), top: parseFloat(node.style.top), width: parseFloat(node.style.width), height: parseFloat(node.style.height) });
    const intersects = (a, b) => a.left < b.left + b.width - 1e-9 && b.left < a.left + a.width - 1e-9 && a.top < b.top + b.height - 1e-9 && b.top < a.top + a.height - 1e-9;
    const settingsRect = rectOf(root.querySelector('[data-bso-panel="settings"]'));
    const feedRect = rectOf(root.querySelector('[data-bso-panel="feed"]'));
    const statsRect = rectOf(root.querySelector('[data-bso-panel="stats"]'));
    assert.ok(Math.abs(settingsRect.left - 336) < 1e-3, `settings stays in the default column (left ${settingsRect.left})`);
    assert.ok(Math.abs(settingsRect.top - 12) < 1e-3, `settings opens above the dragged feed at the top margin (top ${settingsRect.top})`);
    assert.ok(settingsRect.top + settingsRect.height <= feedRect.top - 1e-6, "the settings panel clears the mid-column feed");
    assert.equal(intersects(settingsRect, feedRect), false, "settings never covers the dragged feed");
    assert.equal(intersects(settingsRect, statsRect), false, "settings never covers the stats panel");
    assert.ok(settingsRect.top + settingsRect.height <= 560 - 72 + 1e-9, "the above-occupant spot clears the player control strip");
    assert.equal(live.storageWrites.at(-1).bvState.panelLayouts.settings, undefined, "the above-occupant placement persists no layout");
  } finally {
    FakeNode.prototype.appendChild = originalAppend;
  }
});

test("first-open settings placement clamps as last resort only when no column is free", async () => {
  const emulation = { width: 640, height: 480, feed: 300, stats: 210, manual: null };
  const originalAppend = FakeNode.prototype.appendChild;
  FakeNode.prototype.appendChild = function (child) {
    originalAppend.call(this, child);
    if (child && typeof child.getAttribute === "function") {
      const panelId = child.getAttribute("data-bso-panel");
      const rightColumnLeft = emulation.width - 16 - 288;
      let rect = null;
      if (panelId === "settings") rect = { left: rightColumnLeft, top: 58, width: 288, height: 190 };
      else if (panelId === "feed" && emulation.feed) rect = { left: rightColumnLeft, top: 16, width: 288, height: emulation.feed };
      else if (panelId === "stats" && emulation.stats) rect = { left: 16, top: 58, width: 288, height: emulation.stats };
      if (rect) child.rect = Object.assign({}, rect);
      else if (child.getAttribute("data-bso-runtime-phase") != null) child.rect = { left: 0, top: 0, width: emulation.width, height: emulation.height };
    }
    return child;
  };
  try {
    const live = await createSession({ storedState: { videoKey: "youtube:real-match", enabled: true, seeded: false } });
    live.overlayRoot().rect = { left: 0, top: 0, width: 640, height: 480 };
    live.flushStorage();
    live.onMessage({ type: "SET_PANELS", panels: { feed: true, stats: true, settings: true }, requestId: "settings-ladder-resort-1" });
    const root = live.overlayRoot();
    const rectOf = (node) => ({ left: parseFloat(node.style.left), top: parseFloat(node.style.top), width: parseFloat(node.style.width), height: parseFloat(node.style.height) });
    const settingsRect = rectOf(root.querySelector('[data-bso-panel="settings"]'));
    assert.ok(Math.abs(settingsRect.left - 336) < 1e-3, `settings stays in its default column (left ${settingsRect.left})`);
    assert.ok(Math.abs(settingsRect.top + settingsRect.height - (480 - 72 - 12)) < 1e-3, `the last resort lowers the panel to the overlay bound (bottom ${settingsRect.top + settingsRect.height})`);
    assert.ok(settingsRect.top + settingsRect.height <= 480 - 72 + 1e-9, "the last-resort placement still clears the player control strip");
    assert.equal(live.storageWrites.at(-1).bvState.panelLayouts.settings, undefined, "the last-resort clamp persists no layout");
  } finally {
    FakeNode.prototype.appendChild = originalAppend;
  }
});

// Accepted estimate-review specification: annotation replay proves intake and human
// review, never detector accuracy. This test owns the content intake journey.
test("completed annotation estimates become pending video-local drafts without replay or playback writes", async () => {
  const { estimateReplay } = await import('./support/estimate-replay.mjs');
  const { timeline, views } = await estimateReplay();
  const completed = views.find(view => view.result.rallyEnd.status === 'completed');
  const nextActive = views.find(view => view.result.rally.status === 'in_progress' && view.result.rallyEnd.status === 'completed');
  assert.ok(completed && nextActive, 'real composition must complete a rally and then start another');
  const apiSession = await createSession();
  const api = apiSession.context.BVRallyLabeler;
  const videoKey = apiSession.context.BVState.videoKeyForUrl(timeline.url);
  const review = api.createDocument({ sourceId: 'annotated-review', videoKey: videoKey, startSec: timeline.window.start, endSec: timeline.window.end });
  const storedState = { videoKey: videoKey, enabled: true, settings: { rallyLabelerEnabled: true }, rallyReviewsByVideo: { [videoKey]: review } };
  const session = await createSession({ videoUrl: timeline.url, storedState });
  session.flushStorage();
  const panel = () => session.overlayRoot().querySelector('[data-bso-panel="rallyLabeler"]');
  const action = () => panel().querySelector('[data-bso-rally-add-estimate]');
  const saved = () => session.storageWrites.filter(x => x.bvState).at(-1).bvState;
  const doc = () => saved().rallyReviewsByVideo[videoKey];
  let playbackWrites = 0;
  for (const key of ['currentTime', 'paused', 'muted', 'playbackRate', 'src']) {
    let value = session.video[key];
    Object.defineProperty(session.video, key, { configurable: true, get: () => value, set: next => { playbackWrites++; value = next; } });
  }
  assert.equal(action().disabled, true);
  for (const view of views) {
    session.publishRuntimeView(view);
    if (view === completed) break;
  }
  assert.equal(action().disabled, false, 'completed annotation replay enables intake');
  const countsBefore = saved().rally;
  action().dispatchEvent({ type: 'click' });
  assert.equal(doc().intervals.length, 1);
  const interval = doc().intervals[0];
  assert.equal(interval.action, 'unresolved');
  assert.equal(interval.comment, '');
  assert.equal(interval.verifier, '');
  assert.equal(interval.verifiedAt, '');
  assert.ok(Math.abs(interval.original.startSec - timeline.rallyActive[0].start) <= 2, 'proposal start remains near the annotated first rally');
  assert.ok(Math.abs(interval.original.endSec - timeline.rallyActive[0].end) <= 3, 'proposal end remains near the annotated first rally');
  assert.equal(saved().rally, countsBefore, 'intake does not change the live count');
  assert.equal(panel().querySelector('[data-bso-rally-complete]').getAttribute('data-bso-rally-complete'), 'false');
  session.publishRuntimeView(nextActive);
  assert.equal(action().disabled, true, 'the second active rally does not mix its start with the previous end');
  const writes = session.storageWrites.length;
  action().dispatchEvent({ type: 'click' });
  assert.equal(session.storageWrites.length, writes, 'even an old retained button cannot repeat intake');
  assert.equal(doc().intervals.length, 1);

  const edit = panel().querySelector('[data-bso-rally-start-input]');
  edit.value = String(interval.original.startSec + .25);
  edit.dispatchEvent({ type: 'change', target: edit });
  let editor = panel().querySelector('[data-bso-rally-editor]');
  editor.querySelector('[data-bso-rally-comment]').value = 'Boundary checked against annotation metadata.';
  editor.querySelector('[data-bso-rally-verifier]').value = 'annotation-reviewer';
  editor.querySelector('[data-bso-rally-date]').value = '2026-09-20';
  buttonWithText(editor, 'Save correction').dispatchEvent({ type: 'click' });
  const corrected = JSON.stringify(doc().intervals[0]);
  session.publishRuntimeView(completed);
  assert.equal(action().disabled, true);
  assert.equal(JSON.stringify(doc().intervals[0]), corrected, 'repeat evidence cannot overwrite the correction');
  assert.equal(doc().intervals[0].original.startSec, interval.original.startSec);
  assert.equal(api.completion(doc()).complete, true, 'existing verified gate accepts human correction evidence');
  buttonWithText(panel(), 'Export verified JSON').dispatchEvent({ type: 'click' });
  const exported = session.context.__BV_CONTENT_SINGLETON_V1__.lastRallyExportJson;
  assert.ok(exported, 'the existing verified export action produces JSON for the reviewed estimate');
  assert.equal(api.serialize(api.parse(exported, { videoKey: videoKey }).document), exported);

  editor = panel().querySelector('[data-bso-rally-editor]');
  buttonWithText(editor, 'Remove false positive').dispatchEvent({ type: 'click' });
  assert.equal(doc().intervals[0].action, 'removal');
  const removed = JSON.stringify(doc());
  session.publishRuntimeView(completed);
  action().dispatchEvent({ type: 'click' });
  assert.equal(JSON.stringify(doc()), removed);
  assert.equal(playbackWrites, 0, 'all intake, review, removal and repeat delivery leave playback untouched');

  const reloaded = await createSession({ videoUrl: timeline.url, storedState: saved() });
  reloaded.flushStorage();
  reloaded.publishRuntimeView(completed);
  assert.equal(reloaded.overlayRoot().querySelector('[data-bso-rally-add-estimate]').disabled, true, 'reload preserves the removal and receipt');
  const sameRange = structuredClone(completed);
  sameRange.result.rallyEnd.rally_id = 'new-session-same-range';
  reloaded.publishRuntimeView(sameRange);
  assert.equal(reloaded.overlayRoot().querySelector('[data-bso-rally-add-estimate]').disabled, true, 'identical original bounds cannot resurrect the removal under another result id');

  const fresh = await createSession({ videoUrl: timeline.url, storedState });
  fresh.flushStorage();
  fresh.publishRuntimeView(nextActive);
  fresh.overlayRoot().querySelector('[data-bso-rally-add-estimate]').dispatchEvent({ type: 'click' });
  const captured = fresh.storageWrites.filter(x => x.bvState).at(-1).bvState.rallyReviewsByVideo[videoKey].intervals[0];
  assert.equal(captured.original.startSec, interval.original.startSec, 'saving during the second rally uses the completed record start');
  assert.equal(captured.original.endSec, interval.original.endSec);
  const secondCompleted = views.find(view => view.result.rallyEnd.status === 'completed' && view.result.rallyEnd.rally_id !== completed.result.rallyEnd.rally_id);
  assert.ok(secondCompleted, 'the committed replay completes another rally');
  fresh.publishRuntimeView(secondCompleted);
  assert.equal(fresh.overlayRoot().querySelector('[data-bso-rally-add-estimate]').disabled, false);
  fresh.overlayRoot().querySelector('[data-bso-rally-add-estimate]').dispatchEvent({ type: 'click' });
  const twoDrafts = fresh.storageWrites.filter(x => x.bvState).at(-1).bvState.rallyReviewsByVideo[videoKey].intervals;
  assert.equal(twoDrafts.length, 2, 'a different completed rally can be saved separately');
  assert.ok(twoDrafts[1].original.startSec > twoDrafts[0].original.endSec);
  assert.equal(twoDrafts[1].action, 'unresolved');
  const latePublish = fresh.runtimePublisher();
  fresh.context.location.href = 'https://www.youtube.com/watch?v=other-match';
  fresh.emitWindow('yt-navigate-finish');
  const phaseAfterNavigation = fresh.host().getAttribute('data-bso-runtime-phase');
  latePublish({ ...completed, phase: 'fallback' });
  const foreignAction = fresh.overlayRoot().querySelector('[data-bso-rally-add-estimate]');
  assert.ok(!foreignAction || foreignAction.disabled, 'late old-video delivery cannot cross navigation');
  assert.equal(fresh.host().getAttribute('data-bso-runtime-phase'), phaseAfterNavigation, 'the old runtime callback cannot update diagnostics after navigation');
});

// The estimate-review specification excludes stale, unfinished, fallback, fixture and foreign
// evidence. This test owns the rejection matrix at the intake interface.
test("estimate intake rejects unsafe evidence and retains receipts across undo", async () => {
  const { estimateReplay } = await import('./support/estimate-replay.mjs');
  const { timeline, views } = await estimateReplay();
  const completed = views.find(view => view.result.rallyEnd.status === 'completed');
  const session = await createSession();
  const api = session.context.BVRallyLabeler;
  const videoKey = session.context.BVState.videoKeyForUrl(timeline.url);
  const review = api.createDocument({ sourceId: 'rejection-review', videoKey: videoKey, startSec: timeline.window.start, endSec: timeline.window.end });
  const context = { videoKey: videoKey, sessionId: 'test-session' };
  assert.equal(api.latestEstimate(review, completed, context).ok, true);
  const mutations = [
    x => { x.stale = true; }, x => { x.phase = 'fallback'; }, x => { x.inference = false; },
    x => { x.fallbacks = ['backend-unavailable']; }, x => { x.analyzer = 'fixture-probe-v1'; },
    x => { x.result.kind = 'runtime-integration-probe'; }, x => { x.result.runtimeIntegrationTest = true; },
    x => { x.sessionId = 'previous-session'; }, x => { x.result.rallyEnd.status = 'in_progress'; },
    x => { delete x.result.rallyEnd.start_media_time; }, x => { x.result.rallyEnd.end_media_time = null; },
    x => { x.result.rallyEnd.start_media_time = timeline.window.start - 1; },
    x => { x.result.rallyEnd.end_media_time = timeline.window.end + 1; },
    x => { x.currentMediaTime = timeline.window.start; }
  ];
  for (const mutate of mutations) {
    const view = structuredClone(completed); mutate(view);
    assert.equal(api.latestEstimate(review, view, context).ok, false, mutate.toString());
  }
  assert.equal(api.latestEstimate(review, completed, { ...context, videoKey: 'youtube:other' }).ok, false);
  const active = await createSession({ videoUrl: timeline.url, storedState: { videoKey: videoKey, enabled: true, settings: { rallyLabelerEnabled: true }, rallyReviewsByVideo: { [videoKey]: review } } });
  active.flushStorage(); active.publishRuntimeView(completed);
  active.overlayRoot().querySelector('[data-bso-rally-add-estimate]').dispatchEvent({ type: 'click' });
  buttonWithText(active.overlayRoot(), 'Undo').dispatchEvent({ type: 'click' });
  active.publishRuntimeView(completed);
  assert.equal(active.overlayRoot().querySelector('[data-bso-rally-add-estimate]').disabled, true, 'undo cannot make repeated evidence restore a deleted draft');
  const state = active.storageWrites.filter(x => x.bvState).at(-1).bvState;
  assert.equal(state.rallyReviewsByVideo[videoKey].intervals.length, 0);
  assert.ok(Object.keys(state.rallyEstimateReceiptsByVideo[videoKey]).length > 0);
});

test("verified review blocks overlapping drafts after import and undo, with non-seeking focus for either rally", async () => {
  const videoKey = "youtube:real-match";
  const review = rallyModel.normalizeDocument({
    source: { id: "match", videoKey, videoUrl: "https://www.youtube.com/watch?v=real-match", reviewWindow: { startSec: 100, endSec: 220 } },
    intervals: [[110, 114.5], [112, 116]].map(([startSec, endSec]) => ({
      original: { startSec, endSec }, action: "approve", verifier: "reviewer", verifiedAt: "2026-09-20"
    }))
  });
  const session = await createSession({ storedState: { videoKey, settings: { rallyLabelerEnabled: true }, rallyReviewsByVideo: { [videoKey]: review } } });
  session.flushStorage();
  const panel = () => session.overlayRoot().querySelector('[data-bso-panel="rallyLabeler"]');
  const verified = () => buttonWithText(panel(), "Export verified JSON");
  const click = node => node.dispatchEvent({ type: "click" });
  const exported = () => session.context.__BV_CONTENT_SINGLETON_V1__.lastRallyExportJson;
  assert.equal(verified().disabled, true);
  click(verified());
  assert.ok(!exported());
  click(buttonWithText(panel(), "Export draft JSON"));
  const draft = exported();
  assert.equal(JSON.parse(draft).intervals.length, 2);
  click(buttonWithText(panel(), "Import review JSON"));
  const input = session.documentRef.querySelector("[data-bso-rally-import-input]");
  input.files = [{ name: "match.rally-review.json", text: async () => draft }];
  input.dispatchEvent({ type: "change", target: input });
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(session.context.BVRallyLabeler.serialize(session.storageWrites.at(-1).bvState.rallyReviewsByVideo[videoKey]), draft);
  assert.equal(verified().disabled, true);
  const time = session.video.currentTime;
  for (const [id, range] of [["match:rally-001", "1:50.000–1:54.500"], ["match:rally-002", "1:52.000–1:56.000"]]) {
    click(buttonWithText(panel().querySelector(".bv-rally-overlap"), `${id} · ${range}`));
    await new Promise(resolve => setTimeout(resolve, 0));
    const editor = panel().querySelector(`[data-bso-rally-editor="${id}"]`);
    assert.equal(editor.querySelector("[data-bso-rally-comment]").focused, true);
    assert.equal(session.video.currentTime, time);
  }
  const start = panel().querySelector("[data-bso-rally-start-input]");
  start.value = "114.5";
  start.dispatchEvent({ type: "change", target: start });
  assert.equal(verified().disabled, true, "a touching correction needs evidence");
  panel().querySelector("[data-bso-rally-comment]").value = "Next serve starts at the previous end.";
  panel().querySelector("[data-bso-rally-verifier]").value = "reviewer";
  click(buttonWithText(panel(), "Save correction"));
  assert.equal(Boolean(verified().disabled), false);
  click(verified());
  const corrected = JSON.parse(exported()).intervals[1];
  assert.equal(corrected.original.startSec, 112);
  assert.equal(corrected.corrected.startSec, 114.5);
  click(panel().querySelector("[data-bso-rally-undo]"));
  click(panel().querySelector("[data-bso-rally-undo]"));
  assert.ok(panel().querySelector(".bv-rally-overlap"));
  const remove = () => click(buttonWithText(panel(), "Remove false positive"));
  remove();
  assert.equal(verified().disabled, true, "removal without a comment is not evidence");
  panel().querySelector("[data-bso-rally-comment]").value = "Duplicate proposal for the same rally.";
  remove();
  assert.equal(Boolean(verified().disabled), false);
  click(verified());
  assert.deepEqual(JSON.parse(exported()).intervals.map(row => row.action), ["approve", "removal"]);
  click(panel().querySelector("[data-bso-rally-undo]"));
  assert.equal(verified().disabled, true);
  assert.ok(panel().querySelector(".bv-rally-overlap"));
  click(panel().querySelector("[data-bso-rally-redo]"));
  assert.equal(Boolean(verified().disabled), false);
});

// First-three review uses the same saved shots as ordinary labeling, never a second set.
test("doubles labels allow every hitter, preserve drafts and revoke confirmation even after undo", async () => {
  const videoKey = "youtube:real-match";
  const review = {
    source: { id: "club", videoKey, videoUrl: "https://www.youtube.com/watch?v=real-match", reviewWindow: { startSec: 0, endSec: 30 } },
    intervals: [10, 20].map((startSec, i) => ({ id: "r" + (i + 1), original: { startSec, endSec: startSec + 10 },
      action: "approve", comment: "Serve to rally end", verifier: "reviewer", verifiedAt: "2026-10-03" }))
  };
  const labels = ["Serve", "Lift", "Smash"].map((shot, i) => ({ eventId: `s${i}`, shot, player: ["A1", "B2", "A2"][i], startSec: 10 + i, source: "manual" }));
  labels.push({ eventId: "fourth", shot: "Drive", player: "B2", startSec: 13, source: "manual" });
  const live = await createSession({ useWorker: true, storedState: { videoKey, enabled: true, labeling: true, settings: { rallyLabelerEnabled: true },
    rallyReviewsByVideo: { [videoKey]: rallyModel.normalizeDocument(review) }, manualLabelsByVideo: { [videoKey]: labels } } });
  live.flushStorage();
  const panel = () => live.overlayRoot().querySelector(".bv-label-panel");
  const click = label => buttonWithText(panel(), label).click();
  const pick = selector => panel().querySelector(selector).click();
  const players = () => panel().querySelectorAll("[data-bso-player-id]").map(b => b.getAttribute("data-bso-player-id"));
  const state = () => live.storage.bvState;
  const confirmation = () => state().openingsByVideo?.[videoKey]?.r1;
  const saved = () => state().manualLabelsByVideo[videoKey].find(label => label.eventId === "s0");
  click("Doubles");
  assert.deepEqual(players(), ["A1", "A2", "B1", "B2"]);
  live.video.currentTime = 8;
  pick('[data-bso-event-id="fourth"]');
  // Match editor: later contacts remain editable and the opening check lives only in summary.
  click("This rally");
  assert.equal(panel().querySelectorAll("[data-bso-event-id]").length, 4);
  assert.equal(buttonWithText(panel(), "Confirm first 3 shots"), undefined);
  assert.equal(live.video.currentTime, 8);
  pick('[data-bso-event-id="s1"]');
  assert.deepEqual(players(), ["A1", "A2", "B1", "B2"]);
  assert.match(panel().querySelector("[data-bso-label-window]").textContent, /Next shot/);
  assert.equal(buttonWithText(panel(), "This rally").getAttribute("aria-checked"), "true");
  pick('[data-bso-event-id="s0"]');
  pick('[data-bso-shot="Serve"]');
  pick('[data-detail="Flick"]');
  pick('[data-detail="Outside"]');
  pick('[data-bso-event-id="s1"]');
  click("Keep editing");
  click("Singles");
  pick('[data-bso-shot="Drop"]');
  pick('[data-bso-event-id="s0"]');
  assert.equal(panel().querySelector("[data-switch-shot]"), null, "a held edit must not offer a destructive switch");
  click("Doubles");
  assert.equal(panel().querySelector('[data-choice="serveType"]').textContent, "Flick");
  assert.equal(saved().serveType, undefined);
  pick("[data-bso-label-save]");
  await live.drain();
  assert.equal(saved().serveType, "Flick");
  assert.equal(saved().servePlacement, "Outside");
  assert.equal(confirmation(), undefined);
  const confirmInSummary = async () => {
    await live.drain();
    const api = live.context.BVAnalysis;
    const group = api.groupLabels([{ rally_id: "r1", start_sec: 10, end_sec: 20 }], api.normalizeManualLabels(state(), { videoKey })).groups[0];
    const signature = api.opening(group, videoKey).signature;
    assert.equal(await live.worker.send({ type: "CHECK_OPENING", key: videoKey, rally: "r1", previous: "", version: state().matchVersions[videoKey], signature }), true);
    assert.ok(confirmation());
  };
  await confirmInSummary();
  const checked = confirmation();
  const foreign = { ...saved(), videoKey: "youtube:other", shot: "Clear" };
  live.onMessage({ type: "STATE_UPDATE", state: { ...state(), manualLabels: [foreign] } });
  assert.equal(saved().shot, "Serve");
  assert.equal(confirmation(), checked);
  const toggleReview = enabled => live.onMessage({ type: "STATE_UPDATE", state: { ...state(), settings: { rallyLabelerEnabled: enabled } } });
  toggleReview(false);
  assert.equal(confirmation(), checked);
  toggleReview(true);
  const rallyPanel = () => live.overlayRoot().querySelector('[data-bso-panel="rallyLabeler"]');
  const replacement = rallyModel.normalizeDocument(review);
  replacement.intervals[0].comment = "Different review of the same exchange";
  buttonWithText(rallyPanel(), "Import review JSON").click();
  const input = live.documentRef.querySelector("[data-bso-rally-import-input]");
  input.files = [{ text: async () => rallyModel.serialize(replacement) }];
  input.dispatchEvent({ type: "change" });
  await Promise.resolve();
  await live.drain();
  assert.equal(confirmation(), undefined);
  for (const action of ["Undo", "Redo"]) {
    await confirmInSummary();
    assert.ok(confirmation());
    buttonWithText(rallyPanel(), action).click();
    await live.drain();
    assert.equal(confirmation(), undefined);
  }
  await confirmInSummary();
  pick('[data-bso-event-id="s1"]');
  click("All shots");
  pick('[data-bso-event-id="s0"]');
  pick('[data-bso-shot="Clear"]');
  pick("[data-bso-label-save]");
  await live.drain();
  assert.equal(saved().serveType, undefined);
  assert.equal(saved().servePlacement, undefined);
  assert.equal(confirmation(), undefined);
  buttonWithText(panel().querySelector(".bv-file-bar"), "Undo").click();
  await live.drain();
  assert.equal(saved().serveType, "Flick");
  assert.equal(confirmation(), undefined);
  pick('[data-bso-event-id="s0"]');
  pick('[data-bso-player-id="B1"]');
  pick("[data-bso-label-save]");
  await live.drain();
  pick('[data-bso-event-id="s1"]');
  assert.deepEqual(players(), ["A1", "A2", "B1", "B2"]);
  assert.equal(state().manualLabelsByVideo[videoKey].find(label => label.eventId === "s1").player, "B2");
  click("Cancel");
  live.video.currentTime = 10.5;
  click("Start");
  assert.deepEqual(players(), ["A1", "A2", "B1", "B2"]);
  pick('[data-bso-player-id="A2"]');
  pick('[data-bso-shot="Drive"]');
  live.video.currentTime = 11.5;
  click("Start");
  assert.deepEqual(players(), ["A1", "A2", "B1", "B2"]);
  assert.equal(panel().querySelector("[data-bso-label-save]").disabled, false);
});

// Rights restrictions must be reflected in the open form, not just in the export.
test("public URL selection synchronizes normalized source fields without replacing the input", async () => {
  const videoKey = "youtube:real-match";
  const live = await createSession({ storedState: { videoKey, labeling: true, sourceProvenanceByVideo: { [videoKey]: storedSourceRecord() } } });
  live.flushStorage();
  const field = name => live.overlayRoot().querySelector("[data-bso-source-" + name + "]");
  const basis = field("rights-basis");
  basis.value = "public-url-reference";
  basis.dispatchEvent({ type: "change" });
  assert.equal(field("rights-basis"), basis);
  assert.equal(field("rights-status").value, "not-cleared");
  assert.equal(field("capture-method").value, "public-url-reference");
  assert.equal(field("shareability").value, "reference-only");
  assert.equal(field("media-included").checked, false);
});

// A format switch holds an editor, not a second copy of the saved shot.
test("held corrections follow saved changes and protect dirty targets across formats", async () => {
  const videoKey = "youtube:real-match";
  const drive = { eventId: "return", source: "manual", shot: "Drive", startSec: 10.6 };
  const live = await createSession({ storedState: { videoKey, labeling: true, manualLabels: [drive] } });
  live.flushStorage();
  const panel = () => live.overlayRoot().querySelector(".bv-label-panel");
  const click = label => buttonWithText(panel(), label).click();
  const pick = selector => panel().querySelector(selector).click();
  const edit = () => pick('[data-bso-event-id="return"]');
  edit();
  click("Doubles");
  edit();
  pick('[data-bso-shot="Lift"]');
  click("Save correction");
  click("Singles");
  assert.match(textOf(panel().querySelector("[data-pending]")), /Lift/);
  pick('[data-bso-shot="Smash"]');
  const rights = panel().querySelector("[data-bso-source-provenance]");
  rights.open = true;
  click("Delete label");
  assert.equal(rights.open, false);
  pick("[data-bso-panel-collapse]");
  live.emitKey("Escape");
  assert.match(textOf(panel().querySelector("[data-pending]")), /Save or cancel/);
  click("Doubles");
  click("Undo");
  assert.match(textOf(panel().querySelector("[data-pending]")), /Singles/);
  edit();
  assert.equal(buttonWithText(panel(), "Delete label"), undefined);
  click("Singles");
  click("Cancel");
  click("Doubles");
  edit();
  click("Delete label");
  click("Singles");
  assert.equal(buttonWithText(panel(), "Save correction"), undefined);
  assert.equal(panel().querySelector("[data-bso-label-save]").disabled, true);
});

// The approved CSV exchange must preserve quick replies and leave conflicts unknown.
test("both shot exports preserve player_id replies without choosing conflicting aliases", async () => {
  const { context: { BVAnalysis: analysis, BVReview: review } } = await createSession();
  const drives = ["B2", "A2"].map((player_id, i) => ({ eventId: `drive-${i}`, shot: "Drive", source: "manual", player_id, startSec: 10.6 + i * 0.35 }));
  for (const exportRow of [review.toShotRow, analysis.manualRecordToShotRow]) {
    const csv = analysis.toShotsCsv(drives.map((row, i) => exportRow(row, "", i)), { includeManualMetadata: true });
    const parsed = analysis.parseShotsCsv(csv);
    assert.deepEqual(Array.from(parsed.rows, row => row.player), ["B2", "A2"]);
    assert.equal(analysis.normalizeImportedShots(parsed.rows).imported, 2);
    for (const key of ["id", "name", "label", "side"]) {
      const players = drives.map(({ player_id, ...row }, i) => exportRow({ ...row, player: { [key]: player_id } }, "", i).player);
      assert.deepEqual(players, ["B2", "A2"]);
    }
    const conflict = { ...drives[0], player: "A2" };
    assert.equal(exportRow(conflict, "", 0).player, "");
    assert.equal(analysis.manualRecordToShotRow(analysis.normalizeManualLabels([conflict])[0], "", 0).player, "");
  }
});

// A partial manual label cannot be accepted as a fixture suggestion.
test("fixture suggestion requires a shot or Cancel after marking Start", async () => {
  const live = await createSession({ storedState: { videoKey: "youtube:real-match", enabled: true } });
  live.flushStorage();
  live.publishRuntimeView({ analyzer: "fixture-probe-v1", phase: "result", fallbacks: [], capabilities: {}, result: { kind: "runtime-integration-probe" } });
  live.onMessage({ type: "OPEN_LABELING", requestId: "fixture-edit" });
  const panel = () => live.overlayRoot().querySelector(".bv-label-panel");
  assert.ok(buttonWithText(panel(), "Accept suggestion"));
  buttonWithText(panel(), "Start").click();
  assert.equal(panel().querySelector("[data-bso-label-save]").disabled, true);
  assert.equal(live.emitKey("Enter"), false);
  assert.match(textOf(panel().querySelector("[data-pending]")), /shot.*Cancel/);
  buttonWithText(panel(), "Cancel").click();
  assert.equal(buttonWithText(panel(), "Accept suggestion").disabled, false);
});

// Video isolation must not migrate or erase labels while opening or editing another match.
test("legacy and conflicting rows survive local edits and undo without entering the active list", async () => {
  const videoKey = "youtube:real-match";
  const local = { eventId: "serve", source: "manual", shot: "Serve", startSec: 8 };
  const foreign = { ...local, shot: "Clear", videoUrl: "https://www.youtube.com/watch?v=abc" };
  const live = await createSession({ storedState: { videoKey, labeling: true, manualLabelsByVideo: { abc: [foreign], [videoKey]: [foreign, local] } } });
  live.flushStorage();
  const panel = () => live.overlayRoot().querySelector(".bv-label-panel");
  function check(shot) {
    const state = live.storageWrites.at(-1).bvState;
    assert.equal(state.manualLabelsByVideo.abc[0]?.shot, "Clear");
    assert.equal(state.manualLabelsByVideo[videoKey].length, 2);
    assert.equal(state.manualLabelsByVideo[videoKey].find(row => row.videoUrl === foreign.videoUrl)?.shot, "Clear");
    assert.deepEqual(Array.from(state.manualLabels, row => row.shot), [shot]);
  }
  check("Serve");
  panel().querySelector('[data-bso-event-id="serve"]').click();
  panel().querySelector('[data-bso-shot="Drive"]').click();
  buttonWithText(panel(), "Save correction").click();
  check("Drive");
  buttonWithText(panel(), "Undo").click();
  check("Serve");
});

// A clean feed selection shares its saved correction across both match formats.
test("held automatic feed selection reloads a correction saved in the other format", async () => {
  const live = await createSession({ storedState: { videoKey: "youtube:real-match", enabled: true } });
  live.flushStorage();
  live.publishRuntimeView({ analyzer: "fixture-probe-v1", phase: "result", fallbacks: [], capabilities: {}, result: { kind: "runtime-integration-probe" } });
  live.onMessage({ type: "SET_PANELS", panels: { feed: true }, requestId: "fixture-feed" });
  const panel = () => live.overlayRoot().querySelector(".bv-label-panel");
  const edit = () => live.overlayRoot().querySelector('[data-bso-panel="feed"]').querySelector('[data-bso-event-id="r14-s05"]').click();
  edit();
  buttonWithText(panel(), "Doubles").click();
  edit();
  panel().querySelector('[data-bso-shot="Lift"]').click();
  buttonWithText(panel(), "Save correction").click();
  buttonWithText(panel(), "Singles").click();
  assert.match(textOf(panel().querySelector("[data-pending]")), /Lift/);
});

// A saved shot must show the same hitter as its opening check without changing its aliases on read.
test("hitter display agrees across the editor and both feeds until an explicit correction", async () => {
  const videoKey = "youtube:real-match";
  const labels = [
    { eventId: "return", source: "manual", shot: "Lift", player: "B2", player_id: "A2", startSec: 10.6 },
    { eventId: "reply", source: "manual", shot: "Drive", player: { id: "B2" }, startSec: 10.95 }
  ];
  const live = await createSession({ storedState: { videoKey, enabled: true, labeling: true, manualLabels: labels } });
  live.flushStorage();
  const panel = () => live.overlayRoot().querySelector(".bv-label-panel");
  live.publishRuntimeView({ phase: "result", analyzer: "test", fallbacks: [], capabilities: {}, result: {
    strokeEvents: [{ eventId: "reply", player_id: "A1", shot: "Drive", hit_media_time: 10.95, source: "auto" }]
  } });
  live.onMessage({ type: "SET_PANELS", panels: { feed: true }, requestId: "saved-hitters" });
  const row = (parent, id) => parent.querySelector(`[data-bso-event-id="${id}"]`);
  const selected = () => panel().querySelectorAll("[data-bso-player-id]").filter(node => node.getAttribute("aria-checked") === "true").map(node => node.getAttribute("data-bso-player-id"));
  for (const parent of [panel(), live.overlayRoot().querySelector('[data-bso-panel="feed"]')]) {
    assert.match(textOf(row(parent, "return")), /Unknown/);
    assert.match(textOf(row(parent, "reply")), /B2/);
  }
  row(panel(), "reply").click();
  assert.match(textOf(panel().querySelector("[data-pending]")), /Drive · B2/);
  assert.ok(buttonWithText(panel(), "Clear B2"));
  buttonWithText(panel(), "Doubles").click();
  row(panel(), "reply").click();
  assert.deepEqual(selected(), ["B2"]);
  row(panel(), "return").click();
  assert.match(textOf(panel().querySelector("[data-pending]")), /Lift · Unknown/);
  assert.deepEqual(selected(), []);
  const saved = () => live.storageWrites.at(-1).bvState.manualLabels.find(label => label.eventId === "return");
  assert.deepEqual([saved().player, saved().player_id], ["B2", "A2"]);
  panel().querySelector('[data-bso-player-id="B2"]').click();
  buttonWithText(panel(), "Save correction").click();
  assert.deepEqual([saved().player, saved().player_id], ["B2", "B2"]);
  assert.match(textOf(row(panel(), "return")), /B2/);
});

// Match editor: reproduce the reviewed singles exchange without enabling Developer tools.
test("player timeline previews linked ends and exclusions without seeking or changing raw labels", async () => {
  const { broadcasts: [sample] } = JSON.parse(await readFile("corpus/rally-review.json", "utf8"));
  const videoKey = `youtube:${new URL(sample.url).searchParams.get("v")}`;
  const review = rallyModel.normalizeDocument({
    source: { id: sample.broadcast, videoKey, videoUrl: sample.url, reviewWindow: { startSec: 1177, endSec: 1184 } },
    intervals: [sample.evidence[3]]
  });
  const labels = [
    { eventId: "serve-b", shot: "Serve", player: "B", startSec: 1177.2, endSec: 1177.8, source: "manual" },
    { eventId: "clear", shot: "Clear", player: "A", startSec: 1178.36, source: "manual" }
  ];
  const session = await createSession({ videoUrl: sample.url, storedState: { videoKey, labeling: true,
    rallyReviewsByVideo: { [videoKey]: review }, manualLabelsByVideo: { [videoKey]: labels } } });
  session.flushStorage();
  const panel = () => session.overlayRoot().querySelector(".bv-label-panel");
  const mark = id => panel().querySelector(`[data-shot-id="${id}"]`);
  assert.equal(session.overlayRoot().querySelector(".bv-rally-labeler-panel"), null);
  assert.equal(mark("serve-b").getAttribute("data-side"), "B");
  assert.match(mark("serve-b").getAttribute("aria-label"), /19:37.200 – 19:38.360/);
  const clock = session.video.currentTime;
  mark("clear").click();
  assert.equal(session.video.currentTime, clock);
  assert.match(panel().querySelector("[data-bso-label-window]").textContent, /19:44.000 · Rally end/);
  const edge = panel().querySelector("[data-bso-rally-end-input]");
  edge.value = "19:38.000";
  edge.dispatchEvent({ type: "change", target: edge });
  assert.match(mark("serve-b").getAttribute("aria-label"), /19:38.000/);
  const replies = [];
  const returnFromSummary = () => session.onMessage({ type: "EDIT_RALLY", key: videoKey, rally: review.intervals[0].id }, {}, reply => replies.push(reply.ok));
  returnFromSummary();
  assert.deepEqual(replies, [false], "a pending timing preview blocks the summary return");
  assert.match(textOf(panel().querySelector(".bv-feed")), /Outside/);
  buttonWithText(panel(), "Cancel timing").click();
  assert.match(mark("clear").getAttribute("aria-label"), /19:44.000/);
  returnFromSummary();
  assert.deepEqual(replies, [false, true]);
  assert.equal(session.video.currentTime, clock);
  const saved = session.storageWrites.at(-1).bvState;
  assert.equal(saved.manualLabelsByVideo[videoKey][0].endSec, 1177.8);
  assert.equal(saved.rallyReviewsByVideo[videoKey].intervals[0].id, review.intervals[0].id);
  assert.equal(session.runtimeStarts, 0);
});

// A rejected worker write must not become a phantom label or lose the retry.
test("first-use editor retries a rejected save and adds the first rally without developer tools", async () => {
  const videoKey = "youtube:real-match";
  const session = await createSession({ useWorker: true, storedState: { videoKey, labeling: true } });
  session.flushStorage();
  await session.drain();
  const panel = () => session.overlayRoot().querySelector(".bv-label-panel");
  session.video.duration = 90;
  session.video.currentTime = 12;
  session.emitKey("s");
  panel().querySelector('[data-bso-shot="Clear"]').click();
  session.worker.failNext();
  panel().querySelector("[data-bso-label-save]").click();
  await session.drain();
  assert.match(textOf(panel()), /not saved/i);
  assert.match(panel().querySelector("[data-pending]").textContent, /Clear/);
  assert.equal(session.storage.bvState.manualLabels.length, 0);
  const recovery = panel().querySelector(".bv-panel-footer");
  assert.ok(recovery?.parentNode === panel(), "save recovery must stay outside the scrolling editor body");
  buttonWithText(recovery, "Retry save").click();
  await session.drain();
  assert.equal(session.storage.bvState.manualLabels.length, 1);
  assert.equal(session.storage.bvState.manualLabels[0].shot, "Clear");
  assert.doesNotMatch(textOf(panel()), /not saved/i);
  buttonWithText(panel(), "Add missing rally").click();
  await session.drain();
  const saved = session.storage.bvState;
  assert.equal(saved.settings.rallyLabelerEnabled, false);
  assert.equal(saved.rallyReviewsByVideo[videoKey].intervals.length, 1);
  const reloaded = await createSession({ storedState: saved });
  reloaded.flushStorage();
  assert.equal(reloaded.overlayRoot().querySelectorAll(".bv-shot-mark").length, 1);
  assert.equal(session.runtimeStarts, 0);
});

// Both entry points share review data, never a scroller or a different rally's preview.
test("rally previews own one interval and both panels share validation drafts", async () => {
  const { broadcasts: [sample] } = JSON.parse(await readFile("corpus/rally-review.json", "utf8"));
  const videoKey = `youtube:${new URL(sample.url).searchParams.get("v")}`;
  const review = rallyModel.normalizeDocument({
    source: { id: sample.broadcast, videoKey, videoUrl: sample.url, reviewWindow: { startSec: 1177, endSec: 1210 } },
    intervals: sample.evidence.slice(3, 5)
  });
  const session = await createSession({ videoUrl: sample.url, storedState: { videoKey, labeling: true,
    settings: { rallyLabelerEnabled: true }, rallyReviewsByVideo: { [videoKey]: review },
    manualLabelsByVideo: { [videoKey]: [{ eventId: "serve-b", shot: "Serve", player: "B", startSec: 1177.2, source: "manual" }] } } });
  session.flushStorage();
  const editor = () => session.overlayRoot().querySelector(".bv-match-timeline");
  const developer = () => session.overlayRoot().querySelector(".bv-rally-labeler-panel");
  const scroll = panel => panel().querySelector("[data-bso-rally-scroll]");
  buttonWithText(editor(), "Zoom in").click();
  buttonWithText(editor(), "Pan later").click();
  assert.ok(scroll(editor).scrollLeft > 0);
  assert.equal(scroll(developer).scrollLeft || 0, 0);
  const nudge = (panel, index) => panel().querySelectorAll(".bv-rally-edge")[index].dispatchEvent({ type: "keydown", key: "ArrowLeft" });
  nudge(editor, 3);
  assert.equal(editor().querySelector("[data-bso-rally-editor]").getAttribute("data-bso-rally-editor"), review.intervals[1].id);
  nudge(developer, 1);
  const manual = () => session.overlayRoot().querySelector(".bv-label-panel");
  manual().querySelector('[data-bso-shot="Clear"]').click();
  manual().querySelector('[data-bso-event-id="serve-b"]').click();
  assert.equal(manual().querySelector("[data-switch-shot]"), null, "another rally is blocked before discarding the draft");
  assert.equal(manual().querySelector('[data-bso-shot="Clear"]').getAttribute("aria-pressed"), "true");
  editor().querySelector("[data-bso-rally-comment]").value = "The shuttle landed before the cut.";
  editor().querySelector("[data-bso-rally-verifier]").value = "reviewer";
  assert.equal(editor().querySelector("[data-bso-rally-end-input]").value, "20:07.400");
  buttonWithText(editor(), "Save correction").click();
  const persisted = session.storageWrites.at(-1).bvState.rallyReviewsByVideo[videoKey];
  assert.equal(persisted.intervals[0].corrected.endSec, 1184);
  assert.equal(persisted.intervals[1].corrected.endSec, 1207.4);
  buttonWithText(editor(), "Add no-rally case").click();
  const control = panel => panel().querySelector("[data-bso-rally-control]");
  buttonWithText(control(editor), "Confirm expected result").click();
  assert.match(control(editor).querySelector("[data-bso-rally-editor-error]").textContent, /comment/);
  const input = control(editor).querySelector("[data-bso-rally-comment]");
  input.value = "This window contains a rally.";
  input.dispatchEvent({ type: "input" });
  assert.equal(control(developer).querySelector("[data-bso-rally-comment]").value, input.value);
  buttonWithText(developer(), "Remove no-rally case").click();
  assert.ok(control(editor));
  buttonWithText(control(editor), "Discard evidence changes").click();
  buttonWithText(developer(), "Remove no-rally case").click();
  assert.equal(control(editor), null);
});

// A second editor may save while a user is still choosing a shot.
test("worker notifications refresh clean shots and protect a conflicting draft", async () => {
  const videoKey = "youtube:real-match";
  const live = await createSession({ useWorker: true, storedState: { videoKey, labeling: true,
    reviewNotesByVideo: { [videoKey]: { schema: 1, bookmarks: { videoKey, items: [], question: "Cover the net?" } } } } });
  live.flushStorage();
  await live.drain();
  const panel = () => live.overlayRoot().querySelector(".bv-label-panel");
  async function otherSave(shot, version) {
    const state = structuredClone(live.storage.bvState);
    state.manualLabelsByVideo[videoKey] = [{ eventId: "contact", source: "manual", player: "A", startSec: 12, shot }];
    assert.equal(await live.worker.send({ type: "STORE_MATCH", key: videoKey, previous: state.matchVersions[videoKey] || "", version, checks: {}, state }), true);
  }
  await otherSave("Lift", "other-1");
  panel().querySelector('[data-bso-event-id="contact"]').click();
  panel().querySelector('[data-bso-shot="Drive"]').click();
  await otherSave("Clear", "other-2");
  assert.match(panel().querySelector("[data-pending]").textContent, /Drive/);
  assert.match(textOf(panel()), /another tab/);
  const recovery = panel().querySelector(".bv-panel-footer");
  assert.ok(recovery?.parentNode === panel(), "save recovery must stay outside the scrolling editor body");
  buttonWithText(recovery, "Keep a copy and refresh").click();
  const copy = JSON.parse(panel().querySelector("[data-recovery-copy]").value);
  assert.equal(Object.hasOwn(copy, "reviewNotes"), false);
  assert.doesNotMatch(JSON.stringify(copy), /Cover the net/);
  assert.equal(copy.draft.shot, "Drive");
  assert.equal(copy.draft.eventId, "contact");
  assert.match(textOf(panel().querySelector(".bv-feed")), /Clear/);
  assert.equal(live.storage.bvState.manualLabels[0].shot, "Clear");
  live.video.duration = 90;
  buttonWithText(panel(), "Add missing rally").click();
  await live.drain();
  await otherSave("Lift", "other-3");
  panel().querySelector("[data-bso-rally-undo]").click();
  await live.drain();
  assert.equal(live.storage.bvState.rallyReviewsByVideo[videoKey].intervals.length, 0);
  assert.equal(live.storage.bvState.manualLabels[0].shot, "Lift");
});

// A saved review with the wrong identity must never be treated as an empty one.
test("first rally actions protect an unreadable saved review", async () => {
  const videoKey = "youtube:real-match";
  const review = rallyModel.createDocument({ sourceId: "practice", videoKey: "youtube:other", startSec: 0, endSec: 90 });
  const live = await createSession({ storedState: { videoKey, labeling: true, settings: { rallyLabelerEnabled: true }, rallyReviewsByVideo: { [videoKey]: review } } });
  live.video.duration = 90;
  live.flushStorage();
  const root = live.overlayRoot();
  assert.match(textOf(root), /saved review.*different video/i);
  assert.equal(buttonWithText(root, "Add missing rally"), undefined);
  assert.equal(buttonWithText(root, "Start review for this video"), undefined);
  assert.equal(live.storageWrites.at(-1).bvState.rallyReviewsByVideo[videoKey].source.videoKey, "youtube:other");
});

// Label it myself must reach recovery even when the previous close failed.
test("a failed close write leaves Retry save reachable on reopening", async () => {
  const live = await createSession({ useWorker: true, storedState: { videoKey: "youtube:real-match", labeling: true } });
  live.flushStorage();
  await live.drain();
  live.worker.failNext();
  live.emitKey("Escape");
  await live.drain();
  assert.equal(live.overlayRoot().querySelector(".bv-label-panel"), null);
  live.onMessage({ type: "OPEN_LABELING" });
  const retry = buttonWithText(live.overlayRoot(), "Retry save");
  assert.ok(retry);
  retry.click();
  await live.drain();
  assert.doesNotMatch(textOf(live.overlayRoot()), /not saved/i);
  assert.equal(live.storage.bvState.labeling, true);
});

// Find score must seek only a chosen serve, never a hint, a near match or an edit.
test("Match editor scores a two-shot rally independently and rewinds only on Go to serve", async () => {
  const { broadcasts: [sample] } = JSON.parse(await readFile("corpus/rally-review.json", "utf8"));
  const videoKey = `youtube:${new URL(sample.url).searchParams.get("v")}`;
  const review = rallyModel.normalizeDocument({ source: { id: sample.broadcast, videoKey, videoUrl: sample.url }, intervals: sample.evidence.slice(3, 5) });
  const labels = [
    { eventId: "serve-b", shot: "Serve", player: "B", startSec: 1177.2, source: "manual" },
    { eventId: "clear", shot: "Clear", player: "A", startSec: 1178.36, source: "manual" }
  ];
  const session = await createSession({ videoUrl: sample.url, storedState: { videoKey, labeling: true,
    rallyReviewsByVideo: { [videoKey]: review }, manualLabelsByVideo: { [videoKey]: labels } } });
  session.flushStorage();
  const panel = () => session.overlayRoot().querySelector(".bv-label-panel");
  const press = name => buttonWithText(panel(), name).click();
  const field = (name, value) => {
    const input = panel().querySelector(`[aria-label="${name}"]`);
    input.value = String(value);
    input.dispatchEvent({ type: "input", target: input });
  };
  const clock = session.video.currentTime;
  press("Set score");
  field("Game", 3); field("Side A", 20); field("Side B", 20);
  press("Save score"); press("A won");
  const saved = session.storageWrites.at(-1).bvState;
  assert.equal(saved.scoresByVideo[videoKey].entries[0].result, "A");
  assert.equal(rallyModel.serialize(saved.rallyReviewsByVideo[videoKey]), rallyModel.serialize(review));
  assert.deepEqual(Array.from(saved.manualLabelsByVideo[videoKey], x => x.eventId), ["serve-b", "clear"]);
  press("Let"); press("Undo score");
  assert.equal(session.storageWrites.at(-1).bvState.scoresByVideo[videoKey].entries[0].result, "A");
  press("Find score");
  field("Game", 3); field("Side A", 21); field("Side B", 20);
  assert.match(textOf(panel()), /No rally marked at this score/);
  field("Side A", 20);
  assert.equal(session.video.currentTime, clock);
  press("Go to serve");
  assert.equal(session.video.currentTime, 1177);
  assert.equal(session.runtimeStarts, 0);
});

// A replacement review can have exactly the same times and interval IDs. Its scores must start empty.
test("guarded scores survive popup snapshots but not a replacement review", async () => {
  const { broadcasts: [sample] } = JSON.parse(await readFile("corpus/rally-review.json", "utf8"));
  const key = `youtube:${new URL(sample.url).searchParams.get("v")}`;
  const review = rallyModel.normalizeDocument({ source: { id: sample.broadcast, videoKey: key, videoUrl: sample.url }, intervals: sample.evidence.slice(3, 5) });
  const live = await createSession({ videoUrl: sample.url, useWorker: true, storedState: { videoKey: key, labeling: true, rallyReviewsByVideo: { [key]: review } } });
  live.flushStorage();
  await live.drain();
  const panel = () => live.overlayRoot().querySelector(".bv-label-panel");
  const state = structuredClone(live.storage.bvState);
  buttonWithText(panel(), "B won").click();
  await live.drain();
  assert.equal(await live.worker.send({ type: "STORE_MATCH", key, state, previous: state.matchVersions[key] || "", version: "stale", checks: {} }), false);
  await live.worker.send({ type: "STORE_MATCH", state });
  assert.equal(live.storage.bvState.scoresByVideo[key].entries[0].result, "B");
  buttonWithText(panel(), "Import review JSON").click();
  const input = live.documentRef.querySelector("[data-bso-rally-import-input]");
  input.files = [{ name: "review.json", text: () => rallyModel.serialize(review) }];
  input.dispatchEvent({ type: "change", target: input });
  await live.drain();
  assert.equal(live.storage.bvState.scoresByVideo[key], undefined);
  assert.equal(buttonWithText(panel(), "B won").getAttribute("aria-pressed"), "false");
  buttonWithText(panel(), "A won").click();
  await live.drain();
  panel().querySelector("[data-bso-rally-undo]").click();
  await live.drain();
  assert.equal(live.storage.bvState.scoresByVideo[key].entries[0].result, "B", "undo restores the outgoing marks");
  panel().querySelector("[data-bso-rally-redo]").click();
  await live.drain();
  assert.equal(live.storage.bvState.scoresByVideo[key].entries[0].result, "A", "redo restores only the imported review’s own edits");
});

// Score draft safety: both panels can change the same rally while the score fields are open.
async function scoredEditor(enabled = false) {
  const { broadcasts: [sample] } = JSON.parse(await readFile("corpus/rally-review.json", "utf8"));
  const key = `youtube:${new URL(sample.url).searchParams.get("v")}`;
  const review = rallyModel.normalizeDocument({ source: { id: sample.broadcast, videoKey: key, videoUrl: sample.url }, intervals: sample.evidence.slice(3, 5) });
  const book = rallyModel.recordScore(review, null, review.intervals[0].id, { game: 3, before: [20, 20], result: "A" });
  const live = await createSession({ videoUrl: sample.url, storedState: { videoKey: key, labeling: true, enabled,
    settings: { rallyLabelerEnabled: true }, rallyReviewsByVideo: { [key]: review }, scoresByVideo: { [key]: book } } });
  live.flushStorage();
  const panel = () => live.overlayRoot().querySelector(".bv-label-panel");
  const developer = () => live.overlayRoot().querySelector(".bv-rally-labeler-panel");
  const press = name => buttonWithText(panel(), name).click();
  const side = () => panel().querySelector('[aria-label="Side A"]');
  function edit() {
    press("Set score");
    side().value = "19";
    side().dispatchEvent({ type: "input" });
  }
  return { live, panel, developer, press, side, edit };
}

test("score draft reopens after Disable without starting analysis", async () => {
  const { live, panel, edit, side } = await scoredEditor();
  edit();
  live.onMessage({ type: "DISABLE" }, {}, () => {});
  assert.equal(panel(), null);
  live.onMessage({ type: "OPEN_LABELING" }, {}, () => {});
  assert.equal(side().value, "19");
  assert.equal(panel().querySelector('[aria-label="Game"]').focused, true);
  assert.equal(live.runtimeStarts, 0);
});

test("score draft survives validation changes, blocks same-rally timing and removal before history changes", async () => {
  const { panel, developer, edit, side, press } = await scoredEditor();
  edit();
  buttonWithText(developer(), "Add no-rally case").click();
  assert.equal(side().value, "19");
  panel().querySelector("[data-bso-rally-undo]").click();
  assert.equal(side().value, "19");
  const end = developer().querySelector("[data-bso-rally-end-input]");
  end.value = "1183";
  end.dispatchEvent({ type: "change", target: end });
  assert.equal(panel().querySelector("[data-bso-rally-end-input]").value, "19:44.000");
  buttonWithText(developer(), "Remove false positive").click();
  assert.equal(side().value, "19");
  press("Cancel score");
  panel().querySelector("[data-bso-rally-undo]").click();
  assert.equal(developer().querySelector("[data-bso-rally-control]"), null);
});

test("score jumps are visibly blocked during timing preview", async () => {
  const { panel, press } = await scoredEditor();
  press("Find score");
  const end = panel().querySelector("[data-bso-rally-end-input]");
  end.value = "1183";
  end.dispatchEvent({ type: "change", target: end });
  assert.equal(panel().querySelector('[data-score-game="3"]').disabled, true);
  assert.equal(buttonWithText(panel(), "Go to serve").disabled, true);
  press("Cancel timing");
  assert.equal(buttonWithText(panel(), "Go to serve").disabled, false);
});

test("score clear and undo keep focus inside the editor", async () => {
  const { panel, press } = await scoredEditor();
  for (const action of ["Clear result", "Undo score"]) {
    press(action);
    assert.equal(buttonWithText(panel(), "Set score").focused, true, action);
  }
});

// Score at the playhead: an older frame may arrive just after a rewind.
test("score board uses the live playhead rather than a delayed frame", async () => {
  const { live, panel } = await scoredEditor(true);
  live.video.currentTime = 1178;
  live.mediaFrame(1185);
  assert.match(panel().querySelector('[data-score-game="3"]').getAttribute("aria-label"), /Side A 20, Side B 20/);
});

// A game jump must reveal a folded score draft instead of silently consuming the click.
test("folded score draft reopens on a game jump without seeking", async () => {
  const { live, panel, edit, side } = await scoredEditor();
  edit();
  panel().querySelector('[data-action="fold-timeline"]').click();
  assert.equal(side(), null);
  const time = live.video.currentTime;
  panel().querySelector('[data-score-game="3"]').click();
  assert.equal(side()?.value, "19");
  assert.equal(panel().querySelector('[aria-label="Game"]').focused, true);
  assert.match(textOf(panel()), /Save or cancel the score first/);
  assert.equal(live.video.currentTime, time);
});

// Redo owns only the added point and links retired by this specific timeline undo.
test("added score and untouched links return on redo without reverting intervening edits", async () => {
  const { live, panel, press } = await scoredEditor();
  live.video.currentTime = 1187;
  press("Add missing rally");
  const editor = panel().querySelector("[data-bso-rally-editor]");
  editor.querySelector("[data-bso-rally-comment]").value = "Short rally between the two recorded serves.";
  editor.querySelector("[data-bso-rally-verifier]").value = "Coach";
  editor.querySelector("[data-bso-rally-date]").value = "2026-09-20";
  press("Save addition");
  press("B won");
  const select = index => {
    const picker = panel().querySelector('[aria-label="Select rally"]');
    picker.value = picker.children[index].getAttribute("value");
    picker.dispatchEvent({ type: "change", target: picker });
  };
  const twice = action => {
    for (let i = 0; i < 2; i++) panel().querySelector(`[data-bso-rally-${action}]`).click();
  };
  select(2);
  press("A won");
  twice("undo");
  assert.match(textOf(panel()), /Check score/);
  select(0);
  press("Let");
  twice("redo");
  select(1);
  assert.equal(buttonWithText(panel(), "B won").getAttribute("aria-pressed"), "true");
  select(2);
  assert.match(textOf(panel()), /Game 3 · 20–21/);
  twice("undo");
  press("Set score");
  press("Reset score and result");
  twice("redo");
  assert.match(textOf(panel()), /Suggested/);
  assert.equal(buttonWithText(panel(), "A won").getAttribute("aria-pressed"), "false");
  twice("undo");
  press("Add missing rally");
  assert.equal(live.storageWrites.at(-1).bvState.scoresByVideo[live.storageWrites.at(-1).bvState.videoKey].entries.length, 1);
});

// One-tap review: observe the actual editor and its worker queue, including
// multiple media ticks before the first write can be acknowledged.
async function hitEditor(saved, videoUrl) {
  const key = saved?.videoKey || "youtube:real-match";
  const live = await createSession({ videoUrl, useWorker: true, storedState: saved || {
    videoKey: key, labeling: true, sourceProvenanceByVideo: { [key]: storedSourceRecord() }
  } });
  live.flushStorage();
  await live.drain();
  const panel = () => live.overlayRoot().querySelector(".bv-label-panel");
  const find = selector => panel().querySelector(selector);
  const press = name => buttonWithText(panel(), name).click();
  function tap(time) {
    live.video.currentTime = time;
    live.video.dispatchEvent({ type: "timeupdate" });
    find("[data-mark-hit]").click();
  }
  const marks = () => live.storage.bvState.hitsByVideo[key] || [];
  const labels = () => live.storage.bvState.manualLabelsByVideo[key] || [];
  return { live, panel, find, press, tap, marks, labels, key };
}

test("one-tap review: five fast contacts persist separately and only explicit labels reach exports", async () => {
  const capture = await hitEditor();
  capture.find("[data-bso-panel-collapse]").click();
  const mark = capture.find("[data-mark-hit]");
  const times = [3100, 3100.4, 3100.8, 3101.2, 3101.6];
  for (const time of times) {
    capture.tap(time);
    assert.equal(capture.find("[data-mark-hit]"), mark);
    assert.equal(capture.find(".bv-panel-body"), null);
  }
  assert.match(textOf(capture.find(".bv-hit-status")), /5 to label\s+Saving/);
  await capture.live.drain();
  assert.deepEqual(capture.marks().map(hit => hit.timeMs), [3100000, 3100400, 3100800, 3101200, 3101600]);
  assert.equal(new Set(capture.marks().map(hit => hit.id)).size, 5);
  assert.equal(capture.labels().length, 0);
  const other = await hitEditor(capture.live.storage.bvState, "https://www.youtube.com/watch?v=other-match");
  other.live.onMessage({ type: "OPEN_LABELING" }, {}, () => {});
  assert.match(textOf(other.find(".bv-hit-status")), /0 to label/);
  const { live, panel, find, press, marks, labels, key } = await hitEditor(capture.live.storage.bvState);
  find("[data-review-hits]").click();
  press("Doubles");
  find("[data-review-hits]").click();
  for (const [shot, player] of [["Serve", "A1"], ["Push", "B1"], ["Drive", "A2"]]) {
    assert.equal(panel().querySelectorAll('[data-bso-player-id]').some(b => b.getAttribute("aria-checked") === "true"), false);
    find(`[data-bso-shot="${shot}"]`).click();
    find(`[data-bso-player-id="${player}"]`).click();
    find("[data-bso-label-save]").click();
    await live.drain();
  }
  assert.equal(find('[aria-label="Hit time"]').value, "51:41.200");
  assert.deepEqual(labels().map(row => [row.startSec, row.shot, row.player]), [[3100, "Serve", "A1"], [3100.4, "Push", "B1"], [3100.8, "Drive", "A2"]]);
  assert.equal(marks().length, 2);
  assert.equal(live.context.BVAnalysis.calculateManualDatasetSummary(live.storage.bvState, { videoKey: key }).records.length, 3);
  for (const format of ["CSV", "JSON"]) fileChoice(panel(), "Export", format).click();
  const exported = live.context.__BV_CONTENT_SINGLETON_V1__;
  assert.equal(exported.lastExportCsv.trim().split("\n").length, 4);
  assert.deepEqual(JSON.parse(exported.lastExportDatasetJson).labels.map(row => row.eventId), labels().map(row => row.eventId));
  const reopened = await hitEditor(live.storage.bvState);
  assert.equal(reopened.panel().querySelectorAll("[data-hit-id]").length, 2);
  assert.equal(reopened.panel().querySelectorAll('[data-bso-label-source="manual"]').length, 3);
  buttonWithText(reopened.find(".bv-file-bar"), "Undo").click();
  await reopened.live.drain();
  assert.equal(reopened.labels().length, 2);
  assert.ok(reopened.marks().some(hit => hit.id === capture.marks()[2].id && hit.timeMs === 3100800));
});

test("one-tap review: refused burst and conversion retry without duplicates or early saved rows", async () => {
  const { live, find, press, tap, marks, labels, panel } = await hitEditor();
  find("[data-bso-panel-collapse]").click(); await live.drain();
  live.worker.failNext();
  tap(12); tap(12.4); tap(12.8);
  await live.drain();
  assert.match(textOf(find(".bv-hit-status")), /3 to label\s+Not saved/);
  let warned = false;
  live.emitWindow("beforeunload", { preventDefault() { warned = true; } });
  assert.ok(warned);
  find("[data-review-hits]").click();
  press("Retry save"); await live.drain();
  assert.equal(marks().length, 3);
  find("[data-hit-id]").click(); find('[data-bso-shot="Clear"]').click();
  live.worker.failNext(); find("[data-bso-label-save]").click(); await live.drain();
  assert.equal(labels().length, 0);
  assert.equal(panel().querySelectorAll("[data-hit-id]").length, 3);
  assert.equal(find('[data-bso-label-source="manual"]'), null);
  press("Retry save"); await live.drain();
  assert.equal(labels().length, 1);
  assert.equal(labels()[0].player, undefined);
  assert.equal(marks().length, 2);
  assert.equal(find('[aria-label="Hit time"]').value, "0:12.400");
});

test("one-tap review: focused H only, no stale clock, tied times need repair, latest tap undo is independent", async () => {
  const { live, panel, find, tap, press, marks, labels } = await hitEditor();
  const shadow = live.host().shadowRoot;
  assert.equal(live.emitKey("h"), false);
  shadow.activeElement = find("[data-mark-hit]");
  for (const flag of ["repeat", "isComposing", "shiftKey", "ctrlKey", "metaKey", "altKey"]) {
    live.emitWindow("keydown", { key: "h", [flag]: true, preventDefault() {} });
  }
  assert.ok(live.emitKey("h"));
  tap(12); tap(NaN);
  assert.match(textOf(find(".bv-hit-status")), /Check video/);
  await live.drain();
  assert.equal(marks().length, 2);
  find("[data-review-hits]").click();
  shadow.activeElement = find('[aria-label="Hit time"]');
  assert.equal(live.emitKey("h"), false);
  find('[data-bso-shot="Lift"]').click();
  find("[data-bso-label-save]").click();
  assert.equal(labels().length, 0);
  press("+0.1 s");
  press("Save time");
  assert.match(textOf(find("[data-hit-id]")), /0:12.000/);
  press("Undo hit"); await live.drain();
  assert.deepEqual(marks().map(hit => hit.timeMs), [12100]);
  press("Restore hit"); await live.drain();
  find("[data-bso-label-save]").click(); await live.drain();
  assert.equal(find('[aria-label="Hit time"]').value, "0:12.000", "wrap from the last hit");
  find('[data-bso-shot="Drive"]').click(); find("[data-bso-label-save]").click(); await live.drain();
  assert.equal(find('[aria-label="Hit time"]'), null);
  assert.equal(panel().querySelectorAll('[data-bso-label-source="manual"]').length, 2);
  assert.ok(Number.isNaN(live.video.currentTime));
  find('[aria-label="Close manual labeling"]').click();
  assert.equal(live.emitKey("h"), false);
});

test("one-tap review: dirty drafts survive switches and never overwrite a newer score", async () => {
  const { broadcasts: [sample] } = JSON.parse(await readFile("corpus/rally-review.json", "utf8"));
  const key = `youtube:${new URL(sample.url).searchParams.get("v")}`;
  const review = rallyModel.normalizeDocument({ source: { id: sample.broadcast, videoKey: key, videoUrl: sample.url }, intervals: sample.evidence.slice(3, 5) });
  const { live, tap, find, panel, press } = await hitEditor({ videoKey: key, labeling: true, rallyReviewsByVideo: { [key]: review } }, sample.url);
  tap(30); tap(30.4); await live.drain();
  find('[data-bso-shot="Block"]').click();
  find("[data-review-hits]").click(); press("Keep editing");
  assert.equal(find('[data-bso-shot="Block"]').getAttribute("aria-pressed"), "true");
  find("[data-review-hits]").click(); press("Discard and switch");
  find('[data-bso-shot="Drop"]').click(); press("Doubles"); await live.drain();
  find("[data-hit-id]").click();
  assert.match(textOf(panel()), /Singles first/);
  press("Singles"); await live.drain();
  assert.equal(find('[data-bso-shot="Drop"]').getAttribute("aria-pressed"), "true");
  const state = structuredClone(live.storage.bvState);
  state.scoresByVideo[key] = rallyModel.recordScore(review, null, review.intervals[0].id, { game: 3, before: [20, 20], result: "A" });
  assert.ok(await live.worker.send({ type: "STORE_MATCH", key, state, checks: {}, previous: state.matchVersions[key], version: "other-tab" }));
  press("Keep a copy and refresh");
  const copy = JSON.parse(find("[data-recovery-copy]").value);
  assert.equal(copy.hits.length, 2);
  assert.equal(copy.draft.shot, "Drop");
  assert.equal(live.storage.bvState.scoresByVideo[key].entries[0].result, "A");
});

test("one-tap review: rally edges, timeline marks, saved-shot ties and corrections preserve evidence and scores", async () => {
  const { broadcasts: [sample] } = JSON.parse(await readFile("corpus/rally-review.json", "utf8"));
  const key = `youtube:${new URL(sample.url).searchParams.get("v")}`;
  const review = rallyModel.normalizeDocument({ source: { id: sample.broadcast, videoKey: key, videoUrl: sample.url }, intervals: sample.evidence.slice(3, 5) });
  const score = rallyModel.recordScore(review, null, review.intervals[0].id, { game: 3, before: [20, 20], result: "A" });
  const book = rallyModel.recordScore(review, score, review.intervals[1].id, { result: "let" });
  const prior = { eventId: "serve-b", shot: "Serve", player: "B", startSec: 1177.2, source: "manual" };
  const { live, tap, panel, find, press } = await hitEditor({ videoKey: key, labeling: true, manualLabelsByVideo: { [key]: [prior] },
    rallyReviewsByVideo: { [key]: review }, scoresByVideo: { [key]: book } }, sample.url);
  tap(1177); tap(1177.2); tap(1184); await live.drain();
  const rows = () => panel().querySelectorAll("[data-hit-id]");
  assert.equal(rows().length, 3);
  press("This rally");
  assert.equal(rows().length, 2);
  assert.equal(panel().querySelectorAll("[data-hit-mark]").length, 2);
  panel().querySelectorAll("[data-hit-mark]")[1].click();
  assert.match(textOf(find("[data-hit-tie]")), /Same time/);
  find('[data-bso-shot="Lift"]').click();
  assert.ok(find("[data-bso-label-save]").disabled);
  function correct(time) {
    const input = find('[aria-label="Hit time"]');
    input.value = time; input.dispatchEvent({ type: "change" });
  }
  correct("19:44.100");
  assert.equal(rows().length, 1);
  correct("19:37.600");
  assert.equal(rows().length, 2);
  find("[data-bso-label-save]").click(); tap(1178); await live.drain();
  const saved = () => live.storage.bvState;
  const event = saved().manualLabelsByVideo[key].find(row => row.shot === "Lift");
  assert.equal(event.startSec, 1177.6);
  assert.equal(saved().hitsByVideo[key].length, 3, "a tap during conversion is retained");
  find(`[data-bso-event-id="${event.eventId}"]`).click();
  find('[data-bso-shot="Drive"]').click(); find("[data-bso-label-save]").click(); await live.drain();
  assert.equal(find('[data-bso-shot="Drive"]').getAttribute("aria-pressed"), "true");
  assert.equal(saved().manualLabelsByVideo[key].find(row => row.shot === "Drive").eventId, event.eventId);
  assert.equal(saved().manualLabelsByVideo[key].find(row => row.eventId === event.eventId).rallyId, null);
  assert.equal(saved().manualLabelsByVideo[key][0].player, "B");
  assert.deepEqual(saved().scoresByVideo[key], book);
  assert.equal(rallyModel.serialize(saved().rallyReviewsByVideo[key]), rallyModel.serialize(review));
  assert.equal(live.video.currentTime, 1178);
  assert.equal(live.runtimeStarts, 0);
});

test("one-tap review: a missing reply after a committed conversion is acknowledged once", async () => {
  const { live, tap, find, labels, marks } = await hitEditor();
  tap(12); await live.drain();
  const runtime = live.context.chrome.runtime;
  const send = runtime.sendMessage;
  runtime.sendMessage = (message, callback) => send(message, () => callback(false));
  find("[data-hit-id]").click();
  find('[data-bso-shot="Smash"]').click();
  find("[data-bso-label-save]").click(); await live.drain();
  assert.equal(labels().length, 1);
  assert.equal(marks().length, 0);
  assert.equal(find(".bv-save-recovery"), null);
  assert.equal(find('[data-bso-label-source="manual"]').getAttribute("data-bso-event-id"), labels()[0].eventId);
});

// A refused conversion belongs to the video, not the current element or tab projection.
test("one-tap review: retry after navigation uses the failed draft and releases the editor", async () => {
  const { live, tap, find, press, labels, marks } = await hitEditor();
  tap(12); tap(12.4); await live.drain();
  find("[data-hit-id]").click();
  find('[data-bso-shot="Drive"]').click();
  live.worker.failNext();
  find("[data-bso-label-save]").click(); await live.drain();
  const url = live.context.location.href;
  for (const href of ["https://www.youtube.com/watch?v=other-match", url]) {
    live.context.location.href = href;
    live.emitWindow("yt-navigate-finish"); await live.drain();
    live.onMessage({ type: "OPEN_LABELING" }); await live.drain();
    if (href !== url) assert.equal(find("[data-hit-id]"), null);
  }
  assert.equal(find('[data-bso-shot="Drive"]').getAttribute("aria-pressed"), "true");
  press("Retry save"); await live.drain();
  assert.equal(find(".bv-shot-form").inert, false);
  assert.equal(find('[aria-label="Hit time"]').value, "0:12.400");
  assert.deepEqual(labels().map(row => row.shot), ["Drive"]);
  assert.equal(marks().length, 1);
});

test("one-tap review: stale switch controls cannot discard a submitting draft or a missing target", async () => {
  const { live, tap, find, press, labels } = await hitEditor();
  tap(12); tap(12.4); await live.drain();
  find('[data-bso-shot="Lift"]').click();
  find(".bv-feed").querySelectorAll("[data-hit-id]")[1].click();
  press("Undo hit"); await live.drain();
  assert.equal(find("[data-switch-shot]"), null);
  find("[data-hit-id]").click();
  const discard = buttonWithText(find("[data-switch-shot]"), "Discard and switch");
  press("Save and switch");
  assert.ok(discard.disabled);
  discard.click();
  assert.equal(find('[data-bso-shot="Lift"]').getAttribute("aria-pressed"), "true");
  await live.drain();
  assert.equal(labels().length, 1);
  assert.equal(find('[aria-label="Hit time"]').value, "0:12.000");
});

test("one-tap review: loss of the extension id cannot report a tap saved or bypass the worker", async () => {
  const { live, tap, find, marks } = await hitEditor();
  delete live.context.chrome.runtime.id;
  tap(12);
  assert.match(textOf(find(".bv-hit-status")), /Not saved/);
  assert.equal(live.storageWrites.filter(write => write.bvState).length, 0);
  assert.equal(marks().length, 0);
});

test("one-tap review: direct storage waits for acknowledgement and exposes a rejected tap", async () => {
  const live = await createSession({ storedState: { videoKey: "youtube:real-match", labeling: true } });
  live.flushStorage();
  let done;
  live.context.chrome.storage.local.set = (_value, callback) => { done = callback; };
  const find = selector => live.overlayRoot().querySelector(selector);
  find("[data-mark-hit]").click();
  assert.match(textOf(find(".bv-hit-status")), /Saving/);
  live.context.chrome.runtime.lastError = { message: "QUOTA_BYTES quota exceeded" };
  done();
  assert.match(textOf(find(".bv-hit-status")), /Not saved/);
  delete live.context.chrome.runtime.lastError;
  buttonWithText(live.overlayRoot(), "Retry save").click();
  done();
  assert.match(textOf(find(".bv-hit-status")), /1 to label\s+Saved/);
});

test("one-tap review: a time preview can be cancelled, kept separately or committed with a label", async () => {
  const { live, tap, find, press, marks, labels } = await hitEditor();
  tap(12); tap(12.4); await live.drain();
  find("[data-hit-id]").click();
  const clock = find('[aria-label="Hit time"]');
  for (const type of ["keydown", "keypress", "keyup"]) {
    let stopped = false;
    clock.dispatchEvent({ type, key: "4", stopPropagation() { stopped = true; } });
    assert.ok(stopped, type);
  }
  const cancel = buttonWithText(find(".bv-edit-bar"), "Cancel");
  clock.value = "0:12.600"; clock.dispatchEvent({ type: "change" });
  assert.equal(buttonWithText(find(".bv-edit-bar"), "Cancel"), cancel);
  assert.match(textOf(find("[data-hit-id]")), /0:12.400/);
  await live.drain();
  assert.equal(marks()[0].timeMs, 12000);
  cancel.click();
  assert.equal(find('[aria-label="Hit time"]').value, "0:12.000");
  assert.equal(textOf(find("[data-bso-label-window]")), "00:12.000 → —");
  live.video.currentTime = 12.2;
  press("Start"); press("Save time"); await live.drain();
  assert.equal(marks()[0].timeMs, 12200);
  assert.equal(labels().length, 0);
  press("+0.1 s"); find('[data-bso-shot="Clear"]').click();
  find("[data-bso-label-save]").click(); await live.drain();
  assert.equal(labels()[0].startSec, 12.3);
  buttonWithText(find(".bv-file-bar"), "Undo").click(); await live.drain();
  assert.deepEqual(marks().map(hit => hit.timeMs).sort(), [12200, 12400]);
});

test("one-tap review: a held dirty hit cannot reopen from a clean selection in the other format", async () => {
  const { live, tap, find, press } = await hitEditor();
  tap(12); await live.drain();
  find("[data-hit-id]").click(); press("Doubles");
  find("[data-hit-id]").click(); find('[data-bso-shot="Drive"]').click();
  press("Singles");
  assert.equal(find('[aria-label="Hit time"]'), null);
  press("Doubles");
  assert.equal(find('[data-bso-shot="Drive"]').getAttribute("aria-pressed"), "true");
  assert.match(find("[data-mark-hit]").className, /secondary/);
});

test("one-tap review: folded H ignores hidden rights and leaves focused controls intact on each tap", async () => {
  const { live, tap, find, panel, marks } = await hitEditor();
  const rights = find("[data-bso-source-provenance]");
  rights.open = true; rights.dispatchEvent({ type: "toggle" });
  find("[data-bso-panel-collapse]").click();
  live.host().shadowRoot.activeElement = find("[data-mark-hit]");
  assert.ok(live.emitKey("h"));
  find("[data-review-hits]").click();
  assert.equal(find("[data-bso-source-provenance]").getAttribute("open"), null);
  const undo = buttonWithText(panel(), "Undo hit"), row = find("[data-hit-id]");
  live.host().shadowRoot.activeElement = undo;
  live.video.currentTime = 12.4;
  assert.ok(live.emitKey("h"));
  tap(12.8);
  assert.equal(buttonWithText(panel(), "Undo hit"), undo);
  assert.equal(find("[data-hit-id]"), row);
  await live.drain();
  assert.equal(marks().length, 3);
});

test("one-tap review: replacement and undo regroup the same contacts in the list and timeline", async () => {
  const { broadcasts: [sample] } = JSON.parse(await readFile("corpus/rally-review.json", "utf8"));
  const key = `youtube:${new URL(sample.url).searchParams.get("v")}`;
  const review = rallyModel.normalizeDocument({ source: { id: sample.broadcast, videoKey: key, videoUrl: sample.url }, intervals: sample.evidence.slice(3, 5) });
  const prior = { eventId: "serve-b", shot: "Serve", player: "B", startSec: 1177, source: "manual" };
  const { live, tap, panel, find, press, marks, labels } = await hitEditor({ videoKey: key, labeling: true,
    manualLabelsByVideo: { [key]: [prior] }, rallyReviewsByVideo: { [key]: review } }, sample.url);
  tap(1177.2); tap(1178.36); await live.drain();
  const initial = marks();
  const saved = labels();
  press("This rally");
  function check(expected) {
    assert.deepEqual(panel().querySelectorAll("[data-hit-id]").map(node => node.getAttribute("data-hit-id")), expected);
    assert.deepEqual(panel().querySelectorAll("[data-hit-mark]").map(node => node.getAttribute("data-hit-mark")), expected);
    assert.deepEqual(panel().querySelectorAll('[data-bso-label-source="manual"]').map(row => row.getAttribute("data-bso-event-id")), expected.length ? [prior.eventId] : []);
    assert.deepEqual(marks(), initial);
    assert.deepEqual(labels(), saved);
  }
  function checkScopes(expected) {
    check(expected);
    press("All shots"); check(initial.map(hit => hit.id));
    press("This rally"); check(expected);
  }
  checkScopes(initial.map(hit => hit.id));
  const replacement = rallyModel.normalizeDocument(review);
  replacement.intervals[0].action = "correction";
  replacement.intervals[0].corrected.startSec = 1179;
  press("Import review JSON");
  const input = live.documentRef.querySelector("[data-bso-rally-import-input]");
  input.files = [{ name: "review.json", text: () => rallyModel.serialize(replacement) }];
  input.dispatchEvent({ type: "change" }); await live.drain();
  checkScopes([]);
  assert.ok(find("[data-review-hits]").disabled);
  find("[data-review-hits]").click(); check([]);
  find("[data-bso-rally-undo]").click(); await live.drain();
  checkScopes(initial.map(hit => hit.id));
  press("Find score"); find("[data-review-hits]").click();
  find('[data-bso-shot="Clear"]').click(); find("[data-bso-label-save]").click(); await live.drain();
  assert.equal(find('[aria-label="Hit time"]').value, "19:38.360");
});

test("one-tap review: only an acknowledged conversion reaches the live stroke feed", async () => {
  const { live, find, tap, press, labels } = await hitEditor({ videoKey: "youtube:real-match", enabled: true, labeling: true });
  live.onMessage({ type: "SET_PANELS", panels: { feed: true } });
  tap(12); await live.drain();
  const feed = () => live.overlayRoot().querySelector('[data-bso-panel="feed"]').querySelectorAll('[data-bso-label-source="manual"]');
  find("[data-hit-id]").click(); find('[data-bso-shot="Drive"]').click();
  live.worker.failNext(); find("[data-bso-label-save]").click();
  assert.equal(feed().length, 0);
  await live.drain(); assert.equal(feed().length, 0);
  press("Retry save"); await live.drain();
  assert.deepEqual(feed().map(row => row.getAttribute("data-bso-event-id")), [labels()[0].eventId]);
});

test("one-tap review: a submitted hit waiting on editor layout warns before leaving", async () => {
  const { live, tap, find } = await hitEditor();
  tap(12); await live.drain();
  find("[data-hit-id]").click(); find('[data-bso-shot="Drive"]').click();
  find("[data-bso-panel-collapse]").click(); find("[data-bso-panel-collapse]").click();
  function warns() {
    let warned = false;
    live.emitWindow("beforeunload", { preventDefault() { warned = true; } });
    return warned;
  }
  assert.equal(warns(), false);
  find("[data-bso-label-save]").click();
  assert.ok(warns());
  await live.drain(); assert.equal(warns(), false);
});

test("one-tap review: switch save follows shot choice, invalid clocks, ties and correction", async () => {
  const { live, tap, find, press, labels, marks } = await hitEditor();
  tap(12); tap(12.4); await live.drain();
  find("[data-hit-id]").click(); press("+0.1 s");
  find(".bv-feed").querySelectorAll("[data-hit-id]")[1].click();
  const save = find("[data-bso-label-save]"), both = find("[data-switch-shot]").querySelector("button");
  assert.ok(both.disabled);
  find('[data-bso-shot="Lift"]').click();
  assert.equal(both.disabled, false);
  const clock = find('[aria-label="Hit time"]');
  for (const value of ["bad", "999:59", "0:12.400"]) {
    clock.value = value; clock.dispatchEvent({ type: "change" });
    assert.ok(save.disabled && both.disabled && find("[data-save-time]").disabled, value);
    find("[data-save-time]").click(); save.click(); both.click(); await live.drain();
    assert.equal(labels().length, 0);
    assert.equal(marks()[0].timeMs, 12000);
  }
  clock.value = "0:12.300"; clock.dispatchEvent({ type: "change" });
  assert.equal(both.disabled, false);
  both.click(); await live.drain();
  assert.equal(labels()[0].startSec, 12.3);
  assert.equal(find('[aria-label="Hit time"]').value, "0:12.400");
});

for (const format of ["CSV", "JSON"]) test(`one-tap review: ${format} duplicates wait for the submitted hit`, async () => {
  const source = await hitEditor();
  source.tap(12); await source.live.drain();
  source.find("[data-hit-id]").click(); source.find('[data-bso-shot="Clear"]').click();
  source.find("[data-bso-label-save]").click(); await source.live.drain();
  fileChoice(source.panel(), "Export", format).click();
  const output = source.live.context.__BV_CONTENT_SINGLETON_V1__;
  const { live, tap, panel, find, labels } = await hitEditor();
  tap(12); await live.drain();
  find("[data-hit-id]").click(); find('[data-bso-shot="Drive"]').click();
  fileChoice(panel(), "Import", format).click();
  const input = live.documentRef.querySelector(format === "CSV" ? "[data-bso-import-csv-input]" : "[data-bso-import-dataset-input]");
  find("[data-bso-label-save]").click();
  input.files = [{ text: () => format === "CSV" ? output.lastExportCsv : output.lastExportDatasetJson }];
  input.dispatchEvent({ type: "change" });
  assert.equal(find('[data-bso-label-source="manual"]'), null);
  await live.drain();
  assert.deepEqual(labels().map(row => [row.eventId, row.shot]), [[source.labels()[0].eventId, "Drive"]]);
  assert.match(textOf(panel()), /Imported 0 labels · skipped 1 duplicate/);
});

test("one-tap review: undoing the last conversion keeps a separate suggestion available", async () => {
  const { live, panel, find, tap } = await hitEditor({ videoKey: "youtube:real-match", enabled: true, labeling: true });
  live.publishRuntimeView({ analyzer: "fixture-probe-v1", phase: "result", fallbacks: [], capabilities: {}, result: { kind: "runtime-integration-probe" } });
  tap(12); await live.drain();
  find("[data-hit-id]").click(); find('[data-bso-shot="Drive"]').click();
  find("[data-bso-label-save]").click(); await live.drain();
  assert.ok(buttonWithText(panel(), "Accept suggestion"));
  buttonWithText(find(".bv-file-bar"), "Undo").click(); await live.drain();
  assert.ok(buttonWithText(panel(), "Accept suggestion"));
});

test("one-tap review: recovery shows the refused contact outside This rally without widening it", async () => {
  const { broadcasts: [sample] } = JSON.parse(await readFile("corpus/rally-review.json", "utf8"));
  const key = `youtube:${new URL(sample.url).searchParams.get("v")}`;
  const review = rallyModel.normalizeDocument({ source: { id: sample.broadcast, videoKey: key, videoUrl: sample.url }, intervals: sample.evidence.slice(3, 5) });
  const { live, tap, find, press } = await hitEditor({ videoKey: key, labeling: true, rallyReviewsByVideo: { [key]: review } }, sample.url);
  tap(1177.2); await live.drain(); press("This rally");
  live.worker.failNext(); tap(1184); await live.drain();
  assert.match(textOf(find(".bv-save-recovery")), /19:44\.000/);
  assert.doesNotMatch(textOf(find(".bv-shot-list")), /19:44\.000/);
});

for (const [time, step] of [[0.05, "−0.1 s"], [89.95, "+0.1 s"]]) {
  test(`one-tap review: ${step} beyond the video keeps the chosen shot and player ready to save`, async () => {
    const { live, tap, find, press, labels } = await hitEditor();
    live.video.duration = 90;
    tap(time); await live.drain();
    find("[data-hit-id]").click();
    find('[data-bso-shot="Drive"]').click(); find('[data-bso-player-id="A"]').click();
    press(step);
    assert.equal(find("[data-bso-label-save]").disabled, false);
    find("[data-bso-label-save]").click(); await live.drain();
    assert.deepEqual(labels().map(row => [row.startSec, row.shot, row.player]), [[time, "Drive", "A"]]);
  });
}

// Saved review ownership: only a missing review permits automatic creation.
test("saved review lookup protects the editor from overwriting blocked rallies", async () => {
  const { broadcasts } = JSON.parse(await readFile("corpus/rally-review.json"));
  const { broadcast: id, url: videoUrl, evidence } = broadcasts[0];
  const videoKey = `youtube:${new URL(videoUrl).searchParams.get("v")}`;
  const { window: reviewWindow } = JSON.parse(await readFile(`corpus/timelines/${id}.json`));
  const doc = { source: { id, videoKey, videoUrl, reviewWindow }, intervals: evidence };
  for (const [name, review] of reviewCases(doc)) {
    const storedState = { videoKey, videoUrl, settings: { rallyLabelerEnabled: true }, rallyReviewsByVideo: review ? { [videoKey]: review } : {} };
    const live = await createSession({ videoUrl, storedState, bundle: true });
    live.video.duration = reviewWindow.end;
    live.flushStorage();
    const root = live.overlayRoot();
    const blocked = name !== "usable" && name !== "missing";
    assert.equal(/saved review.*different video/i.test(textOf(root)), blocked, name);
    assert.equal(Boolean(buttonWithText(root, "Add missing rally")), !blocked, name);
    const stored = live.storageWrites.at(-1).bvState.rallyReviewsByVideo[videoKey];
    if (review) assert.deepEqual(structuredClone(stored), review, name);
    else assert.equal(stored.intervals.length, 0);
  }
});

test("review tools keep the saved hit, bookmarks and playback separate from timing history", async () => {
  const state = savedPractice();
  const { live, find, press, key, marks } = await hitEditor(state, state.videoUrl);
  const current = () => live.context.BVMatchTools.snapshot(live.storage.bvState, key, "active");
  const row = current().rallies[7];
  const target = live.context.BVMatchTools.ref(current(), row);
  const open = { type: "EDIT_RALLY", key, rally: row.id, target, version: current().version };
  let ok;
  const reply = response => { ok = response.ok; };
  live.onMessage(open, {}, reply);
  assert.equal(ok, true);
  assert.equal(live.video.currentTime, 12);
  live.onMessage({ ...open, target: { ...target, startMs: 0 }, type: "GO_TO_SERVE" }, {}, reply);
  assert.equal(ok, false);
  assert.equal(live.video.currentTime, 12);
  live.onMessage({ ...open, type: "GO_TO_SERVE" }, {}, reply);
  assert.equal(live.video.currentTime, 196);
  const mark = { type: "REVIEW_NOTE", key, command: { kind: "bookmarks", context: live.context.BVMatchTools.context(current()), value: { items: [target] } } };
  assert.ok(await live.worker.send(mark));
  const fold = find(".bv-match-tools").querySelector("details");
  fold.open = true;
  fold.dispatchEvent({ type: "toggle" });
  function choose(kind) {
    const picker = find('[aria-label="Timing to check"]');
    picker.selectedIndex = live.context.BVRallyCheck.inspect(current()).findIndex(check => check.kind === kind);
    assert.notEqual(picker.selectedIndex, -1);
    picker.dispatchEvent({ type: "change" });
  }
  choose("end");
  press("Preview timing");
  press("Mark hit");
  await live.drain();
  press("Cancel timing");
  assert.equal(current().rallies.at(-1).endMs, 1003600);
  choose("gap");
  press("Add pending rally");
  await live.drain();
  assert.equal(current().rallies.length, 38);
  find("[data-bso-rally-undo]").click();
  await live.drain();
  assert.equal(current().rallies.length, 37);
  assert.ok(await live.worker.send({ ...mark, command: { ...mark.command, context: live.context.BVMatchTools.context(current()), value: { question: "When do I cover the net?" } } }));
  find("[data-bso-rally-redo]").click();
  await live.drain();
  assert.equal(current().rallies.length, 38);
  assert.equal(current().annotations.bookmarks.question, "When do I cover the net?");
  const bookmarks = find(".bv-match-tools").querySelectorAll("details").find(node => textOf(node).includes("Bookmarks"));
  bookmarks.open = true;
  bookmarks.dispatchEvent({ type: "toggle" });
  assert.ok(buttonWithText(bookmarks, "Practice question in Match summary"));
  assert.equal(bookmarks.querySelector("textarea"), null);
  assert.doesNotMatch(textOf(bookmarks), /When do I cover/);
  assert.equal(current().annotations.bookmarks.items[0].intervalId, row.id);
  assert.equal(marks()[0].timeMs, 196000);
  assert.equal(live.video.currentTime, 196);
  assert.equal(live.runtimeStarts, 0);
});

// Import history must distinguish two reviews of the same exchange even when every interval ID repeats.
test("import undo and redo restore each review’s own break and question", async () => {
  const state = savedPractice();
  const { live, find, press, key } = await hitEditor(state, state.videoUrl);
  const { BVMatchTools: tools, BVRallyCheck: checks } = live.context;
  const read = () => tools.snapshot(live.storage.bvState, key, "active");
  const note = (kind, value) => live.worker.send({ type: "REVIEW_NOTE", key, command: { context: tools.context(read()), kind, value } });
  const { gap } = checks.inspect(read()).find(check => check.gap);
  assert.ok(await note("breaks", gap));
  assert.ok(await note("bookmarks", { question: "Who covers the net?" }));
  press("Import review JSON");
  const input = live.documentRef.querySelector("[data-bso-rally-import-input]");
  input.files = [{ name: "review.json", text: () => rallyModel.serialize(state.rallyReviewsByVideo[key]) }];
  input.dispatchEvent({ type: "change" });
  await live.drain();
  assert.notEqual(read().reviewId, gap.reviewId);
  assert.equal(read().breaks.length, 0);
  assert.ok(await note("bookmarks", { question: "Who takes the lift?" }));
  find("[data-bso-rally-undo]").click(); await live.drain();
  assert.equal(read().reviewId, gap.reviewId);
  assert.ok(!checks.inspect(read()).some(item => item.gap?.leftId === gap.leftId));
  assert.equal(read().annotations.bookmarks.question, "Who covers the net?");
  find("[data-bso-rally-redo]").click(); await live.drain();
  assert.equal(read().breaks.length, 0);
  assert.equal(read().annotations.bookmarks.question, "Who takes the lift?");
});

async function editorAtGap() {
  const state = savedPractice();
  const editor = await hitEditor(state, state.videoUrl);
  const { live, find, key } = editor;
  const tools = () => find(".bv-match-tools");
  const fold = tools().querySelector("details");
  fold.open = true;
  fold.dispatchEvent({ type: "toggle" });
  const read = () => live.context.BVMatchTools.snapshot(live.storage.bvState, key, "active");
  const checks = live.context.BVRallyCheck.inspect(read());
  const picker = find('[aria-label="Timing to check"]');
  picker.selectedIndex = checks.findIndex(check => check.gap);
  const gap = checks[picker.selectedIndex].gap;
  picker.dispatchEvent({ type: "change" });
  await live.drain();
  return { ...editor, gap, read, tools };
}

// Editor recovery: a storage rejection alone is not evidence that another tab edited the gap.
test("pending gap and import history remain retryable after a storage rejection", async () => {
  const { live, press, find, key, panel, read, gap } = await editorAtGap();
  async function retry(action) {
    const before = read();
    live.worker.failNext();
    action(); await live.drain();
    assert.equal(read().version, before.version);
    assert.ok(buttonWithText(panel(), "Retry save"));
    press("Retry save"); await live.drain();
    assert.notEqual(read().version, before.version);
  }
  await retry(() => press("Add pending rally"));
  assert.ok(read().rallies.some(row => row.startMs === gap.startMs && row.endMs === gap.endMs));
  const original = read().reviewId;
  const text = rallyModel.serialize(live.storage.bvState.rallyReviewsByVideo[key]);
  press("Import review JSON");
  const input = live.documentRef.querySelector("[data-bso-rally-import-input]");
  input.files = [{ name: "review.json", text: () => text }];
  await retry(() => input.dispatchEvent({ type: "change" }));
  const imported = read().reviewId;
  assert.notEqual(imported, original);
  await retry(() => find("[data-bso-rally-undo]").click());
  assert.equal(read().reviewId, original);
  await retry(() => find("[data-bso-rally-redo]").click());
  assert.equal(read().reviewId, imported);
});

// The first bookmark enters the worker queue before undo, but the editor has not received its notification yet.
test("a new addition at the same paused time cannot inherit a retired bookmark", async () => {
  const state = savedPractice();
  const { live, press, find, key } = await hitEditor(state, state.videoUrl);
  const tools = live.context.BVMatchTools;
  const read = () => tools.snapshot(live.storage.bvState, key, "active");
  press("Add missing rally"); await live.drain();
  const match = read(), first = match.rallies.find(row => row.startMs === 12000);
  const ref = tools.ref(match, first);
  const save = live.worker.send({ type: "REVIEW_NOTE", key, command: { kind: "bookmarks", context: tools.context(match), value: { items: [ref] } } });
  find("[data-bso-rally-undo]").click();
  press("Add missing rally");
  assert.ok(await save); await live.drain();
  const current = read();
  assert.notEqual(current.rallies.find(row => row.startMs === first.startMs).id, first.id);
  assert.equal(live.context.BVBookmarks.project(current).rows[0].status, "missing");
});

// Rally check must not offer to undo a break whose neighbouring boundaries changed.
test("break undo disappears when the marked gap no longer exists", async () => {
  const { live, press, key, read, tools, gap } = await editorAtGap();
  press("Mark break"); await live.drain();
  assert.ok(buttonWithText(tools(), "Undo break"));
  const next = structuredClone(live.storage.bvState);
  next.rallyReviewsByVideo[key] = rallyModel.resizeInterval(next.rallyReviewsByVideo[key], gap.leftId, "end", gap.startMs / 1000 + 1);
  assert.ok(await live.worker.send({ type: "STORE_MATCH", key, previous: read().version, version: "retimed", checks: read().confirmations, state: next }));
  assert.equal(read().breaks.length, 1);
  assert.equal(buttonWithText(tools(), "Undo break"), undefined);
});
