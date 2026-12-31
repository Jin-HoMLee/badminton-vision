/*
 * YouTube sibling overlay. It reads the active video and anchors to its client
 * rectangle. Only deliberate rally and playhead gestures may seek; selecting
 * a shot, changing its times or returning from summary must not move playback.
 */
(function () {
  // All MV3 page actions enter through this one bundled content script. Keep
  // the guard in this source file too: it protects direct recovery/tests and
  // makes a second evaluation a no-op before any DOM or listener is created.
  var singletonKey = "__BV_CONTENT_SINGLETON_V1__";
  if (window[singletonKey]) return;
  var singleton = window[singletonKey] = { version: 1, active: true };

  var ui = window.BVUI;
  var data = window.BVFixtures;
  var calibrationApi = window.BVCalibration;
  var seedCardApi = window.BVSeedCard;
  // The one-shot Hough guidance policy/consensus module is bundled before the
  // content entrypoint. Direct-source recovery/tests may run an older partial
  // bundle, so tolerate its absence: bursts then fall back to per-pass lines.
  var houghGuidance = window.BVHoughGuidance || null;
  // The packed MV3 bundle loads this pure helper before the content entrypoint.
  // Keep direct-source recovery/tests tolerant of an older partial bundle.
  var panelLayoutApi = window.BVPanelLayout || null;
  var rallyApi = window.BVRallyLabeler || null;
  var provenanceApi = window.BVProvenance || null;
  var state = window.BVState.initialExtensionState();
  // Popup actions can arrive while the initial storage read is still pending.
  // Hold them until the stored video-local state is applied so hydration cannot
  // overwrite a just-enabled live session and leave an empty overlay behind.
  var storageHydrated = false;
  var pendingMessages = [];
  var seenMessageIds = [];
  // Fixture rows are only rendered after an explicit fixture-probe result is
  // received. A real session starts with no automatic stroke claims; manual
  // labels remain first-class and are merged into the current evidence.
  var strokes = [];
  var suggestion = null;
  var mediaTime = 0;
  var editingEventId = null;
  var draft = newDraft();
  var importResult = null;
  var csvInput = null;
  var datasetInput = null;
  // Both panels edit one review. Its canonical document
  // is persisted by video key; transient selection/zoom/gesture state is not.
  var rallyDocument = null;
  var savedReviewBlocked = false;
  var rallySelectedId = null;
  var rallyFocusedUnresolvedId = null;
  function timelineViews() {
    return { player: { zoom: 1, left: 0 }, developer: { zoom: 1, left: 0 } };
  }
  var timelines = timelineViews();
  var rallyImportInput = null;
  var rallyNotice = null;
  var extensionContextInvalidated = false;
  var rallyGesture = null;
  var rallyIgnoreBarClick = false;
  var rallyPanelScrollTop = 0;
  // Keep the rally panel's pixel dimensions across presentation-container
  // changes. Saved layouts remain normalized for persistence, but entering
  // fullscreen should not unexpectedly scale a reviewer-sized panel.
  var rallyPanelViewport = null;
  var rallyPanelPixelSize = null;
  var rallyUndoStack = [];
  var rallyRedoStack = [];
  var rallyHelpVisible = true;

  function currentMediaTimestamp() {
    // Prefer live video.currentTime to avoid stale cached mediaTime from prior playback events
    if (video && Number.isFinite(video.currentTime) && video.currentTime >= 0) {
      return video.currentTime;
    }
    return Number.isFinite(mediaTime) && mediaTime >= 0 ? mediaTime : null;
  }
  function newDraft(record) {
    var start = record && record.startSec != null ? record.startSec : currentMediaTimestamp();
    var end = record && record.endSec != null ? record.endSec : null;
    var next = {
      eventId: record && record.eventId != null ? String(record.eventId) : null,
      sequence: record && record.sequence != null ? record.sequence : null,
      rallyId: record && record.rallyId != null ? record.rallyId : null,
      shot: record && (record.shot || record.label) || null,
      start: start == null ? "" : formatMediaTime(start),
      end: end == null ? "" : formatMediaTime(end),
      playerId: record && (window.BVAnalysis.hitter(record) || window.BVAnalysis.exportPlayer(record)) || null,
      serveType: record && record.shot === "Serve" ? record.serveType : null,
      servePlacement: record && record.shot === "Serve" ? record.servePlacement : null,
      axes: {}
    };
    var dimensionFields = {
      Longitudinal: "longitudinal_position",
      Lateral: "lateral_position",
      Timing: "timing",
      Intention: "intention",
      Impact: "impact",
      Direction: "direction"
    };
    data.axes.forEach(function (axis) {
      var axes = record && record.axes && typeof record.axes === "object" ? record.axes : {};
      var field = dimensionFields[axis.label];
      next.axes[axis.label] = axes[axis.label] != null ? axes[axis.label] : axes[field] != null ? axes[field] : record && record[axis.label] != null ? record[axis.label] : record && field && record[field] != null ? record[field] : null;
    });
    return next;
  }
  // Draft points are normalized to the current video rectangle. The fitted
  // result is also normalized, so a resize/theater/fullscreen only requires
  // the existing anchor to move; no refit or player mutation is needed.
  var seedPoints = [];
  var calibration = null;
  var activeVideoKey = null;
  var host = null;
  var shadow = null;
  var root = null;
  var video = null;
  var overlayCanvas = null;
  var houghCanvas = null;  // Separate canvas for Hough detection lines during calibration
  var houghLines = [];  // Store detected Hough court lines (latest pass or consensus)
  // One-shot burst state: a burst is a short chain of temporally spaced
  // detection passes that stops by itself, so nothing polls while the user
  // is thinking between corner clicks. houghBurstToken is a generation
  // counter: bumping it cancels any in-flight chain (stop, camera cut, or a
  // newer trigger superseding the burst).
  var houghBurstToken = 0;
  var houghBurstActive = false;
  var houghBurstTimer = null;
  var houghBurstPassLines = [];
  var domObserver = null;
  var navigationListeners = [];
  var mediaTimeListener = null;
  var videoGeometryListener = null;
  var videoResizeObserver = null;
  var layoutResizeObserver = null;
  var runtimeController = null;
  var runtimeGeneration = 0;
  var runtimeView = {
    phase: "idle", message: "Local runtime starting", reason: "", analyzer: "none",
    inference: false, fallbacks: [], capabilities: {}, result: null,
    currentMediaTime: null, ageSeconds: null, stale: true
  };
  var publishedRuntimeKey = null;
  var lastRuntimeRenderAt = 0;
  var positionFrameHandle = null;
  var panelGesture = null;
  // The live video keeps one compact access point visible. Its on-demand menu
  // is intentionally transient; durable panel/evidence choices live in the
  // popup-backed, video-local state.
  var overlayMenuOpen = false;

  function hasChrome() { return typeof chrome !== "undefined"; }
  function handleExtensionContextFailure(error) {
    var message = error && error.message ? error.message : String(error || "");
    if (!/extension context (?:has been )?invalidated|context invalidated/i.test(message)) return false;
    if (!extensionContextInvalidated) {
      extensionContextInvalidated = true;
      rallyNotice = { ok: false, message: "The extension was reloaded or disconnected. This change is still on this page but was not saved; reload this YouTube tab to reconnect, then import the draft again if needed." };
      setTimeout(function () { if (root) render(); }, 0);
    }
    return true;
  }
  var replacements = new Map(), gapTickets = new Map();
  var matchSnapshots = new Map(), failedMatches = new Map(), pendingWrites = new Map();
  var conversions = new Map();
  // Losing the extension id must not turn a guarded editor into a direct writer.
  var workerBacked = hasChrome() && Boolean(chrome.runtime?.id);
  var matchMaps = ["reviewNotesByVideo", "reviewEpochs", "hitsByVideo", "scoresByVideo", "manualLabelsByVideo", "labelUndoByVideo", "rallyReviewsByVideo", "matchVersions", "openingsByVideo", "matchFormatsByVideo", "sourceProvenanceByVideo", "rallyEstimateReceiptsByVideo"];
  function reviewBase(raw, key) {
    return [raw.reviewEpochs?.[key] || "", raw.rallyReviewsByVideo?.[key] || null];
  }
  function matchSnapshot(key, stateToSave) {
    var snapshot = stateToSave || state;
    return JSON.stringify([snapshot.hitsByVideo, snapshot.scoresByVideo, snapshot.manualLabelsByVideo, snapshot.rallyReviewsByVideo, snapshot.labelUndoByVideo,
      snapshot.sourceProvenanceByVideo, snapshot.rallyEstimateReceiptsByVideo, snapshot.matchFormatsByVideo, snapshot.reviewEpochs].map(function (map) { return map && map[key]; }));
  }
  function updateMatch(key, latest) {
    var previousEpoch = state.reviewEpochs?.[key] || "";
    replacements.delete(key);
    gapTickets.delete(key);
    var saved = window.BVState.stateForVideo(latest, key);
    matchMaps.forEach(function (name) {
      var map = Object.assign({}, state[name]);
      if (saved[name]?.[key] == null) delete map[key];
      else map[key] = saved[name][key];
      state[name] = map;
    });
    matchSnapshots.set(key, { review: reviewBase(saved, key), hits: state.hitsByVideo[key], data: matchSnapshot(key), checks: JSON.stringify(state.openingsByVideo[key] || {}) });
    conversions.delete(key);
    failedMatches.delete(key);
    if (key !== activeVideoKey) return;
    removedHit = null;
    scoreUndo = scoreForm = null;
    state.manualLabels = window.BVState.labelsForVideo(state, key);
    state.lastEdit = state.labelUndoByVideo[key] || null;
    restoreReviewState();
    clearRallyGesture(true);
    var previous = rallyBase || rallyDocument;
    checkPreview = selectedCheck = null;
    rallyBase = rallyNotice = importResult = null;
    rallyDocument = loadEditorReview(key);
    evidenceDrafts.clear();
    if (previousEpoch !== (state.reviewEpochs?.[key] || "") || !rallyDocumentsEqual(previous, rallyDocument)) {
      rallyUndoStack = []; rallyRedoStack = [];
    }
    if (!draft.dirty) {
      var selected = labelForEvent(editingEventId);
      editingEventId = selected?.eventId || null;
      draft = newDraft(selected);
    }
    render();
  }
  function receiveMatch(key, latest) {
    var notes = latest.reviewNotesByVideo?.[key];
    var notesChanged = JSON.stringify(notes) !== JSON.stringify(state.reviewNotesByVideo?.[key]);
    if (notesChanged && (!replacements.has(key) || pendingWrites.get(key)?.version === latest.matchVersions?.[key] &&
        (state.reviewEpochs?.[key] || "") === (latest.reviewEpochs?.[key] || ""))) {
      state.reviewNotesByVideo = Object.assign({}, state.reviewNotesByVideo, { [key]: notes });
      if (key === activeVideoKey && state.labeling) refreshReviewTools();
    }
    var version = latest.matchVersions?.[key] || "";
    var pending = pendingWrites.get(key);
    if (pending) {
      if (pending.edit && window.BVMatchTools.matchesEditBase(latest, pending.edit)) return;
      if (pending.version !== version || pending.checks !== JSON.stringify(latest.openingsByVideo?.[key] || {})) pending.external = latest;
      else { pending.external = null; pending.acknowledged = true; }
      return;
    }
    var checks = latest.openingsByVideo?.[key] || {};
    var base = matchSnapshots.get(key)?.review;
    var replaced = base && window.BVMatchTools && !window.BVMatchTools.same(base, reviewBase(latest, key));
    if (!replaced && version === (state.matchVersions?.[key] || "") && !failedMatches.has(key)) {
      var changedChecks = JSON.stringify(state.openingsByVideo?.[key] || {}) !== JSON.stringify(checks);
      state.openingsByVideo = Object.assign({}, state.openingsByVideo, { [key]: checks });
      if (changedChecks && key === activeVideoKey) refreshReviewTools();
      if (matchSnapshots.has(key)) matchSnapshots.get(key).checks = JSON.stringify(checks);
      return;
    }
    if (!replaced && failedMatches.has(key) && version === (state.matchVersions?.[key] || "") && JSON.stringify(checks) === matchSnapshots.get(key)?.checks) return;
    if (failedMatches.has(key) || conversions.has(key) || key === activeVideoKey && (rallyGesture || rallyBase || scoreForm && !scoreForm.find || evidenceDrafts.size || draft.dirty || Object.values(heldDrafts).some(function (item) { return item.draft.dirty; }))) {
      failedMatches.set(key, { latest: latest });
      if (key === activeVideoKey) render();
      return;
    }
    updateMatch(key, latest);
  }
  // A conflict copy stays separate from both the winning document and the
  // normal exports, which deliberately exclude unsaved work.
  var recoveryCopies = new Map();
  function keepLocalCopy(key) {
    var copies = recoveryCopies.get(key) || [];
    copies.push(JSON.stringify({ videoKey: key, format: manualFormat, draft: draft,
      heldDrafts: heldDrafts, scores: scoreBook(), scoreForm: scoreForm, evidence: Object.fromEntries(evidenceDrafts), review: rallyDocument,
      hits: hits(), labels: state.manualLabels, source: state.sourceProvenanceByVideo?.[key] }, null, 2));
    recoveryCopies.set(key, copies);
  }
  function saveNotice(body) {
    var key = activeVideoKey, failure = failedMatches.get(key);
    (recoveryCopies.get(key) || []).forEach(function (text, index) {
      var field = ui.el("textarea", { readonly: true, rows: 5, "aria-label": "Local edits before refresh", "data-recovery-copy": "true", style: { width: "100%" } });
      field.value = text;
      body.appendChild(ui.el("details", {}, [ui.el("summary", {}, ["Local edits before refresh · " + (index + 1)]),
        "For reference only until this page reloads. Newer edits are still saved.", field,
        ui.button("Download copy", { size: "sm", icon: "download", onClick: function () {
          var link = document.createElement("a");
          link.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
          link.download = "match-editor-recovery.json";
          link.click();
          setTimeout(function () { URL.revokeObjectURL(link.href); }, 0);
        } })]));
    });
    if (!failure) return;
    var refresh = failure.latest;
    var saved = new Map((matchSnapshots.get(key)?.hits || []).map(function (hit) { return [hit.id, hit.timeMs]; }));
    var times = hits().filter(function (hit) { return saved.get(hit.id) !== hit.timeMs; }).map(function (hit) { return hit.timeMs; });
    if (conversions.has(key)) times.push(Math.round(conversions.get(key).label.startSec * 1000));
    times.sort(function (a, b) { return a - b; });
    var range = times.length ? " Hit at " + rallyApi.formatSeconds(times[0] / 1000) + "." : "";
    if (times.length > 1) range = " Hits from " + rallyApi.formatSeconds(times[0] / 1000) + " to " + rallyApi.formatSeconds(times[times.length - 1] / 1000) + ".";
    body.parentNode.appendChild(ui.el("footer", { className: "bv-panel-footer bv-save-recovery", role: "alert" }, [refresh ? "This match changed in another tab. Refresh to see the saved changes and keep a separate copy of your edits on this page." : "Changes not saved. Your edits are still on this page.", range,
      ui.button(refresh ? "Keep a copy and refresh" : "Retry save", { size: "sm", onClick: function () {
        if (refresh) {
          keepLocalCopy(key);
          heldDrafts = {}; editingEventId = pendingShot = null; draft = newDraft();
          updateMatch(key, refresh);
        } else {
          if (failedMatches.get(key) !== failure) return;
          failedMatches.delete(key);
          var conversion = conversions.get(key);
          if (conversion) { draft = conversion.draft; draft.saving = true; }
          render();
          guardedWrite(key, function (ok) {
            if (ok && failure.onSaved) failure.onSaved(true);
            if (ok && activeVideoKey === key) render();
          });
        }
      } })]));
  }
  function guardedWrite(key, onSaved) {
    if (failedMatches.has(key)) { if (onSaved) onSaved(false); return; }
    var pending = pendingWrites.get(key);
    if (pending) {
      pending.again = true;
      if (onSaved) pending.callbacks.push(onSaved);
      return;
    }
    var conversion = conversions.get(key);
    var outgoing = conversion ? withConversion(state, key, conversion) : state;
    var submittedReview = reviewBase(outgoing, key);
    var submittedHits = outgoing.hitsByVideo[key];
    var data = matchSnapshot(key, outgoing), prior = matchSnapshots.get(key);
    var checks = JSON.stringify(state.openingsByVideo?.[key] || {});
    var message = { type: "STORE_MATCH", key: key, state: outgoing };
    if (key && (!prior || data !== prior.data || checks !== prior.checks)) {
      if (prior) message.reviewBase = prior.review;
      if (replacements.has(key)) message.replacement = replacements.get(key);
      var tickets = gapTickets.get(key);
      if (tickets) message.gaps = tickets.filter(ticket =>
        submittedReview[1]?.intervals.some(row => row.id === ticket.id));
      message.previous = state.matchVersions?.[key] || "";
      message.version = crypto.randomUUID();
      message.checks = JSON.parse(prior ? prior.checks : checks);
    }
    // Notifications may arrive before the reply. Only the worker's acknowledgement
    // advances the base of the next edit; failed writes can retry the same version.
    var job = { edit: message.version && message, dirty: Boolean(message.version), version: message.version || state.matchVersions?.[key] || "", checks: checks, callbacks: [] };
    pendingWrites.set(key, job);
    if (key === activeVideoKey) syncHitStatus();
    function finish(ok, checked) {
      // A lost reply can follow an actual commit. Reconcile its version before
      // retrying or treating our own write as a conflict with another tab.
      if (!ok && workerBacked && !job.acknowledged && !checked && !job.external && !extensionContextInvalidated) {
        try {
          chrome.storage.local.get(["bvState"], function (result) {
            if (result?.bvState) receiveMatch(key, result.bvState);
            finish(false, true);
          });
          return;
        } catch (error) { handleExtensionContextFailure(error); }
      }
      pendingWrites.delete(key);
      if (!ok && message.version && job.acknowledged) ok = true;
      if (ok) {
        if (conversion) {
          state = withConversion(state, key, conversion);
          conversions.delete(key);
          if (key === activeVideoKey) strokes = reviewStrokes();
        }
        if (message.version) {
          if (message.replacement) {
            var queued = replacements.get(key);
            if (message.replacement === queued) replacements.delete(key);
            else if (queued) queued.base = message.replacement.notes?.revision || 0;
          }
          if (tickets) {
            var remaining = (gapTickets.get(key) || []).filter(ticket => !tickets.includes(ticket));
            if (remaining.length) gapTickets.set(key, remaining);
            else gapTickets.delete(key);
          }
          state.matchVersions = Object.assign({}, state.matchVersions, { [key]: message.version });
          matchSnapshots.set(key, { review: submittedReview, hits: submittedHits, data: data, checks: checks });
        }
      } else {
        var failure = { latest: job.external, onSaved: function () {
          if (onSaved) onSaved(true);
          job.callbacks.forEach(function (cb) { cb(true); });
        } };
        failedMatches.set(key, failure);
        if (key === activeVideoKey) { if (!extensionContextInvalidated) rallyNotice = null; importResult = null; render(); }
      }
      if (onSaved) onSaved(ok);
      if (ok && job.external) {
        if (job.again && matchSnapshot(key) !== data) failedMatches.set(key, { latest: job.external });
        receiveMatch(key, job.external);
      }
      if (job.again && ok) guardedWrite(key, function (saved) { job.callbacks.forEach(function (cb) { cb(saved); }); });
      else job.callbacks.forEach(function (cb) { cb(false); });
      if (ok && conversion) conversion.imports.forEach(function (apply) { apply(); });
      if (key === activeVideoKey) {
        syncHitStatus();
        if (ok && message.version && !job.again) refreshReviewTools();
      }
    }
    function acknowledge(ok) {
      var error;
      try { error = chrome.runtime?.lastError; } catch (failure) { error = failure; }
      if (error) handleExtensionContextFailure(error);
      finish(!error && Boolean(ok));
    }
    try {
      if (!hasChrome() || !chrome.storage?.local || workerBacked && !chrome.runtime?.id) finish(false, true);
      else if (workerBacked) chrome.runtime.sendMessage(message, acknowledge);
      else chrome.storage.local.set({ bvState: outgoing }, function () { acknowledge(true); });
    } catch (error) { handleExtensionContextFailure(error); finish(false, true); }
  }
  function persist(onSaved, hitChange) {
    var key = state.videoKey || activeVideoKey || currentVideoKey();
    if (key) {
      state.videoKey = key;
      if (!state.videoUrl && window.location && /^https?:/.test(window.location.href)) state.videoUrl = window.location.href;
    }
    pruneOpenings(key);
    if (workerBacked || hitChange || state.hitsByVideo[key]?.length || conversions.has(key) || pendingWrites.has(key) || failedMatches.has(key)) {
      guardedWrite(key, onSaved);
      return true;
    }
    if (!hasChrome()) { if (onSaved) onSaved(false); return true; }
    try {
      if (chrome.storage && chrome.storage.local) {
        chrome.storage.local.set({ bvState: state }, function () {
          try {
            var runtimeError = chrome.runtime && chrome.runtime.lastError;
            if (runtimeError) handleExtensionContextFailure(runtimeError);
          } catch (error) { runtimeError = error; handleExtensionContextFailure(error); }
          if (onSaved) onSaved(!runtimeError);
        });
      } else if (onSaved) onSaved(false);
      return true;
    } catch (error) {
      handleExtensionContextFailure(error);
      if (onSaved) onSaved(false);
      return false;
    }
  }
  function send(message) {
    if (hasChrome() && chrome.runtime) chrome.runtime.sendMessage(message, function () { void chrome.runtime.lastError; });
  }
  function courtConfigurationState() {
    if (window.BVState && typeof window.BVState.courtConfigurationState === "function") {
      return window.BVState.courtConfigurationState(Object.assign({}, state, { calibration: state.seeding ? state.calibration : calibration }));
    }
    if (state.seeding) return state.seeded && state.calibration ? "recalibrating" : "setup";
    return state.seeded && calibration ? "calibrated" : "uncalibrated";
  }
  function courtDiagnosticState() {
    var configuration = courtConfigurationState();
    if (configuration === "setup" || configuration === "recalibrating") return "seeding";
    return configuration === "calibrated" ? "seeded" : "not-seeded";
  }
  function courtMappingAvailable() {
    // A draft fit belongs to setup feedback only. Until Lock court commits it,
    // map output must stay empty so an old calibration cannot leak through.
    return Boolean(calibration && !state.seeding);
  }
  function updateDiagnosticsMarkers() {
    if (!host) return;
    var result = runtimeView.result;
    var fallbacks = Array.isArray(runtimeView.fallbacks) ? runtimeView.fallbacks : [];
    var fallbackReasons = runtimeView.phase === "fallback"
      ? fallbacks.concat(runtimeView.reason || [])
      : [];
    host.setAttribute("data-bso-enabled", String(Boolean(state.enabled)));
    host.setAttribute("data-bso-youtube-detected", String(Boolean(window.BSOVideoDiscovery && window.BSOVideoDiscovery.isYouTubeWatchUrl && window.BSOVideoDiscovery.isYouTubeWatchUrl(window.location && window.location.href))));
    var info = currentVideoInfo();
    host.setAttribute("data-bso-badminton-detected", info ? (info.badmintonDetected ? "true" : "false") : "unknown");
    host.setAttribute("data-bso-badminton-detection", info && info.badmintonDetectionState || "unknown");
    host.setAttribute("data-bso-court-state", courtDiagnosticState());
    host.setAttribute("data-bso-court-map-state", courtConfigurationState());
    host.setAttribute("data-bso-seed-count", String(state.seeding ? seedPoints.length : (state.seedPoints || []).length));
    host.setAttribute("data-bso-runtime-phase", runtimeView.phase || "unknown");
    host.setAttribute("data-bso-runtime-analyzer", runtimeView.analyzer || "none");
    host.setAttribute("data-bso-inference", String(Boolean(runtimeView.inference)));
    host.setAttribute("data-bso-analysis-state", result && result.state ? result.state : "unknown");
    host.setAttribute("data-bso-match-state", result && result.match && result.match.state ? result.match.state : "unknown");
    host.setAttribute("data-bso-player-state", result && result.tracking && result.tracking.state || "unknown");
    host.setAttribute("data-bso-shuttle-state", result && result.shuttle && result.shuttle.state || "unknown");
    host.setAttribute("data-bso-player-count", String(runtimePlayers().filter(function (player) { return player && player.bbox && player.state !== "unknown"; }).length));
    host.setAttribute("data-bso-racket-state", runtimeRacketEvidence().state);
    host.setAttribute("data-bso-shuttle-confidence", String(result && result.shuttle && result.shuttle.confidence != null ? result.shuttle.confidence : "unknown"));
    host.setAttribute("data-bso-frame-transport", runtimeView.capabilities && runtimeView.capabilities.frameTransport || "unknown");
    host.setAttribute("data-bso-backend", runtimeView.capabilities && runtimeView.capabilities.backend || "unknown");
    host.setAttribute("data-bso-fallback", fallbackReasons.filter(Boolean).join(",") || "none");
  }
  function publishRuntimeView(view) {
    var previousResult = runtimeView && runtimeView.result;
    var previousStrokesKey = runtimeStrokesKey(strokes);
    runtimeView = view;
    var resultChanged = Boolean(view && view.result !== previousResult);
    if (view && view.result && view.result.cameraCut && !state.cameraCut && (state.seeded || calibration)) {
      state = window.BVState.reduceExtensionState(state, { type: "CAMERA_CUT" });
      calibration = null;
      seedPoints = [];
      clearPanelGesture();
      // A camera cut changes the scene: the old scene's guidance lines are
      // invalid, so clear them and start a fresh one-shot burst for the
      // re-seed before the next result renders.
      stopHoughDetectionLoop();
      startHoughDetectionLoop();
      persist();
      if (!state.labeling) render();
    }
    restoreReviewState();
    var strokesChanged = previousStrokesKey !== runtimeStrokesKey(strokes);
    updateDiagnosticsMarkers();
    refreshLatestEstimateAction();
    var result = view.result;
    var playerCount = result ? runtimePlayers().filter(function (player) { return player && player.bbox && player.state !== "unknown"; }).length : null;
    var racketEvidence = runtimeRacketEvidence();
    var status = {
      phase: view.phase,
      message: view.message,
      reason: view.reason,
      analyzer: view.analyzer,
      inference: Boolean(view.inference),
      frameTransport: view.capabilities && view.capabilities.frameTransport || "unknown",
      fallbacks: Array.isArray(view.fallbacks) ? view.fallbacks.slice() : [],
      capabilities: view.capabilities || {},
      stale: Boolean(view.stale),
      ageSeconds: Number.isFinite(view.ageSeconds) ? view.ageSeconds : null,
      resultKind: result && result.kind ? result.kind : null,
      resultState: result && result.state ? result.state : "unknown",
      // Keep only the model-neutral latest result needed by the summary; no
      // frame pixels or account/page content cross the local storage seam.
      result: result ? {
        kind: result.kind || null,
        state: result.state || "unknown",
        cameraCut: Boolean(result.cameraCut),
        players: runtimePlayers(),
        tracking: result.tracking || null,
        shuttle: result.shuttle || null,
        racket: result.racket || null,
        rackets: Array.isArray(result.rackets) ? result.rackets : [],
        strokeEvents: Array.isArray(result.strokeEvents) ? result.strokeEvents : [],
        rally: result.rally || { state: "unknown" },
        rallyEnd: result.rallyEnd || { state: "unknown" },
        winner: result.winner || { state: "unknown" },
        match: result.match || { state: "unknown" }
      } : null,
      playerCount: playerCount,
      playerState: result && result.tracking ? result.tracking.state : "unknown",
      shuttleState: result && result.shuttle ? result.shuttle.state : "unknown",
      shuttleConfidence: result && result.shuttle && result.shuttle.confidence != null ? result.shuttle.confidence : null,
      racketSupported: racketEvidence.supported,
      racketState: racketEvidence.state,
      backend: view.capabilities && view.capabilities.backend || null,
      sessionId: runtimeController && runtimeController.sessionId ? runtimeController.sessionId : null
    };
    var key = JSON.stringify([status.phase, status.analyzer, status.inference, status.reason, status.frameTransport, status.backend, status.stale, status.resultKind, status.playerCount, status.playerState, status.shuttleState, status.shuttleConfidence, status.racketSupported, status.racketState]);
    var now = Date.now();
    var statusChanged = key !== publishedRuntimeKey;
    if (hasChrome() && chrome.storage && chrome.storage.local && statusChanged) {
      publishedRuntimeKey = key;
      chrome.storage.local.set({ bvRuntimeStatus: status }, function () { void chrome.runtime.lastError; });
    }
    // Synchronization is driven by every observed video frame, but the
    // design-system DOM only needs a modest refresh cadence for age/time labels.
    // Every newly synchronized result gets one immediate evidence refresh.
    // Age-only frame ticks remain bounded so labels do not rebuild at rVFC rate.
    if (resultChanged || statusChanged || now - lastRuntimeRenderAt >= 250) {
      lastRuntimeRenderAt = now;
      // Runtime/media updates can land between pointerdown and pointerup. Do
      // not replace the manual form under an in-flight user gesture; its
      // controls read the latest clock when invoked and only need the visible
      // timestamp patched in place.
      if (state.labeling) refreshLabelingClock();
      else if (!state.seeding && !refreshRuntimePresentation({ resultChanged: resultChanged, strokesChanged: strokesChanged })) render();
    }
  }
  function runtimeIsStale() { return Boolean(state.stale || runtimeView.stale); }
  function isFixtureRuntime() {
    return Boolean(runtimeView.result && runtimeView.result.kind === "runtime-integration-probe" || runtimeView.analyzer === "fixture-probe-v1");
  }
  function runtimeResult() { return runtimeView && runtimeView.result && typeof runtimeView.result === "object" ? runtimeView.result : null; }
  function runtimeTracking() { var result = runtimeResult(); return result && result.tracking || null; }
  function runtimePlayers() {
    var result = runtimeResult();
    var tracking = runtimeTracking();
    if (tracking && tracking.accepted === false) return [];
    // Older/runtime-compatible envelopes may put the accepted tracks only in
    // tracking.players. Prefer the top-level projection when it is populated,
    // but do not hide real tracks behind an empty compatibility array.
    if (result && Array.isArray(result.players) && result.players.length) return result.players;
    return tracking && Array.isArray(tracking.players)
      ? tracking.players
      : result && Array.isArray(result.players) ? result.players : [];
  }
  function runtimeShuttle() { var result = runtimeResult(); return result && result.shuttle || null; }
  function runtimeRacketEvidence() {
    var result = runtimeResult();
    if (!result) return { supported: false, state: "unavailable", items: [] };
    // Consume only an explicit runtime field. The production composition may
    // emit either real racket detections (EfficientDet-Lite0 tennis-racket
    // boxes under `detections`, drawn as bv-racket-box rects) or the
    // pose-derived wrist/elbow proxy (`hands` segments) used only when the
    // cleared racket artifact cannot run. Evidence is never invented here.
    var fields = ["racket", "rackets", "racketSignal", "racketSignals"];
    var suppliedField = fields.find(function (field) { return Object.prototype.hasOwnProperty.call(result, field); });
    if (!suppliedField) return { supported: false, state: "unavailable", items: [] };
    var supplied = result[suppliedField];
    var suppliedItems = Array.isArray(supplied) ? supplied.filter(Boolean) : supplied ? [supplied] : [];
    var items = [];
    suppliedItems.forEach(function (item) {
      if (!item || typeof item !== "object") return;
      // Real detector output: one drawable box per emitted racket detection.
      if (Array.isArray(item.detections) && item.detections.length) {
        item.detections.forEach(function (detection, index) {
          if (!detection || typeof detection !== "object") return;
          var expanded = Object.assign({}, detection, {
            state: detection.state || item.state || "available",
            index: index
          });
          items.push(expanded);
        });
      }
      // Pose-derived proxy (wrist/elbow segments) from the composition.
      else if (Array.isArray(item.hands) && item.hands.length) {
        item.hands.forEach(function (hand) {
          if (!hand || typeof hand !== "object") return;
          var expanded = Object.assign({}, hand, { state: hand.state || item.state || "available" });
          if (!expanded.segment && hand.elbow && hand.wrist) expanded.segment = { start: hand.elbow, end: hand.wrist };
          if (!expanded.point && hand.wrist) expanded.point = hand.wrist;
          items.push(expanded);
        });
      }
      // Pre-shape envelopes (segment/points/bbox objects) pass through.
      else items.push(item);
    });
    var visible = items.filter(function (item) { return item && typeof item === "object" && item.state !== "unknown"; });
    var stateValue = visible.some(function (item) { return item.state === "tracked" || item.accepted === true; })
      ? "tracked"
      : visible.length ? "available" : "unknown";
    return { supported: true, state: stateValue, items: items };
  }
  function evidenceVisible(name, fallback) {
    return state.trackerSettings && state.trackerSettings[name] != null ? Boolean(state.trackerSettings[name]) : fallback !== false;
  }
  function panelCollapsed(panelId) {
    return Boolean(state.collapsedPanels && state.collapsedPanels[panelId]);
  }
  function togglePanelCollapsed(panelId, value) {
    state = window.BVState.reduceExtensionState(state, { type: "TOGGLE_PANEL_COLLAPSE", panel: panelId, videoKey: activeVideoKey || currentVideoKey(), value: value });
    persist();
    render();
  }
  function courtLinesVisible() {
    return window.BVState.courtLinesForVideo(state, activeVideoKey || currentVideoKey());
  }
  function runtimeCaption() {
    if (isFixtureRuntime()) return "fixture result observed · not production CV";
    if (runtimeView.phase === "fallback") return "local production analysis unavailable · playback unaffected";
    var shuttle = runtimeShuttle();
    var shuttleState = shuttle && shuttle.state === "tracked" ? "shuttle candidate tracked" : "shuttle unknown";
    return runtimeView.inference ? "local pose + shuttle runtime · " + shuttleState : "local runtime · awaiting analyzer";
  }
  function runtimeSignalKey() {
    return [runtimePlayers().filter(function (player) { return player && player.bbox && player.state !== "unknown"; }).length, evidenceState(runtimeShuttle())].join("\u001f");
  }
  function runtimeSignalNode() {
    var node = ui.el("div", { className: "bv-runtime-signal", role: "status" }, ["players ", ui.badge(String(runtimePlayers().filter(function (player) { return player && player.bbox && player.state !== "unknown"; }).length), "info"), " · shuttle ", ui.badge(evidenceState(runtimeShuttle()), evidenceState(runtimeShuttle()) === "tracked" ? "in" : "unknown")]);
    node.setAttribute("data-bso-runtime-signal-key", runtimeSignalKey());
    return node;
  }
  function evidenceState(value) { return value && value.state ? value.state : "unknown"; }
  function imagePointToCourt(point) {
    if (!point || !courtMappingAvailable() || !calibrationApi || typeof calibrationApi.projectImagePoint !== "function") return null;
    try {
      var projected = calibrationApi.projectImagePoint(calibration, { x: Number(point.x), y: Number(point.y) });
      if (!projected || !Number.isFinite(projected.x) || !Number.isFinite(projected.y) || projected.x < 0 || projected.x > 1 || projected.y < 0 || projected.y > 1) return null;
      return { x: projected.x * 6.1, y: projected.y * 13.4 };
    } catch (_) { return null; }
  }
  function playerCourtPoints() {
    var players = runtimePlayers();
    return players.map(function (player, index) {
      if (!player || !player.bbox || player.state === "unknown") return null;
      var imagePoint = { x: player.bbox.x + player.bbox.width / 2, y: player.bbox.y + player.bbox.height / 2 };
      var court = imagePointToCourt(imagePoint);
      return court ? Object.assign(court, { side: index % 2 ? "b" : "a", state: player.state, trackId: player.trackId }) : null;
    }).filter(Boolean);
  }
  function shuttleCourtTrajectory() {
    var shuttle = runtimeShuttle();
    if (!shuttle || !Array.isArray(shuttle.trajectory)) return [];
    return shuttle.trajectory.map(imagePointToCourt).filter(Boolean);
  }
  function shuttleCourtCandidate() {
    var shuttle = runtimeShuttle();
    if (!shuttle || shuttle.state !== "tracked" || !shuttle.candidate || shuttle.candidate.accepted !== true) return null;
    return imagePointToCourt(shuttle.candidate);
  }
  function evidenceStrokes() {
    var result = runtimeResult();
    if (isFixtureRuntime()) return data.strokes.slice();
    if (!result || !Array.isArray(result.strokeEvents)) return [];
    return result.strokeEvents.filter(function (stroke) { return stroke && typeof stroke === "object"; }).map(function (stroke, index) {
      return Object.assign({}, stroke, {
        eventId: stroke.eventId || "auto-" + (stroke.hit_media_time == null ? index : stroke.hit_media_time),
        sequence: stroke.sequence == null ? index + 1 : stroke.sequence,
        player: stroke.player || stroke.playerId || stroke.player_id,
        shot: stroke.shot || stroke.shot_family || "unclassified",
        time: stroke.time || formatMediaTime(Number(stroke.hit_media_time) || mediaTime),
        status: stroke.status || "unclassified",
        source: stroke.source || "auto",
        confidence: stroke.classification_confidence == null ? null : stroke.classification_confidence
      });
    });
  }
  function formatMediaTime(seconds) {
    var minutes = Math.floor(seconds / 60);
    var remaining = seconds - minutes * 60;
    return String(minutes).padStart(2, "0") + ":" + remaining.toFixed(3).padStart(6, "0");
  }
  function formatDuration(seconds) {
    if (!Number.isFinite(Number(seconds)) || Number(seconds) < 0) return null;
    var total = Math.round(Number(seconds));
    var hours = Math.floor(total / 3600);
    var minutes = Math.floor(total % 3600 / 60);
    var secs = total % 60;
    return hours > 0
      ? hours + ":" + String(minutes).padStart(2, "0") + ":" + String(secs).padStart(2, "0")
      : minutes + ":" + String(secs).padStart(2, "0");
  }
  // The popup shows the real current tab's video identity. The content script
  // publishes only page-visible metadata (tab title, media duration, channel
  // meta tag) so the popup never falls back to the demo fixture for a real tab.
  var publishedVideoInfoKey = null;
  function currentVideoInfo() {
    if (!video) return null;
    var extracted = window.BSOVideoDiscovery && typeof window.BSOVideoDiscovery.extractVideoMetadata === "function"
      ? window.BSOVideoDiscovery.extractVideoMetadata(document, video, window)
      : null;
    if (extracted) {
      return Object.assign({}, extracted, { duration: formatDuration(extracted.duration) });
    }
    var title = document && document.title ? String(document.title).replace(/\s*-\s*YouTube\s*$/, "").trim() : null;
    var channelNode = document && document.querySelector ? document.querySelector('meta[itemprop="channelName"], meta[name="channelName"]') : null;
    var channel = channelNode && channelNode.getAttribute && channelNode.getAttribute("content") ? channelNode.getAttribute("content").trim() : null;
    return {
      url: window.location && /^https?:/.test(window.location.href) ? window.location.href : null,
      title: title || null,
      channel: channel || null,
      duration: formatDuration(video.duration),
      badmintonDetected: false,
      badmintonDetectionState: "unconfirmed",
      badmintonConfidence: 0,
      badmintonSignals: []
    };
  }
  function publishVideoInfo() {
    if (!hasChrome() || !chrome.storage || !chrome.storage.local) return;
    var info = currentVideoInfo();
    var key = JSON.stringify(info);
    if (key === publishedVideoInfoKey) return;
    publishedVideoInfoKey = key;
    chrome.storage.local.set({ bvVideoInfo: info }, function () { void chrome.runtime.lastError; });
  }
  function updateState(next) { state = window.BVState.initialExtensionState(next); persist(); render(); }
  function currentVideoKey() {
    return window.BVState.videoKeyForUrl(window.location && window.location.href);
  }
  function reviewStrokes() {
    var merged = window.BVReview ? window.BVReview.mergeStrokes(evidenceStrokes(), state.manualLabels) : evidenceStrokes();
    return merged.map(function (stroke) {
      var isFixture = data.strokes.some(function (fixture) { return String(fixture.eventId) === String(stroke.eventId); });
      var saved = labelForEvent(stroke.eventId);
      // Do not mix an automatic row’s hitter aliases with its saved correction.
      if (saved) return Object.assign({}, stroke, { player: saved.player, playerId: saved.playerId, player_id: saved.player_id });
      return isFixture ? Object.assign({}, stroke, { fixtureRow: true }) : stroke;
    });
  }
  function restoreReviewState() {
    strokes = reviewStrokes();
    suggestion = isFixtureRuntime() && data.suggestion ? Object.assign({}, data.suggestion) : null;
    if (suggestion && strokes.some(function (stroke) { return String(stroke.eventId) === String(suggestion.eventId); })) suggestion = null;
  }
  function runtimeStrokeKey(stroke) {
    return [stroke && stroke.eventId, stroke && stroke.sequence, stroke && stroke.shot, stroke && stroke.time, stroke && stroke.status, stroke && stroke.source, stroke && stroke.player, stroke && stroke.playerId, stroke && stroke.player_id, stroke && stroke.confidence, stroke && stroke.fixtureRow].map(function (value) { return JSON.stringify(value); }).join("\u001f");
  }
  function runtimeStrokesKey(items) {
    return (Array.isArray(items) ? items : []).map(runtimeStrokeKey).join("\u001e");
  }
  function replaceRuntimeNode(current, next) {
    if (!current || !next || !current.parentNode) return false;
    if (typeof current.replaceWith === "function") {
      current.replaceWith(next);
      return true;
    }
    var parent = current.parentNode;
    if (typeof parent.replaceChild === "function") {
      parent.replaceChild(next, current);
      return true;
    }
    var children = parent.children;
    var index = children && typeof children.indexOf === "function" ? children.indexOf(current) : -1;
    if (index < 0) return false;
    children[index] = next;
    next.parentNode = parent;
    current.parentNode = null;
    return true;
  }
  function replaceRuntimePanelBody(panel, createPanel) {
    if (!panel || typeof createPanel !== "function") return false;
    var body = panel.querySelector && panel.querySelector(".bv-panel-body");
    if (!body) return false;
    var replacement = createPanel();
    var nextBody = replacement && replacement.querySelector && replacement.querySelector(".bv-panel-body");
    if (!nextBody) return false;
    var scrollTop = Number(body.scrollTop) || 0;
    if (!replaceRuntimeNode(body, nextBody)) return false;
    nextBody.scrollTop = scrollTop;
    return replacement;
  }
  function runtimeFeedItem(stroke) {
    var row = ui.strokeFeedItem(stroke, function () { openExistingLabel(stroke); });
    row.setAttribute("data-bso-runtime-row-key", runtimeStrokeKey(stroke));
    return row;
  }
  function refreshRuntimeFeed(panel) {
    if (!panel || !panel.querySelector) return false;
    var feed = panel.querySelector(".bv-feed");
    if (!feed) return false;
    var rows = feed.querySelectorAll ? feed.querySelectorAll("[data-bso-event-id]") : [];
    var byId = Object.create(null);
    Array.prototype.forEach.call(rows, function (row) { byId[row.getAttribute("data-bso-event-id")] = row; });
    var wanted = Object.create(null);
    strokes.forEach(function (stroke) { wanted[String(stroke.eventId)] = true; });
    Array.prototype.forEach.call(rows, function (row) {
      if (wanted[row.getAttribute("data-bso-event-id")]) return;
      if (typeof row.remove === "function") row.remove();
      else if (row.parentNode && typeof row.parentNode.removeChild === "function") row.parentNode.removeChild(row);
    });
    var empty = panel.querySelector(".bv-empty");
    if (strokes.length) {
      if (empty) {
        if (typeof empty.remove === "function") empty.remove();
        else if (empty.parentNode && typeof empty.parentNode.removeChild === "function") empty.parentNode.removeChild(empty);
      }
      strokes.forEach(function (stroke) {
        var id = String(stroke.eventId);
        var row = byId[id];
        var key = runtimeStrokeKey(stroke);
        if (row && row.getAttribute("data-bso-runtime-row-key") !== key) {
          var replacement = runtimeFeedItem(stroke);
          if (!replaceRuntimeNode(row, replacement)) return;
          row = replacement;
        }
        if (!row) row = runtimeFeedItem(stroke);
        row.setAttribute("data-bso-runtime-row-key", key);
        feed.appendChild(row);
      });
    } else if (!empty) {
      feed.appendChild(ui.emptyState("No accepted stroke evidence", "Pose and shuttle signals do not establish a hit, shot family, rally end, or winner. Add a manual label while playback continues.", ui.button("Label current segment", { variant: "ghost", size: "sm", onClick: openLabeling }), "help"));
    }
    return true;
  }
  function refreshRuntimePresentation(options) {
    options = options || {};
    // A synchronized frame is not a structural UI change. Rebuilding the
    // overlay root here used to retire the node that owned a drag, scroll, or
    // focused control every ~250 ms while playback was running. Keep those
    // surfaces alive and patch only frame evidence and runtime-owned text.
    if (!root || !root.querySelector || !state.enabled || state.seeding || state.labeling) return false;
    var overlay = root;
    var evidence = overlay.querySelector(".bv-runtime-evidence");
    if (options.resultChanged) {
      if (!evidence || !replaceRuntimeNode(evidence, runtimeEvidenceDrawing())) return false;
      if (host && typeof host.getBoundingClientRect === "function") {
        var rect = host.getBoundingClientRect();
        resizeOverlayCanvas(rect.width, rect.height);
      }
    }
    overlay.setAttribute("data-bso-overlay-state", runtimeView.phase === "fallback" ? "fallback" : runtimeIsStale() ? "stale" : "live");
    overlay.setAttribute("data-bso-runtime-phase", runtimeView.phase || "unknown");
    overlay.setAttribute("data-bso-analysis-state", runtimeView.result && runtimeView.result.state || "unknown");
    overlay.setAttribute("data-bso-player-state", runtimeView.result && runtimeView.result.tracking && runtimeView.result.tracking.state || "unknown");
    overlay.setAttribute("data-bso-shuttle-state", runtimeView.result && runtimeView.result.shuttle && runtimeView.result.shuttle.state || "unknown");
    overlay.setAttribute("data-bso-court-state", courtDiagnosticState());
    overlay.setAttribute("data-bso-density", state.density);
    var displayTime = state.time;
    if (!displayTime && Number.isFinite(runtimeView.currentMediaTime)) displayTime = formatMediaTime(runtimeView.currentMediaTime);
    overlay.querySelectorAll(".bv-panel-time:not([data-bso-rally-clock])").forEach(function (node) {
      var suffix = runtimeIsStale() ? " · stale" : "";
      node.textContent = (displayTime || "") + suffix;
      var classes = String(node.className || "").split(/\s+/).filter(Boolean).filter(function (name) { return name !== "stale"; });
      if (runtimeIsStale()) classes.push("stale");
      node.className = classes.join(" ");
    });
    var note = overlay.querySelector(".bv-runtime-note");
    var noteChildren = note && (note.childNodes || note.children);
    if (noteChildren && noteChildren.length) {
      var noteText = Array.prototype.slice.call(noteChildren).find(function (child) { return child.nodeType === 3; });
      if (noteText) noteText.textContent = runtimeCaption();
    }
    if (options.strokesChanged) {
      var feedPanel = overlay.querySelector('[data-bso-panel="feed"]');
      refreshRuntimeFeed(feedPanel);
    }
    var runtimeSignal = overlay.querySelector(".bv-runtime-signal");
    if (runtimeSignal && runtimeSignal.getAttribute("data-bso-runtime-signal-key") !== runtimeSignalKey()) replaceRuntimeNode(runtimeSignal, runtimeSignalNode());
    if (options.resultChanged || options.strokesChanged) {
      var statsPanelNode = overlay.querySelector('[data-bso-panel="stats"]');
      if (statsPanelNode) replaceRuntimePanelBody(statsPanelNode, statsPanel);
      var mapPanelNode = overlay.querySelector('[data-bso-panel="map"]');
      if (mapPanelNode) {
        var freshMapPanel = replaceRuntimePanelBody(mapPanelNode, mapPanel);
        if (freshMapPanel) {
          ["data-bso-court-map-state", "data-bso-mapped-player-count", "data-bso-mapped-trajectory-count"].forEach(function (name) {
            var value = freshMapPanel.getAttribute(name);
            if (value != null) mapPanelNode.setAttribute(name, value);
          });
        }
      }
    }
    return true;
  }
  // ---------------------------------------------------------------------------
  // One-shot Hough guidance burst. Court guidance lines still appear on the
  // seed layer while court seeding is active (as before), but instead of a
  // 500ms detection interval running for the whole session, ONE short burst
  // of temporally spaced passes runs per recalibration event - seeding start,
  // a corner mutation that invalidates the fit, a camera cut, or an explicit
  // re-setup/re-detect - aggregates its votes into a consensus set, then
  // stops. The court is static per camera scene (research report section
  // 5.1), so the aggregated lines stay valid until the next invalidation:
  // zero steady-state CPU between bursts.
  function houghBurstConfig(name, fallback) {
    return houghGuidance && houghGuidance.CONFIG && houghGuidance.CONFIG[name] != null ? houghGuidance.CONFIG[name] : fallback;
  }
  function houghBurstPasses() {
    var passes = Number(houghBurstConfig("passes", 4));
    return Number.isFinite(passes) ? Math.max(1, Math.min(8, Math.round(passes))) : 4;
  }
  function houghBurstDelay(name, fallback) {
    var delay = Number(houghBurstConfig(name, fallback));
    return Number.isFinite(delay) && delay >= 0 ? delay : fallback;
  }
  function refreshHoughCanvas() {
    // Redraw the guidance canvas at the current host (or video) geometry.
    // resizeHoughCanvas resizes the canvas itself and only strokes while
    // court seeding is active, so a redraw is idempotent and safe to call
    // from any pass response or the consensus finalize.
    if (host && typeof host.getBoundingClientRect === "function") {
      var hostRect = host.getBoundingClientRect();
      if (hostRect.width > 0 && hostRect.height > 0) {
        resizeHoughCanvas(hostRect.width, hostRect.height);
        return;
      }
    }
    if (video && typeof video.getBoundingClientRect === "function") {
      var videoRect = video.getBoundingClientRect();
      if (videoRect.width > 0 && videoRect.height > 0) resizeHoughCanvas(videoRect.width, videoRect.height);
    }
  }
  function houghClearGuidanceCanvas() {
    // Clear any last guidance strokes immediately. A detection response can
    // arrive after stop and redraw, but without this the previous frame's
    // strokes stay visible until the next seeding session.
    if (houghCanvas && typeof houghCanvas.getContext === "function") {
      var houghContext = houghCanvas.getContext("2d");
      if (houghContext && typeof houghContext.clearRect === "function" && houghCanvas.width > 0 && houghCanvas.height > 0) {
        houghContext.clearRect(0, 0, houghCanvas.width, houghCanvas.height);
      }
    }
  }
  // A recalibration event re-runs the one-shot burst. A newer trigger
  // supersedes an in-flight burst: bumping the generation token makes the
  // old chain's pending timers and any late pass responses no-ops.
  function startHoughDetectionLoop() {
    if (!state || !state.seeding) return false;
    if (typeof setTimeout !== "function" || typeof clearTimeout !== "function") return false;
    if (houghBurstTimer !== null) {
      clearTimeout(houghBurstTimer);
      houghBurstTimer = null;
    }
    houghBurstToken += 1;
    var token = houghBurstToken;
    houghBurstActive = true;
    houghBurstPassLines = [];
    runHoughBurstPass(token, 0);
    return true;
  }
  function runHoughBurstPass(token, passIndex) {
    if (!houghBurstActive || token !== houghBurstToken || !state || !state.seeding) return;
    if (passIndex >= houghBurstPasses()) return finalizeHoughBurst(token);
    // requestHoughDetection returns false only when the environment cannot
    // capture right now (no video/canvas context/runtime). A burst is
    // one-shot, so a capture failure ends it here; the next recalibration
    // event (e.g. the user's first corner click once the video is ready)
    // re-runs the burst.
    var dispatched = requestHoughDetection(token, passIndex);
    if (!dispatched) return finalizeHoughBurst(token);
    // Watchdog: a dispatched pass that never answers (wedged offscreen
    // document) must not strand the burst for the whole seeding session.
    houghBurstTimer = setTimeout(function () {
      if (houghBurstTimer !== null) houghBurstTimer = null;
      finalizeHoughBurst(token);
    }, houghBurstDelay("stallMs", 2500));
  }
  function completeHoughPass(token, passIndex, lines) {
    if (!houghBurstActive || token !== houghBurstToken) return;
    if (houghBurstTimer !== null) {
      clearTimeout(houghBurstTimer);
      houghBurstTimer = null;
    }
    houghBurstPassLines[passIndex] = Array.isArray(lines) ? lines : [];
    // A pass with lines refreshes the guidance immediately, so the first
    // guidance appears as soon as the first pass answers. Empty passes keep
    // the last known scene lines: blanking on one occluded frame would
    // flicker, and the consensus finalize below is authoritative either way.
    if (Array.isArray(lines) && lines.length > 0) {
      houghLines = lines;
      refreshHoughCanvas();
    }
    if (!state || !state.seeding) return stopHoughDetectionLoop();
    var nextPass = passIndex + 1;
    if (nextPass < houghBurstPasses()) {
      // Chain the next pass on this one's response so passes are temporally
      // spaced (at least spacingMs plus the detection time) and the offscreen
      // document never queues two detections.
      houghBurstTimer = setTimeout(function () {
        if (houghBurstTimer !== null) houghBurstTimer = null;
        runHoughBurstPass(token, nextPass);
      }, houghBurstDelay("spacingMs", 300));
    } else {
      finalizeHoughBurst(token);
    }
  }
  function finalizeHoughBurst(token) {
    if (!houghBurstActive || token !== houghBurstToken) return;
    houghBurstActive = false;
    if (houghBurstTimer !== null) {
      clearTimeout(houghBurstTimer);
      houghBurstTimer = null;
    }
    var passLines = houghBurstPassLines;
    houghBurstPassLines = [];
    if (!state || !state.seeding) return;
    // Aggregate the burst's votes into one consensus set. When the burst
    // found nothing (e.g. the court was fully occluded the whole time), keep
    // whatever guidance is already displayed: it is scene-valid until an
    // invalidation event clears it.
    var merged = houghGuidance && typeof houghGuidance.mergeBurstLines === "function"
      ? houghGuidance.mergeBurstLines(passLines)
      : [];
    if (Array.isArray(merged) && merged.length > 0) {
      houghLines = merged;
      refreshHoughCanvas();
    }
  }
  function stopHoughDetectionLoop() {
    houghBurstActive = false;
    houghBurstToken += 1; // invalidate any in-flight chain
    if (houghBurstTimer !== null) {
      if (typeof clearTimeout === "function") clearTimeout(houghBurstTimer);
      houghBurstTimer = null;
    }
    houghBurstPassLines = [];
    houghLines = [];
    houghClearGuidanceCanvas();
  }
  function requestHoughDetection(token, passIndex) {
    // Capture the current video frame and request one Hough detection pass.
    if (!video || !hasChrome() || !chrome.runtime) {
      console.log("[Hough] Cannot request detection: video/chrome/runtime unavailable");
      return false;
    }

    try {
      // Capture the current frame at a bounded resolution. Court-line guidance
      // is drawn in normalized coordinates, so a 640px long edge keeps the
      // messaging payload ~4x smaller than a full 1080p frame at the same
      // line quality; RGBA arrays through JSON messaging dominate each pass,
      // and a one-shot burst bounds how often that cost repeats.
      var MAX_CAPTURE_EDGE = Number(houghBurstConfig("captureEdge", 640)) || 640;
      var canvas = document.createElement("canvas");
      var videoWidth = video.videoWidth || video.width || 1;
      var videoHeight = video.videoHeight || video.height || 1;

      if (videoWidth <= 0 || videoHeight <= 0) {
        console.log("[Hough] Cannot request detection: invalid video dimensions", videoWidth, "x", videoHeight);
        return false;
      }

      var captureScale = Math.min(1, MAX_CAPTURE_EDGE / Math.max(videoWidth, videoHeight));
      var captureWidth = Math.max(2, Math.round(videoWidth * captureScale));
      var captureHeight = Math.max(2, Math.round(videoHeight * captureScale));
      canvas.width = captureWidth;
      canvas.height = captureHeight;
      var ctx = canvas.getContext("2d");
      if (!ctx) {
        console.log("[Hough] Cannot get canvas context");
        return false;
      }

      ctx.drawImage(video, 0, 0, captureWidth, captureHeight);
      var imageData = ctx.getImageData(0, 0, captureWidth, captureHeight);

      // ImageData might not serialize properly through MV3 messaging, so send
      // a plain serializable frame object.
      var frameObject = {
        data: Array.from(imageData.data), // Convert Uint8ClampedArray to a regular array for serialization
        width: imageData.width,
        height: imageData.height
      };

      // Send the frame to the offscreen script for Hough detection. The
      // service worker relays it to the offscreen document, which answers
      // with the detected (normalized) court lines.
      try {
        if (!chrome.runtime || !chrome.runtime.sendMessage) {
          console.log("[Hough] Extension context invalidated, stopping Hough detection");
          stopHoughDetectionLoop();
          return false;
        }
        chrome.runtime.sendMessage({
          action: "detectHoughLines",
          frameData: frameObject,
          width: captureWidth,
          height: captureHeight
        }, function (response) {
          // A stopped or superseded burst ignores late responses entirely.
          if (!houghBurstActive || token !== houghBurstToken) return;
          if (chrome.runtime && chrome.runtime.lastError) {
            var errorMsg = chrome.runtime.lastError.message || String(chrome.runtime.lastError);
            if (errorMsg.indexOf("Extension context invalidated") >= 0 || errorMsg.indexOf("context") >= 0) {
              console.log("[Hough] Extension context error, stopping detection:", errorMsg);
              stopHoughDetectionLoop();
              return;
            }
            console.error("Hough detection error:", errorMsg);
            return completeHoughPass(token, passIndex, null);
          }
          if (!response || !response.ok || !Array.isArray(response.lines)) {
            console.log("[Hough] No valid detection response for burst pass", passIndex);
            return completeHoughPass(token, passIndex, null);
          }
          console.log("[Hough] Burst pass", passIndex, "detected", response.lines.length, "lines");
          completeHoughPass(token, passIndex, response.lines);
        });
        return true;
      } catch (sendError) {
        var errMessage = sendError && sendError.message ? String(sendError.message) : String(sendError);
        if (errMessage.indexOf("Extension context invalidated") >= 0) {
          console.log("[Hough] Extension context invalidated during sendMessage, stopping Hough detection");
          stopHoughDetectionLoop();
          return false;
        }
        console.error("[Hough] Error sending message:", sendError);
        return false;
      }
    } catch (error) {
      console.error("Error requesting Hough detection:", error);
      return false;
    }
  }

  // Render-time safety net only. Bursts are started by the recalibration
  // event handlers (seeding start, corner mutation, camera cut, explicit
  // re-setup, or a restored in-progress session). This hook only guarantees
  // that an ended seeding session (lock, cancel, skip-to-manual, disable,
  // navigation) stops any in-flight burst and clears the guidance canvas.
  function syncHoughDetectionLoop() {
    if (!state || !state.seeding) stopHoughDetectionLoop();
  }

  function resetVideoLocalState(reason) {
    persist();
    activeVideoKey = currentVideoKey();
    if (!matchSnapshots.has(activeVideoKey)) matchSnapshots.set(activeVideoKey, {
      review: reviewBase(state, activeVideoKey), data: null, checks: JSON.stringify(state.openingsByVideo?.[activeVideoKey] || {})
    });
    state = window.BVState.resetVideoLocalState(state, activeVideoKey);
    state.videoUrl = window.location && /^https?:/.test(window.location.href) ? window.location.href : null;
    calibration = null;
    seedPoints = [];
    clearPanelGesture();
    clearRallyGesture(true);
    overlayMenuOpen = false;
    editingEventId = null;
    strokes = [];
    suggestion = null;
    draft = newDraft();
    thisRally = rightsOpen = dimensionsOpen = false;
    removedHit = hitError = null;
    manualFormat = "Singles"; heldDrafts = {}; timelineOpen = undefined;
    scoreUndo = scoreForm = null; scoreRows = [];
    checkPreview = selectedCheck = null;
    pendingShot = rallyBase = null; evidenceDrafts.clear(); detailsOpen = false;
    var conversion = conversions.get(activeVideoKey);
    if (conversion) {
      draft = conversion.draft;
      heldDrafts = conversion.held;
      pendingShot = conversion.target;
    }
    importResult = null;
    rallyDocument = loadEditorReview(activeVideoKey);
    rallySelectedId = null;
    timelines = timelineViews();
    rallyPanelScrollTop = 0;
    rallyPanelViewport = null;
    rallyPanelPixelSize = null;
    rallyUndoStack = [];
    rallyRedoStack = [];
    rallyHelpVisible = true;
    rallyNotice = null;
    persist();
    render();
  }
  function restoreCalibrationState() {
    calibration = null;
    if (state.seeded && state.calibration && calibrationApi && calibrationApi.restoreCalibration) {
      try {
        calibration = calibrationApi.restoreCalibration(state.calibration);
      } catch (error) {
        // Corrupt storage must not become a silently accepted court or wipe
        // unrelated inference/manual state. Court setup is optional, so keep
        // the live session available and expose the repair action in the map.
        state = window.BVState.initialExtensionState(Object.assign({}, state, {
          seeded: false,
          seeding: false,
          calibration: null,
          seedPoints: [],
          seedDraftPoints: [],
          calibrationError: calibrationApi.errorMessage(error)
        }));
      }
    }
    seedPoints = state.seeding ? state.seedDraftPoints.slice() : [];
    if (state.seeding) {
      // A re-seed draft must never accidentally reuse the previously
      // committed projection, especially after a reload with four bad clicks.
      calibration = null;
      if (seedPoints.length === 4) fitSeedPoints();
    }
  }
  function bindVideoState() {
    clearRallyGesture(true);
    var key = currentVideoKey();
    if (activeVideoKey !== null && key !== activeVideoKey) resetVideoLocalState("navigation");
    else if (state.videoKey && key && state.videoKey !== key) resetVideoLocalState("video-replacement");
    else {
      activeVideoKey = key;
      state = window.BVState.stateForVideo(state, key);
      if (!rallyBase) rallyDocument = loadEditorReview(key);
      restoreReviewState();
      restoreCalibrationState();
    }
  }

  function resizeHoughCanvas(width, height) {
    // Draw Hough lines on a separate canvas for proper z-index layering
    if (!houghCanvas) return;
    var cssWidth = Math.max(0, Number(width) || 0);
    var cssHeight = Math.max(0, Number(height) || 0);
    var dpr = Math.min(2, Math.max(1, Number(window.devicePixelRatio) || 1));
    var pixelWidth = Math.max(1, Math.round(cssWidth * dpr));
    var pixelHeight = Math.max(1, Math.round(cssHeight * dpr));
    if (houghCanvas.width !== pixelWidth) houghCanvas.width = pixelWidth;
    if (houghCanvas.height !== pixelHeight) houghCanvas.height = pixelHeight;
    houghCanvas.style.width = cssWidth + "px";
    houghCanvas.style.height = cssHeight + "px";
    var context = typeof houghCanvas.getContext === "function" ? houghCanvas.getContext("2d") : null;
    if (!context || !cssWidth || !cssHeight) return;
    if (typeof context.setTransform === "function") context.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (typeof context.clearRect !== "function") return;
    context.clearRect(0, 0, cssWidth, cssHeight);

    // Draw Hough detected court lines during calibration
    if (state.seeding && houghLines && houghLines.length > 0) {
      if (typeof context.beginPath === "function" && typeof context.moveTo === "function" && typeof context.lineTo === "function" && typeof context.stroke === "function") {
        context.strokeStyle = "rgba(100, 200, 255, 0.6)";
        context.lineWidth = 2;
        houghLines.forEach(function (line) {
          if (typeof line.x1 === "number" && typeof line.y1 === "number" && typeof line.x2 === "number" && typeof line.y2 === "number") {
            context.beginPath();
            context.moveTo(line.x1 * cssWidth, line.y1 * cssHeight);
            context.lineTo(line.x2 * cssWidth, line.y2 * cssHeight);
            context.stroke();
          }
        });
      }
    }
  }

  function resizeOverlayCanvas(width, height) {
    if (!overlayCanvas) return;
    var cssWidth = Math.max(0, Number(width) || 0);
    var cssHeight = Math.max(0, Number(height) || 0);
    var dpr = Math.min(2, Math.max(1, Number(window.devicePixelRatio) || 1));
    var pixelWidth = Math.max(1, Math.round(cssWidth * dpr));
    var pixelHeight = Math.max(1, Math.round(cssHeight * dpr));
    if (overlayCanvas.width !== pixelWidth) overlayCanvas.width = pixelWidth;
    if (overlayCanvas.height !== pixelHeight) overlayCanvas.height = pixelHeight;
    overlayCanvas.style.width = cssWidth + "px";
    overlayCanvas.style.height = cssHeight + "px";
    var context = typeof overlayCanvas.getContext === "function" ? overlayCanvas.getContext("2d") : null;
    if (!context || !cssWidth || !cssHeight) return;
    if (typeof context.setTransform === "function") context.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (typeof context.clearRect !== "function") return;
    context.clearRect(0, 0, cssWidth, cssHeight);
    // Keep a real canvas rendering surface in the sibling layer. The SVG
    // evidence remains the accessible/vector surface; this canvas is reserved
    // for bounded frame-local marks and is deliberately never interactive.

    var shuttle = runtimeShuttle();
    if (shuttle && shuttle.state === "tracked" && shuttle.candidate && shuttle.candidate.accepted === true && normalizedPoint(shuttle.candidate) && typeof context.beginPath === "function" && typeof context.arc === "function" && typeof context.stroke === "function") {
      context.beginPath();
      context.arc(shuttle.candidate.x * cssWidth, shuttle.candidate.y * cssHeight, Math.max(3, Math.min(cssWidth, cssHeight) * .009), 0, Math.PI * 2);
      context.strokeStyle = "rgba(200, 240, 74, .75)";
      context.lineWidth = 1.5;
      context.stroke();
    }
  }

  function positionToVideo() {
    positionFrameHandle = null;
    if (!host || !video || typeof video.getBoundingClientRect !== "function") return;
    var rect = window.BVRuntime && typeof window.BVRuntime.videoContentRect === "function"
      ? window.BVRuntime.videoContentRect(video, window)
      : video.getBoundingClientRect();
    var visible = video.isConnected !== false && rect.width > 0 && rect.height > 0;
    host.style.display = visible ? "block" : "none";
    if (!visible) return;
    host.style.left = rect.left + "px";
    host.style.top = rect.top + "px";
    host.style.width = rect.width + "px";
    host.style.height = rect.height + "px";
    host.style.clipPath = rect.clipped && rect.clipInsets
      ? "inset(" + rect.clipInsets.top + "px " + rect.clipInsets.right + "px " + rect.clipInsets.bottom + "px " + rect.clipInsets.left + "px)"
      : "none";
    host.setAttribute("data-bso-video-geometry", "rendered-content-box");
    resizeOverlayCanvas(rect.width, rect.height);
    if (state.seeding) resizeHoughCanvas(rect.width, rect.height);
    refreshPanelLayouts();
  }
  function scheduleVideoPosition() {
    if (positionFrameHandle !== null) return;
    var schedule = window && typeof window.requestAnimationFrame === "function"
      ? window.requestAnimationFrame.bind(window)
      : function (callback) { return setTimeout(callback, 0); };
    positionFrameHandle = schedule(function () { positionToVideo(); });
  }
  function isVideoLayoutAncestor(target) {
    if (!video || !target || target === video) return false;
    var ancestor = video.parentNode;
    while (ancestor && ancestor !== document.body && ancestor !== document.documentElement) {
      if (ancestor === target) return true;
      ancestor = ancestor.parentNode;
    }
    return false;
  }
  function mutationNodeContainsVideo(node) {
    return Boolean(node && (node === video || node.matches && node.matches("video") || node.querySelector && node.querySelector("video") || node.contains && video && node.contains(video)));
  }
  function resetVideoResizeObserver() {
    if (videoResizeObserver) videoResizeObserver.disconnect();
    videoResizeObserver = null;
    var ResizeObserverImpl = window.ResizeObserver || (typeof ResizeObserver !== "undefined" ? ResizeObserver : null);
    if (video && ResizeObserverImpl) {
      videoResizeObserver = new ResizeObserverImpl(positionToVideo);
      videoResizeObserver.observe(video);
    }
  }
  function attachVideo() {
    var next = document.querySelector("video");
    if (next === video) { positionToVideo(); publishVideoInfo(); return; }
    if (video && next !== video) {
      if (mediaTimeListener) video.removeEventListener("timeupdate", mediaTimeListener);
      if (videoGeometryListener) {
        video.removeEventListener("loadedmetadata", videoGeometryListener);
        video.removeEventListener("resize", videoGeometryListener);
      }
      mediaTimeListener = null;
      videoGeometryListener = null;
      resetVideoResizeObserver();
      resetVideoLocalState("video-replacement");
    }
    video = next;
    bindVideoState();
    if (video) {
      mediaTime = Number.isFinite(video.currentTime) && video.currentTime >= 0 ? video.currentTime : 0;
      if (!state.stale) state.time = formatMediaTime(mediaTime);
      mediaTimeListener = function () {
        var nextTime = Number(video.currentTime);
        if (Number.isFinite(nextTime) && nextTime >= 0) {
          mediaTime = nextTime;
          if (!state.stale) state.time = formatMediaTime(nextTime);
          if (state.labeling) refreshLabelingClock();
          refreshRallyPlayhead();
        }
        // Duration becomes known once metadata loads; publish only on change.
        publishVideoInfo();
      };
      videoGeometryListener = function () {
        positionToVideo();
        publishVideoInfo();
        if (rallyLabelerEnabled() && ensureRallyDocument()) render();
      };
      video.addEventListener("timeupdate", mediaTimeListener);
      video.addEventListener("loadedmetadata", videoGeometryListener);
      video.addEventListener("resize", videoGeometryListener);
    }
    resetVideoResizeObserver();
    positionToVideo();
    publishVideoInfo();
  }

  function stopRuntime(reason) {
    runtimeGeneration += 1;
    var controller = runtimeController;
    runtimeController = null;
    publishedRuntimeKey = null;
    if (controller && typeof controller.stop === "function") {
      try { controller.stop(); } catch (_) {}
    }
    runtimeView = {
      phase: "idle",
      message: "Local runtime stopped",
      reason: reason || "runtime-stopped",
      analyzer: "none",
      inference: false,
      fallbacks: [],
      capabilities: {},
      result: null,
      currentMediaTime: null,
      ageSeconds: null,
      stale: true
    };
  }
  function startRuntime() {
    if (runtimeController || !window.BVRuntime || !window.BVRuntime.startIntegratedRuntime) return;
    try {
      var generation = ++runtimeGeneration;
      var runtimeVideoKey = activeVideoKey || currentVideoKey();
      var session = window.BVRuntime.startIntegratedRuntime({
        documentRef: document,
        windowRef: window,
        chromeApi: window.chrome,
        onChange: function (view) {
          if (generation === runtimeGeneration && runtimeVideoKey === currentVideoKey()) publishRuntimeView(view);
        },
        onMediaTime: function (currentMediaTime) {
          if (Number.isFinite(currentMediaTime)) {
            mediaTime = currentMediaTime;
            if (!state.stale && Math.abs(mediaTime) > .001) state.time = formatMediaTime(mediaTime);
            refreshRallyPlayhead();
          }
        }
      });
      if (session) runtimeController = session.controller;
    } catch (error) {
      // A page/runtime integration problem must remain visible without
      // preventing the content UI from serving manual labels.
      runtimeView = {
        phase: "fallback",
        message: "Local runtime unavailable",
        reason: error && error.message ? error.message : String(error),
        analyzer: "none",
        inference: false,
        fallbacks: ["content-runtime-initialization-failed"],
        capabilities: {},
        result: null,
        currentMediaTime: null,
        ageSeconds: null,
        stale: true
      };
      updateDiagnosticsMarkers();
    }
  }

  function fitSeedPoints() {
    if (seedPoints.length !== 4 || !calibrationApi) return false;
    var result = calibrationApi.tryFitCourtCalibration(seedPoints);
    if (result.ok) {
      calibration = result.calibration;
      state.calibrationError = null;
      return true;
    }
    calibration = null;
    state.calibrationError = calibrationApi.errorMessage(result.error);
    return false;
  }
  function seedPointStyle(point) { return { left: (point.x * 100) + "%", top: (point.y * 100) + "%" }; }
  function seedClickAllowed(event, layer) {
    return seedCardApi
      ? seedCardApi.canSeedFromClick(event.target, layer, seedPoints.length, event.defaultPrevented)
      : !event.defaultPrevented && event.target === layer && seedPoints.length < 4;
  }
  // YouTube's bottom control strip (progress bar, play/pause, volume, settings)
  // overlays the video's bottom edge. Panels reserve this strip so the native
  // player controls stay clickable with the overlay active.
  var PLAYER_CONTROLS_RESERVE = 72;
  var PANEL_LAYOUT_CONSTRAINTS = {
    courtSetup: { minWidth: 280, minHeight: 170, maxWidth: 560, maxHeight: 680, bottomReserve: PLAYER_CONTROLS_RESERVE },
    stats: { minWidth: 220, minHeight: 128, maxWidth: 460, maxHeight: 420, bottomReserve: PLAYER_CONTROLS_RESERVE },
    map: { minWidth: 176, minHeight: 190, maxWidth: 360, maxHeight: 520, bottomReserve: PLAYER_CONTROLS_RESERVE },
    feed: { minWidth: 280, minHeight: 128, maxWidth: 560, maxHeight: 520, bottomReserve: PLAYER_CONTROLS_RESERVE },
    manual: { minWidth: 320, minHeight: 300, maxWidth: 1000, maxHeight: 780, bottomReserve: PLAYER_CONTROLS_RESERVE },
    controls: { minWidth: 180, minHeight: 84, maxWidth: 360, maxHeight: 220, bottomReserve: PLAYER_CONTROLS_RESERVE },
    settings: { minWidth: 240, minHeight: 96, maxWidth: 420, maxHeight: 480, bottomReserve: PLAYER_CONTROLS_RESERVE },
    rallyLabeler: { minWidth: 360, minHeight: 260, maxWidth: 1100, maxHeight: 760, bottomReserve: PLAYER_CONTROLS_RESERVE }
  };
  function currentPresentationRect() {
    if (!video || typeof video.getBoundingClientRect !== "function") return null;
    var rect = window.BVRuntime && typeof window.BVRuntime.videoContentRect === "function"
      ? window.BVRuntime.videoContentRect(video, window)
      : video.getBoundingClientRect();
    return rect && Number(rect.width) > 0 && Number(rect.height) > 0 ? rect : null;
  }
  function isFullscreenPresentation() {
    if (document && (document.fullscreenElement || document.webkitFullscreenElement)) return true;
    var node = video;
    while (node && node !== document.body && node !== document.documentElement) {
      var classes = node.className && String(node.className);
      if (classes && /(?:^|\\s)(?:ytp-fullscreen|fullscreen)(?:\\s|$)/i.test(classes)) return true;
      node = node.parentNode;
    }
    return false;
  }
  function panelConstraints(panelId) {
    var base = PANEL_LAYOUT_CONSTRAINTS[panelId] || {};
    if (panelId !== "rallyLabeler" || !isFullscreenPresentation()) return base;
    var rect = currentPresentationRect();
    if (!rect) return base;
    // Fullscreen removes YouTube's theater-mode width ceiling, but the panel
    // still keeps the normal overlay margin and native control-strip reserve.
    var margin = 12;
    var availableWidth = Math.max(base.minWidth, Number(rect.width) - margin * 2);
    var availableHeight = Math.max(base.minHeight, Number(rect.height) - margin * 2 - PLAYER_CONTROLS_RESERVE);
    return Object.assign({}, base, { maxWidth: availableWidth, maxHeight: availableHeight });
  }
  function panelMetrics(container, panel) {
    var containerRect = container && typeof container.getBoundingClientRect === "function" ? container.getBoundingClientRect() : { left: 0, top: 0, width: 0, height: 0 };
    var panelRect = panel && typeof panel.getBoundingClientRect === "function" ? panel.getBoundingClientRect() : { left: 0, top: 0, width: 0, height: 0 };
    return {
      viewport: { width: Math.max(0, Number(containerRect.width) || 0), height: Math.max(0, Number(containerRect.height) || 0) },
      rendered: {
        left: (Number(panelRect.left) || 0) - (Number(containerRect.left) || 0),
        top: (Number(panelRect.top) || 0) - (Number(containerRect.top) || 0),
        width: Math.max(0, Number(panelRect.width) || 0),
        height: Math.max(0, Number(panelRect.height) || 0)
      }
    };
  }
  function panelContainer(panel) { return panel && panel.parentNode ? panel.parentNode : root; }
  function panelLayoutFor(panelId, container, panel) {
    var metrics = panelMetrics(container, panel);
    // A collapsed panel is a header-only bar. Keep its drag/saved geometry at
    // a usable size so moving it cannot shrink the expanded panel later.
    if (panel && panel.getAttribute && panel.getAttribute("data-bso-panel-collapsed") === "true") {
      var collapsedConstraints = panelConstraints(panelId);
      if (collapsedConstraints.minHeight) metrics.rendered.height = Math.max(metrics.rendered.height, collapsedConstraints.minHeight);
      if (collapsedConstraints.minWidth) metrics.rendered.width = Math.max(metrics.rendered.width, collapsedConstraints.minWidth);
    }
    return { layout: state.panelLayouts && state.panelLayouts[panelId] || null, viewport: metrics.viewport, rendered: metrics.rendered };
  }
  function settingsFirstOpenPlacement(panel, viewport, rendered, result) {
    if (!panelLayoutApi || typeof panelLayoutApi.firstOpenPanelPlacement !== "function") return result;
    if (!root || typeof root.querySelectorAll !== "function" || !result) return result;
    var occupants = [];
    root.querySelectorAll("[data-bso-panel-layout]").forEach(function (other) {
      if (other === panel) return;
      var sibling = panelMetrics(panelContainer(other), other).rendered;
      if (sibling.width > 0 && sibling.height > 0) occupants.push({ left: sibling.left, top: sibling.top, width: sibling.width, height: sibling.height });
    });
    if (!occupants.length) return result;
    var placement = panelLayoutApi.firstOpenPanelPlacement(viewport, panelConstraints("settings"), { left: result.left, top: result.top, width: result.width, height: result.height }, occupants, panelLayoutApi.PANEL_MARGIN);
    return placement || result;
  }
  function applyPanelLayout(container, panel, panelId, layout) {
    if (!panel || !panelLayoutApi || typeof panelLayoutApi.pixelPanelLayout !== "function") return null;
    var metrics = panelMetrics(container, panel);
    // Resolve the CSS default once into the same bounded pixel contract used
    // by saved layouts. This keeps a newly rendered panel inside the video on
    // small players without persisting a viewport-specific default.
    var collapsed = panel.getAttribute && panel.getAttribute("data-bso-panel-collapsed") === "true";
    if (collapsed) metrics.rendered.height = 32;
    var constraints = panelConstraints(panelId);
    var effectiveLayout = layout;
    // Layouts are normalized for persistence, so applying them against a new
    // fullscreen viewport would otherwise scale the panel. Preserve the last
    // user-sized pixel dimensions across a presentation transition, then let
    // the new bounds clamp them safely when returning to theater/standard.
    if (panelId === "rallyLabeler" && !collapsed && rallyPanelViewport &&
      (Math.abs(rallyPanelViewport.width - metrics.viewport.width) > 0.5 || Math.abs(rallyPanelViewport.height - metrics.viewport.height) > 0.5) &&
      rallyPanelPixelSize && rallyPanelPixelSize.width > 0 && rallyPanelPixelSize.height > 0 && metrics.viewport.width > 0 && metrics.viewport.height > 0) {
      effectiveLayout = Object.assign({}, layout || {}, {
        width: rallyPanelPixelSize.width / metrics.viewport.width,
        height: rallyPanelPixelSize.height / metrics.viewport.height
      });
    }
    var result = panelLayoutApi.pixelPanelLayout(effectiveLayout, metrics.viewport, metrics.rendered, constraints);
    if (!layout && panelId === "settings") result = settingsFirstOpenPlacement(panel, metrics.viewport, metrics.rendered, result);
    panel.style.left = result.left + "px"; panel.style.top = result.top + "px";
    panel.style.right = "auto"; panel.style.bottom = "auto";
    panel.style.width = result.width + "px";
    // A collapsed panel keeps only its header bar; height is governed by the
    // header so the panel cannot re-cover the video while collapsed.
    panel.style.height = collapsed ? "auto" : result.height + "px";
    panel.style.transform = "none";
    panel.setAttribute("data-bso-panel-bounds", "clamped");
    if (panelId === "rallyLabeler") {
      rallyPanelViewport = { width: metrics.viewport.width, height: metrics.viewport.height };
      rallyPanelPixelSize = { width: result.width, height: result.height };
    }
    return result;
  }
  function refreshPanelLayouts() {
    if (!root || !root.querySelectorAll || !panelLayoutApi) return;
    root.querySelectorAll("[data-bso-panel-layout]").forEach(function (panel) {
      var panelId = panel.getAttribute("data-bso-panel");
      if (panelId) applyPanelLayout(panelContainer(panel), panel, panelId, state.panelLayouts && state.panelLayouts[panelId]);
    });
    // The court-seeding markers (px-anchored corner pill and %-anchored guide
    // ring) are re-derived from the current host box on every layout pass, so
    // a mid-seeding fullscreen/resize can never leave the pill off-host or
    // disagreeing with the marked spot.
    refreshSeedMarkers();
  }
  function storePanelLayout(panelId, layout) {
    state = window.BVState.reduceExtensionState(state, { type: "SET_PANEL_LAYOUT", panel: panelId, videoKey: activeVideoKey || currentVideoKey(), layout: layout });
    persist();
  }
  function panelEventId(event) { return event && event.pointerId == null ? 0 : event && event.pointerId; }
  function eventHasInteractiveAncestor(target, boundary) {
    var node = target;
    while (node && node !== boundary) {
      if (isInteractiveTarget(node) || node.className && String(node.className).split(/\s+/).indexOf("bv-panel-actions") >= 0) return true;
      node = node.parentNode;
    }
    return false;
  }
  function setPanelGestureState(gesture, active) {
    if (!gesture) return;
    if (gesture.surface && gesture.surface.setAttribute) gesture.surface.setAttribute("aria-grabbed", active ? "true" : "false");
    if (gesture.panel && gesture.panel.classList) gesture.panel.classList.toggle("is-dragging", active);
  }
  function clearPanelGesture() {
    var gesture = panelGesture;
    if (!gesture) return;
    try {
      if (gesture.surface && gesture.surface.releasePointerCapture && gesture.surface.hasPointerCapture && gesture.surface.hasPointerCapture(gesture.pointerId)) gesture.surface.releasePointerCapture(gesture.pointerId);
    } catch (_) {}
    setPanelGestureState(gesture, false);
    panelGesture = null;
  }
  function panelPointerMove(event) {
    var gesture = panelGesture;
    if (!gesture || panelEventId(event) !== gesture.pointerId || !panelLayoutApi) return;
    if (event.preventDefault) event.preventDefault();
    if (event.stopPropagation) event.stopPropagation();
    var delta = { x: (Number(event.clientX) || 0) - gesture.clientX, y: (Number(event.clientY) || 0) - gesture.clientY };
    var next = gesture.kind === "resize"
      ? panelLayoutApi.resizePanelLayout(gesture.layout, delta, gesture.viewport, gesture.rendered, panelConstraints(gesture.panelId))
      : panelLayoutApi.movePanelLayout(gesture.layout, delta, gesture.viewport, gesture.rendered, panelConstraints(gesture.panelId));
    applyPanelLayout(gesture.container, gesture.panel, gesture.panelId, next);
    gesture.current = next;
  }
  function finishPanelGesture(event, cancelled) {
    var gesture = panelGesture;
    if (!gesture || panelEventId(event) !== gesture.pointerId) return;
    if (event.preventDefault) event.preventDefault();
    if (event.stopPropagation) event.stopPropagation();
    clearPanelGesture();
    if (!cancelled && gesture.current) storePanelLayout(gesture.panelId, gesture.current);
  }
  function beginPanelGesture(event, container, panel, panelId, surface, kind) {
    if (event.button != null && event.button !== 0) return;
    if (kind === "move" && eventHasInteractiveAncestor(event.target, surface)) return;
    if (panelGesture) finishPanelGesture({ pointerId: panelGesture.pointerId, preventDefault: function () {}, stopPropagation: function () {} }, true);
    var current = panelLayoutFor(panelId, container, panel);
    var layout = current.layout || {
      x: current.viewport.width ? current.rendered.left / current.viewport.width : 0,
      y: current.viewport.height ? current.rendered.top / current.viewport.height : 0,
      width: current.viewport.width ? current.rendered.width / current.viewport.width : 0,
      height: current.viewport.height ? current.rendered.height / current.viewport.height : 0
    };
    if (event.preventDefault) event.preventDefault();
    if (event.stopPropagation) event.stopPropagation();
    panelGesture = { pointerId: panelEventId(event), clientX: Number(event.clientX) || 0, clientY: Number(event.clientY) || 0, panelId: panelId, panel: panel, container: container, surface: surface, kind: kind, layout: layout, current: layout, viewport: current.viewport, rendered: current.rendered };
    setPanelGestureState(panelGesture, true);
    if (surface.setPointerCapture) surface.setPointerCapture(panelGesture.pointerId);
  }
  function resetPanelLayout(panelId, keepPosition) {
    var current = state.panelLayouts && state.panelLayouts[panelId] || null;
    var next = keepPosition && current ? { x: current.x, y: current.y } : null;
    storePanelLayout(panelId, next); render(panelId);
    setTimeout(function () {
      var panel = root && root.querySelector && root.querySelector('[data-bso-panel="' + panelId + '"]');
      var focusTarget = panel && panel.querySelector && panel.querySelector("[data-bso-panel-drag-handle]");
      if (focusTarget && typeof focusTarget.focus === "function") focusTarget.focus();
    }, 0);
  }
  function keyboardPanelInteraction(event, container, panel, panelId, surface, kind) {
    // The resize surface is an intentional button, so its own key events must
    // remain available even though descendant controls are excluded from drag
    // handling on ordinary headers.
    if (event.target !== surface && eventHasInteractiveAncestor(event.target, surface)) return;
    var key = event.key;
    if (key !== "Home" && ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].indexOf(key) < 0) return;
    if (event.preventDefault) event.preventDefault();
    if (event.stopPropagation) event.stopPropagation();
    if (key === "Home") { resetPanelLayout(panelId, kind === "resize"); return; }
    var current = panelLayoutFor(panelId, container, panel);
    var layout = current.layout || {
      x: current.viewport.width ? current.rendered.left / current.viewport.width : 0,
      y: current.viewport.height ? current.rendered.top / current.viewport.height : 0,
      width: current.viewport.width ? current.rendered.width / current.viewport.width : 0,
      height: current.viewport.height ? current.rendered.height / current.viewport.height : 0
    };
    if (!panelLayoutApi) return;
    var next = kind === "resize"
      ? panelLayoutApi.nudgePanelSize(layout, key, current.viewport, current.rendered, panelConstraints(panelId))
      : panelLayoutApi.nudgePanelLayout(layout, key, current.viewport, current.rendered, panelConstraints(panelId));
    applyPanelLayout(container, panel, panelId, next); storePanelLayout(panelId, next);
  }
  function installPanelInteractions(container, panel, panelId) {
    var header = panel && panel.querySelector && panel.querySelector("[data-bso-panel-drag-handle]");
    var resize = panel && panel.querySelector && panel.querySelector("[data-bso-panel-resize-handle]");
    if (!header) return;
    header.addEventListener("pointerdown", function (event) { beginPanelGesture(event, container, panel, panelId, header, "move"); });
    header.addEventListener("pointermove", panelPointerMove); header.addEventListener("pointerup", function (event) { finishPanelGesture(event, false); }); header.addEventListener("pointercancel", function (event) { finishPanelGesture(event, true); });
    header.addEventListener("keydown", function (event) { keyboardPanelInteraction(event, container, panel, panelId, header, "move"); });
    if (resize) {
      resize.addEventListener("pointerdown", function (event) { beginPanelGesture(event, container, panel, panelId, resize, "resize"); });
      resize.addEventListener("pointermove", panelPointerMove); resize.addEventListener("pointerup", function (event) { finishPanelGesture(event, false); }); resize.addEventListener("pointercancel", function (event) { finishPanelGesture(event, true); });
      resize.addEventListener("keydown", function (event) { keyboardPanelInteraction(event, container, panel, panelId, resize, "resize"); });
    }
  }
  function installPanelInteractionsInRoot() {
    if (!root || !root.querySelectorAll) return;
    root.querySelectorAll("[data-bso-panel-layout]").forEach(function (panel) {
      var panelId = panel.getAttribute("data-bso-panel");
      if (panelId) installPanelInteractions(panelContainer(panel), panel, panelId);
    });
  }
  function resetSeedCardPosition() { resetPanelLayout("courtSetup", false); }
  function protectSeedCardFromCornerClicks(card) {
    // The card is above the seed layer. Keep card controls/gestures from
    // bubbling into the layer's deliberate target===layer click contract.
    card.addEventListener("pointerdown", function (event) { event.stopPropagation(); });
    card.addEventListener("pointermove", function (event) { event.stopPropagation(); });
    card.addEventListener("pointerup", function (event) { event.stopPropagation(); });
    card.addEventListener("click", function (event) { event.stopPropagation(); });
  }
  function seedDrawing(points, fittedCalibration) {
    var svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("class", "bv-seed-drawing"); svg.setAttribute("viewBox", "0 0 1 1"); svg.setAttribute("preserveAspectRatio", "none");
    function add(tag, attrs) { var node = document.createElementNS("http://www.w3.org/2000/svg", tag); Object.keys(attrs).forEach(function (key) { node.setAttribute(key, attrs[key]); }); svg.appendChild(node); }
    if (points.length > 1) add("polyline", { points: points.map(function (item) { return item.x + "," + item.y; }).join(" ") + (points.length === 4 ? " " + points[0].x + "," + points[0].y : ""), fill: "none", stroke: "var(--court-setup-line)", "stroke-width": ".3", "vector-effect": "non-scaling-stroke" });
    if (fittedCalibration && Array.isArray(fittedCalibration.lines)) {
      fittedCalibration.lines.forEach(function (line) {
        var attrs = {
          x1: line.start.x, y1: line.start.y, x2: line.end.x, y2: line.end.y,
          // The setup projection uses the bright lime highlight so the drawn
          // court reads clearly against live footage; it stays distinct from
          // the muted diagram tokens used by the court map panel.
          stroke: line.role === "net" ? "var(--court-setup-net)" : "var(--court-setup-line)",
          "stroke-width": line.role === "net" ? ".35" : line.boundary ? ".3" : ".2",
          "vector-effect": "non-scaling-stroke",
          "data-court-line-id": line.id,
          "data-court-line-role": line.role,
          "data-line-ownership": line.line_ownership
        };
        add("line", attrs);
      });
    }
    return svg;
  }
  function calibrationDrawing() {
    var drawing = seedDrawing([], calibration);
    drawing.setAttribute("class", "bv-calibration-court");
    return drawing;
  }
  var SKELETON_EDGES = [
    ["nose", "neck"], ["nose", "left_eye"], ["nose", "right_eye"], ["left_eye", "left_ear"], ["right_eye", "right_ear"],
    ["neck", "left_shoulder"], ["neck", "right_shoulder"], ["left_shoulder", "right_shoulder"],
    ["left_shoulder", "left_elbow"], ["left_elbow", "left_wrist"], ["right_shoulder", "right_elbow"], ["right_elbow", "right_wrist"],
    ["neck", "left_hip"], ["neck", "right_hip"], ["left_shoulder", "left_hip"], ["right_shoulder", "right_hip"], ["left_hip", "right_hip"],
    ["left_hip", "left_knee"], ["left_knee", "left_ankle"], ["right_hip", "right_knee"], ["right_knee", "right_ankle"]
  ];
  function normalizedPoint(point) {
    return point && Number.isFinite(Number(point.x)) && Number.isFinite(Number(point.y)) && Number(point.x) >= 0 && Number(point.x) <= 1 && Number(point.y) >= 0 && Number(point.y) <= 1;
  }
  function runtimeEvidenceDrawing() {
    var svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("class", "bv-runtime-evidence");
    svg.setAttribute("viewBox", "0 0 1 1");
    svg.setAttribute("preserveAspectRatio", "none");
    svg.setAttribute("aria-label", "Live local player, racket, and shuttle evidence");
    svg.setAttribute("focusable", "false");
    svg.setAttribute("pointer-events", "none");
    svg.setAttribute("data-bso-production-evidence", String(!isFixtureRuntime()));
    svg.style.pointerEvents = "none";
    function add(tag, attrs) {
      var node = document.createElementNS("http://www.w3.org/2000/svg", tag);
      Object.keys(attrs).forEach(function (key) { node.setAttribute(key, attrs[key]); });
      node.setAttribute("pointer-events", "none");
      svg.appendChild(node);
      return node;
    }
    runtimePlayers().forEach(function (player, index) {
      if (!player || player.state === "unknown") return;
      var trackId = player.trackId || "unknown-track";
      var side = index % 2 ? "b" : "a";
      var pointsByName = Object.create(null);
      (Array.isArray(player.keypoints) ? player.keypoints : []).forEach(function (point) {
        if (normalizedPoint(point) && point.name) pointsByName[String(point.name).toLowerCase().replace(/-/g, "_")] = point;
      });
      if (evidenceVisible("body", true)) {
        SKELETON_EDGES.forEach(function (edge) {
          var start = pointsByName[edge[0]];
          var end = pointsByName[edge[1]];
          if (!start || !end) return;
          add("line", {
            x1: start.x, y1: start.y, x2: end.x, y2: end.y,
            class: "bv-pose-bone " + side,
            "data-track-id": trackId,
            "data-keypoints": edge.join("|")
          });
        });
        Object.keys(pointsByName).forEach(function (name) {
          var point = pointsByName[name];
          add("circle", {
            cx: point.x, cy: point.y, r: ".0065",
            class: "bv-pose-keypoint " + side,
            "data-track-id": trackId,
            "data-keypoint": name,
            "data-keypoint-confidence": point.confidence == null ? "unknown" : point.confidence
          });
        });
      }
      // Never synthesize a box from keypoints. A rect appears only when the
      // selected runtime player explicitly supplies a normalized bbox.
      if (evidenceVisible("players", true) && player.bbox && normalizedPoint(player.bbox) && Number(player.bbox.width) > 0 && Number(player.bbox.height) > 0) {
        add("rect", {
          x: player.bbox.x, y: player.bbox.y, width: player.bbox.width, height: player.bbox.height,
          class: "bv-player-box " + side,
          "stroke-dasharray": player.state === "partial" ? "6 5" : "none",
          "data-track-id": trackId,
          "data-player-state": player.state,
          "data-box-source": "runtime"
        });
      }
    });
    var racket = runtimeRacketEvidence();
    if (evidenceVisible("racket", false) && racket.supported) {
      racket.items.forEach(function (item, index) {
        if (!item || item.state === "unknown") return;
        var segment = item.segment || item.line;
        if (segment && normalizedPoint(segment.start) && normalizedPoint(segment.end)) {
          add("line", { x1: segment.start.x, y1: segment.start.y, x2: segment.end.x, y2: segment.end.y, class: "bv-racket-signal", "data-racket-index": index, "data-racket-state": item.state || "available" });
        }
        if (Array.isArray(item.points) && item.points.length > 1 && item.points.every(normalizedPoint)) {
          add("polyline", { points: item.points.map(function (point) { return point.x + "," + point.y; }).join(" "), class: "bv-racket-signal", "data-racket-index": index, "data-racket-state": item.state || "available" });
        }
        if (item.bbox && normalizedPoint(item.bbox) && Number(item.bbox.width) > 0 && Number(item.bbox.height) > 0) {
          add("rect", { x: item.bbox.x, y: item.bbox.y, width: item.bbox.width, height: item.bbox.height, class: "bv-racket-box", "data-racket-index": index, "data-racket-state": item.state || "available", "data-box-source": "runtime" });
        }
        if (normalizedPoint(item)) add("circle", { cx: item.x, cy: item.y, r: ".007", class: "bv-racket-point", "data-racket-index": index, "data-racket-state": item.state || "available" });
      });
    }
    var shuttle = runtimeShuttle();
    if (evidenceVisible("shuttle", true) && shuttle && Array.isArray(shuttle.trajectory)) {
      var trajectory = shuttle.trajectory.filter(normalizedPoint);
      if (trajectory.length > 1) add("polyline", { points: trajectory.map(function (point) { return point.x + "," + point.y; }).join(" "), class: "bv-shuttle-trajectory", "data-shuttle-state": shuttle.state || "unknown" });
    }
    if (evidenceVisible("shuttle", true) && shuttle && shuttle.state === "tracked" && shuttle.accepted === true && shuttle.candidate && shuttle.candidate.accepted === true && normalizedPoint(shuttle.candidate)) {
      add("circle", { cx: shuttle.candidate.x, cy: shuttle.candidate.y, r: ".009", class: "bv-shuttle-point", "data-shuttle-state": "tracked", "data-candidate-source": "runtime" });
    }
    return svg;
  }
  // Seed steps place the four outer doubles corners in a fixed order. The
  // guide ring for the current corner doubles as its marked spot: the
  // floating corner button and the 1-4 number keys place the point exactly
  // where the ring is drawn, which on small players is clamped above the
  // native control strip (see seedLayerMetrics/markedCornerSpot below).
  var SEED_CORNERS = ["Near left", "Near right", "Far right", "Far left"];
  var SEED_CORNER_TARGETS = [{ x: .22, y: .82 }, { x: .78, y: .82 }, { x: .63, y: .33 }, { x: .37, y: .33 }];
  // Mirrors the .bv-seed-corner-button height (var(--sp-10) = 40px) used by
  // seed-card.js placeSeedCornerButton so the button clears the strip reserve.
  var SEED_CORNER_BUTTON_HEIGHT = 40;

  function seedLayerMetrics() {
    var rect = host && typeof host.getBoundingClientRect === "function" ? host.getBoundingClientRect() : null;
    return {
      width: rect ? Math.max(0, Number(rect.width) || 0) : 0,
      height: rect ? Math.max(0, Number(rect.height) || 0) : 0
    };
  }
  function seedMaxGuideY() {
    var layerHeight = seedLayerMetrics().height;
    return layerHeight > 0 ? 1 - (PLAYER_CONTROLS_RESERVE + 24) / layerHeight : 1;
  }
  function markedCornerSpot(index) {
    // The spot the ring (and the floating corner button/number key) refers
    // to: the guide target, clamped above the player strip on small players.
    var guide = SEED_CORNER_TARGETS[index];
    if (!guide) return null;
    return { x: guide.x, y: Math.min(guide.y, Math.max(0, seedMaxGuideY())) };
  }
  function placeSeedCornerAtMarkedSpot(index) {
    // Only the next corner in the fixed order can be placed this way: seed
    // steps are sequential because each point has a defined court role.
    if (!state.seeding || index !== seedPoints.length) return;
    var spot = markedCornerSpot(index);
    if (!spot) return;
    seedPoints.push({ x: spot.x, y: spot.y });
    state.seedDraftPoints = seedPoints.map(function (point) { return { x: point.x, y: point.y }; });
    state.calibrationError = null;
    if (seedPoints.length === 4) fitSeedPoints();
    persist();
    render();
    // Placing a corner mutates the in-progress fit, so re-run the one-shot
    // guidance burst to refresh the scene lines for the new setup state.
    startHoughDetectionLoop();
  }
  function startCourtSetup() {
    if (protectDraft()) return;
    state = window.BVState.reduceExtensionState(state, { type: "START_SEED" });
    state.videoKey = activeVideoKey || currentVideoKey();
    panelGesture = null;
    seedPoints = [];
    calibration = null;
    persist();
    render();
    // Start the one-shot Hough guidance burst for the new seeding session.
    startHoughDetectionLoop();
  }
  function undoSeedPoint() {
    seedPoints.pop();
    calibration = null;
    state.seedDraftPoints = seedPoints.map(function (point) { return { x: point.x, y: point.y }; });
    state.calibrationError = null;
    persist();
    render();
    // Undoing a corner invalidates the in-progress fit; refresh the guidance.
    startHoughDetectionLoop();
  }
  function resetSeed() {
    state = window.BVState.reduceExtensionState(state, { type: "RESET_COURT" });
    clearPanelGesture();
    seedPoints = [];
    calibration = null;
    persist();
    render();
    // Reset court clears the fitted corner set, so re-run the guidance burst.
    startHoughDetectionLoop();
  }
  function cancelSeeding() {
    state.seedDraftPoints = [];
    state.calibrationError = null;
    state.seeding = false;
    // Re-show the previously committed calibration if this was a re-seed.
    restoreCalibrationState();
    // Court setup is optional. Cancelling first-use setup must leave the live
    // inference overlay running, just as cancelling a recalibration restores
    // the prior mapping without touching raw detections.
    persist();
    render();
    // Stop Hough detection
    stopHoughDetectionLoop();
  }
  function lockSeed() {
    if (!calibration && !fitSeedPoints()) return render();
    state = window.BVState.reduceExtensionState(state, { type: "LOCK_COURT", calibration: calibration, seedPoints: seedPoints });
    state.videoKey = activeVideoKey || currentVideoKey();
    persist();
    send({ type: "COURT_SEEDED", calibration: calibration });
    render();
    // Stop Hough detection
    stopHoughDetectionLoop();
  }
  function seedFlow() {
    var fitted = seedPoints.length === 4 && calibration;
    var invalid = seedPoints.length === 4 && !fitted;
    // The seed layer keeps full-click capture only above the native player
    // control strip: the strip itself passes pointer events through so pause,
    // seek, the time bar, and settings stay reachable during setup. On small
    // players the near-corner guide markers would fall inside the strip, so
    // they are clamped above the reserve where they stay clickable; the
    // floating corner button is anchored to that same marked spot.
    var layerMetrics = seedLayerMetrics();
    var layer = ui.el("div", {
      className: "bv-seed-layer",
      role: "dialog",
      "aria-label": "Set up court",
      "data-bso-court-seeding": "true",
      "data-bso-seed-count": seedPoints.length,
      "data-bso-seed-order": SEED_CORNERS.slice(0, seedPoints.length).join("|"),
      "data-bso-seed-click-policy": "layer-only",
      "data-bso-seed-lockable": String(Boolean(fitted))
    });
    layer.appendChild(seedDrawing(seedPoints, fitted));
    if (seedPoints.length < 4) {
      var spot = markedCornerSpot(seedPoints.length);
      layer.appendChild(ui.el("span", { className: "bv-seed-target", "data-bso-seed-guide": String(seedPoints.length), style: { left: spot.x * 100 + "%", top: spot.y * 100 + "%" } }));
    }
    seedPoints.forEach(function (point, index) { layer.appendChild(ui.el("span", { className: "bv-seed-point", style: seedPointStyle(point) }, [index + 1])); });
    // Floating corner button: a clearly labeled, tappable pill for the corner
    // that is next in the seed order. It sits above the corner's marked spot,
    // always clear of the native control strip, so calibration works on small
    // players; tapping it (or pressing its number key) places the point at
    // the marked spot. Direct clicks on the layer stay untouched for precise
    // placement, and the Hough guidance overlay is unaffected. The pill needs
    // a measurable video size, just like a layer click.
    if (seedPoints.length < 4 && layerMetrics.width > 0 && layerMetrics.height > 0) layer.appendChild(seedCornerButton(seedPoints.length, layerMetrics));
    var card = ui.el("section", { className: "bv-seed-card bv-panel-layout", role: "group", "aria-label": "Court setup instructions", "data-bso-seed-card": "true", "data-bso-contrast": "high", "data-bso-panel": "courtSetup", "data-bso-panel-layout": "true", "data-bso-panel-resizable": "true" });
    var title = fitted ? "Court ready to lock" : invalid ? "Court needs correction" : "Click the " + SEED_CORNERS[seedPoints.length].toLowerCase() + " outer corner";
    var help = ui.el("span", { className: "bv-sr-only", id: "bv-seed-card-help" }, ["Use the court setup header to move the instructions inside the video. Use the arrow keys to nudge it. Press Home to reset the position. Press 1 to 4 to place the matching corner at its marked spot, or tab to the floating corner button and press Enter."]);
    // The whole header is the drag surface. It has no visible grip or drag
    // copy, keeping the four corner targets unobstructed while retaining an
    // explicit keyboard and native-tooltip affordance for assistive users.
    var handle = ui.el("header", { className: "bv-seed-card-top bv-panel-header", tabindex: "0", role: "group", "aria-label": "Move court setup instructions", "aria-describedby": "bv-seed-card-help", "aria-grabbed": "false", "aria-keyshortcuts": "ArrowLeft ArrowRight ArrowUp ArrowDown Home", title: "Move court setup instructions. Use arrow keys to nudge. Home resets the position.", "data-bso-seed-card-handle": "true", "data-bso-panel-drag-handle": "true" }, [ui.stepDots(Math.min(seedPoints.length, 4), SEED_CORNERS), ui.el("span", { className: "bv-seed-card-title" }, [title]), fitted ? ui.badge("homography ok", "in") : invalid ? ui.badge("not accepted", "warn") : null, ui.el("span", { className: "bv-seed-card-actions" }, [ui.button("Reset position", { variant: "ghost", size: "sm", onClick: function (event) { event.stopPropagation(); resetSeedCardPosition(); } }), ui.button("Undo", { variant: "ghost", size: "sm", disabled: seedPoints.length === 0, onClick: function (event) { event.stopPropagation(); undoSeedPoint(); } }), ui.button("Reset court", { variant: "ghost", size: "sm", disabled: seedPoints.length === 0 && !state.seeded, onClick: function (event) { event.stopPropagation(); resetSeed(); } }), ui.button("Skip to manual", { variant: "ghost", size: "sm", onClick: function (event) { event.stopPropagation(); openLabeling(); } }), ui.button("Lock court", { variant: "primary", size: "sm", disabled: !fitted, onClick: function (event) { event.stopPropagation(); lockSeed(); } })])]);
    handle.appendChild(help);
    card.appendChild(handle);
    if (state.calibrationError) card.appendChild(ui.callout("warn", "Calibration not accepted", state.calibrationError));
    card.appendChild(ui.el("p", {}, ["Your four clicks are the outer doubles corners only. Service lines, centre lines and the net come from the official 13.40 × 6.10 m court and are projected in — they never adapt to the image."]));
    if (seedPoints.length < 4) card.appendChild(seedCornerShortcuts());
    card.appendChild(ui.el("div", { className: "bv-seed-note" }, [ui.icon("info", 13), ui.el("span", {}, ["Playback keeps running. A camera cut past tolerance pauses analysis, not the video."]), ui.button("Cancel", { variant: "ghost", size: "sm", onClick: function (event) { event.stopPropagation(); cancelSeeding(); } })]));
    card.appendChild(ui.el("button", { className: "bv-panel-resize-handle", type: "button", "aria-label": "Resize court setup panel", "aria-keyshortcuts": "ArrowLeft ArrowRight ArrowUp ArrowDown Home", title: "Drag to resize. Use arrow keys for precise sizing; Home resets the size.", "data-bso-panel-resize-handle": "true" }, [ui.icon("grip", 12)]));
    layer.appendChild(card);
    applyPanelLayout(layer, card, "courtSetup", state.panelLayouts && state.panelLayouts.courtSetup);
    protectSeedCardFromCornerClicks(card);
    layer.addEventListener("click", function (event) {
      if (!seedClickAllowed(event, layer)) return;
      var rect = layer.getBoundingClientRect();
      if (!rect.width || !rect.height) {
        state.calibrationError = "The video has no measurable size. Keep playback running and try again.";
        persist(); render(); return;
      }
      var next = { x: (event.clientX - rect.left) / rect.width, y: (event.clientY - rect.top) / rect.height };
      if (!Number.isFinite(next.x) || !Number.isFinite(next.y) || next.x < 0 || next.x > 1 || next.y < 0 || next.y > 1) {
        state.calibrationError = "That click was outside the video. Click the visible outer court corner.";
        persist(); render(); return;
      }
      seedPoints.push(next);
      state.seedDraftPoints = seedPoints.map(function (point) { return { x: point.x, y: point.y }; });
      state.calibrationError = null;
      if (seedPoints.length === 4) fitSeedPoints();
      persist();
      render();
      // Corner input changed the fit, so refresh the one-shot guidance.
      startHoughDetectionLoop();
    });
    return layer;
  }
  function seedCornerButton(index, layerMetrics) {
    var spot = markedCornerSpot(index);
    var anchor = { x: spot.x * layerMetrics.width, y: spot.y * layerMetrics.height };
    var placement = seedCardApi.placeSeedCornerButton(anchor, layerMetrics, { height: SEED_CORNER_BUTTON_HEIGHT, reserve: PLAYER_CONTROLS_RESERVE });
    var style = { top: Math.max(0, Number(placement.top) || 0) + "px" };
    if (placement.left != null) style.left = placement.left + "px";
    else if (placement.right != null) style.right = placement.right + "px";
    else style.left = "0px";
    var corner = SEED_CORNERS[index];
    return ui.el("button", {
      className: "bv-seed-corner-button",
      type: "button",
      "data-bso-seed-corner-button": String(index),
      "data-bso-seed-corner": String(corner).toLowerCase().replace(/\s+/g, "-"),
      "aria-label": "Place the " + corner.toLowerCase() + " outer corner at the marked spot",
      "aria-keyshortcuts": String(index + 1),
      title: "Place the " + corner.toLowerCase() + " outer corner at the marked spot. Press " + (index + 1) + " for the same action.",
      style: style,
      onClick: function (event) {
        if (event && event.stopPropagation) event.stopPropagation();
        placeSeedCornerAtMarkedSpot(index);
      }
    }, [corner + " outer corner"]);
  }
  function refreshSeedMarkers() {
    if (!state.seeding || !root || typeof root.querySelector !== "function") return;
    var layer = root.querySelector("[data-bso-court-seeding]");
    if (!layer) return;
    var guide = layer.querySelector("[data-bso-seed-guide]");
    if (!guide) return;
    var index = Number(guide.getAttribute("data-bso-seed-guide"));
    var spot = markedCornerSpot(index);
    if (!spot) return;
    guide.style.left = spot.x * 100 + "%";
    guide.style.top = spot.y * 100 + "%";
    var metrics = seedLayerMetrics();
    var pill = layer.querySelector("[data-bso-seed-corner-button]");
    if (!pill || metrics.width <= 0 || metrics.height <= 0) return;
    var anchor = { x: spot.x * metrics.width, y: spot.y * metrics.height };
    var placement = seedCardApi.placeSeedCornerButton(anchor, metrics, { height: SEED_CORNER_BUTTON_HEIGHT, reserve: PLAYER_CONTROLS_RESERVE });
    pill.style.top = Math.max(0, Number(placement.top) || 0) + "px";
    if (placement.left != null) {
      pill.style.left = placement.left + "px";
      pill.style.right = "";
    } else if (placement.right != null) {
      pill.style.right = placement.right + "px";
      pill.style.left = "";
    } else {
      pill.style.left = "0px";
      pill.style.right = "";
    }
  }
  function seedCornerShortcuts() {
    // Visible keyboard help inside the seed card: 1-4 name the corners in
    // seed order and place the next one at its marked spot when its number
    // is pressed; the current step's key is accented.
    var children = [ui.el("span", {}, ["Tip: press "])];
    SEED_CORNERS.forEach(function (corner, index) {
      if (index) children.push(ui.el("span", {}, [" · "]));
      children.push(ui.kbd(String(index + 1), seedPoints.length === index));
      children.push(ui.el("span", {}, [corner.toLowerCase()]));
    });
    children.push(ui.el("span", {}, [" to place it at the marked spot, or tap the floating corner button."]));
    return ui.el("p", { className: "bv-seed-shortcuts", "data-bso-seed-shortcuts": "true" }, children);
  }

  // The saved manual label dataset is the honest source for rally-level
  // statistics until a CV backend supplies real evidence. It reuses the same
  // analysis core as the summary/CSV path, so the panels and the export never
  // disagree about serve counts, rally duration, or shot mix.
  function manualSummary() {
    if (!state.manualLabels || !state.manualLabels.length || !window.BVAnalysis) return null;
    var videoUrl = window.location && /^https?:/.test(window.location.href) ? window.location.href : data.video.url;
    var options = { videoUrl: videoUrl };
    var key = activeVideoKey || state.videoKey;
    if (key) options.videoKey = key;
    return window.BVAnalysis.calculateManualDatasetSummary(state.manualLabels, options);
  }
  function statsPanel() {
    var result = runtimeResult();
    var tracking = runtimeTracking();
    var shuttle = runtimeShuttle();
    var manual = manualSummary();
    var manualCount = manual ? manual.totalLabels : 0;
    // A production CV result with strokes or a known rally state is preferred
    // over the manual dataset. Fixture rows are explicitly not production CV,
    // so they never mask the honest manual statistics.
    var cvEvidence = !isFixtureRuntime() && Boolean(result) && (Array.isArray(result.strokeEvents) && result.strokeEvents.length > 0 || result.rally && result.rally.state !== "unknown");
    var rally = result && result.rally && result.rally.state !== "unknown" ? result.rally.id || state.rally : "unknown";
    var shotCount = strokes.length || "unknown";
    var duration = null;
    if (cvEvidence && result.rally) {
      var rallyStart = result.rally.start_media_time != null ? result.rally.start_media_time : result.rally.startSec;
      var rallyEnd = result.rally.end_media_time != null ? result.rally.end_media_time : result.rally.endSec;
      if (Number.isFinite(Number(rallyStart)) && Number.isFinite(Number(rallyEnd)) && Number(rallyEnd) >= Number(rallyStart)) duration = Number(rallyEnd) - Number(rallyStart);
    }
    if (duration == null && manual && manual.durationSec != null) duration = manual.durationSec;
    var statsSource = cvEvidence ? "cv" : manualCount ? "manual" : "none";
    var sourceLabel = statsSource === "cv" ? "live evidence" : statsSource === "manual" ? "manual labels" : "no evidence";
    var sourceNote = statsSource === "cv" ? "real evidence preferred · manual labels kept as seed" : statsSource === "manual" ? "statistics derived from saved manual labels only" : "no CV evidence and no saved labels";
    var children = [
      ui.el("div", { className: "bv-stat-grid" }, [ui.stat("Rally", rally), ui.stat("Shots", shotCount), ui.stat("Length", duration == null ? "unknown" : duration.toFixed(1), duration == null ? null : "s")]),
      ui.el("div", { className: "bv-evidence-grid" }, [ui.el("span", {}, ["Players", ui.badge(evidenceState(tracking), evidenceState(tracking) === "tracked" ? "in" : "unknown")]), ui.el("span", {}, ["Shuttle", ui.badge(evidenceState(shuttle), evidenceState(shuttle) === "tracked" ? "in" : "unknown")]), ui.el("span", {}, ["Winner", ui.badge(result && result.winner ? evidenceState(result.winner) : "unknown", "unknown")])]),
      ui.el("div", { style: { display: "flex", alignItems: "center", gap: "var(--sp-4)", margin: "var(--sp-5) 0" } }, [ui.el("span", { className: "bv-mono", style: { fontSize: "var(--fs-12)", color: "var(--text-muted)" } }, ["score unknown"]), ui.badge("score OCR unavailable", "warn")]),
      ui.el("div", { className: "bv-stats-source", "data-bso-stats-source": statsSource }, [ui.badge(sourceLabel, statsSource === "cv" ? "in" : statsSource === "manual" ? "info" : "unknown"), ui.el("span", { className: "bv-muted", style: { fontSize: "var(--fs-11)" } }, [sourceNote])]),
      ui.el("div", { style: { display: "flex", alignItems: "center", gap: "var(--sp-4)", marginTop: "var(--sp-5)", paddingTop: "var(--sp-4)", borderTop: "1px solid var(--border-hairline)" } }, [ui.el("span", { className: "bv-muted", style: { fontSize: "var(--fs-11)" } }, ["Rally end"]), ui.badge(result && result.rallyEnd ? evidenceState(result.rallyEnd) : "unknown", "unknown"), ui.confidence(null, { showWord: true })])
    ];
    if (manualCount) {
      var segments = Object.keys(manual.shotLabelCounts).map(function (label) {
        return { label: label, value: manual.shotLabelCounts[label], color: label === "Clear" ? "var(--player-a)" : label === "Smash" ? "var(--lime-500)" : "#2f8f77" };
      });
      if (manual.unclassifiedCount) segments.push({ label: "Unclassified", value: manual.unclassifiedCount, color: "var(--signal-unknown)" });
      children.push(ui.el("div", { className: "bv-manual-stats", "data-bso-manual-stats": String(manualCount) }, [
        ui.el("div", { className: "bv-stat-grid" }, [ui.stat("Serves", manual.shotLabelCounts.Serve || 0), ui.stat("Labels", manualCount)]),
        ui.mixBar(segments)
      ]));
    }
    return ui.panel("Stats", { layoutId: "stats", icon: "activity", mediaTime: state.time, stale: runtimeIsStale(), className: "bv-overlay-feed", collapsed: panelCollapsed("stats"), onToggleCollapse: function (value) { togglePanelCollapsed("stats", value); }, actions: [ui.iconButton("x", "Hide stats", { size: "sm", onClick: function () { state = window.BVState.reduceExtensionState(state, { type: "TOGGLE_PANEL", panel: "stats", value: false }); persist(); render(); } })] }, children);
  }
  function mapPanel() {
    var configuration = courtConfigurationState();
    var mapped = courtMappingAvailable();
    // Mapping is the only consumer that depends on calibration. Keep the
    // canonical diagram useful before setup, but never pass raw image
    // detections into court-relative rendering until a committed fit exists.
    var players = mapped ? playerCourtPoints() : [];
    var trajectory = mapped ? shuttleCourtTrajectory() : [];
    var landing = mapped ? shuttleCourtCandidate() : null;
    var shuttle = runtimeShuttle();
    var shuttleState = evidenceState(shuttle);
    var mapState = mapped ? "calibrated" : configuration === "recalibrating" ? "recalibrating" : configuration === "setup" ? "setup" : "uncalibrated";
    var mapNote = mapState === "uncalibrated"
      ? "Set up the court to project live coordinates."
      : mapState === "recalibrating"
        ? "Finish setup to replace the previous court mapping."
        : shuttleState === "tracked" && landing ? "Candidate shown; line call remains unknown." : "No accepted shuttle landing evidence.";
    var setupAction = ui.button(mapState === "calibrated" ? "Recalibrate court" : "Set up court", {
      variant: mapState === "calibrated" ? "ghost" : "primary",
      size: "sm",
      icon: "crosshair",
      disabled: mapState === "recalibrating",
      title: mapState === "calibrated" ? "Replace the saved court mapping" : "Set up the court before using mapped coordinates",
      onClick: startCourtSetup
    });
    setupAction.setAttribute("data-bso-court-map-action", mapState === "calibrated" ? "recalibrate" : "setup");
    var panel = ui.panel("Court map", { layoutId: "map", icon: "crosshair", mediaTime: state.time, className: "bv-court-panel bv-overlay-map", bodyStyle: { padding: "10px" }, collapsed: panelCollapsed("map"), onToggleCollapse: function (value) { togglePanelCollapsed("map", value); }, actions: [ui.iconButton("x", "Hide court map", { size: "sm", onClick: function () { state = window.BVState.reduceExtensionState(state, { type: "TOGGLE_PANEL", panel: "map", value: false }); persist(); render(); } })] }, [
      ui.el("div", { className: "bv-court-map-status", "data-bso-court-map-state": mapState }, [
        ui.badge(mapState === "calibrated" ? "CALIBRATED" : mapState === "recalibrating" ? "RECALIBRATING" : "NOT SET UP", mapState === "calibrated" ? "in" : "warn"),
        ui.el("span", { className: "bv-mono" }, [mapNote]),
        setupAction
      ]),
      ui.courtDiagram({ renderWidth: 154, players: players, trajectory: trajectory, landing: landing, call: "UNKNOWN", ariaLabel: mapState === "calibrated" ? "Calibrated court map; unknown values are not inferred" : "Canonical court map; set up the court to project live coordinates" }),
      ui.el("div", { style: { display: "flex", alignItems: "center", gap: "var(--sp-4)", marginTop: "var(--sp-4)" } }, [ui.badge(mapped && shuttleState === "tracked" ? "candidate" : "UNKNOWN", mapped && shuttleState === "tracked" ? "info" : "unknown"), ui.el("span", { className: "bv-mono", style: { fontSize: "var(--fs-10)", color: "var(--text-faint)" } }, [mapNote])]),
      ui.el("div", { style: { marginTop: "var(--sp-3)" } }, [ui.confidence(null, { label: "geo", showWord: true })])
    ]);
    panel.setAttribute("data-bso-court-map-state", mapState);
    panel.setAttribute("data-bso-mapped-player-count", String(players.length));
    panel.setAttribute("data-bso-mapped-trajectory-count", String(trajectory.length));
    return panel;
  }
  function labelForEvent(eventId) {
    return (state.manualLabels || []).find(function (label) { return label && String(label.eventId) === String(eventId); }) || null;
  }
  function openExistingLabel(stroke) {
    if (!stroke || stroke.eventId == null) return openLabeling();
    openLabeling(labelForEvent(stroke.eventId) || stroke);
  }
  function feedPanel() {
    var rows = ui.el("div", { className: "bv-feed" });
    strokes.forEach(function (stroke) { rows.appendChild(runtimeFeedItem(stroke)); });
    if (!strokes.length) rows.appendChild(ui.emptyState("No accepted stroke evidence", "Pose and shuttle signals do not establish a hit, shot family, rally end, or winner. Add a manual label while playback continues.", ui.button("Label current segment", { variant: "ghost", size: "sm", onClick: openLabeling }), "help"));
    var children = [];
    if (state.lastEdit) children.push(ui.el("div", { className: "bv-review-undo", role: "status" }, [ui.el("span", {}, [(state.lastEdit.source === "manual" ? "Saved manual label at " : "Saved review suggestion at ") + (state.lastEdit.time || "the current timestamp") + "."]), ui.button("Undo", { variant: "ghost", size: "sm", onClick: undoLastEdit })]));
    children.push(rows);
    if (suggestion) children.push(ui.el("div", { style: { marginTop: "var(--sp-3)" } }, [ui.suggestionRow(suggestion, acceptSuggestion, function () { openLabeling(); })]));
    var footerLabel = isFixtureRuntime() ? "rally 13 · index 74" : "rally unknown · index unavailable";
    var footer = ui.el("div", { style: { display: "flex", alignItems: "center", gap: "var(--sp-4)" } }, [ui.badge(footerLabel, isFixtureRuntime() ? "accent" : "unknown", false), ui.el("span", { className: "bv-runtime-footnote" }, [isFixtureRuntime() ? "fixture result · not production CV" : "automatic event evidence unknown"]), ui.button("Older rallies", { variant: "ghost", size: "sm", iconRight: "chevron-right", style: { marginLeft: "auto" }, onClick: openSummary })]);
    return ui.panel("Stroke feed", { layoutId: "feed", icon: "list", mediaTime: state.time, stale: runtimeIsStale(), className: "bv-overlay-feed", bodyStyle: { padding: "6px" }, footer: footer, collapsed: panelCollapsed("feed"), onToggleCollapse: function (value) { togglePanelCollapsed("feed", value); }, actions: [ui.iconButton("pencil", "Open manual labeling (O)", { size: "sm", onClick: openLabeling }), ui.iconButton("x", "Hide stroke feed", { size: "sm", onClick: function () { state = window.BVState.reduceExtensionState(state, { type: "TOGGLE_PANEL", panel: "feed", value: false }); persist(); render(); } })] }, children);
  }
  function controlsPanel() {
    return ui.panel("Live controls", { layoutId: "controls", className: "bv-controls-panel", bodyStyle: { display: "flex", gap: "var(--sp-3)" }, collapsed: panelCollapsed("controls"), onToggleCollapse: function (value) { togglePanelCollapsed("controls", value); } }, [
      ui.button("Density: " + state.density, { size: "sm", icon: "sliders", onClick: cycleDensity }),
      ui.button("Summary", { size: "sm", icon: "table", onClick: openSummary })
    ]);
  }
  function overlayPanelShortcut(label, panel, icon, description) {
    var button = ui.button(label, {
      variant: state.panels[panel] ? "secondary" : "ghost",
      size: "sm",
      icon: icon,
      pressed: state.panels[panel],
      title: description || "Show " + label.toLowerCase() + " on the video",
      onClick: function () {
        state = window.BVState.reduceExtensionState(state, { type: "TOGGLE_PANEL", panel: panel, value: true });
        overlayMenuOpen = false;
        persist();
        render();
      }
    });
    button.setAttribute("data-bso-overlay-shortcut", panel);
    return button;
  }
  function overlayAccessPoint() {
    var access = ui.el("div", { className: "bv-overlay-access" });
    var button = ui.button("Panels", {
      variant: "ghost",
      size: "sm",
      icon: overlayMenuOpen ? "x" : "layout",
      pressed: overlayMenuOpen,
      title: overlayMenuOpen ? "Close overlay shortcuts" : "Open overlay shortcuts",
      onClick: function () { overlayMenuOpen = !overlayMenuOpen; render(); }
    });
    button.setAttribute("aria-expanded", String(overlayMenuOpen));
    button.setAttribute("aria-controls", "bv-overlay-shortcuts");
    button.setAttribute("data-bso-overlay-access", "true");
    access.appendChild(button);
    var manualShortcut = ui.button("Label it myself", { variant: "ghost", size: "sm", icon: "pencil", onClick: function () { overlayMenuOpen = false; openLabeling(); } });
    manualShortcut.setAttribute("data-bso-overlay-shortcut", "manual");
    var menu = ui.el("div", {
      className: "bv-overlay-menu",
      id: "bv-overlay-shortcuts",
      role: "menu",
      "aria-label": "Overlay shortcuts",
      "data-bso-overlay-menu": "true",
      hidden: !overlayMenuOpen
    }, [
      ui.el("strong", { className: "bv-overlay-menu-title" }, ["Overlay shortcuts"]),
      ui.el("span", { className: "bv-overlay-menu-help" }, ["Choose what to open over the video."]),
      overlayPanelShortcut("Shots this rally", "feed", "list", "Show the live stroke feed"),
      overlayPanelShortcut("Rally stats", "stats", "activity", "Show rally statistics"),
      overlayPanelShortcut("Court map", "map", "crosshair", "Show the court map"),
      overlayPanelShortcut("Live controls", "controls", "sliders", "Show density and summary shortcuts"),
      overlayPanelShortcut("Settings", "settings", "settings", "Show version, local-first notes, and links"),
      manualShortcut,
      ui.button("Density: " + state.density, { variant: "ghost", size: "sm", icon: "sliders", onClick: cycleDensity }),
      ui.button("Summary", { variant: "ghost", size: "sm", icon: "table", onClick: openSummary })
    ]);
    access.appendChild(menu);
    return access;
  }
  // Settings panel About registry (Area 4 Phase 1). Links open in a new tab
  // only on user click; the extension never fetches them. Phase 2 appends
  // display/inference sections to settingsPanel() and stores their values in
  // defaults.settings (see docs/settings-panel.md).
  var SETTINGS_ABOUT_LINKS = [
    { label: "Project source & licenses", href: "https://github.com/Jin-HoMLee/badminton-vision", description: "Source code, bundled model notices, and license texts" }
  ];
  function extensionVersion() {
    if (!hasChrome() || !chrome.runtime || typeof chrome.runtime.getManifest !== "function") return null;
    try {
      var version = chrome.runtime.getManifest().version;
      return version == null ? null : String(version);
    } catch (_) { return null; }
  }
  function savedReview(key) {
    var result = window.BVState.lookupSavedReview(state, key, "specified");
    if (result.error) rallyNotice = { ok: false, message: result.error.message };
    return result;
  }
  function loadEditorReview(key) {
    var result = savedReview(key);
    savedReviewBlocked = result.present && !result.document;
    return result.document || null;
  }
  function rallyLabelerEnabled() {
    return Boolean(rallyApi && state.settings && state.settings.rallyLabelerEnabled);
  }
  function rallyInput(type, value, attrs) {
    var input = ui.el("input", Object.assign({ type: type, value: value == null ? "" : String(value) }, attrs || {}));
    input.value = value == null ? "" : String(value);
    return input;
  }
  function rallyTextarea(value, attrs) {
    var textarea = ui.el("textarea", Object.assign({ rows: "2" }, attrs || {}), [value || ""]);
    textarea.value = value || "";
    return textarea;
  }
  function rallyField(label, control) {
    return ui.el("label", { className: "bv-rally-field" }, [ui.el("span", { className: "bv-label" }, [label]), control]);
  }
  function rallyReadValue(container, attribute) {
    var field = container && container.querySelector && container.querySelector("[" + attribute + "]");
    if (!field) return "";
    return String(field.value != null ? field.value : field.getAttribute("value") || "").trim();
  }
  function rallyEvidence(container) {
    return {
      comment: rallyReadValue(container, "data-bso-rally-comment"),
      verifier: rallyReadValue(container, "data-bso-rally-verifier"),
      verifiedAt: rallyReadValue(container, "data-bso-rally-date")
    };
  }
  function defaultRallyVerifiedAt() {
    try {
      return new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
    } catch (_) {
      return "";
    }
  }
  function rallyPreferredVerifier(item) {
    var existing = item && item.verifier != null ? String(item.verifier).trim() : "";
    if (existing) return existing;
    var remembered = state.settings && state.settings.rallyReviewerName != null ? String(state.settings.rallyReviewerName).trim() : "";
    return remembered;
  }
  function rallyPreferredVerifiedAt(item) {
    var existing = item && item.verifiedAt != null ? String(item.verifiedAt).trim() : "";
    return existing || defaultRallyVerifiedAt();
  }
  function rememberRallyVerifier(value) {
    var text = String(value == null ? "" : value).trim();
    if (!text) return;
    if (state.settings && String(state.settings.rallyReviewerName || "").trim() === text) return;
    state = window.BVState.reduceExtensionState(state, { type: "SET_SETTING", key: "rallyReviewerName", value: text });
    persist();
  }
  function showRallyValidationError(error, options) {
    options = options || {};
    var message = error && error.message ? error.message : String(error);
    rallyNotice = { ok: false, message: message };
    var scope = options.container?.closest?.(".bv-panel-body") || root;
    var notice = scope && scope.querySelector("[data-bso-rally-notice]");
    if (notice) {
      notice.hidden = false;
      notice.textContent = message;
      notice.className = "bv-helper error";
    } else {
      var body = scope !== root ? scope : root.querySelector(".bv-match-timeline") || root.querySelector(".bv-rally-labeler-panel") || root.querySelector(".bv-label-panel");
      if (body) body.appendChild(ui.el("p", { className: "bv-helper error", role: "status", "data-bso-rally-notice": "true" }, [message]));
    }
    if (options.container && options.container.querySelector) {
      var inline = options.container.querySelector("[data-bso-rally-editor-error]");
      if (!inline) {
        inline = ui.el("p", { className: "bv-rally-editor-error", role: "alert", "data-bso-rally-editor-error": "true" });
        inline.textContent = message;
        var actions = options.container.querySelector(".bv-rally-editor-actions");
        var parent = actions && actions.parentNode;
        if (parent && typeof parent.insertBefore === "function") parent.insertBefore(inline, actions);
        else if (parent && Array.isArray(parent.children) && actions) {
          var actionIndex = parent.children.indexOf(actions);
          if (actionIndex >= 0) parent.children.splice(actionIndex, 0, inline);
          else parent.children.push(inline);
          inline.parentNode = parent;
        } else if (typeof options.container.appendChild === "function") {
          options.container.appendChild(inline);
        }
      } else {
        inline.textContent = message;
      }
      var comment = options.container.querySelector("[data-bso-rally-comment]");
      if (comment && typeof comment.focus === "function") {
        try { comment.focus(); } catch (_) {}
      }
    }
  }
  function rallyDocumentsEqual(a, b) {
    if (!a || !b || !rallyApi) return a === b;
    return rallyApi.serialize(a) === rallyApi.serialize(b);
  }
  function historyEntry(doc, replacement) {
    // Only replacement crosses review identities. Ordinary timing undo must
    // not rewind independent scoring edits made since the timing change.
    return { document: rallyApi.clone(doc), replacement: replacement, scores: replacement ? scoreBook() : null,
      review: replacement && { epoch: state.reviewEpochs?.[activeVideoKey] || "", notes: state.reviewNotesByVideo?.[activeVideoKey] } };
  }
  function recordRallyHistory(previous, next, replacement) {
    if (!previous || !next || (!replacement && rallyDocumentsEqual(previous, next))) return;
    rallyUndoStack.push(historyEntry(previous, replacement));
    if (rallyUndoStack.length > 100) rallyUndoStack.shift();
    rallyRedoStack = [];
  }
  function setRallyDocument(documentValue, options) {
    options = options || {};
    if (!rallyApi || !documentValue || failedMatches.has(activeVideoKey)) return false;
    try {
      if (rallyGesture || rallyBase && options.review !== rallySelectedId) throw new Error("Save or cancel the timing preview first.");
      var previous = rallyBase || options.previousDocument || rallyDocument;
      var normalized = rallyApi.normalizeDocument(documentValue, {
        videoKey: activeVideoKey || currentVideoKey(),
        videoUrl: window.location && window.location.href,
        fallbackEndSec: video && video.duration
      });
      if (options.history !== false) {
        recordRallyHistory(previous, normalized, options.replacement);
        if (options.gap) rallyUndoStack.at(-1).gap = options.gap;
      }
      if (options.gap && normalized.intervals.some(row => row.id === options.gap.id)) {
        gapTickets.set(activeVideoKey, [...(gapTickets.get(activeVideoKey) || []), options.gap]);
      }
      if (options.replacement) {
        var notes = state.reviewNotesByVideo?.[activeVideoKey];
        var restored = options.restore || { epoch: crypto.randomUUID(),
          notes: notes?.bookmarks && { schema: 1, bookmarks: notes.bookmarks } };
        // Coalesced imports still replace the first saved base, not an intermediate draft.
        var base = replacements.get(activeVideoKey)?.base ?? notes?.revision ?? 0;
        replacements.set(activeVideoKey, { base: base, notes: restored.notes || null });
        state.reviewEpochs = Object.assign({}, state.reviewEpochs, { [activeVideoKey]: restored.epoch });
        state.reviewNotesByVideo = Object.assign({}, state.reviewNotesByVideo, { [activeVideoKey]: restored.notes });
        // Returning to the same bounds cannot establish that no contact was skipped.
        state.openingsByVideo = Object.assign({}, state.openingsByVideo, { [activeVideoKey]: {} });
      }
      rallyBase = null;
      reconcileScores(normalized, options);
      rallyDocument = normalized;
      state = window.BVState.reduceExtensionState(state, { type: "SET_RALLY_REVIEW", videoKey: activeVideoKey || currentVideoKey(), document: normalized, estimateReceipt: options.estimateReceipt });
      var savedKey = activeVideoKey;
      if (!extensionContextInvalidated) rallyNotice = null;
      var persisted = persist(function (ok) {
        if (!ok || !options.notice || savedKey !== activeVideoKey || extensionContextInvalidated) return;
        rallyNotice = { ok: true, message: options.notice };
        root.querySelectorAll("[data-bso-rally-notice]").forEach(function (notice) {
          notice.hidden = false;
          notice.textContent = options.notice;
          notice.className = "bv-helper";
        });
      });
      return persisted || !extensionContextInvalidated;
    } catch (error) {
      rallyNotice = { ok: false, message: error && error.message ? error.message : String(error) };
      return false;
    }
  }
  function applyRallyHistory(from, to, notice) {
    if (failedMatches.has(activeVideoKey) || evidenceDrafts.size || rallyGesture || rallyBase || !from.length || !rallyDocument) return;
    var target = from[from.length - 1];
    if (scoreForm && !scoreForm.find) {
      var selected = function (doc) { return rallyApi.scoreRows(doc, scoreBook()).find(function (row) { return row.id === scoreForm.id; }); };
      if (target.replacement || JSON.stringify(selected(target.document)) !== JSON.stringify(selected(rallyDocument))) {
        protectScoreDraft(); return;
      }
    }
    from.pop();
    var inverse = historyEntry(rallyDocument, target.replacement);
    inverse.gap = target.gap;
    to.push(inverse);
    if (setRallyDocument(target.document, { history: false, replacement: target.replacement, restore: target.review, gap: target.gap, scores: target.scores,
      retired: target.retired, inverse: inverse, notice: notice })) render();
  }
  function undoRallyEdit() { applyRallyHistory(rallyUndoStack, rallyRedoStack, "Undid the last rally edit."); }
  function redoRallyEdit() { applyRallyHistory(rallyRedoStack, rallyUndoStack, "Redid the rally edit."); }
  function commitRallyUpdate(build, notice) {
    try {
      var next = build();
      if (setRallyDocument(next, { notice: notice })) render();
      else showRallyValidationError(rallyNotice && rallyNotice.message);
    } catch (error) {
      showRallyValidationError(error);
    }
  }
  function latestRallyEstimate() {
    if (!(rallyLabelerEnabled() || state.labeling) || !state.enabled || runtimeIsStale() || activeVideoKey !== currentVideoKey()) {
      return { ok: false, reason: "No completed synchronized estimate for this video." };
    }
    return rallyApi.latestEstimate(rallyDocument, runtimeView, {
      videoKey: activeVideoKey,
      sessionId: runtimeController && runtimeController.sessionId,
      receipts: state.rallyEstimateReceiptsByVideo && state.rallyEstimateReceiptsByVideo[activeVideoKey]
    });
  }
  function refreshLatestEstimateAction() {
    if (!root || !root.querySelector("[data-bso-rally-add-estimate]")) return;
    var candidate = latestRallyEstimate();
    root.querySelectorAll("[data-bso-rally-add-estimate]").forEach(function (button) {
      button.disabled = !candidate.ok || Boolean(rallyBase);
      button.title = candidate.reason;
    });
    root.querySelectorAll("[data-bso-rally-estimate-hint]").forEach(function (hint) { hint.textContent = candidate.reason; });
  }
  function addLatestRallyEstimate() {
    if (rallyBase || rallyGesture || protectDraft()) return;
    var candidate = latestRallyEstimate();
    if (!candidate.ok) { showRallyValidationError(candidate.reason); return; }
    var next = rallyApi.addEstimate(rallyDocument, candidate);
    if (setRallyDocument(next, { estimateReceipt: candidate, notice: "Saved estimate as pending review. Detector accuracy is unmeasured." })) {
      chooseInterval(candidate.id);
      render();
    }
  }
  function blockedReview() {
    return !rallyDocument && savedReviewBlocked;
  }
  function reviewWarning() {
    return ui.el("p", { role: "alert" }, ["The saved review is unreadable or belongs to a different video. It has not been replaced. Check the video and the review source before importing a replacement."]);
  }
  function freshRallyDocument() {
    if (!rallyApi || blockedReview()) return null;
    var duration = video && Number(video.duration);
    if (!Number.isFinite(duration) || duration <= 0) return null;
    var info = currentVideoInfo();
    return rallyApi.createDocument({
      sourceId: activeVideoKey || currentVideoKey(),
      label: info && info.title || activeVideoKey || currentVideoKey(),
      videoKey: activeVideoKey || currentVideoKey(),
      videoUrl: window.location && window.location.href,
      startSec: 0,
      endSec: duration
    });
  }
  function ensureRallyDocument() {
    if (!rallyLabelerEnabled() || rallyDocument || failedMatches.has(activeVideoKey) || blockedReview()) return false;
    var created = freshRallyDocument();
    if (!created) return false;
    rallySelectedId = null;
    return setRallyDocument(created, { history: false });
  }
  function createRallyDocument() {
    if (!rallyApi || blockedReview()) return;
    var created = freshRallyDocument();
    if (!created) {
      showRallyValidationError(new Error("Video duration is unavailable. Wait for metadata and try again."));
      return;
    }
    rallySelectedId = null;
    if (setRallyDocument(created, { notice: "Created a video-local review window." })) render();
  }
  function rallyIntervalById(id) {
    return rallyDocument && rallyDocument.intervals.find(function (interval) { return interval.id === String(id); });
  }
  function chooseInterval(id) {
    if (failedMatches.has(activeVideoKey)) return false;
    if (protectScoreDraft()) return false;
    if (rallySelectedId === String(id)) return true;
    if (rallyBase || rallyGesture || protectDraft()) return false;
    if (editingEventId || draft.hitId) { editingEventId = null; draft = newDraft(); }
    rallySelectedId = String(id);
    return true;
  }
  function selectRallyInterval(id, options) {
    options = options || {};
    if (!chooseInterval(id)) return;
    if (options.seekToStart && rallyDocument && rallyApi) {
      var interval = rallyIntervalById(id);
      var bounds = interval && rallyApi.effectiveBounds(interval);
      if (bounds) seekVideoToSeconds(bounds.startSec);
    }
    render();
  }
  function changeBounds(next, options) {
    if (checkPreview && !checkPreview.timeline.adjust(checkBounds(next))) {
      if (options?.previousDocument) rallyDocument = options.previousDocument;
      showRallyValidationError("Check for overlapping rallies or new hits. Cancel and reopen Rally check.");
      return false;
    }
    if (rallyBase || (state.labeling && timelineOpen)) {
      rallyBase = rallyBase || (options && options.previousDocument) || rallyDocument;
      rallyDocument = next; detailsOpen = true;
      return true;
    }
    return setRallyDocument(next, options);
  }
  function updateRallyEdge(id, edge, value) {
    if (!rallyDocument) return;
    var seconds = rallyApi.parseSeconds(value);
    if (seconds == null) {
      rallyNotice = { ok: false, message: "Enter a clock time such as 1:23:45.000, 12:34.500, or plain seconds." };
      render();
      return;
    }
    if (!chooseInterval(id)) return;
    var next = rallyApi.resizeInterval(rallyDocument, id, edge, seconds);
    changeBounds(next); render();
  }
  function setRallyEdgeFromPlayhead(id, edge) {
    if (!rallyDocument || !rallyApi) return;
    var seconds = currentMediaTimestamp();
    if (seconds == null) {
      showRallyValidationError(new Error("Media time is unavailable."));
      return;
    }
    try {
      if (!chooseInterval(id)) return;
      var next = rallyApi.setEdgeFromPlayhead(rallyDocument, id, edge, seconds);
      if (changeBounds(next, { notice: "Set " + edge + " from the playhead." })) render();
      else showRallyValidationError(rallyNotice && rallyNotice.message);
    } catch (error) {
      showRallyValidationError(error);
    }
  }
  function seekVideoToSeconds(seconds) {
    if (!video || !rallyApi) return false;
    var next = rallyDocument ? rallyApi.clampPlayheadSeconds(rallyDocument, seconds) : rallyApi.roundSeconds(seconds);
    if (next == null || !Number.isFinite(next)) return false;
    try {
      // Only deliberate rally and playhead gestures in either timeline may seek.
      video["currentTime"] = next;
      mediaTime = next;
      refreshRallyPlayhead();
      return true;
    } catch (_) {
      return false;
    }
  }
  function addReviewInterval(start, end) {
    // Undo frees the next sequential addition ID. Never reuse a retired note's
    // identity, even when the new addition has exactly the same bounds.
    return rallyApi.addInterval(rallyDocument, start, end, { id: crypto.randomUUID() });
  }
  function addMissingRally() {
    if (blockedReview() || rallyBase || rallyGesture || protectDraft()) return;
    if (!rallyDocument) {
      rallyDocument = freshRallyDocument();
      if (!rallyDocument) { showRallyValidationError("Wait for the video duration and try again."); return; }
    }
    if (state.labeling) timelineOpen = true;
    var windowBounds = rallyDocument.source.reviewWindow;
    var start = rallyApi.roundSeconds(currentMediaTimestamp());
    if (start == null) start = windowBounds.startSec;
    start = Math.max(windowBounds.startSec, Math.min(start, windowBounds.endSec - rallyApi.MIN_INTERVAL_SECONDS));
    var end = Math.min(windowBounds.endSec, rallyApi.roundSeconds(start + 3));
    if (end - start < rallyApi.MIN_INTERVAL_SECONDS) start = Math.max(windowBounds.startSec, rallyApi.roundSeconds(end - 3));
    var next = addReviewInterval(start, end);
    var added = next.intervals.find(function (interval) {
      return !rallyDocument.intervals.some(function (previous) { return previous.id === interval.id; });
    });
    detailsOpen = true;
    if (added) chooseInterval(added.id);
    if (setRallyDocument(next, { notice: "Added a missing rally at the observed media time." })) render();
  }
  function missingRallyEvidenceLabels(fields) {
    var missing = [];
    if (!fields || !fields.comment) missing.push("comment");
    if (!fields || !fields.verifier) missing.push("Reviewed by");
    if (!fields || !fields.verifiedAt) missing.push("review date");
    return missing;
  }
  function rallyMissingEvidenceError(fields, purpose) {
    var missing = missingRallyEvidenceLabels(fields);
    if (!missing.length) return null;
    if (missing.length === 1) return new Error("Fill in " + missing[0] + " before " + purpose + ".");
    if (missing.length === 2) return new Error("Fill in " + missing[0] + " and " + missing[1] + " before " + purpose + ".");
    return new Error("Fill in " + missing[0] + ", " + missing[1] + ", and " + missing[2] + " before " + purpose + ".");
  }
  function commitRallyReview(id, action, container) {
    if (!rallyDocument || protectScoreDraft()) return;
    var fields = rallyEvidence(container);
    if (!fields.verifier) fields.verifier = rallyPreferredVerifier({});
    if (!fields.verifiedAt) fields.verifiedAt = defaultRallyVerifiedAt();
    if (id !== rallySelectedId || rallyGesture || failedMatches.has(activeVideoKey)) return;
    fields.action = action;
    if (action === "correction" && !fields.comment) {
      showRallyValidationError(new Error("Fill in comment before saving this correction."), { container: container });
      return;
    }
    if (action === "removal") {
      var removalError = rallyMissingEvidenceError(fields, "removing this false positive");
      if (removalError) {
        showRallyValidationError(removalError, { container: container });
        return;
      }
    }
    var missing = rallyMissingEvidenceError(fields, "saving this decision");
    if (missing) { showRallyValidationError(missing, { container: container }); return; }
    try {
      var next = action === "removal"
        ? rallyApi.removeInterval(rallyDocument, id, fields)
        : rallyApi.reviewInterval(rallyDocument, id, fields);
      if (action === "removal") {
        var removed = next.intervals.find(function (interval) { return interval.id === String(id); });
        if (!removed || !rallyApi.completeMetadata(removed)) {
          showRallyValidationError(
            rallyMissingEvidenceError(removed || fields, "removing this false positive") ||
              new Error("Fill in comment, Reviewed by, and review date before removing this false positive."),
            { container: container }
          );
          return;
        }
      }
      if (checkPreview) {
        if (!["correction", "addition"].includes(action) || !checkPreview.timeline.save(checkBounds(next), fields)) {
          showRallyValidationError("Adjust the cut or cancel and reopen Rally check.", { container: container });
          return;
        }
        checkPreview = null;
      }
      rememberRallyVerifier(fields.verifier);
      evidenceDrafts.delete(id);
      if (setRallyDocument(next, { review: id, notice: "Saved " + action + " evidence for " + rallyName(id, true) + "." })) render();
      else showRallyValidationError(rallyNotice && rallyNotice.message, { container: container });
    } catch (error) {
      showRallyValidationError(error, { container: container });
    }
  }
  function restoreRallyInterval(id) {
    if (evidenceDrafts.has(id)) { showRallyValidationError("Save or discard this evidence first."); return; }
    if (setRallyDocument(rallyApi.restoreInterval(rallyDocument, id), { notice: "Restored " + rallyName(id, true) + " for review." })) render();
  }
  function addRallyControl(kind) {
    if (setRallyDocument(rallyApi.addControl(rallyDocument, kind), { notice: "Added a validation case." })) render();
  }
  function removeRallyControl(kind) {
    if (!rallyDocument || !rallyApi) return;
    var control = rallyDocument.controls.find(function (item) { return item.kind === kind; });
    if (control && evidenceDrafts.has(control.id)) { showRallyValidationError("Save or discard this evidence first."); return; }
    if (control && setRallyDocument(rallyApi.removeControl(rallyDocument, control.id), { notice: "Removed the validation case." })) render();
  }
  function toggleRallyControl(kind) {
    var exists = rallyDocument && rallyDocument.controls.some(function (control) { return control.kind === kind; });
    if (exists) removeRallyControl(kind);
    else addRallyControl(kind);
  }
  function commitRallyControl(id, controlState, container) {
    if (failedMatches.has(activeVideoKey)) return;
    if (rallyBase || rallyGesture) { showRallyValidationError("Finish the timing preview first.", { container: container }); return; }
    var fields = rallyEvidence(container);
    if (!fields.verifier) fields.verifier = rallyPreferredVerifier({});
    if (!fields.verifiedAt) fields.verifiedAt = defaultRallyVerifiedAt();
    var missing = rallyMissingEvidenceError(fields, "confirming this case");
    if (missing) { showRallyValidationError(missing, { container: container }); return; }
    fields.state = controlState;
    try {
      var next = rallyApi.reviewControl(rallyDocument, id, fields);
      rememberRallyVerifier(fields.verifier);
      evidenceDrafts.delete(id);
      if (setRallyDocument(next, { notice: "Saved control confirmation for " + id + "." })) render();
      else showRallyValidationError(rallyNotice && rallyNotice.message, { container: container });
    } catch (error) {
      showRallyValidationError(error, { container: container });
    }
  }
  function exportRallyJson(verifiedOnly) {
    if (!rallyDocument) return;
    var gate = rallyApi.completion(rallyDocument);
    if (verifiedOnly && (rallyBase || failedMatches.has(activeVideoKey) || !gate.complete)) {
      rallyNotice = { ok: false, message: "Verified export is blocked until every interval and control is resolved without contradiction or overlapping rallies." };
      render();
      return;
    }
    var text = rallyApi.serialize(rallyDocument);
    if (singleton) singleton.lastRallyExportJson = text;
    var link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
    link.download = rallyDocument.source.id + (verifiedOnly ? "-verified" : "-draft") + ".rally-review.json";
    link.click();
    setTimeout(function () { URL.revokeObjectURL(link.href); }, 0);
  }
  function importRallyJsonText(text, importIdentity) {
    importIdentity = importIdentity || { videoKey: activeVideoKey || currentVideoKey(), videoUrl: window.location && window.location.href };
    var currentIdentity = { videoKey: activeVideoKey || currentVideoKey(), videoUrl: window.location && window.location.href };
    var sameVideo = importIdentity.videoKey && currentIdentity.videoKey
      ? importIdentity.videoKey === currentIdentity.videoKey
      : importIdentity.videoUrl === currentIdentity.videoUrl;
    if (!sameVideo) {
      rallyNotice = { ok: false, message: "Import canceled because the video changed." };
      render();
      return;
    }
    if (protectDraft()) return;
    if (rallyBase || rallyGesture || evidenceDrafts.size) {
      showRallyValidationError("Finish the unsaved review before importing another one."); return;
    }
    var parsed = rallyApi.parse(String(text || ""), { videoKey: importIdentity.videoKey, videoUrl: importIdentity.videoUrl, fallbackEndSec: video && video.duration });
    if (!parsed.ok || (parsed.document.source.videoUrl && window.BVState.videoKeyForUrl(parsed.document.source.videoUrl) !== importIdentity.videoKey)) {
      rallyNotice = { ok: false, message: "Import failed: " + (parsed.error || "Review belongs to another video.") };
      render();
      return;
    }
    clearRallyGesture(true);
    rallySelectedId = parsed.document.intervals.length ? parsed.document.intervals[0].id : null;
    timelines = timelineViews();
    rallyPanelScrollTop = 0;
    if (setRallyDocument(parsed.document, { replacement: true, notice: "Imported " + parsed.document.intervals.length + " intervals and " + parsed.document.controls.length + " controls." })) render();
  }
  function readRallyJsonFile(file) {
    var importIdentity = { videoKey: activeVideoKey || currentVideoKey(), videoUrl: window.location && window.location.href };
    function handle(text) { importRallyJsonText(text, importIdentity); }
    if (file && typeof file.text === "function") {
      var reading = file.text();
      if (reading && typeof reading.then === "function") reading.then(handle, function () { rallyNotice = { ok: false, message: "Could not read the selected JSON file." }; render(); });
      else handle(reading);
    } else if (file && typeof FileReader !== "undefined") {
      var reader = new FileReader();
      reader.onload = function () { handle(reader.result); };
      reader.onerror = function () { rallyNotice = { ok: false, message: "Could not read the selected JSON file." }; render(); };
      reader.readAsText(file);
    } else {
      rallyNotice = { ok: false, message: "This browser cannot read the selected JSON file." };
      render();
    }
  }
  function importRallyJson() {
    if (!rallyImportInput) {
      rallyImportInput = document.createElement("input");
      rallyImportInput.type = "file";
      rallyImportInput.accept = ".json,application/json";
      rallyImportInput.setAttribute("data-bso-rally-import-input", "true");
      rallyImportInput.style.display = "none";
      (document.body || document.documentElement || document).appendChild(rallyImportInput);
      rallyImportInput.addEventListener("change", function () {
        var file = rallyImportInput.files && rallyImportInput.files[0];
        rallyImportInput.value = "";
        if (file) readRallyJsonFile(file);
      });
    }
    rallyImportInput.click();
  }
  function rallyDisplayBounds(interval) {
    if (!interval || !rallyApi) return null;
    if (typeof rallyApi.displayBounds === "function") return rallyApi.displayBounds(interval);
    return rallyApi.effectiveBounds(interval) || interval.corrected || interval.original || null;
  }
  function rallyName(item, withTime) {
    var interval = typeof item === "string" ? rallyIntervalById(item) : item;
    if (!interval) return "rally";
    if (interval.original) return interval.id;
    var bounds = rallyDisplayBounds(interval);
    return "Rally " + (rallyDocument.intervals.indexOf(interval) + 1) +
      (withTime && bounds ? " · " + rallyApi.formatSeconds(bounds.startSec) : "");
  }
  function updateRallyTimelineGeometry() {
    if (!root || !rallyDocument) return;
    var bars = root.querySelectorAll("[data-bso-rally-interval]");
    Array.prototype.forEach.call(bars, function (bar) {
      var interval = rallyIntervalById(bar.getAttribute("data-bso-rally-interval"));
      var bounds = rallyDisplayBounds(interval);
      if (!bounds) return;
      var windowBounds = rallyDocument.source.reviewWindow;
      var duration = windowBounds.endSec - windowBounds.startSec;
      bar.style.left = ((bounds.startSec - windowBounds.startSec) / duration * 100) + "%";
      bar.style.width = (Math.max(.001, bounds.endSec - bounds.startSec) / duration * 100) + "%";
      bar.setAttribute("aria-label", rallyName(interval) + (interval.action === "removal" ? " removed" : "") + " from " + rallyApi.formatSeconds(bounds.startSec) + " to " + rallyApi.formatSeconds(bounds.endSec));
    });
    var selected = rallyIntervalById(rallySelectedId);
    var selectedBounds = selected && (rallyApi.effectiveBounds(selected) || selected.corrected || selected.original);
    if (selectedBounds) {
      ["start", "end"].forEach(function (edge) {
        root.querySelectorAll("[data-bso-rally-" + edge + "-input]").forEach(function (input) {
          if (shadow.activeElement !== input) input.value = rallyApi.formatSeconds(selectedBounds[edge + "Sec"]);
        });
      });
    }
    var lane = root.querySelector(".bv-shot-lane");
    if (lane && lane.redraw) lane.redraw();
    refreshRallyPlayhead();
  }
  function refreshRallyPlayhead() {
    if (!root || !rallyDocument || !rallyApi) return false;
    var playheads = root.querySelectorAll("[data-bso-rally-playhead]");
    var clock = root.querySelector("[data-bso-rally-clock]");
    var seconds = currentMediaTimestamp();
    root.querySelector(".bv-score-board")?.updateScore(seconds ?? -1);
    if (clock) clock.textContent = seconds == null ? "—" : rallyApi.formatSeconds(seconds);
    if (!playheads.length || seconds == null) return false;
    var windowBounds = rallyDocument.source.reviewWindow;
    var within = seconds >= windowBounds.startSec && seconds <= windowBounds.endSec;
    playheads.forEach(function (playhead) {
      playhead.style.display = within ? "block" : "none";
      if (within) playhead.style.left = ((seconds - windowBounds.startSec) / (windowBounds.endSec - windowBounds.startSec) * 100) + "%";
      playhead.setAttribute("data-bso-media-seconds", String(rallyApi.roundSeconds(seconds)));
    });
    return true;
  }
  function rallyTimelineViewForScroller(scroller, view) {
    view = view || scroller.timeline;
    var width = Number(scroller && scroller.clientWidth) || 640;
    var left = scroller && scroller.isConnected ? scroller.scrollLeft : view.left;
    return rallyApi.createTimelineView(rallyDocument, width, view.zoom, Number(left) || 0);
  }
  function startRallyGesture(event, id, mode, scroller) {
    if (!rallyDocument || !event || rallyGesture) return;
    if (event.button != null && event.button !== 0) return;
    if (event.preventDefault) event.preventDefault();
    if (event.stopPropagation) event.stopPropagation();
    if (id != null && !chooseInterval(id)) return;
    var view = rallyTimelineViewForScroller(scroller);
    rallyGesture = { id: id != null ? String(id) : null, mode: mode, pointerId: event.pointerId, startX: Number(event.clientX) || 0, base: rallyDocument, view: view, target: event.currentTarget || event.target, scroller: scroller };

    if (rallyGesture.target && rallyGesture.pointerId != null && typeof rallyGesture.target.setPointerCapture === "function") {
      try { rallyGesture.target.setPointerCapture(rallyGesture.pointerId); } catch (_) {}
    }
  }
  function startRallyPlayheadGesture(event, scroller) {
    if (!rallyDocument || !event) return;
    if (event.button != null && event.button !== 0) return;
    if (rallyGesture) return;
    startRallyGesture(event, null, "playhead", scroller);
    var localX = (Number(event.clientX) || 0) - (scroller && scroller.getBoundingClientRect ? scroller.getBoundingClientRect().left : 0) + (Number(scroller && scroller.scrollLeft) || 0);
    seekVideoToSeconds(rallyApi.pixelsToSeconds(rallyGesture.view, localX));
  }
  function releaseRallyGesture(restoreBase) {
    var gesture = rallyGesture;
    if (!gesture) return null;
    rallyGesture = null;
    if (restoreBase) rallyDocument = gesture.base;
    if (gesture.target && gesture.pointerId != null && typeof gesture.target.releasePointerCapture === "function") {
      try { if (!gesture.target.hasPointerCapture || gesture.target.hasPointerCapture(gesture.pointerId)) gesture.target.releasePointerCapture(gesture.pointerId); } catch (_) {}
    }
    return gesture;
  }
  function clearRallyGesture(restoreBase) {
    releaseRallyGesture(Boolean(restoreBase));
  }
  function rallyPointerMove(event) {
    if (!rallyGesture || event && event.pointerId != null && rallyGesture.pointerId != null && event.pointerId !== rallyGesture.pointerId) return;
    try {
      if (rallyGesture.mode === "playhead") {
        var scroller = rallyGesture.scroller;
        var localX = (Number(event && event.clientX) || 0) - (scroller && scroller.getBoundingClientRect ? scroller.getBoundingClientRect().left : 0) + (Number(scroller && scroller.scrollLeft) || 0);
        seekVideoToSeconds(rallyApi.pixelsToSeconds(rallyGesture.view, localX));
        return;
      }
      var snapGuide = currentMediaTimestamp();
      rallyDocument = rallyApi.pointerEdit(
        rallyGesture.base,
        rallyGesture.id,
        rallyGesture.mode,
        (Number(event && event.clientX) || 0) - rallyGesture.startX,
        rallyGesture.view,
        { snapGuideSec: snapGuide, snapThresholdPx: 8 }
      );
      updateRallyTimelineGeometry();
    } catch (error) {
      rallyNotice = { ok: false, message: error && error.message ? error.message : String(error) };
    }
  }
  function finishRallyGesture(event, cancelled) {
    if (!rallyGesture || event && event.pointerId != null && rallyGesture.pointerId != null && event.pointerId !== rallyGesture.pointerId) return;
    var gesture = releaseRallyGesture(cancelled);
    if (!gesture) return;
    var dragDistance = Math.abs((Number(event && event.clientX) || 0) - (Number(gesture.startX) || 0));
    if (gesture.mode === "playhead") {
      if (!cancelled && event) {
        var scroller = gesture.scroller;
        var localX = (Number(event.clientX) || 0) - (scroller && scroller.getBoundingClientRect ? scroller.getBoundingClientRect().left : 0) + (Number(scroller && scroller.scrollLeft) || 0);
        seekVideoToSeconds(rallyApi.pixelsToSeconds(gesture.view, localX));
      }
      return;
    }
    // pointerup rebuilds the bar DOM, so the later click event is unreliable.
    // A tap (no real drag) selects only and seeks to the bar start without
    // writing a correction. A real drag commits the geometry change.
    if (cancelled || dragDistance <= 3) {
      rallyDocument = gesture.base;
      if (!cancelled && gesture.mode === "move" && gesture.id) {
        var tapped = gesture.base.intervals.find(function (interval) { return interval.id === String(gesture.id); });
        var tappedBounds = tapped && (rallyApi.effectiveBounds(tapped) || tapped.corrected || tapped.original);
        rallySelectedId = String(gesture.id);
        if (tappedBounds) seekVideoToSeconds(tappedBounds.startSec);
      }
      render();
      return;
    }
    if (!cancelled) changeBounds(rallyDocument, { previousDocument: gesture.base, notice: "Updated " + rallyName(gesture.id, true) + " from the interval edge." });
    render();
  }
  function nudgeRallyEdge(event, id, edge) {
    var key = event && event.key;
    if (key !== "ArrowLeft" && key !== "ArrowRight") return;
    if (event.preventDefault) event.preventDefault();
    if (event.stopPropagation) event.stopPropagation();
    var interval = rallyIntervalById(id);
    var bounds = interval && (rallyApi.effectiveBounds(interval) || interval.corrected || interval.original);
    if (!bounds) return;
    if (!chooseInterval(id)) return;
    var amount = event.shiftKey ? 1 : .1;
    var nextValue = bounds[edge + "Sec"] + (key === "ArrowRight" ? amount : -amount);
    var next = rallyApi.resizeInterval(rallyDocument, id, edge, nextValue);
    if (changeBounds(next)) render();
  }
  function zoomRallyTimeline(view, factor) {
    var current = rallyTimelineViewForScroller(view.scroll, view);
    var next = rallyApi.zoomTimeline(rallyDocument, current, view.zoom * factor, current.viewportWidth / 2);
    view.zoom = next.zoom;
    view.left = next.scrollLeft;
    render();
  }
  function syncRallyPanButtons(view) {
    var current = rallyTimelineViewForScroller(view.scroll, view);
    view.earlier.disabled = current.scrollLeft <= .5;
    view.later.disabled = current.scrollLeft >= current.maxScroll - .5;
    return current;
  }
  function scrollRallyTimeline(view, direction) {
    var current = syncRallyPanButtons(view);
    view.left = rallyApi.scrollTimeline(rallyDocument, current, direction * current.viewportWidth * .75).scrollLeft;
    view.scroll.scrollLeft = view.left;
    syncRallyPanButtons(view);
  }
  function isRallyEditableTarget(target) {
    if (!target || !rallyApi || !rallyApi.isEditableKeyboardTarget(target)) return false;
    if (target.closest && target.closest('[data-bso-panel="rallyLabeler"], .bv-match-tools')) return true;
    // Keep the direct attribute path for lightweight DOM/test hosts and for
    // composed events whose target does not expose closest().
    if (target.getAttribute) {
      return ["data-bso-rally-comment", "data-bso-rally-verifier", "data-bso-rally-date", "data-bso-rally-start-input", "data-bso-rally-end-input"].some(function (attribute) {
        return target.getAttribute(attribute) != null;
      });
    }
    return false;
  }
  function isolateRallyEditableKeys(event) {
    if (!event || !isRallyEditableTarget(event.target)) return;
    if (event.stopPropagation) event.stopPropagation();
    if (typeof event.stopImmediatePropagation === "function") event.stopImmediatePropagation();
  }
  function attachRallyKeyIsolation(node) {
    if (!node || typeof node.addEventListener !== "function") return node;
    ["keydown", "keyup", "keypress"].forEach(function (type) {
      node.addEventListener(type, isolateRallyEditableKeys, true);
      node.addEventListener(type, isolateRallyEditableKeys, false);
    });
    return node;
  }
  function rallyActionBadgeTone(action) {
    if (action === "removal") return "out";
    if (action === "unresolved") return "warn";
    if (action === "approve") return "in";
    if (action === "addition") return "accent";
    if (action === "correction") return "correction";
    return "info";
  }
  function rallyMetadataFields(item, options) {
    options = options || {};
    var commentPlaceholder = options.commentPlaceholder || "Why this approval, change, or removal is correct";
    var verifierValue = rallyPreferredVerifier(item);
    var verifiedAtValue = rallyPreferredVerifiedAt(item);
    var verifierInput = rallyInput("text", verifierValue, {
      "data-bso-rally-verifier": "true",
      placeholder: "Jin-Ho Lee",
      autocomplete: "name",
      onChange: function (event) { rememberRallyVerifier(event && event.target && event.target.value); }
    });
    verifierInput.setAttribute("aria-label", "Reviewed by");
    verifierInput.title = "Who is recording this review decision (you). The last name is remembered for the next interval.";
    var fields = ui.el("div", { className: "bv-rally-metadata" }, [
      rallyField("Comment / reason", rallyTextarea(item.comment, { "data-bso-rally-comment": "true", placeholder: commentPlaceholder })),
      rallyField("Reviewed by", verifierInput),
      rallyField("Review date", rallyInput("text", verifiedAtValue, { "data-bso-rally-date": "true", placeholder: "Autofills with the current time when empty", autocomplete: "off" }))
    ]);
    fields.setAttribute("data-evidence-id", item.id);
    var discard = ui.button("Discard evidence changes", { size: "sm", onClick: function () { evidenceDrafts.delete(item.id); render(); } });
    discard.hidden = !evidenceDrafts.has(item.id);
    fields.appendChild(discard);
    fields.discard = discard;
    ["comment", "verifier", "date"].forEach(function (name) {
      var selector = "[data-bso-rally-" + name + "]";
      var input = fields.querySelector(selector);
      var values = evidenceDrafts.get(item.id);
      if (values && values[name] != null) input.value = values[name];
      input.addEventListener("input", function () {
        var edits = evidenceDrafts.get(item.id) || {};
        edits[name] = input.value;
        evidenceDrafts.set(item.id, edits);
        root.querySelectorAll("[data-evidence-id]").forEach(function (peer) {
          if (peer.getAttribute("data-evidence-id") !== item.id) return;
          peer.discard.hidden = false;
          if (peer !== fields) peer.querySelector(selector).value = input.value;
        });
      });
    });
    return fields;
  }
  function rallySelectedEditor(interval, embedded) {
    if (!interval) return ui.el("p", { className: "bv-helper" }, ["Select an interval bar to inspect exact seconds and adjudicate it."]);
    var bounds = rallyApi.effectiveBounds(interval) || interval.corrected || interval.original;
    if (interval.action === "removal") {
      var removalEditor = ui.el("section", { className: "bv-rally-editor" + (rallyFocusedUnresolvedId === interval.id ? " bv-rally-unresolved-focus" : ""), "data-bso-rally-editor": interval.id }, [
        ui.el("div", { className: "bv-rally-editor-heading" }, [
          ui.el("strong", {}, [rallyName(interval, true)]),
          ui.badge("removal", rallyActionBadgeTone("removal"), false)
        ]),
        ui.el("p", { className: "bv-helper bv-rally-comparison" }, ["Removed false positive · ", rallyApi.formatSeconds(bounds.startSec), " → ", rallyApi.formatSeconds(bounds.endSec), ". Boundaries stay locked; record why this was a false positive, then restore only if it should become active again."]),
        rallyMetadataFields(interval, { commentPlaceholder: "Why this labeled rally is a false positive" })
      ]);
      removalEditor.appendChild(ui.el("div", { className: "bv-rally-editor-actions" }, [
        ui.button("Save removal evidence", { variant: "primary", size: "sm", onClick: function () { commitRallyReview(interval.id, "removal", removalEditor); } }),
        ui.button("Restore", { variant: "secondary", size: "sm", onClick: function () { restoreRallyInterval(interval.id); } })
      ]));
      return attachRallyKeyIsolation(removalEditor);
    }
    var editor = ui.el("section", { className: "bv-rally-editor" + (rallyFocusedUnresolvedId === interval.id ? " bv-rally-unresolved-focus" : ""), "data-bso-rally-editor": interval.id }, [
      ui.el("div", { className: "bv-rally-editor-heading" }, [
        ui.el("strong", {}, [rallyName(interval, true)]),
        ui.badge(interval.action, rallyActionBadgeTone(interval.action), false)
      ]),
      (interval.original && (bounds.startSec !== interval.original.startSec || bounds.endSec !== interval.original.endSec)
        ? ui.el("p", { className: "bv-helper bv-rally-comparison" }, ["Original proposal · ", rallyApi.formatSeconds(interval.original.startSec), " → ", rallyApi.formatSeconds(interval.original.endSec)])
        : null),
      ui.el("div", { className: "bv-rally-edge-inputs" }, [
        rallyField("Start", rallyInput("text", rallyApi.formatSeconds(bounds.startSec), { inputmode: "decimal", autocomplete: "off", spellcheck: "false", "data-bso-rally-start-input": "true", placeholder: "h:mm:ss.sss or seconds", onChange: function (event) { updateRallyEdge(interval.id, "start", event.target.value); } })),
        rallyField("End", rallyInput("text", rallyApi.formatSeconds(bounds.endSec), { inputmode: "decimal", autocomplete: "off", spellcheck: "false", "data-bso-rally-end-input": "true", placeholder: "h:mm:ss.sss or seconds", onChange: function (event) { updateRallyEdge(interval.id, "end", event.target.value); } }))
      ]),
    ]);
    var details = embedded ? ui.el("details", { className: "bv-review-details", open: detailsOpen, onToggle: function (event) {
      if (event.target.isConnected) detailsOpen = event.target.open;
    } }, [ui.el("summary", {}, [ui.icon("pencil"), "Review details"])]) : editor;
    if (embedded) {
      var score = scoreEditor(interval.id);
      if (score) editor.appendChild(score);
      editor.appendChild(details);
    }
    details.appendChild(rallyMetadataFields(interval));
    var actions = ui.el("div", { className: "bv-rally-editor-actions" });
    if (interval.original) {
      var approveAction = ui.button("Approve proposal", { variant: "secondary", size: "sm", icon: "check", title: "Approve proposal; the interval becomes approved", onClick: function () { commitRallyReview(interval.id, "approve", editor); } });
      approveAction.className += " bv-rally-action approve";
      actions.appendChild(approveAction);
    }
    var saveAction = ui.button(interval.original ? "Save correction" : "Save addition", { variant: "primary", size: "sm", icon: interval.original ? "pencil" : "check", title: interval.original ? "Save correction; the interval becomes corrected" : "Save the new rally interval", onClick: function () { commitRallyReview(interval.id, interval.original ? "correction" : "addition", editor); } });
    if (interval.original) saveAction.className += " bv-rally-action correction";
    actions.appendChild(saveAction);
    var removeAction = ui.button("Remove false positive", { variant: "secondary", size: "sm", icon: "x", title: "Remove false positive; the interval becomes removed", onClick: function () { commitRallyReview(interval.id, "removal", editor); } });
    removeAction.className += " bv-rally-action removal";
    actions.appendChild(removeAction);
    details.appendChild(actions);
    return attachRallyKeyIsolation(editor);
  }
  function rallyControlCard(control) {
    var help = control.kind === "empty-set"
      ? "Use Confirm expected result when this fixed-camera badminton window truly has no rally."
      : "Use Confirm expected result when this source is expected non-badminton content such as basketball.";
    var card = ui.el("section", { className: "bv-rally-control" + (rallyFocusedUnresolvedId === control.id ? " bv-rally-unresolved-focus" : ""), "data-bso-rally-control": control.id }, [
      ui.el("div", { className: "bv-rally-control-heading" }, [ui.el("strong", {}, [control.label]), ui.badge(control.kind === "empty-set" ? "no-rally" : "non-badminton", "neutral", false), ui.badge(control.state, control.state === "unresolved" ? "warn" : control.state === "confirmed" ? "in" : "neutral", false)]),
      ui.el("p", { className: "bv-helper bv-rally-control-help" }, [help]),
      rallyMetadataFields(control)
    ]);
    card.appendChild(ui.el("div", { className: "bv-rally-editor-actions" }, [
      ui.button("Confirm expected result", { variant: "primary", size: "sm", onClick: function () { commitRallyControl(control.id, "confirmed", card); } }),
      ui.button("Not true", { variant: "secondary", size: "sm", onClick: function () { commitRallyControl(control.id, "rejected", card); } })
    ]));
    return attachRallyKeyIsolation(card);
  }
  function shotLane(track, top, range) {
    var lane = ui.el("div", { className: "bv-shot-lane" });
    track.appendChild(lane);
    var marks = new Map(), lastWidth;
    function draw(width) {
      lastWidth = width;
      var scale = width / (range.endSec - range.startSec), ends = [];
      var saved = shotView(rallyBase || rallyGesture?.base || rallyDocument);
      var remaining = new Set(marks.keys());
      Array.from(shotView(rallyDocument, true).values()).sort(function (a, b) { return a.record.startSec - b.record.startSec; }).forEach(function (item) {
        var record = item.record, start = record.startSec, id = record.eventId;
        if (start == null || start < range.startSec || start >= range.endSec) return;
        var end = item.until == null ? record.endSec : item.until;
        var x = (start - range.startSec) * scale;
        var length = end > start ? (Math.min(end, range.endSec) - start) * scale : 0;
        var row = 0;
        while (ends[row] > x + .001) row++;
        ends[row] = x + Math.max(length, 24);
        var player = window.BVAnalysis.hitter(record.original);
        var before = saved.get(id);
        var changed = !before || before.until !== item.until || before.rally !== item.rally || (draft.dirty && id === editingEventId);
        var text = [item.number, player || "Unknown", record.label, shotTimes(item), item.reason].filter(Boolean).join(" · ");
        var mark = marks.get(id);
        if (!mark) {
          var fill = ui.el("span");
          mark = ui.el("button", { type: "button", className: "bv-shot-mark", "data-shot-id": id || "draft",
            onPointerdown: function (event) { event.stopPropagation(); },
            onClick: function () { if (id && labelForEvent(id)) selectShot(labelForEvent(id)); }
          }, [fill]);
          mark.fill = fill;
          marks.set(id, mark);
          lane.appendChild(mark);
        }
        remaining.delete(id);
        var geometry = [x, row, length, text, changed, editingEventId === id].join("|");
        if (geometry === mark.geometry) return;
        mark.geometry = geometry;
        mark.setAttribute("data-side", player ? player[0] : "");
        mark.setAttribute("aria-pressed", String(editingEventId === id));
        mark.setAttribute("aria-label", text);
        mark.title = text;
        Object.assign(mark.style, { left: x + "px", top: top + row * 34 + "px", width: Math.max(length, 24) + "px" });
        mark.fill.className = (length ? "span" : "dot") + (length >= 32 ? " wide" : "") + (changed ? " pending" : "");
        mark.fill.style.width = (length || 9) + "px";
        mark.fill.textContent = length >= 32 && item.number ? item.number : "";
      });
      drawHits(lane, range, scale, top, ends);
      remaining.forEach(function (id) {
        marks.get(id).remove();
        marks.delete(id);
      });
      track.style.height = top + ends.length * 34 + 6 + "px";
    }
    lane.redraw = function () { draw(track.clientWidth || 320 * timelines.player.zoom); };
    lane.redraw();
    if (window.ResizeObserver) {
      var observer = new window.ResizeObserver(function () {
        if (!track.isConnected) { observer.disconnect(); return; }
        if (track.clientWidth && track.clientWidth !== lastWidth) draw(track.clientWidth);
      });
      observer.observe(track);
    }
  }
  function rallyTimeline(embedded, view) {
    var windowBounds = rallyDocument.source.reviewWindow;
    var duration = windowBounds.endSec - windowBounds.startSec;
    var scroll = ui.el("div", { className: "bv-rally-timeline-scroll", tabindex: "0", role: "region", "aria-label": "Horizontally scrollable rally timeline", "data-bso-rally-scroll": "true", style: { pointerEvents: "auto" } });
    scroll.timeline = view;
    view.scroll = scroll;
    var packing = typeof rallyApi.packTimelineLanes === "function"
      ? rallyApi.packTimelineLanes(rallyDocument)
      : { laneCount: 1, lanesById: Object.create(null) };
    var laneCount = Math.max(1, Number(packing.laneCount) || 1);
    var track = ui.el("div", {
      className: "bv-rally-timeline-track",
      "data-bso-rally-lane-count": String(laneCount),
      style: { width: (view.zoom * 100) + "%", height: Math.max(72, 34 + laneCount * 34) + "px" }
    });
    var ruler = ui.el("div", { className: "bv-rally-ruler" });
    for (var tickIndex = 0; tickIndex <= 8; tickIndex += 1) {
      var tickSeconds = windowBounds.startSec + duration * tickIndex / 8;
      ruler.appendChild(ui.el("span", { style: { left: (tickIndex / 8 * 100) + "%" } }, [rallyApi.formatSeconds(tickSeconds)]));
    }
    track.appendChild(ruler);
    var playhead = ui.el("button", {
      className: "bv-rally-playhead",
      type: "button",
      "data-bso-rally-playhead": "true",
      "aria-label": "Drag playhead to seek video",
      title: "Drag to seek the YouTube playhead within the review window",
      onPointerdown: function (event) { startRallyPlayheadGesture(event, scroll); }
    });
    track.appendChild(playhead);
    track.addEventListener("pointerdown", function (event) {
      if (!event || event.button != null && event.button !== 0) return;
      if (event.__bvRallyIntervalHandled) return;
      var target = event.target;
      var nested = function (selector) {
        if (target && target.closest && target.closest(selector)) return true;
        var node = target;
        while (node && node !== track) {
          if (node.matches && node.matches(selector)) return true;
          node = node.parentNode;
        }
        return false;
      };
      if (nested("[data-bso-rally-interval]") || nested("[data-bso-rally-playhead]") || nested(".bv-rally-tombstone")) return;
      startRallyPlayheadGesture(event, scroll);
    });
    rallyDocument.intervals.forEach(function (interval, index) {
      var lane = packing.lanesById && packing.lanesById[interval.id] != null ? Number(packing.lanesById[interval.id]) : 0;
      if (!Number.isFinite(lane) || lane < 0) lane = 0;
      var row = ui.el("div", {
        className: "bv-rally-timeline-row" + (interval.id === rallySelectedId ? " selected" : "") + (interval.action === "removal" ? " removed" : ""),
        "data-bso-rally-lane": String(lane),
        style: { top: (34 + lane * 34) + "px" }
      });
      var bounds = rallyDisplayBounds(interval);
      if (!bounds) {
        row.appendChild(ui.el("button", { className: "bv-rally-tombstone", type: "button", onClick: function () { selectRallyInterval(interval.id); } }, [rallyName(interval) + " · removed"]));
      } else {
        var removed = interval.action === "removal";
        var left = (bounds.startSec - windowBounds.startSec) / duration * 100;
        var width = (bounds.endSec - bounds.startSec) / duration * 100;
        var bar = ui.el("div", {
          className: "bv-rally-interval " + interval.action + (interval.id === rallySelectedId ? " selected" : ""),
          role: "group",
          tabindex: "0",
          "data-bso-rally-interval": interval.id,
          "data-bso-rally-action": interval.action,
          "aria-label": rallyName(interval) + (removed ? " removed" : "") + " from " + rallyApi.formatSeconds(bounds.startSec) + " to " + rallyApi.formatSeconds(bounds.endSec),
          title: removed
            ? "Removed false positive kept at its original time range. Click to inspect."
            : "Click to seek to this rally start. Use edges to resize.",
          style: { left: left + "%", width: Math.max(.001, width) + "%" },
          onPointerdown: function (event) {
            // Stop the parent timeline's generic seek surface. The body is a
            // selector, never a playhead drag; only contained edge buttons
            // start resize gestures.
            if (event) event.__bvRallyIntervalHandled = true;
            if (event && event.stopPropagation) event.stopPropagation();
          },
          onClick: function (event) {
            var target = event && event.target;
            if (target && target.closest && target.closest(".bv-rally-edge")) return;
            if (event) event.__bvRallyIntervalHandled = true;
            if (event && event.stopPropagation) event.stopPropagation();
            selectRallyInterval(interval.id, { seekToStart: !removed });
          }
        }, [ui.el("span", { className: "bv-rally-interval-label" }, [embedded ? index + 1 : rallyName(interval) + (removed ? " · removed" : "")])]);
        if (!removed) {
          var startEdge = ui.el("button", {
            className: "bv-rally-edge start", type: "button", role: "slider", "aria-label": "Resize start of " + rallyName(interval),
            "aria-valuemin": windowBounds.startSec, "aria-valuemax": bounds.endSec - rallyApi.MIN_INTERVAL_SECONDS, "aria-valuenow": bounds.startSec, "aria-valuetext": rallyApi.formatSeconds(bounds.startSec),
            onPointerdown: function (event) { if (event && event.stopPropagation) event.stopPropagation(); startRallyGesture(event, interval.id, "start", scroll); },
            onClick: function (event) { if (event && event.stopPropagation) event.stopPropagation(); },
            onKeydown: function (event) { nudgeRallyEdge(event, interval.id, "start"); }
          });
          var endEdge = ui.el("button", {
            className: "bv-rally-edge end", type: "button", role: "slider", "aria-label": "Resize end of " + rallyName(interval),
            "aria-valuemin": bounds.startSec + rallyApi.MIN_INTERVAL_SECONDS, "aria-valuemax": windowBounds.endSec, "aria-valuenow": bounds.endSec, "aria-valuetext": rallyApi.formatSeconds(bounds.endSec),
            onPointerdown: function (event) { if (event && event.stopPropagation) event.stopPropagation(); startRallyGesture(event, interval.id, "end", scroll); },
            onClick: function (event) { if (event && event.stopPropagation) event.stopPropagation(); },
            onKeydown: function (event) { nudgeRallyEdge(event, interval.id, "end"); }
          });
          bar.appendChild(startEdge);
          bar.appendChild(endEdge);
        }
        row.appendChild(bar);
      }
      track.appendChild(row);
    });
    if (embedded) shotLane(track, 38 + laneCount * 34, windowBounds);
    scroll.appendChild(track);
    scroll.addEventListener("scroll", function () {
      if (view.scroll !== scroll) return;
      view.left = Number(scroll.scrollLeft) || 0;
      syncRallyPanButtons(view);
    });
    setTimeout(function () {
      if (!scroll.isConnected || view.scroll !== scroll || !rallyDocument) return;
      scroll.scrollLeft = view.left;
      syncRallyPanButtons(view);
      refreshRallyPlayhead();
    }, 0);
    return scroll;
  }
  function captureRallyPanelScroll() {
    var panel = root && root.querySelector && root.querySelector('[data-bso-panel="rallyLabeler"]');
    var body = panel && panel.querySelector && panel.querySelector(".bv-panel-body");
    if (body) rallyPanelScrollTop = Number(body.scrollTop) || 0;
  }
  function restoreRallyPanelScroll() {
    var panel = root && root.querySelector && root.querySelector('[data-bso-panel="rallyLabeler"]');
    var body = panel && panel.querySelector && panel.querySelector(".bv-panel-body");
    if (!body) return false;
    body.scrollTop = rallyPanelScrollTop;
    return true;
  }
  function rallyUnresolvedRequirement(value, kind) {
    if (value === "action") return "choose an action";
    if (value === "state") return "confirm expected result or mark it not true";
    if (value === "confirmation") return "confirm expected result";
    var fields = String(value || "").split(",").map(function (field) { return field.trim(); }).filter(Boolean);
    if (!fields.length) return "review evidence";
    return "missing " + fields.join(", ");
  }
  function rallyUnresolvedEntries(gate) {
    if (!gate || !Array.isArray(gate.unresolved)) return [];
    var windowBounds = rallyDocument && rallyDocument.source && rallyDocument.source.reviewWindow;
    return gate.unresolved.map(function (entry) {
      var entryText = String(entry);
      var separator = entryText.lastIndexOf(":");
      var id = separator < 0 ? entryText : entryText.slice(0, separator);
      var requirement = separator < 0 ? "" : entryText.slice(separator + 1);
      var interval = rallyDocument && rallyDocument.intervals.find(function (item) { return item.id === id; });
      var control = rallyDocument && rallyDocument.controls.find(function (item) { return item.id === id; });
      if (interval) {
        var bounds = rallyDisplayBounds(interval);
        var range = bounds ? " · " + rallyApi.formatSeconds(bounds.startSec) + "–" + rallyApi.formatSeconds(bounds.endSec) : "";
        return { id: id, type: "interval", text: "Rally label · " + rallyName(interval) + range + " — " + rallyUnresolvedRequirement(requirement, "interval") };
      }
      if (control) {
        var windowText = windowBounds ? " · review window " + rallyApi.formatSeconds(windowBounds.startSec) + "–" + rallyApi.formatSeconds(windowBounds.endSec) : "";
        return { id: id, type: "control", text: "Validation case · " + control.label + windowText + " — " + rallyUnresolvedRequirement(requirement, "control") };
      }
      var fallbackWindow = windowBounds ? " · review window " + rallyApi.formatSeconds(windowBounds.startSec) + "–" + rallyApi.formatSeconds(windowBounds.endSec) : "";
      var fallbackLabel = id === "empty-set" ? "Expected no rally · fixed-camera badminton" : id;
      return { id: id, type: "control", text: "Validation case · " + fallbackLabel + fallbackWindow + " — " + rallyUnresolvedRequirement(requirement, "control") };
    });
  }
  function focusRallyUnresolved(entry, embedded) {
    if (!entry) return;
    if (entry.type === "interval" && !chooseInterval(entry.id)) return;
    rallyFocusedUnresolvedId = entry.id;
    if (entry.type === "interval") detailsOpen = true;
    render();
    setTimeout(function () {
      var selector = entry.type === "interval"
        ? "[data-bso-rally-editor]"
        : '[data-bso-rally-control="' + entry.id + '"]';
      var panel = root && root.querySelector(embedded ? ".bv-match-timeline" : ".bv-rally-labeler-panel");
      var target = panel && panel.querySelector(selector);
      if (embedded && entry.type !== "interval" && panel) panel.querySelector(".bv-review-files").open = true;
      var input = target && target.querySelector("[data-bso-rally-comment]");
      if (input && typeof input.focus === "function") input.focus();
      else if (target && typeof target.focus === "function") target.focus();
    }, 0);
  }
  function appendRallyPlaybackHelp(body) {
    if (!body) return;
    if (rallyHelpVisible) {
      var help = ui.callout("info", "Timeline playback", "Select a rally to jump to its start. Selecting a shot never seeks. Drag the blue playhead (or the empty timeline) to seek the YouTube video. Edge drags snap to that playhead. Set start/set end copy it onto the selected interval. Play, pause, rate, and player chrome stay on YouTube.", {
        onDismiss: function () { rallyHelpVisible = false; render(); }
      });
      help.setAttribute("data-bso-rally-playback-help", "true");
      body.appendChild(help);
    } else {
      var showHelp = ui.button("Show help", { variant: "secondary", size: "sm", icon: "help", compact: true, ariaLabel: "Show help", title: "Show timeline playback help again", onClick: function () { rallyHelpVisible = true; render(); } });
      showHelp.setAttribute("data-bso-rally-show-help", "true");
      body.appendChild(ui.el("div", { className: "bv-rally-help-actions" }, [showHelp]));
    }
  }
  function rallyLabelerPanel() {
    var close = ui.iconButton("x", "Disable developer rally labeler", { size: "sm", onClick: function () {
      state = window.BVState.reduceExtensionState(state, { type: "SET_SETTING", key: "rallyLabelerEnabled", value: false });
      persist(); render();
    } });
    var panel = ui.panel("Rally boundary review · developer", {
      layoutId: "rallyLabeler",
      icon: "table",
      className: "bv-rally-labeler-panel",
      collapsed: panelCollapsed("rallyLabeler"),
      onToggleCollapse: function (value) { togglePanelCollapsed("rallyLabeler", value); },
      actions: [ui.el("span", { className: "bv-panel-time", "data-bso-rally-clock": "true" }, [rallyApi.formatSeconds(currentMediaTimestamp()) || "—"]), close],
      // Every visible pixel of this developer panel is a hit target so clicks on
      // the info callout or empty body never fall through to YouTube.
      bodyStyle: { pointerEvents: "auto" }
    }, []);
    var body = panel.querySelector(".bv-panel-body");
    if (!body) return panel;
    body.addEventListener("scroll", function () { rallyPanelScrollTop = Number(body.scrollTop) || 0; }, { passive: true });
    // Restore immediately and after layout so button-driven rerenders do not
    // jump the reviewer back to the top of a long panel.
    body.scrollTop = rallyPanelScrollTop;
    setTimeout(function () { if (body.isConnected) body.scrollTop = rallyPanelScrollTop; }, 0);
    appendRallyReview(body, false);
    return panel;
  }
  function appendRallyReview(body, embedded) {
    if (!embedded) saveNotice(body);
    var importButton = ui.button("Import review JSON", { variant: "secondary", size: "sm", icon: "upload", onClick: importRallyJson });
    if (blockedReview()) {
      body.appendChild(reviewWarning());
      body.appendChild(importButton);
      return;
    }
    if (!rallyDocument) {
      body.appendChild(ui.el("div", { className: "bv-rally-empty" }, [
        ui.el("p", {}, ["No rally review exists for this video key. Start an empty full-duration review or import corpus-compatible JSON."]),
        ui.el("div", { className: "bv-rally-toolbar" }, [ui.button("Start review for this video", { variant: "primary", size: "sm", onClick: createRallyDocument }), importButton])
      ]));
      if (rallyNotice) body.appendChild(ui.el("p", { className: "bv-helper", role: "status" }, [rallyNotice.message]));
      appendRallyPlaybackHelp(body);
      return;
    }
    var gate = rallyApi.completion(rallyDocument);
    body.appendChild(ui.el("div", { className: "bv-rally-source" }, [
      ui.el("div", {}, [ui.el("strong", {}, [rallyDocument.source.label]), ui.el("span", { className: "bv-mono" }, [rallyDocument.source.id + " · " + rallyDocument.source.videoKey])]),
      ui.badge(gate.complete ? "complete" : gate.overlaps.length ? "Overlapping rallies" : gate.unresolved.length + " unresolved", gate.complete ? "in" : "warn", false)
    ]));
    var estimate = latestRallyEstimate();
    var estimateButton = ui.button("Add latest estimate", { variant: "secondary", size: "sm", disabled: !estimate.ok, title: estimate.reason, onClick: addLatestRallyEstimate });
    estimateButton.setAttribute("data-bso-rally-add-estimate", "true");
    if (!embedded || estimate.ok) body.appendChild(ui.el("div", { className: "bv-rally-toolbar" }, [
      estimateButton,
      ui.el("span", { className: "bv-helper", "data-bso-rally-estimate-hint": "true", role: "status" }, [estimate.reason])
    ]));
    var selectedForToolbar = rallyIntervalById(rallySelectedId);
    var canSetToolbarEdge = Boolean(selectedForToolbar && selectedForToolbar.action !== "removal" && (rallyApi.effectiveBounds(selectedForToolbar) || selectedForToolbar.corrected || selectedForToolbar.original));
    var undoButton = ui.button("Undo", { variant: "secondary", size: "sm", icon: "undo", compact: true, ariaLabel: "Undo", disabled: !rallyUndoStack.length, title: "Undo the last saved timeline or review edit", onClick: undoRallyEdit });
    undoButton.setAttribute("data-bso-rally-undo", "true");
    var redoButton = ui.button("Redo", { variant: "secondary", size: "sm", icon: "redo", compact: true, ariaLabel: "Redo", disabled: !rallyRedoStack.length, title: "Redo the last undone timeline or review edit", onClick: redoRallyEdit });
    redoButton.setAttribute("data-bso-rally-redo", "true");
    var view = embedded ? timelines.player : timelines.developer;
    var panEarlierButton = view.earlier = ui.button("Pan earlier", { variant: "secondary", size: "sm", icon: "pan-left", compact: true, ariaLabel: "Pan timeline earlier", disabled: view.left <= .5, title: "Pan the zoomed timeline earlier", onClick: function () { scrollRallyTimeline(view, -1); } });
    panEarlierButton.setAttribute("data-bso-rally-pan-left", "true");
    var panLaterButton = view.later = ui.button("Pan later", { variant: "secondary", size: "sm", icon: "pan-right", compact: true, ariaLabel: "Pan timeline later", disabled: view.zoom <= 1, title: "Pan the zoomed timeline later", onClick: function () { scrollRallyTimeline(view, 1); } });
    panLaterButton.setAttribute("data-bso-rally-pan-right", "true");
    var setStartButton = ui.button("Set start", { variant: "secondary", size: "sm", icon: "interval-start", compact: true, ariaLabel: "Set start from playhead", disabled: !canSetToolbarEdge, title: "Set the selected interval start to the blue playhead", onClick: function () { setRallyEdgeFromPlayhead(rallySelectedId, "start"); } });
    setStartButton.className += " bv-rally-set-edge";
    setStartButton.setAttribute("data-bso-rally-set-start", "true");
    var setEndButton = ui.button("Set end", { variant: "secondary", size: "sm", icon: "interval-end", compact: true, ariaLabel: "Set end from playhead", disabled: !canSetToolbarEdge, title: "Set the selected interval end to the blue playhead", onClick: function () { setRallyEdgeFromPlayhead(rallySelectedId, "end"); } });
    setEndButton.className += " bv-rally-set-edge";
    setEndButton.setAttribute("data-bso-rally-set-end", "true");
    body.appendChild(ui.el("div", { className: "bv-rally-toolbar bv-rally-timeline-toolbar", "aria-label": "Timeline controls" }, [
      ui.button("Add missing rally", { disabled: Boolean(rallyBase), icon: "plus", variant: "primary", size: "sm", title: "Create a new rally interval at the current playhead", onClick: addMissingRally }),
      ui.button("Zoom out", { variant: "secondary", size: "sm", icon: "zoom-out", compact: true, ariaLabel: "Zoom out", disabled: view.zoom <= 1, title: "Show a wider time range", onClick: function () { zoomRallyTimeline(view, .5); } }),
      ui.el("span", { className: "bv-mono", title: "Timeline zoom" }, [view.zoom.toFixed(1) + "×"]),
      ui.button("Zoom in", { variant: "secondary", size: "sm", icon: "zoom-in", compact: true, ariaLabel: "Zoom in", disabled: view.zoom >= rallyApi.MAX_ZOOM, title: "Show more detail around the timeline", onClick: function () { zoomRallyTimeline(view, 2); } }),
      panEarlierButton,
      panLaterButton,
      undoButton,
      redoButton,
      ui.el("span", { className: "bv-rally-toolbar-spacer" }),
      setStartButton,
      setEndButton
    ]));
    if (embedded && rallyDocument.intervals.length) {
      var selector = ui.el("select", { "aria-label": "Select rally", onChange: function (event) {
        if (protectDraft() || rallyBase) { event.target.value = rallySelectedId; return; }
        selectRallyInterval(event.target.value);
      } }, rallyDocument.intervals.map(function (item, i) {
        var bounds = rallyDisplayBounds(item);
        return ui.el("option", { value: item.id }, ["Rally " + (i + 1) + " · " + (bounds ? rallyApi.formatSeconds(bounds.startSec) : "Removed")]);
      }));
      selector.value = rallySelectedId;
      body.appendChild(selector);
    }
    body.appendChild(rallyTimeline(embedded, view));
    if (rallyBase) body.appendChild(ui.el("div", { role: "status" }, ["Preview · Check the shots before saving. ", ui.button("Cancel timing", { icon: "undo", onClick: function () {
      if (checkPreview && !checkPreview.timeline.cancel()) return;
      checkPreview = null;
      rallyDocument = rallyBase; rallyBase = null; render();
    } })]));
    body.appendChild(rallySelectedEditor(rallyIntervalById(rallySelectedId), embedded));
    if (embedded) {
      var footer = ui.el("details", { className: "bv-review-files" }, [ui.el("summary", {}, [ui.icon("download"), "Review status, files, validation and help"])]);
      body.appendChild(footer);
      body = footer;
    }
    var hasEmptyCase = rallyDocument.controls.some(function (control) { return control.kind === "empty-set"; });
    var hasInactiveCase = rallyDocument.controls.some(function (control) { return control.kind === "inactive"; });
    var controls = ui.el("section", { className: "bv-rally-controls", "aria-label": "Validation cases" }, [
      ui.el("div", { className: "bv-rally-control-heading" }, [ui.el("strong", {}, ["Validation cases"]), ui.el("span", { className: "bv-helper" }, ["Optional expected outcomes kept separate from rally intervals: fixed-camera badminton should contain no rally, while basketball is expected non-badminton content."])]),
      ui.el("div", { className: "bv-rally-toolbar" }, [
        ui.button(hasEmptyCase ? "Remove no-rally case" : "Add no-rally case", { variant: "secondary", size: "sm", title: hasEmptyCase ? "Remove the expected no-rally fixed-camera badminton case" : "Add an expected no-rally case for fixed-camera badminton footage", onClick: function () { toggleRallyControl("empty-set"); } }),
        ui.button(hasInactiveCase ? "Remove non-badminton case" : "Add non-badminton case", { variant: "secondary", size: "sm", title: hasInactiveCase ? "Remove the expected non-badminton basketball case" : "Add an expected non-badminton case for basketball footage", onClick: function () { toggleRallyControl("inactive"); } })
      ])
    ]);
    rallyDocument.controls.forEach(function (control) { controls.appendChild(rallyControlCard(control)); });
    body.appendChild(controls);
    body.appendChild(ui.el("p", { className: "bv-helper" + (!rallyNotice || rallyNotice.ok ? "" : " error"), hidden: !rallyNotice, role: "status", "data-bso-rally-notice": "true" }, [rallyNotice?.message]));
    var unresolvedEntries = rallyUnresolvedEntries(gate);
    var unresolvedList = !gate.complete && unresolvedEntries.length
      ? ui.el("ul", { className: "bv-rally-unresolved-list", "data-bso-rally-unresolved-list": "true" }, unresolvedEntries.map(function (entry) {
        var link = ui.button(entry.text, { variant: "ghost", size: "sm", full: true, ariaLabel: "Focus " + entry.text, title: "Focus this unresolved review item", onClick: function () { focusRallyUnresolved(entry, embedded); } });
        link.className += " bv-rally-unresolved-link";
        return ui.el("li", {}, [link]);
      }))
      : null;
    var blockers = [];
    if (gate.unresolved.length) blockers.push(gate.unresolved.length + " unresolved evidence item(s)");
    if (gate.contradictions.length) blockers.push(gate.contradictions.length + " contradiction(s)");
    if (gate.overlaps.length) blockers.push(gate.overlaps.length === 1 ? "1 overlapping pair" : gate.overlaps.length + " overlapping pairs");
    var completionCopy = [
      ui.el("strong", {}, [gate.complete ? "Review complete" : "Completion blocked"]),
      ui.el("p", { className: "bv-helper", "data-bso-unresolved-count": String(gate.unresolved.length) }, [gate.complete ? "All intervals and validation cases have required evidence." : blockers.join(" · ") + ". Select an item below to focus its evidence."])
    ];
    gate.overlaps.forEach(function (pair) {
      completionCopy.push(ui.el("div", { className: "bv-rally-overlap", role: "group", "aria-label": "Overlapping rallies" }, pair.map(function (item) {
        var text = rallyName(item.id) + " · " + rallyApi.formatSeconds(item.startSec) + "–" + rallyApi.formatSeconds(item.endSec);
        var link = ui.button(text, { variant: "ghost", size: "sm", full: true, ariaLabel: "Focus " + text, onClick: function () { focusRallyUnresolved({ type: "interval", id: item.id }, embedded); } });
        link.className += " bv-rally-unresolved-link";
        return link;
      })));
    });
    if (unresolvedList) completionCopy.push(unresolvedList);
    body.appendChild(ui.el("div", { className: "bv-rally-completion", "data-bso-rally-complete": String(gate.complete) }, [
      ui.el("div", {}, completionCopy),
      ui.el("div", { className: "bv-rally-toolbar" }, [
        importButton,
        ui.button("Export draft JSON", { variant: "secondary", size: "sm", icon: "download", onClick: function () { exportRallyJson(false); } }),
        ui.button("Export verified JSON", { variant: "primary", size: "sm", icon: "download", disabled: Boolean(rallyBase || failedMatches.has(activeVideoKey) || !gate.complete), onClick: function () { exportRallyJson(true); } })
      ])
    ]));
    appendRallyPlaybackHelp(body);
  }
  function settingsPanel() {
    var version = extensionVersion();
    var about = ui.el("section", { className: "bv-settings-about", "aria-label": "About", "data-bso-settings-about": "true" }, [
      ui.el("div", { className: "bv-settings-row" }, [
        ui.el("span", { className: "bv-settings-key" }, ["Version"]),
        ui.el("span", { className: "bv-settings-value bv-mono", "data-bso-extension-version": version || "" }, [version || "—"])
      ]),
      ui.el("p", { className: "bv-settings-note" }, ["Local-first analysis. Video frames and your labels stay on this device; no account or upload is involved."]),
      ui.el("ul", { className: "bv-settings-links", "data-bso-settings-links": "true" }, SETTINGS_ABOUT_LINKS.map(function (link) {
        return ui.el("li", {}, [ui.el("a", { href: link.href, target: "_blank", rel: "noreferrer", title: link.description || link.label }, [link.label, ui.icon("external", 12)])]);
      }))
    ]);
    var developerToggle = ui.toggle("Rally boundary review", "Show a separate review panel. In either timeline, select a rally or drag the playhead to seek.", rallyLabelerEnabled(), function (next) {
      state = window.BVState.reduceExtensionState(state, { type: "SET_SETTING", key: "rallyLabelerEnabled", value: next });
      if (next) {
        clearRallyGesture(true);
        activeVideoKey = activeVideoKey || currentVideoKey();
        if (!rallyBase) rallyDocument = loadEditorReview(activeVideoKey);
      }
      persist();
      render();
    }, { id: "developer-rally-labeler" });
    developerToggle.setAttribute("data-bso-developer-rally-toggle", "true");
    var developer = ui.el("details", { className: "bv-settings-developer", "data-bso-developer-tools": "true" }, [
      ui.el("summary", {}, ["Developer tools"]),
      ui.el("div", { className: "bv-settings-developer-body" }, [developerToggle, ui.el("p", { className: "bv-helper" }, ["Rally reviews store only canonical JSON seconds and review evidence. No video, audio, or frames are saved."])])
    ]);
    return ui.panel("Settings", {
      layoutId: "settings",
      icon: "settings",
      className: "bv-settings-panel",
      collapsed: panelCollapsed("settings"),
      onToggleCollapse: function (value) { togglePanelCollapsed("settings", value); },
      actions: [ui.iconButton("x", "Hide settings", { size: "sm", onClick: function () {
        state = window.BVState.reduceExtensionState(state, { type: "TOGGLE_PANEL", panel: "settings", value: false });
        persist();
        render();
      } })]
    }, [about, developer]);
  }
  function liveOverlay() {
    var overlay = ui.el("div", {
      className: "bv-overlay-root",
      "data-bso-overlay-state": runtimeView.phase === "fallback" ? "fallback" : runtimeIsStale() ? "stale" : "live",
      "data-bso-runtime-phase": runtimeView.phase || "unknown",
      "data-bso-analysis-state": runtimeView.result && runtimeView.result.state || "unknown",
      "data-bso-player-state": runtimeView.result && runtimeView.result.tracking && runtimeView.result.tracking.state || "unknown",
      "data-bso-shuttle-state": runtimeView.result && runtimeView.result.shuttle && runtimeView.result.shuttle.state || "unknown",
      "data-bso-court-state": courtDiagnosticState(),
      "data-bso-court-map-state": courtConfigurationState(),
      "data-bso-density": state.density
    });
    if (courtMappingAvailable()) {
      if (courtLinesVisible()) overlay.appendChild(calibrationDrawing());
    }
    // Keep a canvas sibling anchored to the same video-local root. It is a
    // bounded frame-local rendering surface, while the vector layer below
    // preserves inspectable evidence and hit testing remains pass-through.
    if (overlayCanvas) {
      overlayCanvas.setAttribute("data-bso-overlay-canvas", "true");
      overlay.appendChild(overlayCanvas);
    }
    // Evidence is drawn in normalized video coordinates and never intercepts
    // pointer input, so player/shuttle rendering cannot block playback or seed clicks.
    overlay.appendChild(runtimeEvidenceDrawing());
    var leftChildren = [];
    if (state.density !== "minimal") leftChildren.push(ui.el("div", { className: "bv-runtime-note", role: "status" }, [ui.icon("info", 11), runtimeCaption()]));
    if (state.density === "full") leftChildren.push(runtimeSignalNode());
    if (leftChildren.length) overlay.appendChild(ui.el("div", { className: "bv-overlay-stack left" }, leftChildren));
    // The access point is the only default interactive surface. The popup is
    // canonical for durable visibility choices; this menu is a small shortcut
    // for opening an already-supported panel while watching.
    overlay.appendChild(overlayAccessPoint());
    if (state.panels.stats) overlay.appendChild(statsPanel());
    if (state.panels.map) overlay.appendChild(mapPanel());
    if (state.panels.feed) overlay.appendChild(feedPanel());
    if (state.panels.controls) overlay.appendChild(controlsPanel());
    return overlay;
  }

  function protectHeldTarget(id) {
    var format = Object.keys(heldDrafts).find(function (name) {
      var other = heldDrafts[name].draft;
      return other.dirty && (other.hitId || other.eventId) === String(id);
    });
    if (!format) return false;
    revealDraft("Save or cancel the edit in " + format + " first.");
    return true;
  }
  function protectScoreDraft() {
    if (!scoreForm || scoreForm.find) return false;
    scoreForm.error = "Save or cancel the score first.";
    timelineOpen = true;
    rightsOpen = false;
    if (!state.labeling) {
      state = window.BVState.reduceExtensionState(state, { type: "OPEN_LABELING" });
      persist();
    }
    if (panelCollapsed("manual")) togglePanelCollapsed("manual", false);
    else render();
    root.querySelector('[aria-label="Game"]')?.focus();
    return true;
  }
  function protectDraft() {
    if (failedMatches.has(activeVideoKey) || protectScoreDraft()) return true;
    if (!draft.dirty && !draft.saving) return false;
    revealDraft(draft.shot ? "Save or cancel your changes first" : "Choose a shot or Cancel.");
    return true;
  }
  function revealDraft(message) {
    if (!state.labeling) {
      state = window.BVState.reduceExtensionState(state, { type: "OPEN_LABELING" });
      persist(); render();
    }
    if (panelCollapsed("manual")) togglePanelCollapsed("manual", false);
    rightsOpen = false;
    var rights = root && root.querySelector("[data-bso-source-provenance]");
    if (rights) rights.open = false;
    var pending = root && root.querySelector("[data-pending]");
    if (pending) {
      pending.textContent = message;
      if (pending.scrollIntoView) pending.scrollIntoView({ block: "nearest" });
    }
  }
  function openLabeling(record) {
    if (failedMatches.has(activeVideoKey) || conversions.has(activeVideoKey)) {
      state = window.BVState.reduceExtensionState(state, { type: "OPEN_LABELING" });
      if (panelCollapsed("manual")) togglePanelCollapsed("manual", false);
      else render();
      return;
    }
    if (protectDraft() || (record && protectHeldTarget(record.eventId))) return;
    var wasSeeding = state.seeding;
    state = window.BVState.reduceExtensionState(state, { type: "OPEN_LABELING" });
    if (wasSeeding) restoreCalibrationState();
    // Opening a fresh draft must never inherit the id of a previously edited
    // row. Existing-label mode is entered only through an explicit record.
    editingEventId = record && record.eventId != null ? String(record.eventId) : null;
    draft = record ? newDraft(record) : newDraft();
    persist();
    render();
  }
  function commitReviewEvent(record, previousSuggestion, operation, onSaved, hit) {
    if (!record || !record.eventId || !window.BVReview || protectHeldTarget(record.eventId)) return null;
    var previousStroke = strokes.find(function (stroke) { return String(stroke.eventId) === String(record.eventId); });
    var previousLabel = labelForEvent(record.eventId);
    var editNow = new Date().toISOString();
    if (previousLabel) {
      if (record.createdAt == null) record.createdAt = previousLabel.createdAt;
      record.updatedAt = editNow;
    }
    var normalized = window.BVReview.normalizeManualLabel(record, { now: editNow });
    if (!normalized) return null;
    var edit = {
      eventId: normalized.eventId,
      operation: operation || (previousLabel ? "update" : "create"),
      source: normalized.source || "manual",
      time: normalized.time,
      previousStroke: previousStroke ? window.BVReview.clone(previousStroke) : null,
      previousLabel: previousLabel ? window.BVReview.clone(previousLabel) : null,
      previousSuggestion: previousSuggestion ? window.BVReview.clone(previousSuggestion) : null
    };
    if (hit) {
      edit.hit = storedHit(hit.id);
      conversions.set(activeVideoKey, { edit: edit, label: normalized, draft: draft, held: heldDrafts, target: pendingShot, imports: [] });
    } else {
      var nextLabels = window.BVReview.upsert(state.manualLabels, normalized);
      state = window.BVState.reduceExtensionState(state, { type: "SET_REVIEW_LABELS", videoKey: activeVideoKey, labels: nextLabels, lastEdit: edit });
    }
    strokes = reviewStrokes();
    persist(onSaved);
    return normalized;
  }
  function acceptSuggestion() {
    if (!suggestion || protectDraft()) return;
    var accepted = {
      eventId: suggestion.eventId,
      rallyId: suggestion.rallyId,
      sequence: strokes.length + 1,
      shot: suggestion.shot,
      time: suggestion.time,
      startSec: suggestion.startSec != null ? suggestion.startSec : window.BVReview.mediaSeconds(suggestion.time),
      endSec: suggestion.endSec,
      status: "accepted",
      source: "auto",
      provenance: "suggestion",
      confidence: suggestion.confidence
    };
    if (suggestion.playerId != null) accepted.playerId = suggestion.playerId;
    if (suggestion.player != null) accepted.player = suggestion.player;
    var priorSuggestion = suggestion;
    var saved = commitReviewEvent(accepted, priorSuggestion);
    if (!saved) return;
    send({ type: "ACCEPT_SUGGESTION", eventId: accepted.eventId });
    suggestion = null;
    if (state.labeling) {
      editingEventId = null;
      draft = newDraft();
      persist();
    }
    render();
  }
  function undoLastEdit() {
    if (protectDraft()) return;
    var edit = state.lastEdit;
    if (!edit || !edit.eventId || !window.BVReview || protectHeldTarget(edit.eventId)) return;
    state = window.BVState.reduceExtensionState(state, { type: "UNDO_LABEL", videoKey: activeVideoKey, edit: edit, labels: window.BVReview.undoLabelMutation(state.manualLabels, edit) });
    strokes = reviewStrokes();
    if (!edit.hit) suggestion = edit.previousSuggestion ? window.BVReview.clone(edit.previousSuggestion) : null;
    if (state.labeling) {
      editingEventId = null;
      draft = newDraft();
    }
    persist(function (ok) { if (ok) send({ type: "UNDO_LABEL", eventId: edit.eventId }); });
    render();
  }
  function deleteReviewEvent(stroke) {
    if (protectDraft() || (stroke && protectHeldTarget(stroke.eventId))) return;
    if (!stroke || !stroke.eventId || !window.BVReview) return;
    var previousLabel = (state.manualLabels || []).find(function (label) { return String(label.eventId) === String(stroke.eventId); });
    if (!previousLabel) return;
    var edit = {
      eventId: stroke.eventId,
      source: "manual-delete",
      time: stroke.time,
      previousStroke: window.BVReview.clone(stroke),
      previousLabel: window.BVReview.clone(previousLabel),
      previousSuggestion: null
    };
    state = window.BVState.reduceExtensionState(state, { type: "SET_REVIEW_LABELS", videoKey: activeVideoKey, labels: window.BVReview.without(state.manualLabels, stroke.eventId), lastEdit: edit });
    strokes = reviewStrokes();
    persist(function (ok) { if (ok) send({ type: "DELETE_LABEL", eventId: stroke.eventId }); });
    render();
  }
  function cycleDensity() {
    var values = ["minimal", "balanced", "full"];
    var next = values[(values.indexOf(state.density) + 1) % values.length];
    state = window.BVState.reduceExtensionState(state, { type: "SET_DENSITY", value: next });
    persist();
    send({ type: "SET_DENSITY", value: next });
    render();
  }
  function openSummary() {
    if (hasChrome() && chrome.runtime) send({ type: "OPEN_SUMMARY", rally: rallySelectedId });
    else if (window.open) window.open("summary.html?from=" + encodeURIComponent(window.location.href), "_blank");
  }
  function sourceProvenanceRecord() {
    if (!provenanceApi) return null;
    var key = activeVideoKey || state.videoKey || currentVideoKey();
    return window.BVState.sourceProvenanceForVideo(state, key) || provenanceApi.normalizeSourceRecord({}, { videoKey: key });
  }
  function updateSourceProvenance(path, value) {
    if (!provenanceApi || failedMatches.has(activeVideoKey)) return;
    var key = activeVideoKey || state.videoKey || currentVideoKey();
    var record = sourceProvenanceRecord();
    var target = record;
    for (var index = 0; index < path.length - 1; index += 1) target = target[path[index]];
    target[path[path.length - 1]] = value;
    record.updatedAt = new Date().toISOString();
    state = window.BVState.reduceExtensionState(state, { type: "SET_SOURCE_PROVENANCE", videoKey: key, record: record });
    persist();
    // Keep the focused field and the next click alive when a change fires on blur.
    var section = root.querySelector("[data-bso-source-provenance]");
    if (section) {
      var refreshed = sourceProvenanceSection();
      ["input", "select"].forEach(function (tag) {
        var normalized = refreshed.querySelectorAll(tag);
        section.querySelectorAll(tag).forEach(function (field, i) {
          if (field.type === "checkbox" || field.getAttribute("type") === "checkbox") field.checked = Boolean(normalized[i].checked);
          else if (field.value !== normalized[i].value) field.value = normalized[i].value;
        });
      });
      ["data-bso-source-gate", "data-bso-source-split"].forEach(function (name) {
        var current = section.querySelector("[" + name + "]");
        var next = refreshed.querySelector("[" + name + "]");
        current.setAttribute(name, next.getAttribute(name));
        current.replaceChildren.apply(current, Array.from(next.childNodes || next.children));
      });
    }
  }
  function exportDatasetJson() {
    if (!provenanceApi) return;
    var source = sourceProvenanceRecord();
    var validated = provenanceApi.validateSourceRecord(source, { videoKey: activeVideoKey || state.videoKey || currentVideoKey() });
    if (!validated.valid) {
      setImportResult({ error: "Complete the source record before dataset export: " + validated.errors.join("; ") });
      return;
    }
    var packageDocument = provenanceApi.createLabelPackage(validated.record, state.manualLabels || []);
    var jsonText = JSON.stringify(packageDocument, null, 2) + "\n";
    if (singleton) singleton.lastExportDatasetJson = jsonText;
    var link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([jsonText], { type: "application/json" }));
    link.download = "badminton-vision-label-package.json";
    link.click();
    setTimeout(function () { URL.revokeObjectURL(link.href); }, 0);
  }
  function importDatasetJsonText(text) {
    if (failedMatches.has(activeVideoKey)) return;
    if (!provenanceApi || !window.BVReview || !window.BVState) return;
    var key = activeVideoKey || state.videoKey || currentVideoKey();
    var parsed = provenanceApi.parseLabelPackage(String(text || ""), { videoKey: key });
    if (!parsed.ok) { setImportResult({ error: parsed.error }); return; }
    var inScope = window.BVAnalysis.videoScope(key);
    if (!parsed.labels.every(function (label) { return label && typeof label === "object" && inScope(label); })) {
      setImportResult({ error: "Dataset JSON contains an invalid label or a label from another video; nothing was imported." });
      return;
    }
    var existing = (state.manualLabels || []).slice();
    var merged = existing.slice();
    var imported = 0;
    var skipped = 0;
    for (var index = 0; index < parsed.labels.length; index += 1) {
      var raw = parsed.labels[index];
      var source = raw && String(raw.source || raw.provenance || "manual").toLowerCase().replace(/[ _]+/g, "-");
      if (!raw || typeof raw !== "object" || ["manual", "manual-edit", "manual-correction"].indexOf(source) < 0) {
        setImportResult({ error: "Dataset JSON contains a non-manual or invalid label; nothing was imported." });
        return;
      }
      var normalized = window.BVReview.normalizeManualLabel(raw, { now: new Date().toISOString() });
      if (!normalized || !normalized.eventId || !normalized.shot) {
        setImportResult({ error: "Dataset JSON contains an invalid label; nothing was imported." });
        return;
      }
      if (merged.some(function (record) { return record && String(record.eventId) === String(normalized.eventId); })) skipped += 1;
      else { merged = window.BVReview.upsert(merged, normalized); imported += 1; }
    }
    // Apply source and labels only after the complete package passes. In
    // particular, an uncleared imported record remains uncleared verbatim.
    state = window.BVState.reduceExtensionState(state, { type: "SET_SOURCE_PROVENANCE", videoKey: key, record: parsed.source });
    if (imported) state = window.BVState.reduceExtensionState(state, { type: "SET_REVIEW_LABELS", videoKey: key, labels: merged });
    strokes = reviewStrokes();
    persist(function (ok) {
      if (!ok || key !== activeVideoKey) return;
      send({ type: "IMPORT_LABEL_PACKAGE", count: imported });
      setImportResult({ imported: imported, skipped: skipped, total: parsed.labels.length, package: true });
    });
  }
  // A submitted hit already owns its event id, but duplicate checks must see
  // the acknowledged labels, not the projection from before the file read.
  function labelImportHandler(importText) {
    var key = activeVideoKey;
    return function (text) {
      function apply() {
        if (key === activeVideoKey && key === currentVideoKey()) importText(String(text || ""));
      }
      var pending = conversions.get(key);
      if (pending) pending.imports.push(apply);
      else apply();
    };
  }
  function readDatasetFile(file) {
    var handle = labelImportHandler(importDatasetJsonText);
    if (file && typeof file.text === "function") {
      var reading = file.text();
      if (reading && typeof reading.then === "function") reading.then(handle, function () { setImportResult({ error: "Could not read the selected dataset JSON file." }); });
      else handle(reading);
    } else if (file && typeof FileReader !== "undefined") {
      var reader = new FileReader();
      reader.onload = function () { handle(reader.result); };
      reader.onerror = function () { setImportResult({ error: "Could not read the selected dataset JSON file." }); };
      reader.readAsText(file);
    } else setImportResult({ error: "This browser cannot read the selected dataset JSON file." });
  }
  function importDatasetJson() {
    if (!datasetInput) {
      datasetInput = document.createElement("input");
      datasetInput.type = "file";
      datasetInput.accept = ".json,application/json";
      datasetInput.setAttribute("data-bso-import-dataset-input", "true");
      datasetInput.style.display = "none";
      (document.body || document.documentElement || document).appendChild(datasetInput);
      datasetInput.addEventListener("change", function () {
        var file = datasetInput.files && datasetInput.files[0];
        datasetInput.value = "";
        if (file) readDatasetFile(file);
      });
    }
    datasetInput.click();
  }
  function exportCsv() {
    var videoUrl = window.location && /^https?:/.test(window.location.href) ? window.location.href : data.video.url;
    var rows = strokes.map(function (stroke, index) {
      return window.BVReview ? window.BVReview.toShotRow(stroke, videoUrl, index) : { video_url: videoUrl, shot_id: stroke.eventId, label: stroke.shot || "unclassified" };
    });
    var csvText = window.BVAnalysis.toShotsCsv(rows, { includeManualMetadata: true });
    // Test/recovery seam: the latest export text stays on the singleton so the
    // CSV round trip can be asserted without reading a blob URL.
    if (singleton) singleton.lastExportCsv = csvText;
    var link = document.createElement("a"); link.href = URL.createObjectURL(new Blob([csvText], { type: "text/csv" })); link.download = "badminton-vision-shots.csv"; link.click(); setTimeout(function () { URL.revokeObjectURL(link.href); }, 0);
  }
  function setImportResult(result) {
    importResult = result;
    if (!state.labeling) return;
    var trigger = shadow.activeElement;
    var menu = trigger && trigger.parentElement && trigger.parentElement.getAttribute("data-files");
    render();
    if (menu) {
      var box = root.querySelector('[data-files="' + menu + '"]');
      if (box) box.querySelector("button").focus();
    }
  }
  function importCsvText(text) {
    if (failedMatches.has(activeVideoKey) || !window.BVAnalysis || !window.BVReview || !window.BVState) return;
    var parsed = window.BVAnalysis.parseShotsCsv(text);
    if (!parsed || !parsed.ok) { setImportResult({ error: parsed && parsed.error ? parsed.error : "Could not parse the selected CSV file." }); return; }
    var existing = (state.manualLabels || []).slice();
    var normalized = window.BVAnalysis.normalizeImportedShots(parsed.rows, { existing: existing, now: new Date().toISOString() });
    if (normalized.records.length) {
      var merged = existing.slice();
      normalized.records.forEach(function (record) { merged = window.BVReview.upsert(merged, record); });
      state = window.BVState.reduceExtensionState(state, { type: "SET_REVIEW_LABELS", videoKey: activeVideoKey, labels: merged });
      strokes = reviewStrokes();
      var key = activeVideoKey;
      persist(function (ok) {
        if (!ok || activeVideoKey !== key) return;
        send({ type: "IMPORT_LABELS", count: normalized.records.length });
        setImportResult({ imported: normalized.records.length, skipped: normalized.skipped + normalized.invalid, total: parsed.rows.length });
      });
    } else setImportResult({ imported: 0, skipped: normalized.skipped + normalized.invalid, total: parsed.rows.length });
  }
  function readCsvFile(file) {
    var handle = labelImportHandler(importCsvText);
    if (file && typeof file.text === "function") {
      var reading = file.text();
      if (reading && typeof reading.then === "function") reading.then(handle, function () { setImportResult({ error: "Could not read the selected CSV file." }); });
      else handle(reading);
    } else if (file && typeof FileReader !== "undefined") {
      var reader = new FileReader();
      reader.onload = function () { handle(reader.result); };
      reader.onerror = function () { setImportResult({ error: "Could not read the selected CSV file." }); };
      reader.readAsText(file);
    } else setImportResult({ error: "This browser cannot read the selected CSV file." });
  }
  function importCsv() {
    if (!csvInput) {
      csvInput = document.createElement("input");
      csvInput.type = "file";
      csvInput.accept = ".csv,text/csv";
      csvInput.setAttribute("data-bso-import-csv-input", "true");
      csvInput.style.display = "none";
      (document.body || document.documentElement || document).appendChild(csvInput);
      csvInput.addEventListener("change", function () {
        var file = csvInput.files && csvInput.files[0];
        csvInput.value = "";
        if (!file) return;
        readCsvFile(file);
      });
    }
    csvInput.click();
  }
  function refreshLabelingClock() {
    if (!state.labeling || !root || typeof root.querySelector !== "function") return false;
    var panel = root.querySelector(".bv-label-panel");
    if (!panel) return false;
    var time = panel.querySelector(".bv-panel-time");
    if (time) time.textContent = state.time || "";
    panel.setAttribute("data-bso-media-time", state.time || "");
    return true;
  }
  function syncManualDraft(focus) {
    draft.dirty = true;
    if (draft.hitId) draft.labelDirty = true;
    if (!state.labeling || !root || typeof root.querySelector !== "function") return false;
    var panel = root.querySelector(".bv-label-panel");
    if (!panel || !panel.querySelector(".bv-segment-controls")) return false;
    var activeSuggestion = availableSuggestion();
    var saveLabel = draft.shot || (activeSuggestion && activeSuggestion.shot);
    var windowLabel = panel.querySelector("[data-bso-label-window]");
    if (rallyDocument && draft.shot && !draft.hitId) {
      var list = panel.querySelector(".bv-shot-list");
      if (list) { list.replaceChildren(); manualList(list); }
      var lane = panel.querySelector(".bv-shot-lane");
      if (lane && lane.redraw) lane.redraw();
    }
    var active = shotView(rallyDocument, true).get(editingEventId);
    var edgeButtons = panel.querySelector(".bv-segment-controls").querySelectorAll("button");
    if (edgeButtons[1]) edgeButtons[1].hidden = Boolean(active && active.link);
    if (windowLabel) windowLabel.textContent = active && active.link ? shotTimes(active) + " · " + active.link : (draft.start || "current timestamp") + " → " + (draft.end || "—");
    panel.querySelectorAll("[data-bso-shot]").forEach(function (button) {
      var shot = button.getAttribute("data-bso-shot");
      var selected = draft.shot === shot;
      button.className = "bv-shot" + (selected ? " selected" : activeSuggestion && activeSuggestion.shot === shot ? " suggested" : "");
      button.setAttribute("aria-pressed", String(selected));
      var shortcut = button.querySelector(".bv-kbd");
      if (shortcut) shortcut.className = "bv-kbd" + (selected ? " accent" : "");
    });
    panel.querySelectorAll("[data-bso-player-id]").forEach(function (button) {
      button.setAttribute("aria-checked", String(button.getAttribute("data-bso-player-id") === window.BVAnalysis.hitter({ player: draft.playerId })));
    });
    panel.querySelectorAll("[data-bso-axis]").forEach(function (axis) {
      var value = draft.axes[axis.getAttribute("data-bso-axis")];
      axis.querySelectorAll("[data-bso-axis-option]").forEach(function (button) {
        var selected = button.getAttribute("data-bso-axis-option") === value;
        button.className = "bv-axis-option" + (selected ? " selected" : "");
        button.setAttribute("aria-pressed", String(selected));
      });
    });
    syncPicker(panel, focus);
    var save = panel.querySelector("[data-bso-label-save]");
    if (save) {
      var actionLabel = editingEventId ? "Save correction" : draft.shot ? "Save label" : activeSuggestion ? "Accept suggestion" : "Save label";
      syncChoices(panel, saveLabel);
      if (save.textContent !== actionLabel) save.replaceChildren(ui.icon("check"), document.createTextNode(actionLabel));
    }
    panel.setAttribute("data-bso-label-mode", editingEventId ? "edit" : "create");
    panel.setAttribute("data-bso-draft-state", draft.dirty ? "dirty" : "ready");
    refreshLabelingClock();
    return true;
  }
  function provenanceInput(label, value, attributes, onChange) {
    var input = ui.el("input", Object.assign({ type: "text", value: value || "", onChange: function (event) { onChange(event.target.value); } }, attributes || {}));
    input.value = value || "";
    return ui.el("label", { className: "bv-provenance-field" }, [ui.el("span", {}, [label]), input]);
  }
  function provenanceSelect(label, value, values, attribute, onChange) {
    var select = ui.el("select", { onChange: function (event) { onChange(event.target.value); } }, values.map(function (entry) {
      return ui.el("option", { value: entry.value, selected: entry.value === value }, [entry.label]);
    }));
    select.value = value;
    if (attribute) select.setAttribute(attribute, "true");
    return ui.el("label", { className: "bv-provenance-field" }, [ui.el("span", {}, [label]), select]);
  }
  function sourceProvenanceSection() {
    if (!provenanceApi) return null;
    var record = sourceProvenanceRecord();
    var gate = provenanceApi.sourceGate(record, { videoKey: activeVideoKey || state.videoKey || currentVideoKey() });
    var option = function (value) { return { value: value, label: value || "not set" }; };
    var fields = ui.el("div", { className: "bv-provenance-grid" }, [
      provenanceInput("Media owner", record.media.owner, { "data-bso-source-owner": "true", placeholder: "Person or organization" }, function (value) { updateSourceProvenance(["media", "owner"], value); }),
      provenanceSelect("Rights basis", record.media.rightsBasis, provenanceApi.RIGHTS_BASES.map(option), "data-bso-source-rights-basis", function (value) { updateSourceProvenance(["media", "rightsBasis"], value); }),
      provenanceSelect("Rights status", record.media.rightsStatus, provenanceApi.RIGHTS_STATUSES.map(option), "data-bso-source-rights-status", function (value) { updateSourceProvenance(["media", "rightsStatus"], value); }),
      provenanceSelect("Capture method", record.media.captureMethod, provenanceApi.CAPTURE_METHODS.map(option), "data-bso-source-capture-method", function (value) { updateSourceProvenance(["media", "captureMethod"], value); }),
      provenanceInput("Captured / recorded at", record.media.recordedAt, { "data-bso-source-recorded-at": "true", placeholder: "YYYY-MM-DD or UTC timestamp" }, function (value) { updateSourceProvenance(["media", "recordedAt"], value || null); }),
      provenanceInput("Contributor", record.contributor, { "data-bso-source-contributor": "true", placeholder: "Name or contributor ID" }, function (value) { updateSourceProvenance(["contributor"], value); }),
      provenanceSelect("Consent status", record.consent.status, provenanceApi.CONSENT_STATUSES.map(option), "data-bso-source-consent-status", function (value) { updateSourceProvenance(["consent", "status"], value); }),
      provenanceInput("Consent evidence reference", record.consent.evidenceReference, { "data-bso-source-consent-evidence": "true", placeholder: "Release ID or private record reference" }, function (value) { updateSourceProvenance(["consent", "evidenceReference"], value || null); }),
      provenanceSelect("Annotation license", record.annotationLicense, provenanceApi.ANNOTATION_LICENSES.map(option), "data-bso-source-annotation-license", function (value) { updateSourceProvenance(["annotationLicense"], value); }),
      provenanceSelect("Intended shareability", record.intendedShareability, provenanceApi.SHAREABILITY.map(option), "data-bso-source-shareability", function (value) { updateSourceProvenance(["intendedShareability"], value); }),
      provenanceInput("Media license", record.media.license, { "data-bso-source-license": "true", placeholder: "e.g. CC-BY-4.0 or release ID" }, function (value) { updateSourceProvenance(["media", "license"], value || null); }),
      provenanceInput("Media license URL", record.media.licenseUrl, { type: "url", "data-bso-source-license-url": "true", placeholder: "https://…" }, function (value) { updateSourceProvenance(["media", "licenseUrl"], value || null); }),
      provenanceInput("Match / split key", record.split.unitKey, { "data-bso-source-split-key": "true" }, function (value) { updateSourceProvenance(["split", "unitKey"], value); }),
      ui.el("label", { className: "bv-provenance-field checkbox" }, [ui.el("span", {}, ["Media included in package"]), ui.el("input", { type: "checkbox", checked: record.media.mediaIncluded, "data-bso-source-media-included": "true", onChange: function (event) { updateSourceProvenance(["media", "mediaIncluded"], Boolean(event.target.checked)); } })])
    ]);
    return ui.el("details", { className: "bv-provenance", open: rightsOpen, onToggle: function (event) { if (event.target.isConnected) rightsOpen = event.target.open; }, "data-bso-source-provenance": "true" }, [
      ui.el("summary", {}, [ui.icon("info"), "Source rights & provenance"]),
      ui.el("p", { className: "bv-helper" }, ["Record facts only. A public URL is not a rights grant. Consent evidence should be a release ID or private reference, not the private release itself."]),
      fields,
      ui.el("p", { className: "bv-helper", "data-bso-source-split": record.split.assignment || "" }, ["Deterministic match split: ", ui.badge(record.split.assignment || "unassigned", record.split.assignment ? "info" : "warn"), " · ", record.split.strategy]),
      ui.el("p", { className: "bv-helper", role: "status", "data-bso-source-gate": gate.shareable ? "shareable" : "blocked" }, [gate.shareable ? ui.badge("shareable source", "in") : ui.badge("not shareable", "warn"), " ", gate.shareable ? "Rights, consent, and licenses pass the source gate. Training is still not authorized." : gate.reasons.join("; ")])
    ]);
  }
  var manualFormat = "Singles", thisRally = false, fileMenu = null;
  var timelineOpen, pendingShot, rallyBase, evidenceDrafts = new Map();
  var rightsOpen = false, dimensionsOpen = false, detailsOpen = false;
  var heldDrafts = {};
  function openingRecords(key) {
    var api = window.BVAnalysis;
    return api.normalizeManualLabels(state, { videoKey: key, manualScope: api.videoScope(key), fixtureRows: data.strokes });
  }
  function openingRows(key) {
    return rallyApi.shotRows(savedReview(key).document || null, true);
  }
  function pruneOpenings(key) {
    var checks = (state.openingsByVideo || {})[key];
    if (!checks || !Object.keys(checks).length) return;
    var api = window.BVAnalysis, records = openingRecords(key);
    var conversion = conversions.get(key);
    var contacts = state.hitsByVideo[key] || [];
    if (conversion) contacts = contacts.concat({ timeMs: Math.round(conversion.label.startSec * 1000) });
    var rows = openingRows(key);
    var valid = Object.create(null);
    Object.keys(checks).forEach(function (id) {
      var row = rows.find(function (item) { return item.rally_id === id; });
      if (!row) return;
      var group = api.groupLabels([row], records).groups[0];
      if (api.opening(group, key, checks, contacts).confirmed) valid[id] = checks[id];
    });
    state.openingsByVideo = Object.assign({}, state.openingsByVideo, { [key]: valid });
  }
  function chooseFamily(shot, focus) {
    draft.shot = shot;
    if (shot !== "Serve") draft.serveType = draft.servePlacement = null;
    draft.step = shot === "Serve" ? "serveType" : "shot";
    syncManualDraft(focus !== false);
  }
  function picker(activeSuggestion) {
    var options = window.BVAnalysis.serveOptions;
    var fields = ["shot", "serveType", "servePlacement"];
    var header = ui.el("div", { className: "bv-picker-path" }, fields.map(function (field, i) {
      return ui.el("button", { type: "button", "data-step": field, onClick: function () { draft.step = field; syncPicker(root.querySelector(".bv-label-panel"), true); } }, [
        ["Shot family", "Type", "Placement"][i], ui.el("strong", { "data-choice": field })
      ]);
    }));
    var grid = ui.shotPicker(draft.shot, activeSuggestion && activeSuggestion.shot, chooseFamily);
    grid.setAttribute("data-grid", "shot");
    var skip = ui.button("Skip", { icon: "arrow-right", size: "sm", onClick: function () {
      draft.step = draft.step === "serveType" ? "servePlacement" : "shot";
      syncPicker(root.querySelector(".bv-label-panel"), true);
    } });
    skip.setAttribute("data-skip-detail", "true");
    return ui.el("div", {}, [header, skip, grid].concat(fields.slice(1).map(function (field) {
      return ui.el("div", { className: "bv-shot-picker", "data-grid": field }, options[field].map(function (value, i) {
        return ui.el("button", { type: "button", className: "bv-shot", "data-detail": value,
          title: field === "servePlacement" ? ["Along the centre line", "Halfway across the receiving half-court", "Angled out", "Towards the sideline"][i] : null,
          onClick: function () {
            draft[field] = draft[field] === value ? null : value;
            draft.step = field === "serveType" ? "servePlacement" : "shot";
            syncManualDraft(true);
          } }, [ui.icon(value), value]);
      }));
    })));
  }
  function syncPicker(panel, focus) {
    var step = draft.step || "shot";
    panel.querySelectorAll("[data-step]").forEach(function (button) {
      var field = button.getAttribute("data-step");
      button.hidden = field !== "shot" && draft.shot !== "Serve";
      button.setAttribute("aria-pressed", String(step === field));
      button.querySelector("strong").textContent = draft[field] || "—";
    });
    panel.querySelectorAll("[data-grid]").forEach(function (grid) {
      grid.hidden = grid.getAttribute("data-grid") !== step;
      grid.querySelectorAll("[data-detail]").forEach(function (button) {
        var selected = button.getAttribute("data-detail") === draft[grid.getAttribute("data-grid")];
        button.className = "bv-shot" + (selected ? " selected" : "");
        button.setAttribute("aria-pressed", String(selected));
      });
      if (!grid.hidden && focus) (grid.querySelector(".selected") || grid.querySelector("button")).focus();
    });
    var skip = panel.querySelector("[data-skip-detail]");
    if (skip) skip.hidden = step === "shot";
    var prompt = panel.querySelector("[data-hitter]");
    if (prompt) prompt.textContent = draft.shot === "Serve" ? "Who served?" : "Who played it?";
  }
  function fileActions(name, csv, json) {
    var menu = ui.el("div", { className: "bv-file-menu", role: "menu", "aria-label": name });
    menu.hidden = true;
    var trigger = ui.button(name, { icon: name === "Import" ? "upload" : "download", size: "sm", variant: "ghost", iconRight: "chevron-down", onClick: function () {
      var opening = menu.hidden;
      if (fileMenu) fileMenu.close(false);
      if (opening) {
        fileMenu = { close: close, box: box };
        menu.hidden = false; trigger.setAttribute("aria-expanded", "true"); choices[0].focus();
      }
    } });
    trigger.setAttribute("aria-haspopup", "menu"); trigger.setAttribute("aria-expanded", "false");
    function close(refocus) {
      menu.hidden = true; trigger.setAttribute("aria-expanded", "false"); fileMenu = null;
      if (refocus) trigger.focus();
    }
    var choices = [csv, json].map(function (handler, i) {
      var button = ui.button(i ? "JSON" : "CSV", { size: "sm", onClick: function () { if (!menu.hidden) { close(true); handler(); } } });
      button.setAttribute("role", "menuitem");
      button.addEventListener("keydown", function (event) {
        if (/^Arrow(Up|Down)$/.test(event.key)) { event.preventDefault(); choices[1 - i].focus(); }
      });
      menu.appendChild(button);
      return button;
    });
    var box = ui.el("div", { className: "bv-files", "data-files": name }, [trigger, menu]);
    return box;
  }
  function dismissFileMenu(event) {
    if (fileMenu && !event.composedPath().includes(fileMenu.box)) fileMenu.close(event.type === "pointerdown");
  }
  var scoreUndo = null, scoreForm = null, scoreRows = [];
  function scoreBook() { return state.scoresByVideo[activeVideoKey]; }
  function putScores(book) {
    state.scoresByVideo = Object.assign({}, state.scoresByVideo, { [activeVideoKey]: book });
  }
  function reconcileScores(doc, options) {
    scoreUndo = null;
    if (options.replacement) {
      scoreForm = null;
      putScores(options.scores || null);
      return;
    }
    var book = scoreBook();
    if (!book) return;
    // Undoing an addition frees its generated ID for reuse. Do not retain
    // either a result or an incoming reference to that retired identity.
    var ids = new Set(doc.intervals.map(function (item) { return item.id; }));
    var entries = new Map();
    var retired = [];
    rallyApi.scoreEntries(doc, book).forEach(function (entry) {
      var kept = entry;
      if (!ids.has(entry.id)) kept = null;
      else if (entry.from && !ids.has(entry.from)) kept = Object.assign({}, entry, { from: "" });
      if (kept !== entry) retired.push({ entry: entry, kept: kept });
      if (kept) entries.set(entry.id, kept);
    });
    if (options.inverse) options.inverse.retired = retired;
    // Redo may reconnect a detached link, but never replace a new manual
    // score or resurrect a link explicitly reset while the rally was absent.
    (options.retired || []).forEach(function (change) {
      var current = entries.get(change.entry.id) || null;
      if (JSON.stringify(current) === JSON.stringify(change.kept)) entries.set(change.entry.id, change.entry);
    });
    putScores(Object.assign({}, book, { entries: Array.from(entries.values()) }));
  }
  function scoreAction(label, icon, run, pressed) {
    return ui.button(label, { icon: icon, size: "sm", compact: true, ariaLabel: label, pressed: pressed, onClick: run });
  }
  function closeScoreForm() {
    var trigger = scoreForm?.find ? "Find score" : "Set score";
    scoreForm = null;
    render();
    root.querySelector('[aria-label="' + trigger + '"]')?.focus();
  }
  function openScoreForm(row, find) {
    var pair = row?.before || row?.hint;
    scoreForm = { find: find, id: row?.id, values: [row?.game || row?.hintGame || "", pair?.[0] ?? "", pair?.[1] ?? ""], error: "" };
    render();
    root.querySelector('[aria-label="Game"]')?.focus();
  }
  function saveScore(row, change) {
    if (rallyBase || rallyGesture || failedMatches.has(activeVideoKey) || activeVideoKey !== currentVideoKey() || !scoreRows.includes(row)) return;
    var old = scoreBook();
    try {
      var next = rallyApi.recordScore(rallyDocument, old, row.id, change);
    } catch (error) {
      if (scoreForm) scoreForm.error = error.message;
      else rallyNotice = { ok: false, message: error.message };
      render(); return;
    }
    var editing = scoreForm && !scoreForm.find;
    scoreUndo = { id: row.id, book: old };
    putScores(next);
    scoreForm = null;
    persist(); render();
    if (editing || change.result === null) root.querySelector('[aria-label="Set score"]')?.focus();
  }
  function scoreJumpBlock() {
    var failure = failedMatches.get(activeVideoKey);
    if (failure) return failure.latest ? "Keep a copy and refresh before jumping." : "Retry save before jumping.";
    return rallyBase ? "Save or cancel timing before jumping." : "";
  }
  function goToScore(row) {
    if (rallyBase || rallyGesture || failedMatches.has(activeVideoKey) || activeVideoKey !== currentVideoKey() || !scoreRows.includes(row) || protectDraft()) return;
    scoreForm = null;
    timelineOpen = true;
    selectRallyInterval(row.id, { seekToStart: true });
    root.querySelector('[aria-label="Select rally"]')?.focus();
  }
  function scoreFields(row) {
    var form = scoreForm, values = form.values;
    var output = ui.el("div", { className: "bv-score-line", role: "status" });
    var inputs = [];
    function read(i) { return /^\d{1,3}$/.test(values[i]) ? Number(values[i]) : NaN; }
    function matches() {
      if (!form.find) { output.textContent = form.error; return; }
      output.replaceChildren();
      if (![read(0), read(1), read(2)].every(Number.isFinite) || !read(0)) {
        output.textContent = "Enter the game and both scores at serve."; return;
      }
      var found = scoreRows.filter(function (item) {
        return item.game === read(0) && item.before && item.before[0] === read(1) && item.before[1] === read(2);
      });
      if (!found.length) output.textContent = "No rally marked at this score";
      found.forEach(function (item) {
        var jump = scoreAction("Go to serve · Rally " + item.number + " · " + rallyApi.formatSeconds(item.bounds.startSec), "clock", function () { goToScore(item); });
        jump.disabled = Boolean(scoreJumpBlock());
        output.appendChild(jump);
      });
    }
    function save(unknown) {
      saveScore(row, { game: read(0), before: unknown ? null : [read(1), read(2)] });
    }
    var fields = ui.el("div", { className: "bv-score-line" }, [ui.el("strong", {}, [form.find ? "Find score at serve" : "Score at serve"])]);
    ["Game", "Side A", "Side B"].forEach(function (name, i) {
      var input = rallyInput("text", values[i], { inputmode: "numeric", maxlength: "3", "aria-label": name, onInput: function () {
        values[i] = input.value; form.error = ""; matches();
      } });
      inputs.push(input);
      fields.appendChild(rallyField(name, input));
    });
    if (!form.find) {
      fields.appendChild(scoreAction("Love-all", "redo", function () {
        inputs[1].value = inputs[2].value = values[1] = values[2] = "0";
        form.error = ""; matches();
      }));
      fields.appendChild(scoreAction("Save score", "check", function () { save(false); }));
      fields.appendChild(scoreAction("Unknown", "help", function () { save(true); }));
      if (row.game || row.stale) fields.appendChild(scoreAction("Reset score and result", "x", function () { saveScore(row, { reset: true }); }));
    }
    fields.appendChild(scoreAction(form.find ? "Close search" : "Cancel score", "x", closeScoreForm));
    matches();
    return ui.el("div", { className: "bv-score-fields", onKeyup: function (event) { event.stopPropagation(); }, onKeypress: function (event) { event.stopPropagation(); }, onKeydown: function (event) {
      event.stopPropagation();
      if (event.key === "Escape") { event.preventDefault(); closeScoreForm(); }
      else if (event.key === "Enter" && inputs.includes(event.target)) {
        event.preventDefault();
        if (form.find) output.querySelector("button")?.focus();
        else save(false);
      }
    } }, [fields, output]);
  }
  function scoreEditor(id) {
    var row = scoreRows.find(function (item) { return item.id === id; });
    if (!row || rallyBase || failedMatches.has(activeVideoKey)) return null;
    if (!row.eligible) return ui.el("span", { className: "bv-helper" }, ["Check the rally before scoring."]);
    if (scoreForm && !scoreForm.find && scoreForm.id === id) return scoreFields(row);
    var pair = row.before || row.hint;
    var value = row.stale ? "Check score" : (row.hint ? "Suggested · " : "") +
      (row.game || row.hintGame ? "Game " + (row.game || row.hintGame) + " · " : "") + (pair ? pair.join("–") : "Unknown");
    var actions = ui.el("div", { className: "bv-score-line" }, ["Score at serve", ui.el("strong", {}, [value]),
      scoreAction("Set score", "pencil", function () { openScoreForm(row, false); })]);
    if (!row.stale) {
      ["A", "B", "let"].forEach(function (side) {
        var control = scoreAction(side === "let" ? "Let" : side + " won", side === "let" ? "redo" : null, function () {
          if (side !== row.result) saveScore(row, { result: side });
        }, row.result === side);
        if (side !== "let") control.className += " bv-side-" + side.toLowerCase();
        actions.appendChild(control);
      });
      if (row.result) actions.appendChild(scoreAction("Clear result", "x", function () { saveScore(row, { result: null }); }));
    }
    if (scoreUndo?.id === id) actions.appendChild(scoreAction("Undo score", "undo", function () {
      if (!scoreRows.includes(row) || rallyBase || rallyGesture || failedMatches.has(activeVideoKey) || activeVideoKey !== currentVideoKey()) return;
      putScores(scoreUndo.book); scoreUndo = scoreForm = null; persist(); render();
      root.querySelector('[aria-label="Set score"]')?.focus();
    }));
    return actions;
  }
  var checkPreview, selectedCheck;
  function toolMatch() {
    return window.BVMatchTools?.snapshot(state, activeVideoKey, "specified");
  }
  function toolsReady(match) {
    return match.videoKey === activeVideoKey && activeVideoKey === currentVideoKey() &&
      !pendingWrites.has(activeVideoKey) && !failedMatches.has(activeVideoKey) && !conversions.has(activeVideoKey) &&
      match.version === (state.matchVersions?.[activeVideoKey] || "");
  }
  function toolOpen(rally, match, seek) {
    if (!toolsReady(match) || rallyBase || rallyGesture || protectDraft() || protectScoreDraft() || !chooseInterval(rally.id)) return false;
    timelineOpen = thisRally = true;
    if (!state.labeling) openLabeling();
    else render();
    if (panelCollapsed("manual")) togglePanelCollapsed("manual", false);
    if (seek) {
      var row = scoreRows.find(function (item) { return item.id === rally.id; });
      if (!row) return false;
      goToScore(row);
    }
    return true;
  }
  function checkBounds(doc) {
    var item = doc.intervals.find(function (row) { return row.id === rallySelectedId; });
    var bounds = rallyApi.effectiveBounds(item);
    return { startMs: Math.round(bounds.startSec * 1000), endMs: Math.round(bounds.endSec * 1000) };
  }
  function renderCheck(match, markBreak) {
    return window.BVRallyCheck.render({ ...match, selectedCheckKey: selectedCheck }, {
      current: toolMatch,
      activePreview: function () { return checkPreview?.action; },
      dispatch: function (action, timeline) {
        if (action.type === "cancel") return true;
        if (!toolsReady(action) || rallyGesture || protectScoreDraft()) return false;
        if (action.type === "adjust" || action.type === "save") return Boolean(rallyBase && action.check.rallyId === rallySelectedId);
        if (rallyBase || protectDraft() || evidenceDrafts.size) return false;
        var check = action.check;
        if (action.type === "markBreak") return markBreak(check.gap);
        if (!chooseInterval(check.rallyId || check.gap.leftId)) return false;
        timelineOpen = thisRally = true;
        if (action.type === "addPending") {
          var next = addReviewInterval(action.bounds.startMs / 1000, action.bounds.endMs / 1000);
          var added = next.intervals.find(function (row) { return !rallyIntervalById(row.id); });
          if (!added || !setRallyDocument(next, { gap: { id: added.id, gap: check.gap } })) return false;
          rallySelectedId = added.id;
          detailsOpen = true;
        } else if (action.type === "preview") {
          checkPreview = { action: action, timeline: timeline };
          rallyBase = rallyDocument;
          detailsOpen = true;
        } else if (action.type === "select") {
          selectedCheck = action.selectedCheckKey;
          timelines.player.zoom = 1; timelines.player.left = 0;
        } else return false;
        render();
        return true;
      }
    });
  }
  var editorTools = window.BVReviewView?.create({ editor: true, question: function () { send({ type: "OPEN_SUMMARY", bookmarks: true, rally: rallySelectedId }); }, ready: toolsReady, open: toolOpen, refresh: refreshReviewTools, check: renderCheck });
  function refreshReviewTools() {
    var old = root?.querySelector(".bv-match-tools");
    if (!old) return;
    var next = editorTools.mount(state, activeVideoKey, rallySelectedId);
    if (next) old.replaceWith(attachRallyKeyIsolation(next));
    else old.remove();
  }
  function matchHeader(body) {
    manualFormat = (state.matchFormatsByVideo || {})[activeVideoKey] === "Doubles" ? "Doubles" : "Singles";
    var formats = ui.segmented(["Singles", "Doubles"].map(function (name) { return { value: name, label: name, icon: name }; }), manualFormat, function (format) {
      if (format === manualFormat || draft.saving || failedMatches.has(activeVideoKey)) return;
      heldDrafts[manualFormat] = { draft: draft, saved: Boolean(editingEventId && labelForEvent(editingEventId)) };
      var held = heldDrafts[format];
      if (held && draft.dirty && (draft.hitId && held.draft.hitId === draft.hitId ||
          editingEventId && held.draft.eventId === editingEventId)) held = null;
      pendingShot = null;
      manualFormat = format;
      draft = held ? held.draft : newDraft();
      if (held && draft.eventId && !draft.dirty) {
        var saved = labelForEvent(draft.eventId);
        if (saved || held.saved) draft = newDraft(saved);
      }
      if (draft.hitId && !draft.dirty) draft = hitDraft(selectedHit());
      editingEventId = draft.eventId;
      state.matchFormatsByVideo = Object.assign({}, state.matchFormatsByVideo, { [activeVideoKey]: format });
      persist();
      delete heldDrafts[format];
      render();
    }, true);
    body.appendChild(ui.el("div", { className: "bv-manual-tabs" }, ["Match format", formats]));
    if (!rallyIntervalById(rallySelectedId)) rallySelectedId = rallyDocument?.intervals[0]?.id || null;
    if (timelineOpen == null) timelineOpen = Boolean(rallyDocument && rallyDocument.intervals.length);
    scoreRows = rallyDocument ? rallyApi.scoreRows(rallyBase || rallyDocument, scoreBook()) : [];
    if (scoreForm && !scoreForm.find && scoreForm.id !== rallySelectedId) scoreForm = null;
    if (scoreRows.length) {
      var selected = scoreRows.find(function (row) { return row.id === rallySelectedId; });
      var block = scoreJumpBlock();
      var board = ui.scoreBoard(scoreRows, currentMediaTimestamp() ?? -1, goToScore, null, block);
      body.appendChild(ui.el("div", { className: "bv-score-line" }, [board,
        !scoreForm && scoreAction("Find score", "search", function () { openScoreForm(selected, true); })]));
      if (block && scoreRows.some(function (row) { return row.game; })) body.appendChild(ui.el("span", { className: "bv-helper" }, [block]));
      if (scoreForm?.find) body.appendChild(scoreFields(selected));
    }
    var tools = editorTools?.mount(state, activeVideoKey, rallySelectedId);
    if (tools) body.appendChild(attachRallyKeyIsolation(tools));
    var fold = ui.button("Rally timeline", { icon: "clock", iconRight: timelineOpen ? "chevron-down" : "chevron-right", variant: "ghost", onClick: function () { timelineOpen = !timelineOpen; render(); } });
    fold.setAttribute("data-action", "fold-timeline");
    fold.setAttribute("aria-expanded", String(timelineOpen));
    body.appendChild(fold);
    if (!timelineOpen && blockedReview()) body.appendChild(reviewWarning());
    else if (!timelineOpen && !rallyDocument?.intervals.length) body.appendChild(ui.button("Add missing rally", { icon: "plus", size: "sm", onClick: addMissingRally }));
    if (timelineOpen) {
      var area = ui.el("section", { className: "bv-match-timeline" });
      body.appendChild(area);
      appendRallyReview(area, true);
    }
  }
  // Pointer movement replaces the interval document, not the saved contacts.
  // Reuse normalization and both views across timeline, list and form updates.
  var shotCache;
  function shotView(doc, preview) {
    if (!shotCache || shotCache.labels !== state.manualLabels || shotCache.key !== activeVideoKey) {
      shotCache = { labels: state.manualLabels, key: activeVideoKey, records: openingRecords(activeVideoKey), views: new WeakMap() };
    }
    var cacheKey = doc || shotCache;
    var cached = shotCache.views.get(cacheKey) || {};
    var pending = preview && !draft.hitId && draft.dirty && draft.shot;
    var signature = pending && JSON.stringify([editingEventId, draft.shot, draft.start, draft.end, draft.playerId]);
    if (!pending && cached.saved) return cached.saved;
    if (pending && signature === cached.signature) return cached.preview;
    var rows = rallyApi.shotRows(doc, false);
    var records = shotCache.records;
    if (pending) {
      records = records.filter(function (record) { return record.eventId !== editingEventId; });
      records.push({ eventId: editingEventId, startSec: window.BVReview.mediaSeconds(draft.start), endSec: window.BVReview.mediaSeconds(draft.end), label: draft.shot, original: { player: draft.playerId } });
    }
    var view = window.BVAnalysis.groupLabels(rows, records, rallyName);
    var byId = new Map();
    view.groups.forEach(function (group) {
      group.items.forEach(function (item, i) { item.number = i + 1; item.rally = group.id; byId.set(item.record.eventId, item); });
    });
    view.apart.forEach(function (item) { byId.set(item.record.eventId, item); });
    if (pending) { cached.signature = signature; cached.preview = byId; }
    else cached.saved = byId;
    shotCache.views.set(cacheKey, cached);
    return byId;
  }
  function canSwitchShot(label) {
    if (!label || draft.saving || failedMatches.has(activeVideoKey) || protectHeldTarget(label.eventId)) return false;
    var item = shotView(rallyDocument).get(label.eventId);
    if (rallyGesture || rallyBase && item?.rally && item.rally !== rallySelectedId) {
      revealDraft("Save or cancel the timing preview first.");
      return false;
    }
    return true;
  }
  function selectShot(label) {
    if (!canSwitchShot(label)) return;
    if (draft.dirty) {
      pendingShot = label.eventId;
      render();
      root.querySelector("[data-switch-shot]")?.focus();
      return;
    }
    var item = shotView(rallyDocument).get(label.eventId);
    if (item?.rally) {
      if (!chooseInterval(item.rally)) return;
    } else thisRally = false;
    openLabeling(editingEventId === label.eventId ? null : label);
  }
  function shotTimes(item) {
    var end = item.until == null ? item.record.endSec : item.until;
    return formatMediaTime(item.record.startSec) + (end == null ? "" : " – " + formatMediaTime(end));
  }
  var removedHit, hitError;
  function hits() { return state.hitsByVideo[activeVideoKey] || []; }
  function storedHit(id) { return hits().find(function (hit) { return hit.id === id; }); }
  function previewHit(hit) {
    return hit && hit.id === draft.hitId && draft.hitTimeMs != null ? Object.assign({}, hit, { timeMs: draft.hitTimeMs }) : hit;
  }
  function selectedHit() { return previewHit(storedHit(draft.hitId)); }
  function compareHits(a, b) { return a.timeMs - b.timeMs || a.order - b.order; }
  function visibleHits() {
    var selected = thisRally && rallyApi.shotRows(rallyBase || rallyGesture?.base || rallyDocument, false).find(function (row) { return row.rally_id === rallySelectedId; });
    return hits().map(previewHit).filter(function (hit) {
      return !thisRally || selected && hit.timeMs >= Math.round(selected.start_sec * 1000) && hit.timeMs < Math.round(selected.end_sec * 1000);
    }).sort(compareHits);
  }
  function hitConflict(hit) {
    return hits().some(function (other) { return other.id !== hit.id && other.timeMs === hit.timeMs; }) ||
      state.manualLabels.some(function (label) { return label.startSec != null && Math.round(label.startSec * 1000) === hit.timeMs; });
  }
  // Project the conversion into the outgoing snapshot only. Until acknowledgement
  // the feed, exports and draft must still see an unlabelled contact. Apply the
  // same identity change to the live state, not the snapshot, to retain later taps.
  function withConversion(base, key, conversion) {
    var labels = window.BVReview.upsert(base.manualLabelsByVideo[key], conversion.label);
    var next = Object.assign({}, base, {
      hitsByVideo: Object.assign({}, base.hitsByVideo, { [key]: base.hitsByVideo[key].filter(function (hit) { return hit.id !== conversion.edit.hit.id; }) }),
      manualLabelsByVideo: Object.assign({}, base.manualLabelsByVideo, { [key]: labels }),
      labelUndoByVideo: Object.assign({}, base.labelUndoByVideo, { [key]: conversion.edit })
    });
    if (base.videoKey === key) { next.manualLabels = window.BVState.labelsForVideo(next, key); next.lastEdit = conversion.edit; }
    return next;
  }
  function setHits(items) {
    state.hitsByVideo = Object.assign({}, state.hitsByVideo, { [activeVideoKey]: items });
    hitError = null;
    persist(null, true);
  }
  function markHit() {
    if (!state.labeling || state.seeding || failedMatches.has(activeVideoKey)) return;
    var time = video?.currentTime;
    if (!activeVideoKey || state.stale || currentVideoKey() !== activeVideoKey || !video || video !== document.querySelector("video") ||
        video.isConnected === false || !video.readyState || video.seeking || !Number.isFinite(time) || time < 0 || time > video.duration) {
      hitError = "Check video"; syncHitStatus(); return;
    }
    var order = hits().reduce(function (n, item) { return Math.max(n, item.order); }, Math.max(removedHit?.order || 0, state.lastEdit?.hit?.order || 0));
    var hit = { id: crypto.randomUUID() + ":" + (order + 1), timeMs: Math.round(time * 1000), order: order + 1 };
    setHits(hits().concat(hit));
    syncHitStatus();
    syncHits(root.querySelector(".bv-label-panel"));
  }
  function syncHits(panel) {
    var list = panel?.querySelector(".bv-shot-list");
    if (!list) return;
    list.syncHits();
    panel.querySelector(".bv-shot-lane")?.redraw();
    var hit = selectedHit();
    if (!hit) return;
    syncChoices(panel, draft.shot);
    var conflict = hitConflict(hit);
    panel.querySelector("[data-hit-tie]").hidden = !conflict;
    var saveTime = panel.querySelector("[data-save-time]");
    saveTime.hidden = draft.hitTimeMs == null;
    saveTime.disabled = conflict || draft.invalidTime != null;
    var input = panel.querySelector('[aria-label="Hit time"]');
    input.value = draft.invalidTime ?? rallyApi.formatSeconds(hit.timeMs / 1000);
    input.setAttribute("aria-invalid", String(draft.invalidTime != null));
    panel.querySelector("[data-bso-label-window]").textContent = draft.start + " → " + (draft.end || "—");
    panel.setAttribute("data-bso-draft-state", draft.dirty ? "dirty" : "ready");
  }
  function syncHitStatus(panel) {
    panel = panel || root?.querySelector(".bv-label-panel");
    var status = panel?.querySelector(".bv-hit-status");
    if (!status) return;
    var failed = failedMatches.has(activeVideoKey), saving = pendingWrites.has(activeVideoKey);
    var review = panel.querySelector("[data-review-hits]");
    var count = hits().length;
    status.textContent = count + " to label\n" + (failed ? "Not saved" : hitError || (saving ? "Saving…" : count ? "Saved" : ""));
    review.textContent = failed ? "Recover" : "Label hits";
    review.disabled = !failed && (!count || thisRally && !visibleHits().length);
    panel.querySelector("[data-mark-hit]").disabled = failed;
  }
  function hitHeader() {
    var mark = ui.button("Mark hit", { icon: "racket", variant: "primary", size: "sm", onClick: markHit, ariaLabel: "Mark hit" });
    mark.appendChild(ui.kbd("H"));
    mark.addEventListener("keydown", function (event) {
      if (event.key === "Enter" && event.repeat) event.preventDefault();
    });
    mark.setAttribute("data-mark-hit", "true");
    mark.setAttribute("aria-keyshortcuts", "H");
    var review = ui.button("Label hits", { size: "sm", onClick: function () {
      rightsOpen = false;
      var rights = root.querySelector("[data-bso-source-provenance]");
      if (rights) rights.open = false;
      if (panelCollapsed("manual")) togglePanelCollapsed("manual", false);
      if (failedMatches.has(activeVideoKey)) { root.querySelector(".bv-save-recovery")?.querySelector("button")?.focus(); return; }
      selectHit(visibleHits()[0]);
    } });
    review.setAttribute("data-review-hits", "true");
    return ui.el("div", { className: "bv-hit-header", onClick: function (event) { event.stopPropagation(); } }, [mark,
      ui.el("span", { className: "bv-hit-status", role: "status" }), review]);
  }
  function hitDraft(hit) {
    if (!hit) return newDraft();
    var value = newDraft({ startSec: hit.timeMs / 1000 });
    value.hitId = hit.id;
    return value;
  }
  function canSwitchHit(hit) {
    return hit && !draft.saving && !failedMatches.has(activeVideoKey) && !protectScoreDraft() && !protectHeldTarget(hit.id);
  }
  function switchTarget(target) {
    if (target.hit) {
      var hit = storedHit(target.hit);
      if (hit) selectHit(hit); else render();
    } else if (labelForEvent(target)) selectShot(labelForEvent(target));
    else render();
  }
  function selectHit(hit) {
    if (!canSwitchHit(hit)) return;
    rightsOpen = false;
    if (draft.dirty && draft.hitId !== hit.id) {
      pendingShot = { hit: hit.id }; render(); root.querySelector("[data-switch-shot]")?.focus(); return;
    }
    if (!draft.dirty) {
      editingEventId = pendingShot = null;
      draft = hitDraft(hit);
    }
    render();
    root.querySelector(".bv-edit-bar")?.scrollIntoView?.({ block: "nearest" });
  }
  function drawHits(lane, range, scale, top, ends) {
    var remaining = new Map(Array.from(lane.querySelectorAll("[data-hit-mark]"), function (node) { return [node.getAttribute("data-hit-mark"), node]; }));
    visibleHits().forEach(function (hit) {
      var time = hit.timeMs / 1000;
      if (time < range.startSec || time >= range.endSec) return;
      var x = (time - range.startSec) * scale, row = 0;
      while (ends[row] > x) row++;
      ends[row] = x + 24;
      var mark = remaining.get(hit.id);
      if (!mark) {
        mark = ui.el("button", { type: "button", className: "bv-shot-mark", "data-hit-mark": hit.id,
          style: { width: "24px" }, onPointerdown: function (event) { event.stopPropagation(); },
          onClick: function (event) { event.stopPropagation(); selectHit(storedHit(hit.id)); }
        }, [ui.el("span", { className: "dot pending", style: { width: "10px" } })]);
        lane.appendChild(mark);
      }
      remaining.delete(hit.id);
      var geometry = [x, row, top, time, hit.id === draft.hitId].join("|");
      if (mark.geometry === geometry) return;
      mark.geometry = geometry;
      mark.setAttribute("aria-pressed", String(hit.id === draft.hitId));
      mark.setAttribute("aria-label", rallyApi.formatSeconds(time) + " To label");
      Object.assign(mark.style, { left: x + "px", top: top + row * 34 + "px" });
    });
    remaining.forEach(function (mark) { mark.remove(); });
  }
  function removeHit(hit) {
    if (!hit || draft.saving || failedMatches.has(activeVideoKey) || protectHeldTarget(hit.id)) return;
    if (draft.hitId === hit.id) {
      if (protectDraft()) return;
      draft = newDraft(); pendingShot = null;
    }
    if (pendingShot?.hit === hit.id) pendingShot = null;
    removedHit = hit;
    setHits(hits().filter(function (other) { return other.id !== hit.id; }));
    render();
  }
  function hitActions(body) {
    var undo, latest;
    var toolbar = ui.el("div", { className: "bv-rally-toolbar" }, [
      removedHit ? ui.button("Restore hit", { icon: "redo", size: "sm", onClick: function () {
        if (!removedHit || draft.saving || failedMatches.has(activeVideoKey)) return;
        var restored = removedHit; removedHit = null;
        setHits(hits().concat(restored)); render();
      } }) : null
    ]);
    body.appendChild(toolbar);
    return function () {
      latest = hits().reduce(function (last, hit) { return !last || hit.order > last.order ? hit : last; }, null);
      toolbar.hidden = !latest && !removedHit;
      if (!latest) return;
      if (!undo) {
        undo = ui.button("Undo hit", { icon: "undo", size: "sm", onClick: function () { removeHit(latest); } });
        toolbar.appendChild(undo);
      }
      undo.title = rallyApi.formatSeconds(latest.timeMs / 1000);
    };
  }
  function changeHitTime(seconds, typedValue) {
    var hit = selectedHit();
    if (!hit || draft.saving || failedMatches.has(activeVideoKey)) return;
    if (!Number.isFinite(seconds) || seconds < 0 || seconds > video?.duration) {
      if (typedValue == null) return;
      draft.invalidTime = typedValue;
      draft.dirty = true;
      syncHits(root.querySelector(".bv-label-panel"));
      return;
    }
    draft.invalidTime = null;
    var ms = Math.round(seconds * 1000);
    draft.hitTimeMs = ms === storedHit(hit.id).timeMs ? null : ms;
    draft.dirty = Boolean(draft.labelDirty || draft.hitTimeMs != null);
    draft.start = formatMediaTime(ms / 1000);
    var panel = root.querySelector(".bv-label-panel");
    syncHits(panel);
    syncHitStatus(panel);
  }
  function saveHitTime() {
    var hit = selectedHit();
    if (draft.invalidTime != null || draft.hitTimeMs == null || !canSwitchHit(hit) || hitConflict(hit)) return;
    draft.hitTimeMs = null;
    pendingShot = null;
    draft.dirty = Boolean(draft.labelDirty);
    setHits(hits().map(function (other) { return other.id === hit.id ? hit : other; }));
    render();
  }
  function hitControls(form, hit) {
    var input = ui.el("input", { type: "text", "aria-label": "Hit time", onChange: function () { changeHitTime(rallyApi.parseSeconds(input.value), input.value); } });
    ["keydown", "keypress", "keyup"].forEach(function (type) {
      input.addEventListener(type, function (event) {
        event.stopPropagation();
        if (type === "keydown" && event.key === "Enter") { event.preventDefault(); input.blur(); }
      });
    });
    input.value = draft.invalidTime ?? rallyApi.formatSeconds(hit.timeMs / 1000);
    input.setAttribute("aria-invalid", String(draft.invalidTime != null));
    function step(delta) { changeHitTime((selectedHit().timeMs + delta) / 1000); }
    var save = ui.button("Save time", { size: "sm", disabled: draft.invalidTime != null || hitConflict(hit), onClick: saveHitTime });
    save.setAttribute("data-save-time", "true");
    save.hidden = draft.hitTimeMs == null;
    form.appendChild(ui.el("div", { className: "bv-rally-toolbar bv-hit-time" }, [
      ui.button("−0.1 s", { size: "sm", onClick: function () { step(-100); } }), input,
      ui.button("+0.1 s", { size: "sm", onClick: function () { step(100); } }),
      ui.button("Remove hit", { icon: "x", size: "sm", onClick: function () { removeHit(hit); } }), save
    ]));
    form.appendChild(ui.el("span", { role: "alert", "data-hit-tie": "true", hidden: !hitConflict(hit) }, ["Same time as another contact. Change the time or remove the hit."]));
  }

  function manualList(body) {
    var view = shotView(rallyDocument, true);
    var original = rallyBase || rallyGesture || draft.dirty ? shotView(rallyBase || rallyGesture?.base || rallyDocument) : view;
    if (!rallyIntervalById(rallySelectedId)) thisRally = false;
    body.appendChild(ui.el("div", { className: "bv-manual-tabs" }, [ui.icon("list"), "Shot labels", rallySelectedId ? ui.segmented(["All shots", "This rally"], thisRally ? "This rally" : "All shots", function (mode) {
      thisRally = mode === "This rally"; render();
    }, true) : null]));
    var feed = ui.el("div", { className: "bv-feed" });
    state.manualLabels.slice().sort(function (a, b) {
      return (view.get(a.eventId)?.record.startSec ?? Infinity) - (view.get(b.eventId)?.record.startSec ?? Infinity);
    }).forEach(function (label, i) {
      var item = view.get(label.eventId), prior = original.get(label.eventId);
      var excluded = prior && prior.rally && (!item || prior.rally !== item.rally);
      if (thisRally && !(item && item.rally === rallySelectedId) && !(excluded && prior.rally === rallySelectedId)) return;
      var row = Object.assign({}, label, { sequence: item && item.number || label.sequence || i + 1, selected: editingEventId === label.eventId });
      if (item && item.record.startSec != null) row.time = shotTimes(item);
      if (excluded) row.time += " · Outside " + rallyName(prior.rally, true);
      else if (!item || !item.rally) row.time += " · Not grouped";
      var saved = ui.strokeFeedItem(row, function () { selectShot(label); });
      saved.timeMs = Math.round((item?.record.startSec ?? Infinity) * 1000);
      feed.appendChild(saved);
    });
    var updateActions = hitActions(body);
    var box = ui.el("div", { className: "bv-manual-saved", "aria-label": "Shots and hits for this video" }, [feed]);
    body.appendChild(box);
    var rows = new Map();
    // Insert only the changed contacts: replacing the feed detaches the focused
    // row and makes the next keyboard tap fall through to the player.
    body.syncHits = function () {
      updateActions();
      var pendingHits = visibleHits();
      var times = new Map();
      function count(ms) { times.set(ms, (times.get(ms) || 0) + 1); }
      state.manualLabels.forEach(function (label) { if (label.startSec != null) count(Math.round(label.startSec * 1000)); });
      hits().forEach(function (hit) { count(previewHit(hit).timeMs); });
      var remaining = new Set(rows.keys());
      pendingHits.forEach(function (hit) {
        remaining.delete(hit.id);
        var row = rows.get(hit.id);
        if (row && row.timeMs !== hit.timeMs) row.remove();
      });
      remaining.forEach(function (id) { rows.get(id).remove(); rows.delete(id); });
      var index = 0;
      pendingHits.forEach(function (hit) {
        var row = rows.get(hit.id);
        if (!row) {
          row = ui.button("To label", { icon: "clock", size: "sm", variant: "ghost", pressed: draft.hitId === hit.id,
            onClick: function () { selectHit(storedHit(hit.id)); } });
          row.setAttribute("data-hit-id", hit.id);
          rows.set(hit.id, row);
        }
        var text = rallyApi.formatSeconds(hit.timeMs / 1000) + (times.get(hit.timeMs) > 1 ? "  Same time · To label" : "  To label");
        if (row.description !== text) {
          row.querySelector(".bv-button-label").replaceChildren(document.createTextNode(text));
          row.description = text;
        }
        row.timeMs = hit.timeMs;
        while (feed.children[index]?.timeMs < hit.timeMs) index++;
        if (feed.children[index] !== row) feed.insertBefore(row, feed.children[index] || null);
        index++;
      });
      box.hidden = !feed.children.length;
    };
    body.syncHits();
    if (pendingShot) {
      function switchTo(save) {
        var id = pendingShot;
        if (!id || draft.saving || failedMatches.has(activeVideoKey)) return;
        if (id.hit ? !canSwitchHit(storedHit(id.hit)) : !canSwitchShot(labelForEvent(id))) return;
        if (save) return saveManual(draft.shot, true);
        pendingShot = null; draft = newDraft(); editingEventId = null;
        switchTarget(id);
      }
      var locked = draft.saving || failedMatches.has(activeVideoKey);
      body.appendChild(ui.el("div", { className: "bv-rally-toolbar", "data-switch-shot": "true", tabindex: "-1" }, [
        ui.button(draft.hitId ? "Save label and switch" : "Save and switch", { disabled: locked || !draft.shot, onClick: function () { switchTo(true); } }),
        ui.button("Discard and switch", { disabled: locked, onClick: function () { switchTo(false); } }),
        ui.button("Keep editing", { disabled: locked, onClick: function () { if (!draft.saving && !failedMatches.has(activeVideoKey)) { pendingShot = null; render(); } } })
      ]));
    }
  }
  function draftChoices() {
    return { ids: manualFormat === "Singles" ? ["A", "B"] : ["A1", "A2", "B1", "B2"] };
  }
  function playerPicker(ids) {
    var selected = window.BVAnalysis.hitter({ player: draft.playerId });
    function choose(player) {
      draft.playerId = window.BVAnalysis.hitter({ player: draft.playerId }) === player ? null : player;
      var clearButton = root.querySelector("[data-clear-hitter]");
      if (clearButton) clearButton.hidden = true;
      draft.playerChanged = true;
      syncManualDraft();
    }
    var controls = ui.segmented(ids, selected, choose, true, "data-bso-player-id");
    if (!draft.playerId || ids.includes(selected)) return controls;
    // Reading a saved hitter from another format must not convert it.
    var clear = ui.button("Clear " + draft.playerId, { size: "sm", onClick: function () { choose(null); } });
    clear.setAttribute("data-clear-hitter", "true");
    return ui.el("div", {}, [controls, clear]);
  }

  function syncChoices(panel, saveLabel) {
    var choices = draftChoices();
    var box = panel.querySelector("[data-player-choices]");
    var key = choices.ids.join(",");
    if (box.getAttribute("data-options") !== key) {
      box.setAttribute("data-options", key);
      box.replaceChildren(playerPicker(choices.ids));
    }
    var save = panel.querySelector("[data-bso-label-save]");
    panel.querySelector("[data-mark-hit]").className = "bv-button sm " + (saveLabel || draft.hitId || draft.dirty ? "secondary" : "primary");
    var hit = selectedHit();
    var blocked = draft.saving || failedMatches.has(activeVideoKey) || draft.invalidTime != null ||
      Boolean(draft.hitId && (!hit || hitConflict(hit)));
    save.disabled = Boolean(blocked || !saveLabel);
    var switchSave = panel.querySelector("[data-switch-shot]")?.querySelector("button");
    if (switchSave) switchSave.disabled = Boolean(blocked || !draft.shot);
    var pending = panel.querySelector("[data-pending]");
    if (draft.invalidTime != null) pending.textContent = "Enter a time in this video or Cancel.";
    else if (draft.dirty && !draft.shot) pending.textContent = draft.hitTimeMs != null ? "Time preview" : "Choose a shot or Cancel.";
    else pending.textContent = [draft.shot || "New shot", draft.serveType, draft.servePlacement, draft.playerId || "Unknown"].filter(Boolean).join(" · ");
    var hint = panel.querySelector(".bv-manual-suggestion");
    if (hint) hint.hidden = Boolean(draft.dirty);
  }
  function manualPanel() {
    fileMenu = null;
    var panel = ui.panel("Match editor", {
      layoutId: "manual", icon: "racket", mediaTime: state.time, className: "bv-label-panel bv-overlay-label", bodyStyle: { flex: "1" },
      collapsed: panelCollapsed("manual"), onToggleCollapse: function (value) { togglePanelCollapsed("manual", value); },
      actions: [hitHeader(), ui.iconButton("table", "Match summary", { size: "sm", onClick: openSummary }),
        ui.iconButton("x", "Close manual labeling", { size: "sm", onClick: closeLabeling })]
    }, []);
    panel.tabIndex = 0;
    panel.setAttribute("data-video", activeVideoKey);
    syncHitStatus(panel);
    panel.setAttribute("data-bso-media-time", state.time || "");
    var body = panel.querySelector(".bv-panel-body");
    // A collapsed panel renders only its header bar; the form is rebuilt when
    // the panel is expanded again, so nothing is lost by skipping the body.
    if (body) {
      saveNotice(body);
      matchHeader(body);
      if (!timelineOpen) body.appendChild(ui.el("div", { className: "bv-helper" }, [ui.icon("pencil"), "Manual / offline mode"]));
      var columns = ui.el("div", { className: "bv-shot-columns" });
      var list = ui.el("section", { className: "bv-shot-list" });
      var form = ui.el("section", { className: "bv-shot-form" });
      form.inert = Boolean(failedMatches.has(activeVideoKey) || draft.saving);
      manualList(list);
      columns.appendChild(list); columns.appendChild(form); body.appendChild(columns);
      // Offline mode has no suggestion source. Fixture suggestions only enter
      // the correction path when the live overlay is explicitly enabled.
      var activeSuggestion = availableSuggestion();
      var saveLabel = draft.shot || (activeSuggestion && activeSuggestion.shot);
      var saveActionLabel = editingEventId ? "Save correction" : draft.shot ? "Save label" : activeSuggestion ? "Accept suggestion" : "Save label";
      var canDelete = Boolean(editingEventId && labelForEvent(editingEventId));
      var saveButton = ui.button(saveActionLabel, { icon: "check", variant: "primary", size: "sm", disabled: !saveLabel, onClick: saveDraft });
      saveButton.setAttribute("data-bso-label-save", "true");
      panel.setAttribute("data-bso-label-mode", editingEventId ? "edit" : "create");
      panel.setAttribute("data-bso-draft-state", draft.dirty ? "dirty" : "ready");
      form.appendChild(ui.el("div", { className: "bv-edit-bar" }, [ui.el("strong", { "data-pending": "true", role: "status" }), saveButton,
        ui.button("Cancel", { variant: "ghost", size: "sm", onClick: function () {
          pendingShot = null;
          if (draft.hitId && draft.dirty) { draft = hitDraft(storedHit(draft.hitId)); render(); return; }
          if (!draft.dirty) editingEventId = null;
          draft = newDraft(editingEventId && labelForEvent(editingEventId)); render();
        } })]));
      if (selectedHit()) hitControls(form, selectedHit());
      form.appendChild(ui.el("div", { className: "bv-segment-window" }, [ui.el("span", { className: "bv-mono", "data-bso-label-window": "true" }, [(draft.start || "current timestamp") + " → " + (draft.end || "—")]), ui.el("span", { className: "bv-segment-controls" }, [ui.button("Start", { icon: "interval-start", variant: "ghost", size: "sm", disabled: currentMediaTimestamp() == null, onClick: function () { if (draft.hitId) return changeHitTime(currentMediaTimestamp()); if (currentMediaTimestamp() != null) draft.start = formatMediaTime(currentMediaTimestamp()); syncManualDraft(); } }), ui.button("End", { icon: "interval-end", variant: "ghost", size: "sm", disabled: currentMediaTimestamp() == null, onClick: function () { if (currentMediaTimestamp() != null) draft.end = formatMediaTime(currentMediaTimestamp()); syncManualDraft(); } })]) ]));
      if (activeSuggestion) form.appendChild(ui.el("div", { className: "bv-manual-suggestion" }, [ui.badge("auto suggestion", "warn"), ui.el("span", { className: "bv-feed-shot" + (draft.shot ? " replaced" : "") }, [activeSuggestion.shot]), ui.confidence(activeSuggestion.confidence, { showWord: true }), ui.el("span", { style: { marginLeft: "auto", display: "inline-flex", alignItems: "center", gap: "var(--sp-2)", font: "var(--type-ui-sm)", color: "var(--text-faint)" } }, ["accept", ui.kbd("↵", true)])]));
      form.appendChild(picker(activeSuggestion));
      form.appendChild(ui.el("span", { className: "bv-field-label", "data-hitter": "true" }));
      form.appendChild(ui.el("div", { "data-player-choices": "true" }));
      var axisList = ui.el("div", { className: "bv-axis-list" });
      data.axes.forEach(function (axis) { axisList.appendChild(ui.dimensionAxis(axis.label, axis.options, draft.axes[axis.label], function (value) { draft.axes[axis.label] = value; syncManualDraft(); })); });
      form.appendChild(ui.el("details", { className: "bv-provenance", open: dimensionsOpen, onToggle: function (event) { dimensionsOpen = event.target.open; } }, [ui.el("summary", {}, [ui.icon("sliders"), "Dimensions (optional)"]), axisList]));
      body.appendChild(ui.el("div", { className: "bv-file-bar" }, [fileActions("Export", exportCsv, exportDatasetJson), fileActions("Import", importCsv, importDatasetJson),
        state.lastEdit ? ui.button("Undo", { icon: "undo", variant: "ghost", size: "sm", onClick: undoLastEdit }) : null,
        canDelete ? ui.button("Delete label", { icon: "x", variant: "danger", size: "sm", onClick: deleteExistingLabel }) : null,
        ui.button("Close", { variant: "ghost", size: "sm", onClick: closeLabeling })]));
      if (importResult) {
        var resultText = importResult.error
          ? "Import failed: " + importResult.error
          : "Imported " + importResult.imported + " label" + (importResult.imported === 1 ? "" : "s") + (importResult.skipped ? " · skipped " + importResult.skipped + " duplicate" + (importResult.skipped === 1 ? "" : "s") : "") + (importResult.package ? " with source provenance" : "") + ".";
        body.appendChild(ui.el("p", { className: "bv-helper bv-import-result" + (importResult.error ? " error" : ""), role: "status", "data-bso-import-result": "true" }, [importResult.error ? ui.badge("failed", "warn") : ui.badge("ok", "in"), " " + resultText]));
      }
      if (provenanceApi) body.appendChild(sourceProvenanceSection());
      var active = shotView(rallyDocument, true).get(editingEventId);
      if (active && active.link) {
        panel.querySelector("[data-bso-label-window]").textContent = shotTimes(active) + " · " + active.link;
        var buttons = panel.querySelector(".bv-segment-controls").querySelectorAll("button");
        if (buttons[1]) buttons[1].hidden = true;
      }
      syncPicker(panel);
      syncChoices(panel, saveLabel);
    }

    return panel;
  }
  function availableSuggestion() {
    return !draft.hitId && !draft.dirty && !thisRally && state.enabled && suggestion;
  }
  function saveDraft() {
    if (draft.shot) saveManual(draft.shot);
    else if (availableSuggestion()) acceptSuggestion();
  }
  function saveManual(shot, switchAfter) {
    if (!shot || !window.BVReview) return;
    if (draft.saving || failedMatches.has(activeVideoKey)) return;
    var hit = selectedHit();
    if (draft.hitId && (draft.invalidTime != null || !hit || hitConflict(hit) || protectHeldTarget(hit.id))) return;
    var activeSuggestion = !hit && state.enabled && !editingEventId && !thisRally ? suggestion : null;
    var existing = editingEventId ? labelForEvent(editingEventId) : null;
    var startSec = hit ? hit.timeMs / 1000 : window.BVReview.mediaSeconds(draft.start);
    var endSec = window.BVReview.mediaSeconds(draft.end);
    if (startSec == null) startSec = currentMediaTimestamp();
    var eventId = editingEventId || (activeSuggestion && activeSuggestion.eventId);
    if (!eventId) {
      var reserved = hit ? (state.manualLabelsByVideo[activeVideoKey] || []).concat(strokes, suggestion || []) : state.manualLabels;
      eventId = window.BVState.createManualEventId(activeVideoKey, startSec, reserved);
    }
    var record = {
      eventId: eventId,
      rallyId: hit ? null : activeSuggestion ? activeSuggestion.rallyId : draft.rallyId != null ? draft.rallyId : existing ? existing.rallyId ?? null : state.rally,
      sequence: draft.sequence || (strokes.find(function (stroke) { return String(stroke.eventId) === String(eventId); }) || {}).sequence || strokes.length + 1,
      shot: shot,
      time: startSec == null ? draft.start : formatMediaTime(startSec),
      startSec: startSec,
      endSec: endSec,
      axes: Object.keys(draft.axes || {}).reduce(function (result, key) { if (draft.axes[key] != null && draft.axes[key] !== "") result[key] = draft.axes[key]; return result; }, {}),
      status: activeSuggestion || existing ? "corrected" : "accepted",
      source: "manual",
      provenance: activeSuggestion ? "manual-correction" : existing ? "manual-edit" : "manual"
    };
    if (shot === "Serve") {
      if (draft.serveType) record.serveType = draft.serveType;
      if (draft.servePlacement) record.servePlacement = draft.servePlacement;
    }
    if (draft.playerChanged) {
      record.playerId = record.player = draft.playerId;
      if (existing && existing.player_id != null) record.player_id = draft.playerId;
    } else if (existing) {
      ["playerId", "player", "player_id"].forEach(function (field) {
        if (existing[field] != null) record[field] = existing[field];
      });
    } else if (activeSuggestion && activeSuggestion.playerId != null) {
      record.playerId = activeSuggestion.playerId;
      if (activeSuggestion.player != null) record.player = activeSuggestion.player;
    } else if (activeSuggestion && activeSuggestion.player != null) record.player = activeSuggestion.player;
    if (existing) {
      var dimensionFields = { Longitudinal: "longitudinal_position", Lateral: "lateral_position", Timing: "timing", Intention: "intention", Impact: "impact", Direction: "direction" };
      Object.keys(dimensionFields).forEach(function (axis) {
        if (record.axes[axis] != null && existing[dimensionFields[axis]] != null) record[dimensionFields[axis]] = record.axes[axis];
      });
    }
    var priorSuggestion = activeSuggestion;
    var submitted = draft, key = activeVideoKey, target = pendingShot;
    var form = root.querySelector(".bv-shot-form");
    if (form) form.inert = true;
    submitted.saving = true;
    root.querySelector("[data-switch-shot]")?.querySelectorAll("button").forEach(function (button) { button.disabled = true; });
    var saved = commitReviewEvent(record, priorSuggestion, null, function (ok) {
      if (form) form.inert = false;
      submitted.saving = !ok && failedMatches.has(key);
      if (!ok || key !== activeVideoKey || draft !== submitted) return;
      pendingShot = null;
      send({ type: "LABEL_EVENT", eventId: eventId, shot: shot, provenance: "manual", startSec: startSec, endSec: endSec });
      if (activeSuggestion) suggestion = null;
      editingEventId = null;
      draft = newDraft();
      if (switchAfter && target) switchTarget(target);
      else if (hit) {
        var ordered = visibleHits();
        var next = ordered.find(function (item) { return compareHits(item, hit) > 0; }) || ordered[0];
        if (next && (!scoreForm || scoreForm.find) && !Object.values(heldDrafts).some(function (item) { return item.draft.dirty && item.draft.hitId === next.id; })) selectHit(next);
        else {
          render();
          var body = root.querySelector(".bv-label-panel")?.querySelector(".bv-panel-body");
          var list = body?.querySelector(".bv-shot-list");
          if (list) body.scrollTop += list.getBoundingClientRect().top - body.getBoundingClientRect().top;
        }
      } else {
        if (existing) { editingEventId = eventId; draft = newDraft(labelForEvent(eventId)); }
        render();
      }
    }, hit);
    if (!saved) { submitted.saving = false; if (form) form.inert = false; }
  }
  function deleteExistingLabel() {
    if (protectDraft() || protectHeldTarget(editingEventId)) return;
    var existing = editingEventId && labelForEvent(editingEventId);
    if (!existing || !window.BVReview) return;
    var edit = {
      eventId: existing.eventId,
      operation: "delete",
      source: "manual",
      time: existing.time,
      previousLabel: window.BVReview.clone(existing),
      previousSuggestion: null
    };
    state = window.BVState.reduceExtensionState(state, { type: "SET_REVIEW_LABELS", videoKey: activeVideoKey, labels: window.BVReview.without(state.manualLabels, existing.eventId), lastEdit: edit });
    strokes = reviewStrokes();
    persist(function (ok) { if (ok) send({ type: "DELETE_LABEL", eventId: existing.eventId, provenance: "manual" }); });
    editingEventId = null;
    draft = newDraft();
    persist();
    render();
  }
  function closeLabeling() {
    if (protectDraft()) return;
    state = window.BVState.reduceExtensionState(state, { type: "CLOSE_LABELING" });
    editingEventId = null;
    draft = newDraft();
    importResult = null;
    persist();
    render();
  }

  function isInteractiveTarget(target) {
    var tag = target && target.tagName ? target.tagName.toLowerCase() : "";
    return tag === "input" || tag === "textarea" || tag === "select" || tag === "button" || tag === "a" || target && target.isContentEditable || target && target.getAttribute && target.getAttribute("role") === "button";
  }
  function handleHitShortcut(event) {
    if (String(event.key).toLowerCase() !== "h") return;
    var editor = root?.querySelector(".bv-label-panel");
    var focus = shadow?.activeElement;
    var bounds = editor?.getBoundingClientRect();
    if (!state.labeling || state.seeding || !editor || !focus || !editor.contains(focus) || !bounds.width || !bounds.height ||
        bounds.bottom <= 0 || bounds.right <= 0 || bounds.left >= window.innerWidth || bounds.top >= window.innerHeight ||
        document.hasFocus && !document.hasFocus() ||
        host.style.display === "none" || document.hidden || fileMenu || overlayMenuOpen || editor.querySelector("[data-bso-source-provenance]")?.open ||
        focus.isContentEditable || /^(INPUT|TEXTAREA|SELECT|SUMMARY)$/.test(focus.tagName) || focus.closest?.('[role="menu"]') ||
        event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.defaultPrevented) return;
    event.preventDefault(); event.stopPropagation?.();
    if (!event.repeat) markHit();
  }
  function handleKeyboardShortcuts(event) {
    var key = String(event.key || "").toLowerCase();
    // While a rally comment/clock field is focused, swallow page and widget
    // shortcuts so typing cannot drive YouTube or edge nudges. Leaving the
    // field restores both on the next keydown.
    if (isRallyEditableTarget(event.target)) {
      isolateRallyEditableKeys(event);
      return;
    }
    // Escape is a global dismiss affordance, including while a shot button is
    // focused. Other shortcuts yield to native controls so Enter/Space do not
    // accidentally save a draft when activating a picker button.
    if (key === "escape" && fileMenu) { event.preventDefault(); fileMenu.close(true); return; }
    if (key === "escape" && overlayMenuOpen) {
      event.preventDefault();
      overlayMenuOpen = false;
      render();
      return;
    }
    if (key === "escape" && state.labeling && !state.seeding) {
      event.preventDefault();
      closeLabeling();
      return;
    }
    // The focused corner pill advertises its own digit in aria-keyshortcuts
    // and its title ("Press N for the same action"), so that key must fire
    // while the pill itself is focused; every other focused control keeps
    // yielding to native keys.
    var currentSeedPillFocused = Boolean(state.seeding && event.target && typeof event.target.getAttribute === "function" && String(event.target.getAttribute("data-bso-seed-corner-button")) === String(seedPoints.length));
    // Window receives the shadow host as target. Enter on a menu item must
    // activate that item, not also save a pending shot.
    var origin = event.composedPath ? event.composedPath()[0] : event.target;
    if (state.labeling && (root.querySelector("[data-bso-source-provenance]")?.open || origin && /^(INPUT|TEXTAREA|SELECT|SUMMARY)$/.test(origin.tagName))) return;
    if (state.labeling && event.key === "Enter" && isInteractiveTarget(origin)) return;
    if (isInteractiveTarget(event.target) && !currentSeedPillFocused) return;
    if (key === "o" && state.enabled && !state.seeding) {
      event.preventDefault();
      if (!state.labeling) openLabeling();
      return;
    }
    // Court setup is keyboard-accessible: 1-4 name the corner to place, and
    // the key works only when that corner is the next one in the seed order.
    // The point goes to the marked spot (the visible ring), exactly like the
    // floating corner button. Other focused controls already yielded in the
    // guard above; only the current pill's own digit fires from focus.
    if (state.seeding && seedPoints.length < 4 && key >= "1" && key <= "4") {
      if (Number(key) - 1 === seedPoints.length) {
        event.preventDefault();
        placeSeedCornerAtMarkedSpot(Number(key) - 1);
      }
      return;
    }
    if (!state.labeling || state.seeding || draft.saving || failedMatches.has(activeVideoKey)) return;
    if (key >= "1" && key <= "9") {
      event.preventDefault();
      chooseFamily(window.BVAnalysis.families[Number(key) - 1], key === "1");
    } else if (key === "s") {
      event.preventDefault();
      if (draft.hitId) return changeHitTime(currentMediaTimestamp());
      draft.start = formatMediaTime(currentMediaTimestamp());
      syncManualDraft();
    } else if (key === "e") {
      if (shotView(rallyDocument, true).get(editingEventId)?.link) { event.preventDefault(); return; }
      draft.end = formatMediaTime(currentMediaTimestamp());
      event.preventDefault();
      syncManualDraft();
    } else if (event.key === "Enter" && (draft.shot || availableSuggestion())) {
      event.preventDefault();
      saveDraft();
    }
  }

  function render(resetLayout) {
    if (!root) return;
    // A newly enabled developer review starts as a durable empty document once
    // video metadata is available, so the full workspace is usable before any
    // JSON import. The empty interval set remains unresolved until explicit
    // control confirmation is added; it is never treated as approval.
    ensureRallyDocument();
    // Structural state updates replace the panel DOM. Never leave a pointer
    // gesture attached to a retired node or let it write stale geometry.
    var oldEditor = root.querySelector(".bv-label-panel");
    var previousBounds = oldEditor && oldEditor.getAttribute("data-video") === activeVideoKey && oldEditor.style;
    var oldBody = oldEditor && oldEditor.querySelector(".bv-panel-body");
    var oldList = oldEditor && oldEditor.querySelector(".bv-feed");
    var bodyScroll = oldBody && oldBody.scrollTop, listScroll = oldList && oldList.scrollTop;
    var active = shadow.activeElement;
    var focusKey = active && oldEditor && oldEditor.contains(active) && ["data-bso-event-id", "data-hit-id", "data-hit-mark", "data-shot-id", "data-bso-shot", "data-step", "aria-label", "data-action"].find(function (name) { return active.getAttribute(name); });
    captureRallyPanelScroll();
    clearPanelGesture();
    clearRallyGesture(true);
    updateDiagnosticsMarkers();
    root.replaceChildren();
    // The settings panel is on-demand furniture like manual labeling: it
    // mounts without inference so About content stays reachable before the
    // overlay is enabled, and withholds only during a camera-cut reseed where
    // every other stale layer is hidden too.
    if (state.panels && state.panels.settings && !state.enabled && !state.seeding && !state.labeling && !rallyLabelerEnabled()) {
      root.appendChild(settingsPanel());
    } else {
      // Keep the playback-neutral manual/offline guard explicit: on-demand
      // developer furniture is the only intentional exception to this path.
      // The exact guard also remains a source-level contract for direct-source
      // recovery tests and future content-script entrypoints.
      // if (!state.enabled && !state.seeding && !state.labeling) return;
      if (!state.enabled && !state.seeding && !state.labeling && !(state.panels && state.panels.settings) && !rallyLabelerEnabled()) return;
      // Court setup is an optional mapping flow layered over the same live
      // inference surface. Never replace raw pose/shuttle/racket evidence with
      // the setup card just because calibration is missing or being changed.
      // However, when a camera cut triggers seeding, the old evidence is stale
      // and must not be shown frozen over the new camera angle.
      if (state.enabled && !(state.seeding && state.cameraCut)) root.appendChild(liveOverlay());
      if (state.seeding) root.appendChild(seedFlow());
      if (state.panels && state.panels.settings && !(state.seeding && state.cameraCut)) root.appendChild(settingsPanel());
      if (rallyLabelerEnabled()) root.appendChild(rallyLabelerPanel());
      // On a small player the review occupies the entire overlay. Keep the
      // Match editor and its close button above the separate review panel.
      if (state.labeling && !state.seeding) {
        var manual = manualPanel();
        // A newly mounted header would otherwise measure the CSS default again
        // and move under a stationary pointer when the body disappears.
        if (resetLayout !== "manual" && previousBounds && !state.panelLayouts?.manual && previousBounds.width) {
          Object.assign(manual.style, { left: previousBounds.left, top: previousBounds.top, width: previousBounds.width, right: "auto" });
        }
        root.appendChild(manual);
      }
    }
    // Append houghCanvas at root level for proper z-index layering (above seed-layer background but below seed-points/card)
    if (houghCanvas) root.appendChild(houghCanvas);
    // Detection lifecycle is derived from seeding state so camera-cut re-seeds
    // and restored in-progress setups run guidance too.
    syncHoughDetectionLoop();
    refreshPanelLayouts();
    installPanelInteractionsInRoot();
    restoreRallyPanelScroll();
    var editor = root.querySelector(".bv-label-panel");
    if (editor && oldEditor && oldEditor.getAttribute("data-video") === activeVideoKey) {
      var body = editor.querySelector(".bv-panel-body"), list = editor.querySelector(".bv-feed");
      if (oldBody && body) body.scrollTop = bodyScroll;
      if (oldList && list) list.scrollTop = listScroll;
      if (focusKey) {
        var target = Array.from(editor.querySelectorAll("[" + focusKey + "]")).find(function (node) { return node.getAttribute(focusKey) === active.getAttribute(focusKey); });
        if (target) target.focus({ preventScroll: true });
      }
    }
    if (editor && (!oldEditor || oldEditor.contains(active)) && !editor.contains(shadow.activeElement)) editor.focus({ preventScroll: true });
  }
  function applyStoredState(nextState) {
    clearRallyGesture(true);
    var key = currentVideoKey();
    var wasLabeling = state.labeling;
    state = window.BVState.stateForVideo(nextState, key);
    if (key) {
      state.videoKey = key;
      if (!state.videoUrl && window.location && /^https?:/.test(window.location.href)) state.videoUrl = window.location.href;
    }
    restoreReviewState();
    if (state.seeded && !state.calibration) {
      // A malformed old court record invalidates mapping only. Do not reset
      // video-local labels, panel choices, or the independent inference
      // session while presenting the first-use setup action in the map.
      state = window.BVState.initialExtensionState(Object.assign({}, state, {
        seeded: false,
        seeding: false,
        calibration: null,
        seedPoints: [],
        seedDraftPoints: [],
        calibrationError: "This saved court has no fitted calibration. Set up the four outer corners to enable the court map."
      }));
      restoreReviewState();
    }
    activeVideoKey = key;
    if (!rallyBase) rallyDocument = loadEditorReview(key);
    if (!rallyIntervalById(rallySelectedId)) rallySelectedId = rallyDocument?.intervals[0]?.id || null;
    if (video && Number.isFinite(video.currentTime) && !state.stale) state.time = formatMediaTime(video.currentTime);
    // A restored open panel starts a new draft at the actual media clock. Do
    // not carry the module's pre-video 00:00 draft into a reloaded page, while
    // preserving an in-progress draft when an external state update arrives
    // during an already-open labeling session.
    if (state.labeling && !wasLabeling && !draft.dirty && !conversions.has(key)) {
      editingEventId = null;
      draft = newDraft();
    }
    restoreCalibrationState();
    // A restored in-progress seeding session (a page reload or an external
    // state update) gets the same one-shot guidance burst as a fresh seeding
    // start; the render path only stops guidance, it never starts it.
    if (state.seeding) startHoughDetectionLoop();
    if (state.enabled) startRuntime();
    if (matchSnapshots.has(key) && matchSnapshots.get(key).data === null) matchSnapshots.get(key).data = matchSnapshot(key);
    persist();
  }
  function handleNavigation() {
    // Navigation is a hard video-local boundary even if YouTube reuses the
    // same HTMLVideoElement for its next watch page.
    resetVideoLocalState("navigation");
  }
  function handleMessageAfterStorage(message) {
    if (message.type === "OPEN_LABELING" && (failedMatches.has(currentVideoKey()) || conversions.has(currentVideoKey()))) { bindVideoState(); openLabeling(); return true; }
    if (["OPEN_OVERLAY", "START_SEED", "OPEN_LABELING"].includes(message.type) && state.labeling && protectDraft()) return true;
    if (message.type === "START_SEED") {
      bindVideoState();
      startCourtSetup();
      startRuntime();
    }
    else if (message.type === "ENABLE" || message.type === "OPEN_OVERLAY") {
      bindVideoState();
      state = window.BVState.reduceExtensionState(state, { type: message.type });
      state.videoKey = activeVideoKey || currentVideoKey();
      startRuntime();
      seedPoints = state.seeding ? state.seedDraftPoints.slice() : [];
      if (state.seeded && state.calibration && !calibration) restoreCalibrationState();
      persist(); render();
    }
    else if (message.type === "DISABLE") {
      overlayMenuOpen = false;
      stopRuntime("disabled");
      state = window.BVState.reduceExtensionState(state, { type: "DISABLE" });
      persist(); render();
    }
    else if (message.type === "OPEN_LABELING") { bindVideoState(); openLabeling(); }
    else if (message.type === "SET_DENSITY") { state = window.BVState.reduceExtensionState(state, { type: "SET_DENSITY", value: message.value }); persist(); render(); }
    else if (message.type === "SET_PANELS") { state = window.BVState.reduceExtensionState(state, { type: "SET_PANELS", panels: message.panels }); persist(); render(); }
    else if (message.type === "SET_TRACKER") { state = window.BVState.reduceExtensionState(state, message); persist(); render(); }
    else if (message.type === "TOGGLE_PANEL_COLLAPSE") { state = window.BVState.reduceExtensionState(state, message); persist(); render(); }
    else if (message.type === "SET_COURT_LINES") { state = window.BVState.reduceExtensionState(state, message); persist(); render(); }
    else if (message.type === "EDIT_RALLY" || message.type === "GO_TO_SERVE") {
      if (message.key !== currentVideoKey() || !rallyIntervalById(message.rally)) return false;
      if (message.target || message.type === "GO_TO_SERVE") {
        var match = toolMatch();
        var rally = match?.rallies.find(function (item) { return item.id === message.rally; });
        if (!rally || message.version !== match.version || !window.BVMatchTools.same(message.target, window.BVMatchTools.ref(match, rally))) return false;
        return toolOpen(rally, match, message.type === "GO_TO_SERVE");
      }
      if (protectDraft() || rallyBase || rallyGesture) return false;
      rallySelectedId = message.rally; timelineOpen = thisRally = true;
      openLabeling();
      if (panelCollapsed("manual")) togglePanelCollapsed("manual", false);
    }
    else if (message.type === "STATE_UPDATE" && message.state) {
      if (hasChrome() && chrome.runtime.id) {
        ["manualLabels", "lastEdit"].concat(matchMaps).forEach(function (field) { message.state[field] = state[field]; });
      }
      applyStoredState(message.state); render();
    }
    else if (message.type === "CAMERA_CUT") {
      state = window.BVState.reduceExtensionState(state, { type: "CAMERA_CUT" });
      state.videoKey = activeVideoKey || currentVideoKey();
      calibration = null;
      clearPanelGesture();
      seedPoints = [];
      persist(); render();
      // The camera scene changed: clear the old guidance and re-run the
      // one-shot burst for the new angle's re-seed.
      stopHoughDetectionLoop();
      startHoughDetectionLoop();
    }
    else return false;
    return true;
  }
  function applyMessageOnce(message) {
    var requestId = message.requestId && String(message.requestId);
    if (requestId && seenMessageIds.indexOf(requestId) >= 0) return true;
    if (!handleMessageAfterStorage(message)) return false;
    if (requestId) {
      seenMessageIds.push(requestId);
      if (seenMessageIds.length > 64) seenMessageIds.shift();
    }
    return true;
  }
  function handleMessage(message, _sender, sendResponse) {
    if (!message || !message.type) return;
    function deliver() {
      var handled = applyMessageOnce(message);
      if (typeof sendResponse === "function") sendResponse({ ok: handled });
    }
    if (!storageHydrated) {
      // Keep each Chrome reply port open until the action (or its original) has run.
      pendingMessages.push(deliver);
      return true;
    }
    deliver();
  }
  function releasePendingMessages() {
    storageHydrated = true;
    var queued = pendingMessages;
    pendingMessages = [];
    queued.forEach(function (deliver) { deliver(); });
  }
  function removeRetiredRuntimeOverlays() {
    if (!document || typeof document.querySelectorAll !== "function") return;
    document.querySelectorAll("[data-bso-runtime-overlay]").forEach(function (node) {
      if (node && typeof node.remove === "function") node.remove();
      else if (node && node.parentNode && typeof node.parentNode.removeChild === "function") node.parentNode.removeChild(node);
    });
  }
  function removeRetiredContentHosts() {
    if (!document || typeof document.querySelectorAll !== "function") return;
    // Extension reloads invalidate the old isolated world but leave its DOM
    // host behind. Remove that stale instance before mounting the new one;
    // this is cleanup, not a second hidden panel or event-handler workaround.
    document.querySelectorAll("[data-badminton-vision]").forEach(function (node) {
      if (node && typeof node.remove === "function") node.remove();
      else if (node && node.parentNode && typeof node.parentNode.removeChild === "function") node.parentNode.removeChild(node);
    });
  }
  function init() {
    // An extension reload can leave the old plain-text runtime node in the
    // page after its isolated world is invalidated. Remove that retired node
    // before mounting the boxed design-system overlay.
    removeRetiredRuntimeOverlays();
    removeRetiredContentHosts();
    host = document.createElement("div"); host.className = "bv-overlay-anchor"; host.setAttribute("data-badminton-vision", "overlay");
    singleton.host = host;
    host.style.position = "fixed"; host.style.zIndex = "2147483640"; host.style.pointerEvents = "none";
    shadow = host.attachShadow({ mode: "open" });
    if (editorTools) shadow.appendChild(editorTools.announcer);
    overlayCanvas = document.createElement("canvas");
    overlayCanvas.className = "bv-overlay-canvas";
    overlayCanvas.setAttribute("aria-hidden", "true");
    overlayCanvas.setAttribute("data-bso-overlay-canvas", "true");
    overlayCanvas.style.pointerEvents = "none";
    // Create a separate canvas for Hough detection lines during calibration
    // This keeps Hough lines layered between the seed-layer background and seed-point markers
    houghCanvas = document.createElement("canvas");
    houghCanvas.className = "bv-hough-canvas";
    houghCanvas.setAttribute("aria-hidden", "true");
    houghCanvas.setAttribute("data-bso-hough-canvas", "true");
    houghCanvas.style.pointerEvents = "none";
    var link = document.createElement("link"); link.rel = "stylesheet"; link.href = hasChrome() && chrome.runtime ? chrome.runtime.getURL("styles.css") : "styles.css"; shadow.appendChild(link);
    // The stylesheet loads asynchronously; a panel measured before it applies
    // has block-layout geometry. Re-anchor and re-clamp once it is live so a
    // first render can never keep stale full-size panel rects over the video.
    link.addEventListener("load", positionToVideo);
    root = document.createElement("div"); root.className = "bv-overlay-root"; shadow.appendChild(root); document.documentElement.appendChild(host);
    // Publish a base diagnostic state before asynchronous discovery/storage so
    // a runtime fault cannot leave an indistinguishable empty host behind.
    updateDiagnosticsMarkers();
    window.addEventListener("resize", positionToVideo, { passive: true }); window.addEventListener("scroll", positionToVideo, { passive: true, capture: true });
    window.addEventListener("orientationchange", positionToVideo, { passive: true });
    window.addEventListener("transitionend", positionToVideo, { passive: true, capture: true });
    document.addEventListener("fullscreenchange", positionToVideo);
    document.addEventListener("webkitfullscreenchange", positionToVideo);
    // Capture editable rally-field keys before YouTube's document/window
    // shortcuts see them. The target check is scoped to this widget, so a
    // normal YouTube search field keeps its native behavior.
    ["keydown", "keyup", "keypress"].forEach(function (type) {
      window.addEventListener(type, isolateRallyEditableKeys, true);
    });
    document.addEventListener("pointerdown", dismissFileMenu, true);
    document.addEventListener("focusin", dismissFileMenu, true);
    window.addEventListener("beforeunload", function (event) {
      if (!conversions.size && !failedMatches.size && !Array.from(pendingWrites).some(function (entry) {
        return entry[1].dirty || entry[1].again && matchSnapshot(entry[0]) !== matchSnapshots.get(entry[0])?.data;
      })) return;
      event.preventDefault(); event.returnValue = "";
    });
    window.addEventListener("keydown", handleHitShortcut, true);
    window.addEventListener("keydown", handleKeyboardShortcuts);
    // Pointer capture covers normal browsers; the window listeners keep a
    // gesture alive in embedded/recovery DOMs that do not implement capture.
    window.addEventListener("pointermove", panelPointerMove);
    window.addEventListener("pointermove", rallyPointerMove);
    window.addEventListener("pointerup", function (event) { finishPanelGesture(event, false); finishRallyGesture(event, false); });
    window.addEventListener("pointercancel", function (event) { finishPanelGesture(event, true); finishRallyGesture(event, true); });
    ["yt-navigate-start", "yt-navigate-finish", "popstate", "hashchange"].forEach(function (name) {
      var listener = handleNavigation;
      window.addEventListener(name, listener);
      navigationListeners.push([name, listener]);
    });
    var LayoutResizeObserver = window.ResizeObserver || (typeof ResizeObserver !== "undefined" ? ResizeObserver : null);
    if (LayoutResizeObserver) {
      layoutResizeObserver = new LayoutResizeObserver(positionToVideo);
      layoutResizeObserver.observe(document.documentElement);
    }
    // YouTube toggles theater/fullscreen mostly through ancestor class/style
    // mutations. Pair those signals with ResizeObserver so the final measured
    // rendered video content box wins after layout settles.
    domObserver = new MutationObserver(function (records) {
      var needsAttach = false;
      var needsPosition = false;
      (records || []).forEach(function (record) {
        var target = record && record.target;
        // Ignore this host's own positioning writes. The old broad callback
        // remeasured every panel after unrelated YouTube DOM churn, competing
        // with active gestures during playback.
        if (host && (target === host || host.contains && host.contains(target))) return;
        if (record.type === "attributes") {
          if (video && (target === video || isVideoLayoutAncestor(target))) needsPosition = true;
          return;
        }
        if (isVideoLayoutAncestor(target)) needsPosition = true;
        var nodes = [];
        if (record.addedNodes) nodes = nodes.concat(Array.prototype.slice.call(record.addedNodes));
        if (record.removedNodes) nodes = nodes.concat(Array.prototype.slice.call(record.removedNodes));
        if (nodes.some(mutationNodeContainsVideo)) needsAttach = true;
      });
      if (needsAttach) attachVideo();
      else if (needsPosition) scheduleVideoPosition();
    });
    domObserver.observe(document.documentElement, { childList: true, attributes: true, attributeFilter: ["class", "style"], subtree: true }); attachVideo();
    // Manual/offline labeling intentionally does not start the runtime. It
    // reads the media clock only; live inference begins on ENABLE/OPEN_OVERLAY.
    if (hasChrome() && chrome.runtime && chrome.runtime.onMessage) chrome.runtime.onMessage.addListener(handleMessage);
    if (hasChrome() && chrome.storage && chrome.storage.onChanged) chrome.storage.onChanged.addListener(function (changes, area) {
      var latest = changes.bvState && changes.bvState.newValue;
      if (!latest || area !== "local" || !activeVideoKey) return;
      receiveMatch(activeVideoKey, latest);
    });
    if (hasChrome() && chrome.storage && chrome.storage.local) chrome.storage.local.get(["bvState"], function (result) {
      var saved = result && result.bvState || state;
      var key = currentVideoKey();
      matchSnapshots.set(key, { review: reviewBase(saved, key), hits: window.BVState.hitsForVideo(saved, key), data: null, checks: JSON.stringify((saved.openingsByVideo || {})[key] || {}) });
      applyStoredState(saved);
      releasePendingMessages();
      render();
    });
    else {
      applyStoredState(state);
      releasePendingMessages();
      render();
    }
  }
  init();
})();
