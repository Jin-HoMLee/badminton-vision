/* Generated single-entry MV3 content script. Do not edit dist directly. */
(function (root) {
  if (root.__BV_CONTENT_BUNDLE_LOADED__) return;
  root.__BV_CONTENT_BUNDLE_LOADED__ = true;
/* src/extension/common/protocol.js */
  /* global globalThis */
  (function installProtocol(root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    root.BSOProtocol = api;
  }(typeof globalThis === 'object' ? globalThis : self, function protocolFactory() {
    'use strict';

    const PROTOCOL = 'bso.runtime.v1';
    const VERSION = 1;
    const TYPES = Object.freeze({
      SESSION_START: 'runtime.session.start',
      SESSION_END: 'runtime.session.end',
      FRAME_SAMPLE: 'capture.frame.sample',
      ANALYZER_RESULT: 'analysis.result',
      CAPABILITY_REPORT: 'runtime.capabilities',
      RUNTIME_STATUS: 'runtime.status'
    });
    const STALE_RESULT_POLICY = Object.freeze({
      name: 'media-time-watermark',
      summary: 'Display only the newest result at or before current mediaTime; retain it with an age marker while inference is behind; never block playback or seek.',
      futureResults: 'hold-until-current-media-time-reaches-result',
      oldSessionResults: 'discard',
      olderThanDisplayed: 'discard',
      missingInference: 'show-fallback-status-and-unknown-analysis'
    });

    function isObject(value) {
      return value !== null && typeof value === 'object';
    }

    function finite(value) {
      return typeof value === 'number' && Number.isFinite(value);
    }

    function nonEmptyString(value) {
      return typeof value === 'string' && value.length > 0;
    }

    // Model-neutral result envelope. A production adapter may populate the
    // players array with zero or more session-local tracks; the fixture probe
    // deliberately leaves it empty and marks tracking unknown/partial.
    function unknownAnalysisResult({ sessionId = 'unknown-session', requestId = 'unknown-request', mediaTime = 0 } = {}) {
      return {
        schema: 'bso.analysis.result.v1',
        state: 'partial',
        players: [],
        tracking: {
          schema: 'bso.player-tracking.result.v1',
          version: 1,
          sessionId,
          requestId,
          mediaTime,
          state: 'unknown',
          players: [],
          observations: [],
          duplicateObservations: [],
          invalidObservations: [],
          detector: { id: 'unknown-detector', version: 0, kind: 'pose-detector' },
          source: { id: 'unknown-source', version: 0, kind: 'frame-source' },
          association: { method: 'gated-motion-box-keypoint-v1', maxTracks: 4, identityRisk: 'none' },
          accepted: true,
          reason: 'no-detector-observations'
        },
        shuttle: { state: 'unknown', confidence: null },
        strokeEvents: [],
        match: { state: 'unknown', confidence: null, reason: 'match-state-not-available' },
        rally: { state: 'unknown', confidence: null, reason: 'rally-segmentation-not-available' },
        rallyEnd: { state: 'unknown', confidence: null, reason: 'rally-end-evidence-not-available' },
        winner: { state: 'unknown', confidence: null, reason: 'winner-evidence-not-available' },
        outcome: 'unclassified',
        shotFamily: 'unclassified',
        classificationConfidence: 0,
        geometryConfidence: 0
      };
    }

    function base(type, sessionId) {
      if (!Object.values(TYPES).includes(type)) throw new TypeError(`Unknown BSO message type: ${type}`);
      if (!nonEmptyString(sessionId)) throw new TypeError('sessionId must be a non-empty string');
      return { protocol: PROTOCOL, version: VERSION, type, sessionId };
    }

    function createSessionStart({ sessionId, pageUrl, capabilities = {} }) {
      return {
        ...base(TYPES.SESSION_START, sessionId),
        pageUrl: typeof pageUrl === 'string' ? pageUrl : '',
        capabilities,
        stalePolicy: STALE_RESULT_POLICY
      };
    }

    function createSessionEnd({ sessionId, reason = 'detached' }) {
      return { ...base(TYPES.SESSION_END, sessionId), reason };
    }

    /**
     * Return a wire message and the object(s) that must be transferred with it.
     * ImageBitmap and VideoFrame are intentionally kept out of JSON/base64. A
     * structured-clone transport may use the returned transferables; stable
     * Chrome supplies a bounded plain RGBA frame instead. The runtime fixture
     * analyzer consumes either snapshot locally.
     */
    function createFrameSample({
      sessionId,
      requestId,
      mediaTime,
      capturedAt = Date.now(),
      width,
      height,
      frame,
      frameFormat = 'image-bitmap'
    }) {
      if (!nonEmptyString(requestId)) throw new TypeError('requestId must be a non-empty string');
      if (!finite(mediaTime) || mediaTime < 0) throw new TypeError('mediaTime must be a non-negative number');
      if (!finite(capturedAt)) throw new TypeError('capturedAt must be finite');
      if (!Number.isInteger(width) || width < 1 || !Number.isInteger(height) || height < 1) {
        throw new TypeError('frame dimensions must be positive integers');
      }
      if (!isObject(frame)) throw new TypeError('frame must be a transferable frame object');
      const message = {
        ...base(TYPES.FRAME_SAMPLE, sessionId),
        requestId,
        mediaTime,
        capturedAt,
        dimensions: { width, height },
        frameFormat,
        frame
      };
      return { message, transferables: frameFormat === 'image-bitmap' ? [frame] : [] };
    }

    function createAnalyzerResult({
      sessionId,
      requestId,
      mediaTime,
      analyzedAt = Date.now(),
      status = 'ok',
      analyzer = 'mock',
      analyzerIdentity = analyzer,
      inferenceAvailable = false,
      capabilities = {},
      capabilityState = capabilities,
      result = null
    }) {
      if (!nonEmptyString(requestId)) throw new TypeError('requestId must be a non-empty string');
      if (!finite(mediaTime) || mediaTime < 0) throw new TypeError('mediaTime must be a non-negative number');
      if (!nonEmptyString(analyzer)) throw new TypeError('analyzer must be a non-empty string');
      const state = isObject(capabilityState) ? capabilityState : {};
      const analysisResult = result || unknownAnalysisResult({ sessionId, requestId, mediaTime });
      return {
        ...base(TYPES.ANALYZER_RESULT, sessionId),
        requestId,
        mediaTime,
        analyzedAt,
        status,
        analyzer,
        analyzerIdentity,
        inferenceAvailable: Boolean(inferenceAvailable),
        // Results carry the capability snapshot that was true when they were
        // produced. This keeps a late result from being mistaken for a current
        // production-model result after a fallback or session change.
        capabilities: state,
        capabilityState: state,
        result: analysisResult,
        stalePolicy: STALE_RESULT_POLICY
      };
    }

    function createCapabilityReport({
      sessionId,
      capture = 'unavailable',
      transferableFrames = false,
      offscreen = false,
      inference = false,
      analyzer = 'none',
      fallbacks = [],
      reason = '',
      transport = 'mv3-runtime-messaging',
      frameTransport = 'unknown',
      backend = null,
      components = null
    }) {
      return {
        ...base(TYPES.CAPABILITY_REPORT, sessionId),
        capabilities: {
          capture,
          transferableFrames: Boolean(transferableFrames),
          offscreen: Boolean(offscreen),
          inference: Boolean(inference),
          analyzer,
          backend,
          components,
          transport,
          frameTransport
        },
        fallbacks: Array.isArray(fallbacks) ? fallbacks : [],
        reason,
        stalePolicy: STALE_RESULT_POLICY
      };
    }

    function createRuntimeStatus({ sessionId, phase, message = '', capabilities = {}, reason = '' }) {
      if (!nonEmptyString(phase)) throw new TypeError('phase must be a non-empty string');
      return {
        ...base(TYPES.RUNTIME_STATUS, sessionId),
        phase,
        message,
        capabilities,
        reason,
        stalePolicy: STALE_RESULT_POLICY
      };
    }

    function hasBase(message, type) {
      return isObject(message) && message.protocol === PROTOCOL && message.version === VERSION &&
        message.type === type && nonEmptyString(message.sessionId);
    }

    function isFrameSample(message) {
      return hasBase(message, TYPES.FRAME_SAMPLE) && nonEmptyString(message.requestId) &&
        finite(message.mediaTime) && message.mediaTime >= 0 && finite(message.capturedAt) &&
        isObject(message.dimensions) && Number.isInteger(message.dimensions.width) && message.dimensions.width > 0 &&
        Number.isInteger(message.dimensions.height) && message.dimensions.height > 0 && isObject(message.frame) &&
        (!message.frameFormat || typeof message.frameFormat === 'string');
    }

    function isTrackingEnvelope(value) {
      const trackingApi = typeof globalThis === 'object' ? globalThis.BSOPlayerTracking : null;
      if (trackingApi && typeof trackingApi.isTrackingResult === 'function') return trackingApi.isTrackingResult(value);
      if (!isObject(value) || value.schema !== 'bso.player-tracking.result.v1' || value.version !== 1 ||
          !nonEmptyString(value.sessionId) || !nonEmptyString(value.requestId) || !finite(value.mediaTime) || value.mediaTime < 0 ||
          !['tracked', 'partial', 'unknown'].includes(value.state) || !Array.isArray(value.players) ||
          !Array.isArray(value.observations)) return false;
      return value.players.every((player) => isObject(player) && nonEmptyString(player.trackId) &&
        ['tracked', 'partial', 'unknown'].includes(player.state));
    }

    function isAnalyzerResult(message) {
      return hasBase(message, TYPES.ANALYZER_RESULT) && nonEmptyString(message.requestId) &&
        finite(message.mediaTime) && message.mediaTime >= 0 && nonEmptyString(message.analyzer) &&
        isObject(message.result) && (message.result.tracking == null || isTrackingEnvelope(message.result.tracking)) &&
        isObject(message.capabilities || message.capabilityState);
    }

    function isCapabilityReport(message) {
      return hasBase(message, TYPES.CAPABILITY_REPORT) && isObject(message.capabilities);
    }

    function isRuntimeMessage(message) {
      return isObject(message) && message.protocol === PROTOCOL && message.version === VERSION &&
        Object.values(TYPES).includes(message.type) && nonEmptyString(message.sessionId);
    }

    return Object.freeze({
      PROTOCOL,
      VERSION,
      TYPES,
      STALE_RESULT_POLICY,
      createSessionStart,
      createSessionEnd,
      createFrameSample,
      createAnalyzerResult,
      createCapabilityReport,
      createRuntimeStatus,
      unknownAnalysisResult,
      isTrackingEnvelope,
      isFrameSample,
      isAnalyzerResult,
      isCapabilityReport,
      isRuntimeMessage
    });
  }));

/* src/extension/common/player-tracking.js */
  /* global globalThis */
  (function installPlayerTracking(root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    root.BSOPlayerTracking = api;
  }(typeof globalThis === 'object' ? globalThis : self, function playerTrackingFactory() {
    'use strict';

    // This file is deliberately model-neutral. It consumes detector output and
    // never loads a model, chooses a detector, or uses court half as identity.
    const OBSERVATION_SCHEMA = 'bso.pose.observation.v1';
    const TRACKING_SCHEMA = 'bso.player-tracking.result.v1';
    const VERSION = 1;
    const STATES = Object.freeze({ TRACKED: 'tracked', PARTIAL: 'partial', UNKNOWN: 'unknown' });
    const DEFAULT_GATES = Object.freeze({
      maxTracks: 4,
      maxCenterDistance: 0.24,
      maxCost: 0.82,
      unmatchedCost: 0.9,
      ambiguityMargin: 0.08,
      minNewTrackConfidence: 0.25,
      minTrackedConfidence: 0.5,
      maxMissedFrames: 2,
      retireAfterMissedFrames: 8,
      duplicateIoU: 0.97,
      crossoverDistance: 0.12,
      crossoverIoU: 0.2,
      keypointGate: 0.45
    });

    function isObject(value) {
      return value !== null && typeof value === 'object';
    }

    function finite(value) {
      return typeof value === 'number' && Number.isFinite(value);
    }

    function nonEmptyString(value) {
      return typeof value === 'string' && value.length > 0;
    }

    function clamp(value, minimum = 0, maximum = 1) {
      return Math.max(minimum, Math.min(maximum, value));
    }

    function copy(value) {
      if (value == null || typeof value !== 'object') return value;
      if (Array.isArray(value)) return value.map(copy);
      const result = {};
      Object.keys(value).forEach((key) => { result[key] = copy(value[key]); });
      return result;
    }

    function identity(value, fallbackId, fallbackKind) {
      if (typeof value === 'string' && value.length) return { id: value, version: 1, kind: fallbackKind };
      if (!isObject(value)) return { id: fallbackId, version: 0, kind: fallbackKind };
      const id = value.id || value.detectorId || value.sourceId || value.name || fallbackId;
      const result = { id: String(id), version: Number.isInteger(value.version) ? value.version : 0 };
      if (value.kind || fallbackKind) result.kind = value.kind || fallbackKind;
      if (value.label) result.label = String(value.label);
      return result;
    }

    function dimensionsFrom(raw, options) {
      const frame = (raw && (raw.frame || raw.dimensions)) || {};
      const opts = options || {};
      return {
        width: frame.width || raw?.frameWidth || opts.width || opts.frameWidth,
        height: frame.height || raw?.frameHeight || opts.height || opts.frameHeight
      };
    }

    function coordinateSpace(raw, options) {
      const explicit = raw?.coordinateSpace || raw?.bboxSpace || options?.coordinateSpace || options?.bboxSpace;
      if (explicit) return explicit;
      const rawBox = raw?.bbox || raw?.boundingBox || raw?.box;
      const hasDimensions = dimensionsFrom(raw, options).width > 0 && dimensionsFrom(raw, options).height > 0;
      // Most browser pose adapters report pixels. Infer that form only when a
      // coordinate is necessarily outside normalized space; otherwise default to
      // normalized so a 0..1 detector remains unambiguous.
      if (hasDimensions && rawBox && [rawBox.x, rawBox.y, rawBox.width, rawBox.height, rawBox.xMin, rawBox.yMin, rawBox.xMax, rawBox.yMax]
        .some((value) => finite(value) && value > 1)) return 'pixel';
      return 'normalized';
    }

    function coordinate(value, dimension, space) {
      if (!finite(value)) return null;
      if (space === 'pixel' || space === 'pixels') {
        if (!finite(dimension) || dimension <= 0) return null;
        return value / dimension;
      }
      return value;
    }

    function normalizedNumber(value) {
      return Number(value.toFixed(6));
    }

    function normalizeBox(rawBox, dimensions, space) {
      if (!isObject(rawBox)) return null;
      let x;
      let y;
      let width;
      let height;
      if (finite(rawBox.xMin) && finite(rawBox.yMin) && finite(rawBox.xMax) && finite(rawBox.yMax)) {
        x = rawBox.xMin;
        y = rawBox.yMin;
        width = rawBox.xMax - rawBox.xMin;
        height = rawBox.yMax - rawBox.yMin;
      } else {
        x = rawBox.x;
        y = rawBox.y;
        width = rawBox.width;
        height = rawBox.height;
      }
      const nx = coordinate(x, dimensions.width, space);
      const ny = coordinate(y, dimensions.height, space);
      const nw = coordinate(width, dimensions.width, space);
      const nh = coordinate(height, dimensions.height, space);
      if (![nx, ny, nw, nh].every(finite) || nw <= 0 || nh <= 0) return null;
      // Detectors occasionally return a box a few pixels beyond the image. Clip
      // it here; a fully outside box is invalid and is represented as missing.
      const left = Math.max(0, nx);
      const top = Math.max(0, ny);
      const right = Math.min(1, nx + nw);
      const bottom = Math.min(1, ny + nh);
      if (right <= left || bottom <= top) return null;
      return { x: normalizedNumber(left), y: normalizedNumber(top), width: normalizedNumber(right - left), height: normalizedNumber(bottom - top) };
    }

    function normalizeKeypoints(rawKeypoints, dimensions, space, issues) {
      if (!Array.isArray(rawKeypoints)) return [];
      const names = new Set();
      const result = [];
      rawKeypoints.forEach((raw, index) => {
        if (!isObject(raw)) {
          issues.push(`keypoint[${index}] is not an object`);
          return;
        }
        const name = raw.name || raw.id || raw.part || `keypoint-${index}`;
        const x = coordinate(raw.x, dimensions.width, space);
        const y = coordinate(raw.y, dimensions.height, space);
        if (!finite(x) || !finite(y) || x < 0 || x > 1 || y < 0 || y > 1) {
          issues.push(`keypoint[${index}] is outside normalized frame`);
          return;
        }
        const confidence = raw.confidence == null ? (raw.score == null ? null : raw.score) : raw.confidence;
        if (confidence !== null && (!finite(confidence) || confidence < 0 || confidence > 1)) {
          issues.push(`keypoint[${index}] confidence is outside [0,1]`);
          return;
        }
        if (names.has(String(name))) {
          issues.push(`duplicate keypoint name: ${name}`);
          return;
        }
        names.add(String(name));
        result.push({ name: String(name), x: normalizedNumber(x), y: normalizedNumber(y), confidence });
      });
      return result;
    }

    function normalizedConfidence(raw) {
      const value = raw?.confidence == null ? raw?.score : raw.confidence;
      return value == null ? null : (finite(value) && value >= 0 && value <= 1 ? value : null);
    }

    function stateFor(raw, bbox, keypoints, confidence, issues) {
      if (raw?.state === STATES.UNKNOWN) return STATES.UNKNOWN;
      if (raw?.state === STATES.PARTIAL) return STATES.PARTIAL;
      if (raw?.state === STATES.TRACKED && bbox && confidence !== null && confidence >= 0.5 && !issues.length) return STATES.TRACKED;
      if (bbox || keypoints.length) return STATES.PARTIAL;
      return STATES.UNKNOWN;
    }

    /**
     * Normalize one detector pose into the wire contract. Pixel coordinates are
     * accepted with frame dimensions and are inferred when a coordinate exceeds
     * normalized space; coordinateSpace can be supplied explicitly. Invalid
     * keypoints are omitted and listed   * in issues so a partial pose is never promoted to a full pose silently.
     */
    function normalizePoseObservation(raw = {}, options = {}) {
      const issues = [];
      if (!isObject(raw)) {
        issues.push('observation is not an object');
        raw = {};
      }
      const dimensions = dimensionsFrom(raw, options);
      const space = coordinateSpace(raw, options);
      const rawBox = raw.bbox || raw.boundingBox || raw.box;
      const bbox = normalizeBox(rawBox, dimensions, space);
      if (rawBox && !bbox) issues.push('bounding box is invalid or outside frame');
      const keypoints = normalizeKeypoints(raw.keypoints || raw.pose || [], dimensions, space, issues);
      const confidence = normalizedConfidence(raw);
      if ((raw.confidence != null || raw.score != null) && confidence === null) issues.push('confidence is outside [0,1]');
      const requestId = raw.requestId || options.requestId || 'unknown-request';
      const mediaTime = raw.mediaTime == null ? options.mediaTime : raw.mediaTime;
      const result = {
        schema: OBSERVATION_SCHEMA,
        version: VERSION,
        observationId: String(raw.observationId || raw.id || options.observationId || `${requestId}:pose-0`),
        sessionId: String(raw.sessionId || options.sessionId || 'unknown-session'),
        requestId: String(requestId),
        mediaTime: finite(mediaTime) && mediaTime >= 0 ? mediaTime : null,
        detector: identity(raw.detector || options.detector, 'unknown-detector', 'pose-detector'),
        source: identity(raw.source || options.source, 'unknown-source', 'frame-source'),
        state: stateFor(raw, bbox, keypoints, confidence, issues),
        confidence,
        bbox,
        keypoints
      };
      if (raw.label != null) result.label = String(raw.label);
      if (issues.length) result.issues = issues;
      return result;
    }

    function validateBox(box) {
      return box === null || (isObject(box) && finite(box.x) && finite(box.y) && finite(box.width) && finite(box.height) &&
        box.width > 0 && box.height > 0 && box.x >= 0 && box.y >= 0 && box.x + box.width <= 1 && box.y + box.height <= 1);
    }

    function validateIdentity(value) {
      return isObject(value) && nonEmptyString(value.id) && Number.isInteger(value.version) && value.version >= 0;
    }

    /** Validate the normalized, versioned pose shape at an adapter boundary. */
    function isPoseObservation(value) {
      if (!isObject(value) || value.schema !== OBSERVATION_SCHEMA || value.version !== VERSION ||
          !nonEmptyString(value.observationId) || !nonEmptyString(value.sessionId) || !nonEmptyString(value.requestId) ||
          !finite(value.mediaTime) || value.mediaTime < 0 || !validateIdentity(value.detector) || !validateIdentity(value.source) ||
          !Object.values(STATES).includes(value.state) || !validateBox(value.bbox) || !Array.isArray(value.keypoints)) return false;
      if (value.confidence !== null && (!finite(value.confidence) || value.confidence < 0 || value.confidence > 1)) return false;
      const names = new Set();
      return value.keypoints.every((point) => {
        if (!isObject(point) || !nonEmptyString(point.name) || names.has(point.name) ||
            !finite(point.x) || !finite(point.y) || point.x < 0 || point.x > 1 || point.y < 0 || point.y > 1) return false;
        if (point.confidence !== null && (!finite(point.confidence) || point.confidence < 0 || point.confidence > 1)) return false;
        names.add(point.name);
        return true;
      }) && (value.state !== STATES.TRACKED || (value.bbox !== null && value.confidence !== null));
    }

    function boxArea(box) {
      return box ? box.width * box.height : 0;
    }

    function boxCenter(box) {
      return box ? { x: box.x + box.width / 2, y: box.y + box.height / 2 } : null;
    }

    function boxIoU(a, b) {
      if (!a || !b) return 0;
      const left = Math.max(a.x, b.x);
      const top = Math.max(a.y, b.y);
      const right = Math.min(a.x + a.width, b.x + b.width);
      const bottom = Math.min(a.y + a.height, b.y + b.height);
      const intersection = Math.max(0, right - left) * Math.max(0, bottom - top);
      return intersection / Math.max(1e-9, boxArea(a) + boxArea(b) - intersection);
    }

    function distance(a, b) {
      return Math.hypot(a.x - b.x, a.y - b.y);
    }

    function keypointEvidence(trackKeypoints, observationKeypoints) {
      if (!Array.isArray(trackKeypoints) || !Array.isArray(observationKeypoints)) return null;
      const observed = new Map(observationKeypoints.map((point) => [point.name, point]));
      const common = trackKeypoints.filter((point) => observed.has(point.name));
      if (!common.length) return null;
      const mean = common.reduce((sum, point) => sum + distance(point, observed.get(point.name)), 0) / common.length;
      return { distance: mean, count: common.length };
    }

    function predictedBox(track, mediaTime) {
      const dt = Math.max(0, Math.min(1.5, mediaTime - track.lastMediaTime));
      const box = track.bbox;
      const predicted = {
        x: box.x + track.velocity.x * dt,
        y: box.y + track.velocity.y * dt,
        width: box.width + track.velocity.width * dt,
        height: box.height + track.velocity.height * dt
      };
      const width = Math.max(0.001, Math.min(1, predicted.width));
      const height = Math.max(0.001, Math.min(1, predicted.height));
      return {
        x: clamp(predicted.x, 0, 1 - width),
        y: clamp(predicted.y, 0, 1 - height),
        width,
        height
      };
    }

    function sameObservationGeometry(a, b, threshold) {
      if (!a.bbox || !b.bbox) return !a.bbox && !b.bbox;
      return boxIoU(a.bbox, b.bbox) >= threshold &&
        (keypointEvidence(a.keypoints, b.keypoints)?.distance || 0) <= 0.025;
    }

    function deduplicateObservations(observations, threshold) {
      const unique = [];
      const duplicates = [];
      observations.forEach((observation) => {
        const existingById = unique.find((item) => item.observationId === observation.observationId);
        const existingByGeometry = unique.find((item) => sameObservationGeometry(item, observation, threshold));
        const existing = existingById || existingByGeometry;
        if (!existing) {
          unique.push(observation);
          return;
        }
        const incumbentConfidence = existing.confidence == null ? -1 : existing.confidence;
        const candidateConfidence = observation.confidence == null ? -1 : observation.confidence;
        const replace = candidateConfidence > incumbentConfidence ||
          (candidateConfidence === incumbentConfidence && observation.observationId < existing.observationId);
        if (replace) {
          const index = unique.indexOf(existing);
          unique[index] = observation;
        }
        duplicates.push({
          duplicateObservationId: replace ? existing.observationId : observation.observationId,
          keptObservationId: replace ? observation.observationId : existing.observationId
        });
      });
      return {
        observations: unique.sort((a, b) => a.observationId.localeCompare(b.observationId)),
        duplicates: duplicates.sort((a, b) => a.duplicateObservationId.localeCompare(b.duplicateObservationId) || a.keptObservationId.localeCompare(b.keptObservationId))
      };
    }

    function orientation(a, b, c) {
      const value = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
      return Math.abs(value) < 1e-9 ? 0 : value > 0 ? 1 : -1;
    }

    function segmentsIntersect(a, b, c, d) {
      const ab1 = orientation(a, b, c);
      const ab2 = orientation(a, b, d);
      const cd1 = orientation(c, d, a);
      const cd2 = orientation(c, d, b);
      return ab1 !== ab2 && cd1 !== cd2;
    }

    function pathCrosses(first, second, firstObservation, secondObservation) {
      const a = boxCenter(first.predicted);
      const b = boxCenter(firstObservation.bbox);
      const c = boxCenter(second.predicted);
      const d = boxCenter(secondObservation.bbox);
      return Boolean(a && b && c && d && segmentsIntersect(a, b, c, d));
    }

    function validTrackState(state) {
      return state === STATES.TRACKED || state === STATES.PARTIAL || state === STATES.UNKNOWN;
    }

    function trackingState(players, observationCount) {
      if (!players.length && !observationCount) return STATES.UNKNOWN;
      if (players.length && players.every((player) => player.state === STATES.UNKNOWN) && !observationCount) return STATES.UNKNOWN;
      if (players.length && players.every((player) => player.state === STATES.TRACKED)) return STATES.TRACKED;
      return STATES.PARTIAL;
    }

    function resultShape({ sessionId, requestId, mediaTime, state, players, observations, duplicates, invalidObservations = [], association, accepted = true, reason = '' }) {
      return {
        schema: TRACKING_SCHEMA,
        version: VERSION,
        sessionId,
        requestId,
        mediaTime,
        state,
        players,
        observations,
        duplicateObservations: duplicates,
        invalidObservations,
        association: {
          method: 'gated-motion-box-keypoint-v1',
          maxTracks: DEFAULT_GATES.maxTracks,
          gates: copy(DEFAULT_GATES),
          ...(association || {})
        },
        accepted,
        reason
      };
    }

    class SessionPlayerTracker {
      constructor({ sessionId, maxTracks = DEFAULT_GATES.maxTracks, gates = {} } = {}) {
        if (!nonEmptyString(sessionId)) throw new TypeError('sessionId must be a non-empty string');
        if (!Number.isInteger(maxTracks) || maxTracks < 2 || maxTracks > 4) throw new RangeError('maxTracks must be an integer from 2 through 4');
        this.sessionId = sessionId;
        this.gates = Object.assign({}, DEFAULT_GATES, gates, { maxTracks });
        this.tracks = new Map();
        this.nextTrackNumber = 1;
        this.generation = 0;
        this.lastMediaTime = -Infinity;
        this.seenRequests = new Set();
      }

      reset(reason = 'session-reset') {
        if (isObject(reason)) reason = reason.reason || 'session-reset';
        this.tracks.clear();
        this.nextTrackNumber = 1;
        this.generation += 1;
        this.lastMediaTime = -Infinity;
        this.seenRequests.clear();
        return { reason, generation: this.generation };
      }

      newTrackId() {
        const id = `${this.sessionId}:s${this.generation}:player-${this.nextTrackNumber}`;
        this.nextTrackNumber += 1;
        return id;
      }

      normalize(input) {
        const values = Array.isArray(input) ? input : (Array.isArray(input?.observations) ? input.observations : []);
        const context = Array.isArray(input) ? {} : input || {};
        const normalized = values.map((raw, index) => normalizePoseObservation(raw, Object.assign({}, context, {
          sessionId: this.sessionId,
          requestId: context.requestId || 'unknown-request',
          observationId: raw?.observationId || raw?.id || `${context.requestId || 'unknown-request'}:pose-${index}`,
          mediaTime: context.mediaTime,
          detector: context.detector,
          source: context.source
        })));
        const valid = normalized.filter((observation) => isPoseObservation(observation));
        return Object.assign(deduplicateObservations(valid, this.gates.duplicateIoU), {
          invalid: normalized.filter((observation) => !isPoseObservation(observation))
        });
      }

      candidate(track, observation, mediaTime) {
        if (!observation.bbox || observation.state === STATES.UNKNOWN) return null;
        const predicted = predictedBox(track, mediaTime);
        const predictedCenter = boxCenter(predicted);
        const observedCenter = boxCenter(observation.bbox);
        const motionDistance = distance(predictedCenter, observedCenter);
        const iou = boxIoU(predicted, observation.bbox);
        const widthRatio = observation.bbox.width / predicted.width;
        const heightRatio = observation.bbox.height / predicted.height;
        const keypoints = keypointEvidence(track.keypoints, observation.keypoints);
        const keypointDistance = keypoints ? keypoints.distance : 0.2;
        const hasBoxGate = iou >= 0.01 || motionDistance <= this.gates.maxCenterDistance;
        const sizeGate = widthRatio >= 0.25 && widthRatio <= 4 && heightRatio >= 0.25 && heightRatio <= 4;
        if (!hasBoxGate || !sizeGate || (keypoints && keypoints.count >= 2 && keypointDistance > this.gates.keypointGate)) return null;
        const motionCost = Math.min(1, motionDistance / this.gates.maxCenterDistance);
        const boxCost = 1 - iou;
        const keypointCost = Math.min(1, keypointDistance / this.gates.keypointGate);
        const confidencePenalty = observation.confidence == null ? 0.08 : (1 - observation.confidence) * 0.12;
        const cost = 0.45 * motionCost + 0.3 * boxCost + 0.25 * keypointCost + confidencePenalty;
        if (cost > this.gates.maxCost) return null;
        return { trackId: track.trackId, observationId: observation.observationId, cost, predicted, iou, motionDistance, keypoints };
      }

      assignments(tracks, observations, mediaTime) {
        const candidates = tracks.map((track) => observations.map((observation) => this.candidate(track, observation, mediaTime)));
        const all = [];
        function visit(trackIndex, used, matches, cost) {
          if (trackIndex >= tracks.length) {
            const signature = tracks.map((track) => matches.find((match) => match.trackId === track.trackId)?.observationId || '~').join('|');
            all.push({ matches: matches.slice(), cost, signature });
            return;
          }
          visit(trackIndex + 1, used, matches, cost + this.gates.unmatchedCost);
          observations.forEach((observation, observationIndex) => {
            if (used.has(observationIndex)) return;
            const candidate = candidates[trackIndex][observationIndex];
            if (!candidate) return;
            used.add(observationIndex);
            matches.push(candidate);
            visit(trackIndex + 1, used, matches, cost + candidate.cost);
            matches.pop();
            used.delete(observationIndex);
          });
        }
        visit = visit.bind(this);
        visit(0, new Set(), [], 0);
        all.sort((a, b) => a.cost - b.cost || a.signature.localeCompare(b.signature));
        const best = all[0] || { matches: [], cost: 0, signature: '' };
        const second = all.find((candidate) => candidate.signature !== best.signature) || null;
        const ambiguousTrackIds = new Set();
        const ambiguousObservationIds = new Set();
        if (second && second.cost - best.cost <= this.gates.ambiguityMargin) {
          const bestByTrack = new Map(best.matches.map((match) => [match.trackId, match.observationId]));
          const secondByTrack = new Map(second.matches.map((match) => [match.trackId, match.observationId]));
          tracks.forEach((track) => {
            if ((bestByTrack.get(track.trackId) || '~') !== (secondByTrack.get(track.trackId) || '~')) ambiguousTrackIds.add(track.trackId);
          });
          best.matches.forEach((match) => {
            if (ambiguousTrackIds.has(match.trackId)) ambiguousObservationIds.add(match.observationId);
          });
          second.matches.forEach((match) => {
            if (ambiguousTrackIds.has(match.trackId)) ambiguousObservationIds.add(match.observationId);
          });
        }
        const bestByTrack = new Map(best.matches.map((match) => [match.trackId, match]));
        const matched = Array.from(bestByTrack.values());
        for (let i = 0; i < matched.length; i += 1) {
          for (let j = i + 1; j < matched.length; j += 1) {
            const first = matched[i];
            const secondMatch = matched[j];
            const firstObservation = observations.find((observation) => observation.observationId === first.observationId);
            const secondObservation = observations.find((observation) => observation.observationId === secondMatch.observationId);
            if (!firstObservation || !secondObservation) continue;
            const observationsOverlap = boxIoU(firstObservation.bbox, secondObservation.bbox) >= this.gates.crossoverIoU ||
              distance(boxCenter(firstObservation.bbox), boxCenter(secondObservation.bbox)) <= this.gates.crossoverDistance;
            const crossedPaths = pathCrosses(first, secondMatch, firstObservation, secondObservation);
            const weakIdentityEvidence = !first.keypoints || !secondMatch.keypoints || first.keypoints.count < 2 || secondMatch.keypoints.count < 2;
            if (weakIdentityEvidence && (crossedPaths || observationsOverlap)) {
              ambiguousTrackIds.add(first.trackId);
              ambiguousTrackIds.add(secondMatch.trackId);
              ambiguousObservationIds.add(first.observationId);
              ambiguousObservationIds.add(secondMatch.observationId);
            }
          }
        }
        return { best, second, candidates, ambiguousTrackIds, ambiguousObservationIds };
      }

      createTrack(observation, mediaTime) {
        const track = {
          trackId: this.newTrackId(),
          bbox: copy(observation.bbox),
          keypoints: copy(observation.keypoints),
          confidence: observation.confidence,
          state: observation.state === STATES.TRACKED && observation.confidence >= this.gates.minTrackedConfidence ? STATES.TRACKED : STATES.PARTIAL,
          lastMediaTime: mediaTime,
          lastObservationId: observation.observationId,
          missedFrames: 0,
          velocity: { x: 0, y: 0, width: 0, height: 0 },
          detector: copy(observation.detector),
          source: copy(observation.source),
          uncertaintyFrames: 0
        };
        this.tracks.set(track.trackId, track);
        return track;
      }

      updateMotionHint(track, observation, mediaTime) {
        // During a crossover the candidate is useful as a velocity hint, but its
        // identity is not committed. Keeping the old last-observed box plus this
        // hint lets separated players recover their prior IDs on a later frame.
        const dt = Math.max(1e-6, mediaTime - track.lastMediaTime);
        track.velocity = {
          x: (observation.bbox.x - track.bbox.x) / dt,
          y: (observation.bbox.y - track.bbox.y) / dt,
          width: (observation.bbox.width - track.bbox.width) / dt,
          height: (observation.bbox.height - track.bbox.height) / dt
        };
      }

      updateTrack(track, observation, mediaTime) {
        const dt = Math.max(1e-6, mediaTime - track.lastMediaTime);
        const old = track.bbox;
        track.velocity = {
          x: (observation.bbox.x - old.x) / dt,
          y: (observation.bbox.y - old.y) / dt,
          width: (observation.bbox.width - old.width) / dt,
          height: (observation.bbox.height - old.height) / dt
        };
        track.bbox = copy(observation.bbox);
        track.keypoints = copy(observation.keypoints);
        track.confidence = observation.confidence;
        track.state = observation.state === STATES.TRACKED && observation.confidence !== null && observation.confidence >= this.gates.minTrackedConfidence ? STATES.TRACKED : STATES.PARTIAL;
        track.lastMediaTime = mediaTime;
        track.lastObservationId = observation.observationId;
        track.missedFrames = 0;
        track.detector = copy(observation.detector);
        track.source = copy(observation.source);
        track.uncertaintyFrames = 0;
      }

      playerView(track, mediaTime, forceUnknown = false) {
        const bbox = predictedBox(track, mediaTime);
        const state = forceUnknown ? STATES.UNKNOWN : track.missedFrames > 0 ? (track.missedFrames <= this.gates.maxMissedFrames ? STATES.PARTIAL : STATES.UNKNOWN) : track.state;
        return {
          trackId: track.trackId,
          state: validTrackState(state) ? state : STATES.UNKNOWN,
          confidence: state === STATES.TRACKED ? track.confidence : null,
          bbox: state === STATES.UNKNOWN ? null : bbox,
          keypoints: state === STATES.UNKNOWN ? [] : copy(track.keypoints),
          observationId: track.missedFrames ? null : track.lastObservationId,
          lastSeenMediaTime: track.lastMediaTime,
          missedFrames: track.missedFrames,
          detector: copy(track.detector),
          source: copy(track.source)
        };
      }

      processFrame(input = {}) {
        const requestId = String(input.requestId || 'unknown-request');
        const mediaTime = input.mediaTime;
        if (!finite(mediaTime) || mediaTime < 0) throw new TypeError('mediaTime must be a non-negative number');
        if (input.sessionId && input.sessionId !== this.sessionId) {
          return { accepted: false, reason: 'session-mismatch', result: resultShape({ sessionId: this.sessionId, requestId, mediaTime, state: STATES.UNKNOWN, players: [], observations: [], duplicates: [], accepted: false, reason: 'session-mismatch' }) };
        }
        if (input.stale) {
          return { accepted: false, reason: 'stale-frame', result: this.snapshot(requestId, mediaTime, [], [], { reason: 'stale-frame' }, false) };
        }
        if (input.cameraCut) this.reset('camera-cut');
        if (this.seenRequests.has(requestId)) {
          return { accepted: false, reason: 'duplicate-request', result: this.snapshot(requestId, mediaTime, [], [], { reason: 'duplicate-request' }, false) };
        }
        if (mediaTime <= this.lastMediaTime) {
          return { accepted: false, reason: 'stale-frame', result: this.snapshot(requestId, mediaTime, [], [], { reason: 'stale-frame' }, false) };
        }
        this.seenRequests.add(requestId);
        if (this.seenRequests.size > 128) this.seenRequests.delete(this.seenRequests.values().next().value);
        const deduped = this.normalize(input);
        const observations = deduped.observations;
        const eligible = observations.filter((observation) => observation.bbox && observation.state !== STATES.UNKNOWN);
        const priorTracks = Array.from(this.tracks.values()).sort((a, b) => a.trackId.localeCompare(b.trackId));
        const association = this.assignments(priorTracks, eligible, mediaTime);
        const matchedObservationIds = new Set();
        const ambiguousTrackIds = association.ambiguousTrackIds;
        const events = [];
        association.best.matches.forEach((match) => {
          const track = this.tracks.get(match.trackId);
          const observation = eligible.find((item) => item.observationId === match.observationId);
          if (!track || !observation) return;
          matchedObservationIds.add(observation.observationId);
          if (ambiguousTrackIds.has(track.trackId)) {
            this.updateMotionHint(track, observation, mediaTime);
            track.missedFrames += 1;
            track.uncertaintyFrames += 1;
            events.push({ type: 'identity-uncertain', trackId: track.trackId, observationIds: Array.from(association.ambiguousObservationIds).sort() });
          } else {
            this.updateTrack(track, observation, mediaTime);
          }
        });
        priorTracks.forEach((track) => {
          if (!association.best.matches.some((match) => match.trackId === track.trackId)) {
            track.missedFrames += 1;
            track.uncertaintyFrames += 1;
          }
          if (track.missedFrames >= this.gates.retireAfterMissedFrames) this.tracks.delete(track.trackId);
        });
        const blockedByUncertainty = new Set(association.ambiguousObservationIds);
        eligible.filter((observation) => !matchedObservationIds.has(observation.observationId) && !blockedByUncertainty.has(observation.observationId))
          .sort((a, b) => (b.confidence || 0) - (a.confidence || 0) || a.observationId.localeCompare(b.observationId))
          .forEach((observation) => {
            if (this.tracks.size >= this.gates.maxTracks) return;
            if (observation.confidence !== null && observation.confidence < this.gates.minNewTrackConfidence) return;
            if (observation.confidence === null && observation.state !== STATES.TRACKED) return;
            this.createTrack(observation, mediaTime);
          });
        this.lastMediaTime = mediaTime;
        const players = Array.from(this.tracks.values()).sort((a, b) => a.trackId.localeCompare(b.trackId)).map((track) => this.playerView(track, mediaTime, ambiguousTrackIds.has(track.trackId)));
        const associationView = {
          maxTracks: this.gates.maxTracks,
          gates: copy(this.gates),
          matched: association.best.matches.filter((match) => !ambiguousTrackIds.has(match.trackId)).map((match) => ({ trackId: match.trackId, observationId: match.observationId })),
          ambiguousTrackIds: Array.from(ambiguousTrackIds).sort(),
          ambiguousObservationIds: Array.from(association.ambiguousObservationIds).sort(),
          identityRisk: ambiguousTrackIds.size ? 'likely-id-switch-or-crossover' : 'none',
          events
        };
        const result = resultShape({
          sessionId: this.sessionId,
          requestId,
          mediaTime,
          state: trackingState(players, observations.length),
          players,
          observations,
          duplicates: deduped.duplicates,
          invalidObservations: deduped.invalid || [],
          association: associationView
        });
        return { accepted: true, reason: 'processed', result };
      }

      snapshot(requestId, mediaTime, observations = [], duplicates = [], association = {}, accepted = false, invalidObservations = []) {
        const players = Array.from(this.tracks.values()).sort((a, b) => a.trackId.localeCompare(b.trackId)).map((track) => this.playerView(track, this.lastMediaTime === -Infinity ? mediaTime : this.lastMediaTime, true));
        return resultShape({ sessionId: this.sessionId, requestId, mediaTime, state: trackingState(players, observations.length), players, observations, duplicates, invalidObservations, association, accepted, reason: association.reason || 'not-processed' });
      }

      update(input) { return this.processFrame(input); }
      associate(input) { return this.processFrame(input); }
    }

    function unknownTrackingResult({ sessionId = 'unknown-session', requestId = 'unknown-request', mediaTime = 0, detector, source, reason = 'no-detections' } = {}) {
      return {
        schema: TRACKING_SCHEMA,
        version: VERSION,
        sessionId,
        requestId,
        mediaTime,
        state: STATES.UNKNOWN,
        players: [],
        observations: [],
        duplicateObservations: [],
        invalidObservations: [],
        detector: identity(detector, 'unknown-detector', 'pose-detector'),
        source: identity(source, 'unknown-source', 'frame-source'),
        association: { method: 'gated-motion-box-keypoint-v1', maxTracks: DEFAULT_GATES.maxTracks, gates: copy(DEFAULT_GATES), identityRisk: 'none' },
        accepted: true,
        reason
      };
    }

    function validKeypointArray(keypoints) {
      if (!Array.isArray(keypoints)) return false;
      const names = new Set();
      return keypoints.every((point) => {
        if (!isObject(point) || !nonEmptyString(point.name) || names.has(point.name) ||
            !finite(point.x) || !finite(point.y) || point.x < 0 || point.x > 1 || point.y < 0 || point.y > 1) return false;
        names.add(point.name);
        return point.confidence === null || (finite(point.confidence) && point.confidence >= 0 && point.confidence <= 1);
      });
    }

    function isTrackingResult(value) {
      return isObject(value) && value.schema === TRACKING_SCHEMA && value.version === VERSION &&
        nonEmptyString(value.sessionId) && nonEmptyString(value.requestId) && finite(value.mediaTime) && value.mediaTime >= 0 &&
        Object.values(STATES).includes(value.state) && Array.isArray(value.players) && Array.isArray(value.observations) &&
        value.observations.every(isPoseObservation) && value.players.every((player) => isObject(player) && nonEmptyString(player.trackId) &&
          Object.values(STATES).includes(player.state) && (player.confidence === null || (finite(player.confidence) && player.confidence >= 0 && player.confidence <= 1)) &&
          validateBox(player.bbox) && validKeypointArray(player.keypoints) && validateIdentity(player.detector) && validateIdentity(player.source) &&
          (player.state !== STATES.TRACKED || (player.bbox !== null && player.confidence !== null)));
    }

    return Object.freeze({
      OBSERVATION_SCHEMA,
      TRACKING_SCHEMA,
      VERSION,
      STATES,
      DEFAULT_GATES,
      normalizePoseObservation,
      normalizeObservation: normalizePoseObservation,
      normalizeObservations: (values, options = {}) => {
        const normalized = (Array.isArray(values) ? values : []).map((value, index) => normalizePoseObservation(value, Object.assign({}, options, { observationId: value?.observationId || value?.id || `${options.requestId || 'unknown-request'}:pose-${index}` })));
        const valid = normalized.filter(isPoseObservation);
        return Object.assign(deduplicateObservations(valid, options.duplicateIoU || DEFAULT_GATES.duplicateIoU), { invalid: normalized.filter((value) => !isPoseObservation(value)) });
      },
      isPoseObservation,
      isObservation: isPoseObservation,
      validatePoseObservation: isPoseObservation,
      unknownTrackingResult,
      isTrackingResult,
      SessionPlayerTracker,
      SessionLocalTracker: SessionPlayerTracker,
      PlayerTracker: SessionPlayerTracker,
      createSessionTracker: (options) => new SessionPlayerTracker(options),
      boxIoU,
      keypointEvidence
    });
  }));

/* src/extension/common/frame-transport.js */
  /* global globalThis */
  (function installFrameTransport(root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    root.BSOFrameTransport = api;
  }(typeof globalThis === 'object' ? globalThis : self, function frameTransportFactory() {
    'use strict';

    const SERIALIZABLE_FORMAT = 'rgba-array-v1';
    const BITMAP_FORMAT = 'image-bitmap';
    // The production pose model reads a 256x256 input. Capping the serialized
    // frame at a 256px long edge (256x144 for 16:9) keeps the model input
    // usable while bounding message size; the pixel bound below is only a
    // safety net for extreme aspect ratios.
    const DEFAULT_MAX_LONG_EDGE = 256;
    const DEFAULT_MAX_PIXELS = 65536;

    function positiveInteger(value) {
      return Number.isInteger(value) && value > 0;
    }

    function manifestFor(chromeApi) {
      if (!chromeApi?.runtime || typeof chromeApi.runtime.getManifest !== 'function') return null;
      try { return chromeApi.runtime.getManifest(); } catch (_) { return null; }
    }

    /**
     * Structured-clone messaging is an optional channel capability, not a
     * stable-channel manifest assumption. The public manifest deliberately
     * omits message_serialization because Chrome stable reports it as a Canary-
     * only manifest key. A future channel may opt in explicitly and retain the
     * ImageBitmap path without changing capture or analyzer contracts.
     */
    function supportsStructuredClone(chromeApi) {
      return manifestFor(chromeApi)?.message_serialization === 'structured_clone';
    }

    function selectTransport(chromeApi) {
      return supportsStructuredClone(chromeApi) ? BITMAP_FORMAT : SERIALIZABLE_FORMAT;
    }

    function targetDimensions(width, height, { maxPixels = DEFAULT_MAX_PIXELS, maxLongEdge = DEFAULT_MAX_LONG_EDGE } = {}) {
      if (!positiveInteger(width) || !positiveInteger(height)) throw new TypeError('frame dimensions must be positive integers');
      const limit = positiveInteger(maxPixels) ? maxPixels : DEFAULT_MAX_PIXELS;
      const edge = positiveInteger(maxLongEdge) ? maxLongEdge : DEFAULT_MAX_LONG_EDGE;
      const scale = Math.min(1, Math.sqrt(limit / (width * height)), edge / Math.max(width, height));
      let targetWidth = Math.max(1, Math.round(width * scale));
      let targetHeight = Math.max(1, Math.round(height * scale));
      while (targetWidth * targetHeight > limit) {
        if (targetWidth >= targetHeight && targetWidth > 1) targetWidth -= 1;
        else if (targetHeight > 1) targetHeight -= 1;
        else break;
      }
      while (Math.max(targetWidth, targetHeight) > edge) {
        if (targetWidth >= targetHeight && targetWidth > 1) targetWidth -= 1;
        else if (targetHeight > 1) targetHeight -= 1;
        else break;
      }
      return { width: targetWidth, height: targetHeight };
    }

    function createCanvas(width, height, environment) {
      const source = environment || globalThis;
      const Canvas = source && source.OffscreenCanvas;
      if (typeof Canvas === 'function') return new Canvas(width, height);
      if (source?.document && typeof source.document.createElement === 'function') {
        const canvas = source.document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        return canvas;
      }
      return null;
    }

    /**
     * Convert the captured bitmap to a bounded plain object for Chrome stable's
     * default JSON extension messaging. This keeps ImageBitmap as the capture
     * primitive, but never sends an object that stable JSON serialization would
     * silently turn into `{}`. The fixture analyzer only needs sampled pixels,
     * so the fallback is intentionally capped rather than sending a full-size
     * video frame through the service worker. The bound is a 256px long edge,
     * which is the production pose model's input width.
     */
    async function toSerializableFrame(frame, {
      environment = globalThis,
      maxPixels = DEFAULT_MAX_PIXELS,
      maxLongEdge = DEFAULT_MAX_LONG_EDGE
    } = {}) {
      if (!frame || !positiveInteger(frame.width) || !positiveInteger(frame.height)) {
        throw new TypeError('captured frame dimensions are unavailable');
      }
      const dimensions = targetDimensions(frame.width, frame.height, { maxPixels, maxLongEdge });
      const canvas = createCanvas(dimensions.width, dimensions.height, environment);
      if (!canvas || typeof canvas.getContext !== 'function') {
        throw new Error('frame serialization canvas unavailable');
      }
      const context = canvas.getContext('2d', { willReadFrequently: true });
      if (!context || typeof context.drawImage !== 'function' || typeof context.getImageData !== 'function') {
        throw new Error('frame serialization pixel read unavailable');
      }
      context.drawImage(frame, 0, 0, dimensions.width, dimensions.height);
      const image = context.getImageData(0, 0, dimensions.width, dimensions.height);
      if (!image || !image.data || image.data.length !== dimensions.width * dimensions.height * 4) {
        throw new Error('frame serialization returned invalid RGBA data');
      }
      return {
        frame: {
          width: dimensions.width,
          height: dimensions.height,
          data: Array.from(image.data)
        },
        frameFormat: SERIALIZABLE_FORMAT,
        transferables: [],
        releaseSource: true,
        sourceDimensions: { width: frame.width, height: frame.height }
      };
    }

    async function prepareFrame(frame, {
      mode = SERIALIZABLE_FORMAT,
      environment = globalThis,
      maxPixels = DEFAULT_MAX_PIXELS,
      maxLongEdge = DEFAULT_MAX_LONG_EDGE
    } = {}) {
      if (mode === BITMAP_FORMAT) {
        return {
          frame,
          frameFormat: BITMAP_FORMAT,
          transferables: [frame],
          releaseSource: false,
          sourceDimensions: { width: frame?.width || 0, height: frame?.height || 0 }
        };
      }
      return toSerializableFrame(frame, { environment, maxPixels, maxLongEdge });
    }

    return Object.freeze({
      SERIALIZABLE_FORMAT,
      BITMAP_FORMAT,
      DEFAULT_MAX_LONG_EDGE,
      DEFAULT_MAX_PIXELS,
      supportsStructuredClone,
      selectTransport,
      targetDimensions,
      toSerializableFrame,
      prepareFrame
    });
  }));

/* src/extension/common/capabilities.js */
  /* global globalThis, BSOProtocol, BSOFrameTransport */
  (function installCapabilities(root, factory) {
    const api = factory(root.BSOProtocol, root.BSOFrameTransport);
    if (typeof module === 'object' && module.exports) module.exports = api;
    root.BSOCapabilities = api;
  }(typeof globalThis === 'object' ? globalThis : self, function capabilitiesFactory(protocol, frameTransportApi) {
    'use strict';

    function detectCapture(video, environment = globalThis) {
      const hasFrameCallback = Boolean(video && typeof video.requestVideoFrameCallback === 'function');
      const hasBitmap = typeof environment.createImageBitmap === 'function';
      if (hasFrameCallback && hasBitmap) return { mode: 'request-video-frame-callback', available: true, fallback: null };
      if (hasBitmap) return { mode: 'timer-fallback', available: true, fallback: 'requestVideoFrameCallback-unavailable' };
      return { mode: 'unavailable', available: false, fallback: 'createImageBitmap-unavailable' };
    }

    function detectRuntime(chromeApi = globalThis.chrome, video, environment = globalThis) {
      const capture = detectCapture(video, environment);
      const offscreen = Boolean(chromeApi && chromeApi.offscreen && typeof chromeApi.offscreen.createDocument === 'function');
      const fallbacks = [];
      if (capture.fallback) fallbacks.push(capture.fallback);
      if (!offscreen) fallbacks.push('offscreen-document-unavailable');
      const frameTransport = frameTransportApi && typeof frameTransportApi.selectTransport === 'function'
        ? frameTransportApi.selectTransport(chromeApi)
        : 'image-bitmap';
      return protocol.createCapabilityReport({
        sessionId: 'capability-probe',
        capture: capture.mode,
        transferableFrames: frameTransport === 'image-bitmap' && (typeof environment.ImageBitmap === 'function' || typeof environment.VideoFrame === 'function'),
        frameTransport,
        offscreen,
        inference: false,
        analyzer: 'none',
        fallbacks,
        reason: capture.available ? '' : 'Capture cannot produce frame samples in this browser'
      });
    }

    return Object.freeze({ detectCapture, detectRuntime });
  }));

/* src/extension/common/synchronization.js */
  /* global globalThis */
  (function installSynchronization(root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    root.BSOSynchronization = api;
  }(typeof globalThis === 'object' ? globalThis : self, function synchronizationFactory() {
    'use strict';

    const EPSILON = 1e-4;

    function validResult(result) {
      return result && typeof result.sessionId === 'string' && result.sessionId.length > 0 &&
        typeof result.mediaTime === 'number' && Number.isFinite(result.mediaTime) && result.mediaTime >= 0;
    }

    /**
     * Pure public selector used by the renderer and tests. Results newer than the
     * current media timestamp are held, not displayed. A displayed result is
     * never replaced by an older timestamp or by another video session.
     */
    function selectSynchronizedResult(results, currentMediaTime, sessionId, lastDisplayedMediaTime = -Infinity) {
      if (!Array.isArray(results) || !Number.isFinite(currentMediaTime) || currentMediaTime < 0) {
        return { result: null, ageSeconds: null, stale: true, reason: 'invalid-clock' };
      }
      const eligible = results
        .filter((result) => validResult(result) && result.sessionId === sessionId)
        .filter((result) => result.mediaTime <= currentMediaTime + EPSILON)
        .filter((result) => result.mediaTime + EPSILON >= lastDisplayedMediaTime)
        .sort((a, b) => (b.mediaTime - a.mediaTime) || String(b.requestId || '').localeCompare(String(a.requestId || '')));
      const result = eligible[0] || null;
      return {
        result,
        ageSeconds: result ? Math.max(0, currentMediaTime - result.mediaTime) : null,
        stale: !result,
        reason: result ? 'eligible' : 'no-result-at-or-before-media-time'
      };
    }

    class MediaTimestampSynchronizer {
      constructor({ sessionId, staleAfterSeconds = 1.5, onDisplay = () => {}, onStatus = () => {} } = {}) {
        if (!sessionId) throw new TypeError('sessionId is required');
        this.sessionId = sessionId;
        this.staleAfterSeconds = staleAfterSeconds;
        this.onDisplay = onDisplay;
        this.onStatus = onStatus;
        this.pending = [];
        this.displayed = null;
        this.currentMediaTime = null;
        this.lastDisplayedMediaTime = -Infinity;
      }

      reset(sessionId = this.sessionId, reason = 'reset') {
        this.sessionId = sessionId;
        this.pending = [];
        this.displayed = null;
        this.currentMediaTime = null;
        this.lastDisplayedMediaTime = -Infinity;
        this.onStatus({ type: 'synchronizer-reset', reason, sessionId });
      }

      ingest(result) {
        if (!validResult(result) || result.sessionId !== this.sessionId) return false;
        if (this.displayed && result.mediaTime + EPSILON < this.lastDisplayedMediaTime) return false;
        if (this.pending.some((item) => item.requestId && item.requestId === result.requestId)) return false;
        this.pending.push(result);
        return true;
      }

      update(currentMediaTime) {
        if (!Number.isFinite(currentMediaTime) || currentMediaTime < 0) {
          this.onStatus({ type: 'synchronizer-status', status: 'invalid-clock' });
          return { result: this.displayed, ageSeconds: null, stale: true, reason: 'invalid-clock' };
        }
        if (this.currentMediaTime !== null && currentMediaTime + EPSILON < this.currentMediaTime) {
          this.pending = [];
          this.displayed = null;
          this.lastDisplayedMediaTime = -Infinity;
          this.onStatus({ type: 'synchronizer-status', status: 'timeline-reset', from: this.currentMediaTime, to: currentMediaTime });
        }
        this.currentMediaTime = currentMediaTime;
        const selection = selectSynchronizedResult(this.pending, currentMediaTime, this.sessionId, this.lastDisplayedMediaTime);
        if (selection.result) {
          this.displayed = selection.result;
          this.lastDisplayedMediaTime = selection.result.mediaTime;
          this.pending = this.pending.filter((item) => item.mediaTime > selection.result.mediaTime + EPSILON);
          this.onDisplay({ result: this.displayed, ageSeconds: selection.ageSeconds, stale: false });
        } else if (this.displayed) {
          const ageSeconds = Math.max(0, currentMediaTime - this.displayed.mediaTime);
          const view = { result: this.displayed, ageSeconds, stale: ageSeconds > this.staleAfterSeconds, reason: 'retained-while-inference-lags' };
          this.onDisplay(view);
          return view;
        }
        const view = { ...selection, result: selection.result || this.displayed };
        if (view.stale) this.onStatus({ type: 'synchronizer-status', status: 'awaiting-result', mediaTime: currentMediaTime });
        return view;
      }
    }

    return Object.freeze({
      EPSILON,
      selectSynchronizedResult,
      MediaTimestampSynchronizer
    });
  }));

/* src/extension/content/capture.js */
  /* global globalThis, BSOProtocol, BSOCapabilities, BSOFrameTransport */
  (function installCapture(root, factory) {
    const api = factory(root.BSOProtocol, root.BSOCapabilities, root.BSOFrameTransport);
    if (typeof module === 'object' && module.exports) module.exports = api;
    root.BSOCapture = api;
  }(typeof globalThis === 'object' ? globalThis : self, function captureFactory(protocol, capabilityApi, frameTransportApi) {
    'use strict';

    class VideoCapture {
      constructor({
        video,
        sessionId,
        sendSample = () => {},
        onMediaTime = () => {},
        onStatus = () => {},
        environment = globalThis,
        minWallIntervalMs = 250,
        minMediaIntervalSeconds = 0.1,
        fallbackIntervalMs = 250,
        maxInFlight = 1,
        frameTransport = 'image-bitmap',
        prepareFrame = null
      } = {}) {
        if (!video || !sessionId) throw new TypeError('video and sessionId are required');
        if (!Number.isInteger(maxInFlight) || maxInFlight < 1) throw new TypeError('maxInFlight must be a positive integer');
        this.video = video;
        this.sessionId = sessionId;
        this.sendSample = sendSample;
        this.onMediaTime = onMediaTime;
        this.onStatus = onStatus;
        this.environment = environment;
        this.minWallIntervalMs = minWallIntervalMs;
        this.minMediaIntervalSeconds = minMediaIntervalSeconds;
        this.fallbackIntervalMs = fallbackIntervalMs;
        this.maxInFlight = maxInFlight;
        this.frameTransport = frameTransport;
        this.prepareFrame = typeof prepareFrame === 'function' ? prepareFrame : null;
        this.active = false;
        this.mode = 'unavailable';
        this.callbackHandle = null;
        this.fallbackTimer = null;
        this.sampleNumber = 0;
        this.lastSampleWall = -Infinity;
        this.lastSampleMediaTime = -Infinity;
        this.inFlightCount = 0;
        this.inFlight = false;
        this.captureGeneration = 0;
        this.backpressureNotified = false;
      }

      start() {
        if (this.active) return;
        this.active = true;
        const capability = capabilityApi.detectCapture(this.video, this.environment);
        this.mode = capability.mode;
        this.onStatus({ type: 'capture-capability', mode: this.mode, fallback: capability.fallback, frameTransport: this.frameTransport });
        if (!capability.available) return;
        if (this.mode === 'request-video-frame-callback') {
          this.scheduleVideoFrameCallback();
        } else {
          this.scheduleFallbackCapture();
        }
      }

      stop() {
        this.active = false;
        this.captureGeneration += 1;
        if (this.fallbackTimer !== null) {
          const clear = this.environment.clearTimeout || clearTimeout;
          clear(this.fallbackTimer);
          this.fallbackTimer = null;
        }
        // requestVideoFrameCallback has no cancellation API. The active/video
        // and generation checks in the callback make a queued callback harmless.
        this.callbackHandle = null;
        this.backpressureNotified = false;
      }

      scheduleVideoFrameCallback() {
        if (!this.active || this.mode !== 'request-video-frame-callback') return;
        const callback = (now, metadata) => this.handleVideoFrame(now, metadata);
        this.callbackHandle = this.video.requestVideoFrameCallback(callback);
      }

      handleVideoFrame(now, metadata = {}) {
        if (!this.active || this.mode !== 'request-video-frame-callback') return;
        const mediaTime = Number.isFinite(metadata.mediaTime)
          ? metadata.mediaTime
          : Number.isFinite(this.video.currentTime) ? this.video.currentTime : null;
        if (mediaTime !== null) {
          this.onMediaTime(mediaTime, { mode: this.mode, metadata });
          this.maybeCapture(mediaTime, Number.isFinite(now) ? now : Date.now(), metadata);
        }
        this.scheduleVideoFrameCallback();
      }

      scheduleFallbackCapture() {
        if (!this.active || this.mode !== 'timer-fallback') return;
        const schedule = this.environment.setTimeout || setTimeout;
        this.fallbackTimer = schedule(() => {
          this.fallbackTimer = null;
          const mediaTime = Number.isFinite(this.video.currentTime) ? this.video.currentTime : null;
          if (mediaTime !== null) {
            const now = Date.now();
            this.onMediaTime(mediaTime, { mode: this.mode, metadata: {} });
            this.maybeCapture(mediaTime, now, {});
          }
          this.scheduleFallbackCapture();
        }, this.fallbackIntervalMs);
      }

      maybeCapture(mediaTime, wallTime, metadata) {
        if (!this.active) return;
        if (this.inFlightCount >= this.maxInFlight) {
          if (!this.backpressureNotified) {
            this.backpressureNotified = true;
            this.onStatus({
              type: 'capture-status',
              status: 'backpressure',
              inFlight: this.inFlightCount,
              maxInFlight: this.maxInFlight,
              message: 'Frame sample held back while the local analyzer is busy'
            });
          }
          return;
        }
        if (mediaTime + 1e-4 < this.lastSampleMediaTime) {
          this.lastSampleMediaTime = -Infinity;
          this.lastSampleWall = -Infinity;
          this.onStatus({ type: 'capture-status', status: 'timeline-reset', mediaTime });
        }
        if (wallTime - this.lastSampleWall < this.minWallIntervalMs &&
            mediaTime - this.lastSampleMediaTime < this.minMediaIntervalSeconds) return;
        if (typeof this.environment.createImageBitmap !== 'function') return;
        const width = Number.isInteger(metadata.width) && metadata.width > 0
          ? metadata.width
          : this.video.videoWidth;
        const height = Number.isInteger(metadata.height) && metadata.height > 0
          ? metadata.height
          : this.video.videoHeight;
        if (!Number.isInteger(width) || width < 1 || !Number.isInteger(height) || height < 1) {
          this.onStatus({ type: 'capture-error', message: 'Video dimensions are unavailable' });
          return;
        }
        this.inFlightCount += 1;
        this.inFlight = true;
        const generation = this.captureGeneration;
        let prepared = null;
        let sourceFrame = null;
        let sourceReleased = false;
        Promise.resolve(this.environment.createImageBitmap(this.video)).then((frame) => {
          sourceFrame = frame;
          if (!this.active || generation !== this.captureGeneration || this.mode === 'unavailable') {
            if (frame && typeof frame.close === 'function') {
              frame.close();
              sourceReleased = true;
            }
            return null;
          }
          const prepare = this.prepareFrame || (frameTransportApi && typeof frameTransportApi.prepareFrame === 'function'
            ? (capturedFrame) => frameTransportApi.prepareFrame(capturedFrame, {
              mode: this.frameTransport,
              environment: this.environment
            })
            : (capturedFrame) => ({
              frame: capturedFrame,
              frameFormat: 'image-bitmap',
              transferables: [capturedFrame],
              releaseSource: false
            }));
          return Promise.resolve(prepare(frame, { width, height, mediaTime })).then((value) => {
            prepared = value;
            if (!prepared || !prepared.frame) throw new Error('frame transport produced no frame');
            if (!this.active || generation !== this.captureGeneration || this.mode === 'unavailable') return null;
            const requestId = `${this.sessionId}:${++this.sampleNumber}`;
            const sample = protocol.createFrameSample({
              sessionId: this.sessionId,
              requestId,
              mediaTime,
              // rVFC's `now` is monotonic; capturedAt is wall-clock metadata.
              capturedAt: Date.now(),
              width: Number.isInteger(prepared.frame.width) && prepared.frame.width > 0 ? prepared.frame.width : width,
              height: Number.isInteger(prepared.frame.height) && prepared.frame.height > 0 ? prepared.frame.height : height,
              frame: prepared.frame,
              frameFormat: prepared.frameFormat || this.frameTransport
            });
            this.lastSampleWall = wallTime;
            this.lastSampleMediaTime = mediaTime;
            const delivered = this.sendSample(sample.message, prepared.transferables || sample.transferables);
            if (delivered === false && prepared.frame && typeof prepared.frame.close === 'function') {
              prepared.frame.close();
              if (prepared.frame === sourceFrame) sourceReleased = true;
            }
            this.backpressureNotified = false;
            return delivered;
          });
        }).catch((error) => {
          this.onStatus({ type: 'capture-error', message: error instanceof Error ? error.message : String(error) });
        }).finally(() => {
          // The stable-channel fallback sends a plain RGBA object, so the
          // original ImageBitmap must be released after conversion. In the
          // structured-clone path ownership moves to the offscreen analyzer.
          if (!sourceReleased && sourceFrame && (!prepared || prepared.releaseSource) && typeof sourceFrame.close === 'function') sourceFrame.close();
          this.inFlightCount = Math.max(0, this.inFlightCount - 1);
          this.inFlight = this.inFlightCount > 0;
        });
      }
    }

    return Object.freeze({ VideoCapture });
  }));

/* src/extension/content/video-discovery.js */
  /* global globalThis */
  (function installVideoDiscovery(root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    root.BSOVideoDiscovery = api;
  }(typeof globalThis === 'object' ? globalThis : self, function videoDiscoveryFactory() {
    'use strict';

    const BADMINTON_TERMS = Object.freeze([
      ['badminton', 1],
      ['shuttlecock', 1],
      ['shuttle cock', 1],
      ['bwf', 0.85],
      ['thomas cup', 0.85],
      ['uber cup', 0.85],
      ['sudirman cup', 0.85],
      ['all england badminton', 0.85],
      ['world badminton', 0.55]
    ]);

    function visibleVideo(video) {
      if (!video || typeof video.getBoundingClientRect !== 'function') return false;
      const rect = video.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0 && video.isConnected !== false;
    }

    function cleanTitle(value) {
      return String(value || '').replace(/\s*[-|]\s*YouTube\s*$/i, '').trim();
    }

    function metaContent(documentRef, selectors) {
      if (!documentRef || typeof documentRef.querySelector !== 'function') return '';
      for (const selector of selectors) {
        const node = documentRef.querySelector(selector);
        const content = node && typeof node.getAttribute === 'function' ? node.getAttribute('content') : '';
        if (content && String(content).trim()) return String(content).trim();
      }
      return '';
    }

    function extractVideoMetadata(documentRef = globalThis.document, video = null, windowRef = globalThis) {
      const location = windowRef && windowRef.location;
      const title = cleanTitle(documentRef && documentRef.title);
      const channel = metaContent(documentRef, ['meta[itemprop="channelName"]', 'meta[name="channelName"]']);
      const description = metaContent(documentRef, ['meta[name="description"]', 'meta[itemprop="description"]']);
      const keywords = metaContent(documentRef, ['meta[name="keywords"]', 'meta[itemprop="keywords"]']);
      const category = metaContent(documentRef, ['meta[itemprop="genre"]', 'meta[name="category"]']);
      const text = [title, channel, description, keywords, category].filter(Boolean).join(' ');
      const detection = detectBadmintonVideo({ title, channel, description, keywords, category, text });
      const duration = video && Number.isFinite(Number(video.duration)) && Number(video.duration) >= 0
        ? Number(video.duration)
        : null;
      return {
        url: location && /^https?:/.test(String(location.href || '')) ? String(location.href) : null,
        title: title || null,
        channel: channel || null,
        description: description || null,
        keywords: keywords || null,
        category: category || null,
        duration,
        badmintonDetected: detection.detected,
        badmintonDetectionState: detection.state,
        badmintonConfidence: detection.confidence,
        badmintonSignals: detection.signals
      };
    }

    function detectBadmintonVideo(metadata = {}) {
      const fields = ['title', 'channel', 'description', 'keywords', 'category'];
      const values = metadata.text
        ? [String(metadata.text).toLowerCase()]
        : fields.map((field) => String(metadata[field] || '').toLowerCase()).filter(Boolean);
      const text = values.join(' ');
      const signals = BADMINTON_TERMS.filter(([term]) => text.includes(term)).map(([term]) => term);
      const score = BADMINTON_TERMS.reduce((total, [term, weight]) => total + (text.includes(term) ? weight : 0), 0);
      const confidence = Math.min(1, score);
      return {
        detected: signals.length > 0,
        state: signals.length > 0 ? 'detected' : 'unconfirmed',
        confidence,
        signals
      };
    }

    function isBadmintonVideo(metadata = {}) {
      return detectBadmintonVideo(metadata).detected;
    }

    function isYouTubeWatchUrl(url) {
      return /^https?:\/\/(?:www\.|m\.)?youtube\.com\/(?:watch|live\/[a-z0-9_-]+\/?)(?:[?#]|$)/i.test(String(url || ''));
    }

    function findVideo(documentRef = globalThis.document) {
      if (!documentRef || typeof documentRef.querySelectorAll !== 'function') return null;
      const videos = Array.from(documentRef.querySelectorAll('video'));
      const connected = videos.filter((video) => video.isConnected !== false);
      const visible = connected.filter(visibleVideo);
      return (visible.length ? visible : connected)[0] || null;
    }

    class VideoDiscovery {
      constructor({ documentRef = globalThis.document, windowRef = globalThis.window, onVideo = () => {}, onNavigation = () => {}, onMetadata = () => {} } = {}) {
        this.document = documentRef;
        this.window = windowRef;
        this.onVideo = onVideo;
        this.onNavigation = onNavigation;
        this.onMetadata = onMetadata;
        this.video = null;
        this.metadata = null;
        this.observer = null;
        this.timer = null;
        this.started = false;
        this.listeners = [];
        this.navigationToken = 0;
      }

      start() {
        if (this.started) return;
        this.started = true;
        const MutationObserverImpl = this.window && this.window.MutationObserver
          ? this.window.MutationObserver
          : typeof MutationObserver === 'function' ? MutationObserver : null;
        if (this.document && MutationObserverImpl) {
          this.observer = new MutationObserverImpl(() => this.scheduleScan('dom-change'));
          this.observer.observe(this.document, { childList: true, subtree: true });
        }
        this.addListener('yt-navigate-start', () => this.navigate('youtube-spa-start'));
        this.addListener('yt-navigate-finish', () => {
          this.navigate('youtube-spa-finish');
          this.scheduleScan('youtube-spa-finish');
        });
        this.addListener('popstate', () => this.navigate('history-navigation'));
        this.addListener('hashchange', () => this.navigate('hash-navigation'));
        this.scheduleScan('initial');
      }

      stop() {
        this.started = false;
        if (this.observer) this.observer.disconnect();
        this.observer = null;
        if (this.timer !== null) clearTimeout(this.timer);
        this.timer = null;
        for (const [name, listener] of this.listeners) {
          if (this.window && this.window.removeEventListener) this.window.removeEventListener(name, listener);
        }
        this.listeners = [];
        if (this.video) this.onVideo(null, 'stopped');
        if (this.metadata) this.onMetadata(null, 'stopped');
        this.video = null;
        this.metadata = null;
      }

      addListener(name, listener) {
        if (this.window && this.window.addEventListener) {
          this.window.addEventListener(name, listener);
          this.listeners.push([name, listener]);
        }
      }

      navigate(reason) {
        this.navigationToken += 1;
        this.onNavigation({ reason, token: this.navigationToken });
        if (this.video) {
          this.onVideo(null, reason);
          this.video = null;
        }
        if (this.metadata) {
          this.onMetadata(null, reason);
          this.metadata = null;
        }
      }

      scheduleScan(reason) {
        if (!this.started || this.timer !== null) return;
        this.timer = setTimeout(() => {
          this.timer = null;
          this.scan(reason);
        }, 0);
      }

      scan(reason = 'scan') {
        if (!this.started) return;
        const candidate = findVideo(this.document);
        if (candidate !== this.video) {
          if (this.video) this.onVideo(null, 'video-replaced');
          this.video = candidate;
          this.onVideo(candidate, candidate ? reason : 'video-unavailable');
        }
        const metadata = candidate ? extractVideoMetadata(this.document, candidate, this.window) : null;
        if (JSON.stringify(metadata) !== JSON.stringify(this.metadata)) {
          this.metadata = metadata;
          this.onMetadata(metadata, reason);
        }
      }
    }

    return Object.freeze({
      BADMINTON_TERMS,
      VideoDiscovery,
      detectBadmintonVideo,
      extractVideoMetadata,
      findVideo,
      isBadmintonVideo,
      isYouTubeWatchUrl,
      visibleVideo
    });
  }));

/* src/extension/content/runtime.js */
  /* global globalThis, BSOProtocol, BSOSynchronization, BSOCapabilities, BSOFrameTransport, BSOCapture, BSOVideoDiscovery */
  (function installRuntime(root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    root.BSORuntime = api;
  }(typeof globalThis === 'object' ? globalThis : self, function runtimeFactory() {
    'use strict';

    class RuntimeBridge {
      constructor({
        chromeApi = globalThis.chrome,
        onMessage = () => {},
        onStatus = () => {},
        supportsTransferList = true
      } = {}) {
        this.chrome = chromeApi;
        this.onMessage = onMessage;
        this.onStatus = onStatus;
        this.supportsTransferList = supportsTransferList;
        this.transferFallbackReported = false;
        this.port = null;
        this.sessionId = null;
      }

      start(sessionId, capabilities) {
        this.sessionId = sessionId;
        this.transferFallbackReported = false;
        if (!this.chrome || !this.chrome.runtime || typeof this.chrome.runtime.connect !== 'function') {
          this.onStatus({ type: 'bridge-unavailable', reason: 'runtime-connect-unavailable' });
          return false;
        }
        try {
          this.port = this.chrome.runtime.connect({ name: 'bso-runtime-v1' });
          if (this.port.onMessage && this.port.onMessage.addListener) this.port.onMessage.addListener((message) => this.onMessage(message));
          if (this.port.onDisconnect && this.port.onDisconnect.addListener) {
            this.port.onDisconnect.addListener(() => {
              this.onStatus({ type: 'bridge-disconnected', reason: 'service-worker-disconnected' });
            });
          }
          this.post(BSOProtocol.createSessionStart({
            sessionId,
            pageUrl: typeof location === 'object' ? location.href : '',
            capabilities
          }));
          return true;
        } catch (error) {
          this.port = null;
          this.onStatus({ type: 'bridge-unavailable', reason: error instanceof Error ? error.message : String(error) });
          return false;
        }
      }

      post(message, transferables = []) {
        if (!this.port || typeof this.port.postMessage !== 'function') {
          this.onStatus({ type: 'bridge-unavailable', reason: 'runtime-port-not-connected' });
          return false;
        }
        try {
          // Runtime ports do not provide a transferable-list contract that is
          // safe to assume on stable Chrome. The selected frame transport sends
          // plain RGBA data there; an explicitly structured-clone-capable
          // channel may still use the ImageBitmap branch.
          if (!transferables.length || this.supportsTransferList) {
            this.port.postMessage(message, transferables);
          } else {
            this.port.postMessage(message);
            if (!this.transferFallbackReported) {
              this.transferFallbackReported = true;
              this.onStatus({ type: 'frame-transport-fallback', reason: 'mv3-runtime-port-uses-structured-clone' });
            }
          }
          return true;
        } catch (error) {
          if (transferables.length) {
            try {
              this.port.postMessage(message);
              this.onStatus({ type: 'frame-transport-fallback', reason: error instanceof Error ? error.message : String(error) });
              return true;
            } catch (_) {
              // Fall through to the explicit transport error below.
            }
          }
          this.onStatus({ type: 'frame-transport-error', reason: error instanceof Error ? error.message : String(error) });
          return false;
        }
      }

      sendFrameSample(message, transferables) {
        if (!BSOProtocol.isFrameSample(message) || message.sessionId !== this.sessionId) {
          this.onStatus({ type: 'frame-rejected', reason: 'invalid-frame-sample' });
          return false;
        }
        return this.post(message, transferables);
      }

      end(reason = 'detached') {
        if (this.port && this.sessionId) {
          this.post(BSOProtocol.createSessionEnd({ sessionId: this.sessionId, reason }));
          if (typeof this.port.disconnect === 'function') this.port.disconnect();
        }
        this.port = null;
        this.sessionId = null;
      }
    }

    class RuntimeController {
      constructor({
        documentRef = globalThis.document,
        windowRef = globalThis.window,
        chromeApi = globalThis.chrome,
        // The design-system content UI owns the visible overlay. Keeping this
        // boundary null by default prevents the retired plain-text status layer
        // from appearing when a controller is constructed directly.
        overlay = null,
        bridge = null,
        onRuntimeMessage = () => {},
        onRuntimeStatus = () => {},
        onRuntimeView = () => {},
        onSessionReset = () => {}
      } = {}) {
        this.document = documentRef;
        this.window = windowRef;
        this.chrome = chromeApi;
        this.overlay = overlay;
        this.onRuntimeMessage = onRuntimeMessage;
        this.onRuntimeStatus = onRuntimeStatus;
        this.onRuntimeView = onRuntimeView;
        this.onSessionReset = onSessionReset;
        this.bridge = bridge || new RuntimeBridge({
          chromeApi,
          // Stable Chrome receives the serializable RGBA frame selected by the
          // content runtime. This bridge still accepts the ImageBitmap branch
          // for an explicitly structured-clone-capable channel.
          supportsTransferList: false,
          onMessage: (message) => this.handleMessage(message),
          onStatus: (status) => this.handleBridgeStatus(status)
        });
        this.discovery = null;
        this.video = null;
        this.capture = null;
        this.rateListener = null;
        this.pauseListener = null;
        this.playListener = null;
        this.visibilityListener = null;
        this.pagehideListener = null;
        this.metadataListener = null;
        this.sessionId = null;
        this.capabilities = null;
        this.synchronizer = null;
        this.lastMediaTime = null;
        this.paused = false;
        this.pageHidden = false;
      }

      start() {
        this.discovery = new BSOVideoDiscovery.VideoDiscovery({
          documentRef: this.document,
          windowRef: this.window,
          onVideo: (video, reason) => this.setVideo(video, reason),
          onNavigation: ({ reason }) => this.handleNavigation(reason)
        });
        this.discovery.start();
      }

      stop() {
        if (this.discovery) this.discovery.stop();
        this.discovery = null;
        this.setVideo(null, 'runtime-stopped');
      }

      handleNavigation(reason) {
        if (this.synchronizer) this.synchronizer.reset(this.sessionId, reason);
        this.lastMediaTime = null;
        this.onSessionReset(reason || 'navigation');
        if (this.overlay) this.overlay.setStatus('Navigating', 'waiting for video');
      }

      setVideo(video, reason = 'video-change') {
        if (video === this.video) return;
        this.detachVideo(reason);
        if (!video) {
          if (this.overlay) this.overlay.setStatus('Waiting', 'YouTube video unavailable');
          return;
        }
        const initiallyPaused = Boolean(video.paused);
        const initiallyHidden = Boolean(this.document && typeof this.document.visibilityState === 'string'
          && this.document.visibilityState !== 'visible');
        this.video = video;
        this.paused = false;
        this.pageHidden = false;
        this.sessionId = this.newSessionId();
        this.synchronizer = new BSOSynchronization.MediaTimestampSynchronizer({
          sessionId: this.sessionId,
          onDisplay: (view) => this.renderSynchronized(view),
          onStatus: (status) => this.handleSynchronizerStatus(status)
        });
        if (this.overlay) {
          this.overlay.attach(video);
          this.overlay.setStatus('Starting', 'local runtime');
        }
        this.rateListener = () => {
          // Read playbackRate for honest status only. Playback properties are
          // never assigned by this runtime.
          const rate = Number.isFinite(video.playbackRate) ? video.playbackRate : null;
          this.handleMediaTime(video.currentTime, { reason: 'ratechange', playbackRate: rate });
          if (this.overlay) this.overlay.setStatus('Watching', rate === null ? 'playback rate changed' : `rate ${rate}x`);
        };
        this.pauseListener = () => this.handlePause(video);
        this.playListener = () => this.handlePlay(video);
        this.visibilityListener = () => {
          if (this.document && this.document.visibilityState !== 'visible') this.handlePause(video, 'hidden');
          else this.handlePlay(video);
        };
        this.pagehideListener = () => this.handlePause(video, 'pagehide');
        this.metadataListener = () => this.overlay && this.overlay.refresh();
        video.addEventListener('ratechange', this.rateListener);
        video.addEventListener('pause', this.pauseListener);
        video.addEventListener('play', this.playListener);
        video.addEventListener('loadedmetadata', this.metadataListener);
        if (this.document && typeof this.document.addEventListener === 'function') {
          this.document.addEventListener('visibilitychange', this.visibilityListener);
        }
        if (this.window && typeof this.window.addEventListener === 'function') {
          this.window.addEventListener('pagehide', this.pagehideListener);
        }
        const captureCapability = BSOCapabilities.detectCapture(video, globalThis);
        const offscreenAvailable = Boolean(this.chrome && this.chrome.offscreen && typeof this.chrome.offscreen.createDocument === 'function');
        const frameTransport = BSOFrameTransport && typeof BSOFrameTransport.selectTransport === 'function'
          ? BSOFrameTransport.selectTransport(this.chrome)
          : 'image-bitmap';
        const capabilities = {
          capture: captureCapability.mode,
          // Stable Chrome uses the serializable RGBA fallback unless the
          // manifest explicitly opts into structured-clone messaging on a
          // channel that supports it. ImageBitmap remains the capture source in
          // both paths; only the message payload changes.
          transferableFrames: frameTransport === 'image-bitmap' && (typeof globalThis.ImageBitmap === 'function' || typeof globalThis.VideoFrame === 'function'),
          frameTransport,
          offscreen: offscreenAvailable,
          inference: false,
          analyzer: 'pending',
          transport: 'mv3-runtime-messaging'
        };
        this.capabilities = capabilities;
        this.bridge.start(this.sessionId, capabilities);
        this.capture = new BSOCapture.VideoCapture({
          video,
          sessionId: this.sessionId,
          sendSample: (message, transferables) => this.bridge.sendFrameSample(message, transferables),
          onMediaTime: (mediaTime, metadata) => this.handleMediaTime(mediaTime, metadata),
          onStatus: (status) => this.handleCaptureStatus(status),
          environment: globalThis,
          frameTransport,
          prepareFrame: BSOFrameTransport && typeof BSOFrameTransport.prepareFrame === 'function'
            ? (frame) => BSOFrameTransport.prepareFrame(frame, { mode: frameTransport, environment: globalThis })
            : null
        });
        if (initiallyPaused) this.handlePause(video, 'paused');
        else if (initiallyHidden) this.handlePause(video, 'hidden');
        else this.capture.start();
        if (reason === 'video-replaced') this.handleNavigation('video-replaced');
      }

      detachVideo(reason) {
        if (!this.video) return;
        if (this.capture) this.capture.stop();
        this.capture = null;
        if (this.rateListener) this.video.removeEventListener('ratechange', this.rateListener);
        if (this.pauseListener) this.video.removeEventListener('pause', this.pauseListener);
        if (this.playListener) this.video.removeEventListener('play', this.playListener);
        if (this.metadataListener) this.video.removeEventListener('loadedmetadata', this.metadataListener);
        if (this.visibilityListener && this.document && typeof this.document.removeEventListener === 'function') {
          this.document.removeEventListener('visibilitychange', this.visibilityListener);
        }
        if (this.pagehideListener && this.window && typeof this.window.removeEventListener === 'function') {
          this.window.removeEventListener('pagehide', this.pagehideListener);
        }
        this.rateListener = null;
        this.pauseListener = null;
        this.playListener = null;
        this.visibilityListener = null;
        this.pagehideListener = null;
        this.metadataListener = null;
        this.bridge.end(reason);
        this.video = null;
        this.sessionId = null;
        this.capabilities = null;
        this.synchronizer = null;
        this.lastMediaTime = null;
        this.paused = false;
        this.pageHidden = false;
        this.onSessionReset(reason || 'video-detached');
        if (this.overlay) this.overlay.detach();
      }

      handlePause(video = this.video, reason = 'paused') {
        if (!video || video !== this.video) return;
        if (reason === 'pagehide') this.pageHidden = true;
        if (this.paused) return;
        this.paused = true;
        if (this.capture) this.capture.stop();
        this.bridge.end(reason);
        this.sessionId = this.newSessionId();
        if (this.synchronizer) this.synchronizer.reset(this.sessionId, reason);
        this.lastMediaTime = null;
        this.onSessionReset(reason);
        const view = { result: null, ageSeconds: null, stale: true, reason };
        if (this.overlay) {
          this.overlay.setSynchronizedView(view, null);
          this.overlay.setStatus('Paused', 'waiting for playback');
        }
        this.onRuntimeView(view, null);
      }

      handlePlay(video = this.video) {
        if (!video || video !== this.video || this.pageHidden) return;
        if (this.document && typeof this.document.visibilityState === 'string'
          && this.document.visibilityState !== 'visible') return;
        if (video.paused) return;
        if (!this.paused) return;
        this.paused = false;
        this.bridge.start(this.sessionId, this.capabilities || {});
        if (this.capture) this.capture.sessionId = this.sessionId;
        if (this.capture) this.capture.start();
        if (this.overlay) this.overlay.setStatus('Watching', 'playback resumed');
      }

      handleMediaTime(mediaTime, metadata = {}) {
        if (!this.synchronizer || !Number.isFinite(mediaTime) || mediaTime < 0) return;
        this.lastMediaTime = mediaTime;
        const view = this.synchronizer.update(mediaTime);
        if (this.overlay) this.overlay.setSynchronizedView(view, mediaTime);
        this.onRuntimeView(view, mediaTime);
        if (metadata.reason === 'ratechange' && this.overlay) this.overlay.setStatus('Watching', `rate ${metadata.playbackRate}x`);
        return view;
      }

      handleMessage(message) {
        if (!message || message.sessionId !== this.sessionId) return;
        if (this.paused) return;
        if (BSOProtocol.isAnalyzerResult(message)) {
          let view = null;
          if (this.synchronizer) {
            this.synchronizer.ingest(message);
            if (this.lastMediaTime !== null) view = this.handleMediaTime(this.lastMediaTime);
          }
          // Do not bypass media-time selection before the first captured frame.
          // A result may arrive ahead of the clock; the synchronizer must hold it
          // until playback reaches its timestamp rather than exposing a future
          // pose to the UI. Direct seam consumers without a controller still
          // retain their compatibility path in src/runtime.js.
          if (!this.synchronizer || view) this.onRuntimeMessage(message, view, this.lastMediaTime);
          return;
        }
        if (BSOProtocol.isCapabilityReport(message)) {
          this.applyCapabilities(message.capabilities, message.fallbacks, message.reason);
          this.onRuntimeMessage(message);
          return;
        }
        if (message.type === BSOProtocol.TYPES.RUNTIME_STATUS) {
          this.applyCapabilities(message.capabilities || {}, [], message.reason || message.message);
          if (this.overlay && message.message) this.overlay.setStatus(message.phase || 'Runtime', message.message);
          this.onRuntimeMessage(message);
        }
      }

      applyCapabilities(capabilities, fallbacks = [], reason = '') {
        const analyzer = capabilities.analyzer || 'none';
        const label = analyzer === 'fixture-probe-v1'
          ? 'runtime integration probe (not production CV)'
          : (capabilities.inference ? analyzer : 'local analyzer unavailable');
        const fallback = fallbacks.length ? ` · ${fallbacks.join(', ')}` : '';
        if (this.overlay) this.overlay.setStatus(capabilities.inference ? 'Ready' : 'Fallback', `${label}${fallback}${reason ? ` · ${reason}` : ''}`);
      }

      handleBridgeStatus(status) {
        this.onRuntimeStatus(status);
        if (!this.overlay) return;
        const messages = {
          'bridge-unavailable': 'offscreen bridge unavailable',
          'bridge-disconnected': 'runtime disconnected',
          'frame-transport-error': 'frame transfer unavailable',
          'frame-transport-fallback': 'ImageBitmap copied by MV3 structured-clone transport',
          'frame-rejected': 'frame sample rejected'
        };
        this.overlay.setStatus('Fallback', messages[status.type] || status.reason || 'runtime fallback');
      }

      handleCaptureStatus(status) {
        this.onRuntimeStatus(status);
        if (!this.overlay) return;
        if (status.type === 'capture-capability') {
          const label = status.mode === 'request-video-frame-callback' ? 'frame callback capture' : status.mode;
          const transport = status.frameTransport ? ` · ${status.frameTransport}` : '';
          this.overlay.setStatus(status.mode === 'unavailable' ? 'Fallback' : 'Starting', label + transport);
        } else if (status.type === 'capture-error') {
          this.overlay.setStatus('Fallback', status.message);
        }
      }

      handleSynchronizerStatus(status) {
        this.onRuntimeStatus(status);
        if (!this.overlay) return;
        if (status.status === 'timeline-reset') this.overlay.setStatus('Resyncing', 'media timeline changed');
      }

      renderSynchronized(view) {
        if (this.overlay && this.lastMediaTime !== null) this.overlay.setSynchronizedView(view, this.lastMediaTime);
      }

      newSessionId() {
        if (globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function') return globalThis.crypto.randomUUID();
        return `video-${Date.now()}-${Math.random().toString(16).slice(2)}`;
      }
    }

    return Object.freeze({ RuntimeBridge, RuntimeController });
  }));

/* src/runtime.js */
  /*
   * Read-only playback boundary.
   * This adapter intentionally has no methods that can pause, seek, mute, resize,
   * replace, or restyle a video. Inference can be attached through onFrame later.
   */
  (function (root) {
    function snapshot(video) {
      if (!video) return null;
      return {
        mediaTime: Number.isFinite(video.currentTime) ? video.currentTime : 0,
        paused: Boolean(video.paused),
        muted: Boolean(video.muted),
        width: video.videoWidth || 0,
        height: video.videoHeight || 0,
        readyState: video.readyState || 0,
        playbackRate: Number.isFinite(video.playbackRate) ? video.playbackRate : 1
      };
    }

    function clientRect(value) {
      value = value || {};
      return {
        left: Number(value.left) || 0,
        top: Number(value.top) || 0,
        width: Math.max(0, Number(value.width) || 0),
        height: Math.max(0, Number(value.height) || 0)
      };
    }

    function geometryNumber(value) {
      if (!Number.isFinite(value)) return 0;
      var rounded = Math.round(value * 1e9) / 1e9;
      return Math.abs(rounded) < 1e-9 ? 0 : rounded;
    }

    function objectPositionOffset(token, freeSpace, startKeyword, endKeyword) {
      token = String(token || "50%").toLowerCase();
      if (token === "center") return freeSpace / 2;
      if (token === startKeyword) return 0;
      if (token === endKeyword) return freeSpace;
      if (/^-?\d+(?:\.\d+)?%$/.test(token)) return freeSpace * Number(token.slice(0, -1)) / 100;
      if (/^-?\d+(?:\.\d+)?px$/.test(token)) return Number(token.slice(0, -2));
      return freeSpace / 2;
    }

    /**
     * Return the rectangle occupied by captured video pixels, not merely the
     * HTMLVideoElement box. YouTube may letterbox that box with object-fit while
     * switching theater/fullscreen layouts; normalized runtime coordinates must
     * stay attached to the rendered pixels through those changes.
     */
    function videoContentRect(video, windowRef) {
      if (!video || typeof video.getBoundingClientRect !== "function") return clientRect();
      windowRef = windowRef || root;
      var elementRect = clientRect(video.getBoundingClientRect());
      var intrinsicWidth = Number(video.videoWidth);
      var intrinsicHeight = Number(video.videoHeight);
      if (!elementRect.width || !elementRect.height || !Number.isFinite(intrinsicWidth) || intrinsicWidth <= 0 || !Number.isFinite(intrinsicHeight) || intrinsicHeight <= 0) {
        return Object.assign({}, elementRect, { elementRect: elementRect, objectFit: "fill", clipped: false });
      }
      var style = windowRef && typeof windowRef.getComputedStyle === "function" ? windowRef.getComputedStyle(video) : null;
      var objectFit = String(style && style.objectFit || "fill").toLowerCase();
      var scaleX = elementRect.width / intrinsicWidth;
      var scaleY = elementRect.height / intrinsicHeight;
      var renderedWidth = elementRect.width;
      var renderedHeight = elementRect.height;
      if (objectFit === "contain" || objectFit === "scale-down") {
        var containScale = Math.min(scaleX, scaleY);
        if (objectFit === "scale-down") containScale = Math.min(1, containScale);
        renderedWidth = intrinsicWidth * containScale;
        renderedHeight = intrinsicHeight * containScale;
      } else if (objectFit === "cover") {
        var coverScale = Math.max(scaleX, scaleY);
        renderedWidth = intrinsicWidth * coverScale;
        renderedHeight = intrinsicHeight * coverScale;
      } else if (objectFit === "none") {
        renderedWidth = intrinsicWidth;
        renderedHeight = intrinsicHeight;
      }
      var position = String(style && style.objectPosition || "50% 50%").trim().split(/\s+/);
      if (position.length === 1) position.push("50%");
      var left = elementRect.left + objectPositionOffset(position[0], elementRect.width - renderedWidth, "left", "right");
      var top = elementRect.top + objectPositionOffset(position[1], elementRect.height - renderedHeight, "top", "bottom");
      var clipInsets = {
        top: geometryNumber(Math.max(0, elementRect.top - top)),
        right: geometryNumber(Math.max(0, left + renderedWidth - (elementRect.left + elementRect.width))),
        bottom: geometryNumber(Math.max(0, top + renderedHeight - (elementRect.top + elementRect.height))),
        left: geometryNumber(Math.max(0, elementRect.left - left))
      };
      return {
        left: geometryNumber(left),
        top: geometryNumber(top),
        width: geometryNumber(renderedWidth),
        height: geometryNumber(renderedHeight),
        elementRect: elementRect,
        objectFit: objectFit,
        clipped: clipInsets.top > 0 || clipInsets.right > 0 || clipInsets.bottom > 0 || clipInsets.left > 0,
        clipInsets: clipInsets
      };
    }

    function createPlaybackAdapter(video, onFrame) {
      var active = false;
      var callbackId = null;
      var timerId = null;
      var frameHandler = typeof onFrame === "function" ? onFrame : function () {};

      function emit(mediaTime, metadata) {
        var current = snapshot(video);
        if (!current) return;
        frameHandler(Object.assign({}, current, {
          mediaTime: Number.isFinite(mediaTime) ? mediaTime : current.mediaTime,
          presentedFrames: metadata && metadata.presentedFrames
        }));
      }

      function requestNext() {
        if (!active) return;
        if (typeof video.requestVideoFrameCallback === "function") {
          callbackId = video.requestVideoFrameCallback(function (now, metadata) {
            emit(metadata && metadata.mediaTime, metadata);
            requestNext();
          });
          return;
        }
        timerId = setTimeout(function () {
          emit(video.currentTime);
          requestNext();
        }, 250);
      }

      return {
        start: function () {
          if (active) return;
          active = true;
          requestNext();
        },
        stop: function () {
          active = false;
          if (callbackId !== null && typeof video.cancelVideoFrameCallback === "function") {
            video.cancelVideoFrameCallback(callbackId);
          }
          if (timerId !== null) clearTimeout(timerId);
          callbackId = null;
          timerId = null;
        },
        read: function () { return snapshot(video); },
        isRunning: function () { return active; }
      };
    }

    function runtimeViewDefaults() {
      return {
        phase: "idle",
        message: "Local runtime starting",
        reason: "",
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

    /**
     * Explicit UI seam for the runtime foundation. It accepts capability and
     * result envelopes without knowing an analyzer implementation. The result
     * remains model-neutral (including any future array of player tracks), while
     * synchronization age/stale state is kept visible to the renderer.
     */
    function createRuntimeUiSeam(options) {
      options = options || {};
      var onChange = typeof options.onChange === "function" ? options.onChange : function () {};
      var view = runtimeViewDefaults();

      function publish() { onChange(Object.assign({}, view, { fallbacks: view.fallbacks.slice() })); }
      function update(patch) {
        view = Object.assign({}, view, patch);
        publish();
      }
      function resultUpdate(message, synchronizationView, currentMediaTime) {
        var sync = synchronizationView || {};
        var resultCapabilities = message.capabilities || message.capabilityState || {};
        return {
          phase: message.status === "fallback" ? "fallback" : "result",
          message: message.result && message.result.note ? message.result.note : "Local analyzer result received",
          reason: message.result && message.result.runtimeIntegrationTest
            ? "runtime-integration-probe"
            : message.status === "fallback" && !message.inferenceAvailable
              ? (message.result && message.result.reason) || "local-inference-unavailable"
              : "",
          analyzer: message.inferenceAvailable ? (message.analyzer || resultCapabilities.analyzer || "none") : (resultCapabilities.analyzer || "none"),
          inference: Boolean(message.inferenceAvailable),
          fallbacks: Array.isArray(resultCapabilities.fallbacks) ? resultCapabilities.fallbacks.slice() : view.fallbacks,
          capabilities: resultCapabilities,
          result: message.result || null,
          sessionId: message.sessionId,
          currentMediaTime: Number.isFinite(currentMediaTime) ? currentMediaTime : view.currentMediaTime,
          ageSeconds: Number.isFinite(sync.ageSeconds) ? sync.ageSeconds : view.ageSeconds,
          stale: sync.stale == null ? view.stale : Boolean(sync.stale)
        };
      }
      function synchronizedEnvelope(synchronizationView) {
        var sync = synchronizationView || {};
        return sync.result && sync.result.type === "analysis.result" ? sync.result : null;
      }
      function acceptMessage(message, synchronizationView, currentMediaTime) {
        if (!message) return;
        if (message.type === "runtime.capabilities") {
          var capabilityState = message.capabilities || {};
          update({
            phase: capabilityState.inference ? "ready" : "fallback",
            message: message.reason || (capabilityState.inference ? "Local runtime ready" : "Local analysis unavailable"),
            reason: message.reason || "",
            analyzer: capabilityState.analyzer || "none",
            inference: Boolean(capabilityState.inference),
            fallbacks: Array.isArray(message.fallbacks) ? message.fallbacks.slice() : [],
            capabilities: capabilityState
          });
        } else if (message.type === "analysis.result") {
          var sync = synchronizationView || {};
          // RuntimeController always supplies a result key. If it is null, this
          // envelope is still in the future and must not bypass synchronization.
          // Direct seam consumers that omit the key retain the model-neutral
          // compatibility path used by summaries/tests.
          if (Object.prototype.hasOwnProperty.call(sync, "result")) {
            var selected = synchronizedEnvelope(sync);
            if (selected) update(resultUpdate(selected, sync, currentMediaTime));
            else update({
              currentMediaTime: Number.isFinite(currentMediaTime) ? currentMediaTime : view.currentMediaTime,
              ageSeconds: Number.isFinite(sync.ageSeconds) ? sync.ageSeconds : null,
              stale: sync.stale == null ? view.stale : Boolean(sync.stale)
            });
          } else update(resultUpdate(message, sync, currentMediaTime));
        } else if (message.type === "runtime.status") {
          var statusCapabilities = message.capabilities || {};
          update({
            phase: message.phase || view.phase,
            message: message.message || view.message,
            reason: message.reason || view.reason,
            analyzer: statusCapabilities.analyzer || view.analyzer,
            inference: statusCapabilities.inference == null ? view.inference : Boolean(statusCapabilities.inference),
            fallbacks: Array.isArray(statusCapabilities.fallbacks) ? statusCapabilities.fallbacks.slice() : view.fallbacks,
            capabilities: Object.keys(statusCapabilities).length ? statusCapabilities : view.capabilities
          });
        }
      }
      function acceptStatus(status) {
        if (!status) return;
        if (status.type === "capture-capability") {
          update({
            phase: status.mode === "unavailable" ? "fallback" : "starting",
            message: status.mode === "unavailable" ? "Frame capture unavailable" : "Frame capture ready",
            reason: status.fallback || "",
            inference: false
          });
          return;
        }
        if (status.type === "synchronizer-status") {
          if (status.status === "timeline-reset") update({ phase: "resyncing", message: "Media timeline changed", reason: "timeline-reset" });
          return;
        }
        if (status.type === "capture-status") {
          // Backpressure is an expected bounded-capture condition, not a loss
          // of inference. Keep the last capability/result state so a busy local
          // analyzer does not flash the user-facing production fallback card.
          if (status.status === "timeline-reset") {
            update({ phase: "resyncing", message: "Media timeline changed", reason: "timeline-reset" });
          } else if (status.status === "backpressure") {
            update({
              phase: view.phase === "idle" ? "starting" : view.phase,
              message: "Local analyzer is catching up",
              reason: "",
              inference: view.inference
            });
          }
          return;
        }
        update({
          phase: status.type === "frame-transport-fallback" ? view.phase : "fallback",
          message: status.reason || "Runtime fallback",
          reason: status.reason || status.type || "runtime-fallback",
          inference: status.type === "frame-transport-fallback" ? view.inference : false
        });
      }
      function acceptSynchronization(synchronizationView, currentMediaTime) {
        var sync = synchronizationView || {};
        var selected = synchronizedEnvelope(sync);
        if (selected) {
          update(resultUpdate(selected, sync, currentMediaTime));
          return;
        }
        update({
          currentMediaTime: Number.isFinite(currentMediaTime) ? currentMediaTime : view.currentMediaTime,
          ageSeconds: Number.isFinite(sync.ageSeconds) ? sync.ageSeconds : null,
          stale: sync.stale == null ? view.stale : Boolean(sync.stale)
        });
      }
      function reset(reason) {
        view = runtimeViewDefaults();
        view.phase = "resyncing";
        view.message = "Local runtime session reset";
        view.reason = reason || "session-reset";
        publish();
      }
      return {
        acceptMessage: acceptMessage,
        acceptStatus: acceptStatus,
        acceptSynchronization: acceptSynchronization,
        reset: reset,
        snapshot: function () { return Object.assign({}, view, { fallbacks: view.fallbacks.slice() }); }
      };
    }

    function startIntegratedRuntime(options) {
      options = options || {};
      if (!root.BSORuntime || typeof root.BSORuntime.RuntimeController !== "function") return null;
      var seam = createRuntimeUiSeam({ onChange: options.onChange });
      var controller = new root.BSORuntime.RuntimeController({
        documentRef: options.documentRef || root.document,
        windowRef: options.windowRef || root,
        chromeApi: options.chromeApi || root.chrome,
        // The design-system content UI owns the visible overlay. Runtime
        // messages and synchronization are adapted before they reach it.
        overlay: null,
        onRuntimeMessage: function (message, view, currentMediaTime) {
          seam.acceptMessage(message, view, currentMediaTime);
        },
        onRuntimeStatus: function (status) { seam.acceptStatus(status); },
        onRuntimeView: function (view, currentMediaTime) {
          if (typeof options.onMediaTime === "function") options.onMediaTime(currentMediaTime);
          seam.acceptSynchronization(view, currentMediaTime);
        },
        onSessionReset: function (reason) { seam.reset(reason); }
      });
      controller.start();
      return { controller: controller, seam: seam };
    }

    root.BVRuntime = {
      createPlaybackAdapter: createPlaybackAdapter,
      createRuntimeUiSeam: createRuntimeUiSeam,
      startIntegratedRuntime: startIntegratedRuntime,
      snapshot: snapshot,
      videoContentRect: videoContentRect
    };
  })(typeof globalThis !== "undefined" ? globalThis : window);

/* src/analysis.js */
  /* Pure, deterministic adapters for fixture data and future inference results. */
  (function (root) {
    var SHOT_FIELDS = [
      "video_url", "shot_id", "start_sec", "end_sec", "label",
      "longitudinal_position", "lateral_position", "timing", "intention", "impact", "direction"
    ];
    var COARSE_FAMILIES = ["clear", "drop", "smash", "net"];
    var WEIGHTS = {
      lengthPercentile: 0.40,
      variety: 0.25,
      outcomePressure: 0.20,
      meanTrackingConfidence: 0.15
    };

    function numberOrNull(value) {
      return typeof value === "number" && isFinite(value) ? value : null;
    }

    function shotCount(rally) {
      var value = rally && rally.shot_count != null ? rally.shot_count : rally && rally.shots;
      return numberOrNull(value) == null ? 0 : Math.max(0, value);
    }

    function coarseFamily(value) {
      if (typeof value !== "string") return null;
      var normalized = value.toLowerCase().replace(/[ _-]+/g, "");
      if (normalized === "clear") return "clear";
      if (normalized === "drop") return "drop";
      if (normalized === "smash" || normalized === "halfsmash") return "smash";
      if (normalized === "net" || normalized === "netshot" || normalized === "netkill") return "net";
      return null;
    }

    function families(rally) {
      var values = rally && (rally.coarse_shot_families || rally.shotFamilies);
      if (!Array.isArray(values)) return [];
      return Array.from(new Set(values.map(coarseFamily).filter(Boolean)));
    }

    function outcome(rally) {
      var value = rally && (rally.winner_state && rally.winner_state.label || rally.outcome || rally.lose_reason);
      if (typeof value !== "string") return "unclassified";
      var normalized = value.toLowerCase().replace(/[ -]+/g, "_");
      return normalized === "forcederror" ? "forced_error" : normalized === "unforcederror" ? "unforced_error" : normalized;
    }

    function scoreContext(rally) {
      var context = rally && rally.score_context;
      if (context && typeof context === "object") {
        var state = context.state || "unknown";
        var gamePoint = typeof context.game_point === "boolean" ? context.game_point : null;
        var score = context.score;
        if (score && typeof score === "object") {
          var left = score.player_a != null ? score.player_a : score.a;
          var right = score.player_b != null ? score.player_b : score.b;
          if (typeof left === "number" && typeof right === "number" && isFinite(left) && isFinite(right)) {
            if (state === "unknown") state = Math.abs(left - right) <= 2 && Math.max(left, right) >= 18 ? "tight" : "ordinary";
            if (gamePoint == null) gamePoint = Math.max(left, right) >= 20 && Math.abs(left - right) <= 1;
          }
        }
        if (state === "unknown" && gamePoint !== true) return { known: false, tight: false, gamePoint: null, reason: "score-unavailable-ordinary-fallback" };
        return { known: state !== "unknown" || gamePoint === true, tight: state === "tight" || gamePoint === true, gamePoint: gamePoint, reason: state === "tight" || gamePoint === true ? "tight-or-game-point" : "ordinary-score-state" };
      }
      if (rally && rally.scoreOcrUnavailable) return { known: false, tight: false, gamePoint: null, reason: "score-unavailable-ordinary-fallback" };
      if (rally && typeof rally.tightScore === "boolean") return { known: true, tight: rally.tightScore, gamePoint: null, reason: rally.tightScore ? "tight-or-game-point" : "ordinary-score-state" };
      return { known: false, tight: false, gamePoint: null, reason: "score-unavailable-ordinary-fallback" };
    }

    function percentile(value, values) {
      if (!values.length) return 0;
      return values.filter(function (entry) { return entry <= value; }).length / values.length;
    }

    function confidence(rally) {
      var value = rally && rally.meanTrackingConfidence;
      if (value == null && rally && rally.aggregate_confidence && rally.aggregate_confidence.status === "known") value = rally.aggregate_confidence.value;
      value = numberOrNull(value);
      return value == null ? 0 : Math.max(0, Math.min(1, value));
    }

    function isCompleted(rally) {
      if (!rally) return false;
      if (rally.status != null) return rally.status === "completed" && rally.end_media_time != null;
      return rally.completed !== false;
    }

    function calculateHighlightsIndex(rally, completedRallies) {
      var history = (completedRallies || []).filter(isCompleted);
      var currentId = rally && (rally.rally_id != null ? rally.rally_id : rally.rallyId);
      if (!history.some(function (entry) { return (entry.rally_id != null ? entry.rally_id : entry.rallyId) === currentId; }) && rally && isCompleted(rally)) history = history.concat([rally]);
      var shotCounts = history.map(shotCount);
      var lengthPercentile = percentile(shotCount(rally), shotCounts);
      var uniqueFamilies = families(rally).length;
      var variety = Math.min(uniqueFamilies / COARSE_FAMILIES.length, 1);
      var resultOutcome = outcome(rally);
      var score = scoreContext(rally);
      var outcomePressure = resultOutcome === "winner" || resultOutcome === "forced_error" ? (score.tight ? 1 : 0.7) : resultOutcome === "unclassified" ? 0 : 0.4;
      var meanTrackingConfidence = confidence(rally);
      var partialComponents = [];
      if ((resultOutcome === "winner" || resultOutcome === "forced_error") && !score.known) partialComponents.push("outcome_pressure");
      if (!rally || (rally.meanTrackingConfidence == null && !(rally.aggregate_confidence && rally.aggregate_confidence.status === "known"))) partialComponents.push("mean_tracking_confidence");
      var available = history.length >= 10;
      var scoreValue = available ? Math.round(100 * (
        WEIGHTS.lengthPercentile * lengthPercentile +
        WEIGHTS.variety * variety +
        WEIGHTS.outcomePressure * outcomePressure +
        WEIGHTS.meanTrackingConfidence * meanTrackingConfidence
      )) : null;
      return {
        score: scoreValue,
        index: scoreValue,
        lengthPercentile: lengthPercentile,
        variety: variety,
        outcomePressure: outcomePressure,
        meanTrackingConfidence: meanTrackingConfidence,
        sampleSize: history.length,
        minimumSampleSize: 10,
        available: available,
        partial: partialComponents.length > 0,
        partialComponents: partialComponents,
        components: {
          length_percentile: lengthPercentile,
          variety: variety,
          outcome_pressure: outcomePressure,
          mean_tracking_confidence: meanTrackingConfidence
        },
        weights: {
          length_percentile: WEIGHTS.lengthPercentile,
          variety: WEIGHTS.variety,
          outcome_pressure: WEIGHTS.outcomePressure,
          mean_tracking_confidence: WEIGHTS.meanTrackingConfidence
        },
        componentReasons: {
          outcome_pressure: score.reason,
          mean_tracking_confidence: partialComponents.indexOf("mean_tracking_confidence") >= 0 ? "missing confidence contributed 0" : "confidence supplied"
        },
        scoreContext: rally && rally.score_context || null,
        outcomeEvidence: rally && rally.winner_state || null,
        sourceTimestamp: {
          start_media_time: rally && (rally.start_media_time != null ? rally.start_media_time : rally.startSec),
          end_media_time: rally && (rally.end_media_time != null ? rally.end_media_time : rally.endSec)
        }
      };
    }

    function rankRallies(rallies) {
      var completed = (rallies || []).filter(isCompleted);
      if (completed.length < 10) return [];
      return completed.map(function (rally) {
        var components = calculateHighlightsIndex(rally, completed);
        return Object.assign({}, rally, {
          index: components.score,
          partial: components.partial,
          indexComponents: components
        });
      }).sort(function (a, b) {
        var aIndex = a.index == null ? -1 : a.index;
        var bIndex = b.index == null ? -1 : b.index;
        var aEnd = a.end_media_time != null ? a.end_media_time : a.endSec;
        var bEnd = b.end_media_time != null ? b.end_media_time : b.endSec;
        aEnd = numberOrNull(aEnd); bEnd = numberOrNull(bEnd);
        return bIndex - aIndex || (aEnd == null ? Infinity : aEnd) - (bEnd == null ? Infinity : bEnd) || String(a.rally_id != null ? a.rally_id : a.rallyId).localeCompare(String(b.rally_id != null ? b.rally_id : b.rallyId));
      });
    }

    function escapeCsv(value) {
      var text = value == null ? "" : String(value);
      return /[",\r\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
    }

    function toCsv(rows, fields) {
      return [fields.join(",")].concat((rows || []).map(function (row) {
        return fields.map(function (field) { return escapeCsv(row[field]); }).join(",");
      })).join("\n") + "\n";
    }

    function toRalliesCsv(rows) {
      return toCsv(rows, ["rally_id", "start_sec", "end_sec", "shot_count", "winner", "lose_reason", "highlight_index", "aggregate_confidence"]);
    }

    /*
     * Manual-label input contract
     * ----------------------------
     * The current UI stores a flat `bvState.manualLabels` array.  The durable
     * labeling store may instead provide a state/object containing
     * `manualLabelsByVideo` (or `labelsByVideo`/`videos`) whose values are
     * arrays or `{ labels: [...] }` records.  A video container supplies its
     * video key/url to child labels.  A direct array is treated as the selected
     * local manual dataset, unless an item explicitly says it is an automatic,
     * suggested, model, fixture, or demo result.  This adapter intentionally
     * never reads fixture rows or suggestions unless they are explicitly passed
     * as data; exact `fixtureRows` (or explicit `fixtureEventIds`) can be supplied
     * when a caller is adapting a mixed review feed.
     *
     * The functions below are deliberately dependency-free so they can run in
     * the summary page, an extension worker, or a Node test VM without DOM,
     * storage, network, or playback access.
     */
    var MANUAL_DIMENSIONS = [
      { key: "longitudinal_position", label: "Longitudinal", aliases: ["longitudinal_position", "longitudinal", "Longitudinal", "Longitudinal Position"] },
      { key: "lateral_position", label: "Lateral", aliases: ["lateral_position", "lateral", "Lateral", "Lateral Position"] },
      { key: "timing", label: "Timing", aliases: ["timing", "Timing"] },
      { key: "intention", label: "Intention", aliases: ["intention", "Intention"] },
      { key: "impact", label: "Impact", aliases: ["impact", "Impact"] },
      { key: "direction", label: "Direction", aliases: ["direction", "Direction"] }
    ];
    var UNKNOWN_LABELS = { "": true, unknown: true, unclassified: true, "not classified": true, "n/a": true, na: true, none: true, null: true };
    var NON_MANUAL_SOURCES = { auto: true, automatic: true, model: true, inference: true, predicted: true, suggestion: true, suggested: true, estimated: true, fixture: true, demo: true, "fixture-probe": true, "fixture-probe-v1": true };

    function cloneAnalysisValue(value) {
      if (value == null || typeof value !== "object") return value;
      if (Array.isArray(value)) return value.map(cloneAnalysisValue);
      var copy = {};
      Object.keys(value).forEach(function (key) { copy[key] = cloneAnalysisValue(value[key]); });
      return copy;
    }

    function textValue(value) {
      if (typeof value !== "string" && typeof value !== "number") return null;
      var text = String(value).trim();
      return text ? text : null;
    }

    function manualMediaSeconds(value, allowElapsedMinutes) {
      if (typeof value === "number") return isFinite(value) && value >= 0 ? value : null;
      if (typeof value !== "string") return null;
      var text = value.trim();
      if (!text) return null;
      if (/^\d+(?:\.\d+)?$/.test(text)) return Number(text);
      var parts = text.split(":");
      if (parts.length === 2 || parts.length === 3) {
        var elapsedMinutes = allowElapsedMinutes && parts.length === 2;
        var seconds = Number(parts.pop());
        var minutes = Number(parts.pop());
        var hours = parts.length ? Number(parts.pop()) : 0;
        if (isFinite(hours) && isFinite(minutes) && isFinite(seconds) && hours >= 0 && minutes >= 0 && seconds >= 0 && (elapsedMinutes || minutes < 60) && seconds < 60) return hours * 3600 + minutes * 60 + seconds;
      }
      return null;
    }

    function firstValue(record, keys) {
      for (var i = 0; i < keys.length; i += 1) {
        if (record && record[keys[i]] != null && record[keys[i]] !== "") return record[keys[i]];
      }
      return null;
    }

    function identityFrom(value, inherited) {
      var identity = {
        videoKey: inherited && inherited.videoKey != null ? inherited.videoKey : null,
        videoUrl: inherited && inherited.videoUrl != null ? inherited.videoUrl : null
      };
      if (!value || typeof value !== "object") return identity;
      var key = firstValue(value, ["videoKey", "video_key", "videoId", "video_id"]);
      var url = firstValue(value, ["videoUrl", "video_url", "url"]);
      var nestedVideo = firstValue(value, ["video", "videoInfo", "video_info"]);
      if (nestedVideo && typeof nestedVideo === "object") {
        if (key == null) key = firstValue(nestedVideo, ["videoKey", "video_key", "videoId", "video_id", "id", "key"]);
        if (url == null) url = firstValue(nestedVideo, ["videoUrl", "video_url", "url", "href"]);
      }
      if (key && typeof key === "object") key = firstValue(key, ["id", "key", "videoKey"]);
      if (url && typeof url === "object") url = firstValue(url, ["url", "href"]);
      if (key != null) identity.videoKey = textValue(key);
      if (url != null) identity.videoUrl = textValue(url);
      return identity;
    }

    function hasAny(value, keys) {
      return keys.some(function (key) { return value && Object.prototype.hasOwnProperty.call(value, key); });
    }

    function isLabelRecord(value) {
      if (!value || typeof value !== "object" || Array.isArray(value)) return false;
      // Containers are checked before this predicate so a per-video record with
      // `{ videoKey, labels }` is not mistaken for one label.
      if (hasAny(value, ["labels", "manualLabels", "manual_labels", "records", "items", "annotations"])) return false;
      return hasAny(value, ["eventId", "event_id", "shotId", "shot_id", "id", "shot", "label", "shot_family", "shotFamily", "startSec", "start_sec", "startTime", "start_media_time", "hit_media_time", "media_time", "endSec", "end_sec", "endTime", "end_media_time", "time", "timestamp", "player", "playerId", "player_id", "source", "provenance", "status"]);
    }

    function collectManualCandidates(value, inheritedIdentity, inheritedManual, output, seen, scope) {
      if (value == null) return;
      if (Array.isArray(value)) {
        value.forEach(function (entry) { collectManualCandidates(entry, inheritedIdentity, inheritedManual, output, seen, scope); });
        return;
      }
      if (typeof value !== "object") return;
      if (seen.indexOf(value) >= 0) return;
      seen.push(value);
      // Check each enclosing identity before a child can override it, including
      // the bucket key even when the record repeats the selected URL.
      var stateRoot = scope && !inheritedManual;
      var matches = !scope || scope(value);
      if (!matches && !stateRoot) return;
      var identity = matches ? identityFrom(value, inheritedIdentity) : {};
      var manualContainers = ["manualLabels", "manual_labels", "manualRecords", "manual_records", "manualLabelRecords", "manual_label_records", "labelRecords", "label_records", "manualLabelsByVideo", "manual_labels_by_video", "labelsByVideo", "labels_by_video", "labelsByVideoId", "labels_by_video_id", "manualByVideo", "manual_by_video", "byVideo", "by_video"];
      var foundContainer = false;
      function collectBuckets(map) {
        Object.keys(map).forEach(function (key) {
          if (!scope({ videoKey: key })) return;
          collectManualCandidates(map[key], identityFrom({ videoKey: key }, identity), true, output, seen, scope);
        });
      }
      if (stateRoot) {
        // Match the state reader's fallback order even when the current map is
        // empty. The active identity owns the flat projection, not every bucket.
        var saved = value.manualLabelsByVideo || value.labelsByVideo || (value.manualLabelStore && value.manualLabelStore.videos);
        if (saved) collectBuckets(saved);
        manualContainers = manualContainers.filter(function (name) { return name !== "manualLabelsByVideo" && name !== "labelsByVideo"; });
      }
      manualContainers.forEach(function (key) {
        if (Object.prototype.hasOwnProperty.call(value, key)) {
          foundContainer = true;
          if (scope && /by_?video/i.test(key) && value[key] && !Array.isArray(value[key])) collectBuckets(value[key]);
          else if (matches || !Array.isArray(value[key])) collectManualCandidates(value[key], identity, true, output, seen, scope);
        }
      });
      ["videos", "videoRecords", "video_records", "datasets"].forEach(function (key) {
        if (Object.prototype.hasOwnProperty.call(value, key)) {
          foundContainer = true;
          collectManualCandidates(value[key], identity, true, output, seen, scope);
        }
      });
      if (stateRoot) return;
      if (foundContainer) {
        // A state object can have both the fallback array and a durable map. Do
        // not descend into unrelated fields such as fixture strokes.
        return;
      }
      if (hasAny(value, ["labels", "records", "items", "annotations"])) {
        ["labels", "records", "items", "annotations"].forEach(function (key) {
          if (Object.prototype.hasOwnProperty.call(value, key)) collectManualCandidates(value[key], identity, true, output, seen, scope);
        });
        return;
      }
      if (isLabelRecord(value)) {
        output.push({ record: value, identity: identity, inheritedManual: inheritedManual });
        return;
      }
      // A durable map is commonly keyed by video id. It has no fixed property
      // name, so only descend into object values that look like label containers.
      Object.keys(value).forEach(function (key) {
        var child = value[key];
        if (isLabelRecord(child)) {
          // An object keyed by event id is a label map, not a video map.
          collectManualCandidates(child, identity, inheritedManual, output, seen, scope);
        } else if (Array.isArray(child) || (child && typeof child === "object" && hasAny(child, ["labels", "manualLabels", "records", "items", "annotations"]))) {
          if (scope && !scope({ videoKey: key })) return;
          var childIdentity = identityFrom({ videoKey: key }, identity);
          collectManualCandidates(child, childIdentity, inheritedManual, output, seen, scope);
        }
      });
    }

    function provenanceSource(record) {
      var candidates = [record && record.source, record && record.origin, record && record.labelSource, record && record.provenance];
      function find(value) {
        if (typeof value === "string") return value.toLowerCase().replace(/[ _]+/g, "-");
        if (Array.isArray(value)) {
          for (var i = value.length - 1; i >= 0; i -= 1) { var found = find(value[i]); if (found) return found; }
        }
        if (value && typeof value === "object") return find(value.source != null ? value.source : value.origin != null ? value.origin : value.type != null ? value.type : value.kind);
        return null;
      }
      for (var i = 0; i < candidates.length; i += 1) {
        var source = find(candidates[i]);
        if (source) return source;
      }
      return null;
    }

    function hasManualProvenance(record) {
      var source = provenanceSource(record);
      if (source === "manual" || source === "corrected" || source === "human" || source === "user") return true;
      if (source && NON_MANUAL_SOURCES[source]) return false;
      var status = textValue(record && record.status);
      if (status && ["suggested", "predicted", "model"].indexOf(status.toLowerCase()) >= 0) return false;
      return null;
    }

    function fixtureEventIds(rows) {
      var ids = Object.create(null);
      (Array.isArray(rows) ? rows : []).forEach(function (row) {
        if (!row || typeof row !== "object") return;
        var id = firstValue(row, ["eventId", "event_id", "shotId", "shot_id", "id"]);
        if (id != null) {
          var key = String(id);
          if (!ids[key]) ids[key] = [];
          ids[key].push(JSON.stringify(row));
        }
      });
      return ids;
    }

    function explicitlyFixture(record, options, ids) {
      if (!record || typeof record !== "object") return false;
      if (record.fixture === true || record.isFixture === true || record.demo === true || record.isDemo === true) return true;
      var dataset = textValue(firstValue(record, ["dataset", "datasetType", "recordType"]));
      if (dataset && ["fixture", "demo", "fixture-probe", "fixture-probe-v1"].indexOf(dataset.toLowerCase()) >= 0) return true;
      var source = provenanceSource(record);
      if (source && ["fixture", "demo", "fixture-probe", "fixture-probe-v1"].indexOf(source) >= 0) return true;
      var id = firstValue(record, ["eventId", "event_id", "shotId", "shot_id", "id"]);
      if (id != null && ids[String(id)] && ids[String(id)].indexOf(JSON.stringify(record)) >= 0) return true;
      return Boolean(options && options.fixtureEventIds && options.fixtureEventIds[String(id)]);
    }

    function valueFromDimension(record, dimension) {
      var axes = record && (record.axes || record.dimensions);
      for (var i = 0; i < dimension.aliases.length; i += 1) {
        var alias = dimension.aliases[i];
        if (record && record[alias] != null) return textValue(record[alias]);
        if (axes && typeof axes === "object" && axes[alias] != null) return textValue(axes[alias]);
      }
      return null;
    }

    function playerText(player) {
      if (player && typeof player === "object") player = firstValue(player, ["id", "name", "label", "side"]);
      return textValue(player);
    }

    function normalizeManualRecord(candidate, index, allowElapsedMinutes) {
      var record = candidate.record || {};
      var identity = candidate.identity || {};
      var eventId = firstValue(record, ["eventId", "event_id", "shotId", "shot_id", "id"]);
      var label = firstValue(record, ["shot", "label", "shot_family", "shotFamily", "classification"]);
      label = textValue(label);
      if (label && UNKNOWN_LABELS[label.toLowerCase()]) label = null;
      var startValue = firstValue(record, ["startSec", "start_sec", "startTime", "start_time", "start_media_time", "hit_media_time", "media_time", "start", "time"]);
      var endValue = firstValue(record, ["endSec", "end_sec", "endTime", "end_time", "end_media_time", "end"]);
      var timestamp = record.timestamp;
      if (timestamp && typeof timestamp === "object") {
        if (startValue == null) startValue = firstValue(timestamp, ["startSec", "start_sec", "start", "time"]);
        if (endValue == null) endValue = firstValue(timestamp, ["endSec", "end_sec", "end"]);
      } else if (startValue == null && timestamp != null) startValue = timestamp;
      var startSec = manualMediaSeconds(startValue, allowElapsedMinutes);
      var endSec = manualMediaSeconds(endValue, allowElapsedMinutes);
      function invalidClock(value, parsed) {
        return value != null && (parsed == null || !Number.isSafeInteger(Math.round(parsed * 1000)) ||
          (typeof value === "string" && !/^\d+(?::\d+){0,2}(?:\.\d+)?$/.test(value.trim())));
      }
      var player = firstValue(record, ["player", "playerId", "player_id", "playerIdentity", "player_identity", "hitter", "side"]);
      player = exportPlayer(record, player) || null;
      var dimensions = {};
      MANUAL_DIMENSIONS.forEach(function (dimension) {
        var value = valueFromDimension(record, dimension);
        if (value != null && !UNKNOWN_LABELS[value.toLowerCase()]) dimensions[dimension.label] = value;
      });
      var normalizedEventId = eventId == null ? null : String(eventId);
      var normalizedShotId = normalizedEventId == null ? "local-s" + String(index + 1).padStart(2, "0") : normalizedEventId;
      var normalizedVideoKey = identity.videoKey || textValue(firstValue(record, ["videoKey", "video_key", "videoId", "video_id"]));
      var normalizedVideoUrl = identity.videoUrl || textValue(firstValue(record, ["videoUrl", "video_url"]));
      return {
        eventId: normalizedEventId,
        event_id: normalizedEventId,
        shotId: normalizedShotId,
        shot_id: normalizedShotId,
        videoKey: normalizedVideoKey,
        video_key: normalizedVideoKey,
        videoUrl: normalizedVideoUrl,
        video_url: normalizedVideoUrl,
        invalidStart: invalidClock(startValue, startSec),
        invalidEnd: invalidClock(endValue, endSec),
        startSec: startSec,
        start_sec: startSec,
        endSec: endSec,
        end_sec: endSec,
        time: firstValue(record, ["time", "startTime", "start_time"]) == null ? null : String(firstValue(record, ["time", "startTime", "start_time"])),
        label: label,
        shot: label,
        player: player,
        playerId: player,
        player_id: player,
        dimensions: dimensions,
        axes: cloneAnalysisValue(record.axes || record.dimensions || {}),
        source: provenanceSource(record) || "manual",
        status: textValue(record.status) || (label ? "accepted" : "unclassified"),
        provenance: cloneAnalysisValue(record.provenance != null ? record.provenance : record.correction_provenance != null ? record.correction_provenance : record.source != null ? record.source : "manual"),
        original: cloneAnalysisValue(record)
      };
    }

    function videoMatches(record, options) {
      if (!options) return true;
      var targetKey = textValue(options.videoKey || options.video_id || options.videoId);
      var targetUrl = textValue(options.videoUrl || options.video_url);
      if (!targetKey && !targetUrl) return true;
      // A flat fallback label has no identity because the current state is
      // already video-local. Keep it when selecting the current video.
      if (!record.videoKey && !record.videoUrl) return true;
      if (targetKey && record.videoKey && String(record.videoKey) === String(targetKey)) return true;
      if (targetUrl && record.videoUrl && String(record.videoUrl) === String(targetUrl)) return true;
      return false;
    }

    function normalizeManualLabels(input, options) {
      options = options || {};
      // Selection options are filters, not identities to stamp onto every
      // child. This matters when a durable map has multiple video buckets and
      // a bucket omits a redundant URL/key on its child records.
      var inherited = identityFrom(input, { videoKey: null, videoUrl: null });
      var candidates = [];
      collectManualCandidates(input, inherited, Array.isArray(input), candidates, [], options.manualScope);
      var fixtureIds = fixtureEventIds(options.fixtureRows);
      var result = [];
      var positions = Object.create(null);
      candidates.forEach(function (candidate, index) {
        var record = candidate.record;
        if (explicitlyFixture(record, options, fixtureIds)) return;
        if (options.onSavedStroke && record.source === "auto" && record.status === "accepted" &&
            record.provenance === "suggestion" && (candidate.identity.videoKey || candidate.identity.videoUrl)) {
          options.onSavedStroke(record);
        }
        var manual = hasManualProvenance(record);
        if (manual === false) return;
        if (manual !== true && candidate.inheritedManual !== true && !Array.isArray(input) && !isLabelRecord(input)) return;
        var normalized = normalizeManualRecord(candidate, index, Boolean(options.manualScope));
        if (options.manualScope) {
          if (!normalized.videoKey && !normalized.videoUrl) return;
          var excluded = [normalized.status, normalized.source, provenanceSource({ provenance: record.provenance }), record.evidence_state, record.evidenceState].some(function (value) {
            var tag = String(value || "").toLowerCase().replace(/[ _]+/g, "-");
            return NON_MANUAL_SOURCES[tag] || tag === "auto-accepted" || tag === "cv";
          });
          if (excluded) return;
        } else if (!videoMatches(normalized, options)) return;
        if (options.onSavedStroke) options.onSavedStroke(record, normalized);
        var key = normalized.eventId == null ? "index:" + String(index) : "event:" + normalized.eventId;
        if (positions[key] == null) {
          positions[key] = result.length;
          result.push(normalized);
        } else {
          // Correction/upsert semantics: the later manual record replaces the
          // same event while retaining collection order and no duplicate.
          result[positions[key]] = normalized;
        }
      });
      return result;
    }

    function metric(value, reason) {
      if (value == null || !isFinite(value)) return { known: false, status: "insufficient-data", value: null, reason: reason || "insufficient data" };
      return { known: true, status: "known", value: value, reason: null };
    }

    function percent(count, total) {
      return total > 0 ? Math.round(count / total * 1000) / 10 : null;
    }

    function coverageMetric(count, total, reason) {
      var result = metric(total > 0 ? percent(count, total) : null, reason || (total ? null : "no manual labels"));
      result.count = count;
      result.total = total;
      result.percentage = result.value;
      result.ratio = result.value == null ? null : result.value / 100;
      return result;
    }

    function countsFor(records, getter) {
      var counts = Object.create(null);
      var known = 0;
      records.forEach(function (record) {
        var value = textValue(getter(record));
        if (!value || UNKNOWN_LABELS[value.toLowerCase()]) return;
        counts[value] = (counts[value] || 0) + 1;
        known += 1;
      });
      return { counts: counts, known: known };
    }

    function publicCounts(counts, known) {
      var result = {};
      Object.keys(counts).sort().forEach(function (key) { result[key] = counts[key]; });
      var percentages = {};
      Object.keys(result).forEach(function (key) { percentages[key] = percent(result[key], known); });
      return { counts: result, percentages: percentages };
    }

    function calculateManualDatasetSummary(input, options) {
      options = options || {};
      var records = normalizeManualLabels(input, options);
      var total = records.length;
      var classified = records.filter(function (record) { return record.label != null; }).length;
      var unclassified = total - classified;
      var labels = countsFor(records, function (record) { return record.label; });
      var shots = publicCounts(labels.counts, labels.known);
      var players = countsFor(records, function (record) { return record.player; });
      var playerPublic = publicCounts(players.counts, players.known);
      var dimensions = {};
      var dimensionCounts = {};
      var dimensionPercentages = {};
      MANUAL_DIMENSIONS.forEach(function (dimension) {
        var values = countsFor(records, function (record) { return record.dimensions[dimension.label]; });
        if (!values.known) return;
        var publicValue = publicCounts(values.counts, values.known);
        var dimensionResult = {
          counts: publicValue.counts,
          percentages: publicValue.percentages,
          knownCount: values.known,
          unknownCount: total - values.known,
          coverage: coverageMetric(values.known, total, null),
          status: "known"
        };
        dimensions[dimension.label] = dimensionResult;
        dimensionCounts[dimension.label] = publicValue.counts;
        dimensionPercentages[dimension.label] = publicValue.percentages;
      });
      var timestamped = records.filter(function (record) { return record.startSec != null || record.endSec != null; }).length;
      var completeTimestamps = records.filter(function (record) { return record.startSec != null && record.endSec != null; }).length;
      var starts = records.map(function (record) { return record.startSec; }).filter(function (value) { return value != null; });
      var ends = records.map(function (record) { return record.endSec; }).filter(function (value) { return value != null; });
      var startSec = starts.length ? Math.min.apply(Math, starts) : null;
      var endSec = ends.length ? Math.max.apply(Math, ends) : null;
      var durationSec = startSec != null && endSec != null && endSec >= startSec ? endSec - startSec : null;
      var timestampMetric = timestamped ? coverageMetric(timestamped, total, null) : coverageMetric(0, total, total ? "manual labels have no timestamps" : "no manual labels");
      var durationMetric = durationSec != null ? metric(durationSec, null) : metric(null, total ? "at least one timestamp boundary is missing" : "no manual labels");
      var classificationCoverage = {
        classified: coverageMetric(classified, total, total ? null : "no manual labels"),
        unclassified: coverageMetric(unclassified, total, total ? null : "no manual labels")
      };
      var playerCoverage = players.known ? coverageMetric(players.known, total, null) : coverageMetric(0, total, total ? "manual labels have no player identity" : "no manual labels");
      var shotStatus = labels.known ? "known" : total ? "insufficient-data" : "insufficient-data";
      var dataset = {
        videoKey: textValue(options.videoKey || (input && input.videoKey)),
        videoUrl: textValue(options.videoUrl || (input && (input.videoUrl || input.video_url))),
        label: textValue(options.datasetLabel || options.dataset || "selected local video") || "selected local video"
      };
      return {
        dataset: dataset,
        records: records,
        totalLabels: total,
        total: total,
        classifiedCount: classified,
        unclassifiedCount: unclassified,
        classified: classified,
        unclassified: unclassified,
        classifiedPercentage: percent(classified, total),
        unclassifiedPercentage: percent(unclassified, total),
        coverage: classificationCoverage,
        classificationCoverage: classificationCoverage,
        shotLabels: {
          counts: shots.counts,
          percentages: shots.percentages,
          knownCount: labels.known,
          unknownCount: total - labels.known,
          status: shotStatus,
          coverage: coverageMetric(labels.known, total, total ? "no classified shot labels" : "no manual labels")
        },
        shotLabelCounts: shots.counts,
        shotLabelPercentages: shots.percentages,
        shotCounts: shots.counts,
        shotPercentages: shots.percentages,
        labelCounts: shots.counts,
        labelPercentages: shots.percentages,
        players: {
          counts: playerPublic.counts,
          percentages: playerPublic.percentages,
          knownCount: players.known,
          unknownCount: total - players.known,
          status: players.known ? "known" : "insufficient-data",
          coverage: playerCoverage
        },
        perPlayerCounts: playerPublic.counts,
        perPlayerPercentages: playerPublic.percentages,
        playerCounts: playerPublic.counts,
        playerPercentages: playerPublic.percentages,
        dimensions: dimensions,
        dimensionCounts: dimensionCounts,
        dimensionPercentages: dimensionPercentages,
        dimensionsStatus: Object.keys(dimensions).length ? "known" : "insufficient-data",
        timestamps: {
          knownCount: timestamped,
          completeCount: completeTimestamps,
          missingCount: total - timestamped,
          coverage: timestampMetric,
          percentage: percent(timestamped, total),
          startSec: startSec,
          endSec: endSec,
          durationSec: durationSec,
          durationSeconds: durationSec,
          duration: durationMetric,
          status: timestamped ? "known" : "insufficient-data"
        },
        timestampCoverage: timestampMetric,
        timestampCoveragePercentage: percent(timestamped, total),
        durationSec: durationSec,
        durationSeconds: durationSec,
        duration: durationMetric,
        insufficientData: total === 0 ? "No manual labels are saved for this video." : null,
        status: total === 0 ? "empty" : "known"
      };
    }

    function manualRecordToShotRow(record, videoUrl, index) {
      var normalized = record && Object.prototype.hasOwnProperty.call(record, "shotId") && Object.prototype.hasOwnProperty.call(record, "dimensions") ? record : normalizeManualLabels([record])[0];
      normalized = normalized || {};
      var dimensions = normalized.dimensions || {};
      function dimension(name) { return dimensions[name] == null ? "" : dimensions[name]; }
      return {
        video_url: normalized.videoUrl || videoUrl || "",
        shot_id: normalized.shotId || normalized.eventId || "local-s" + String(index + 1).padStart(2, "0"),
        start_sec: normalized.startSec == null ? "" : normalized.startSec,
        end_sec: normalized.endSec == null ? "" : normalized.endSec,
        label: normalized.label || "unclassified",
        longitudinal_position: dimension("Longitudinal"),
        lateral_position: dimension("Lateral"),
        timing: dimension("Timing"),
        intention: dimension("Intention"),
        impact: dimension("Impact"),
        direction: dimension("Direction"),
        player: exportPlayer(normalized.original || normalized, normalized.player),
        provenance: normalized.provenance == null ? "" : typeof normalized.provenance === "string" ? normalized.provenance : JSON.stringify(normalized.provenance)
      };
    }

    function toShotsCsv(rows, options) {
      options = options || {};
      var fields = options.includeManualMetadata ? SHOT_FIELDS.concat(["player", "provenance"]) : SHOT_FIELDS;
      return toCsv(rows, fields);
    }

    /*
     * CSV import contract
     * -------------------
     * The Import CSV control restores a previously exported shots CSV into the
     * current video's per-video label store. Parsing and normalization are
     * deliberately dependency-free: they only read the exported columns, never
     * invent evidence, and never claim an automatic/fixture row as manual.
     */
    var IMPORT_COLUMN_ALIASES = {
      shot_id: "eventId", eventid: "eventId", event_id: "eventId", shotid: "eventId", id: "eventId",
      start_sec: "startSec", startsec: "startSec", start_time: "startSec", start: "startSec", time: "startSec",
      end_sec: "endSec", endsec: "endSec", end_time: "endSec", end: "endSec",
      label: "shot", shot: "shot", shot_family: "shot", shotfamily: "shot",
      player: "player", player_id: "player", playerid: "player",
      provenance: "provenance", source: "source",
      longitudinal_position: "Longitudinal", longitudinal: "Longitudinal",
      lateral_position: "Lateral", lateral: "Lateral",
      timing: "Timing", intention: "Intention", impact: "Impact", direction: "Direction"
    };
    var IMPORT_AXIS_KEYS = ["Longitudinal", "Lateral", "Timing", "Intention", "Impact", "Direction"];

    function parseCsvRows(text) {
      if (typeof text !== "string") return { error: "CSV is empty" };
      text = text.replace(/^\uFEFF/, "");
      if (!text.trim()) return { error: "CSV is empty" };
      var rows = [];
      var row = [];
      var field = "";
      var inQuotes = false;
      for (var i = 0; i < text.length; i += 1) {
        var character = text[i];
        if (inQuotes) {
          if (character === '"') {
            if (text[i + 1] === '"') { field += '"'; i += 1; }
            else inQuotes = false;
          } else field += character;
        } else if (character === '"') inQuotes = true;
        else if (character === ",") { row.push(field); field = ""; }
        else if (character === "\n" || character === "\r") {
          if (character === "\r" && text[i + 1] === "\n") i += 1;
          row.push(field); field = "";
          if (row.some(function (value) { return String(value).trim() !== ""; })) rows.push(row);
          row = [];
        } else field += character;
      }
      row.push(field);
      if (row.some(function (value) { return String(value).trim() !== ""; })) rows.push(row);
      if (!rows.length) return { error: "CSV has no data rows" };
      return { fields: rows[0], rows: rows.slice(1) };
    }

    function parseShotsCsv(text) {
      var parsed = parseCsvRows(text);
      if (parsed.error) return { ok: false, error: parsed.error };
      var mapped = Object.create(null), playerColumns = [];
      parsed.fields.forEach(function (field, index) {
        var key = String(field || "").trim().toLowerCase().replace(/\s+/g, "_");
        var target = IMPORT_COLUMN_ALIASES[key];
        if (target === "player") playerColumns.push(index);
        if (target && mapped[target] == null) mapped[target] = index;
      });
      if (mapped.eventId == null || mapped.shot == null) {
        return { ok: false, error: "Unrecognized CSV header. Expected a badminton-vision shots export with shot_id, start_sec, and label columns." };
      }
      var rows = parsed.rows.map(function (values) {
        var record = {};
        Object.keys(mapped).forEach(function (key) { record[key] = values[mapped[key]] != null ? String(values[mapped[key]]).trim() : ""; });
        // Conflicting aliases cannot establish different hitters in a quick exchange.
        if (playerColumns.length > 1) {
          var names = playerColumns.map(function (index) { return textValue(values[index]); }).filter(Boolean);
          if (names.length) record.player = names.every(function (name) {
            return name === names[0] || hitter({ player: name, playerId: names[0] });
          }) ? names[0] : "Unknown";
        }
        return record;
      });
      return { ok: true, fields: parsed.fields, rows: rows };
    }

    function formatImportTime(seconds) {
      if (!Number.isFinite(seconds)) return null;
      var minutes = Math.floor(seconds / 60);
      var remaining = seconds - minutes * 60;
      return String(minutes).padStart(2, "0") + ":" + remaining.toFixed(3).padStart(6, "0");
    }

    var shotFamilies = ["Serve", "Clear", "Drop", "Smash", "Half Smash", "Lift", "Net Shot", "Net Kill", "Push", "Drive", "Block"];
    var serveOptions = { serveType: ["Short", "Flick", "High"], servePlacement: ["To the T", "Middle", "Across", "Outside"] };
    function playerAliases(record) {
      return [record.player, record.playerId, record.player_id].map(playerText).filter(Boolean);
    }
    function exportPlayer(record, fallback) {
      var aliases = playerAliases(record);
      if (!aliases.length) return playerText(fallback) || "";
      return aliases.every(function (id) { return id === aliases[0]; }) ? aliases[0] : hitter(record);
    }
    function hitter(record) {
      var ids = playerAliases(record).map(function (id) {
        var match = /^(?:player\s+)?([ab][12]?)$/i.exec(String(id).trim());
        return match ? match[1].toUpperCase() : "";
      });
      return ids.length && ids.every(function (id) { return id === ids[0]; }) ? ids[0] : "";
    }
    function opening(group, videoKey, confirmations, hits) {
      var all = group.items.map(function (item) { return item.record; });
      var shots = all.slice(0, 3).map(function (record) {
        var raw = record.original;
        return { id: record.eventId, start: record.startSec, end: record.endSec, player: hitter(raw), shot: record.label,
          type: record.label === "Serve" ? raw.serveType || null : null, placement: record.label === "Serve" ? raw.servePlacement || null : null };
      });
      var server = shots[0] && shots[0].shot === "Serve" && shots[0].player;
      var result = { group: group, shots: shots, side: server ? server[0] : "", format: server ? server.length === 1 ? "Singles" : "Doubles" : "" };
      var gap = (hits || []).reduce(function (first, hit) {
        if (hit.timeMs < group.start || hit.timeMs >= group.end || shots[2] && hit.timeMs > Math.round(shots[2].start * 1000)) return first;
        return Math.min(first, hit.timeMs);
      }, Infinity);
      if (Number.isFinite(gap)) result.reason = "Label the hit at " + formatImportTime(gap / 1000) + " first";
      else if (!shots.length || shots[0].shot !== "Serve") result.reason = "Mark the serve first";
      else if (shots.some(function (s, i) { return all[i + 1] && Math.round(s.start * 1000) === Math.round(all[i + 1].startSec * 1000); })) {
        if (all[1] && Math.round(shots[0].start * 1000) === Math.round(all[1].startSec * 1000)) result.side = result.format = "";
        result.reason = "Two shots share a time";
      } else if (shots.length < 3) result.reason = "Mark the " + (shots.length === 1 ? "return and third shot" : "third shot");
      else if (shots.slice(1).some(function (s) { return s.shot === "Serve"; })) result.reason = "More than one serve";
      else if (shots.some(function (s) { return !s.id || !shotFamilies.includes(s.shot); })) result.reason = "Check the shot labels";
      else if (shots.some(function (s) { return !s.player; })) result.reason = "Choose who played each shot";
      else if (shots.some(function (s) { return s.player.length !== server.length; })) result.reason = "Mixed singles and doubles";
      else if (shots[1].player[0] === server[0] || shots[2].player[0] !== server[0]) result.reason = "Check the sides on the return and third shot";
      else if ((shots[0].type && !serveOptions.serveType.includes(shots[0].type)) || (shots[0].placement && !serveOptions.servePlacement.includes(shots[0].placement))) result.reason = "Check the serve details";
      else {
        result.signature = JSON.stringify([videoKey, group.id, group.start, group.end, shots]);
        result.confirmed = Boolean(confirmations && confirmations[group.id] === result.signature);
        if (!result.confirmed) result.reason = "Not confirmed";
      }
      return result;
    }

    function compareOpenings(openings) {
      var sides = new Map(), unassigned = [];
      openings.forEach(function (entry) {
        if (!entry.side) { unassigned.push(entry); return; }
        var key = entry.format + " · " + entry.side + " serves";
        if (!sides.has(key)) sides.set(key, { key: key, side: entry.side, total: 0, patterns: [], returns: [], excluded: [] });
        var side = sides.get(key);
        if (!entry.confirmed) { side.excluded.push(entry); return; }
        side.total++;
        var pattern = JSON.stringify(entry.shots.map(function (s) { return [s.player, s.shot, s.type, s.placement]; }));
        [ [side.patterns, pattern], [side.returns, entry.shots[1].shot] ].forEach(function (pair) {
          var bucket = pair[0].find(function (b) { return b.key === pair[1]; });
          if (!bucket) { bucket = { key: pair[1], entries: [] }; pair[0].push(bucket); }
          bucket.entries.push(entry);
        });
      });
      // Stable sort keeps the earliest reviewed start first when counts tie.
      function frequency(a, b) { return b.entries.length - a.entries.length; }
      sides.forEach(function (side) { side.patterns.sort(frequency); side.returns.sort(frequency); });
      return { sides: Array.from(sides.values()).sort(function (a, b) { return a.side.localeCompare(b.side); }), unassigned: unassigned };
    }
    function videoScope(key) {
      function matchesKey(value) {
        if (value == null || value === "") return true;
        if (typeof value === "object") return matchesKey(value.key) && matchesKey(value.id) && matchesKey(value.videoKey);
        if (/^https?:/i.test(value)) return matchesUrl(value);
        return value === key || "youtube:" + value === key;
      }
      function matchesUrl(value) {
        if (value == null || value === "") return true;
        if (typeof value === "object") return matchesUrl(value.url) && matchesUrl(value.href);
        return root.BVState.videoKeyForUrl(value) === key;
      }
      function inScope(value) {
        return [value.videoKey, value.video_key, value.videoId, value.video_id].every(matchesKey) &&
          [value.videoUrl, value.video_url, value.url].every(matchesUrl) &&
          [value.video, value.videoInfo, value.video_info].every(function (video) {
            return !video || typeof video !== "object" || (matchesKey(video) && matchesUrl(video) && inScope(video));
          });
      }
      return inScope;
    }
    function groupLabels(rows, records, rallyName) {
      var groups = rows.map(function (row) {
        return { id: row.rally_id, start: Math.round(row.start_sec * 1000), end: Math.round(row.end_sec * 1000), items: [] };
      });
      var apart = [];
      function start(record) { return record.startSec == null || record.invalidStart ? Infinity : Math.round(record.startSec * 1000); }
      var index = 0;
      records.slice().sort(function (a, b) { return start(a) - start(b); }).forEach(function (record) {
        var ms = start(record);
        var end = record.endSec == null ? null : Math.round(record.endSec * 1000);
        // Reviewed rows are chronological and non-overlapping. A shared endpoint
        // belongs to the later row, but a segment can finish on the earlier end.
        while (index < groups.length && groups[index].end <= ms) index++;
        var group = groups[index];
        var reason = "";
        if (record.invalidStart) reason = "Invalid start time";
        else if (record.startSec == null) reason = "Missing start time";
        else if (record.invalidEnd || (end != null && end < ms)) reason = "Invalid end time";
        else if (!group || ms < group.start) reason = "Outside the reviewed rallies";
        else if (end != null && end > group.end) reason = "Ends after " + (rallyName ? rallyName(group.id) : group.id);
        (reason ? apart : group.items).push({ record: record, reason: reason });
      });
      // Derived spans are presentation only. Signatures and exports use the raw record.
      groups.forEach(function (group) {
        group.items.forEach(function (item, i, items) {
          var next = items[i + 1], previous = items[i - 1];
          var contact = start(item.record);
          if ((previous && start(previous.record) === contact) || (next && start(next.record) === contact)) return;
          item.link = next ? "Next shot" : "Rally end";
          item.until = (next ? start(next.record) : group.end) / 1000;
        });
      });
      return { groups: groups, apart: apart };
    }

    function importedRowDuplicate(record, existing, seenIds, seenWindows, windowSeconds) {
      var id = record && record.eventId;
      if (id != null) {
        if (seenIds[id]) return true;
        if ((existing || []).some(function (item) { return item && item.eventId != null && String(item.eventId) === String(id); })) return true;
      }
      if (record && record.startSec != null) {
        var start = Number(record.startSec);
        var shot = String(record.shot || "").toLowerCase();
        function near(item) {
          var player = hitter(record), other = item && hitter(item);
          if (other && player && player !== other && player.length === other.length && textValue(item.eventId) && String(item.eventId) !== id) return false;
          return item && item.startSec != null && Math.abs(Number(item.startSec) - start) < windowSeconds && String(item.shot || "").toLowerCase() === shot;
        }
        if (seenWindows.some(near)) return true;
        if ((existing || []).some(near)) return true;
      }
      return false;
    }

    function normalizeImportedShots(rows, options) {
      options = options || {};
      var now = options.now || new Date().toISOString();
      var existing = Array.isArray(options.existing) ? options.existing : [];
      var windowSeconds = Number.isFinite(Number(options.windowSeconds)) ? Number(options.windowSeconds) : 0.5;
      var records = [];
      var seenIds = Object.create(null);
      var seenWindows = [];
      var skipped = 0;
      var invalid = 0;
      (Array.isArray(rows) ? rows : []).forEach(function (row) {
        if (!row || typeof row !== "object") { invalid += 1; return; }
        var eventId = textValue(row.eventId);
        var shot = textValue(row.shot);
        var startSec = manualMediaSeconds(row.startSec);
        var endRaw = row.endSec != null ? String(row.endSec).trim() : "";
        var endSec = endRaw === "" ? null : manualMediaSeconds(endRaw);
        var provenance = textValue(row.provenance) || textValue(row.source) || "manual";
        var sourceKey = String(provenance).toLowerCase().replace(/[ _]+/g, "-");
        // Only rows that are genuinely manual (or unmarked exports) are restored
        // as labels. Automatic, suggested, model, and fixture rows are skipped:
        // importing must never turn CV evidence into a manual label.
        if (NON_MANUAL_SOURCES[sourceKey]) { skipped += 1; return; }
        if (!eventId || !shot) { invalid += 1; return; }
        var record = {
          eventId: String(eventId),
          shot: shot,
          startSec: startSec,
          endSec: endSec,
          time: startSec == null ? null : formatImportTime(startSec),
          axes: {},
          source: "manual",
          provenance: provenance,
          status: "accepted",
          createdAt: now,
          updatedAt: now
        };
        var player = textValue(row.player) || textValue(row.playerId) || textValue(row.player_id);
        if (player && !hitter(row) && [row.player, row.playerId, row.player_id].filter(textValue).length > 1) player = "Unknown";
        // Match the form-created record shape: player fields are omitted (not
        // null) when the export has no player identity.
        if (player != null) { record.playerId = player; record.player = player; }
        IMPORT_AXIS_KEYS.forEach(function (axis) {
          var value = textValue(row[axis]);
          if (value && !UNKNOWN_LABELS[value.toLowerCase()]) record.axes[axis] = value;
        });
        if (importedRowDuplicate(record, existing, seenIds, seenWindows, windowSeconds)) { skipped += 1; return; }
        seenIds[record.eventId] = true;
        if (record.startSec != null) seenWindows.push(record);
        records.push(record);
      });
      return { records: records, imported: records.length, skipped: skipped, invalid: invalid };
    }

    root.BVAnalysis = {
      families: shotFamilies, serveOptions: serveOptions, hitter: hitter, exportPlayer: exportPlayer, videoScope: videoScope,
      groupLabels: groupLabels, opening: opening, compareOpenings: compareOpenings,
      shotFields: SHOT_FIELDS,
      manualShotFields: SHOT_FIELDS.concat(["player", "provenance"]),
      manualDimensions: MANUAL_DIMENSIONS.map(function (dimension) { return dimension.label; }),
      calculateHighlightsIndex: calculateHighlightsIndex,
      rankRallies: rankRallies,
      rankHighlights: rankRallies,
      scoreRallyHighlights: rankRallies,
      normalizeManualLabels: normalizeManualLabels,
      normalizeManualLabelCollection: normalizeManualLabels,
      calculateManualDatasetSummary: calculateManualDatasetSummary,
      calculateManualStats: calculateManualDatasetSummary,
      manualDatasetSummary: calculateManualDatasetSummary,
      summarizeManualLabels: calculateManualDatasetSummary,
      summarizeManualDataset: calculateManualDatasetSummary,
      manualRecordToShotRow: manualRecordToShotRow,
      toShotsCsv: toShotsCsv,
      toRalliesCsv: toRalliesCsv,
      parseCsvRows: parseCsvRows,
      parseShotsCsv: parseShotsCsv,
      normalizeImportedShots: normalizeImportedShots,
      escapeCsv: escapeCsv
    };
  })(typeof globalThis !== "undefined" ? globalThis : window);

/* analysis/index.js */
  'use strict';

  /**
   * UI-independent badminton analysis primitives.
   *
   * This module intentionally contains no frame capture, model, DOM, canvas, or
   * rendering code. It accepts observations from an upstream analyzer and
   * returns deterministic court, record, feature, and highlight values.
   */

  const COURT_LENGTH_M = 13.4;
  const COURT_WIDTH_M = 6.1;
  const LINE_WIDTH_M = 0.04;
  const NET_Y_M = 6.7;
  const NET_POST_HEIGHT_M = 1.55;
  const SINGLES_SIDE_MARGIN_M = 0.46;
  const SINGLES_WIDTH_M = 5.18;
  const SHORT_SERVICE_OFFSET_M = 1.98;
  const DOUBLES_LONG_SERVICE_OFFSET_M = 0.76;
  const SHORT_SERVICE_NEAR_Y_M = Number((NET_Y_M - SHORT_SERVICE_OFFSET_M).toFixed(2));
  const SHORT_SERVICE_FAR_Y_M = Number((NET_Y_M + SHORT_SERVICE_OFFSET_M).toFixed(2));
  const DOUBLES_LONG_SERVICE_NEAR_Y_M = DOUBLES_LONG_SERVICE_OFFSET_M;
  const DOUBLES_LONG_SERVICE_FAR_Y_M = COURT_LENGTH_M - DOUBLES_LONG_SERVICE_OFFSET_M;

  const COARSE_SHOT_FAMILIES = Object.freeze(['clear', 'drop', 'smash', 'net']);
  const SHOT_FAMILY_UNKNOWN = 'unknown';
  const MANUAL_SHOT_LABELS = Object.freeze([
    'Serve',
    'Clear',
    'Drop',
    'Smash',
    'Half Smash',
    'Lift',
    'Net Shot',
    'Net Kill',
    'Push',
    'Drive',
    'Block',
  ]);
  const EVENT_SOURCES = Object.freeze(['auto', 'manual', 'corrected', 'estimated', 'unknown']);
  const EVENT_STATUSES = Object.freeze(['suggested', 'accepted', 'corrected', 'partial', 'unknown', 'unclassified']);
  const OUTCOME_LABELS = Object.freeze(['winner', 'forced_error', 'unforced_error', 'unclassified']);
  const LINE_CALL_LABELS = Object.freeze(['in', 'out', 'unknown']);
  const EVIDENCE_STATES = Object.freeze(['accepted', 'suggested', 'corrected', 'partial', 'unknown']);
  const RALLY_STATUSES = Object.freeze(['in_progress', 'completed', 'incomplete']);
  const RALLY_TERMINATIONS = Object.freeze(['rally_end', 'camera_cut', 'implicit', 'unknown']);
  const STROKE_EVENT_FIELDS = Object.freeze([
    'event_id', 'rally_id', 'sequence', 'player_id', 'shot_family', 'label', 'hit_media_time',
    'classification_confidence', 'geometry_confidence', 'tracking_confidence', 'status', 'created_at_wall_time',
    'evidence', 'player_evidence', 'shuttle_evidence', 'shot_evidence', 'landing_evidence',
  ]);
  const RALLY_OPTIONAL_FIELDS = Object.freeze([
    'evidence_state', 'partial_reasons', 'termination', 'boundary_media_time', 'camera_cut_id',
    'line_calls', 'evidence',
  ]);

  class AnalysisError extends Error {
    constructor(message, code = 'analysis-error', details = undefined) {
      super(message);
      this.name = 'AnalysisError';
      this.code = code;
      if (details !== undefined) this.details = details;
    }
  }

  class SchemaValidationError extends AnalysisError {
    constructor(recordName, errors) {
      super(`${recordName} failed schema validation: ${errors.join('; ')}`, 'schema-validation', {
        recordName,
        errors,
      });
      this.name = 'SchemaValidationError';
      this.errors = errors;
    }
  }

  function isRecord(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
  }

  function deepClone(value) {
    if (Array.isArray(value)) return value.map(deepClone);
    if (isRecord(value)) {
      const result = {};
      for (const [key, item] of Object.entries(value)) result[key] = deepClone(item);
      return result;
    }
    return value;
  }

  function deepFreeze(value) {
    if (value && typeof value === 'object' && !Object.isFrozen(value)) {
      Object.freeze(value);
      for (const child of Object.values(value)) deepFreeze(child);
    }
    return value;
  }

  function finishRecord(value) {
    return deepFreeze(value);
  }

  function assertObject(value, name) {
    if (!isRecord(value)) throw new SchemaValidationError(name, ['value must be an object']);
  }

  function assertFiniteNumber(value, name, { min = -Infinity, max = Infinity } = {}) {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      throw new SchemaValidationError('value', [`${name} must be a finite number`]);
    }
    if (value < min || value > max) {
      throw new SchemaValidationError('value', [`${name} must be between ${min} and ${max}`]);
    }
  }

  function assertTimestamp(value, name, { nullable = false } = {}) {
    if (nullable && value === null) return;
    assertFiniteNumber(value, name, { min: 0 });
  }

  function assertNonEmptyString(value, name) {
    if (typeof value !== 'string' || value.trim() === '') {
      throw new SchemaValidationError('value', [`${name} must be a non-empty string`]);
    }
  }

  function validateEnum(value, name, choices, errors) {
    if (!choices.includes(value)) errors.push(`${name} must be one of: ${choices.join(', ')}`);
  }

  function pointXY(point, name = 'point') {
    let x;
    let y;
    if (Array.isArray(point) && point.length === 2) {
      [x, y] = point;
    } else if (isRecord(point)) {
      ({ x, y } = point);
    } else {
      throw new AnalysisError(`${name} must be a [x, y] pair or {x, y} object`, 'invalid-point');
    }
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      throw new AnalysisError(`${name} coordinates must be finite`, 'non-finite-point');
    }
    return { x, y };
  }

  /** Create a normalized point. By default coordinates are constrained to [0, 1]. */
  function createNormalizedPoint(x, y, { allowOutside = false } = {}) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      throw new AnalysisError('normalized point coordinates must be finite', 'non-finite-point');
    }
    if (!allowOutside && (x < 0 || x > 1 || y < 0 || y > 1)) {
      throw new AnalysisError('normalized point coordinates must be in [0, 1]', 'point-out-of-range');
    }
    return finishRecord({ x, y });
  }

  function createCourtPoint(x, y) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      throw new AnalysisError('court point coordinates must be finite', 'non-finite-point');
    }
    return finishRecord({ x, y });
  }

  function normalizeCourtPoint(point, { allowOutside = false } = {}) {
    const { x, y } = pointXY(point, 'court point');
    return createNormalizedPoint(x / COURT_WIDTH_M, y / COURT_LENGTH_M, { allowOutside });
  }

  function denormalizeCourtPoint(point) {
    const { x, y } = pointXY(point, 'normalized court point');
    return createCourtPoint(x * COURT_WIDTH_M, y * COURT_LENGTH_M);
  }

  function normalizeCourtLine(start, end) {
    return {
      start: normalizeCourtPoint(start, { allowOutside: true }),
      end: normalizeCourtPoint(end, { allowOutside: true }),
    };
  }

  function makeCourtLine(id, role, start, end, formats, includedIn, extra = {}) {
    const normalized = normalizeCourtLine(start, end);
    return {
      id,
      role,
      start: finishRecord({ ...start }),
      end: finishRecord({ ...end }),
      normalized_start: normalized.start,
      normalized_end: normalized.end,
      width_m: LINE_WIDTH_M,
      normalized_width: finishRecord({ x: LINE_WIDTH_M / COURT_WIDTH_M, y: LINE_WIDTH_M / COURT_LENGTH_M }),
      formats: [...formats],
      included_in: [...includedIn],
      line_ownership: 'line-is-part-of-the-area-it-bounds',
      ...extra,
    };
  }

  /**
   * Generate the fixed BWF court lines from the physical dimensions in the
   * README. Coordinates are line center coordinates in metres; line ownership
   * is explicit because a 40 mm line belongs to the area it bounds.
   */
  function generateCourtLines() {
    const xLeft = 0;
    const xRight = COURT_WIDTH_M;
    const xSinglesLeft = SINGLES_SIDE_MARGIN_M;
    const xSinglesRight = COURT_WIDTH_M - SINGLES_SIDE_MARGIN_M;
    const xCenter = COURT_WIDTH_M / 2;
    const full = ['doubles', 'singles'];
    const lines = [
      makeCourtLine(
        'doubles-side-left',
        'doubles-side-boundary',
        { x: xLeft, y: 0 },
        { x: xLeft, y: COURT_LENGTH_M },
        ['doubles'],
        ['doubles-rally-court', 'doubles-service-court'],
        { boundary: true, service_boundary: true },
      ),
      makeCourtLine(
        'doubles-side-right',
        'doubles-side-boundary',
        { x: xRight, y: 0 },
        { x: xRight, y: COURT_LENGTH_M },
        ['doubles'],
        ['doubles-rally-court', 'doubles-service-court'],
        { boundary: true, service_boundary: true },
      ),
      makeCourtLine(
        'singles-side-left',
        'singles-side-boundary',
        { x: xSinglesLeft, y: 0 },
        { x: xSinglesLeft, y: COURT_LENGTH_M },
        ['singles'],
        ['singles-rally-court', 'singles-service-court'],
        { boundary: true, service_boundary: true },
      ),
      makeCourtLine(
        'singles-side-right',
        'singles-side-boundary',
        { x: xSinglesRight, y: 0 },
        { x: xSinglesRight, y: COURT_LENGTH_M },
        ['singles'],
        ['singles-rally-court', 'singles-service-court'],
        { boundary: true, service_boundary: true },
      ),
      makeCourtLine(
        'back-boundary-near',
        'back-boundary',
        { x: xLeft, y: 0 },
        { x: xRight, y: 0 },
        full,
        ['doubles-rally-court', 'singles-rally-court', 'singles-service-court'],
        { boundary: true, service_boundary: true },
      ),
      makeCourtLine(
        'back-boundary-far',
        'back-boundary',
        { x: xLeft, y: COURT_LENGTH_M },
        { x: xRight, y: COURT_LENGTH_M },
        full,
        ['doubles-rally-court', 'singles-rally-court', 'singles-service-court'],
        { boundary: true, service_boundary: true },
      ),
      makeCourtLine(
        'short-service-line-near',
        'short-service-line',
        { x: xLeft, y: SHORT_SERVICE_NEAR_Y_M },
        { x: xRight, y: SHORT_SERVICE_NEAR_Y_M },
        full,
        ['doubles-service-court', 'singles-service-court'],
        { service_line: true },
      ),
      makeCourtLine(
        'short-service-line-far',
        'short-service-line',
        { x: xLeft, y: SHORT_SERVICE_FAR_Y_M },
        { x: xRight, y: SHORT_SERVICE_FAR_Y_M },
        full,
        ['doubles-service-court', 'singles-service-court'],
        { service_line: true },
      ),
      makeCourtLine(
        'doubles-long-service-line-near',
        'doubles-long-service-line',
        { x: xLeft, y: DOUBLES_LONG_SERVICE_NEAR_Y_M },
        { x: xRight, y: DOUBLES_LONG_SERVICE_NEAR_Y_M },
        ['doubles'],
        ['doubles-service-court'],
        { service_line: true, doubles_only: true },
      ),
      makeCourtLine(
        'doubles-long-service-line-far',
        'doubles-long-service-line',
        { x: xLeft, y: DOUBLES_LONG_SERVICE_FAR_Y_M },
        { x: xRight, y: DOUBLES_LONG_SERVICE_FAR_Y_M },
        ['doubles'],
        ['doubles-service-court'],
        { service_line: true, doubles_only: true },
      ),
      makeCourtLine(
        'centre-line-near',
        'centre-line',
        { x: xCenter, y: 0 },
        { x: xCenter, y: SHORT_SERVICE_NEAR_Y_M },
        full,
        ['doubles-service-court', 'singles-service-court'],
        { service_line: true, divides_service_courts: true },
      ),
      makeCourtLine(
        'centre-line-far',
        'centre-line',
        { x: xCenter, y: SHORT_SERVICE_FAR_Y_M },
        { x: xCenter, y: COURT_LENGTH_M },
        full,
        ['doubles-service-court', 'singles-service-court'],
        { service_line: true, divides_service_courts: true },
      ),
      makeCourtLine(
        'net',
        'net',
        { x: xLeft, y: NET_Y_M },
        { x: xRight, y: NET_Y_M },
        full,
        [],
        { boundary: false, physical_net: true, line_ownership: 'physical-net-not-court-area' },
      ),
    ];
    return lines.map((line) => finishRecord(line));
  }

  const COURT_LINES = finishRecord(generateCourtLines());
  const COURT_GEOMETRY = finishRecord({
    coordinate_system: 'court-meters',
    normalized_coordinate_system: 'court-normalized',
    units: 'm',
    length_m: COURT_LENGTH_M,
    width_m: COURT_WIDTH_M,
    line_width_m: LINE_WIDTH_M,
    net_y_m: NET_Y_M,
    net_post_height_m: NET_POST_HEIGHT_M,
    singles_side_margin_m: SINGLES_SIDE_MARGIN_M,
    singles_width_m: SINGLES_WIDTH_M,
    short_service_offset_m: SHORT_SERVICE_OFFSET_M,
    doubles_long_service_offset_m: DOUBLES_LONG_SERVICE_OFFSET_M,
    bounds: { x_min: 0, x_max: COURT_WIDTH_M, y_min: 0, y_max: COURT_LENGTH_M },
    outer_corner_order: [
      { x: 0, y: 0 },
      { x: COURT_WIDTH_M, y: 0 },
      { x: COURT_WIDTH_M, y: COURT_LENGTH_M },
      { x: 0, y: COURT_LENGTH_M },
    ],
    lines: COURT_LINES,
  });

  function getCourtGeometry() {
    return COURT_GEOMETRY;
  }

  function getCourtLine(id) {
    return COURT_LINES.find((line) => line.id === id) || null;
  }

  function projectCourtLines(homography) {
    if (!homography || typeof homography.courtToImage !== 'function') {
      throw new AnalysisError('a fitted homography is required', 'invalid-homography');
    }
    return finishRecord(
      COURT_LINES.map((line) =>
        finishRecord({
          ...line,
          start: homography.courtToImage(line.start),
          end: homography.courtToImage(line.end),
        }),
      ),
    );
  }

  function matrixMultiply(a, b) {
    const result = Array.from({ length: 3 }, () => [0, 0, 0]);
    for (let row = 0; row < 3; row += 1) {
      for (let col = 0; col < 3; col += 1) {
        result[row][col] = a[row][0] * b[0][col] + a[row][1] * b[1][col] + a[row][2] * b[2][col];
      }
    }
    return result;
  }

  function matrixDeterminant(m) {
    return (
      m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1])
      - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0])
      + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0])
    );
  }

  function matrixInverse(m, code = 'near-singular') {
    const determinant = matrixDeterminant(m);
    const scale = Math.max(1, ...m.flat().map((value) => Math.abs(value)));
    if (!Number.isFinite(determinant) || Math.abs(determinant) <= 1e-14 * scale ** 3) {
      throw new AnalysisError('homography matrix is singular or near-singular', code);
    }
    const inverse = [
      [
        (m[1][1] * m[2][2] - m[1][2] * m[2][1]) / determinant,
        (m[0][2] * m[2][1] - m[0][1] * m[2][2]) / determinant,
        (m[0][1] * m[1][2] - m[0][2] * m[1][1]) / determinant,
      ],
      [
        (m[1][2] * m[2][0] - m[1][0] * m[2][2]) / determinant,
        (m[0][0] * m[2][2] - m[0][2] * m[2][0]) / determinant,
        (m[0][2] * m[1][0] - m[0][0] * m[1][2]) / determinant,
      ],
      [
        (m[1][0] * m[2][1] - m[1][1] * m[2][0]) / determinant,
        (m[0][1] * m[2][0] - m[0][0] * m[2][1]) / determinant,
        (m[0][0] * m[1][1] - m[0][1] * m[1][0]) / determinant,
      ],
    ];
    return inverse;
  }

  function solveLinearSystem(matrix, vector, pivotTolerance = 1e-12) {
    const n = vector.length;
    const augmented = matrix.map((row, rowIndex) => [...row, vector[rowIndex]]);
    let largestPivot = 0;
    let smallestPivot = Infinity;

    for (let column = 0; column < n; column += 1) {
      let pivotRow = column;
      for (let row = column + 1; row < n; row += 1) {
        if (Math.abs(augmented[row][column]) > Math.abs(augmented[pivotRow][column])) pivotRow = row;
      }
      const pivot = Math.abs(augmented[pivotRow][column]);
      largestPivot = Math.max(largestPivot, pivot);
      if (!Number.isFinite(pivot) || pivot <= pivotTolerance) {
        throw new AnalysisError('homography seed produces a near-singular system', 'near-singular');
      }
      smallestPivot = Math.min(smallestPivot, pivot);
      [augmented[column], augmented[pivotRow]] = [augmented[pivotRow], augmented[column]];
      const divisor = augmented[column][column];
      for (let item = column; item <= n; item += 1) augmented[column][item] /= divisor;
      for (let row = 0; row < n; row += 1) {
        if (row === column) continue;
        const factor = augmented[row][column];
        if (factor === 0) continue;
        for (let item = column; item <= n; item += 1) augmented[row][item] -= factor * augmented[column][item];
      }
    }

    if (smallestPivot / largestPivot <= pivotTolerance ** 2) {
      throw new AnalysisError('homography seed is numerically ill-conditioned', 'near-singular');
    }
    return augmented.map((row) => row[n]);
  }

  function normalizePointSet(points) {
    const centroid = points.reduce(
      (sum, point) => ({ x: sum.x + point.x / points.length, y: sum.y + point.y / points.length }),
      { x: 0, y: 0 },
    );
    const meanDistance = points.reduce(
      (sum, point) => sum + Math.hypot(point.x - centroid.x, point.y - centroid.y),
      0,
    ) / points.length;
    if (!Number.isFinite(meanDistance) || meanDistance <= 1e-15) {
      throw new AnalysisError('homography points have no measurable extent', 'near-singular');
    }
    const scale = Math.SQRT2 / meanDistance;
    return {
      transform: [
        [scale, 0, -scale * centroid.x],
        [0, scale, -scale * centroid.y],
        [0, 0, 1],
      ],
      points: points.map((point) => ({
        x: scale * (point.x - centroid.x),
        y: scale * (point.y - centroid.y),
      })),
    };
  }

  function validateQuadrilateral(points, name, { minimumAreaRatio = 1e-8, duplicateRatio = 1e-9 } = {}) {
    if (!Array.isArray(points) || points.length !== 4) {
      throw new AnalysisError(`${name} must contain exactly four points`, 'invalid-seed');
    }
    const parsed = points.map((point, index) => pointXY(point, `${name}[${index}]`));
    const xExtent = Math.max(...parsed.map((point) => point.x)) - Math.min(...parsed.map((point) => point.x));
    const yExtent = Math.max(...parsed.map((point) => point.y)) - Math.min(...parsed.map((point) => point.y));
    const scale = Math.max(xExtent, yExtent, ...parsed.flatMap((point) => parsed.map((other) => Math.hypot(point.x - other.x, point.y - other.y))), 1e-15);

    for (let first = 0; first < parsed.length; first += 1) {
      for (let second = first + 1; second < parsed.length; second += 1) {
        if (Math.hypot(parsed[first].x - parsed[second].x, parsed[first].y - parsed[second].y) <= duplicateRatio * scale) {
          throw new AnalysisError(`${name} contains duplicate or near-duplicate points`, 'duplicate-corner');
        }
      }
    }

    const signedCrosses = [];
    for (let index = 0; index < 4; index += 1) {
      const a = parsed[index];
      const b = parsed[(index + 1) % 4];
      const c = parsed[(index + 2) % 4];
      const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
      if (Math.abs(cross) <= minimumAreaRatio * scale ** 2) {
        throw new AnalysisError(`${name} contains collinear or near-collinear corners`, 'collinear-corners');
      }
      signedCrosses.push(Math.sign(cross));
    }
    if (new Set(signedCrosses).size !== 1) {
      throw new AnalysisError(`${name} must be a convex, consistently ordered quadrilateral`, 'invalid-order');
    }

    const area = Math.abs(parsed.reduce((sum, point, index) => {
      const next = parsed[(index + 1) % parsed.length];
      return sum + point.x * next.y - next.x * point.y;
    }, 0)) / 2;
    if (area <= minimumAreaRatio * scale ** 2) {
      throw new AnalysisError(`${name} has insufficient area`, 'near-singular');
    }
    return parsed;
  }

  function fitHomography(sourcePoints, targetPoints, options = {}) {
    const source = validateQuadrilateral(sourcePoints, 'source points', options);
    const target = validateQuadrilateral(targetPoints, 'target points', options);
    const sourceNormalized = normalizePointSet(source);
    const targetNormalized = normalizePointSet(target);
    const matrix = [];
    const vector = [];

    for (let index = 0; index < 4; index += 1) {
      const { x, y } = sourceNormalized.points[index];
      const { x: u, y: v } = targetNormalized.points[index];
      matrix.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
      vector.push(u);
      matrix.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
      vector.push(v);
    }

    const solved = solveLinearSystem(matrix, vector, options.pivotTolerance || 1e-12);
    const normalizedHomography = [
      [solved[0], solved[1], solved[2]],
      [solved[3], solved[4], solved[5]],
      [solved[6], solved[7], 1],
    ];
    const sourceTransform = sourceNormalized.transform;
    const targetTransformInverse = matrixInverse(targetNormalized.transform);
    let homography = matrixMultiply(matrixMultiply(targetTransformInverse, normalizedHomography), sourceTransform);
    const normalization = Math.abs(homography[2][2]) > 1e-14 ? homography[2][2] : Math.max(...homography.flat().map((value) => Math.abs(value)));
    homography = homography.map((row) => row.map((value) => value / normalization));
    const inverse = matrixInverse(homography);

    const targetExtent = Math.max(
      Math.max(...target.map((point) => point.x)) - Math.min(...target.map((point) => point.x)),
      Math.max(...target.map((point) => point.y)) - Math.min(...target.map((point) => point.y)),
      1,
    );
    for (let index = 0; index < 4; index += 1) {
      const projected = applyMatrix(homography, source[index], 'homography fit');
      if (Math.hypot(projected.x - target[index].x, projected.y - target[index].y) > 1e-7 * targetExtent) {
        throw new AnalysisError('homography fit residual is too large', 'near-singular');
      }
    }

    return new Homography(source, target, homography, inverse);
  }

  function applyMatrix(matrix, point, operation = 'projection') {
    const { x, y } = pointXY(point, operation);
    const denominator = matrix[2][0] * x + matrix[2][1] * y + matrix[2][2];
    const scale = Math.max(1, ...matrix.flat().map((value) => Math.abs(value)), Math.abs(x), Math.abs(y));
    if (!Number.isFinite(denominator) || Math.abs(denominator) <= 1e-12 * scale) {
      throw new AnalysisError(`${operation} is at a projective singularity`, 'projection-singular');
    }
    const projected = {
      x: (matrix[0][0] * x + matrix[0][1] * y + matrix[0][2]) / denominator,
      y: (matrix[1][0] * x + matrix[1][1] * y + matrix[1][2]) / denominator,
    };
    if (!Number.isFinite(projected.x) || !Number.isFinite(projected.y)) {
      throw new AnalysisError(`${operation} produced a non-finite point`, 'projection-singular');
    }
    return finishRecord(projected);
  }

  class Homography {
    constructor(sourcePoints, targetPoints, matrix, inverse) {
      this.source_points = finishRecord(sourcePoints.map((point) => ({ ...point })));
      this.target_points = finishRecord(targetPoints.map((point) => ({ ...point })));
      this.matrix = finishRecord(matrix.map((row) => [...row]));
      this.inverse_matrix = finishRecord(inverse.map((row) => [...row]));
      deepFreeze(this);
    }

    mapSourceToTarget(point) {
      return applyMatrix(this.matrix, point, 'source-to-target projection');
    }

    mapTargetToSource(point) {
      return applyMatrix(this.inverse_matrix, point, 'target-to-source projection');
    }

    imageToCourt(point) {
      return this.mapSourceToTarget(point);
    }

    courtToImage(point) {
      return this.mapTargetToSource(point);
    }

    imageToNormalizedCourt(point, options = {}) {
      return normalizeCourtPoint(this.imageToCourt(point), options);
    }

    normalizedCourtToImage(point) {
      return this.courtToImage(denormalizeCourtPoint(point));
    }
  }

  function fitOuterCourtHomography(imageCorners, options = {}) {
    return fitHomography(imageCorners, COURT_GEOMETRY.outer_corner_order, options);
  }

  function confidenceErrors(value, name = 'confidence') {
    const errors = [];
    if (!isRecord(value)) {
      errors.push(`${name} must be a confidence object`);
      return errors;
    }
    validateEnum(value.status, `${name}.status`, ['known', 'unknown'], errors);
    if (value.status === 'known' && (typeof value.value !== 'number' || !Number.isFinite(value.value) || value.value < 0 || value.value > 1)) {
      errors.push(`${name}.value must be a finite number in [0, 1] when known`);
    }
    if (value.status === 'unknown' && value.value !== null) errors.push(`${name}.value must be null when unknown`);
    if (value.reason !== null && value.reason !== undefined && typeof value.reason !== 'string') {
      errors.push(`${name}.reason must be a string or null`);
    }
    return errors;
  }

  function createConfidence(value = null, { reason = 'not-provided' } = {}) {
    if (isRecord(value)) {
      const candidate = {
        value: value.status === 'unknown' ? null : value.value,
        status: value.status,
        reason: value.reason ?? (value.status === 'unknown' ? reason : null),
      };
      const errors = confidenceErrors(candidate);
      if (errors.length) throw new SchemaValidationError('Confidence', errors);
      return finishRecord(candidate);
    }
    if (value === null || value === undefined) return finishRecord({ value: null, status: 'unknown', reason });
    assertFiniteNumber(value, 'confidence', { min: 0, max: 1 });
    return finishRecord({ value, status: 'known', reason: null });
  }

  function validateConfidence(value) {
    const errors = confidenceErrors(value);
    return { valid: errors.length === 0, errors };
  }

  function stableNumber(value, digits = 12) {
    return Number(value.toFixed(digits));
  }

  function provenanceErrors(value, name = 'provenance') {
    const errors = [];
    if (!isRecord(value)) return [`${name} must be an object`];
    validateEnum(value.source, `${name}.source`, EVENT_SOURCES, errors);
    if (typeof value.reason !== 'string' || value.reason.trim() === '') errors.push(`${name}.reason must be a non-empty string`);
    if (value.corrected_at_media_time !== null && value.corrected_at_media_time !== undefined &&
        (typeof value.corrected_at_media_time !== 'number' || !Number.isFinite(value.corrected_at_media_time) || value.corrected_at_media_time < 0)) {
      errors.push(`${name}.corrected_at_media_time must be a non-negative finite number or null`);
    }
    if (!Array.isArray(value.changed_fields) || value.changed_fields.some((field) => typeof field !== 'string')) {
      errors.push(`${name}.changed_fields must be an array of strings`);
    }
    return errors;
  }

  function createCorrectionProvenance({ source = 'manual', reason, corrected_at_media_time = null, changed_fields = [] } = {}) {
    const value = {
      source,
      reason,
      corrected_at_media_time,
      changed_fields: [...changed_fields],
    };
    const errors = provenanceErrors(value);
    if (errors.length) throw new SchemaValidationError('CorrectionProvenance', errors);
    return finishRecord(value);
  }

  function validateCorrectionProvenance(value) {
    const errors = provenanceErrors(value);
    return { valid: errors.length === 0, errors };
  }

  function normalizeProvenanceList(value) {
    if (value === undefined || value === null) return [];
    if (!Array.isArray(value)) throw new SchemaValidationError('CorrectionProvenance', ['must be an array']);
    return value.map((item) => {
      const candidate = createCorrectionProvenance(item);
      return candidate;
    });
  }

  function eventErrors(value) {
    const errors = [];
    if (!isRecord(value)) return ['value must be an object'];
    for (const field of ['event_id', 'rally_id']) {
      if (typeof value[field] !== 'string' || value[field].trim() === '') errors.push(`${field} must be a non-empty string`);
    }
    if (value.player_id !== null && (typeof value.player_id !== 'string' || value.player_id.trim() === '')) {
      errors.push('player_id must be a non-empty string or null');
    }
    if (value.sequence !== null && (!Number.isInteger(value.sequence) || value.sequence < 0)) {
      errors.push('sequence must be a non-negative integer or null');
    }
    if (value.hit_media_time !== null && (typeof value.hit_media_time !== 'number' || !Number.isFinite(value.hit_media_time) || value.hit_media_time < 0)) {
      errors.push('hit_media_time must be a non-negative finite number or null');
    }
    validateEnum(value.shot_family, `${'shot_family'}`, [...COARSE_SHOT_FAMILIES, SHOT_FAMILY_UNKNOWN], errors);
    validateEnum(value.source, 'source', EVENT_SOURCES, errors);
    validateEnum(value.status, 'status', EVENT_STATUSES, errors);
    errors.push(...confidenceErrors(value.classification_confidence, 'classification_confidence'));
    errors.push(...confidenceErrors(value.geometry_confidence, 'geometry_confidence'));
    if (value.tracking_confidence !== null && value.tracking_confidence !== undefined) {
      errors.push(...confidenceErrors(value.tracking_confidence, 'tracking_confidence'));
    }
    if (value.label !== null && value.label !== undefined && !MANUAL_SHOT_LABELS.includes(value.label)) {
      errors.push(`label must be one of: ${MANUAL_SHOT_LABELS.join(', ')}`);
    }
    if (!Array.isArray(value.correction_provenance)) errors.push('correction_provenance must be an array');
    else value.correction_provenance.forEach((item, index) => errors.push(...provenanceErrors(item, `correction_provenance[${index}]`)));
    if (value.created_at_wall_time !== null && value.created_at_wall_time !== undefined && typeof value.created_at_wall_time !== 'string') {
      errors.push('created_at_wall_time must be a string or null');
    }
    return errors;
  }

  function validateStrokeEvent(value) {
    const errors = eventErrors(value);
    return { valid: errors.length === 0, errors };
  }

  function createStrokeEvent(input) {
    assertObject(input, 'StrokeEvent');
    const value = {
      event_id: input.event_id,
      rally_id: input.rally_id,
      sequence: input.sequence ?? null,
      player_id: input.player_id ?? null,
      shot_family: input.shot_family ?? SHOT_FAMILY_UNKNOWN,
      label: input.label ?? null,
      hit_media_time: input.hit_media_time ?? null,
      source: input.source ?? 'unknown',
      classification_confidence: createConfidence(input.classification_confidence),
      geometry_confidence: createConfidence(input.geometry_confidence),
      tracking_confidence: input.tracking_confidence === undefined ? null : createConfidence(input.tracking_confidence),
      status: input.status ?? 'unknown',
      created_at_wall_time: input.created_at_wall_time ?? null,
      correction_provenance: normalizeProvenanceList(input.correction_provenance),
    };
    for (const field of ['evidence', 'player_evidence', 'shuttle_evidence', 'shot_evidence', 'landing_evidence']) {
      if (Object.prototype.hasOwnProperty.call(input, field)) value[field] = deepClone(input[field]);
    }
    const errors = eventErrors(value);
    if (errors.length) throw new SchemaValidationError('StrokeEvent', errors);
    return finishRecord(value);
  }

  function correctStrokeEvent(event, patch, provenance = {}) {
    const original = createStrokeEvent(event);
    assertObject(patch, 'StrokeEvent correction');
    if (Object.prototype.hasOwnProperty.call(patch, 'event_id') && patch.event_id !== original.event_id) {
      throw new AnalysisError('a correction must preserve event_id', 'correction-id-change');
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'correction_provenance')) {
      throw new AnalysisError('correction provenance is appended automatically', 'correction-provenance-overwrite');
    }
    const unknownFields = Object.keys(patch).filter((field) => !STROKE_EVENT_FIELDS.includes(field));
    if (unknownFields.length) throw new AnalysisError(`unknown correction field(s): ${unknownFields.join(', ')}`, 'unknown-correction-field');
    const changedFields = Object.keys(patch).filter((field) => field !== 'source' && field !== 'status');
    const entry = createCorrectionProvenance({
      source: provenance.source ?? 'manual',
      reason: provenance.reason,
      corrected_at_media_time: provenance.corrected_at_media_time ?? null,
      changed_fields: changedFields,
    });
    return createStrokeEvent({
      ...original,
      ...deepClone(patch),
      event_id: original.event_id,
      source: 'corrected',
      status: 'corrected',
      correction_provenance: [...original.correction_provenance, entry],
    });
  }

  function replaceCorrectedStrokeEvent(events, eventId, patch, provenance = {}) {
    if (!Array.isArray(events)) throw new SchemaValidationError('StrokeEventCollection', ['events must be an array']);
    const normalized = events.map((event) => createStrokeEvent(event));
    const matching = normalized.filter((event) => event.event_id === eventId);
    if (matching.length === 0) throw new AnalysisError(`event ${eventId} was not found`, 'event-not-found');
    if (matching.length > 1) throw new AnalysisError(`event ${eventId} occurs more than once`, 'duplicate-event-id');
    return finishRecord(normalized.map((event) => event.event_id === eventId ? correctStrokeEvent(event, patch, provenance) : event));
  }

  function inferScoreState(score) {
    if (!isRecord(score)) return 'unknown';
    const left = score.player_a ?? score.a ?? score.home;
    const right = score.player_b ?? score.b ?? score.away;
    if (!Number.isFinite(left) || !Number.isFinite(right) || left < 0 || right < 0) return 'unknown';
    return Math.abs(left - right) <= 2 && Math.max(left, right) >= 18 ? 'tight' : 'ordinary';
  }

  function inferGamePoint(score) {
    if (!isRecord(score)) return null;
    if (typeof score.game_point === 'boolean') return score.game_point;
    const left = score.player_a ?? score.a ?? score.home;
    const right = score.player_b ?? score.b ?? score.away;
    if (!Number.isFinite(left) || !Number.isFinite(right)) return null;
    return Math.max(left, right) >= 20 && Math.abs(left - right) <= 1;
  }

  function normalizeScoreContext(value) {
    if (value === undefined || value === null) {
      return finishRecord({ state: 'unknown', game_point: null, source: 'unknown', score: null });
    }
    assertObject(value, 'ScoreContext');
    const score = value.score === undefined ? null : deepClone(value.score);
    const candidate = {
      state: value.state ?? inferScoreState(score),
      game_point: value.game_point ?? inferGamePoint(score),
      source: value.source ?? 'unknown',
      score,
    };
    const errors = [];
    validateEnum(candidate.state, 'score_context.state', ['tight', 'ordinary', 'unknown'], errors);
    validateEnum(candidate.source, 'score_context.source', ['ocr', 'manual', 'unknown'], errors);
    if (candidate.game_point !== null && typeof candidate.game_point !== 'boolean') errors.push('score_context.game_point must be boolean or null');
    if (errors.length) throw new SchemaValidationError('ScoreContext', errors);
    return finishRecord(candidate);
  }

  function outcomeErrors(value, name = 'winner_state') {
    const errors = [];
    if (!isRecord(value)) return [`${name} must be an object`];
    validateEnum(value.label, `${name}.label`, OUTCOME_LABELS, errors);
    if (value.label !== 'unclassified' && (typeof value.player_id !== 'string' || value.player_id.trim() === '')) {
      errors.push(`${name}.player_id is required for a classified outcome`);
    }
    if (value.label === 'unclassified' && value.player_id !== null) errors.push(`${name}.player_id must be null when unclassified`);
    errors.push(...confidenceErrors(value.confidence, `${name}.confidence`));
    validateEnum(value.source, `${name}.source`, EVENT_SOURCES, errors);
    validateEnum(value.status, `${name}.status`, EVENT_STATUSES, errors);
    if (!Array.isArray(value.evidence)) errors.push(`${name}.evidence must be an array`);
    if (!Array.isArray(value.correction_provenance)) errors.push(`${name}.correction_provenance must be an array`);
    else value.correction_provenance.forEach((item, index) => errors.push(...provenanceErrors(item, `${name}.correction_provenance[${index}]`)));
    return errors;
  }

  function validateWinnerState(value) {
    const errors = outcomeErrors(value);
    return { valid: errors.length === 0, errors };
  }

  function createWinnerState(input = {}) {
    assertObject(input, 'WinnerState');
    const value = {
      label: input.label ?? 'unclassified',
      player_id: input.player_id ?? null,
      confidence: createConfidence(input.confidence),
      source: input.source ?? 'auto',
      status: input.status ?? 'unclassified',
      evidence: input.evidence === undefined ? [] : deepClone(input.evidence),
      correction_provenance: normalizeProvenanceList(input.correction_provenance),
    };
    const errors = outcomeErrors(value);
    if (errors.length) throw new SchemaValidationError('WinnerState', errors);
    return finishRecord(value);
  }

  function rallyErrors(value) {
    const errors = [];
    if (!isRecord(value)) return ['value must be an object'];
    if (typeof value.rally_id !== 'string' || value.rally_id.trim() === '') errors.push('rally_id must be a non-empty string');
    if (value.start_media_time !== null && (typeof value.start_media_time !== 'number' || !Number.isFinite(value.start_media_time) || value.start_media_time < 0)) {
      errors.push('start_media_time must be a non-negative finite number or null');
    }
    if (value.end_media_time !== null && (typeof value.end_media_time !== 'number' || !Number.isFinite(value.end_media_time) ||
        (value.start_media_time !== null && value.end_media_time < value.start_media_time))) {
      errors.push('end_media_time must be null or a finite number no earlier than start_media_time');
    }
    validateEnum(value.status, 'status', RALLY_STATUSES, errors);
    if (value.status === 'completed' && value.end_media_time === null) errors.push('completed rallies require end_media_time');
    if (!Array.isArray(value.stroke_event_ids) || value.stroke_event_ids.some((id) => typeof id !== 'string')) errors.push('stroke_event_ids must be an array of strings');
    if (new Set(value.stroke_event_ids || []).size !== (value.stroke_event_ids || []).length) errors.push('stroke_event_ids must not contain duplicates');
    if (!Number.isInteger(value.shot_count) || value.shot_count < 0) errors.push('shot_count must be a non-negative integer');
    if (!Array.isArray(value.coarse_shot_families)) errors.push('coarse_shot_families must be an array');
    else value.coarse_shot_families.forEach((family) => validateEnum(family, 'coarse_shot_families item', COARSE_SHOT_FAMILIES, errors));
    errors.push(...outcomeErrors(value.winner_state));
    if (value.winner !== null && (typeof value.winner !== 'string' || value.winner.trim() === '')) errors.push('winner must be a non-empty string or null');
    if (isRecord(value.winner_state) && value.winner !== value.winner_state.player_id) errors.push('winner must mirror winner_state.player_id');
    if (value.lose_reason !== null && !OUTCOME_LABELS.includes(value.lose_reason)) errors.push('lose_reason must be a valid outcome label or null');
    if (!isRecord(value.score_context)) errors.push('score_context must be an object');
    if (value.highlight_index !== null && (typeof value.highlight_index !== 'number' || !Number.isFinite(value.highlight_index) || value.highlight_index < 0 || value.highlight_index > 100)) {
      errors.push('highlight_index must be null or a number in [0, 100]');
    }
    errors.push(...confidenceErrors(value.aggregate_confidence, 'aggregate_confidence'));
    validateEnum(value.source, 'source', EVENT_SOURCES, errors);
    if (!Array.isArray(value.correction_provenance)) errors.push('correction_provenance must be an array');
    else value.correction_provenance.forEach((item, index) => errors.push(...provenanceErrors(item, `correction_provenance[${index}]`)));
    if (value.evidence_state !== undefined) validateEnum(value.evidence_state, 'evidence_state', EVIDENCE_STATES, errors);
    if (value.partial_reasons !== undefined && (!Array.isArray(value.partial_reasons) || value.partial_reasons.some((reason) => typeof reason !== 'string'))) {
      errors.push('partial_reasons must be an array of strings');
    }
    if (value.termination !== undefined) validateEnum(value.termination, 'termination', RALLY_TERMINATIONS, errors);
    if (value.boundary_media_time !== undefined && value.boundary_media_time !== null &&
        (typeof value.boundary_media_time !== 'number' || !Number.isFinite(value.boundary_media_time) || value.boundary_media_time < 0)) {
      errors.push('boundary_media_time must be a non-negative finite number or null');
    }
    if (value.camera_cut_id !== undefined && value.camera_cut_id !== null && typeof value.camera_cut_id !== 'string') {
      errors.push('camera_cut_id must be a string or null');
    }
    if (value.line_calls !== undefined) {
      if (!Array.isArray(value.line_calls)) errors.push('line_calls must be an array of objects');
      else value.line_calls.forEach((call, index) => errors.push(...lineCallErrors(call).map((error) => `line_calls[${index}].${error}`)));
    }
    return errors;
  }

  function validateRallyRecord(value) {
    const errors = rallyErrors(value);
    return { valid: errors.length === 0, errors };
  }

  function createRallyRecord(input) {
    assertObject(input, 'RallyRecord');
    const value = {
      rally_id: input.rally_id,
      start_media_time: input.start_media_time ?? null,
      end_media_time: input.end_media_time ?? null,
      status: input.status ?? 'in_progress',
      stroke_event_ids: input.stroke_event_ids === undefined ? [] : [...input.stroke_event_ids],
      shot_count: input.shot_count ?? (input.stroke_event_ids ? input.stroke_event_ids.length : 0),
      coarse_shot_families: input.coarse_shot_families === undefined ? [] : [...new Set(input.coarse_shot_families)],
      winner_state: createWinnerState(input.winner_state ?? {}),
      winner: input.winner ?? (input.winner_state?.player_id ?? null),
      lose_reason: input.lose_reason ?? ((input.winner_state?.label === 'forced_error' || input.winner_state?.label === 'unforced_error') ? input.winner_state.label : null),
      score_context: normalizeScoreContext(input.score_context),
      highlight_index: input.highlight_index ?? null,
      aggregate_confidence: createConfidence(input.aggregate_confidence),
      source: input.source ?? 'auto',
      correction_provenance: normalizeProvenanceList(input.correction_provenance),
    };
    for (const field of RALLY_OPTIONAL_FIELDS) {
      if (!Object.prototype.hasOwnProperty.call(input, field)) continue;
      value[field] = field === 'line_calls' && Array.isArray(input[field])
        ? input[field].map((call) => createLineCallState(call))
        : deepClone(input[field]);
    }
    const errors = rallyErrors(value);
    if (errors.length) throw new SchemaValidationError('RallyRecord', errors);
    return finishRecord(value);
  }

  function lineCallErrors(value) {
    const errors = [];
    if (!isRecord(value)) return ['value must be an object'];
    validateEnum(value.state, 'state', LINE_CALL_LABELS, errors);
    if (value.state !== 'unknown' && value.relevant_line_id !== null && value.relevant_line_id !== undefined && typeof value.relevant_line_id !== 'string') {
      errors.push('relevant_line_id must be a string or null');
    }
    if (value.landing_point !== null && value.landing_point !== undefined) {
      try {
        pointXY(value.landing_point, 'landing_point');
      } catch (error) {
        errors.push(error.message);
      }
    }
    if (value.distance_to_line_m !== null && (typeof value.distance_to_line_m !== 'number' || !Number.isFinite(value.distance_to_line_m) || value.distance_to_line_m < 0)) {
      errors.push('distance_to_line_m must be null or a non-negative finite number');
    }
    if (value.timestamp_media_time !== null && (typeof value.timestamp_media_time !== 'number' || !Number.isFinite(value.timestamp_media_time) || value.timestamp_media_time < 0)) {
      errors.push('timestamp_media_time must be a non-negative finite number or null');
    }
    errors.push(...confidenceErrors(value.confidence, 'confidence'));
    validateEnum(value.source, 'source', EVENT_SOURCES, errors);
    validateEnum(value.status, 'status', EVENT_STATUSES, errors);
    if (!Array.isArray(value.evidence)) errors.push('evidence must be an array');
    if (!Array.isArray(value.correction_provenance)) errors.push('correction_provenance must be an array');
    else value.correction_provenance.forEach((item, index) => errors.push(...provenanceErrors(item, `correction_provenance[${index}]`)));
    return errors;
  }

  function validateLineCallState(value) {
    const errors = lineCallErrors(value);
    return { valid: errors.length === 0, errors };
  }

  function createLineCallState(input = {}) {
    assertObject(input, 'LineCallState');
    const value = {
      state: input.state ?? 'unknown',
      relevant_line_id: input.relevant_line_id ?? null,
      landing_point: input.landing_point === undefined || input.landing_point === null
        ? null
        : (() => {
          const point = pointXY(input.landing_point, 'landing_point');
          return createNormalizedPoint(point.x, point.y, { allowOutside: true });
        })(),
      distance_to_line_m: input.distance_to_line_m ?? null,
      timestamp_media_time: input.timestamp_media_time ?? null,
      confidence: createConfidence(input.confidence),
      source: input.source ?? 'unknown',
      status: input.status ?? (input.state === 'unknown' || input.state === undefined ? 'unknown' : 'suggested'),
      evidence: input.evidence === undefined ? [] : deepClone(input.evidence),
      correction_provenance: normalizeProvenanceList(input.correction_provenance),
    };
    const errors = lineCallErrors(value);
    if (errors.length) throw new SchemaValidationError('LineCallState', errors);
    return finishRecord(value);
  }

  function classifyOutcomeFromWinnerState(winnerState) {
    return winnerState && OUTCOME_LABELS.includes(winnerState.label) ? winnerState.label : 'unclassified';
  }

  function normalizeFeatureNumber(value, name, { min = 0, max = Infinity } = {}) {
    if (value === undefined || value === null) return null;
    assertFiniteNumber(value, name, { min, max });
    return value;
  }

  function createCoarseShotFeatures(input = {}) {
    assertObject(input, 'CoarseShotFeatures');
    let flightDistance = input.flight_distance_m;
    let landingDepth = input.landing_depth_m;
    if ((flightDistance === undefined || landingDepth === undefined) && input.impact_point && input.landing_point) {
      const impact = normalizeCourtPoint(input.impact_point, { allowOutside: true });
      const landing = normalizeCourtPoint(input.landing_point, { allowOutside: true });
      flightDistance = Math.hypot(
        (landing.x - impact.x) * COURT_WIDTH_M,
        (landing.y - impact.y) * COURT_LENGTH_M,
      );
      // Depth is measured from the net on the receiver's half, independent of
      // which half is represented by y <= 0.5 or y >= 0.5.
      landingDepth = (landing.y <= 0.5 ? 0.5 - landing.y : landing.y - 0.5) * COURT_LENGTH_M;
    }
    const value = {
      flight_distance_m: normalizeFeatureNumber(flightDistance, 'flight_distance_m'),
      landing_depth_m: normalizeFeatureNumber(landingDepth, 'landing_depth_m', { max: COURT_LENGTH_M / 2 }),
      apex_height_m: normalizeFeatureNumber(input.apex_height_m, 'apex_height_m'),
      impact_height_m: normalizeFeatureNumber(input.impact_height_m, 'impact_height_m'),
      downward_speed_mps: normalizeFeatureNumber(input.downward_speed_mps, 'downward_speed_mps'),
      flight_time_s: normalizeFeatureNumber(input.flight_time_s, 'flight_time_s'),
    };
    value.missing = Object.keys(value).filter((key) => key !== 'missing' && value[key] === null);
    return finishRecord(value);
  }

  const COARSE_RULE_THRESHOLDS = finishRecord({
    net: { max_landing_depth_m: 1.5, max_flight_distance_m: 3.5 },
    smash: { min_impact_height_m: 1.5, min_downward_speed_mps: 5, min_flight_distance_m: 2 },
    clear: { min_landing_depth_m: 4.8, min_apex_height_m: 2 },
    drop: { min_landing_depth_m: 1.5, max_landing_depth_m: 4.8, max_apex_height_m: 2.5 },
  });

  /**
   * Classify only from supplied coarse features. This is a rule seam, not a
   * detector or model: insufficient features intentionally produce unknown.
   */
  function classifyCoarseShot(input) {
    const features = input && input.missing ? input : createCoarseShotFeatures(input);
    const net = COARSE_RULE_THRESHOLDS.net;
    if (
      features.landing_depth_m !== null && features.flight_distance_m !== null &&
      features.landing_depth_m <= net.max_landing_depth_m && features.flight_distance_m <= net.max_flight_distance_m
    ) {
      return finishRecord({
        shot_family: 'net',
        status: 'classified',
        confidence: createConfidence(0.75),
        rule: 'net: landing depth <= 1.5m and flight distance <= 3.5m',
        features_used: ['landing_depth_m', 'flight_distance_m'],
        explanation: 'Near-net landing and short travel matched the net rule.',
      });
    }
    const smash = COARSE_RULE_THRESHOLDS.smash;
    if (
      features.impact_height_m !== null && features.downward_speed_mps !== null && features.flight_distance_m !== null &&
      features.impact_height_m >= smash.min_impact_height_m &&
      features.downward_speed_mps >= smash.min_downward_speed_mps &&
      features.flight_distance_m >= smash.min_flight_distance_m
    ) {
      return finishRecord({
        shot_family: 'smash',
        status: 'classified',
        confidence: createConfidence(0.8),
        rule: 'smash: impact height >= 1.5m, downward speed >= 5m/s, flight distance >= 2m',
        features_used: ['impact_height_m', 'downward_speed_mps', 'flight_distance_m'],
        explanation: 'High impact, fast downward travel, and sufficient travel matched the smash rule.',
      });
    }
    const clear = COARSE_RULE_THRESHOLDS.clear;
    if (
      features.landing_depth_m !== null && features.apex_height_m !== null &&
      features.landing_depth_m >= clear.min_landing_depth_m && features.apex_height_m >= clear.min_apex_height_m
    ) {
      return finishRecord({
        shot_family: 'clear',
        status: 'classified',
        confidence: createConfidence(0.75),
        rule: 'clear: landing depth >= 4.8m and apex height >= 2m',
        features_used: ['landing_depth_m', 'apex_height_m'],
        explanation: 'Deep landing and high trajectory matched the clear rule.',
      });
    }
    const drop = COARSE_RULE_THRESHOLDS.drop;
    if (
      features.landing_depth_m !== null && features.apex_height_m !== null &&
      features.landing_depth_m > drop.min_landing_depth_m && features.landing_depth_m < drop.max_landing_depth_m &&
      features.apex_height_m <= drop.max_apex_height_m
    ) {
      return finishRecord({
        shot_family: 'drop',
        status: 'classified',
        confidence: createConfidence(0.65),
        rule: 'drop: landing depth in (1.5m, 4.8m) and apex height <= 2.5m',
        features_used: ['landing_depth_m', 'apex_height_m'],
        explanation: 'Intermediate landing depth and low trajectory matched the drop rule.',
      });
    }
    const missing = ['landing_depth_m', 'flight_distance_m', 'apex_height_m', 'impact_height_m', 'downward_speed_mps']
      .filter((field) => features[field] === null);
    return finishRecord({
      shot_family: SHOT_FAMILY_UNKNOWN,
      status: 'unclassified',
      confidence: createConfidence(null, { reason: missing.length ? 'insufficient-features' : 'no-rule-match' }),
      rule: null,
      features_used: Object.keys(features).filter((field) => field !== 'missing' && features[field] !== null),
      explanation: missing.length ? `Unclassified because required features are missing: ${missing.join(', ')}.` : 'No coarse rule matched.',
    });
  }

  function canonicalOutcomeLabel(value) {
    if (typeof value !== 'string') return null;
    const normalized = value.trim().toLowerCase().replace(/[ -]+/g, '_');
    if (normalized === 'forcederror') return 'forced_error';
    if (normalized === 'unforcederror') return 'unforced_error';
    return OUTCOME_LABELS.includes(normalized) ? normalized : null;
  }

  function canonicalEvidenceStatus(value, fallback = 'unknown') {
    if (typeof value !== 'string') return fallback;
    const normalized = value.trim().toLowerCase().replace(/[ -]+/g, '_');
    if (normalized === 'unknown' || normalized === 'unclassified') return 'unknown';
    if (['accepted', 'suggested', 'corrected', 'partial'].includes(normalized)) return normalized;
    return fallback;
  }

  function canonicalEventStatus(value, fallback = 'unknown') {
    const status = canonicalEvidenceStatus(value, fallback);
    return status === 'unknown' ? (value === 'unclassified' ? 'unclassified' : 'unknown') : status;
  }

  function mediaTimeOf(value) {
    if (!isRecord(value)) return null;
    const candidate = value.hit_media_time ?? value.media_time ?? value.timestamp_media_time ?? value.start_media_time ?? value.end_media_time ?? value.timestamp ?? value.time;
    return typeof candidate === 'number' && Number.isFinite(candidate) && candidate >= 0 ? candidate : null;
  }

  function stableIdentifier(value) {
    if (typeof value === 'string' && value.trim() !== '') return value;
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
    return null;
  }

  function explicitPlayerId(value) {
    if (typeof value === 'string' && value.trim() !== '') return value;
    if (!isRecord(value)) return null;
    const candidate = value.player_id ?? value.id;
    return stableIdentifier(candidate);
  }

  function coarseFamilyFromValue(value) {
    if (typeof value !== 'string') return SHOT_FAMILY_UNKNOWN;
    const normalized = value.trim().toLowerCase().replace(/[ _-]+/g, '');
    if (normalized === 'clear') return 'clear';
    if (normalized === 'drop') return 'drop';
    if (normalized === 'smash' || normalized === 'halfsmash') return 'smash';
    if (normalized === 'net' || normalized === 'netshot' || normalized === 'netkill') return 'net';
    return SHOT_FAMILY_UNKNOWN;
  }

  function evidenceStatusForChannel(channel) {
    if (!isRecord(channel)) return 'unknown';
    return canonicalEvidenceStatus(channel.status ?? channel.state, 'unknown');
  }

  function knownPlayerId(value) {
    const playerId = explicitPlayerId(value);
    return playerId && playerId.toLowerCase() !== 'unknown' ? playerId : null;
  }

  function normalizeOutcomeEvidence(input = {}) {
    if (!isRecord(input)) return null;
    const candidate = input.winner_state ?? input.outcome_state ?? input.outcome_evidence;
    if (!isRecord(candidate)) return null;
    const label = canonicalOutcomeLabel(candidate.label ?? candidate.outcome);
    if (!label) return null;
    return candidate;
  }

  function normalizeLineCallEvidence(input, fallbackTime = null, fallbackStatus = 'unknown') {
    if (input === undefined || input === null) return createLineCallState({ timestamp_media_time: fallbackTime });
    const raw = typeof input === 'string' ? { state: input } : (isRecord(input) ? input : {});
    const landingPoint = raw.landing_point ?? raw.point ?? (
      Number.isFinite(raw.x) && Number.isFinite(raw.y) ? { x: raw.x, y: raw.y } : null
    );
    const state = String(raw.state ?? raw.call ?? raw.line_call ?? 'unknown').toLowerCase();
    const allowedState = LINE_CALL_LABELS.includes(state) ? state : 'unknown';
    return createLineCallState({
      state: allowedState,
      relevant_line_id: raw.relevant_line_id ?? raw.line_id ?? null,
      landing_point: landingPoint,
      distance_to_line_m: raw.distance_to_line_m ?? raw.distance_m ?? null,
      timestamp_media_time: raw.timestamp_media_time ?? raw.media_time ?? fallbackTime,
      confidence: raw.confidence,
      source: raw.source ?? 'unknown',
      status: raw.status ?? (EVIDENCE_STATES.includes(state) ? state : (allowedState === 'unknown' ? fallbackStatus : 'suggested')),
      evidence: raw.evidence === undefined ? [deepClone(input)] : deepClone(raw.evidence),
      correction_provenance: raw.correction_provenance,
    });
  }

  function eventConfidence(event) {
    if (!event) return null;
    return event.tracking_confidence || event.geometry_confidence || event.classification_confidence || null;
  }

  function attributionInputEvents(input) {
    const values = input?.events ?? input?.stroke_events ?? input?.strokeEvents ?? [];
    if (!Array.isArray(values)) return [];
    return values.map((event) => createStrokeEvent(event));
  }

  function acceptedEvidenceStatus(status) {
    return status === 'accepted' || status === 'corrected';
  }

  /**
   * Attribute only what the supplied terminal evidence can establish. In
   * particular, an OUT call identifies a losing hitter, but does not by itself
   * establish forced versus unforced error. A suggested/partial/unknown call is
   * never promoted to an official-looking outcome.
   */
  function attributeRallyOutcome(input = {}) {
    assertObject(input, 'RallyOutcomeInput');
    const events = attributionInputEvents(input)
      .filter((event) => acceptedEvidenceStatus(event.status))
      .sort((left, right) => (left.hit_media_time ?? Infinity) - (right.hit_media_time ?? Infinity) ||
        (left.sequence ?? Infinity) - (right.sequence ?? Infinity) || left.event_id.localeCompare(right.event_id));
    const finalEvent = input.final_event ? createStrokeEvent(input.final_event) : events[events.length - 1] || null;
    const finalEventIsAccepted = Boolean(finalEvent && acceptedEvidenceStatus(finalEvent.status));
    const rawLanding = input.landing_call ?? input.line_call ?? input.landing ?? input.final_landing ??
      finalEvent?.landing_evidence ?? null;
    let landing;
    try {
      landing = normalizeLineCallEvidence(rawLanding, mediaTimeOf(finalEvent), input.landing_status ?? input.status ?? finalEvent?.status ?? 'unknown');
    } catch (error) {
      landing = createLineCallState({ timestamp_media_time: mediaTimeOf(finalEvent), evidence: [{ kind: 'invalid-landing-evidence', message: error.message }] });
    }
    const termination = isRecord(input.termination) ? input.termination : { outcome: input.termination };
    const explicit = normalizeOutcomeEvidence(input) || termination;
    const explicitLabel = canonicalOutcomeLabel(
      input.outcome ?? input.label ?? explicit?.label ?? explicit?.outcome ?? explicit?.lose_reason,
    );
    const explicitWinner = knownPlayerId(
      input.winner_player_id ?? input.winner_id ?? explicit?.winner_player_id ?? explicit?.player_id,
    );
    const explicitUnknown = explicitLabel === 'unclassified' && (
      Object.prototype.hasOwnProperty.call(input, 'outcome') ||
      Object.prototype.hasOwnProperty.call(input, 'label') ||
      Object.prototype.hasOwnProperty.call(input, 'winner_state') ||
      Object.prototype.hasOwnProperty.call(input, 'outcome_state') ||
      Object.prototype.hasOwnProperty.call(input, 'outcome_evidence') ||
      (isRecord(input.termination) && Object.prototype.hasOwnProperty.call(input.termination, 'outcome'))
    );
    const finalPlayer = knownPlayerId(finalEvent?.player_id ?? input.final_player_id);
    const participants = [...new Set([
      ...events.map((event) => knownPlayerId(event.player_id)).filter(Boolean),
      ...((Array.isArray(input.players) ? input.players : []).map(knownPlayerId).filter(Boolean)),
      knownPlayerId(input.opponent_player_id),
      finalPlayer,
    ].filter(Boolean))];
    const landingAuthoritative = acceptedEvidenceStatus(landing.status) && (landing.state === 'in' || landing.state === 'out');
    const explicitSource = explicit?.source ?? input.source ?? 'unknown';
    const explicitStatus = canonicalEventStatus(explicit?.status ?? input.status,
      explicitSource === 'manual' || explicitSource === 'corrected' ? 'accepted' : 'unknown');
    const explicitIsTrusted = !['partial', 'unknown', 'unclassified'].includes(explicitStatus) &&
      (explicitSource === 'manual' || explicitSource === 'corrected' || acceptedEvidenceStatus(explicitStatus));
    const landingEvidenceError = Array.isArray(rawLanding?.evidence)
      ? rawLanding.evidence.map((entry) => (isRecord(entry) ? entry.error_type : null)).find(Boolean)
      : null;
    const errorType = canonicalOutcomeLabel(input.error_type ?? input.error ?? termination.error_type ?? rawLanding?.error_type ?? landingEvidenceError ?? finalEvent?.landing_evidence?.error_type) ??
      (explicitLabel === 'forced_error' || explicitLabel === 'unforced_error' ? explicitLabel : null);
    const rallyEnded = input.completed === true || input.rally_ended === true ||
      input.type === 'rally_end' || input.event_type === 'rally_end' || input.termination === 'rally_end' ||
      (isRecord(termination) && (termination.type === 'rally_end' || termination.kind === 'rally_end'));
    const evidence = [];
    if (finalEvent) evidence.push({ kind: 'final-stroke', event_id: finalEvent.event_id, player_id: finalEvent.player_id, status: finalEvent.status });
    evidence.push({ kind: 'landing', state: landing.state, status: landing.status, relevant_line_id: landing.relevant_line_id });
    if (landing.correction_provenance.length) evidence.push({ kind: 'landing-correction-provenance', provenance: deepClone(landing.correction_provenance) });
    if (isRecord(input.termination) || input.termination !== undefined) evidence.push({ kind: 'termination', value: deepClone(input.termination) });
    if (Array.isArray(explicit?.evidence)) evidence.push(...deepClone(explicit.evidence));
    if (Array.isArray(input.evidence)) evidence.push(...deepClone(input.evidence));

    let label = 'unclassified';
    let winnerPlayer = null;
    let reason = 'outcome-uncertain';
    let confidence = input.confidence;
    let source = explicitSource;
    let status = explicitStatus;

    // An explicitly accepted/manual outcome is evidence in its own right. It is
    // still required to identify the winning player; null is never a placeholder.
    const explicitCanClassify = explicitLabel && explicitWinner && explicitIsTrusted &&
      (landingAuthoritative || explicitSource === 'manual' || explicitSource === 'corrected');
    if (explicitCanClassify) {
      label = explicitLabel;
      winnerPlayer = explicitWinner;
      reason = 'explicit-terminal-outcome';
    } else if (!explicitUnknown && landingAuthoritative && landing.state === 'out' && finalPlayer && finalEventIsAccepted) {
      // An OUT call establishes the opponent as winner only when the opponent is
      // unambiguous. The error class remains unknown unless explicitly supplied.
      const opponents = participants.filter((playerId) => playerId !== finalPlayer);
      if (opponents.length === 1) {
        winnerPlayer = opponents[0];
        label = errorType === 'forced_error' || errorType === 'unforced_error' ? errorType : 'unclassified';
        reason = label === 'unclassified' ? 'out-landing-without-error-class' : 'out-landing-and-explicit-error-class';
      } else {
        reason = 'out-landing-opponent-ambiguous';
      }
    } else if (!explicitUnknown && landingAuthoritative && landing.state === 'in' && finalPlayer && finalEventIsAccepted && rallyEnded) {
      label = 'winner';
      winnerPlayer = finalPlayer;
      reason = 'in-landing-and-rally-end';
    } else if (explicitLabel && !explicitIsTrusted) {
      reason = 'terminal-outcome-not-accepted';
    } else if (!landingAuthoritative) {
      reason = 'final-landing-unknown';
    } else if (!finalEventIsAccepted) {
      reason = 'final-stroke-not-accepted';
    } else if (!finalPlayer) {
      reason = 'final-player-unknown';
    }

    // WinnerState intentionally cannot carry a player for an unclassified label;
    // retain the losing/final evidence above instead of making a partial winner.
    if (label === 'unclassified') winnerPlayer = null;
    const knownConfidences = [landing.confidence, eventConfidence(finalEvent)].filter((value) => value && value.status === 'known');
    if (confidence === undefined && knownConfidences.length === 2) confidence = Math.min(...knownConfidences.map((value) => value.value));
    if (!source || !EVENT_SOURCES.includes(source)) source = 'unknown';
    if (label === 'unclassified' && !explicitLabel) status = 'unclassified';
    if (label !== 'unclassified' && (status === 'unknown' || status === 'unclassified')) status = 'suggested';
    if (!EVENT_STATUSES.includes(status)) status = label === 'unclassified' ? 'unclassified' : 'suggested';
    const winnerState = createWinnerState({
      label,
      player_id: winnerPlayer,
      confidence,
      source,
      status,
      evidence: [...evidence, { kind: 'attribution', reason, supported: label !== 'unclassified' }],
      correction_provenance: input.correction_provenance ?? explicit?.correction_provenance,
    });
    return finishRecord({
      winner_state: winnerState,
      winner: winnerState.player_id,
      lose_reason: label === 'forced_error' || label === 'unforced_error' ? label : null,
      landing,
      final_event: finalEvent,
      reason,
      evidence: winnerState.evidence,
    });
  }

  function normalizeStateMachineEvent(input, rallyId, sequence) {
    assertObject(input, 'Rally event');
    const playerEvidence = input.player_evidence ?? input.player ?? null;
    const shotEvidence = input.shot_evidence ?? input.shot ?? null;
    const shuttleEvidence = input.shuttle_evidence ?? input.shuttle ?? null;
    const landingEvidence = input.landing_evidence ?? input.landing ?? input.line_call ?? null;
    const channelStatuses = [playerEvidence, shuttleEvidence, shotEvidence, landingEvidence].map(evidenceStatusForChannel);
    const hasChannelEvidence = channelStatuses.some((status) => status !== 'unknown') ||
      playerEvidence !== null || shuttleEvidence !== null || shotEvidence !== null || landingEvidence !== null ||
      Object.prototype.hasOwnProperty.call(input, 'player_id') || Object.prototype.hasOwnProperty.call(input, 'shot_family');
    const derivedStatus = channelStatuses.includes('partial') ? 'partial' :
      channelStatuses.includes('corrected') ? 'corrected' :
        channelStatuses.includes('suggested') ? 'suggested' :
          channelStatuses.includes('accepted') ? 'accepted' : (hasChannelEvidence ? 'suggested' : 'unknown');
    const rawShot = isRecord(shotEvidence) ? (shotEvidence.family ?? shotEvidence.shot_family ?? shotEvidence.label) : shotEvidence;
    const shotFamily = input.shot_family === undefined ? coarseFamilyFromValue(rawShot) : coarseFamilyFromValue(input.shot_family);
    const label = input.label ?? (isRecord(shotEvidence) ? shotEvidence.label : (typeof shotEvidence === 'string' && !COARSE_SHOT_FAMILIES.includes(coarseFamilyFromValue(shotEvidence)) ? shotEvidence : null));
    const explicitPlayer = stableIdentifier(input.player_id);
    const playerId = Object.prototype.hasOwnProperty.call(input, 'player_id')
      ? (explicitPlayer && explicitPlayer.toLowerCase() !== 'unknown' ? explicitPlayer : null)
      : knownPlayerId(playerEvidence);
    const eventInput = {
      ...deepClone(input),
      event_id: stableIdentifier(input.event_id ?? input.observation_id) ?? `${rallyId}:event:${sequence + 1}`,
      rally_id: stableIdentifier(rallyId) ?? rallyId,
      sequence: input.sequence ?? sequence,
      player_id: playerId,
      shot_family: COARSE_SHOT_FAMILIES.includes(shotFamily) ? shotFamily : SHOT_FAMILY_UNKNOWN,
      label: label && MANUAL_SHOT_LABELS.includes(label) ? label : null,
      hit_media_time: input.hit_media_time ?? input.media_time ?? input.timestamp_media_time ?? null,
      source: input.source ?? 'unknown',
      status: input.status === undefined ? derivedStatus : canonicalEventStatus(input.status),
      classification_confidence: input.classification_confidence ?? (isRecord(shotEvidence) ? shotEvidence.confidence : null),
      geometry_confidence: input.geometry_confidence ?? (isRecord(landingEvidence) ? landingEvidence.confidence : null),
      tracking_confidence: input.tracking_confidence ?? (isRecord(playerEvidence) ? playerEvidence.confidence : null),
      evidence: input.evidence === undefined ? [] : input.evidence,
      player_evidence: playerEvidence,
      shuttle_evidence: shuttleEvidence,
      shot_evidence: shotEvidence,
      landing_evidence: landingEvidence,
    };
    return createStrokeEvent(eventInput);
  }

  function orderEvents(events) {
    return [...events].sort((left, right) => (left.hit_media_time === null ? Infinity : left.hit_media_time) -
      (right.hit_media_time === null ? Infinity : right.hit_media_time) ||
      (left.sequence === null ? Infinity : left.sequence) - (right.sequence === null ? Infinity : right.sequence) ||
      left.event_id.localeCompare(right.event_id));
  }

  function aggregateRallyConfidence(events) {
    const considered = events.filter((event) => acceptedEvidenceStatus(event.status));
    if (!considered.length) return createConfidence(null, { reason: 'no-accepted-stroke-evidence' });
    const values = considered.map(eventConfidence);
    if (values.some((value) => !value || value.status !== 'known')) return createConfidence(null, { reason: 'partial-stroke-confidence' });
    return createConfidence(stableNumber(values.reduce((sum, value) => sum + value.value, 0) / values.length));
  }

  function stateMachinePartialReasons(context, events, outcome, status) {
    const reasons = [];
    if (context.start_media_time === null) reasons.push('rally-start-time-unknown');
    if (status !== 'completed') reasons.push(context.termination === 'camera_cut' ? 'camera-cut' : 'rally-end-unknown');
    if (events.some((event) => event.player_id === null)) reasons.push('player-identity-unknown');
    if (events.some((event) => event.shot_family === SHOT_FAMILY_UNKNOWN || event.status === 'partial' || event.status === 'unknown' || event.status === 'unclassified')) reasons.push('partial-or-unknown-shot-evidence');
    if (events.some((event) => !acceptedEvidenceStatus(event.status))) reasons.push('unaccepted-stroke-evidence');
    const acceptedEvents = events.filter((event) => acceptedEvidenceStatus(event.status));
    if (!acceptedEvents.length) reasons.push('no-accepted-stroke-evidence');
    if (acceptedEvents.some((event) => {
      const confidence = eventConfidence(event);
      return !confidence || confidence.status !== 'known';
    })) reasons.push('partial-or-unknown-confidence');
    if (outcome.winner_state.label === 'unclassified') reasons.push(outcome.reason);
    return [...new Set(reasons)];
  }

  function createRallyStateMachine(options = {}) {
    assertObject(options, 'RallyStateMachineOptions');
    let rallyCounter = 0;
    let eventCounter = 0;
    let segmentCounter = 0;
    let active = null;
    let finalized = false;
    const contexts = [];
    const eventRecords = new Map();
    const duplicates = [];
    const cameraCuts = [];
    const unassignedEvidence = [];

    function nextRallyId(prefix = options.rally_id_prefix ?? 'rally') {
      rallyCounter += 1;
      return `${prefix}-${rallyCounter}`;
    }

    function uniqueRallyId(candidate) {
      const normalized = stableIdentifier(candidate);
      if (!normalized || !contexts.some((context) => context.rally_id === normalized)) return normalized || nextRallyId();
      segmentCounter += 1;
      return `${normalized}-segment-${segmentCounter}`;
    }

    function newContext(input = {}, forcedId = null) {
      const requestedId = stableIdentifier(forcedId || input.rally_id || input.id);
      const id = uniqueRallyId(requestedId);
      const start = mediaTimeOf(input);
      const context = {
        rally_id: id,
        source_rally_id: requestedId,
        start_media_time: start,
        end_media_time: null,
        status: 'in_progress',
        termination: 'unknown',
        boundary_media_time: null,
        camera_cut_id: null,
        event_ids: [],
        line_calls: [],
        evidence: [],
        score_context: input.score_context,
        outcome_input: null,
      };
      contexts.push(context);
      return context;
    }

    function eventForId(eventId) {
      return eventRecords.get(eventId) || null;
    }

    function currentEvents(context) {
      return orderEvents(context.event_ids.map(eventForId).filter(Boolean));
    }

    function ensureActive(input = {}, rallyId = null) {
      if (!active) active = newContext(input, rallyId);
      if (rallyId && active.rally_id !== rallyId && active.source_rally_id !== rallyId) {
        closeContext(active, { status: 'incomplete', termination: 'implicit', boundary_media_time: mediaTimeOf(input) });
        active = newContext(input, rallyId);
      }
      if (active.start_media_time === null && mediaTimeOf(input) !== null) active.start_media_time = mediaTimeOf(input);
      return active;
    }

    function addEvent(input) {
      const requestedRallyId = stableIdentifier(input.rally_id ?? input.rallyId);
      const playerEvidence = input.player_evidence ?? input.player ?? null;
      const shotEvidence = input.shot_evidence ?? input.shot ?? null;
      const requestedEventId = input.event_id ?? input.observation_id ?? null;
      const existingRequested = requestedEventId ? eventForId(requestedEventId) : null;
      const existingContext = existingRequested
        ? contexts.find((context) => context.event_ids.includes(existingRequested.event_id))
        : null;
      const context = existingContext || ensureActive(input, requestedRallyId);
      eventCounter += 1;
      const event = normalizeStateMachineEvent(input, context.rally_id, eventCounter - 1);
      const existing = eventForId(event.event_id);
      if (existing) {
        if (event.status === 'corrected' || event.source === 'corrected') {
          let replacement = event;
          const completeCorrection = ['rally_id', 'sequence', 'player_id', 'shot_family', 'hit_media_time',
            'classification_confidence', 'geometry_confidence', 'status'].every((field) => Object.prototype.hasOwnProperty.call(input, field));
          if (event.correction_provenance.length && completeCorrection) {
            const provenance = [...existing.correction_provenance];
            for (const entry of event.correction_provenance) {
              if (!provenance.some((candidate) => JSON.stringify(candidate) === JSON.stringify(entry))) provenance.push(entry);
            }
            replacement = createStrokeEvent({ ...event, correction_provenance: provenance });
          } else {
            const patch = {};
            for (const field of STROKE_EVENT_FIELDS) {
              if (['event_id', 'rally_id', 'source', 'status', 'correction_provenance'].includes(field)) continue;
              if (Object.prototype.hasOwnProperty.call(input, field)) patch[field] = event[field];
            }
            if (Object.prototype.hasOwnProperty.call(input, 'player_id') || playerEvidence !== null) patch.player_id = event.player_id;
            if (Object.prototype.hasOwnProperty.call(input, 'shot_family') || shotEvidence !== null) patch.shot_family = event.shot_family;
            if (Object.prototype.hasOwnProperty.call(input, 'hit_media_time') || Object.prototype.hasOwnProperty.call(input, 'media_time')) patch.hit_media_time = event.hit_media_time;
            if (Object.prototype.hasOwnProperty.call(input, 'landing_evidence') || Object.prototype.hasOwnProperty.call(input, 'landing')) patch.landing_evidence = event.landing_evidence;
            replacement = correctStrokeEvent(existing, patch, {
              reason: input.correction_reason ?? event.correction_provenance.at(-1)?.reason ?? 'rally event correction',
              corrected_at_media_time: mediaTimeOf(input) ?? event.correction_provenance.at(-1)?.corrected_at_media_time ?? null,
            });
            if (event.correction_provenance.length) {
              const provenance = [...replacement.correction_provenance];
              for (const entry of event.correction_provenance) {
                if (!provenance.some((candidate) => JSON.stringify(candidate) === JSON.stringify(entry))) provenance.push(entry);
              }
              replacement = createStrokeEvent({ ...replacement, correction_provenance: provenance });
            }
          }
          eventRecords.set(event.event_id, replacement);
          return replacement;
        }
        duplicates.push({ event_id: event.event_id, rally_id: context.rally_id, reason: 'duplicate-event-ignored' });
        return existing;
      }
      eventRecords.set(event.event_id, event);
      context.event_ids.push(event.event_id);
      context.evidence.push(...(Array.isArray(event.evidence) ? deepClone(event.evidence) : [deepClone(event.evidence)]));
      if (context.start_media_time === null && event.hit_media_time !== null) context.start_media_time = event.hit_media_time;
      if (event.landing_evidence) addLanding(event.landing_evidence, event.hit_media_time, context, event.status);
      return event;
    }

    function addLanding(input, fallbackTime = null, context = active, fallbackStatus = 'unknown') {
      if (!context) {
        unassignedEvidence.push(deepClone(input));
        return null;
      }
      let call;
      try {
        call = normalizeLineCallEvidence(input, fallbackTime, fallbackStatus);
      } catch (error) {
        call = createLineCallState({ timestamp_media_time: fallbackTime, evidence: [{ kind: 'invalid-landing-evidence', message: error.message }, deepClone(input)] });
      }
      context.line_calls.push(call);
      context.evidence.push(...(Array.isArray(call.evidence) ? deepClone(call.evidence) : [deepClone(call.evidence)]));
      return call;
    }

    function startRally(input = {}) {
      if (active) {
        const requestedId = stableIdentifier(input.rally_id ?? input.id);
        const same = requestedId && requestedId === active.rally_id;
        if (same && mediaTimeOf(input) === active.start_media_time) return active;
        closeContext(active, { status: 'incomplete', termination: 'implicit', boundary_media_time: mediaTimeOf(input) });
      }
      active = newContext(input);
      active.score_context = input.score_context;
      active.evidence.push(...(Array.isArray(input.evidence) ? deepClone(input.evidence) : []));
      return active;
    }

    function endRally(input = {}) {
      const context = ensureActive(input, stableIdentifier(input.rally_id ?? input.rallyId));
      context.end_media_time = mediaTimeOf(input);
      context.score_context = input.score_context ?? context.score_context;
      context.outcome_input = deepClone(input);
      context.termination = 'rally_end';
      context.evidence.push(...(Array.isArray(input.evidence) ? deepClone(input.evidence) : []));
      context.status = context.end_media_time === null ? 'incomplete' : 'completed';
      active = null;
      return context;
    }

    function cameraCut(input = {}) {
      const time = mediaTimeOf(input);
      cameraCuts.push(finishRecord({
        camera_cut_id: input.camera_cut_id ?? input.cut_id ?? `camera-cut-${cameraCuts.length + 1}`,
        media_time: time,
        evidence: input.evidence === undefined ? [] : deepClone(input.evidence),
      }));
      if (active) {
        active.termination = 'camera_cut';
        active.status = 'incomplete';
        active.boundary_media_time = time;
        active.camera_cut_id = cameraCuts[cameraCuts.length - 1].camera_cut_id;
        active.evidence.push({ kind: 'camera-cut', camera_cut_id: active.camera_cut_id, media_time: time });
        active = null;
      }
      return cameraCuts[cameraCuts.length - 1];
    }

    function closeContext(context, patch = {}) {
      if (!context) return;
      context.status = patch.status ?? context.status;
      context.termination = patch.termination ?? context.termination;
      if (patch.boundary_media_time !== undefined) context.boundary_media_time = patch.boundary_media_time;
      if (patch.end_media_time !== undefined) context.end_media_time = patch.end_media_time;
      if (context.status === 'completed' && context.end_media_time === null) context.status = 'incomplete';
      if (active === context) active = null;
    }

    function recordForContext(context) {
      const events = currentEvents(context);
      const calls = [...context.line_calls].sort((left, right) => (left.timestamp_media_time ?? Infinity) - (right.timestamp_media_time ?? Infinity));
      const attributed = attributeRallyOutcome({
        events,
        landing_call: calls[calls.length - 1] ?? null,
        ...(context.outcome_input || {}),
        events,
      });
      const acceptedFamilies = [...new Set(events.filter((event) => acceptedEvidenceStatus(event.status)).map((event) => event.shot_family).filter((family) => COARSE_SHOT_FAMILIES.includes(family)))];
      const partialReasons = stateMachinePartialReasons(context, events, attributed, context.status);
      const evidenceState = context.status !== 'completed' || partialReasons.length ? 'partial' : 'accepted';
      return createRallyRecord({
        rally_id: context.rally_id,
        start_media_time: context.start_media_time,
        end_media_time: context.end_media_time,
        status: context.status,
        stroke_event_ids: events.map((event) => event.event_id),
        shot_count: events.length,
        coarse_shot_families: acceptedFamilies,
        winner_state: attributed.winner_state,
        winner: attributed.winner,
        lose_reason: attributed.lose_reason,
        score_context: context.score_context,
        aggregate_confidence: aggregateRallyConfidence(events),
        source: options.source ?? 'auto',
        evidence_state: options.evidence_state ?? evidenceState,
        partial_reasons: partialReasons,
        termination: context.termination,
        boundary_media_time: context.boundary_media_time,
        camera_cut_id: context.camera_cut_id,
        line_calls: calls,
        evidence: context.evidence,
      });
    }

    function snapshot() {
      const allContexts = contexts.map(recordForContext);
      return finishRecord({
        state: active ? 'in_progress' : (finalized ? 'finalized' : 'ready'),
        active_rally_id: active?.rally_id ?? null,
        rallies: allContexts,
        stroke_events: orderEvents([...eventRecords.values()]),
        events: orderEvents([...eventRecords.values()]),
        duplicates: deepClone(duplicates),
        camera_cuts: deepClone(cameraCuts),
        unassigned_evidence: deepClone(unassignedEvidence),
      });
    }

    function ingest(input) {
      if (finalized) throw new AnalysisError('rally state machine is finalized', 'state-machine-finalized');
      if (Array.isArray(input)) {
        for (const item of input) ingest(item);
        return snapshot();
      }
      assertObject(input, 'Rally observation');
      const type = String(input.type ?? input.event_type ?? input.kind ?? (input.event_id || input.observation_id ? 'shot' : '')).toLowerCase().replace(/[- ]/g, '_');
      if (['camera_cut', 'cut', 'camera_change'].includes(type)) cameraCut(input);
      else if (['rally_start', 'start', 'rallystart'].includes(type)) startRally(input);
      else if (['rally_end', 'end', 'rallyend'].includes(type)) endRally(input);
      else if (['landing', 'line_call', 'linecall'].includes(type)) addLanding(input.line_call ?? input.landing ?? input, mediaTimeOf(input));
      else addEvent(input);
      return snapshot();
    }

    function finalize() {
      if (!finalized) {
        if (active) {
          active.status = 'incomplete';
          active.termination = active.termination === 'unknown' ? 'unknown' : active.termination;
          active = null;
        }
        finalized = true;
      }
      return snapshot();
    }

    function reset(reason = 'session-reset') {
      rallyCounter = 0;
      eventCounter = 0;
      segmentCounter = 0;
      active = null;
      finalized = false;
      contexts.length = 0;
      eventRecords.clear();
      duplicates.length = 0;
      cameraCuts.length = 0;
      unassignedEvidence.length = 0;
      return snapshot();
    }

    return Object.freeze({
      ingest,
      consume: ingest,
      push: ingest,
      process: ingest,
      processRallyEvent: ingest,
      addEvent: ingest,
      addShot(input) { return ingest({ type: 'shot', ...input }); },
      addLanding(input) { return ingest({ type: 'landing', ...input }); },
      startRally(input) { startRally(input); return snapshot(); },
      endRally(input) { endRally(input); return snapshot(); },
      closeRally(input) { endRally(input); return snapshot(); },
      cameraCut(input) { const cut = cameraCut(input); return finishRecord({ ...cut }); },
      finalize,
      reset,
      snapshot,
      getState: snapshot,
    });
  }

  function analyzeRallyEvents(observations, options = {}) {
    const machine = createRallyStateMachine(options);
    const batch = Array.isArray(observations)
      ? observations
      : (observations?.observations ?? observations?.events ?? observations?.stroke_events ?? observations);
    machine.ingest(batch || []);
    return machine.finalize();
  }

  const analyzeRally = analyzeRallyEvents;
  const analyzeRallies = analyzeRallyEvents;
  const processRallyEvents = analyzeRallyEvents;
  const buildRallyAnalysis = analyzeRallyEvents;
  const buildRallyTimeline = analyzeRallyEvents;
  const createRallyAnalyzer = createRallyStateMachine;

  // ---------------------------------------------------------------------------
  // Phase-1 camera-grammar state machines
  //
  // These are pure, dependency-free state machines that consume the per-frame
  // evidence the offscreen analyzer already produces - scene-change score,
  // persistent player tracks, racket/shuttle corroboration and a coarse motion
  // signal - and emit (a) a hysteretic match state and (b) estimated rally
  // boundaries fed into createRallyStateMachine above. They form no court-view
  // opinion and never invent strokes, landings, line calls or winners.
  // ---------------------------------------------------------------------------

  const MATCH_STATES = Object.freeze(['SEARCHING', 'MATCH DETECTED', 'LOW CONFIDENCE']);

  function positiveSeconds(value, name, fallback) {
    const resolved = value == null ? fallback : value;
    assertFiniteNumber(resolved, name, { min: 0.05 });
    return resolved;
  }

  function matchEvidenceOf(input = {}) {
    return {
      mediaTime: mediaTimeOf(input),
      playerCount: Math.max(0, Math.floor(Number(input.player_count ?? input.playerCount ?? 0) || 0)),
      racketDetected: Boolean(input.racket_detected ?? input.racketDetected),
      shuttleTracked: Boolean(input.shuttle_tracked ?? input.shuttleTracked),
      sceneChange: Boolean(input.scene_change ?? input.sceneChange),
    };
  }

  /**
   * Hysteretic badminton-match state machine.
   *
   * Persistent `players >= 1` is the stable base signal that moves the machine
   * out of SEARCHING; `players >= 2` raises confidence. Racket and shuttle
   * observations corroborate (they upgrade LOW CONFIDENCE to MATCH DETECTED and
   * raise the confidence score) but never gate entry into, or continuity of, the
   * base player-presence regime: entry from SEARCHING is driven by players
   * alone, and once corroboration has been observed it is sticky so a later
   * racket/shuttle outage cannot drop the match state.
   *
   * Input per frame: `{ media_time, player_count, racket_detected,
   * shuttle_tracked, scene_change }`.
   */
  function createMatchStateMachine(options = {}) {
    assertObject(options, 'MatchStateMachineOptions');
    const confirmSeconds = positiveSeconds(options.confirm_seconds ?? options.confirmSeconds, 'confirm_seconds', 2);
    const confidencePlayerCount = Math.max(2, Math.floor(Number(options.confidence_players ?? options.confidencePlayers ?? 2) || 2));
    const poseDropoutHoldSeconds = positiveSeconds(options.pose_dropout_hold_seconds ?? options.poseDropoutHoldSeconds, 'pose_dropout_hold_seconds', 2);
    const viewInterruptionHoldSeconds = positiveSeconds(options.view_interruption_hold_seconds ?? options.viewInterruptionHoldSeconds, 'view_interruption_hold_seconds', 4);
    const abandonSeconds = positiveSeconds(options.abandon_seconds ?? options.abandonSeconds, 'abandon_seconds', 60);

    let state = 'SEARCHING';
    let corroborated = false;
    let lastCorroborationTime = null;
    let lastConfidencePlayersTime = null;
    let playersPresentSince = null;
    let playersAbsentSince = null;
    let lastSceneChangeTime = null;
    let enteredMatchAt = null;
    let lastReason = 'searching';
    let current = matchEvidenceOf({ media_time: 0 });
    let lastMediaTime = null;

    function transition(nextState, reason) {
      state = nextState;
      lastReason = reason;
      if (nextState === 'MATCH DETECTED' && enteredMatchAt === null) enteredMatchAt = lastMediaTime;
      return snapshot();
    }

    function confidence() {
      if (state === 'SEARCHING') return 0;
      if (state === 'LOW CONFIDENCE') return current.playerCount >= 1 ? 0.4 : 0.25;
      let value = 0.6;
      if (corroborated) value += 0.15;
      if (lastConfidencePlayersTime !== null && lastMediaTime !== null &&
          lastMediaTime - lastConfidencePlayersTime <= confirmSeconds + 2) value += 0.25;
      return Math.max(0, Math.min(1, value));
    }

    function snapshot() {
      return finishRecord({
        state,
        confidence: confidence(),
        reason: lastReason,
        corroborated,
        corroboration: {
          racket: current.racketDetected,
          shuttle: current.shuttleTracked,
          last_corroboration_time: lastCorroborationTime,
        },
        players: current.playerCount,
        scene_change: current.sceneChange,
        entered_match_at: enteredMatchAt,
        media_time: lastMediaTime,
        config: {
          confirm_seconds: confirmSeconds,
          confidence_players: confidencePlayerCount,
          pose_dropout_hold_seconds: poseDropoutHoldSeconds,
          view_interruption_hold_seconds: viewInterruptionHoldSeconds,
          abandon_seconds: abandonSeconds,
        },
      });
    }

    function update(input = {}) {
      assertObject(input, 'Match observation');
      current = matchEvidenceOf(input);
      const mediaTime = current.mediaTime;
      if (mediaTime === null) throw new AnalysisError('match observation requires a media time', 'match-media-time-missing');
      if (lastMediaTime !== null && mediaTime < lastMediaTime) reset('media-time-reset');
      lastMediaTime = mediaTime;

      if (current.racketDetected || current.shuttleTracked) {
        corroborated = true;
        lastCorroborationTime = mediaTime;
      }
      if (current.sceneChange) lastSceneChangeTime = mediaTime;
      const hasPlayers = current.playerCount >= 1;
      if (current.playerCount >= confidencePlayerCount) lastConfidencePlayersTime = mediaTime;

      if (hasPlayers) {
        if (playersPresentSince === null) playersPresentSince = mediaTime;
        playersAbsentSince = null;
      } else {
        if (playersAbsentSince === null) playersAbsentSince = mediaTime;
        playersPresentSince = null;
      }

      const sustainedPlayers = playersPresentSince !== null && (mediaTime - playersPresentSince) >= confirmSeconds;
      const absentSeconds = playersAbsentSince !== null ? (mediaTime - playersAbsentSince) : 0;

      if (state === 'SEARCHING') {
        if (sustainedPlayers) {
          if (corroborated) transition('MATCH DETECTED', 'sustained-players-with-badminton-corroboration');
          else transition('LOW CONFIDENCE', 'sustained-players-sport-unconfirmed');
        }
      } else if (state === 'LOW CONFIDENCE') {
        if (hasPlayers && corroborated) transition('MATCH DETECTED', 'badminton-corroboration-while-players-present');
        else if (absentSeconds >= abandonSeconds) transition('SEARCHING', 'players-absent-beyond-abandon-window');
      } else if (state === 'MATCH DETECTED') {
        const interruption = lastSceneChangeTime !== null && playersAbsentSince !== null && lastSceneChangeTime >= playersAbsentSince;
        const hold = interruption ? viewInterruptionHoldSeconds : poseDropoutHoldSeconds;
        if (absentSeconds >= hold) transition('LOW CONFIDENCE', interruption ? 'view-interruption-beyond-hold' : 'players-absent-beyond-pose-dropout-hold');
      }
      return snapshot();
    }

    function reset(reason = 'session-reset') {
      state = 'SEARCHING';
      corroborated = false;
      lastCorroborationTime = null;
      lastConfidencePlayersTime = null;
      playersPresentSince = null;
      playersAbsentSince = null;
      lastSceneChangeTime = null;
      enteredMatchAt = null;
      lastReason = reason;
      current = matchEvidenceOf({ media_time: 0 });
      lastMediaTime = null;
      return snapshot();
    }

    return Object.freeze({ update, reset, snapshot, getState: snapshot, MATCH_STATES });
  }

  function rallyEvidenceOf(input = {}) {
    return {
      mediaTime: mediaTimeOf(input),
      playerCount: Math.max(0, Math.floor(Number(input.player_count ?? input.playerCount ?? 0) || 0)),
      motion: Boolean(input.motion === true),
      motionScore: Number.isFinite(Number(input.motion_score ?? input.motionScore)) ? Number(input.motion_score ?? input.motionScore) : 0,
      sceneChange: Boolean(input.scene_change ?? input.sceneChange),
      matchActive: Boolean(input.match_active ?? input.matchActive),
    };
  }

  /**
   * Phase-1 rally-state machine, gated on active match state.
   *
   * Consumes per-frame scene-transition, player-persistence and motion evidence
   * and emits `rally_start` / `rally_end` observations into the existing
   * `createRallyStateMachine` so the emitted rallies reuse the analysis core's
   * record model rather than a parallel event model. Every emitted rally is
   * marked `source: "estimated"` and `evidence_state: "suggested"`; rally start
   * is back-dated to the first sustained in-play frame (the analysis core orders
   * by media time, not ingestion time, so late finalization is safe).
   *
   * Input per frame: `{ media_time, match_active, player_count, motion,
   * motion_score, scene_change }`.
   */
  function createPhase1RallyStateMachine(options = {}) {
    assertObject(options, 'Phase1RallyStateMachineOptions');
    const minPlayers = Math.max(2, Math.floor(Number(options.min_players ?? options.minPlayers ?? 2) || 2));
    const rallyConfirmSeconds = positiveSeconds(options.rally_confirm_seconds ?? options.rallyConfirmSeconds, 'rally_confirm_seconds', 2);
    const motionWindowSeconds = positiveSeconds(options.motion_window_seconds ?? options.motionWindowSeconds, 'motion_window_seconds', 2);
    const motionThreshold = options.motion_threshold ?? options.motionThreshold ?? 0.5;
    const interruptionHoldSeconds = positiveSeconds(options.interruption_hold_seconds ?? options.interruptionHoldSeconds, 'interruption_hold_seconds', 6);
    const rallyEndInactivitySeconds = positiveSeconds(options.rally_end_inactivity_seconds ?? options.rallyEndInactivitySeconds, 'rally_end_inactivity_seconds', 6);
    const poseDropoutHoldSeconds = positiveSeconds(options.pose_dropout_hold_seconds ?? options.poseDropoutHoldSeconds, 'pose_dropout_hold_seconds', 2);

    const recordMachine = createRallyStateMachine({
      rally_id_prefix: options.rally_id_prefix ?? 'estimated-rally',
      source: 'estimated',
      evidence_state: 'suggested',
    });

    let phase = 'idle';
    let armingFirstPlayTime = null;
    let armingLastPlayTime = null;
    let activeRallyId = null;
    let activeStartTime = null;
    let lastPlayTime = null;
    let lastSceneChangeTime = null;
    let lastMotionTime = null;
    let lastMediaTime = null;
    let lastEndedRally = null;
    let current = rallyEvidenceOf({ media_time: 0 });

    function sustainedMotion(mediaTime) {
      return lastMotionTime !== null && (mediaTime - lastMotionTime) <= motionWindowSeconds;
    }

    function inPlay(evidence, mediaTime) {
      return evidence.matchActive && evidence.playerCount >= minPlayers && sustainedMotion(mediaTime);
    }

    function startRally(startTime) {
      recordMachine.startRally({ type: 'rally_start', media_time: startTime });
      phase = 'active';
      activeStartTime = startTime;
      lastPlayTime = startTime;
      activeRallyId = recordMachine.snapshot().active_rally_id;
      return snapshot();
    }

    function endRally(endTime, termination) {
      recordMachine.endRally({ type: 'rally_end', media_time: endTime, rally_id: activeRallyId });
      const records = recordMachine.snapshot().rallies;
      lastEndedRally = records.find((rally) => rally.rally_id === activeRallyId) || null;
      phase = 'idle';
      activeRallyId = null;
      activeStartTime = null;
      lastPlayTime = null;
      return snapshot();
    }

    function snapshot() {
      const records = recordMachine.snapshot();
      const activeRecord = activeRallyId ? records.rallies.find((rally) => rally.rally_id === activeRallyId) : null;
      return finishRecord({
        phase,
        active_rally_id: activeRallyId,
        active_start_time: activeStartTime,
        active_end_time: activeRecord && activeRecord.end_media_time !== null ? activeRecord.end_media_time : null,
        last_ended_rally: lastEndedRally,
        rallies: records.rallies,
        camera_cuts: records.camera_cuts,
        last_play_time: lastPlayTime,
        last_scene_change_time: lastSceneChangeTime,
        player_count: current.playerCount,
        motion: current.motion,
        scene_change: current.sceneChange,
        media_time: lastMediaTime,
        config: {
          min_players: minPlayers,
          rally_confirm_seconds: rallyConfirmSeconds,
          motion_window_seconds: motionWindowSeconds,
          motion_threshold: motionThreshold,
          pose_dropout_hold_seconds: poseDropoutHoldSeconds,
          interruption_hold_seconds: interruptionHoldSeconds,
          rally_end_inactivity_seconds: rallyEndInactivitySeconds,
        },
      });
    }

    function update(input = {}) {
      assertObject(input, 'Rally observation');
      current = rallyEvidenceOf(input);
      const mediaTime = current.mediaTime;
      if (mediaTime === null) throw new AnalysisError('rally observation requires a media time', 'rally-media-time-missing');
      if (lastMediaTime !== null && mediaTime < lastMediaTime) reset('media-time-reset');
      lastMediaTime = mediaTime;

      if (current.sceneChange) lastSceneChangeTime = mediaTime;
      const motionActive = current.motion || current.motionScore >= motionThreshold;
      if (motionActive) lastMotionTime = mediaTime;
      const playing = inPlay(current, mediaTime);

      if (phase === 'idle') {
        if (playing) {
          phase = 'arming';
          armingFirstPlayTime = mediaTime;
          armingLastPlayTime = mediaTime;
        }
      } else if (phase === 'arming') {
        if (playing) {
          armingLastPlayTime = mediaTime;
          if (mediaTime - armingFirstPlayTime >= rallyConfirmSeconds) startRally(armingFirstPlayTime);
        } else if (mediaTime - armingLastPlayTime >= interruptionHoldSeconds) {
          phase = 'idle';
          armingFirstPlayTime = null;
          armingLastPlayTime = null;
        }
      } else if (phase === 'active') {
        if (playing) {
          lastPlayTime = mediaTime;
        } else if (lastPlayTime !== null) {
          const interruption = lastSceneChangeTime !== null && lastSceneChangeTime >= lastPlayTime;
          const threshold = Math.max(poseDropoutHoldSeconds, interruption ? interruptionHoldSeconds : rallyEndInactivitySeconds);
          if (mediaTime - lastPlayTime >= threshold) endRally(lastPlayTime, interruption ? 'interruption' : 'inactivity');
        }
      }
      return snapshot();
    }

    function reset(reason = 'session-reset') {
      phase = 'idle';
      armingFirstPlayTime = null;
      armingLastPlayTime = null;
      activeRallyId = null;
      activeStartTime = null;
      lastPlayTime = null;
      lastSceneChangeTime = null;
      lastMotionTime = null;
      lastEndedRally = null;
      current = rallyEvidenceOf({ media_time: 0 });
      lastMediaTime = null;
      recordMachine.reset('session-reset');
      return snapshot();
    }

    return Object.freeze({ update, reset, snapshot, getState: snapshot });
  }

  function normalizeRallyForHighlight(rally) {
    return rally && rally.rally_id ? createRallyRecord(rally) : rally;
  }

  function groupEvents(strokeEvents) {
    const grouped = new Map();
    const seen = new Set();
    function add(key, event) {
      const normalized = createStrokeEvent(event);
      if (seen.has(normalized.event_id)) throw new AnalysisError(`event ${normalized.event_id} occurs more than once`, 'duplicate-event-id');
      seen.add(normalized.event_id);
      const rallyKey = key ?? normalized.rally_id;
      if (!grouped.has(rallyKey)) grouped.set(rallyKey, []);
      grouped.get(rallyKey).push(normalized);
    }
    if (strokeEvents instanceof Map) {
      for (const [key, value] of strokeEvents.entries()) {
        const list = Array.isArray(value) ? value : [value];
        for (const event of list) add(key, event);
      }
      return grouped;
    }
    if (!strokeEvents) return grouped;
    if (Array.isArray(strokeEvents)) {
      for (const event of strokeEvents) add(null, event);
      return grouped;
    }
    if (isRecord(strokeEvents)) {
      for (const [key, value] of Object.entries(strokeEvents)) {
        const list = Array.isArray(value) ? value : [value];
        for (const event of list) add(key, event);
      }
    }
    return grouped;
  }

  function highlightEventFeatures(rally, eventIndex) {
    const events = eventIndex.get(rally.rally_id) || [];
    const eventById = new Map(events.map((event) => [event.event_id, event]));
    const referencedEvents = rally.stroke_event_ids.length
      ? rally.stroke_event_ids.map((id) => eventById.get(id) || null)
      : events;
    const acceptedEvents = referencedEvents.filter((event) => event && (event.status === 'accepted' || event.status === 'corrected'));
    const shotCount = rally.shot_count > 0 ? rally.shot_count : Math.max(acceptedEvents.length, rally.stroke_event_ids.length);
    const familiesFromRally = rally.coarse_shot_families.filter((family) => COARSE_SHOT_FAMILIES.includes(family));
    const families = new Set(familiesFromRally);
    for (const event of acceptedEvents) if (COARSE_SHOT_FAMILIES.includes(event.shot_family)) families.add(event.shot_family);

    const expectedConfidenceCount = Math.max(acceptedEvents.length, rally.stroke_event_ids.length, rally.shot_count);
    let confidenceSum = 0;
    let missingConfidenceCount = 0;
    for (let index = 0; index < expectedConfidenceCount; index += 1) {
      const event = acceptedEvents[index];
      if (!event) {
        missingConfidenceCount += 1;
        continue;
      }
      const confidence = event.tracking_confidence || event.geometry_confidence;
      if (!confidence || confidence.status !== 'known') missingConfidenceCount += 1;
      else confidenceSum += confidence.value;
    }
    const meanTrackingConfidence = expectedConfidenceCount ? stableNumber(confidenceSum / expectedConfidenceCount) : 0;
    return {
      shot_count: shotCount,
      unique_families: [...families],
      mean_tracking_confidence: meanTrackingConfidence,
      missing_confidence_count: missingConfidenceCount,
      accepted_event_count: acceptedEvents.length,
    };
  }

  function outcomePressure(rally) {
    const label = classifyOutcomeFromWinnerState(rally.winner_state);
    const classifiedPressure = label === 'unclassified' ? 0 : 0.4;
    if (label !== 'winner' && label !== 'forced_error') {
      return { value: classifiedPressure, partial: false, reason: label === 'unclassified' ? 'outcome-unclassified' : 'ordinary-classified-outcome' };
    }
    const score = rally.score_context;
    const scoreKnown = score && (score.state !== 'unknown' || score.game_point === true);
    const tight = scoreKnown && (score.state === 'tight' || score.game_point === true);
    return {
      value: tight ? 1 : 0.7,
      partial: !scoreKnown,
      reason: tight ? 'tight-or-game-point' : (scoreKnown ? 'ordinary-score-state' : 'score-unavailable-ordinary-fallback'),
    };
  }

  function completedRalliesOnly(rallies) {
    return rallies.filter((rally) => rally && rally.status === 'completed' && rally.end_media_time !== null);
  }

  function percentileRank(value, values) {
    if (!values.length) return 0;
    return values.filter((candidate) => candidate <= value).length / values.length;
  }

  function calculateHighlightIndex(rallyInput, completedHistoryInput, strokeEvents = []) {
    const rally = normalizeRallyForHighlight(rallyInput);
    const history = completedRalliesOnly((completedHistoryInput || []).map(normalizeRallyForHighlight));
    if (!rally || rally.status !== 'completed' || rally.end_media_time === null) {
      return { rally_id: rally?.rally_id ?? null, eligible: false, index: null, reason: 'rally-not-completed', sample_size: history.length };
    }
    const candidates = [...history];
    if (!candidates.some((candidate) => candidate.rally_id === rally.rally_id)) candidates.push(rally);
    const completed = completedRalliesOnly(candidates);
    const sampleSize = completed.length;
    const base = {
      rally_id: rally.rally_id,
      eligible: false,
      index: null,
      sample_size: sampleSize,
      minimum_sample_size: 10,
      source_timestamp: { start_media_time: rally.start_media_time, end_media_time: rally.end_media_time },
    };
    if (sampleSize < 10) return { ...base, reason: 'insufficient-history' };

    const eventIndex = groupEvents(strokeEvents);
    const currentFeatures = highlightEventFeatures(rally, eventIndex);
    const shotCounts = completed.map((candidate) => highlightEventFeatures(candidate, eventIndex).shot_count);
    const lengthPercentile = percentileRank(currentFeatures.shot_count, shotCounts);
    const variety = Math.min(currentFeatures.unique_families.length / COARSE_SHOT_FAMILIES.length, 1);
    const pressure = outcomePressure(rally);
    const meanTrackingConfidence = currentFeatures.mean_tracking_confidence;
    const weighted = 0.4 * lengthPercentile + 0.25 * variety + 0.2 * pressure.value + 0.15 * meanTrackingConfidence;
    const partialComponents = [];
    if (pressure.partial) partialComponents.push('outcome_pressure');
    if (currentFeatures.missing_confidence_count > 0) partialComponents.push('mean_tracking_confidence');
    return finishRecord({
      rally_id: rally.rally_id,
      eligible: true,
      index: Math.round(100 * weighted),
      sample_size: sampleSize,
      minimum_sample_size: 10,
      components: {
        length_percentile: lengthPercentile,
        variety,
        outcome_pressure: pressure.value,
        mean_tracking_confidence: meanTrackingConfidence,
      },
      weights: { length_percentile: 0.4, variety: 0.25, outcome_pressure: 0.2, mean_tracking_confidence: 0.15 },
      partial_components: partialComponents,
      partial: partialComponents.length > 0,
      component_reasons: {
        outcome_pressure: pressure.reason,
        mean_tracking_confidence: currentFeatures.missing_confidence_count > 0
          ? `${currentFeatures.missing_confidence_count} missing confidence value(s) contributed 0`
          : 'all accepted stroke confidence values known',
      },
      score_context: rally.score_context,
      outcome: rally.winner_state,
      shot_count: currentFeatures.shot_count,
      unique_coarse_shot_families: currentFeatures.unique_families,
      source_timestamp: { start_media_time: rally.start_media_time, end_media_time: rally.end_media_time },
    });
  }

  function rankRallyHighlights(ralliesInput, strokeEvents = [], { limit = Infinity } = {}) {
    if (!Array.isArray(ralliesInput)) throw new SchemaValidationError('RallyCollection', ['rallies must be an array']);
    const rallies = ralliesInput.map((rally) => createRallyRecord(rally));
    if (new Set(rallies.map((rally) => rally.rally_id)).size !== rallies.length) {
      throw new AnalysisError('rally_id values must be unique for highlight ranking', 'duplicate-rally-id');
    }
    const completed = completedRalliesOnly(rallies);
    if (completed.length < 10) {
      return finishRecord({
        eligible: false,
        reason: 'insufficient-history',
        sample_size: completed.length,
        minimum_sample_size: 10,
        results: [],
      });
    }
    const results = completed
      .map((rally) => calculateHighlightIndex(rally, completed, strokeEvents))
      .sort((left, right) => right.index - left.index || left.source_timestamp.end_media_time - right.source_timestamp.end_media_time || left.rally_id.localeCompare(right.rally_id))
      .slice(0, limit);
    return finishRecord({ eligible: true, sample_size: completed.length, minimum_sample_size: 10, results });
  }

  const rankHighlights = rankRallyHighlights;
  const scoreRallyHighlights = rankRallyHighlights;

  function isPointInsideCourt(point, format = 'doubles') {
    const { x, y } = pointXY(point);
    if (format !== 'doubles' && format !== 'singles') throw new AnalysisError('format must be doubles or singles', 'invalid-format');
    const minX = format === 'singles' ? SINGLES_SIDE_MARGIN_M : 0;
    const maxX = format === 'singles' ? COURT_WIDTH_M - SINGLES_SIDE_MARGIN_M : COURT_WIDTH_M;
    return x >= minX && x <= maxX && y >= 0 && y <= COURT_LENGTH_M;
  }

  const ANALYSIS_PRIMITIVES = {
    AnalysisError,
    SchemaValidationError,
    COURT_LENGTH_M,
    COURT_WIDTH_M,
    COURT_GEOMETRY,
    COURT_LINES,
    LINE_WIDTH_M,
    NET_Y_M,
    NET_POST_HEIGHT_M,
    SINGLES_SIDE_MARGIN_M,
    SINGLES_WIDTH_M,
    SHORT_SERVICE_OFFSET_M,
    SHORT_SERVICE_NEAR_Y_M,
    SHORT_SERVICE_FAR_Y_M,
    DOUBLES_LONG_SERVICE_OFFSET_M,
    DOUBLES_LONG_SERVICE_NEAR_Y_M,
    DOUBLES_LONG_SERVICE_FAR_Y_M,
    COARSE_SHOT_FAMILIES,
    SHOT_FAMILY_UNKNOWN,
    MANUAL_SHOT_LABELS,
    EVENT_SOURCES,
    EVENT_STATUSES,
    OUTCOME_LABELS,
    LINE_CALL_LABELS,
    EVIDENCE_STATES,
    RALLY_STATUSES,
    RALLY_TERMINATIONS,
    createNormalizedPoint,
    createCourtPoint,
    normalizeCourtPoint,
    denormalizeCourtPoint,
    getCourtGeometry,
    generateCourtLines,
    getCourtLine,
    projectCourtLines,
    fitHomography,
    fitOuterCourtHomography,
    Homography,
    createConfidence,
    validateConfidence,
    createCorrectionProvenance,
    validateCorrectionProvenance,
    createStrokeEvent,
    validateStrokeEvent,
    correctStrokeEvent,
    replaceCorrectedStrokeEvent,
    createWinnerState,
    validateWinnerState,
    createRallyRecord,
    validateRallyRecord,
    createLineCallState,
    createLineCallRecord: createLineCallState,
    validateLineCallState,
    attributeRallyOutcome,
    createRallyStateMachine,
    createRallyEventStateMachine: createRallyStateMachine,
    createRallyAnalyzer,
    analyzeRallyEvents,
    analyzeRally: analyzeRallyEvents,
    analyzeRallies,
    processRallyEvents,
    buildRallyAnalysis: analyzeRallyEvents,
    buildRallyTimeline: analyzeRallyEvents,
    MATCH_STATES,
    createMatchStateMachine,
    createPhase1RallyStateMachine,
    createCoarseShotFeatures,
    COARSE_RULE_THRESHOLDS,
    classifyCoarseShot,
    calculateHighlightIndex,
    rankRallyHighlights,
    rankHighlights,
    scoreRallyHighlights,
    isPointInsideCourt,
  };

  // The analysis package remains CommonJS for Node consumers. The same
  // dependency-free primitives are also exposed as a browser global for the MV3
  // calibration adapter; there is no second geometry implementation to drift.
  if (typeof module === 'object' && module.exports) module.exports = ANALYSIS_PRIMITIVES;
  if (typeof globalThis === 'object') globalThis.BVAnalysisPrimitives = ANALYSIS_PRIMITIVES;

/* src/calibration.js */
  /* Dependency-free browser adapter for the shared BWF geometry/homography primitives. */
  (function (root) {
    "use strict";

    var primitives = root.BVAnalysisPrimitives;
    var CALIBRATION_VERSION = 1;
    var COORDINATE_SYSTEM = "normalized-video-image";
    var COURT_COORDINATE_SYSTEM = "normalized-court";
    var FIT_OPTIONS = { minimumAreaRatio: 1e-7, duplicateRatio: 1e-7, pivotTolerance: 1e-12 };

    function CalibrationError(message, code, cause) {
      this.name = "CalibrationError";
      this.message = message;
      this.code = code || "invalid-calibration";
      this.recoverable = true;
      if (cause) this.cause = cause;
      if (Error.captureStackTrace) Error.captureStackTrace(this, CalibrationError);
    }
    CalibrationError.prototype = Object.create(Error.prototype);
    CalibrationError.prototype.constructor = CalibrationError;

    function fail(message, code, cause) { throw new CalibrationError(message, code, cause); }

    function point(value, name, allowOutside) {
      var x;
      var y;
      if (Array.isArray(value) && value.length === 2) {
        x = value[0]; y = value[1];
      } else if (value && typeof value === "object" && !Array.isArray(value)) {
        x = value.x; y = value.y;
      } else {
        fail(name + " must be an {x, y} point", "invalid-point");
      }
      if (!Number.isFinite(x) || !Number.isFinite(y)) fail(name + " must contain finite coordinates", "non-finite-point");
      if (!allowOutside && (x < 0 || x > 1 || y < 0 || y > 1)) {
        fail(name + " must be normalized to [0, 1]", "point-out-of-range");
      }
      return { x: x, y: y };
    }

    function points(value) {
      if (!Array.isArray(value) || value.length !== 4) fail("Four outer-court corners are required", "invalid-seed");
      return value.map(function (entry, index) { return point(entry, "corner " + (index + 1), false); });
    }

    function canonicalCorners() {
      if (!primitives || !primitives.COURT_GEOMETRY) fail("shared BWF court geometry is unavailable", "geometry-unavailable");
      return primitives.COURT_GEOMETRY.outer_corner_order.map(function (corner) {
        return { x: corner.x / primitives.COURT_GEOMETRY.width_m, y: corner.y / primitives.COURT_GEOMETRY.length_m };
      });
    }

    function copyMatrix(matrix, name) {
      if (!Array.isArray(matrix) || matrix.length !== 3 || matrix.some(function (row) { return !Array.isArray(row) || row.length !== 3; })) {
        fail(name + " must be a 3 × 3 matrix", "invalid-homography");
      }
      var copied = matrix.map(function (row) {
        return row.map(function (value) {
          if (!Number.isFinite(value)) fail(name + " must contain finite values", "invalid-homography");
          return value;
        });
      });
      return copied;
    }

    function applyMatrix(matrix, value, operation) {
      var input = point(value, operation || "projection", true);
      var denominator = matrix[2][0] * input.x + matrix[2][1] * input.y + matrix[2][2];
      var scale = Math.max(1, ...matrix.reduce(function (all, row) { return all.concat(row.map(Math.abs)); }, []), Math.abs(input.x), Math.abs(input.y));
      if (!Number.isFinite(denominator) || Math.abs(denominator) <= 1e-12 * scale) {
        fail((operation || "projection") + " is projectively singular", "projection-singular");
      }
      var result = {
        x: (matrix[0][0] * input.x + matrix[0][1] * input.y + matrix[0][2]) / denominator,
        y: (matrix[1][0] * input.x + matrix[1][1] * input.y + matrix[1][2]) / denominator
      };
      if (!Number.isFinite(result.x) || !Number.isFinite(result.y)) fail((operation || "projection") + " produced a non-finite point", "projection-singular");
      return result;
    }

    function errorMessage(error) {
      var messages = {
        "duplicate-corner": "Two clicks overlap. Undo and click four distinct outer corners.",
        "collinear-corners": "The clicked corners are nearly in a line. Undo and click the full court rectangle.",
        "invalid-order": "The corners are out of order. Undo and click Near left, Near right, Far right, then Far left.",
        "near-singular": "This court shape is too narrow or unstable. Undo and click clearer outer corners.",
        "non-finite-point": "A corner was not a usable point. Undo and click the visible court corners again.",
        "point-out-of-range": "A corner landed outside the video. Undo and click inside the video.",
        "projection-singular": "The court projection is unstable. Undo and click clearer outer corners."
      };
      return messages[error && error.code] || "Calibration failed. Undo or reset, then click the four outer corners again.";
    }

    function projectLines(inverseMatrix) {
      if (!primitives || !Array.isArray(primitives.COURT_LINES)) fail("shared BWF court lines are unavailable", "geometry-unavailable");
      return primitives.COURT_LINES.map(function (line) {
        var projectedStart = applyMatrix(inverseMatrix, line.normalized_start, "court-line projection");
        var projectedEnd = applyMatrix(inverseMatrix, line.normalized_end, "court-line projection");
        // Keep canonical endpoints and all BWF ownership/format metadata while
        // making start/end the explicit normalized image coordinates consumed by
        // the browser renderer.
        return Object.assign({}, line, {
          court_start: { x: line.start.x, y: line.start.y },
          court_end: { x: line.end.x, y: line.end.y },
          start: projectedStart,
          end: projectedEnd
        });
      });
    }

    function fitCourtCalibration(seedPoints) {
      if (!primitives || typeof primitives.fitHomography !== "function") fail("shared homography primitive is unavailable", "homography-unavailable");
      var source;
      var target;
      var homography;
      try {
        source = points(seedPoints);
        target = canonicalCorners();
        // The shared implementation performs duplicate, collinear, ordering,
        // conditioning, residual, and projective-singularity checks.
        homography = primitives.fitHomography(source, target, FIT_OPTIONS);
      } catch (error) {
        if (error instanceof CalibrationError) {
          error.message = errorMessage(error);
          throw error;
        }
        throw new CalibrationError(errorMessage(error), error && error.code || "invalid-calibration", error);
      }

      var imageToCourt = copyMatrix(homography.matrix, "image-to-court matrix");
      var courtToImage = copyMatrix(homography.inverse_matrix, "court-to-image matrix");
      var result = {
        version: CALIBRATION_VERSION,
        coordinateSystem: COORDINATE_SYSTEM,
        courtCoordinateSystem: COURT_COORDINATE_SYSTEM,
        seedPoints: source.map(function (entry) { return { x: entry.x, y: entry.y }; }),
        normalizedSeedPoints: source.map(function (entry) { return { x: entry.x, y: entry.y }; }),
        canonicalCorners: target.map(function (entry) { return { x: entry.x, y: entry.y }; }),
        homography: {
          imageToCourt: imageToCourt,
          courtToImage: courtToImage,
          // Keep the shared primitive naming available to storage consumers.
          matrix: imageToCourt,
          inverse_matrix: courtToImage
        },
        lines: projectLines(courtToImage)
      };
      return result;
    }

    function matrixFor(calibration, direction) {
      if (!calibration || typeof calibration !== "object") fail("a court calibration is required", "invalid-calibration");
      if (calibration.coordinateSystem !== COORDINATE_SYSTEM || calibration.courtCoordinateSystem !== COURT_COORDINATE_SYSTEM) {
        fail("calibration uses an unsupported coordinate system", "invalid-coordinate-system");
      }
      var matrices = calibration.homography || {};
      return copyMatrix(matrices[direction], direction + " matrix");
    }

    function projectCourtPoint(calibration, normalizedCourtPoint) {
      return applyMatrix(matrixFor(calibration, "courtToImage"), normalizedCourtPoint, "court-to-image projection");
    }

    function projectImagePoint(calibration, normalizedImagePoint) {
      return applyMatrix(matrixFor(calibration, "imageToCourt"), normalizedImagePoint, "image-to-court projection");
    }

    function projectCourtLines(calibration) {
      var inverse = matrixFor(calibration, "courtToImage");
      return projectLines(inverse);
    }

    function restoreCalibration(value) {
      if (value === null || value === undefined) return null;
      try {
        // Refit from persisted normalized seeds instead of trusting mutable
        // storage matrices. This makes old/corrupt state fail recoverably.
        return fitCourtCalibration(value.seedPoints || value.normalizedSeedPoints || value.sourcePoints);
      } catch (error) {
        if (error instanceof CalibrationError) throw error;
        throw new CalibrationError(errorMessage(error), error && error.code || "invalid-calibration", error);
      }
    }

    function tryFitCourtCalibration(seedPoints) {
      try {
        return { ok: true, calibration: fitCourtCalibration(seedPoints), error: null };
      } catch (error) {
        return { ok: false, calibration: null, error: error instanceof CalibrationError ? error : new CalibrationError(errorMessage(error), error && error.code || "invalid-calibration", error) };
      }
    }

    function canonicalCourt() {
      return primitives && primitives.COURT_GEOMETRY ? primitives.COURT_GEOMETRY : null;
    }

    root.BVCalibration = Object.freeze({
      CalibrationError: CalibrationError,
      CALIBRATION_VERSION: CALIBRATION_VERSION,
      COORDINATE_SYSTEM: COORDINATE_SYSTEM,
      COURT_COORDINATE_SYSTEM: COURT_COORDINATE_SYSTEM,
      canonicalCourt: canonicalCourt,
      canonicalCorners: canonicalCorners,
      fitCourtCalibration: fitCourtCalibration,
      fitOuterCourtHomography: fitCourtCalibration,
      fit: fitCourtCalibration,
      restoreCalibration: restoreCalibration,
      tryFitCourtCalibration: tryFitCourtCalibration,
      projectCourtPoint: projectCourtPoint,
      projectImagePoint: projectImagePoint,
      projectNormalizedCourtPoint: projectCourtPoint,
      projectCourtLines: projectCourtLines,
      projectLines: projectCourtLines,
      errorMessage: errorMessage
    });
  })(typeof globalThis !== "undefined" ? globalThis : window);

/* src/panel-layout.js */
  /* Pure geometry helpers for movable, resizable video-overlay panels. */
  (function (root, factory) {
    var api = factory();
    if (typeof module === "object" && module.exports) module.exports = api;
    root.BVPanelLayout = api;
  })(typeof globalThis !== "undefined" ? globalThis : self, function () {
    "use strict";

    var PANEL_MARGIN = 12;
    var PANEL_NUDGE = 16;
    var PANEL_RESIZE_NUDGE = 16;
    // YouTube draws its bottom control strip (progress bar, play/pause, volume,
    // settings) over the video's bottom edge. Overlay panels reserve this strip
    // so the native player stays fully interactive; callers pass the reserve in
    // per-panel constraints (0 keeps the classic full-area behavior).
    var DEFAULT_CONTROLS_RESERVE = 0;
    var OVERLAP_EPSILON = 1e-6;

    function finite(value, fallback) {
      return Number.isFinite(Number(value)) ? Number(value) : fallback;
    }

    function dimension(value) { return Math.max(0, finite(value, 0)); }

    function optionalRatio(value) {
      if (value == null || value === "") return null;
      var number = Number(value);
      return Number.isFinite(number) ? Math.max(0, Math.min(1, number)) : null;
    }

    function normalizeLayout(layout) {
      if (!layout || typeof layout !== "object") return null;
      var result = {};
      ["x", "y", "width", "height"].forEach(function (key) {
        var value = optionalRatio(layout[key]);
        if (value != null) result[key] = value;
      });
      if (!Object.keys(result).length) return null;
      if (result.width === 0) delete result.width;
      if (result.height === 0) delete result.height;
      return Object.keys(result).length ? result : null;
    }

    function bounds(viewport, constraints) {
      var width = dimension(viewport && viewport.width);
      var height = dimension(viewport && viewport.height);
      var options = constraints || {};
      var margin = Math.max(0, finite(options.margin, PANEL_MARGIN));
      var bottomReserve = Math.max(0, finite(options.bottomReserve, DEFAULT_CONTROLS_RESERVE));
      var availableWidth = Math.max(0, width - margin * 2);
      var availableHeight = Math.max(0, height - margin * 2 - bottomReserve);
      var configuredMinWidth = Math.max(1, finite(options.minWidth, 160));
      var configuredMinHeight = Math.max(1, finite(options.minHeight, 96));
      var configuredMaxWidth = Math.max(configuredMinWidth, finite(options.maxWidth, width || configuredMinWidth));
      var configuredMaxHeight = Math.max(configuredMinHeight, finite(options.maxHeight, height || configuredMinHeight));
      return {
        width: width,
        height: height,
        margin: margin,
        bottomReserve: bottomReserve,
        minWidth: Math.min(configuredMinWidth, availableWidth || configuredMinWidth),
        minHeight: Math.min(configuredMinHeight, availableHeight || configuredMinHeight),
        maxWidth: Math.max(0, Math.min(configuredMaxWidth, availableWidth)),
        maxHeight: Math.max(0, Math.min(configuredMaxHeight, availableHeight))
      };
    }

    function clamp(value, minimum, maximum) {
      if (maximum < minimum) return maximum;
      return Math.max(minimum, Math.min(maximum, value));
    }

    function pixelPanelLayout(layout, viewport, rendered, constraints) {
      var area = bounds(viewport, constraints);
      var normalized = normalizeLayout(layout) || {};
      var fallback = rendered || {};
      var width = normalized.width != null ? normalized.width * area.width : dimension(fallback.width);
      var height = normalized.height != null ? normalized.height * area.height : dimension(fallback.height);
      width = clamp(width || area.minWidth, Math.min(area.minWidth, area.maxWidth), area.maxWidth);
      height = clamp(height || area.minHeight, Math.min(area.minHeight, area.maxHeight), area.maxHeight);
      var left = normalized.x != null ? normalized.x * area.width : finite(fallback.left, area.margin);
      var top = normalized.y != null ? normalized.y * area.height : finite(fallback.top, area.margin);
      left = clamp(left, area.margin, Math.max(area.margin, area.width - width - area.margin));
      // The bottom reserve keeps a panel bottom edge clear of the native player
      // control strip even when a saved layout (or a drag) aims below it.
      top = clamp(top, area.margin, Math.max(area.margin, area.height - height - area.margin - area.bottomReserve));
      return {
        left: left,
        top: top,
        width: width,
        height: height,
        layout: {
          x: area.width ? left / area.width : 0,
          y: area.height ? top / area.height : 0,
          width: area.width ? width / area.width : 0,
          height: area.height ? height / area.height : 0
        }
      };
    }

    function movePanelLayout(layout, delta, viewport, rendered, constraints) {
      var pixels = pixelPanelLayout(layout, viewport, rendered, constraints);
      var area = bounds(viewport, constraints);
      return pixelPanelLayout({
        x: area.width ? (pixels.left + finite(delta && delta.x, 0)) / area.width : 0,
        y: area.height ? (pixels.top + finite(delta && delta.y, 0)) / area.height : 0,
        width: pixels.layout.width,
        height: pixels.layout.height
      }, viewport, pixels, constraints).layout;
    }

    function resizePanelLayout(layout, delta, viewport, rendered, constraints) {
      var pixels = pixelPanelLayout(layout, viewport, rendered, constraints);
      var area = bounds(viewport, constraints);
      return pixelPanelLayout({
        x: pixels.layout.x,
        y: pixels.layout.y,
        width: area.width ? (pixels.width + finite(delta && delta.x, 0)) / area.width : 0,
        height: area.height ? (pixels.height + finite(delta && delta.y, 0)) / area.height : 0
      }, viewport, pixels, constraints).layout;
    }

    function nudgePanelLayout(layout, direction, viewport, rendered, constraints, amount) {
      var step = Math.max(1, finite(amount, PANEL_NUDGE));
      var delta = { x: 0, y: 0 };
      if (direction === "ArrowLeft") delta.x = -step;
      if (direction === "ArrowRight") delta.x = step;
      if (direction === "ArrowUp") delta.y = -step;
      if (direction === "ArrowDown") delta.y = step;
      return movePanelLayout(layout, delta, viewport, rendered, constraints);
    }

    function nudgePanelSize(layout, direction, viewport, rendered, constraints, amount) {
      var step = Math.max(1, finite(amount, PANEL_RESIZE_NUDGE));
      var delta = { x: 0, y: 0 };
      if (direction === "ArrowLeft") delta.x = -step;
      if (direction === "ArrowRight") delta.x = step;
      if (direction === "ArrowUp") delta.y = -step;
      if (direction === "ArrowDown") delta.y = step;
      return resizePanelLayout(layout, delta, viewport, rendered, constraints);
    }

    function isWithinBounds(layout, viewport, rendered, constraints) {
      var area = bounds(viewport, constraints);
      var pixels = pixelPanelLayout(layout, viewport, rendered, constraints);
      return pixels.left >= area.margin - 1e-9 && pixels.top >= area.margin - 1e-9 &&
        pixels.left + pixels.width <= area.width - area.margin + 1e-9 &&
        pixels.top + pixels.height <= area.height - area.margin - area.bottomReserve + 1e-9 &&
        pixels.width >= Math.min(area.minWidth, area.maxWidth) - 1e-9 &&
        pixels.height >= Math.min(area.minHeight, area.maxHeight) - 1e-9;
    }

    function firstOpenPanelPlacement(viewport, constraints, slot, occupants, gap) {
      var areaWidth = dimension(viewport && viewport.width);
      var areaHeight = dimension(viewport && viewport.height);
      var width = dimension(slot && slot.width);
      var height = dimension(slot && slot.height);
      if (!(areaWidth > 0 && areaHeight > 0 && width > 0 && height > 0)) return null;
      var startLeft = finite(slot.left, 0);
      var startTop = finite(slot.top, 0);
      var stepGap = Math.max(0, finite(gap, PANEL_MARGIN));
      var area = bounds(viewport, constraints || {});
      var maxTop = Math.max(area.margin, area.height - height - area.margin - area.bottomReserve);
      var openRects = [];
      (occupants || []).forEach(function (occupant) {
        if (!occupant) return;
        var occupantWidth = dimension(occupant.width);
        var occupantHeight = dimension(occupant.height);
        if (occupantWidth > 0 && occupantHeight > 0) {
          openRects.push({ left: finite(occupant.left, 0), top: finite(occupant.top, 0), width: occupantWidth, height: occupantHeight });
        }
      });
      var clampAt = function (left, top) {
        return pixelPanelLayout({
          x: left / areaWidth,
          y: top / areaHeight,
          width: width / areaWidth,
          height: height / areaHeight
        }, viewport, null, constraints || {});
      };
      var intersects = function (rect, other) {
        var widthOverlap = Math.min(rect.left + rect.width, other.left + other.width) - Math.max(rect.left, other.left);
        var heightOverlap = Math.min(rect.top + rect.height, other.top + other.height) - Math.max(rect.top, other.top);
        return widthOverlap > OVERLAP_EPSILON && heightOverlap > OVERLAP_EPSILON;
      };
      var overlapsAny = function (rect) {
        for (var index = 0; index < openRects.length; index += 1) {
          if (intersects(rect, openRects[index])) return true;
        }
        return false;
      };
      var clippedTop = function (top) { return Math.min(maxTop, Math.max(area.margin, top)); };
      var boundaryTops = function (withGap) {
        var tops = [];
        for (var index = 0; index < openRects.length; index += 1) {
          var occupant = openRects[index];
          tops.push(clippedTop(occupant.top + occupant.height + (withGap ? stepGap : 0)));
          tops.push(clippedTop(occupant.top - height - (withGap ? stepGap : 0)));
        }
        return tops.sort(function (a, b) { return a - b; });
      };
      var search = function (left, tops) {
        for (var index = 0; index < tops.length; index += 1) {
          var rect = clampAt(left, tops[index]);
          if (!overlapsAny(rect)) return rect;
        }
        return null;
      };
      var gapPass = [startTop, area.margin].concat(boundaryTops(true), [maxTop]);
      var flushPass = boundaryTops(false);
      var mirrorLeft = areaWidth - (startLeft + width);
      var placed = search(startLeft, gapPass) || search(mirrorLeft, gapPass) || search(startLeft, flushPass) || search(mirrorLeft, flushPass);
      if (placed) return placed;
      return clampAt(startLeft, maxTop);
    }
    return Object.freeze({
      PANEL_MARGIN: PANEL_MARGIN,
      PANEL_NUDGE: PANEL_NUDGE,
      PANEL_RESIZE_NUDGE: PANEL_RESIZE_NUDGE,
      normalizeLayout: normalizeLayout,
      pixelPanelLayout: pixelPanelLayout,
      firstOpenPanelPlacement: firstOpenPanelPlacement,
      movePanelLayout: movePanelLayout,
      resizePanelLayout: resizePanelLayout,
      nudgePanelLayout: nudgePanelLayout,
      nudgePanelSize: nudgePanelSize,
      isWithinBounds: isWithinBounds
    });
  });

/* src/seed-card.js */
  /* Geometry helpers for the movable court-seeding instruction card. */
  (function (root, factory) {
    var api = factory();
    if (typeof module === "object" && module.exports) module.exports = api;
    root.BVSeedCard = api;
  })(typeof globalThis !== "undefined" ? globalThis : self, function () {
    "use strict";

    var SEED_CARD_MARGIN = 12;
    var SEED_CARD_NUDGE = 16;
    // The card sits in the quiet middle band, between the likely far and near
    // corner clicks, rather than over the bottom video controls/corners.
    var DEFAULT_SEED_CARD_TOP_RATIO = 0.35;

    function finite(value, fallback) {
      return Number.isFinite(Number(value)) ? Number(value) : fallback;
    }

    function dimension(value) { return Math.max(0, finite(value, 0)); }

    function normalizePosition(position) {
      if (!position || typeof position !== "object") return null;
      var x = finite(position.x, NaN);
      var y = finite(position.y, NaN);
      if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
      return { x: Math.max(0, Math.min(1, x)), y: Math.max(0, Math.min(1, y)) };
    }

    function available(viewport, card, margin) {
      var width = dimension(viewport && viewport.width);
      var height = dimension(viewport && viewport.height);
      var cardWidth = dimension(card && card.width);
      var cardHeight = dimension(card && card.height);
      var inset = Math.max(0, finite(margin, SEED_CARD_MARGIN));
      return {
        width: width,
        height: height,
        cardWidth: cardWidth,
        cardHeight: cardHeight,
        margin: inset,
        maxLeft: Math.max(inset, width - cardWidth - inset),
        maxTop: Math.max(inset, height - cardHeight - inset)
      };
    }

    function defaultSeedCardPosition(viewport, card, margin) {
      var bounds = available(viewport, card, margin);
      return {
        x: bounds.width ? ((bounds.maxLeft + bounds.margin) / 2) / bounds.width : 0,
        y: bounds.height ? Math.max(bounds.margin, Math.min(bounds.maxTop, bounds.height * DEFAULT_SEED_CARD_TOP_RATIO)) / bounds.height : 0
      };
    }

    function clampSeedCardPosition(position, viewport, card, margin) {
      var bounds = available(viewport, card, margin);
      var fallback = defaultSeedCardPosition(viewport, card, margin);
      var normalized = normalizePosition(position) || fallback;
      var left = normalized.x * bounds.width;
      var top = normalized.y * bounds.height;
      left = Math.max(bounds.margin, Math.min(bounds.maxLeft, left));
      top = Math.max(bounds.margin, Math.min(bounds.maxTop, top));
      return {
        x: bounds.width ? left / bounds.width : 0,
        y: bounds.height ? top / bounds.height : 0
      };
    }

    function pixelSeedCardPosition(position, viewport, card, margin) {
      var bounds = available(viewport, card, margin);
      var clamped = clampSeedCardPosition(position, viewport, card, margin);
      return {
        left: clamped.x * bounds.width,
        top: clamped.y * bounds.height,
        position: clamped
      };
    }

    function moveSeedCardPosition(position, delta, viewport, card, margin) {
      var bounds = available(viewport, card, margin);
      var current = pixelSeedCardPosition(position, viewport, card, margin);
      var next = {
        x: bounds.width ? (current.left + finite(delta && delta.x, 0)) / bounds.width : 0,
        y: bounds.height ? (current.top + finite(delta && delta.y, 0)) / bounds.height : 0
      };
      return clampSeedCardPosition(next, viewport, card, margin);
    }

    function nudgeSeedCardPosition(position, direction, viewport, card, margin, amount) {
      var delta = { x: 0, y: 0 };
      var step = Math.max(1, finite(amount, SEED_CARD_NUDGE));
      if (direction === "ArrowLeft") delta.x = -step;
      if (direction === "ArrowRight") delta.x = step;
      if (direction === "ArrowUp") delta.y = -step;
      if (direction === "ArrowDown") delta.y = step;
      return moveSeedCardPosition(position, delta, viewport, card, margin);
    }

    function canSeedFromClick(target, layer, seedCount, defaultPrevented) {
      return !defaultPrevented && target === layer && Number(seedCount) < 4;
    }

    function isWithinSeedCardBounds(position, viewport, card, margin) {
      var bounds = available(viewport, card, margin);
      var pixels = pixelSeedCardPosition(position, viewport, card, margin);
      return pixels.left >= bounds.margin - 1e-9 &&
        pixels.top >= bounds.margin - 1e-9 &&
        pixels.left + bounds.cardWidth <= bounds.width - bounds.margin + 1e-9 &&
        pixels.top + bounds.cardHeight <= bounds.height - bounds.margin + 1e-9;
    }

    // Floating corner-seed button geometry (small-screen court calibration).
    var SEED_BUTTON_GAP = 12; // space between the corner ring edge and the button
    var SEED_BUTTON_MARGIN = 12; // minimum distance from the video edges
    var SEED_RING_RADIUS = 13; // half of the 26px .bv-seed-target guide ring

    // The seed layer's click capture (and guide ring) ends above the native
    // player control strip, so on small players a near corner would have no
    // reachable click target. The floating corner button is the tappable
    // affordance for that corner: it is pinned next to the ring but always sits
    // fully above the strip reserve. The button carries translateY(-100%), so
    // the returned `top` is the button's visible bottom edge.
    function placeSeedCornerButton(anchor, viewport, button, options) {
      var margin = Math.max(0, finite(options && options.margin, SEED_BUTTON_MARGIN));
      var gap = Math.max(0, finite(options && options.gap, SEED_BUTTON_GAP));
      var radius = Math.max(0, finite(options && options.ringRadius, SEED_RING_RADIUS));
      var reserve = Math.max(0, finite(options && options.reserve, 0));
      var anchorX = finite(anchor && anchor.x, NaN);
      var anchorY = finite(anchor && anchor.y, NaN);
      var height = dimension(button && button.height);
      var viewportWidth = dimension(viewport && viewport.width);
      var viewportHeight = dimension(viewport && viewport.height);
      var layout = { left: null, right: null, top: margin };
      if (!viewportWidth || !viewportHeight || !height) return layout;
      // Horizontal pin: anchor the near edge of the button at the corner and let
      // it extend toward the middle of the video, so it never crosses an edge.
      if (!Number.isFinite(anchorX)) layout.left = margin;
      else if (anchorX <= viewportWidth / 2) layout.left = Math.max(0, Math.min(viewportWidth - margin, anchorX));
      else layout.right = Math.max(0, Math.min(viewportWidth - margin, viewportWidth - anchorX));
      // Vertical: prefer sitting above the marked spot, clear of its ring, then
      // clamp so the whole button stays above the player strip reserve. When the
      // spot is too high for the button to fit above it, sit below the spot.
      var stripTop = Math.max(0, viewportHeight - reserve);
      var minTop = margin + height;
      var maxTop = Math.max(minTop, stripTop - margin);
      var above = Number.isFinite(anchorY) ? anchorY - radius - gap : minTop;
      if (Number.isFinite(anchorY) && above < minTop) {
        layout.top = Math.min(maxTop, Math.max(minTop, anchorY + radius + gap + height));
      } else {
        layout.top = Math.max(minTop, Math.min(above, maxTop));
      }
      return layout;
    }

    return Object.freeze({
      SEED_CARD_MARGIN: SEED_CARD_MARGIN,
      SEED_CARD_NUDGE: SEED_CARD_NUDGE,
      DEFAULT_SEED_CARD_TOP_RATIO: DEFAULT_SEED_CARD_TOP_RATIO,
      SEED_BUTTON_GAP: SEED_BUTTON_GAP,
      SEED_BUTTON_MARGIN: SEED_BUTTON_MARGIN,
      SEED_RING_RADIUS: SEED_RING_RADIUS,
      normalizePosition: normalizePosition,
      defaultSeedCardPosition: defaultSeedCardPosition,
      clampSeedCardPosition: clampSeedCardPosition,
      pixelSeedCardPosition: pixelSeedCardPosition,
      moveSeedCardPosition: moveSeedCardPosition,
      nudgeSeedCardPosition: nudgeSeedCardPosition,
      canSeedFromClick: canSeedFromClick,
      isWithinSeedCardBounds: isWithinSeedCardBounds,
      placeSeedCornerButton: placeSeedCornerButton
    });
  });

/* src/fixtures.js */
  /* Deterministic fixtures stand in for runtime inference until the private adapter exists. */
  (function (root) {
    root.BVFixtures = {
      video: {
        title: "Men's Singles Final — full match",
        channel: "Court Side Archive",
        views: "412K views",
        posted: "3 weeks ago",
        duration: "1:12:40",
        url: "https://www.youtube.com/watch?v=badminton-vision-fixture"
      },
      strokes: [
        { eventId: "r14-s01", rallyId: 14, sequence: 1, player: "A", shot: "Serve", time: "12:01.020", status: "accepted", source: "auto", confidence: 0.94 },
        { eventId: "r14-s02", rallyId: 14, sequence: 2, player: "B", shot: "Lift", time: "12:01.760", status: "accepted", source: "auto", confidence: 0.81 },
        { eventId: "r14-s03", rallyId: 14, sequence: 3, player: "A", shot: "Clear", time: "12:02.140", status: "accepted", source: "auto", confidence: 0.91 },
        { eventId: "r14-s04", rallyId: 14, sequence: 4, player: "B", shot: "Drop", time: "12:03.020", status: "corrected", source: "manual", confidence: null },
        { eventId: "r14-s05", rallyId: 14, sequence: 5, player: "A", shot: "Net Shot", time: "12:03.560", status: "accepted", source: "auto", confidence: 0.72 },
        { eventId: "r14-s06", rallyId: 14, sequence: 6, player: "B", shot: null, time: "12:03.980", status: "unclassified", source: "auto", confidence: null }
      ],
      suggestion: { eventId: "r14-s07", rallyId: 14, shot: "Smash", confidence: 0.61, time: "12:04.120" },
      rallies: [
        { rallyId: 1, shots: 8, duration: "11.2s", outcome: "winner", startSec: 61, endSec: 72.2, shotFamilies: ["Serve", "Clear", "Drop"], meanTrackingConfidence: 0.83, tightScore: false },
        { rallyId: 2, shots: 14, duration: "18.6s", outcome: "forced error", startSec: 75, endSec: 93.6, shotFamilies: ["Serve", "Clear", "Smash", "Net Shot"], meanTrackingConfidence: 0.79, tightScore: true },
        { rallyId: 3, shots: 6, duration: "8.4s", outcome: "unforced error", startSec: 98, endSec: 106.4, shotFamilies: ["Serve", "Drop"], meanTrackingConfidence: 0.76, tightScore: false },
        { rallyId: 4, shots: 11, duration: "15.8s", outcome: "winner", startSec: 110, endSec: 125.8, shotFamilies: ["Serve", "Clear", "Lift", "Smash"], meanTrackingConfidence: 0.88, tightScore: false },
        { rallyId: 5, shots: 16, duration: "21.0s", outcome: "unclassified", startSec: 130, endSec: 151, shotFamilies: ["Serve", "Clear", "Drop", "Net Shot"], meanTrackingConfidence: 0.61, tightScore: false, scoreOcrUnavailable: true },
        { rallyId: 6, shots: 9, duration: "12.4s", outcome: "forced error", startSec: 154, endSec: 166.4, shotFamilies: ["Serve", "Drive", "Drop"], meanTrackingConfidence: 0.8, tightScore: false },
        { rallyId: 7, shots: 22, duration: "29.5s", outcome: "winner", startSec: 171, endSec: 200.5, shotFamilies: ["Serve", "Clear", "Drop", "Smash", "Net Shot"], meanTrackingConfidence: 0.9, tightScore: true },
        { rallyId: 8, shots: 13, duration: "17.2s", outcome: "unforced error", startSec: 204, endSec: 221.2, shotFamilies: ["Serve", "Lift", "Drive"], meanTrackingConfidence: 0.74, tightScore: false },
        { rallyId: 9, shots: 27, duration: "36.1s", outcome: "forced error", startSec: 435, endSec: 471.1, shotFamilies: ["Serve", "Clear", "Drop", "Smash", "Net Shot"], meanTrackingConfidence: 0.86, tightScore: false },
        { rallyId: 10, shots: 10, duration: "14.0s", outcome: "winner", startSec: 480, endSec: 494, shotFamilies: ["Serve", "Clear", "Net Kill"], meanTrackingConfidence: 0.82, tightScore: false },
        { rallyId: 14, shots: 24, duration: "31.9s", outcome: "winner", startSec: 721, endSec: 752.9, shotFamilies: ["Serve", "Clear", "Drop", "Smash", "Net Kill"], meanTrackingConfidence: 0.84, tightScore: false },
        { rallyId: 23, shots: 31, duration: "42.6s", outcome: "winner", startSec: 1122, endSec: 1164.6, shotFamilies: ["Serve", "Clear", "Drop", "Smash", "Net Shot", "Drive"], meanTrackingConfidence: 0.78, tightScore: true, scoreOcrUnavailable: true }
      ],
      shotMix: [
        { label: "Clear", value: 84, color: "var(--player-a)" },
        { label: "Drop", value: 61, color: "#2f8f77" },
        { label: "Smash", value: 47, color: "var(--lime-500)" },
        { label: "Net", value: 39, color: "var(--player-b)" },
        { label: "Unclassified", value: 18, color: "var(--signal-unknown)" }
      ],
      outcomeMix: [
        { label: "Winner", value: 31, color: "var(--signal-in)" },
        { label: "Forced error", value: 22, color: "var(--signal-warn)" },
        { label: "Unforced error", value: 27, color: "var(--signal-out)" },
        { label: "Unclassified", value: 12, color: "var(--signal-unknown)" }
      ],
      landings: [
        { x: 0.94, y: 10, side: "a", call: "IN" }, { x: 1.55, y: 2.04, side: "b", call: "IN" },
        { x: 0.73, y: 11.83, side: "a", call: "IN" }, { x: 1.95, y: -0.59, side: "b", call: "OUT" },
        { x: 3.52, y: 9.76, side: "a", call: "IN" }, { x: 2.77, y: 6.06, side: "b", call: "IN" },
        { x: 2.49, y: 11.59, side: "a", call: "IN" }, { x: 3.39, y: 3.67, side: "b", call: "IN" },
        { x: 5.48, y: 13.96, side: "a", call: "UNKNOWN" }, { x: 6.64, y: 1.15, side: "b", call: "UNKNOWN" },
        { x: 6.61, y: 11.56, side: "a", call: "OUT" }, { x: 1.9, y: -0.6, side: "b", call: "OUT" },
        { x: 2.99, y: 11.8, side: "a", call: "UNKNOWN" }, { x: 4.29, y: 4.38, side: "b", call: "UNKNOWN" },
        { x: 0.52, y: 10.34, side: "a", call: "IN" }, { x: 2.83, y: 2.55, side: "b", call: "IN" },
        { x: 2.72, y: 9.37, side: "a", call: "IN" }, { x: 2.4, y: 2.1, side: "b", call: "IN" },
        { x: 3.42, y: 10.26, side: "a", call: "IN" }, { x: 0.94, y: 4.26, side: "b", call: "IN" },
        { x: -0.28, y: 10.86, side: "a", call: "UNKNOWN" }, { x: 6.52, y: 0.59, side: "b", call: "OUT" },
        { x: 2.78, y: 12.74, side: "a", call: "UNKNOWN" }, { x: 5.21, y: 2.5, side: "b", call: "IN" },
        { x: 2.93, y: 10.12, side: "a", call: "IN" }, { x: 2.85, y: -0.52, side: "b", call: "OUT" },
        { x: 3.51, y: 13.81, side: "a", call: "OUT" }, { x: 5.81, y: 5.03, side: "b", call: "IN" }
      ],
      axes: [
        { label: "Longitudinal", options: ["rear", "mid", "front"], value: "rear" },
        { label: "Lateral", options: ["forehand", "centre", "backhand"], value: "forehand" },
        { label: "Timing", options: ["early", "normal", "late"], value: "normal" },
        { label: "Intention", options: ["offensive", "neutral", "defensive"], value: "offensive" },
        { label: "Impact", options: ["above", "shoulder", "below"], value: "above" },
        { label: "Direction", options: ["straight", "cross", "centre"], value: "cross" }
      ]
    };
  })(typeof globalThis !== "undefined" ? globalThis : window);

/* src/review.js */
  /* Shared local review records used by the fixture and manual-only frontend. */
  (function (root) {
    "use strict";

    function clone(value) {
      if (value == null || typeof value !== "object") return value;
      if (Array.isArray(value)) return value.map(clone);
      var result = {};
      Object.keys(value).forEach(function (key) { result[key] = clone(value[key]); });
      return result;
    }

    function mediaSeconds(value) {
      if (typeof value === "number" && isFinite(value)) return value;
      if (typeof value !== "string") return null;
      var trimmed = value.trim();
      if (!trimmed) return null;
      if (/^\d+(?:\.\d+)?$/.test(trimmed)) return Number(trimmed);
      var parts = trimmed.split(":");
      if (parts.length !== 2) return null;
      var minutes = Number(parts[0]);
      var seconds = Number(parts[1]);
      return isFinite(minutes) && isFinite(seconds) ? minutes * 60 + seconds : null;
    }

    function formatMediaTime(seconds) {
      if (!isFinite(seconds)) return "";
      var minutes = Math.floor(seconds / 60);
      var remaining = seconds - minutes * 60;
      return String(minutes).padStart(2, "0") + ":" + remaining.toFixed(3).padStart(6, "0");
    }

    function nowIso(options) {
      var value = options && options.now;
      if (typeof value === "function") value = value();
      if (value instanceof Date) return value.toISOString();
      if (typeof value === "string" && value) return value;
      return new Date().toISOString();
    }

    // This is deliberately a record normalizer, not an inference adapter. It
    // only copies supplied evidence and media timestamps; it never adds a
    // confidence, player, geometry, or inferred end time.
    function normalizeManualLabel(record, options) {
      options = options || {};
      var value = clone(record || {});
      if (value.eventId == null && options.eventId != null) value.eventId = options.eventId;
      if (value.eventId == null) return null;
      value.eventId = String(value.eventId);
      var start = mediaSeconds(value.startSec != null ? value.startSec : (value.start_media_time != null ? value.start_media_time : value.startTime != null ? value.startTime : value.time));
      var end = mediaSeconds(value.endSec != null ? value.endSec : (value.end_media_time != null ? value.end_media_time : value.endTime));
      if (start != null && start >= 0) {
        value.startSec = start;
        if (value.time == null) value.time = formatMediaTime(start);
      }
      if (end != null && end >= 0) value.endSec = end;
      if (value.shot == null && value.label != null) value.shot = value.label;
      if (value.source == null) value.source = value.provenance || "manual";
      if (value.provenance == null) value.provenance = value.source;
      var created = value.createdAt || nowIso(options);
      value.createdAt = created;
      value.updatedAt = value.updatedAt || created;
      return value;
    }

    function undoLabelMutation(records, edit) {
      var result = without(records, edit && edit.eventId);
      if (edit && edit.previousLabel) result = upsert(result, edit.previousLabel);
      return result;
    }

    function mutateLabels(records, record, operation, options) {
      var previous = record && record.eventId != null
        ? (Array.isArray(records) ? records.find(function (item) { return item && String(item.eventId) === String(record.eventId); }) : null)
        : null;
      var normalized = operation === "delete" ? null : normalizeManualLabel(record, options);
      if (previous && normalized) {
        normalized.createdAt = previous.createdAt || normalized.createdAt;
        normalized.updatedAt = nowIso(options);
      }
      var next = operation === "delete" ? without(records, record && record.eventId) : upsert(records, normalized);
      return {
        records: next,
        edit: {
          eventId: record && record.eventId != null ? String(record.eventId) : normalized && normalized.eventId,
          operation: operation || (previous ? "update" : "create"),
          source: normalized && normalized.source || previous && previous.source || "manual",
          time: normalized && normalized.time || previous && previous.time,
          previousLabel: previous ? clone(previous) : null
        }
      };
    }

    function strokeId(stroke, index) {
      return stroke && stroke.eventId != null ? String(stroke.eventId) : "local-s" + String(index + 1).padStart(2, "0");
    }

    function sortStrokes(strokes) {
      return strokes.map(function (stroke, index) {
        var value = clone(stroke || {});
        value.__reviewIndex = index;
        return value;
      }).sort(function (a, b) {
        var aTime = mediaSeconds(a.startSec != null ? a.startSec : a.time);
        var bTime = mediaSeconds(b.startSec != null ? b.startSec : b.time);
        return (aTime == null ? Infinity : aTime) - (bTime == null ? Infinity : bTime) ||
          (Number(a.sequence) || Infinity) - (Number(b.sequence) || Infinity) ||
          a.__reviewIndex - b.__reviewIndex;
      }).map(function (stroke, index) {
        delete stroke.__reviewIndex;
        if (stroke.sequence == null) stroke.sequence = index + 1;
        return stroke;
      });
    }

    function mergeStrokes(base, overrides) {
      var merged = [];
      var positions = Object.create(null);
      (Array.isArray(base) ? base : []).forEach(function (stroke, index) {
        var value = clone(stroke || {});
        var id = strokeId(value, index);
        value.eventId = value.eventId == null ? id : value.eventId;
        positions[id] = merged.length;
        merged.push(value);
      });
      (Array.isArray(overrides) ? overrides : []).forEach(function (stroke, index) {
        if (!stroke) return;
        var value = clone(stroke);
        var id = strokeId(value, index);
        value.eventId = value.eventId == null ? id : value.eventId;
        if (positions[id] == null) {
          positions[id] = merged.length;
          merged.push(value);
        } else {
          var prior = merged[positions[id]];
          merged[positions[id]] = Object.assign({}, prior, value);
          if (value.source === "manual") {
            // A human correction does not inherit an automatic confidence just
            // because it replaces an automatic/fixture row in the feed.
            ["serveType", "servePlacement", "confidence", "classification_confidence", "geometry_confidence"].forEach(function (field) {
              if (!Object.prototype.hasOwnProperty.call(value, field)) delete merged[positions[id]][field];
            });
          }
        }
      });
      return sortStrokes(merged);
    }

    function upsert(records, record) {
      var next = (Array.isArray(records) ? records : []).map(clone);
      var id = record && record.eventId != null ? String(record.eventId) : null;
      var index = id == null ? -1 : next.findIndex(function (item) { return item && String(item.eventId) === id; });
      if (index < 0) next.push(clone(record));
      else {
        var incoming = clone(record);
        next[index] = Object.assign({}, next[index], incoming);
        if (incoming && incoming.source === "manual") {
          ["serveType", "servePlacement", "confidence", "classification_confidence", "geometry_confidence"].forEach(function (field) {
            if (!Object.prototype.hasOwnProperty.call(incoming, field)) delete next[index][field];
          });
        }
      }
      return next;
    }

    function without(records, eventId) {
      return (Array.isArray(records) ? records : []).filter(function (record) {
        return !record || String(record.eventId) !== String(eventId);
      }).map(clone);
    }

    function toShotRow(stroke, videoUrl, index) {
      stroke = stroke || {};
      var start = stroke.startSec != null ? stroke.startSec : mediaSeconds(stroke.startTime != null ? stroke.startTime : stroke.time);
      // A manual point without an explicit end stays open in exports. The
      // legacy fixture presentation may retain its short display window, but
      // user labels must not acquire an invented timestamp.
      var end = stroke.endSec != null ? stroke.endSec : stroke.source === "manual" ? null : (start == null ? null : start + 0.4);
      var axes = stroke.axes || {};
      function field(name) { return stroke[name] != null ? stroke[name] : axes[name] != null ? axes[name] : ""; }
      return {
        video_url: stroke.video_url || videoUrl || "",
        shot_id: stroke.eventId == null ? "local-s" + String(index + 1).padStart(2, "0") : stroke.eventId,
        start_sec: start == null ? "" : start,
        end_sec: end == null ? "" : end,
        label: stroke.shot || "unclassified",
        longitudinal_position: field("longitudinal_position") || field("Longitudinal"),
        lateral_position: field("lateral_position") || field("Lateral"),
        timing: field("timing") || field("Timing"),
        intention: field("intention") || field("Intention"),
        impact: field("impact") || field("Impact"),
        direction: field("direction") || field("Direction"),
        player: root.BVAnalysis ? root.BVAnalysis.exportPlayer(stroke) : stroke.player || stroke.playerId || stroke.player_id || "",
        provenance: stroke.provenance != null ? (typeof stroke.provenance === "string" ? stroke.provenance : JSON.stringify(stroke.provenance)) : stroke.source || "manual"
      };
    }

    root.BVReview = Object.freeze({
      clone: clone,
      mediaSeconds: mediaSeconds,
      formatMediaTime: formatMediaTime,
      normalizeManualLabel: normalizeManualLabel,
      mutateLabels: mutateLabels,
      mergeStrokes: mergeStrokes,
      upsert: upsert,
      without: without,
      undoLabelMutation: undoLabelMutation,
      toShotRow: toShotRow
    });
  })(typeof globalThis !== "undefined" ? globalThis : window);

/* src/provenance.js */
  /* Rights-first source records and portable manual-label packages. */
  (function (root) {
    "use strict";

    var SOURCE_SCHEMA = "bv-source-provenance/v1";
    var PACKAGE_SCHEMA = "bv-manual-label-package/v1";
    var SPLIT_STRATEGY = "fnv1a-match-key-v1";
    var RIGHTS_BASES = ["unknown", "owner-recorded", "explicit-license", "contributor-grant", "public-url-reference"];
    var RIGHTS_STATUSES = ["not-cleared", "pending", "cleared"];
    var CAPTURE_METHODS = ["unknown", "self-recorded", "synthetic", "third-party-upload", "public-url-reference"];
    var CONSENT_STATUSES = ["unknown", "not-required", "pending", "obtained", "declined"];
    var SHAREABILITY = ["not-determined", "private", "reference-only", "shareable"];
    var SPLITS = ["train", "validation", "test"];
    var TRAINING_COMPATIBLE_MEDIA_LICENSES = ["CC0-1.0", "CC-BY-4.0", "CC-BY-SA-4.0"];
    var ANNOTATION_LICENSES = ["", "CC-BY-4.0", "CC-BY-SA-4.0", "CC0-1.0"];

    function clone(value) {
      if (value == null || typeof value !== "object") return value;
      if (Array.isArray(value)) return value.map(clone);
      var copy = {};
      Object.keys(value).forEach(function (key) { copy[key] = clone(value[key]); });
      return copy;
    }

    function text(value) { return value == null ? "" : String(value).trim(); }
    function choice(value, allowed, fallback) { return allowed.indexOf(value) >= 0 ? value : fallback; }
    function nullableText(value) { var result = text(value); return result || null; }
    function nowIso(options) {
      var value = options && options.now;
      if (typeof value === "function") value = value();
      if (value instanceof Date) return value.toISOString();
      return typeof value === "string" && value ? value : new Date().toISOString();
    }

    function hash32(value) {
      var hash = 2166136261;
      var input = String(value || "");
      for (var index = 0; index < input.length; index += 1) {
        hash ^= input.charCodeAt(index);
        hash = Math.imul(hash, 16777619);
      }
      return hash >>> 0;
    }

    function splitForMatch(unitKey) {
      var key = text(unitKey);
      if (!key) return null;
      var bucket = hash32(key) % 100;
      return bucket < 80 ? "train" : bucket < 90 ? "validation" : "test";
    }

    function normalizeSourceRecord(input, options) {
      input = input && typeof input === "object" && !Array.isArray(input) ? input : {};
      options = options || {};
      var media = input.media && typeof input.media === "object" && !Array.isArray(input.media) ? input.media : {};
      var consent = input.consent && typeof input.consent === "object" && !Array.isArray(input.consent) ? input.consent : {};
      var split = input.split && typeof input.split === "object" && !Array.isArray(input.split) ? input.split : {};
      var videoKey = text(options.videoKey != null ? options.videoKey : input.videoKey);
      var unitKey = text(split.unitKey) || videoKey;
      var createdAt = text(input.createdAt) || nowIso(options);
      var record = {
        schema: SOURCE_SCHEMA,
        videoKey: videoKey,
        media: {
          owner: text(media.owner),
          rightsBasis: choice(media.rightsBasis, RIGHTS_BASES, "unknown"),
          rightsStatus: choice(media.rightsStatus, RIGHTS_STATUSES, "not-cleared"),
          license: nullableText(media.license),
          licenseUrl: nullableText(media.licenseUrl),
          mediaIncluded: media.mediaIncluded === true,
          captureMethod: choice(media.captureMethod, CAPTURE_METHODS, "unknown"),
          recordedAt: nullableText(media.recordedAt)
        },
        contributor: text(input.contributor),
        consent: {
          status: choice(consent.status, CONSENT_STATUSES, "unknown"),
          evidenceReference: nullableText(consent.evidenceReference)
        },
        annotationLicense: choice(input.annotationLicense, ANNOTATION_LICENSES, ""),
        intendedShareability: choice(input.intendedShareability, SHAREABILITY, "not-determined"),
        split: {
          strategy: SPLIT_STRATEGY,
          unitKey: unitKey,
          assignment: splitForMatch(unitKey)
        },
        createdAt: createdAt,
        updatedAt: text(input.updatedAt) || createdAt
      };

      // Public URLs without an affirmative rights basis are reference-only.
      // Normalization can only make this class more conservative, never clear it.
      if (record.media.rightsBasis === "public-url-reference" || record.media.captureMethod === "public-url-reference") {
        record.media.rightsBasis = "public-url-reference";
        record.media.captureMethod = "public-url-reference";
        record.media.rightsStatus = "not-cleared";
        record.media.mediaIncluded = false;
        record.intendedShareability = "reference-only";
      }
      return record;
    }

    function isIsoDateOrTime(value) {
      if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?Z)?$/.test(value)) return false;
      return !Number.isNaN(Date.parse(value.length === 10 ? value + "T00:00:00Z" : value));
    }

    function isWebUrl(value) {
      return typeof value === "string" && /^https:\/\/[^\s]+$/i.test(value);
    }

    function validateSourceRecord(input, options) {
      options = options || {};
      var record = normalizeSourceRecord(input, { videoKey: input && input.videoKey, now: input && input.createdAt || options.now });
      var errors = [];
      var isObject = input && typeof input === "object" && !Array.isArray(input);
      var rawMedia = isObject && input.media && typeof input.media === "object" && !Array.isArray(input.media) ? input.media : null;
      var rawConsent = isObject && input.consent && typeof input.consent === "object" && !Array.isArray(input.consent) ? input.consent : null;
      var rawSplit = isObject && input.split && typeof input.split === "object" && !Array.isArray(input.split) ? input.split : null;
      function has(object, key) { return Boolean(object && Object.prototype.hasOwnProperty.call(object, key)); }
      if (!isObject) errors.push("source record must be an object");
      if (!isObject || input.schema !== SOURCE_SCHEMA) errors.push("schema must be " + SOURCE_SCHEMA);
      if (!record.videoKey) errors.push("videoKey is required");
      if (options.videoKey != null && record.videoKey !== String(options.videoKey)) errors.push("videoKey does not match the active video");
      ["owner", "rightsBasis", "rightsStatus", "license", "licenseUrl", "mediaIncluded", "captureMethod", "recordedAt"].forEach(function (key) {
        if (!has(rawMedia, key)) errors.push("media." + key + " is required");
      });
      if (rawMedia && RIGHTS_BASES.indexOf(rawMedia.rightsBasis) < 0) errors.push("media.rightsBasis is invalid");
      if (rawMedia && RIGHTS_STATUSES.indexOf(rawMedia.rightsStatus) < 0) errors.push("media.rightsStatus is invalid");
      if (rawMedia && CAPTURE_METHODS.indexOf(rawMedia.captureMethod) < 0) errors.push("media.captureMethod is invalid");
      if (rawMedia && typeof rawMedia.mediaIncluded !== "boolean") errors.push("media.mediaIncluded must be boolean");
      if (!record.media.owner) errors.push("media.owner is required");
      if (record.media.recordedAt && !isIsoDateOrTime(record.media.recordedAt)) errors.push("media.recordedAt must be an ISO date or UTC timestamp");
      if (record.media.licenseUrl && !isWebUrl(record.media.licenseUrl)) errors.push("media.licenseUrl must be an https URL");
      if (!has(input, "contributor") || !record.contributor) errors.push("contributor is required");
      ["status", "evidenceReference"].forEach(function (key) { if (!has(rawConsent, key)) errors.push("consent." + key + " is required"); });
      if (rawConsent && CONSENT_STATUSES.indexOf(rawConsent.status) < 0) errors.push("consent.status is invalid");
      if (!has(input, "annotationLicense") || !record.annotationLicense) errors.push("annotationLicense is required");
      if (!has(input, "intendedShareability") || SHAREABILITY.indexOf(input.intendedShareability) < 0) errors.push("intendedShareability is invalid");
      ["strategy", "unitKey", "assignment"].forEach(function (key) { if (!has(rawSplit, key)) errors.push("split." + key + " is required"); });
      if (!record.split.unitKey) errors.push("split.unitKey is required");
      if (rawSplit && rawSplit.strategy !== SPLIT_STRATEGY) errors.push("split strategy is invalid");
      if (rawSplit && rawSplit.assignment !== splitForMatch(record.split.unitKey)) errors.push("split assignment is not deterministic");
      if (SPLITS.indexOf(record.split.assignment) < 0) errors.push("split assignment is required");
      if (!has(input, "createdAt") || !isIsoDateOrTime(input.createdAt)) errors.push("createdAt must be an ISO UTC timestamp");
      if (!has(input, "updatedAt") || !isIsoDateOrTime(input.updatedAt)) errors.push("updatedAt must be an ISO UTC timestamp");
      if (record.media.rightsStatus === "cleared") {
        if (["owner-recorded", "explicit-license", "contributor-grant"].indexOf(record.media.rightsBasis) < 0) errors.push("cleared media needs an affirmative rights basis");
        if (record.media.captureMethod === "self-recorded" && !record.media.recordedAt) errors.push("self-recorded media needs recordedAt");
        if (record.media.rightsBasis === "explicit-license" && (!record.media.license || !record.media.licenseUrl)) errors.push("explicit-license media needs license and licenseUrl");
        if (record.media.rightsBasis === "contributor-grant" && !record.media.license) errors.push("contributor-grant media needs a recorded license or release reference");
      }
      if (record.consent.status === "obtained" && !record.consent.evidenceReference) errors.push("obtained consent needs an evidence reference");
      if (record.consent.status === "not-required" && record.media.captureMethod !== "synthetic") errors.push("consent may be not-required only for synthetic media");
      return { valid: errors.length === 0, errors: errors, record: record };
    }

    function sourceGate(input, options) {
      var validated = validateSourceRecord(input, options);
      var record = validated.record;
      var reasons = validated.errors.slice();
      if (record.media.rightsStatus !== "cleared") reasons.push("media rights are not cleared");
      if (!record.media.mediaIncluded) reasons.push("media is not included");
      if (record.intendedShareability !== "shareable") reasons.push("source is not intended to be shareable");
      if (["obtained", "not-required"].indexOf(record.consent.status) < 0) reasons.push("identifiable-player consent is not resolved");
      if (record.media.captureMethod !== "synthetic" && record.consent.status !== "obtained") reasons.push("non-synthetic media needs obtained consent");
      if (!record.annotationLicense) reasons.push("annotation license is missing");
      if (record.media.rightsBasis === "explicit-license" && TRAINING_COMPATIBLE_MEDIA_LICENSES.indexOf(record.media.license) < 0) reasons.push("media license is not recorded as training-compatible");
      if (record.media.rightsBasis === "public-url-reference" || record.media.captureMethod === "public-url-reference") reasons.push("public URL references are evaluation-only");
      reasons = reasons.filter(function (reason, index) { return reasons.indexOf(reason) === index; });
      return {
        shareable: reasons.length === 0,
        trainingSourceEligible: reasons.length === 0,
        trainingAuthorized: false,
        reasons: reasons,
        record: record
      };
    }

    function createLabelPackage(source, labels, options) {
      options = options || {};
      var normalized = normalizeSourceRecord(source, { videoKey: source && source.videoKey, now: source && source.createdAt || options.now });
      return {
        schema: PACKAGE_SCHEMA,
        exportedAt: nowIso(options),
        source: normalized,
        labels: Array.isArray(labels) ? clone(labels) : []
      };
    }

    function parseLabelPackage(value, options) {
      options = options || {};
      var document = value;
      if (typeof value === "string") {
        try { document = JSON.parse(value); } catch (_) { return { ok: false, error: "Dataset JSON is not valid JSON." }; }
      }
      if (!document || typeof document !== "object" || Array.isArray(document) || document.schema !== PACKAGE_SCHEMA) {
        return { ok: false, error: "Unrecognized dataset JSON schema." };
      }
      if (!Array.isArray(document.labels)) return { ok: false, error: "Dataset JSON labels must be an array." };
      var validated = validateSourceRecord(document.source, { videoKey: options.videoKey });
      if (!validated.valid) return { ok: false, error: "Invalid source record: " + validated.errors.join("; "), errors: validated.errors };
      return { ok: true, source: validated.record, labels: clone(document.labels), exportedAt: text(document.exportedAt) || null };
    }

    root.BVProvenance = Object.freeze({
      SOURCE_SCHEMA: SOURCE_SCHEMA,
      PACKAGE_SCHEMA: PACKAGE_SCHEMA,
      SPLIT_STRATEGY: SPLIT_STRATEGY,
      RIGHTS_BASES: RIGHTS_BASES.slice(),
      RIGHTS_STATUSES: RIGHTS_STATUSES.slice(),
      CAPTURE_METHODS: CAPTURE_METHODS.slice(),
      CONSENT_STATUSES: CONSENT_STATUSES.slice(),
      SHAREABILITY: SHAREABILITY.slice(),
      ANNOTATION_LICENSES: ANNOTATION_LICENSES.slice(),
      splitForMatch: splitForMatch,
      normalizeSourceRecord: normalizeSourceRecord,
      validateSourceRecord: validateSourceRecord,
      sourceGate: sourceGate,
      createLabelPackage: createLabelPackage,
      parseLabelPackage: parseLabelPackage
    });
  })(typeof globalThis !== "undefined" ? globalThis : window);

/* src/rally-labeler.js */
  /*
   * Pure developer rally-review model. The content widget consumes this module,
   * but it deliberately owns no DOM, storage, player, or media APIs.
   */
  (function (root, factory) {
    var api = factory();
    if (typeof module === "object" && module.exports) module.exports = api;
    root.BVRallyLabeler = api;
  })(typeof globalThis !== "undefined" ? globalThis : this, function () {
    "use strict";

    var SCHEMA = "badminton-vision.rally-review";
    var VERSION = 1;
    var MIN_INTERVAL_SECONDS = 0.001;
    var ACTIONS = ["unresolved", "approve", "correction", "addition", "removal"];
    var CONTROL_STATES = ["unresolved", "confirmed", "rejected"];
    var CONTROL_KINDS = ["empty-set", "inactive"];
    // A full match needs enough scale to distinguish contacts under a second apart.
    var MAX_ZOOM = 1024;

    function clone(value) {
      if (value == null || typeof value !== "object") return value;
      if (Array.isArray(value)) return value.map(clone);
      var result = {};
      Object.keys(value).forEach(function (key) { result[key] = clone(value[key]); });
      return result;
    }

    function roundSeconds(value) {
      var number = Number(value);
      if (!Number.isFinite(number)) return null;
      var rounded = Math.round(number * 1000) / 1000;
      return Math.abs(rounded) < .0005 ? 0 : rounded;
    }

    function parseSeconds(value) {
      if (typeof value === "number") return roundSeconds(value);
      if (typeof value !== "string" || !value.trim()) return null;
      var text = value.trim();
      if (/^-?\d+(?:\.\d+)?$/.test(text)) return roundSeconds(Number(text));
      var parts = text.split(":");
      if (parts.length < 2 || parts.length > 3 || parts.some(function (part) { return !/^\d+(?:\.\d+)?$/.test(part); })) return null;
      var seconds = Number(parts.pop());
      var minutes = Number(parts.pop());
      var hours = parts.length ? Number(parts.pop()) : 0;
      if (minutes >= 60 || seconds >= 60) return null;
      return roundSeconds(hours * 3600 + minutes * 60 + seconds);
    }

    function formatSeconds(value) {
      var seconds = roundSeconds(value);
      if (seconds == null) return "";
      var hours = Math.floor(seconds / 3600);
      var minutes = Math.floor((seconds - hours * 3600) / 60);
      var remainder = seconds - hours * 3600 - minutes * 60;
      var body = String(minutes).padStart(hours ? 2 : 1, "0") + ":" + remainder.toFixed(3).padStart(6, "0");
      return hours ? String(hours) + ":" + body : body;
    }

    function requiredText(value, field) {
      var result = String(value == null ? "" : value).trim();
      if (!result) throw new TypeError(field + " is required");
      return result;
    }

    function optionalText(value) { return String(value == null ? "" : value).trim(); }

    function clearEvidence(item) {
      item.comment = "";
      item.verifier = "";
      item.verifiedAt = "";
    }

    function evidenceMatches(item, fields) {
      return fields && Object.prototype.hasOwnProperty.call(fields, "comment") &&
        Object.prototype.hasOwnProperty.call(fields, "verifier") &&
        Object.prototype.hasOwnProperty.call(fields, "verifiedAt") &&
        optionalText(fields.comment) === optionalText(item.comment) &&
        optionalText(fields.verifier) === optionalText(item.verifier) &&
        optionalText(fields.verifiedAt) === optionalText(item.verifiedAt);
    }

    function normalizedDate(value) {
      var text = optionalText(value);
      if (!text) return "";
      var match = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{3}))?Z)?$/.exec(text);
      var year = match && Number(match[1]);
      var month = match && Number(match[2]);
      var day = match && Number(match[3]);
      var daysInMonth = year && month >= 1 && month <= 12
        ? [31, year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1]
        : 0;
      var validTime = match && (!match[4] || (Number(match[4]) < 24 && Number(match[5]) < 60 && Number(match[6]) < 60));
      if (!match || day < 1 || day > daysInMonth || !validTime) {
        throw new TypeError("verifiedAt must be an ISO date or UTC timestamp");
      }
      return text;
    }

    function normalizeBounds(startValue, endValue, field) {
      var startSec = parseSeconds(startValue);
      var endSec = parseSeconds(endValue);
      if (startSec == null || endSec == null) throw new TypeError(field + " needs finite start/end seconds");
      if (startSec < 0) throw new RangeError(field + " start must be non-negative");
      if (endSec - startSec < MIN_INTERVAL_SECONDS - 1e-12) throw new RangeError(field + " must satisfy start < end");
      return { startSec: startSec, endSec: endSec };
    }

    function nestedBounds(raw, prefix) {
      var nested = raw && raw[prefix];
      if (nested && typeof nested === "object") {
        var nestedStart = nested.startSec != null ? nested.startSec : nested.start;
        var nestedEnd = nested.endSec != null ? nested.endSec : nested.end;
        if (nestedStart != null || nestedEnd != null) return normalizeBounds(nestedStart, nestedEnd, prefix);
      }
      var capitalized = prefix.charAt(0).toUpperCase() + prefix.slice(1);
      var start = raw && (raw[prefix + "StartSec"] != null ? raw[prefix + "StartSec"] : raw[prefix + "Start"]);
      var end = raw && (raw[prefix + "EndSec"] != null ? raw[prefix + "EndSec"] : raw[prefix + "End"]);
      if (start == null && raw && prefix === "original") start = raw.startSec != null ? raw.startSec : raw.start;
      if (end == null && raw && prefix === "original") end = raw.endSec != null ? raw.endSec : raw.end;
      if (start == null && raw) start = raw[capitalized + "StartSec"];
      if (end == null && raw) end = raw[capitalized + "EndSec"];
      if (start == null && end == null) return null;
      return normalizeBounds(start, end, prefix);
    }

    function normalizeAction(value, original) {
      var action = optionalText(value || "unresolved").toLowerCase();
      var aliases = { approved: "approve", corrected: "correction", add: "addition", added: "addition", remove: "removal", removed: "removal" };
      action = aliases[action] || action;
      if (ACTIONS.indexOf(action) < 0) throw new TypeError("unknown interval action: " + action);
      if (!original && action === "unresolved") return "addition";
      return action;
    }

    function normalizeInterval(raw, index, sourceId) {
      raw = raw || {};
      var id = optionalText(raw.id != null ? raw.id : raw.intervalId != null ? raw.intervalId : raw.rallyId);
      if (!id) id = sourceId + ":rally-" + String(index + 1).padStart(3, "0");
      var original = nestedBounds(raw, "original");
      var provisionalAction = raw.action != null ? raw.action : raw.status;
      if (!original && provisionalAction == null && (raw.start != null || raw.startSec != null)) {
        original = normalizeBounds(raw.startSec != null ? raw.startSec : raw.start, raw.endSec != null ? raw.endSec : raw.end, "original");
      }
      var action = normalizeAction(provisionalAction, original);
      var corrected = nestedBounds(raw, "corrected");
      if (!corrected && action === "addition") {
        var additionStart = raw.startSec != null ? raw.startSec : raw.start;
        var additionEnd = raw.endSec != null ? raw.endSec : raw.end;
        if (additionStart != null || additionEnd != null) corrected = normalizeBounds(additionStart, additionEnd, "corrected");
      }
      if (!corrected && action === "approve" && original) corrected = clone(original);
      if (!corrected && (action === "correction" || action === "removal")) corrected = original ? clone(original) : null;
      if (!original && !corrected) throw new TypeError("interval " + id + " has no original or corrected seconds");
      if (action === "addition" && original) throw new TypeError("addition " + id + " must not have original proposed seconds");
      if (!original && action !== "addition" && action !== "removal") throw new TypeError("interval " + id + " needs original proposed seconds");
      if (action !== "removal" && !corrected && action !== "unresolved") throw new TypeError("interval " + id + " needs corrected seconds");
      return {
        id: id,
        sourceId: sourceId,
        original: original,
        corrected: corrected,
        action: action,
        comment: optionalText(raw.comment != null ? raw.comment : raw.reason),
        verifier: optionalText(raw.verifier),
        verifiedAt: normalizedDate(raw.verifiedAt != null ? raw.verifiedAt : raw.date)
      };
    }

    function normalizeControl(raw, index, sourceId) {
      raw = raw || {};
      var kind = optionalText(raw.kind || raw.type).toLowerCase();
      var kindAliases = { empty: "empty-set", "empty_set": "empty-set", "rally-inactive": "inactive" };
      kind = kindAliases[kind] || kind;
      if (CONTROL_KINDS.indexOf(kind) < 0) throw new TypeError("unknown control kind: " + kind);
      var id = optionalText(raw.id) || sourceId + ":control-" + kind + "-" + (index + 1);
      var state = optionalText(raw.state || "unresolved").toLowerCase();
      var stateAliases = { yes: "confirmed", no: "rejected", true: "confirmed", false: "rejected", "not-applicable": "rejected" };
      state = stateAliases[state] || state;
      if (CONTROL_STATES.indexOf(state) < 0) throw new TypeError("unknown control state: " + state);
      return {
        id: id,
        sourceId: sourceId,
        kind: kind,
        label: optionalText(raw.label) || (kind === "empty-set" ? "Expected no rally · fixed-camera badminton" : "Expected non-badminton content · basketball"),
        state: state,
        comment: optionalText(raw.comment != null ? raw.comment : raw.reason),
        verifier: optionalText(raw.verifier),
        verifiedAt: normalizedDate(raw.verifiedAt != null ? raw.verifiedAt : raw.date)
      };
    }

    function intervalTime(interval) {
      var bounds = interval && (interval.corrected || interval.original);
      return bounds ? bounds.startSec : Infinity;
    }

    function sourceFromInput(input) {
      var raw = input && input.source;
      if (typeof raw === "string") raw = { id: raw };
      raw = raw && typeof raw === "object" ? raw : {};
      var id = requiredText(raw.id != null ? raw.id : input && input.sourceId, "source.id");
      var videoKey = optionalText(raw.videoKey != null ? raw.videoKey : input && input.videoKey);
      var videoUrl = optionalText(raw.videoUrl != null ? raw.videoUrl : raw.url != null ? raw.url : input && (input.videoUrl || input.url));
      return {
        id: id,
        label: optionalText(raw.label != null ? raw.label : raw.name) || id,
        videoKey: videoKey,
        videoUrl: videoUrl,
        rawWindow: raw.reviewWindow || input && (input.reviewWindow || input.window)
      };
    }

    function canonicalVideoIdentity(value) {
      var text = optionalText(value);
      var parsed = null;
      try {
        if (typeof URL !== "function") throw new Error("URL is unavailable");
        parsed = new URL(text);
      } catch (_) {
        throw new TypeError("source.videoUrl must be an absolute HTTP(S) URL");
      }
      if (!/^https?:$/.test(parsed.protocol)) throw new TypeError("source.videoUrl must be an absolute HTTP(S) URL");
      var host = parsed.hostname.toLowerCase().replace(/^www\./, "");
      var id = null;
      if (host === "youtube.com" || host === "m.youtube.com" || host === "youtu.be") {
        if (host === "youtu.be") id = parsed.pathname.split("/").filter(Boolean)[0] || null;
        if (host !== "youtu.be" && parsed.pathname.startsWith("/live/")) id = parsed.pathname.split("/")[2];
        try { id = id || parsed.searchParams.get("v"); } catch (_) {}
        if (!id) {
          var pathMatch = parsed.pathname.match(/^\/(?:shorts|embed)\/([^/]+)/);
          if (pathMatch) id = pathMatch[1];
        }
      }
      if (id) {
        try { id = decodeURIComponent(id); } catch (_) {}
        return "youtube:" + id;
      }
      var query = [];
      try { parsed.searchParams.forEach(function (valuePart, key) { query.push([key, valuePart]); }); } catch (_) {}
      query.sort(function (a, b) { return a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]); });
      var search = query.map(function (pair) { return encodeURIComponent(pair[0]) + "=" + encodeURIComponent(pair[1]); }).join("&");
      return "url:" + parsed.origin + parsed.pathname + (search ? "?" + search : "");
    }

    function inferredWindow(rawWindow, intervals, fallbackEnd) {
      if (rawWindow != null) {
        if (!rawWindow || typeof rawWindow !== "object" || Array.isArray(rawWindow)) throw new TypeError("source.reviewWindow must be an object");
        var declaredStart = parseSeconds(rawWindow.startSec != null ? rawWindow.startSec : rawWindow.start);
        var declaredEnd = parseSeconds(rawWindow.endSec != null ? rawWindow.endSec : rawWindow.end);
        return normalizeBounds(declaredStart, declaredEnd, "source.reviewWindow");
      }
      rawWindow = {};
      var start = parseSeconds(rawWindow.startSec != null ? rawWindow.startSec : rawWindow.start);
      var end = parseSeconds(rawWindow.endSec != null ? rawWindow.endSec : rawWindow.end);
      var bounds = intervals.map(function (interval) { return interval.corrected || interval.original; }).filter(Boolean);
      if (start == null) start = bounds.length ? Math.min.apply(Math, bounds.map(function (value) { return value.startSec; })) : 0;
      if (end == null) end = bounds.length ? Math.max.apply(Math, bounds.map(function (value) { return value.endSec; })) : parseSeconds(fallbackEnd);
      if (end == null || end <= start) end = roundSeconds(start + 60);
      return normalizeBounds(start, end, "source.reviewWindow");
    }

    function normalizeDocument(input, options) {
      options = options || {};
      if (!input || typeof input !== "object" || Array.isArray(input)) throw new TypeError("rally review must be a JSON object");
      if (input.schema != null && input.schema !== SCHEMA) throw new TypeError("unsupported rally review schema");
      if (input.version != null && Number(input.version) !== VERSION) throw new TypeError("unsupported rally review version");
      var source = sourceFromInput(input);
      var rows = Array.isArray(input.intervals) ? input.intervals : Array.isArray(input.rallies) ? input.rallies : [];
      var intervals = rows.map(function (row, index) { return normalizeInterval(row, index, source.id); });
      var seen = Object.create(null);
      intervals.forEach(function (interval) {
        if (seen[interval.id]) throw new TypeError("duplicate interval id: " + interval.id);
        seen[interval.id] = true;
      });
      intervals.sort(function (a, b) { return intervalTime(a) - intervalTime(b) || a.id.localeCompare(b.id); });
      var controls = (Array.isArray(input.controls) ? input.controls : []).map(function (control, index) { return normalizeControl(control, index, source.id); });
      controls.forEach(function (control) {
        if (seen[control.id]) throw new TypeError("duplicate item id: " + control.id);
        seen[control.id] = true;
      });
      controls.sort(function (a, b) { return a.id.localeCompare(b.id); });
      var reviewWindow = inferredWindow(source.rawWindow, intervals, options.fallbackEndSec);
      intervals.forEach(function (interval) {
        [interval.original, interval.corrected].filter(Boolean).forEach(function (bounds) {
          if (bounds.startSec < reviewWindow.startSec || bounds.endSec > reviewWindow.endSec) {
            throw new RangeError("interval " + interval.id + " falls outside the review window");
          }
        });
      });
      var expectedVideoKey = optionalText(options.videoKey);
      if (expectedVideoKey && source.videoKey && source.videoKey !== expectedVideoKey) throw new TypeError("import source belongs to a different video");
      if (!source.videoKey && source.videoUrl) {
        var sourceVideoIdentity = canonicalVideoIdentity(source.videoUrl);
        var expectedVideoIdentity = expectedVideoKey || (options.videoUrl ? canonicalVideoIdentity(options.videoUrl) : "");
        if (expectedVideoIdentity && sourceVideoIdentity !== expectedVideoIdentity) throw new TypeError("import source belongs to a different video");
        source.videoKey = expectedVideoKey || sourceVideoIdentity;
      }
      if (!source.videoKey && expectedVideoKey) source.videoKey = expectedVideoKey;
      if (!source.videoUrl && options.videoUrl) source.videoUrl = optionalText(options.videoUrl);
      return {
        schema: SCHEMA,
        version: VERSION,
        source: {
          id: source.id,
          label: source.label,
          videoKey: source.videoKey,
          videoUrl: source.videoUrl,
          reviewWindow: reviewWindow
        },
        intervals: intervals,
        controls: controls
      };
    }

    function createDocument(options) {
      options = options || {};
      var sourceId = requiredText(options.sourceId || options.videoKey, "sourceId");
      var windowStart = parseSeconds(options.startSec);
      var windowEnd = parseSeconds(options.endSec);
      if (windowStart == null) windowStart = 0;
      if (windowEnd == null || windowEnd <= windowStart) windowEnd = roundSeconds(windowStart + 60);
      return normalizeDocument({
        source: {
          id: sourceId,
          label: options.label || sourceId,
          videoKey: options.videoKey || "",
          videoUrl: options.videoUrl || "",
          reviewWindow: { startSec: windowStart, endSec: windowEnd }
        },
        intervals: [],
        controls: options.controls || []
      });
    }

    function effectiveBounds(interval) {
      if (!interval || interval.action === "removal") return null;
      return clone(interval.corrected || interval.original);
    }

    function replaceInterval(document, id, mutate) {
      var next = clone(document);
      var index = next.intervals.findIndex(function (interval) { return interval.id === String(id); });
      if (index < 0) throw new TypeError("unknown interval id: " + id);
      var changed = mutate(clone(next.intervals[index]));
      next.intervals[index] = changed;
      return normalizeDocument(next);
    }

    function editableInterval(document, id) {
      var interval = document.intervals.find(function (item) { return item.id === String(id); });
      if (!interval) throw new TypeError("unknown interval id: " + id);
      if (interval.action === "removal") throw new TypeError("removed interval must be restored before editing");
      return interval;
    }

    function setBounds(document, id, bounds, action) {
      editableInterval(document, id);
      var windowBounds = document.source.reviewWindow;
      var normalized = normalizeBounds(bounds.startSec, bounds.endSec, "interval");
      if (normalized.startSec < windowBounds.startSec || normalized.endSec > windowBounds.endSec) throw new RangeError("interval falls outside the review window");
      return replaceInterval(document, id, function (interval) {
        var previous = interval.corrected || interval.original;
        var boundsChanged = !previous || previous.startSec !== normalized.startSec || previous.endSec !== normalized.endSec;
        var nextAction = boundsChanged ? action || (interval.original ? "correction" : "addition") : interval.action;
        interval.corrected = normalized;
        interval.action = nextAction;
        // A prior approval/addition comment is not evidence for newly changed
        // seconds. Editing either edge reopens the evidence fields explicitly.
        if (boundsChanged) {
          interval.comment = "";
          interval.verifier = "";
          interval.verifiedAt = "";
        }
        return interval;
      });
    }

    function clamp(value, minimum, maximum) { return Math.min(maximum, Math.max(minimum, value)); }

    function resizeInterval(document, id, edge, nextSeconds) {
      var interval = document.intervals.find(function (item) { return item.id === String(id); });
      if (!interval) throw new TypeError("unknown interval id: " + id);
      var current = effectiveBounds(interval) || interval.corrected || interval.original;
      var windowBounds = document.source.reviewWindow;
      var value = roundSeconds(nextSeconds);
      if (value == null) throw new TypeError("edge seconds must be finite");
      var next = clone(current);
      if (edge === "start") next.startSec = roundSeconds(clamp(value, windowBounds.startSec, next.endSec - MIN_INTERVAL_SECONDS));
      else if (edge === "end") next.endSec = roundSeconds(clamp(value, next.startSec + MIN_INTERVAL_SECONDS, windowBounds.endSec));
      else throw new TypeError("edge must be start or end");
      return setBounds(document, id, next, interval.original ? "correction" : "addition");
    }

    function moveInterval(document, id, deltaSeconds) {
      var interval = document.intervals.find(function (item) { return item.id === String(id); });
      if (!interval) throw new TypeError("unknown interval id: " + id);
      var current = effectiveBounds(interval) || interval.corrected || interval.original;
      var windowBounds = document.source.reviewWindow;
      var duration = current.endSec - current.startSec;
      var start = clamp(roundSeconds(current.startSec + Number(deltaSeconds || 0)), windowBounds.startSec, windowBounds.endSec - duration);
      return setBounds(document, id, { startSec: start, endSec: roundSeconds(start + duration) }, interval.original ? "correction" : "addition");
    }

    function nextAdditionId(document) {
      var prefix = document.source.id + ":addition-";
      var used = Object.create(null);
      document.intervals.forEach(function (interval) { used[interval.id] = true; });
      var index = 1;
      while (used[prefix + String(index).padStart(3, "0")]) index += 1;
      return prefix + String(index).padStart(3, "0");
    }

    function addInterval(document, startValue, endValue, fields) {
      fields = fields || {};
      var bounds = normalizeBounds(startValue, endValue, "addition");
      var windowBounds = document.source.reviewWindow;
      if (bounds.startSec < windowBounds.startSec || bounds.endSec > windowBounds.endSec) throw new RangeError("addition falls outside the review window");
      var next = clone(document);
      next.intervals.push({
        id: optionalText(fields.id) || nextAdditionId(next),
        sourceId: next.source.id,
        original: null,
        corrected: bounds,
        action: "addition",
        comment: optionalText(fields.comment),
        verifier: optionalText(fields.verifier),
        verifiedAt: normalizedDate(fields.verifiedAt)
      });
      return normalizeDocument(next);
    }

    function removeInterval(document, id, fields) {
      fields = fields || {};
      if (!optionalText(fields.comment)) throw new TypeError("comment is required before removing a false positive");
      var existing = document.intervals.find(function (item) { return item.id === String(id); });
      if (!existing) throw new TypeError("unknown interval id: " + id);
      return replaceInterval(document, id, function (interval) {
        var previousAction = interval.action;
        interval.corrected = interval.corrected || interval.original;
        interval.action = "removal";
        // Removals keep explicit comment/verifier/date so a false-positive reason
        // remains available for later analysis. Empty field bags still clear prior
        // approval evidence so a bare remove cannot silently reuse it. An already
        // removed tombstone can receive evidence updates without restoration.
        if (previousAction !== "removal") clearEvidence(interval);
        if (fields.comment != null) interval.comment = optionalText(fields.comment);
        if (fields.verifier != null) interval.verifier = optionalText(fields.verifier);
        if (fields.verifiedAt != null) interval.verifiedAt = normalizedDate(fields.verifiedAt);
        return interval;
      });
    }

    function restoreInterval(document, id) {
      return replaceInterval(document, id, function (interval) {
        interval.action = interval.original ? "unresolved" : "addition";
        clearEvidence(interval);
        return interval;
      });
    }

    function removeControl(document, id) {
      if (!document.controls.some(function (control) { return control.id === String(id); })) throw new TypeError("unknown control id: " + id);
      var next = clone(document);
      next.controls = next.controls.filter(function (control) { return control.id !== String(id); });
      return normalizeDocument(next);
    }

    function reviewInterval(document, id, fields) {
      fields = fields || {};
      editableInterval(document, id);
      return replaceInterval(document, id, function (interval) {
        var action = normalizeAction(fields.action || interval.action, interval.original);
        if ((action === "correction" || action === "removal") && !optionalText(fields.comment)) {
          throw new TypeError("comment is required before saving a " + (action === "correction" ? "correction" : "false-positive removal"));
        }
        if (action === "approve") {
          if (!interval.original) throw new TypeError("an added interval cannot be approved as an original proposal");
          interval.corrected = clone(interval.original);
        } else if (action === "correction") {
          if (!interval.original) throw new TypeError("an added interval uses the addition action");
          interval.corrected = interval.corrected || clone(interval.original);
        } else if (action === "addition") {
          if (interval.original) throw new TypeError("a proposed interval cannot use the addition action");
        } else if (action === "removal") {
          interval.corrected = interval.corrected || interval.original;
        }
        var sameAction = interval.action === action;
        if (!sameAction) clearEvidence(interval);
        interval.action = action;
        // Explicit form commits always write through. Callers that need a clean
        // slate omit fields or pass empty strings after an action change.
        if (fields.comment != null) interval.comment = optionalText(fields.comment);
        if (fields.verifier != null) interval.verifier = optionalText(fields.verifier);
        if (fields.verifiedAt != null) interval.verifiedAt = normalizedDate(fields.verifiedAt);
        return interval;
      });
    }

    function addControl(document, kind, fields) {
      fields = fields || {};
      var next = clone(document);
      var base = next.source.id + ":control-" + kind;
      var id = optionalText(fields.id) || base;
      var suffix = 2;
      while (next.controls.some(function (control) { return control.id === id; })) id = base + "-" + suffix++;
      next.controls.push({ id: id, kind: kind, label: fields.label, state: "unresolved" });
      return normalizeDocument(next);
    }

    function reviewControl(document, id, fields) {
      fields = fields || {};
      var next = clone(document);
      var index = next.controls.findIndex(function (control) { return control.id === String(id); });
      if (index < 0) throw new TypeError("unknown control id: " + id);
      var control = next.controls[index];
      var previousState = control.state;
      if (fields.state != null) control.state = fields.state;
      var sameState = previousState === control.state;
      var staleEvidence = !sameState && evidenceMatches(control, fields);
      if (!sameState) clearEvidence(control);
      if (!staleEvidence) {
        if (fields.comment != null) control.comment = fields.comment;
        if (fields.verifier != null) control.verifier = fields.verifier;
        if (fields.verifiedAt != null) control.verifiedAt = fields.verifiedAt;
      }
      return normalizeDocument(next);
    }

    function missingMetadataFields(item) {
      var missing = [];
      var action = item && item.action;
      // Approval records may intentionally have no explanatory comment; the
      // reviewer/date pair still proves who made the decision and when.
      if (action !== "approve" && !optionalText(item && item.comment)) missing.push("comment");
      if (!optionalText(item && item.verifier)) missing.push("Reviewed by");
      if (!optionalText(item && item.verifiedAt)) missing.push("review date");
      return missing;
    }
    function completeMetadata(item) {
      return missingMetadataFields(item).length === 0;
    }

    function completion(document) {
      var unresolved = [];
      var contradictions = [];
      document.intervals.forEach(function (interval) {
        if (interval.action === "unresolved") unresolved.push(interval.id + ":action");
        else {
          var missing = missingMetadataFields(interval);
          if (missing.length) unresolved.push(interval.id + ":" + missing.join(", "));
        }
      });
      var active = [];
      document.intervals.forEach(function (interval) {
        var bounds = effectiveBounds(interval);
        if (bounds) active.push({ id: interval.id, startSec: bounds.startSec, endSec: bounds.endSec });
      });
      var activeCount = active.length;
      var overlaps = [];
      active.sort(function (a, b) { return a.startSec - b.startSec; });
      active.forEach(function (left, index) {
        // A containing rally can overlap several mutually disjoint later rallies.
        for (var i = index + 1; i < activeCount && active[i].startSec < left.endSec; i++) {
          overlaps.push([left, active[i]]);
        }
      });
      // A fresh empty review needs an explicit no-rally confirmation. An
      // expected non-badminton case is a different validation path and must not
      // acquire a phantom empty-set requirement merely because it has no rally
      // intervals.
      if (document.intervals.length === 0 && !document.controls.some(function (control) { return control.kind === "inactive"; })) {
        var emptySetControl = document.controls.find(function (control) { return control.kind === "empty-set"; });
        if (!emptySetControl || emptySetControl.state === "rejected") unresolved.push("empty-set:confirmation");
      }
      document.controls.forEach(function (control) {
        if (control.state === "unresolved") unresolved.push(control.id + ":state");
        else {
          var missingControl = missingMetadataFields(control);
          if (missingControl.length) unresolved.push(control.id + ":" + missingControl.join(", "));
        }
        if (control.state === "confirmed" && activeCount > 0 && (control.kind === "empty-set" || control.kind === "inactive")) {
          contradictions.push(control.id + ":active-intervals");
        }
      });
      return {
        complete: unresolved.length === 0 && contradictions.length === 0 && overlaps.length === 0,
        overlaps: overlaps,
        unresolved: unresolved,
        contradictions: contradictions,
        intervalCount: document.intervals.length,
        activeIntervalCount: activeCount,
        controlCount: document.controls.length
      };
    }

    function serialize(document) {
      return JSON.stringify(normalizeDocument(document), null, 2) + "\n";
    }

    function parse(text, options) {
      try {
        var value = typeof text === "string" ? JSON.parse(text) : text;
        return { ok: true, document: normalizeDocument(value, options) };
      } catch (error) {
        return { ok: false, error: error && error.message ? error.message : String(error) };
      }
    }

    function displayBounds(interval) {
      if (!interval) return null;
      if (interval.action === "removal") return clone(interval.corrected || interval.original);
      return effectiveBounds(interval) || clone(interval.corrected || interval.original);
    }

    // Pack intervals onto the fewest horizontal lanes that avoid time overlap.
    // Non-overlapping rallies share one lane; a second row opens only when two
    // active ranges would collide. Removals keep their original range for packing.
    function packTimelineLanes(document) {
      var laneEnds = [];
      var lanesById = Object.create(null);
      var ordered = (document && Array.isArray(document.intervals) ? document.intervals.slice() : []).map(function (interval, index) {
        return { interval: interval, index: index, bounds: displayBounds(interval) };
      }).sort(function (a, b) {
        var aStart = a.bounds ? a.bounds.startSec : Infinity;
        var bStart = b.bounds ? b.bounds.startSec : Infinity;
        if (aStart !== bStart) return aStart - bStart;
        return a.index - b.index || String(a.interval.id).localeCompare(String(b.interval.id));
      });
      ordered.forEach(function (entry) {
        var bounds = entry.bounds;
        if (!bounds) {
          lanesById[entry.interval.id] = 0;
          return;
        }
        var lane = 0;
        while (lane < laneEnds.length && laneEnds[lane] > bounds.startSec + 1e-9) lane += 1;
        if (lane === laneEnds.length) laneEnds.push(bounds.endSec);
        else laneEnds[lane] = bounds.endSec;
        lanesById[entry.interval.id] = lane;
      });
      return {
        laneCount: Math.max(1, laneEnds.length || 1),
        lanesById: lanesById
      };
    }

    function createTimelineView(document, viewportWidth, zoom, scrollLeft) {
      var windowBounds = document.source.reviewWindow;
      var width = Math.max(1, Number(viewportWidth) || 1);
      var scale = clamp(Number(zoom) || 1, 1, MAX_ZOOM);
      var contentWidth = Math.max(width, width * scale);
      var maxScroll = Math.max(0, contentWidth - width);
      return {
        startSec: windowBounds.startSec,
        endSec: windowBounds.endSec,
        durationSec: windowBounds.endSec - windowBounds.startSec,
        viewportWidth: width,
        zoom: scale,
        contentWidth: contentWidth,
        scrollLeft: clamp(Number(scrollLeft) || 0, 0, maxScroll),
        maxScroll: maxScroll,
        pixelsPerSecond: contentWidth / (windowBounds.endSec - windowBounds.startSec)
      };
    }

    function secondsToPixels(view, seconds) {
      return (Number(seconds) - view.startSec) * view.pixelsPerSecond;
    }

    function pixelsToSeconds(view, pixels) {
      return roundSeconds(view.startSec + Number(pixels) / view.pixelsPerSecond);
    }

    function zoomTimeline(document, view, nextZoom, anchorX) {
      var anchor = clamp(Number(anchorX) || 0, 0, view.viewportWidth);
      var ratio = (view.scrollLeft + anchor) / view.contentWidth;
      var next = createTimelineView(document, view.viewportWidth, nextZoom, 0);
      next.scrollLeft = clamp(ratio * next.contentWidth - anchor, 0, next.maxScroll);
      return next;
    }

    function scrollTimeline(document, view, deltaPixels) {
      return createTimelineView(document, view.viewportWidth, view.zoom, view.scrollLeft + Number(deltaPixels || 0));
    }

    function snapSeconds(value, guideSeconds, thresholdSeconds) {
      var seconds = roundSeconds(value);
      var guide = roundSeconds(guideSeconds);
      var threshold = Number(thresholdSeconds);
      if (seconds == null) return null;
      if (guide == null || !Number.isFinite(threshold) || threshold < 0) return seconds;
      return Math.abs(seconds - guide) <= threshold + 1e-12 ? guide : seconds;
    }

    function pointerEdit(document, id, mode, deltaPixels, view, options) {
      options = options || {};
      var deltaSeconds = Number(deltaPixels || 0) / view.pixelsPerSecond;
      var interval = document.intervals.find(function (item) { return item.id === String(id); });
      if (!interval) throw new TypeError("unknown interval id: " + id);
      var bounds = effectiveBounds(interval) || interval.corrected || interval.original;
      if (mode === "move") return moveInterval(document, id, deltaSeconds);
      var edgeSeconds = mode === "start"
        ? bounds.startSec + deltaSeconds
        : mode === "end"
          ? bounds.endSec + deltaSeconds
          : null;
      if (edgeSeconds == null) throw new TypeError("pointer edit mode must be move, start, or end");
      var threshold = options.snapThresholdSec;
      if (threshold == null && options.snapThresholdPx != null && view && view.pixelsPerSecond) {
        threshold = Number(options.snapThresholdPx) / view.pixelsPerSecond;
      }
      if (threshold == null) threshold = view && view.pixelsPerSecond ? 8 / view.pixelsPerSecond : 0.1;
      edgeSeconds = snapSeconds(edgeSeconds, options.snapGuideSec, threshold);
      return resizeInterval(document, id, mode, edgeSeconds);
    }

    function setEdgeFromPlayhead(document, id, edge, playheadSeconds) {
      var seconds = roundSeconds(playheadSeconds);
      if (seconds == null) throw new TypeError("playhead seconds must be finite");
      return resizeInterval(document, id, edge, seconds);
    }

    function clampPlayheadSeconds(document, seconds) {
      var value = roundSeconds(seconds);
      if (value == null) return null;
      if (!document || !document.source || !document.source.reviewWindow) return value;
      return roundSeconds(clamp(value, document.source.reviewWindow.startSec, document.source.reviewWindow.endSec));
    }

    function isEditableKeyboardTarget(target) {
      if (!target) return false;
      if (target.isContentEditable) return true;
      var tag = target.tagName ? String(target.tagName).toLowerCase() : "";
      if (tag === "textarea") return true;
      if (tag === "select") return true;
      if (tag !== "input") return false;
      var type = String(target.type || "text").toLowerCase();
      return type !== "button" && type !== "submit" && type !== "reset" && type !== "checkbox" && type !== "radio" && type !== "file" && type !== "range" && type !== "color" && type !== "image";
    }

    function latestEstimate(documentValue, view, context) {
      context = context || {};
      var unavailable = { ok: false, reason: "No completed synchronized estimate for this video." };
      if (!documentValue || !view || !context.sessionId || view.sessionId !== context.sessionId || !context.videoKey || documentValue.source.videoKey !== context.videoKey ||
        view.phase !== "result" || view.inference !== true || view.stale !== false ||
        !view.analyzer || view.analyzer === "none" || /fixture|probe/i.test(view.analyzer) ||
        (view.fallbacks || []).length || !view.result || view.result.runtimeIntegrationTest || /fixture|probe/i.test(view.result.kind || "")) return unavailable;
      // The active rally may already be the next rally. Both bounds must belong
      // to the completed record carried by this synchronized envelope alone.
      var record = view.result.rallyEnd;
      if (!record || record.status !== "completed" || record.state !== "estimated" || record.source !== "estimated" ||
        record.evidence_state !== "suggested" || !record.rally_id ||
        !Number.isFinite(record.start_media_time) || !Number.isFinite(record.end_media_time) ||
        record.start_media_time < 0 || record.start_media_time >= record.end_media_time ||
        !Number.isFinite(view.currentMediaTime) || record.end_media_time > view.currentMediaTime) return unavailable;
      var windowBounds = documentValue.source.reviewWindow;
      if (record.start_media_time < windowBounds.startSec || record.end_media_time > windowBounds.endSec) {
        return { ok: false, reason: "The completed estimate is outside this review window." };
      }
      var bounds = { startSec: roundSeconds(record.start_media_time), endSec: roundSeconds(record.end_media_time) };
      if (bounds.startSec >= bounds.endSec) return unavailable;
      var id = documentValue.source.id + ":estimate:" + encodeURIComponent(context.sessionId) + ":" + encodeURIComponent(record.rally_id);
      var rangeKey = bounds.startSec + ":" + bounds.endSec;
      var receipts = context.receipts || {};
      var duplicate = receipts[id] || receipts["range:" + rangeKey] || documentValue.intervals.some(function (item) {
        return item.id === id || item.original && item.original.startSec === bounds.startSec && item.original.endSec === bounds.endSec;
      });
      if (duplicate) return { ok: false, reason: "This estimate is already saved or was removed from review." };
      return { ok: true, id: id, rangeKey: rangeKey, bounds: bounds, reason: "Save " + formatSeconds(bounds.startSec) + "–" + formatSeconds(bounds.endSec) + " as pending review. Detector accuracy is unmeasured." };
    }

    // A conflict blocks export globally, but cannot unlink shots in a disjoint rally.
    function shotRows(doc, reviewedOnly, status) {
      if (!doc) return [];
      status = status || completion(doc);
      var conflicts = new Set(status.overlaps.flat().map(function (item) { return item.id; }));
      return doc.intervals.flatMap(function (item) {
        var bounds = effectiveBounds(item);
        if (!bounds || conflicts.has(item.id)) return [];
        if (reviewedOnly && (item.action === "unresolved" || !completeMetadata(item))) return [];
        return [{ rally_id: item.id, start_sec: bounds.startSec, end_sec: bounds.endSec }];
      });
    }

    function scoreEntries(doc, book) {
      if (!doc.source.videoKey || book?.videoKey !== doc.source.videoKey || book.review !== doc.source.id || !Array.isArray(book.entries)) return [];
      return book.entries.filter(function (entry) { return entry && typeof entry.id === "string"; });
    }

    function validPair(pair) {
      return Array.isArray(pair) && pair.length === 2 && pair.every(function (n) { return Number.isSafeInteger(n) && n >= 0; });
    }

    // Store the predecessor, never its computed score. Walk every interval, including
    // tombstones and unresolved proposals: filtering first would bridge a gap.
    function scoreRows(doc, book, rule) {
      var entries = new Map(scoreEntries(doc, book).map(function (entry) { return [entry.id, entry]; }));
      var eligible = new Set(shotRows(doc, true).map(function (row) { return row.rally_id; }));
      var previous, lastGame = 0;
      return doc.intervals.map(function (item, index) {
        var bounds = effectiveBounds(item), entry = entries.get(item.id);
        var row = { id: item.id, number: index + 1, bounds: bounds, eligible: eligible.has(item.id),
          game: null, before: null, result: null, after: null, hint: null, stale: false };
        if (entry) {
          row.stale = !row.eligible || entry.start !== bounds.startSec || entry.end !== bounds.endSec ||
            !(entry.game == null || Number.isSafeInteger(entry.game) && entry.game > 0 && entry.game >= lastGame) ||
            ![null, "A", "B", "let"].includes(entry.result) ||
            (entry.before != null && (!entry.game || !validPair(entry.before)));
          if (!row.stale) {
            row.result = entry.result;
            if (entry.from != null) {
              row.stale = !previous?.after || previous.id !== entry.from || previous.game !== entry.game || !entry.result;
              if (!row.stale) row.before = previous.after;
            } else row.before = entry.before || null;
            if (!row.stale) row.game = entry.game;
          }
        } else if (row.eligible && rule !== "blank" && previous?.after) {
          row.hint = previous.after;
          row.hintGame = previous.game;
          row.predecessor = previous.id;
        }
        if (row.before && row.result) {
          row.after = [row.before[0] + Number(row.result === "A"), row.before[1] + Number(row.result === "B")];
        }
        if (row.game) lastGame = row.game;
        previous = row;
        return row;
      });
    }

    function recordScore(doc, book, id, change, rule) {
      var rows = scoreRows(doc, book, rule);
      var row = rows.find(function (item) { return item.id === id; });
      if (!row?.eligible) throw new Error("Check this rally first.");
      var entries = scoreEntries(doc, book);
      var old = entries.find(function (entry) { return entry.id === id; });
      entries = entries.filter(function (entry) { return entry.id !== id; });
      var next = { videoKey: doc.source.videoKey, review: doc.source.id, entries: entries };
      if (change.reset) return next;
      var result = change.result === undefined ? row.result : change.result;
      if (![null, "A", "B", "let"].includes(result)) throw new Error("Choose a side or Let.");
      var entry = { id: id, start: row.bounds.startSec, end: row.bounds.endSec, result: result, game: null };
      if (change.game !== undefined) {
        if (!Number.isSafeInteger(change.game) || change.game < 1) throw new Error("Enter a game number.");
        if (change.before !== null && !validPair(change.before)) throw new Error("Enter both scores or choose Unknown.");
        entry.game = change.game;
        entry.before = change.before;
      } else if (row.stale) throw new Error("Set the score again or reset this rally’s score.");
      else if (old) {
        if (old.from && !result) return next;
        entry = Object.assign({}, old, { result: result });
      } else if (row.hint && result) {
        entry.game = row.hintGame;
        entry.from = row.predecessor;
      }
      if (entry.game && rows.some(function (other) {
        return other.game && (other.number < row.number && other.game > entry.game || other.number > row.number && other.game < entry.game);
      })) throw new Error("Keep the games in order.");
      if (entry.game || result) entries.push(entry);
      return next;
    }

    function scoreAt(rows, game, time) {
      var score = null;
      rows.forEach(function (row) {
        if (row.game !== game || !row.before || row.bounds.startSec > time) return;
        score = time >= row.bounds.endSec && row.after ? row.after : row.before;
      });
      return score;
    }

    function addEstimate(documentValue, candidate) {
      if (!candidate || !candidate.ok) throw new TypeError("A completed synchronized estimate is required");
      var next = clone(documentValue);
      next.intervals.push({ id: candidate.id, sourceId: next.source.id, original: clone(candidate.bounds), corrected: clone(candidate.bounds), action: "unresolved", comment: "", verifier: "", verifiedAt: "" });
      return normalizeDocument(next);
    }

    return {
      SCHEMA: SCHEMA,
      VERSION: VERSION,
      MIN_INTERVAL_SECONDS: MIN_INTERVAL_SECONDS,
      ACTIONS: ACTIONS.slice(),
      CONTROL_STATES: CONTROL_STATES.slice(),
      CONTROL_KINDS: CONTROL_KINDS.slice(),
      MAX_ZOOM: MAX_ZOOM,
      clone: clone,
      parseSeconds: parseSeconds,
      roundSeconds: roundSeconds,
      formatSeconds: formatSeconds,
      normalizeDocument: normalizeDocument,
      createDocument: createDocument,
      effectiveBounds: effectiveBounds,
      resizeInterval: resizeInterval,
      moveInterval: moveInterval,
      addInterval: addInterval,
      latestEstimate: latestEstimate,
      addEstimate: addEstimate,
      removeInterval: removeInterval,
      restoreInterval: restoreInterval,
      reviewInterval: reviewInterval,
      addControl: addControl,
      removeControl: removeControl,
      reviewControl: reviewControl,
      shotRows: shotRows,
      scoreEntries: scoreEntries,
      scoreRows: scoreRows,
      recordScore: recordScore,
      scoreAt: scoreAt,
      completion: completion,
      missingMetadataFields: missingMetadataFields,
      serialize: serialize,
      parse: parse,
      createTimelineView: createTimelineView,
      secondsToPixels: secondsToPixels,
      pixelsToSeconds: pixelsToSeconds,
      zoomTimeline: zoomTimeline,
      scrollTimeline: scrollTimeline,
      pointerEdit: pointerEdit,
      snapSeconds: snapSeconds,
      setEdgeFromPlayhead: setEdgeFromPlayhead,
      clampPlayheadSeconds: clampPlayheadSeconds,
      isEditableKeyboardTarget: isEditableKeyboardTarget,
      completeMetadata: completeMetadata,
      displayBounds: displayBounds,
      packTimelineLanes: packTimelineLanes
    };
  });

/* src/state.js */
  /* UI state is serialisable so storage and runtime messages share one contract. */
  (function (root) {
    "use strict";

    var LABEL_STORE_VERSION = 1;
    var UNSCOPED_LABEL_KEY = "legacy:unscoped";
    var defaults = {
      enabled: false,
      seeded: false,
      seeding: false,
      labeling: false,
      stale: false,
      cameraCut: false,
      videoKey: null,
      videoUrl: null,
      // manualLabels is the active-video compatibility projection. The durable
      // source of truth is manualLabelsByVideo below.
      manualLabels: [],
      hitsByVideo: {},
      reviewEpochs: {},
      reviewNotesByVideo: {},
      manualLabelsByVideo: {},
      labelUndoByVideo: {},
      manualLabelsVersion: LABEL_STORE_VERSION,
      lastEdit: null,
      // Rights/provenance records are canonical per-video records. They stay
      // separate from labels so CSV import cannot imply or upgrade clearance.
      sourceProvenanceByVideo: {},
      // The player timeline and developer panel share reviews, not shot drafts.
      // Each canonical JSON document is owned by its stable video key.
      rallyReviewsByVideo: {},
      scoresByVideo: {},
      // Intake receipts survive undo/import so repeat estimates cannot restore
      // a draft the reviewer deliberately removed from the document.
      rallyEstimateReceiptsByVideo: {},
      // Evidence visibility is independent from analyzer execution. These
      // preferences survive every live result rerender; unavailable groups keep
      // their remembered value without implying that evidence exists.
      // The default video layer is evidence-only: pose, shuttle, and any
      // supplied racket signal. Player boxes remain an explicit opt-in so the
      // picture stays clear while the underlying runtime still analyzes them.
      trackerSettings: { court: true, players: false, body: true, shuttle: true, racket: true },
      // seedPoints are the committed, normalized outer-corner correspondences.
      seedPoints: [],
      // A draft is deliberately separate so Cancel can preserve a prior court.
      seedDraftPoints: [],
      // Kept for migration from the first movable court-card implementation.
      seedCardPosition: null,
      // Overlay geometry is normalized to the video rectangle and scoped by
      // video so theater/fullscreen changes can clamp it without touching video.
      panelLayouts: {},
      panelLayoutsByVideo: {},
      calibration: null,
      calibrationError: null,
      rally: 14,
      time: "12:04.320",
      density: "minimal",
      // Panels are on-demand furniture. Minimal starts with only the normalized
      // detection layer and the compact in-video access point; the popup is the
      // canonical place to choose persistent panel visibility.
      // Evidence visibility is controlled in the popup's disclosure; it is not
      // an on-video panel. Keep panel furniture limited to actual overlay
      // surfaces so legacy evidence-panel state cannot mount a duplicate UI.
      // The settings panel is furniture like the others: per-video visibility,
      // collapse, and geometry, never part of the density presets.
      panels: { feed: false, stats: false, map: false, controls: false, settings: false },
      // Settings panel values (Area 4 Phase 1 ships the read-only About content:
      // version and links). Phase 2 display/inference preferences belong in this
      // one serializable object, mirroring the toggle-backed trackerSettings
      // pattern. Settings are global preferences; the settings panel's open
      // state, collapse, and geometry stay video-local through the panels,
      // collapse, and layout maps below.
      settings: { rallyLabelerEnabled: false },
      // Explicit panel choices override density presets while the preference
      // still gives Balanced/Full a useful default presentation. Both the
      // effective values and overrides are scoped to the active video.
      panelOverrides: {},
      panelsByVideo: {},
      panelOverridesByVideo: {},
      trackerSettingsByVideo: {},
      // Collapse state mirrors panel geometry: per panel, scoped by video, so a
      // collapsed panel stays collapsed for that video only.
      collapsedPanels: {},
      collapsedPanelsByVideo: {},
      // The court-setup line overlay is a show/hide preference scoped by video.
      // Absent entries mean visible (the default); only explicit hides are kept.
      courtLinesByVideo: {},
      // Panel Controls disclosure expansion state in the popup: collapsed by default.
      panelControlsExpanded: false,
      // Selected pose detection model for multi-model system
      // Default is lightweight-openpose-lite-256-v1 (production model)
      selectedPoseModel: 'lightweight-openpose-lite-256-v1',
      // Selected racket detection model for multi-model system
      // Default is efficientdet-lite0-racket-v1 (production model); the
      // experimental YOLO-World entry is never the default.
      selectedRacketModel: 'efficientdet-lite0-racket-v1',
    };

    function clone(value) {
      if (value == null || typeof value !== "object") return value;
      if (Array.isArray(value)) return value.map(clone);
      var result = {};
      Object.keys(value).forEach(function (key) { result[key] = clone(value[key]); });
      return result;
    }

    function copyPoints(points) {
      return Array.isArray(points) ? points.map(function (point) {
        return point && typeof point === "object" ? { x: point.x, y: point.y } : point;
      }) : [];
    }

    function isNormalizedPoint(value) {
      return value && typeof value === "object" && !Array.isArray(value)
        && typeof value.x === "number" && Number.isFinite(value.x)
        && typeof value.y === "number" && Number.isFinite(value.y)
        && value.x >= 0 && value.x <= 1 && value.y >= 0 && value.y <= 1;
    }

    var CANONICAL_COURT_CORNERS = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }];
    var CALIBRATION_DUPLICATE_RATIO = 1e-7;
    var CALIBRATION_AREA_RATIO = 1e-7;
    var CALIBRATION_CORNER_TOLERANCE = 1e-4;

    function calibrationScale(matrix) {
      var scale = 1;
      for (var row = 0; row < 3; row += 1) {
        for (var col = 0; col < 3; col += 1) scale = Math.max(scale, Math.abs(matrix[row][col]));
      }
      return scale;
    }

    function isCalibrationMatrix(value) {
      if (!Array.isArray(value) || value.length !== 3 || value.some(function (row) {
        return !Array.isArray(row) || row.length !== 3 || row.some(function (entry) { return typeof entry !== "number" || !Number.isFinite(entry); });
      })) return false;
      var determinant = value[0][0] * (value[1][1] * value[2][2] - value[1][2] * value[2][1])
        - value[0][1] * (value[1][0] * value[2][2] - value[1][2] * value[2][0])
        + value[0][2] * (value[1][0] * value[2][1] - value[1][1] * value[2][0]);
      var scale = calibrationScale(value);
      return Number.isFinite(determinant) && Math.abs(determinant) > 1e-14 * scale * scale * scale;
    }

    function applyCalibrationMatrix(matrix, point) {
      var scale = Math.max(calibrationScale(matrix), Math.abs(point.x), Math.abs(point.y));
      var denominator = matrix[2][0] * point.x + matrix[2][1] * point.y + matrix[2][2];
      if (!Number.isFinite(denominator) || Math.abs(denominator) <= 1e-12 * scale) return null;
      var result = {
        x: (matrix[0][0] * point.x + matrix[0][1] * point.y + matrix[0][2]) / denominator,
        y: (matrix[1][0] * point.x + matrix[1][1] * point.y + matrix[1][2]) / denominator
      };
      return Number.isFinite(result.x) && Number.isFinite(result.y) ? result : null;
    }

    function seedQuadScale(seedPoints) {
      var minX = Infinity;
      var maxX = -Infinity;
      var minY = Infinity;
      var maxY = -Infinity;
      for (var index = 0; index < 4; index += 1) {
        minX = Math.min(minX, seedPoints[index].x);
        maxX = Math.max(maxX, seedPoints[index].x);
        minY = Math.min(minY, seedPoints[index].y);
        maxY = Math.max(maxY, seedPoints[index].y);
      }
      var scale = Math.max(maxX - minX, maxY - minY, 1e-15);
      for (var first = 0; first < 4; first += 1) {
        for (var second = first + 1; second < 4; second += 1) {
          var distance = Math.sqrt(Math.pow(seedPoints[first].x - seedPoints[second].x, 2)
            + Math.pow(seedPoints[first].y - seedPoints[second].y, 2));
          scale = Math.max(scale, distance);
        }
      }
      return scale;
    }

    function isValidSeedQuad(seedPoints) {
      var scale = seedQuadScale(seedPoints);
      var duplicateFloor = CALIBRATION_DUPLICATE_RATIO * scale;
      for (var first = 0; first < 4; first += 1) {
        for (var second = first + 1; second < 4; second += 1) {
          var distance = Math.sqrt(Math.pow(seedPoints[first].x - seedPoints[second].x, 2)
            + Math.pow(seedPoints[first].y - seedPoints[second].y, 2));
          if (distance <= duplicateFloor) return false;
        }
      }
      var collinearFloor = CALIBRATION_AREA_RATIO * scale * scale;
      var winding = 0;
      for (var index = 0; index < 4; index += 1) {
        var a = seedPoints[index];
        var b = seedPoints[(index + 1) % 4];
        var c = seedPoints[(index + 2) % 4];
        var cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
        if (Math.abs(cross) <= collinearFloor) return false;
        var sign = cross > 0 ? 1 : -1;
        if (winding !== 0 && sign !== winding) return false;
        winding = sign;
      }
      var doubledArea = 0;
      for (index = 0; index < 4; index += 1) {
        var point = seedPoints[index];
        var next = seedPoints[(index + 1) % 4];
        doubledArea += point.x * next.y - next.x * point.y;
      }
      return Math.abs(doubledArea) / 2 > collinearFloor;
    }

    function mapsSeedsToCanonicalCourt(seedPoints, homography) {
      for (var index = 0; index < 4; index += 1) {
        var seed = seedPoints[index];
        var canonical = CANONICAL_COURT_CORNERS[index];
        var projected = applyCalibrationMatrix(homography.imageToCourt, seed);
        if (!projected || Math.abs(projected.x - canonical.x) > CALIBRATION_CORNER_TOLERANCE
          || Math.abs(projected.y - canonical.y) > CALIBRATION_CORNER_TOLERANCE) return false;
        var mapped = applyCalibrationMatrix(homography.courtToImage, canonical);
        if (!mapped || Math.abs(mapped.x - seed.x) > CALIBRATION_CORNER_TOLERANCE
          || Math.abs(mapped.y - seed.y) > CALIBRATION_CORNER_TOLERANCE) return false;
      }
      return true;
    }

    function isCourtCalibration(value) {
      if (!value || typeof value !== "object" || Array.isArray(value)
        || value.version !== 1
        || value.coordinateSystem !== "normalized-video-image"
        || value.courtCoordinateSystem !== "normalized-court") return false;
      var seedPoints = value.seedPoints || value.normalizedSeedPoints || value.sourcePoints;
      var homography = value.homography;
      return Array.isArray(seedPoints) && seedPoints.length === 4 && seedPoints.every(isNormalizedPoint)
        && homography && typeof homography === "object"
        && isCalibrationMatrix(homography.imageToCourt)
        && isCalibrationMatrix(homography.courtToImage)
        && isValidSeedQuad(seedPoints)
        && mapsSeedsToCanonicalCourt(seedPoints, homography);
    }

    function copyCardPosition(position) {
      if (!position || typeof position !== "object") return null;
      var x = Number(position.x);
      var y = Number(position.y);
      if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
      return { x: Math.max(0, Math.min(1, x)), y: Math.max(0, Math.min(1, y)) };
    }

    var PANEL_LAYOUT_KEYS = ["courtSetup", "stats", "map", "feed", "manual", "controls", "settings", "rallyLabeler"];

    function copyPanelLayout(layout) {
      if (!layout || typeof layout !== "object") return null;
      var result = {};
      ["x", "y", "width", "height"].forEach(function (key) {
        if (layout[key] == null || layout[key] === "") return;
        var value = Number(layout[key]);
        if (!Number.isFinite(value)) return;
        value = Math.max(0, Math.min(1, value));
        if ((key === "width" || key === "height") && value === 0) return;
        result[key] = value;
      });
      return Object.keys(result).length ? result : null;
    }

    function copyPanelLayouts(layouts) {
      var result = {};
      if (!layouts || typeof layouts !== "object") return result;
      PANEL_LAYOUT_KEYS.forEach(function (key) {
        var layout = copyPanelLayout(layouts[key]);
        if (layout) result[key] = layout;
      });
      return result;
    }

    function copyPanelLayoutMap(raw) {
      var result = {};
      if (!raw || typeof raw !== "object") return result;
      Object.keys(raw).forEach(function (key) {
        var layouts = copyPanelLayouts(raw[key]);
        if (Object.keys(layouts).length) result[String(key)] = layouts;
      });
      return result;
    }

    function panelLayoutsForVideo(stateOrMap, videoKey) {
      var map = stateOrMap && stateOrMap.panelLayoutsByVideo ? stateOrMap.panelLayoutsByVideo : stateOrMap;
      if (!map || videoKey == null || !map[String(videoKey)]) return {};
      return copyPanelLayouts(map[String(videoKey)]);
    }

    // Panels that are overlay furniture (not the transient court-setup card)
    // get a header collapse/expand affordance; state mirrors layout persistence.
    var PANEL_COLLAPSE_KEYS = ["stats", "map", "feed", "manual", "controls", "settings", "rallyLabeler"];

    function copyPanelCollapseState(collapsed) {
      var result = {};
      if (!collapsed || typeof collapsed !== "object") return result;
      PANEL_COLLAPSE_KEYS.forEach(function (key) {
        if (collapsed[key] === true) result[key] = true;
      });
      return result;
    }

    function copyPanelCollapseMap(raw) {
      var result = {};
      if (!raw || typeof raw !== "object") return result;
      Object.keys(raw).forEach(function (key) {
        var collapsed = copyPanelCollapseState(raw[key]);
        if (Object.keys(collapsed).length) result[String(key)] = collapsed;
      });
      return result;
    }

    function collapsedPanelsForVideo(stateOrMap, videoKey) {
      var map = stateOrMap && stateOrMap.collapsedPanelsByVideo ? stateOrMap.collapsedPanelsByVideo : stateOrMap;
      if (!map || videoKey == null || !map[String(videoKey)]) return {};
      return copyPanelCollapseState(map[String(videoKey)]);
    }

    function copyCourtLinesMap(raw) {
      var result = {};
      if (!raw || typeof raw !== "object") return result;
      Object.keys(raw).forEach(function (key) {
        if (raw[key] === false) result[String(key)] = false;
      });
      return result;
    }

    function copyRecords(records) {
      return Array.isArray(records) ? records.map(clone) : [];
    }

    function copySourceProvenanceMap(raw, options) {
      var result = {};
      if (!raw || typeof raw !== "object") return result;
      Object.keys(raw).forEach(function (key) {
        if (!raw[key] || typeof raw[key] !== "object" || Array.isArray(raw[key])) return;
        result[String(key)] = root.BVProvenance
          ? root.BVProvenance.normalizeSourceRecord(raw[key], { videoKey: String(key), now: raw[key].createdAt || options && options.now })
          : clone(raw[key]);
      });
      return result;
    }

    function sourceProvenanceForVideo(stateOrMap, videoKey) {
      var map = stateOrMap && stateOrMap.sourceProvenanceByVideo ? stateOrMap.sourceProvenanceByVideo : stateOrMap;
      if (!map || videoKey == null || !map[String(videoKey)]) return null;
      return clone(map[String(videoKey)]);
    }

    function copyRallyReviewMap(raw) {
      var result = {};
      if (!raw || typeof raw !== "object") return result;
      Object.keys(raw).forEach(function (key) {
        if (raw[key] && typeof raw[key] === "object" && !Array.isArray(raw[key])) result[String(key)] = clone(raw[key]);
      });
      return result;
    }

    function rallyReviewForVideo(stateOrMap, videoKey) {
      var map = stateOrMap && stateOrMap.rallyReviewsByVideo ? stateOrMap.rallyReviewsByVideo : stateOrMap;
      if (!map || videoKey == null || !map[String(videoKey)]) return null;
      return clone(map[String(videoKey)]);
    }

    function lookupSavedReview(state, key, scope) {
      if (scope !== "active" && scope !== "specified") throw new TypeError("Choose active or specified video");
      var saved = rallyReviewForVideo(state, key);
      if (scope === "active" && (!(state.videoKey || state.videoUrl) ||
          (state.videoKey && state.videoKey !== key) || (state.videoUrl && videoKeyForUrl(state.videoUrl) !== key))) {
        return { status: "mismatched", present: Boolean(saved) };
      }
      if (!saved) return { status: "missing", present: false };
      try {
        // Unlike import, reading a saved review must never bind it to a fallback video.
        var doc = root.BVRallyLabeler.normalizeDocument(saved);
        if (!doc.source.videoKey || doc.source.videoKey !== key ||
            (doc.source.videoUrl && videoKeyForUrl(doc.source.videoUrl) !== key)) {
          return { status: "mismatched", present: true };
        }
        return { status: "usable", present: true, document: doc };
      } catch (error) {
        return { status: "invalid", present: true, error: error };
      }
    }

    function copySettings(settings) {
      var result = settings && typeof settings === "object" && !Array.isArray(settings) ? clone(settings) : {};
      result.rallyLabelerEnabled = Boolean(result.rallyLabelerEnabled);
      if (Object.prototype.hasOwnProperty.call(result, "rallyReviewerName")) {
        result.rallyReviewerName = String(result.rallyReviewerName == null ? "" : result.rallyReviewerName).trim();
      }
      return result;
    }

    function copyEdit(edit) { return edit && typeof edit === "object" ? clone(edit) : null; }

    var PANEL_VISIBILITY_KEYS = ["feed", "stats", "map", "controls", "settings"];
    function copyPanelVisibility(panels) {
      var result = {};
      if (!panels || typeof panels !== "object") return result;
      PANEL_VISIBILITY_KEYS.forEach(function (key) {
        if (panels[key] != null) result[key] = Boolean(panels[key]);
      });
      return result;
    }
    function copyPanelVisibilityMap(raw) {
      var result = {};
      if (!raw || typeof raw !== "object") return result;
      Object.keys(raw).forEach(function (key) {
        var panels = copyPanelVisibility(raw[key]);
        if (Object.keys(panels).length) result[String(key)] = panels;
      });
      return result;
    }
    function copyPanelOverrides(overrides) {
      return copyPanelVisibility(overrides);
    }
    function copyPanelOverridesMap(raw) {
      return copyPanelVisibilityMap(raw);
    }
    function copyTrackerSettings(settings) {
      var result = {};
      if (!settings || typeof settings !== "object") return result;
      Object.keys(defaults.trackerSettings).forEach(function (key) {
        if (settings[key] != null) result[key] = Boolean(settings[key]);
      });
      return result;
    }
    function copyTrackerSettingsMap(raw) {
      var result = {};
      if (!raw || typeof raw !== "object") return result;
      Object.keys(raw).forEach(function (key) {
        var settings = copyTrackerSettings(raw[key]);
        if (Object.keys(settings).length) result[String(key)] = settings;
      });
      return result;
    }
    function panelsForDensity(density, overrides) {
      var panels = {
        // Minimal is deliberately evidence-only. Balanced and Full retain the
        // existing richer presets without making them the default experience.
        feed: density !== "minimal",
        stats: density !== "minimal",
        map: density === "full",
        controls: density !== "minimal"
      };
      Object.keys(overrides || {}).forEach(function (key) {
        panels[key] = Boolean(overrides[key]);
      });
      return panels;
    }
    function withPanelPreferences(current, panels, overrides) {
      var panelMap = copyPanelVisibilityMap(current.panelsByVideo);
      var overrideMap = copyPanelOverridesMap(current.panelOverridesByVideo);
      var key = current.videoKey == null ? null : String(current.videoKey);
      if (key) {
        panelMap[key] = copyPanelVisibility(panels);
        overrideMap[key] = copyPanelOverrides(overrides);
      }
      return initialExtensionState(Object.assign({}, current, {
        panels: Object.assign({}, defaults.panels, panels || {}),
        panelOverrides: copyPanelOverrides(overrides),
        panelsByVideo: panelMap,
        panelOverridesByVideo: overrideMap
      }));
    }
    function withTrackerPreferences(current, trackerSettings) {
      var trackerMap = copyTrackerSettingsMap(current.trackerSettingsByVideo);
      var key = current.videoKey == null ? null : String(current.videoKey);
      if (key) trackerMap[key] = copyTrackerSettings(trackerSettings);
      return initialExtensionState(Object.assign({}, current, {
        trackerSettings: Object.assign({}, defaults.trackerSettings, trackerSettings || {}),
        trackerSettingsByVideo: trackerMap
      }));
    }
    function timestamp(value) {
      if (typeof value === "number" && Number.isFinite(value)) return value;
      if (typeof value !== "string" || !value.trim()) return null;
      var text = value.trim();
      if (/^\d+(?:\.\d+)?$/.test(text)) return Number(text);
      var parts = text.split(":");
      if (parts.length !== 2) return null;
      var minutes = Number(parts[0]);
      var seconds = Number(parts[1]);
      return Number.isFinite(minutes) && Number.isFinite(seconds) ? minutes * 60 + seconds : null;
    }

    function formatMediaTime(seconds) {
      if (!Number.isFinite(seconds)) return "";
      var minutes = Math.floor(seconds / 60);
      var remaining = seconds - minutes * 60;
      return String(minutes).padStart(2, "0") + ":" + remaining.toFixed(3).padStart(6, "0");
    }

    function nowIso(options) {
      var value = options && options.now;
      if (typeof value === "function") value = value();
      if (value instanceof Date) return value.toISOString();
      if (typeof value === "string" && value) return value;
      return new Date().toISOString();
    }

    function hash(text) {
      var result = 2166136261;
      String(text || "").split("").forEach(function (character) {
        result ^= character.charCodeAt(0);
        result = Math.imul(result, 16777619);
      });
      return (result >>> 0).toString(36);
    }

    function createManualEventId(videoKey, startSec, records) {
      var base = "manual-" + hash(videoKey || UNSCOPED_LABEL_KEY) + "-" + (Number.isFinite(Number(startSec)) ? Math.round(Number(startSec) * 1000) : "point");
      var used = Object.create(null);
      (Array.isArray(records) ? records : []).forEach(function (record) {
        if (record && record.eventId != null) used[String(record.eventId)] = true;
      });
      if (!used[base]) return base;
      var suffix = 2;
      while (used[base + "-" + suffix]) suffix += 1;
      return base + "-" + suffix;
    }

    function normalizeLabel(record, index, videoKey, options) {
      var value = clone(record || {});
      var key = videoKey || UNSCOPED_LABEL_KEY;
      if (value.eventId == null && value.id != null) value.eventId = value.id;
      if (value.eventId == null || String(value.eventId) === "") {
        var generatedId = createManualEventId(key, timestamp(value.startSec != null ? value.startSec : value.time), []);
        value.eventId = generatedId + (index ? "-" + index : "");
      }
      value.eventId = String(value.eventId);
      var start = timestamp(value.startSec != null ? value.startSec : (value.start_media_time != null ? value.start_media_time : value.startTime != null ? value.startTime : value.time));
      var end = timestamp(value.endSec != null ? value.endSec : (value.end_media_time != null ? value.end_media_time : value.endTime));
      if (start != null && start >= 0) {
        value.startSec = start;
        if (value.time == null) value.time = formatMediaTime(start);
      }
      if (end != null && end >= 0) value.endSec = end;
      if (value.shot == null && value.label != null) value.shot = value.label;
      if (value.source == null) value.source = value.provenance || "manual";
      if (value.provenance == null) value.provenance = value.source;
      if (value.createdAt == null) value.createdAt = nowIso(options);
      if (value.updatedAt == null) value.updatedAt = value.createdAt;
      return value;
    }

    function mergeLabelValues(previous, value) {
      var merged = Object.assign({}, previous || {}, value || {});
      if (value && value.source === "manual") {
        ["confidence", "classification_confidence", "geometry_confidence"].forEach(function (field) {
          if (!Object.prototype.hasOwnProperty.call(value, field)) delete merged[field];
        });
      }
      return merged;
    }

    function labelScope(videoKey) {
      return videoKey !== UNSCOPED_LABEL_KEY && root.BVAnalysis ? root.BVAnalysis.videoScope(videoKey) : function () { return true; };
    }

    // Rows with conflicting video metadata remain in storage but never compete
    // for an active event ID, even when replacing the projection on edit or undo.
    function replaceProjection(map, key, labels) {
      var inScope = labelScope(key);
      map[key] = labels.concat((map[key] || []).filter(function (row) { return !inScope(row); }));
    }

    function mergeRecords(base, additions, videoKey, options) {
      var result = [];
      var positions = Object.create(null);
      var inScope = labelScope(videoKey);
      function merge(record, index) {
        if (record && !inScope(record)) { result.push(clone(record)); return; }
        var value = normalizeLabel(record, index, videoKey, options);
        var id = String(value.eventId);
        if (positions[id] == null) {
          positions[id] = result.length;
          result.push(value);
        } else result[positions[id]] = mergeLabelValues(result[positions[id]], value);
      }
      if (Array.isArray(base)) base.forEach(merge);
      if (Array.isArray(additions)) additions.forEach(merge);
      return result;
    }

    function copyLabelMap(raw, options) {
      var result = {};
      if (!raw || typeof raw !== "object") return result;
      Object.keys(raw).forEach(function (key) {
        var entry = raw[key];
        var records = Array.isArray(entry) ? entry : entry && typeof entry === "object" && (entry.labels || entry.records);
        if (!Array.isArray(records)) return;
        result[String(key)] = mergeRecords([], records, String(key), options);
      });
      return result;
    }

    function copyUndoMap(raw) {
      var result = {};
      if (!raw || typeof raw !== "object") return result;
      Object.keys(raw).forEach(function (key) {
        if (raw[key] && typeof raw[key] === "object") result[String(key)] = copyEdit(raw[key]);
      });
      return result;
    }

    function mapKeys(map) { return Object.keys(map || {}).filter(function (key) { return Array.isArray(map[key]); }); }

    // YouTube's video id is stable across theater/fullscreen and query ordering.
    // A canonical, fragment-free URL is the safe fallback for other media pages.
    function videoKeyForUrl(url) {
      var text = String(url || "");
      var parsed = null;
      try { if (typeof URL === "function") parsed = new URL(text); } catch (_) { parsed = null; }
      if (parsed && /^https?:$/.test(parsed.protocol)) {
        var host = parsed.hostname.toLowerCase().replace(/^www\./, "");
        var id = null;
        if (host === "youtube.com" || host === "m.youtube.com" || host === "youtu.be") {
          if (host === "youtu.be") id = parsed.pathname.split("/").filter(Boolean)[0] || null;
          if (host !== "youtu.be" && parsed.pathname.startsWith("/live/")) id = parsed.pathname.split("/")[2];
          try { id = id || parsed.searchParams.get("v"); } catch (_) {}
          if (!id) {
            var pathMatch = parsed.pathname.match(/^\/(?:shorts|embed)\/([^/]+)/);
            if (pathMatch) id = pathMatch[1];
          }
        }
        if (id) {
          try { id = decodeURIComponent(id); } catch (_) {}
          return "youtube:" + id;
        }
        var query = [];
        try { parsed.searchParams.forEach(function (value, key) { query.push([key, value]); }); } catch (_) {}
        query.sort(function (a, b) { return a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]); });
        var search = query.map(function (pair) { return encodeURIComponent(pair[0]) + "=" + encodeURIComponent(pair[1]); }).join("&");
        return "url:" + parsed.origin + parsed.pathname + (search ? "?" + search : "");
      }
      // The extension has URL in the browser, but keep normalization usable in
      // storage migrations and Node/unit-test sandboxes without that global.
      var youtubeMatch = text.match(/^https?:\/\/(?:www\.|m\.)?(?:youtube\.com|youtu\.be)\//i);
      if (youtubeMatch) {
        var queryMatch = text.match(/[?&]v=([^&#]+)/i);
        var pathMatch = text.match(/\/(?:shorts|embed)\/([^/?#]+)/i) || text.match(/^https?:\/\/youtu\.be\/([^/?#]+)/i);
        var liveMatch = text.match(/^https?:\/\/(?:www\.|m\.)?youtube\.com\/live\/([^/?#]+)/i);
        var fallbackId = liveMatch && liveMatch[1] || queryMatch && queryMatch[1] || pathMatch && pathMatch[1];
        if (fallbackId) {
          try { fallbackId = decodeURIComponent(fallbackId); } catch (_) {}
          return "youtube:" + fallbackId;
        }
      }
      var fallbackUrl = text.replace(/#.*$/, "").match(/^(https?:\/\/)([^/?#]*)(\/[^?#]*)?(?:\?([^#]*))?$/i);
      if (fallbackUrl) {
        var fallbackHost = fallbackUrl[2].replace(/^.*@/, "");
        var fallbackPath = fallbackUrl[3] || "/";
        var fallbackQuery = (fallbackUrl[4] || "").split("&").filter(Boolean).sort().join("&");
        return "url:" + fallbackUrl[1].toLowerCase() + fallbackHost.toLowerCase() + fallbackPath + (fallbackQuery ? "?" + fallbackQuery : "");
      }
      return "url:" + text.replace(/#.*$/, "");
    }

    function hitsForVideo(raw, key) {
      var items = raw.hitsByVideo?.[key];
      var seen = new Set(), hits = [];
      if (!Array.isArray(items)) return hits;
      items.forEach(function (hit) {
        if (!hit || typeof hit.id !== "string" || !hit.id || seen.has(hit.id) ||
            !Number.isSafeInteger(hit.timeMs) || hit.timeMs < 0 || !Number.isSafeInteger(hit.order) || hit.order < 0) return;
        seen.add(hit.id);
        hits.push({ id: hit.id, timeMs: hit.timeMs, order: hit.order });
      });
      return hits;
    }

    function labelsForVideo(stateOrMap, videoKey) {
      var map = stateOrMap && stateOrMap.manualLabelsByVideo ? stateOrMap.manualLabelsByVideo : stateOrMap;
      if (!map || videoKey == null || !Array.isArray(map[String(videoKey)])) return [];
      return copyRecords(map[String(videoKey)].filter(labelScope(String(videoKey))));
    }

    function stateForVideo(input, videoKey, options) {
      var current = initialExtensionState(input, options);
      var key = videoKey == null ? current.videoKey : String(videoKey);
      // The first active page is the only safe destination for an old global
      // array. Once migrated, subsequent videos only see their own map entry.
      if (key && !current.videoKey) {
        if (current.manualLabels.length && !mapKeys(current.manualLabelsByVideo).length) current.manualLabelsByVideo[key] = copyRecords(current.manualLabels);
        if (Object.keys(current.panelLayouts).length) current.panelLayoutsByVideo[key] = copyPanelLayouts(current.panelLayouts);
        if (Object.keys(current.collapsedPanels).length) current.collapsedPanelsByVideo[key] = copyPanelCollapseState(current.collapsedPanels);
        if (!current.trackerSettingsByVideo[key]) {
          var unscopedTrackerSettings = copyTrackerSettings(current.trackerSettings);
          var storesUnscopedPreference = Object.keys(defaults.trackerSettings).some(function (trackerName) {
            return unscopedTrackerSettings[trackerName] !== defaults.trackerSettings[trackerName];
          });
          if (storesUnscopedPreference) current.trackerSettingsByVideo[key] = unscopedTrackerSettings;
        }
        current.videoKey = key;
      }
      if (!key || current.videoKey === key) {
        current.videoKey = key || current.videoKey;
        if (current.videoKey != null && Object.prototype.hasOwnProperty.call(current.manualLabelsByVideo, String(current.videoKey))) {
          current.manualLabels = labelsForVideo(current, current.videoKey);
        }
        current.lastEdit = copyEdit(current.labelUndoByVideo[current.videoKey]) || current.lastEdit;
        return initialExtensionState(current, options);
      }
      return resetVideoLocalState(current, key, options);
    }

    function initialExtensionState(overrides, options) {
      var raw = overrides || {};
      var value = Object.assign({}, defaults, raw);
      value.reviewEpochs = Object.assign({}, raw.reviewEpochs);
      value.reviewNotesByVideo = copyRallyReviewMap(raw.reviewNotesByVideo);
      value.panels = Object.assign({}, defaults.panels, copyPanelVisibility(raw.panels));
      value.settings = Object.assign({}, defaults.settings, copySettings(raw.settings));
      value.sourceProvenanceByVideo = copySourceProvenanceMap(raw.sourceProvenanceByVideo, options);
      value.scoresByVideo = copyRallyReviewMap(raw.scoresByVideo);
      value.rallyReviewsByVideo = copyRallyReviewMap(raw.rallyReviewsByVideo);
      value.rallyEstimateReceiptsByVideo = copyRallyReviewMap(raw.rallyEstimateReceiptsByVideo);
      value.panelOverrides = copyPanelOverrides(raw.panelOverrides);
      value.panelsByVideo = copyPanelVisibilityMap(raw.panelsByVideo);
      value.panelOverridesByVideo = copyPanelOverridesMap(raw.panelOverridesByVideo);
      value.trackerSettingsByVideo = copyTrackerSettingsMap(raw.trackerSettingsByVideo);
      value.seedPoints = copyPoints(raw.seedPoints);
      value.seedDraftPoints = copyPoints(raw.seedDraftPoints);
      value.seedCardPosition = copyCardPosition(raw.seedCardPosition);
      if (value.seeded && !isCourtCalibration(value.calibration)) {
        value.seeded = false;
        value.calibration = null;
        value.seedPoints = [];
      }
      value.panelLayoutsByVideo = copyPanelLayoutMap(raw.panelLayoutsByVideo);
      value.panelLayouts = copyPanelLayouts(raw.panelLayouts);
      value.collapsedPanelsByVideo = copyPanelCollapseMap(raw.collapsedPanelsByVideo);
      value.collapsedPanels = copyPanelCollapseState(raw.collapsedPanels);
      value.courtLinesByVideo = copyCourtLinesMap(raw.courtLinesByVideo);
      // Migrate a saved court-card position without retaining the old visible
      // grip affordance. New writes use the generic per-panel layout contract.
      if (value.seedCardPosition && !value.panelLayouts.courtSetup) value.panelLayouts.courtSetup = copyPanelLayout(value.seedCardPosition);
      if (raw.videoKey != null) {
        var panelVideoKey = String(raw.videoKey);
        if (Object.keys(value.panelLayouts).length) value.panelLayoutsByVideo[panelVideoKey] = Object.assign({}, value.panelLayoutsByVideo[panelVideoKey] || {}, copyPanelLayouts(value.panelLayouts));
        if (value.panelLayoutsByVideo[panelVideoKey]) value.panelLayouts = copyPanelLayouts(value.panelLayoutsByVideo[panelVideoKey]);
        if (Object.keys(value.collapsedPanels).length) value.collapsedPanelsByVideo[panelVideoKey] = Object.assign({}, value.collapsedPanelsByVideo[panelVideoKey] || {}, copyPanelCollapseState(value.collapsedPanels));
        if (value.collapsedPanelsByVideo[panelVideoKey]) value.collapsedPanels = copyPanelCollapseState(value.collapsedPanelsByVideo[panelVideoKey]);
        // Legacy states stored the active visibility preferences directly. Move
        // those values into the video-local maps once, while new states always
        // read the map entry instead of leaking another video's choices.
        if (!Object.prototype.hasOwnProperty.call(raw, "panelsByVideo") && raw.panels) {
          // Treat the legacy panel shape as a migration, not as a fresh opt-in; keep
          // deliberate SET_PANELS choices through panelOverrides and preserve a
          // deliberately selected Balanced/Full density preset.
          value.panelsByVideo[panelVideoKey] = copyPanelVisibility(panelsForDensity(raw.density || "minimal", raw.panelOverrides));
        }
        if (!Object.prototype.hasOwnProperty.call(raw, "panelOverridesByVideo") && raw.panelOverrides) value.panelOverridesByVideo[panelVideoKey] = copyPanelOverrides(raw.panelOverrides);
        if (!Object.prototype.hasOwnProperty.call(raw, "trackerSettingsByVideo") && raw.trackerSettings) value.trackerSettingsByVideo[panelVideoKey] = copyTrackerSettings(raw.trackerSettings);
        if (value.panelOverridesByVideo[panelVideoKey]) value.panelOverrides = copyPanelOverrides(value.panelOverridesByVideo[panelVideoKey]);
        if (value.panelsByVideo[panelVideoKey]) value.panels = Object.assign({}, defaults.panels, value.panelsByVideo[panelVideoKey]);
        if (value.trackerSettingsByVideo[panelVideoKey]) value.trackerSettings = Object.assign({}, defaults.trackerSettings, value.trackerSettingsByVideo[panelVideoKey]);
        else value.trackerSettings = Object.assign({}, defaults.trackerSettings);
      } else {
        value.trackerSettings = Object.assign({}, defaults.trackerSettings, raw.trackerSettings || {});
      }
      var labelOptions = options || {};
      var mapSource = raw.manualLabelsByVideo || raw.labelsByVideo || (raw.manualLabelStore && raw.manualLabelStore.videos) || {};
      value.hitsByVideo = Object.create(null);
      Object.keys(raw.hitsByVideo || {}).forEach(function (key) {
        value.hitsByVideo[key] = hitsForVideo(raw, key);
      });
      value.manualLabelsByVideo = copyLabelMap(mapSource, labelOptions);
      value.labelUndoByVideo = copyUndoMap(raw.labelUndoByVideo);
      if (raw.videoKey != null && raw.lastEdit && !value.labelUndoByVideo[String(raw.videoKey)]) value.labelUndoByVideo[String(raw.videoKey)] = copyEdit(raw.lastEdit);
      value.manualLabelsVersion = Number(raw.manualLabelsVersion || (raw.manualLabelStore && raw.manualLabelStore.version)) || LABEL_STORE_VERSION;
      var legacy = copyRecords(raw.manualLabels);
      if (legacy.length && raw.videoKey != null) {
        var legacyKey = String(raw.videoKey);
        value.manualLabelsByVideo[legacyKey] = mergeRecords(value.manualLabelsByVideo[legacyKey], legacy, legacyKey, labelOptions);
      } else if (legacy.length && mapKeys(value.manualLabelsByVideo).length) {
        // Keep an old unscoped array intact when a newer per-video store already
        // exists. It is retained for a deliberate future migration, never shown
        // on a known video where it could be mistaken for that video's labels.
        value.manualLabelsByVideo[UNSCOPED_LABEL_KEY] = mergeRecords(value.manualLabelsByVideo[UNSCOPED_LABEL_KEY], legacy, UNSCOPED_LABEL_KEY, labelOptions);
      }
      value.manualLabels = legacy.map(function (record, index) { return normalizeLabel(record, index, raw.videoKey || UNSCOPED_LABEL_KEY, labelOptions); });
      if (raw.videoKey != null && value.manualLabelsByVideo[String(raw.videoKey)]) value.manualLabels = labelsForVideo(value, raw.videoKey);
      value.lastEdit = copyEdit(raw.lastEdit);
      if (raw.videoKey != null && value.labelUndoByVideo[String(raw.videoKey)]) value.lastEdit = copyEdit(value.labelUndoByVideo[String(raw.videoKey)]);
      return value;
    }

    function resetVideoLocalState(state, videoKey, options) {
      var current = initialExtensionState(state, options);
      var key = videoKey == null ? current.videoKey : String(videoKey);
      var labels = labelsForVideo(current, key);
      var undo = copyEdit(current.labelUndoByVideo[key]);
      return initialExtensionState(Object.assign({}, current, {
        enabled: false,
        seeded: false,
        seeding: false,
        labeling: false,
        stale: false,
        cameraCut: false,
        videoKey: key,
        videoUrl: videoKey == null || key === current.videoKey ? current.videoUrl : null,
        seedPoints: [],
        seedDraftPoints: [],
        seedCardPosition: null,
        calibration: null,
        calibrationError: null,
        // Visibility is video-local too. Start a new video from the minimal
        // evidence-only defaults, then let initialExtensionState apply any
        // preferences explicitly saved for that key.
        panels: defaults.panels,
        panelOverrides: {},
        trackerSettings: defaults.trackerSettings,
        panelLayouts: panelLayoutsForVideo(current, key),
        collapsedPanels: collapsedPanelsForVideo(current, key),
        manualLabels: labels,
        lastEdit: undo
      }), options);
    }

    function without(records, eventId) {
      return (Array.isArray(records) ? records : []).filter(function (record) {
        return record && String(record.eventId) !== String(eventId);
      }).map(clone);
    }

    function upsert(records, record) {
      var next = copyRecords(records);
      var id = record && record.eventId != null ? String(record.eventId) : null;
      var index = id == null ? -1 : next.findIndex(function (item) { return item && String(item.eventId) === id; });
      if (index < 0) next.push(clone(record));
      else next[index] = mergeLabelValues(next[index], clone(record));
      return next;
    }

    function undoLabels(records, edit) {
      if (!edit || edit.eventId == null) return copyRecords(records);
      var result = without(records, edit.eventId);
      if (edit.previousLabel) result = upsert(result, edit.previousLabel);
      return result;
    }

    function courtConfigurationState(input) {
      var current = initialExtensionState(input);
      var calibrated = current.seeded && isCourtCalibration(current.calibration);
      if (current.seeding) return calibrated ? "recalibrating" : "setup";
      return calibrated ? "calibrated" : "uncalibrated";
    }
    function reduceExtensionState(state, action) {
      var current = initialExtensionState(state);
      switch (action && action.type) {
        // Enabling inference is deliberately independent from court setup. The
        // map can be configured later without hiding or delaying raw evidence.
        case "ENABLE": return Object.assign(current, { enabled: true, seeding: false });
        case "DISABLE": return Object.assign(current, { enabled: false, seeding: false, labeling: false, stale: false, cameraCut: false });
        case "OPEN_OVERLAY": return Object.assign(current, { enabled: true, labeling: false });
        case "START_SEED": return Object.assign(current, { enabled: true, seeding: true, labeling: false, seedDraftPoints: [], calibrationError: null });
        case "SET_SEED_DRAFT": return Object.assign(current, { seedDraftPoints: copyPoints(action.points), calibrationError: action.error || null });
        case "SET_SEED_CARD_POSITION": return Object.assign(current, { seedCardPosition: copyCardPosition(action.position) });
        case "SET_PANEL_LAYOUT": {
          if (PANEL_LAYOUT_KEYS.indexOf(action.panel) < 0) return current;
          var layoutKey = action.videoKey != null ? String(action.videoKey) : current.videoKey;
          var nextLayouts = layoutKey && current.videoKey !== layoutKey
            ? panelLayoutsForVideo(current, layoutKey)
            : copyPanelLayouts(current.panelLayouts);
          var nextLayout = copyPanelLayout(action.layout);
          if (nextLayout) nextLayouts[action.panel] = nextLayout;
          else delete nextLayouts[action.panel];
          var nextLayoutMap = copyPanelLayoutMap(current.panelLayoutsByVideo);
          if (layoutKey) nextLayoutMap[layoutKey] = copyPanelLayouts(nextLayouts);
          return initialExtensionState(Object.assign({}, current, { videoKey: layoutKey || current.videoKey, seedCardPosition: null, panelLayouts: nextLayouts, panelLayoutsByVideo: nextLayoutMap }));
        }
        case "RESET_PANEL_LAYOUT": return reduceExtensionState(current, { type: "SET_PANEL_LAYOUT", videoKey: action.videoKey, panel: action.panel, layout: null });
        case "LOCK_COURT": return initialExtensionState(Object.assign(current, {
          enabled: true,
          seeded: true,
          seeding: false,
          cameraCut: false,
          stale: false,
          calibration: action.calibration || current.calibration,
          seedPoints: copyPoints(action.seedPoints || current.seedPoints),
          seedDraftPoints: [],
          calibrationError: null
        }));
        case "RESET_COURT": return Object.assign(current, {
          seeded: false,
          seeding: true,
          cameraCut: false,
          stale: false,
          calibration: null,
          seedPoints: [],
          seedDraftPoints: [],
          seedCardPosition: null,
          calibrationError: null
        });
        case "OPEN_LABELING": return Object.assign(current, { labeling: true, seeding: false });
        case "CLOSE_LABELING": return Object.assign(current, { labeling: false });
        case "SET_DENSITY": {
          var density = ["minimal", "balanced", "full"].indexOf(action.value) >= 0 ? action.value : current.density;
          // Density presets decide only the density-driven panels; explicit
          // toggles always win and survive.
          return withPanelPreferences(Object.assign({}, current, { density: density }), Object.assign({}, current.panels, panelsForDensity(density, current.panelOverrides)), current.panelOverrides);
        }
        case "TOGGLE_PANEL": {
          if (PANEL_VISIBILITY_KEYS.indexOf(action.panel) < 0) return current;
          var panelValue = Boolean(action.value);
          return withPanelPreferences(current, Object.assign({}, current.panels, { [action.panel]: panelValue }), Object.assign({}, current.panelOverrides, { [action.panel]: panelValue }));
        }
        case "TOGGLE_PANEL_COLLAPSE": {
          if (PANEL_COLLAPSE_KEYS.indexOf(action.panel) < 0) return current;
          var collapseKey = action.videoKey != null ? String(action.videoKey) : current.videoKey;
          var nextCollapsed = collapseKey && current.videoKey !== collapseKey
            ? collapsedPanelsForVideo(current, collapseKey)
            : copyPanelCollapseState(current.collapsedPanels);
          if (action.value === false) delete nextCollapsed[action.panel];
          else nextCollapsed[action.panel] = true;
          var nextCollapseMap = copyPanelCollapseMap(current.collapsedPanelsByVideo);
          if (collapseKey) nextCollapseMap[collapseKey] = copyPanelCollapseState(nextCollapsed);
          return initialExtensionState(Object.assign({}, current, { videoKey: collapseKey || current.videoKey, collapsedPanels: nextCollapsed, collapsedPanelsByVideo: nextCollapseMap }));
        }
        case "SET_COURT_LINES": {
          var linesKey = action.videoKey != null ? String(action.videoKey) : current.videoKey;
          var nextLines = copyCourtLinesMap(current.courtLinesByVideo);
          if (action.value === false) nextLines[linesKey] = false;
          else delete nextLines[linesKey];
          return initialExtensionState(Object.assign({}, current, { videoKey: linesKey || current.videoKey, courtLinesByVideo: nextLines }));
        }
        case "TOGGLE_PANEL_CONTROLS_EXPANDED": return Object.assign(current, { panelControlsExpanded: Boolean(action.value) });
        case "SET_SETTING": {
          if (action.key === "rallyLabelerEnabled") {
            return initialExtensionState(Object.assign({}, current, { settings: Object.assign({}, current.settings, { rallyLabelerEnabled: Boolean(action.value) }) }));
          }
          if (action.key === "rallyReviewerName") {
            return initialExtensionState(Object.assign({}, current, { settings: Object.assign({}, current.settings, { rallyReviewerName: String(action.value == null ? "" : action.value).trim() }) }));
          }
          return current;
        }
        case "SET_SOURCE_PROVENANCE": {
          var sourceKey = action.videoKey != null ? String(action.videoKey) : current.videoKey;
          if (!sourceKey || !root.BVProvenance) return current;
          var sources = copySourceProvenanceMap(current.sourceProvenanceByVideo);
          if (action.record && typeof action.record === "object") {
            sources[sourceKey] = root.BVProvenance.normalizeSourceRecord(action.record, { videoKey: sourceKey, now: action.record.createdAt });
          } else delete sources[sourceKey];
          return initialExtensionState(Object.assign({}, current, { sourceProvenanceByVideo: sources }));
        }
        case "SET_RALLY_REVIEW": {
          var rallyKey = action.videoKey != null ? String(action.videoKey) : current.videoKey;
          if (!rallyKey) return current;
          var rallyReviews = copyRallyReviewMap(current.rallyReviewsByVideo);
          if (action.document && typeof action.document === "object") rallyReviews[rallyKey] = clone(action.document);
          else delete rallyReviews[rallyKey];
          var receipts = copyRallyReviewMap(current.rallyEstimateReceiptsByVideo);
          if (action.estimateReceipt) {
            receipts[rallyKey] = Object.assign({}, receipts[rallyKey]);
            receipts[rallyKey][action.estimateReceipt.id] = true;
            receipts[rallyKey]["range:" + action.estimateReceipt.rangeKey] = true;
          }
          return initialExtensionState(Object.assign({}, current, { rallyReviewsByVideo: rallyReviews, rallyEstimateReceiptsByVideo: receipts }));
        }
        case "SET_PANELS": {
          var nextPanels = Object.assign({}, current.panels);
          var nextOverrides = Object.assign({}, current.panelOverrides);
          Object.keys(action.panels || {}).forEach(function (key) {
            if (PANEL_VISIBILITY_KEYS.indexOf(key) < 0) return;
            nextPanels[key] = Boolean(action.panels[key]);
            nextOverrides[key] = Boolean(action.panels[key]);
          });
          return withPanelPreferences(current, nextPanels, nextOverrides);
        }
        case "SET_TRACKER": return withTrackerPreferences(current, Object.assign({}, current.trackerSettings, { [action.tracker]: Boolean(action.value) }));
        case "CREATE_LABEL":
        case "LABEL_CREATE":
        case "UPDATE_LABEL":
        case "LABEL_UPDATE": {
          var mutationLabel = action.label || action.record;
          if (!mutationLabel || mutationLabel.eventId == null) return current;
          var mutationKey = action.videoKey != null ? String(action.videoKey) : current.videoKey;
          var previousMutationLabel = (current.manualLabels || []).find(function (label) { return label && String(label.eventId) === String(mutationLabel.eventId); });
          var mutationEdit = action.lastEdit || {
            eventId: String(mutationLabel.eventId),
            operation: action.type.indexOf("CREATE") >= 0 ? "create" : "update",
            source: mutationLabel.source || "manual",
            time: mutationLabel.time,
            previousLabel: previousMutationLabel ? clone(previousMutationLabel) : null
          };
          return reduceExtensionState(current, { type: "SET_REVIEW_LABELS", videoKey: mutationKey, labels: upsert(current.manualLabels, mutationLabel), lastEdit: mutationEdit });
        }
        case "DELETE_LABEL":
        case "LABEL_DELETE": {
          var deleteKey = action.videoKey != null ? String(action.videoKey) : current.videoKey;
          var deleteId = action.eventId != null ? action.eventId : action.label && action.label.eventId;
          if (deleteId == null) return current;
          var priorDelete = (current.manualLabels || []).find(function (label) { return label && String(label.eventId) === String(deleteId); });
          return reduceExtensionState(current, { type: "SET_REVIEW_LABELS", videoKey: deleteKey, labels: without(current.manualLabels, deleteId), lastEdit: action.lastEdit || { eventId: String(deleteId), operation: "delete", source: "manual", time: priorDelete && priorDelete.time, previousLabel: priorDelete ? clone(priorDelete) : null } });
        }
        case "SET_REVIEW_LABELS": {
          var reviewKey = action.videoKey != null ? String(action.videoKey) : current.videoKey;
          var reviewLabels = copyRecords(action.labels);
          var reviewMap = copyLabelMap(current.manualLabelsByVideo);
          if (reviewKey) replaceProjection(reviewMap, reviewKey, reviewLabels);
          var reviewUndos = copyUndoMap(current.labelUndoByVideo);
          if (reviewKey && action.lastEdit) reviewUndos[reviewKey] = copyEdit(action.lastEdit);
          else if (reviewKey && action.lastEdit === null) delete reviewUndos[reviewKey];
          return initialExtensionState(Object.assign({}, current, {
            videoKey: reviewKey || current.videoKey,
            manualLabels: reviewLabels,
            manualLabelsByVideo: reviewMap,
            labelUndoByVideo: reviewUndos,
            lastEdit: action.lastEdit === undefined ? current.lastEdit : copyEdit(action.lastEdit),
            manualLabelsVersion: LABEL_STORE_VERSION
          }));
        }
        case "UNDO_LAST_LABEL":
        case "UNDO_LABEL": {
          var undoKey = action.videoKey != null ? String(action.videoKey) : current.videoKey;
          var undoEdit = action.edit || current.lastEdit || (undoKey && current.labelUndoByVideo[undoKey]);
          var undoResult = action.labels ? copyRecords(action.labels) : undoLabels(current.manualLabels, undoEdit);
          var restored = undoEdit && undoEdit.hit;
          var hits = current.hitsByVideo[undoKey] || [];
          if (restored && !hits.some(function (hit) { return hit.id === restored.id; })) current.hitsByVideo[undoKey] = hits.concat(restored);
          var undoMap = copyLabelMap(current.manualLabelsByVideo);
          var undoHistory = copyUndoMap(current.labelUndoByVideo);
          if (undoKey) { replaceProjection(undoMap, undoKey, undoResult); delete undoHistory[undoKey]; }
          return initialExtensionState(Object.assign({}, current, { videoKey: undoKey || current.videoKey, manualLabels: undoResult, manualLabelsByVideo: undoMap, labelUndoByVideo: undoHistory, lastEdit: null }));
        }
        case "SET_STALE": return Object.assign(current, { stale: Boolean(action.value) });
        case "CAMERA_CUT": return Object.assign(current, {
          seeded: false,
          stale: true,
          cameraCut: true,
          seeding: true,
          calibration: null,
          seedPoints: [],
          seedDraftPoints: [],
          seedCardPosition: null,
          calibrationError: null
        });
        case "VIDEO_RESET": return resetVideoLocalState(current, action.videoKey);
        default: return current;
      }
    }

    root.BVState = {
      defaults: defaults,
      LABEL_STORE_VERSION: LABEL_STORE_VERSION,
      UNSCOPED_LABEL_KEY: UNSCOPED_LABEL_KEY,
      initialExtensionState: initialExtensionState,
      normalizeLabel: normalizeLabel,
      normalizeLabelStore: function (input, videoKey, options) { return stateForVideo(input, videoKey, options); },
      stateForVideo: stateForVideo,
      hitsForVideo: hitsForVideo,
      labelsForVideo: labelsForVideo,
      sourceProvenanceForVideo: sourceProvenanceForVideo,
      rallyReviewForVideo: rallyReviewForVideo,
      lookupSavedReview: lookupSavedReview,
      PANEL_LAYOUT_KEYS: PANEL_LAYOUT_KEYS.slice(),
      PANEL_COLLAPSE_KEYS: PANEL_COLLAPSE_KEYS.slice(),
      panelLayoutsForVideo: panelLayoutsForVideo,
      collapsedPanelsForVideo: collapsedPanelsForVideo,
      // This is the persisted court lifecycle, separate from inference. During
      // a re-seed the prior configuration remains recoverable by Cancel, but no
      // mapped output should be treated as active until the new fit is locked.
      courtConfigurationState: courtConfigurationState,
      courtLinesForVideo: function (stateOrMap, videoKey) {
        var map = stateOrMap && stateOrMap.courtLinesByVideo ? stateOrMap.courtLinesByVideo : stateOrMap;
        return map && videoKey != null && map[String(videoKey)] === false ? false : true;
      },
      createManualEventId: createManualEventId,
      videoKeyForUrl: videoKeyForUrl,
      resetVideoLocalState: resetVideoLocalState,
      undoLabels: undoLabels,
      reduceExtensionState: reduceExtensionState
    };
  })(typeof globalThis !== "undefined" ? globalThis : window);

/* src/ui.js */
  /*
   * Small DOM implementations of the supplied design-system primitives.
   * The source components remain in design-system/components; these counterparts
   * keep the unpacked MV3 build dependency-free while consuming the same tokens.
   */
  (function (root) {
    var iconPaths = {
      racket: [["ellipse", { cx: 15, cy: 9, rx: 6, ry: 8, transform: "rotate(40 15 9)" }], ["path", { d: "M10 15L3 22M4 19L6 21M11 6L18 13M11 12L18 5" }]],
      plus: [["path", { d: "M12 4V20M4 12H20" }]],
      activity: [["path", { d: "M22 12h-4l-3 9L9 3l-3 9H2" }]],
      "arrow-left": [["path", { d: "m12 19-7-7 7-7" }], ["path", { d: "M19 12H5" }]],
      "arrow-right": [["path", { d: "m12 5 7 7-7 7" }], ["path", { d: "M5 12h14" }]],
      "pan-left": [["path", { d: "M4 12h16" }], ["path", { d: "m9 7-5 5 5 5" }], ["path", { d: "M14 7v10" }]],
      "pan-right": [["path", { d: "M4 12h16" }], ["path", { d: "m15 7 5 5-5 5" }], ["path", { d: "M10 7v10" }]],
      "interval-start": [["rect", { x: "3", y: "8", width: "18", height: "8", rx: "1" }], ["line", { x1: "11", y1: "4", x2: "11", y2: "20" }], ["line", { x1: "4", y1: "5", x2: "4", y2: "19" }]],
      "interval-end": [["rect", { x: "3", y: "8", width: "18", height: "8", rx: "1" }], ["line", { x1: "13", y1: "4", x2: "13", y2: "20" }], ["line", { x1: "20", y1: "5", x2: "20", y2: "19" }]],
      search: [["circle", { cx: 10, cy: 10, r: 7 }], ["path", { d: "m15 15 6 6" }]],
      undo: [["path", { d: "M9 14 4 9l5-5" }], ["path", { d: "M4 9h10a6 6 0 0 1 0 12h-1" }]],
      redo: [["path", { d: "m15 14 5-5-5-5" }], ["path", { d: "M20 9H10a6 6 0 0 0 0 12h1" }]],
      "zoom-in": [["circle", { cx: "11", cy: "11", r: "7" }], ["line", { x1: "11", y1: "8", x2: "11", y2: "14" }], ["line", { x1: "8", y1: "11", x2: "14", y2: "11" }], ["line", { x1: "16.5", y1: "16.5", x2: "21", y2: "21" }]],
      "zoom-out": [["circle", { cx: "11", cy: "11", r: "7" }], ["line", { x1: "8", y1: "11", x2: "14", y2: "11" }], ["line", { x1: "16.5", y1: "16.5", x2: "21", y2: "21" }]],
      check: [["path", { d: "m5 12 4 4L19 6" }]],
      clock: [["circle", { cx: "12", cy: "12", r: "10" }], ["polyline", { points: "12 6 12 12 16 14" }]],
      "chevron-down": [["path", { d: "m6 9 6 6 6-6" }]],
      "chevron-right": [["path", { d: "m9 18 6-6-6-6" }]],
      "chevron-up": [["path", { d: "m18 15-6-6-6 6" }]],
      crosshair: [["circle", { cx: "12", cy: "12", r: "10" }], ["line", { x1: "22", y1: "12", x2: "18", y2: "12" }], ["line", { x1: "6", y1: "12", x2: "2", y2: "12" }], ["line", { x1: "12", y1: "6", x2: "12", y2: "2" }], ["line", { x1: "12", y1: "22", x2: "12", y2: "18" }]],
      download: [["path", { d: "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" }], ["polyline", { points: "7 10 12 15 17 10" }], ["line", { x1: "12", y1: "15", x2: "12", y2: "3" }]],
      upload: [["path", { d: "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" }], ["polyline", { points: "17 8 12 3 7 8" }], ["line", { x1: "12", y1: "3", x2: "12", y2: "15" }]],
      external: [["path", { d: "M15 3h6v6" }], ["path", { d: "M10 14 21 3" }], ["path", { d: "M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" }]],
      filter: [["polygon", { points: "22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3" }]],
      grip: [["circle", { cx: "9", cy: "5", r: "1" }], ["circle", { cx: "15", cy: "5", r: "1" }], ["circle", { cx: "9", cy: "12", r: "1" }], ["circle", { cx: "15", cy: "12", r: "1" }], ["circle", { cx: "9", cy: "19", r: "1" }], ["circle", { cx: "15", cy: "19", r: "1" }]],
      help: [["circle", { cx: "12", cy: "12", r: "10" }], ["path", { d: "M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" }], ["line", { x1: "12", y1: "17", x2: "12.01", y2: "17" }]],
      info: [["circle", { cx: "12", cy: "12", r: "10" }], ["line", { x1: "12", y1: "16", x2: "12", y2: "12" }], ["line", { x1: "12", y1: "8", x2: "12.01", y2: "8" }]],
      layout: [["rect", { x: "3", y: "3", width: "7", height: "7" }], ["rect", { x: "14", y: "3", width: "7", height: "7" }], ["rect", { x: "14", y: "14", width: "7", height: "7" }], ["rect", { x: "3", y: "14", width: "7", height: "7" }]],
      list: [["line", { x1: "8", y1: "6", x2: "21", y2: "6" }], ["line", { x1: "8", y1: "12", x2: "21", y2: "12" }], ["line", { x1: "8", y1: "18", x2: "21", y2: "18" }], ["line", { x1: "3", y1: "6", x2: "3.01", y2: "6" }], ["line", { x1: "3", y1: "12", x2: "3.01", y2: "12" }], ["line", { x1: "3", y1: "18", x2: "3.01", y2: "18" }]],
      maximize: [["path", { d: "M8 3H5a2 2 0 0 0-2 2v3" }], ["path", { d: "M21 8V5a2 2 0 0 0-2-2h-3" }], ["path", { d: "M3 16v3a2 2 0 0 0 2 2h3" }], ["path", { d: "M16 21h3a2 2 0 0 0 2-2v-3" }]],
      pause: [["rect", { x: "6", y: "4", width: "4", height: "16" }], ["rect", { x: "14", y: "4", width: "4", height: "16" }]],
      pencil: [["path", { d: "M12 20h9" }], ["path", { d: "M16.5 3.5a2.12 2.12 0 0 1 3 3L8 18l-4 1 1-4Z" }]],
      play: [["polygon", { points: "6 3 20 12 6 21 6 3" }]],
      settings: [["path", { d: "M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.38a2 2 0 0 0-.73-2.73l-.15-.09a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" }], ["circle", { cx: "12", cy: "12", r: "3" }]],
      sliders: [["line", { x1: "4", y1: "21", x2: "4", y2: "14" }], ["line", { x1: "4", y1: "10", x2: "4", y2: "3" }], ["line", { x1: "12", y1: "21", x2: "12", y2: "12" }], ["line", { x1: "12", y1: "8", x2: "12", y2: "3" }], ["line", { x1: "20", y1: "21", x2: "20", y2: "16" }], ["line", { x1: "20", y1: "12", x2: "20", y2: "3" }], ["line", { x1: "2", y1: "14", x2: "6", y2: "14" }], ["line", { x1: "10", y1: "8", x2: "14", y2: "8" }], ["line", { x1: "18", y1: "16", x2: "22", y2: "16" }]],
      table: [["path", { d: "M3 3h18v18H3zM3 9h18M3 15h18M9 3v18" }]],
      volume: [["polygon", { points: "11 5 6 9 2 9 2 15 6 15 11 19 11 5" }], ["path", { d: "M19.07 4.93a10 10 0 0 1 0 14.14M15.54 8.46a5 5 0 0 1 0 7.07" }]],
      x: [["line", { x1: "18", y1: "6", x2: "6", y2: "18" }], ["line", { x1: "6", y1: "6", x2: "18", y2: "18" }]],
      "triangle-alert": [["path", { d: "m21.73 18-8-14a2 2 0 0 0-3.46 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z" }], ["line", { x1: "12", y1: "9", x2: "12", y2: "13" }], ["line", { x1: "12", y1: "17", x2: "12.01", y2: "17" }]]
    };

    function el(tag, attrs, children) {
      var node = document.createElement(tag);
      attrs = attrs || {};
      Object.keys(attrs).forEach(function (key) {
        var value = attrs[key];
        if (value == null) return;
        // ARIA state is string-valued. Treating true as a presence-only
        // attribute produced aria-checked="" and broke both styling and assistive
        // state; false also needs to remain explicit for switches/radios.
        if (key.slice(0, 5) === "aria-" && typeof value === "boolean") {
          node.setAttribute(key, String(value));
          return;
        }
        if (value === false) return;
        if (key === "className") node.className = value;
        else if (key === "text") node.textContent = value;
        else if (key === "style" && typeof value === "object") Object.assign(node.style, value);
        else if (key === "dataset") Object.keys(value).forEach(function (dataKey) { node.dataset[dataKey] = value[dataKey]; });
        else if (key.slice(0, 2) === "on" && typeof value === "function") node.addEventListener(key.slice(2).toLowerCase(), value);
        else if (key === "checked") node.checked = Boolean(value);
        else if (key === "disabled") node.disabled = Boolean(value);
        else if (key === "html") node.innerHTML = value;
        else node.setAttribute(key, value === true ? "" : value);
      });
      (Array.isArray(children) ? children : [children]).forEach(function (child) {
        if (child == null || child === false) return;
        node.appendChild(child.nodeType ? child : document.createTextNode(String(child)));
      });
      return node;
    }

    function svgEl(tag, attrs) {
      var node = document.createElementNS("http://www.w3.org/2000/svg", tag);
      Object.keys(attrs || {}).forEach(function (key) { node.setAttribute(key, attrs[key]); });
      return node;
    }

    var strokes = {
      Serve: "M4 3L16 7L20 17Q21 23 15 20L5 16ZM5 4L15 15M13 18L18 13",
      Clear: "M2 14Q13 -6 22 13M17 11L22 13V8", Drop: "M2 5Q15 4 16 20L12 16M16 20L19 15",
      Smash: "M2 3L22 21H15M22 21V14M2 9L10 16", "Half Smash": "M2 5L21 18H15M21 18V12",
      Lift: "M2 21Q10 1 22 5L17 2M22 5L17 9", "Net Shot": "M3 16Q12 1 18 18L13 16M18 18L20 13",
      "Net Kill": "M4 4L15 21L9 18M15 21L17 14", Push: "M3 9L19 14L14 10M19 14L13 17",
      Drive: "M2 12H22L17 7M22 12L17 17", Block: "M3 12H13L8 7M13 12L8 17M18 4V20",
      Short: "M2 17Q10 7 15 16L11 15", Flick: "M2 18L21 6L16 5M21 6L20 11", High: "M2 21Q14 -9 22 11L18 9",
      Singles: "M8 7a4 4 0 1 0 8 0a4 4 0 1 0 -8 0M4 21q0 -8 8 -8t8 8",
      Doubles: "M3 7a3 3 0 1 0 6 0a3 3 0 1 0 -6 0M15 7a3 3 0 1 0 6 0a3 3 0 1 0 -6 0M1 20q0 -7 5 -7t5 7M13 20q0 -7 5 -7t5 7"
    };
    Object.keys(strokes).forEach(function (name) { iconPaths[name] = [["path", { d: strokes[name] }]]; });
    ["To the T", "Middle", "Across", "Outside"].forEach(function (name, i) {
      iconPaths[name] = [["path", { d: "M2 3H22V21H2ZM2 15H22M12 3V15" }], ["circle", { cx: [12, 17, 5, 21][i], cy: 12, r: 2, fill: "currentColor" }]];
    });

    function icon(name, size) {
      var svg = svgEl("svg", { xmlns: "http://www.w3.org/2000/svg", width: size || 16, height: size || 16, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": "1.75", "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true", "data-bso-icon": name });
      (Object.hasOwn(iconPaths, name) ? iconPaths[name] : iconPaths.info).forEach(function (item) { var child = svgEl(item[0], item[1]); svg.appendChild(child); });
      return svg;
    }

    // Illustrations, not measured flights. The compact tips shorten both arms
    // about the endpoint; scaling the SVG would also thin the shaft.
    var shotStyle = "arrows";
    var compactShots = {
      Serve: strokes.Serve,
      Clear: "M2 10Q9 3 22 2M17.2 1.28L22 2L18 4.8",
      Drop: "M2 5Q15 4 16 20L12.8 16.8M16 20L18.4 16",
      Smash: "M2 3L22 21H16.4M22 21V15.4M2 9L10 16",
      "Half Smash": "M2 5L21 18H16.2M21 18V13.2",
      Lift: "M2 21Q10 1 22 5L18 2.6M22 5L18 8.2",
      "Net Shot": "M5 15Q10 9 14 13Q16 15 16 21M12.8 17.8L16 21L19.2 17.8",
      "Net Kill": "M4 4L15 21L10.2 18.6M15 21L16.6 15.4",
      Push: "M3 9L19 14L15 10.8M19 14L14.2 16.4",
      Drive: "M2 12H22L18 8M22 12L18 16",
      Block: "M3 12H13L9 8M13 12L9 16M18 4V20"
    };
    var serveMarks = {
      Short: "M32 9Q27 7 27 10.5C27 12.5 32 11 32 14Q32 17 27 15",
      Flick: "M27.5 15.5V8.5H32M27.5 12H31",
      High: "M27 8.5V15.5M27 12H32M32 8.5V15.5"
    };
    // Contact, curve, tip and rotation in the 40 by 26 side view.
    var sketches = {
      Serve: [10, 19, "Q20 5 29 21", 29, 21, 59],
      Flick: [10, 19, "Q28 -3 37 21", 37, 21, 69],
      High: [9, 19, "C17 -4 33 -4 38 21", 38, 21, 79],
      Clear: [3, 10, "Q15 3 37 2.5", 37, 2.5, -9],
      Drop: [3, 8, "C18 6 24 11 26 21", 26, 21, 79],
      Smash: [3, 3, "L33 21", 33, 21, 31],
      "Half Smash": [3, 5, "Q23 10 34 21", 34, 21, 45],
      Lift: [14, 20, "C19 -2 31 -2 38 21", 38, 21, 73],
      "Net Shot": [14, 18, "Q20 5 26 21", 26, 21, 69],
      "Net Kill": [16, 5, "L26 21", 26, 21, 58],
      Push: [14, 12, "Q26 10 34 21", 34, 21, 54],
      Drive: [5, 12, "L37 12", 37, 12, 0],
      Block: [5, 16, "Q20 5 26 21", 26, 21, 69]
    };

    function shotIcon(name, opts) {
      opts = opts || {};
      var style = opts.style || shotStyle;
      if (String(name).startsWith("Serve (")) name = "Serve";
      var key = String(name).replace(/ serve$/, "");
      var typed = Object.hasOwn(serveMarks, key);
      if (!typed && !Object.hasOwn(compactShots, key)) return icon("help", 17);
      var court = style === "court";
      var sketch = court || style === "net";
      var height = sketch ? (opts.inline ? 19 : 24) : 17;
      var width = sketch ? (opts.inline ? 27 : 37) : typed ? 28 : 17;
      var svg = svgEl("svg", { width: width, height: height, viewBox: sketch ? "0 0 40 26" : typed ? "0 0 40 24" : "0 0 24 24",
        fill: "none", stroke: "currentColor", "stroke-width": sketch ? 1.9 : 1.75, "stroke-linecap": "round", "stroke-linejoin": "round",
        "aria-hidden": "true", "data-bso-icon": name });
      if (!sketch) {
        svg.appendChild(svgEl("path", { d: typed ? strokes.Serve : compactShots[key] }));
        if (typed) svg.appendChild(svgEl("path", { "data-serve": key[0], d: serveMarks[key], "stroke-width": 1.2 }));
        return svg;
      }
      var [x, y, curve, endX, endY, angle] = sketches[key === "Short" ? "Serve" : key];
      if (court) {
        svg.appendChild(svgEl("rect", { width: 40, height: 26, rx: 3, fill: "var(--court-fill)", stroke: "none" }));
        svg.appendChild(svgEl("path", { d: "M2 23H38M3 20v3M14 20v3M26 20v3M37 20v3", stroke: "var(--court-line)", "stroke-width": 1 }));
      }
      svg.appendChild(svgEl("path", { "data-net": "true", d: "M20 16V23M17.5 16h5M18 23h4", stroke: court ? "var(--text-primary)" : "var(--bv-secondary)", "stroke-width": 1.6 }));
      var path = svgEl("g", { stroke: court ? "var(--lime-400)" : "currentColor" });
      path.appendChild(svgEl("circle", { cx: x, cy: y, r: 1 }));
      path.appendChild(svgEl("path", { d: `M${x} ${y}${curve}` }));
      path.appendChild(svgEl("path", { transform: `translate(${endX} ${endY}) rotate(${angle})`, d: "M-2.8 -1.6L0 0L-2.8 1.6" }));
      svg.appendChild(path);
      return svg;
    }

    function shotName(label, type) {
      if (label !== "Serve" || !type) return label || "Unlabelled";
      return Object.hasOwn(serveMarks, type) ? type + " serve" : "Serve (" + type + ")";
    }

    function playerCode(player) {
      return el("strong", { "data-review-side": /^(?:Player )?([AB])[12]?$/i.exec(player)?.[1].toUpperCase() }, [player || "Unknown"]);
    }

    function reviewState(text, tone) {
      var glyph = { approved: "check", added: "plus", corrected: "pencil", pending: "clock", failed: "triangle-alert", suggested: "crosshair" }[tone];
      return el("span", { className: "bv-review-state", "data-state": tone }, [icon(glyph || "info", 16), text]);
    }

    function field(label, attrs, options) {
      return el(options ? "select" : "input", Object.assign({}, attrs, {
        className: "bv-field " + (attrs.className || ""), "aria-label": label
      }), options);
    }

    function dismissibleHelp(trigger, container) {
      function reset() { container.setAttribute("data-dismissed", "false"); }
      trigger.addEventListener("focus", reset);
      trigger.addEventListener("mouseenter", reset);
      trigger.addEventListener("click", reset);
      trigger.addEventListener("keydown", function (event) {
        if (event.key !== "Escape" || container.getAttribute("data-dismissed") === "true") return;
        event.preventDefault();
        event.stopPropagation();
        container.setAttribute("data-dismissed", "true");
      });
    }

    function tool(name, label, opts) {
      var control = iconButton(name, label, Object.assign({ iconSize: 17 }, opts));
      control.className += " bv-tool";
      dismissibleHelp(control, control);
      control.appendChild(el("span", { className: "bv-tool-name", "aria-hidden": "true" }, [label]));
      return control;
    }

    function disclosure(label, summary, id, expanded, onClick) {
      return el("button", { className: "bv-link-button", type: "button", "aria-expanded": expanded, "aria-controls": id,
        "aria-label": (expanded ? "Collapse " : "Expand ") + label, onClick: onClick },
      [summary, icon(expanded ? "chevron-up" : "chevron-down", 16)]);
    }

    function choiceGroup(label, options, value, onChange) {
      var group = segmented(options, value, onChange, true);
      group.setAttribute("aria-label", label);
      var buttons = Array.from(group.children);
      buttons.forEach(function (control) {
        control.setAttribute("aria-label", control.textContent);
        control.setAttribute("tabindex", control.getAttribute("aria-checked") === "true" ? "0" : "-1");
        control.addEventListener("keydown", function (event) {
          var step = ["ArrowRight", "ArrowDown"].includes(event.key) ? 1 : ["ArrowLeft", "ArrowUp"].includes(event.key) ? -1 : 0;
          if (!step) return;
          event.preventDefault();
          var enabled = buttons.filter(function (item) { return !item.disabled; });
          var next = enabled[(enabled.indexOf(control) + step + enabled.length) % enabled.length];
          next.focus();
          next.click();
        });
      });
      return group;
    }

    function button(label, opts) {
      opts = opts || {};
      var children = [];
      if (opts.shot) children.push(shotIcon(opts.shot));
      else if (opts.icon) children.push(icon(opts.icon, opts.iconSize || 16));
      if (label != null && label !== "") children.push(el("span", { className: "bv-button-label" }, [label]));
      if (opts.iconRight) children.push(icon(opts.iconRight, opts.iconSize || 13));
      var attrs = { className: "bv-button " + (opts.variant || "secondary") + (opts.size ? " " + opts.size : "") + (opts.full ? " full" : "") + (opts.compact ? " compact" : ""), type: "button", disabled: opts.disabled, title: opts.title, "aria-label": opts.ariaLabel, "aria-pressed": opts.pressed, onClick: opts.onClick, style: opts.style };
      return el("button", attrs, children);
    }

    function iconButton(name, label, opts) {
      opts = opts || {};
      return el("button", { className: "bv-icon-button " + (opts.size || "") + (opts.variant || "") + (opts.active ? " active" : ""), type: "button", "aria-label": label, title: label, disabled: opts.disabled, onClick: opts.onClick }, [icon(name, opts.iconSize || 14)]);
    }

    var badgeTone = { neutral: "neutral", accent: "accent", in: "in", out: "out", warn: "warn", info: "info", unknown: "unknown", correction: "correction" };
    function badge(text, tone, uppercase) { return el("span", { className: "bv-badge " + (badgeTone[tone] || "neutral"), style: uppercase === false ? { textTransform: "none", letterSpacing: "0" } : null }, [text]); }
    function kbd(text, accent) { return el("kbd", { className: "bv-kbd" + (accent ? " accent" : "") }, [text]); }

    function confidence(value, opts) {
      opts = opts || {};
      var band = value == null ? "unknown" : value >= .75 ? "high" : value >= .45 ? "medium" : "low";
      var count = value == null ? 0 : Math.max(1, Math.round(value * 4));
      var segments = el("span", { className: "bv-confidence-segments " + band });
      for (var i = 0; i < 4; i += 1) segments.appendChild(el("i", { className: i < count ? "filled" : "" }));
      var label = opts.label ? el("span", { className: "bv-label" }, [opts.label]) : null;
      var word = band === "high" ? "sure" : band === "medium" ? "fairly sure" : band === "low" ? "not sure" : "unknown";
      var valueText = value == null ? "unknown" : (opts.showWord ? word + " " : "") + Math.round(value * 100) + "%";
      return el("span", { className: "bv-confidence " + band, title: value == null ? "confidence unknown" : "confidence " + Math.round(value * 100) + "%" }, [label, segments, (opts.showValue !== false || opts.showWord) ? el("span", { className: "bv-confidence-value" }, [valueText]) : null]);
    }

    function statusChip(state, label, detail, onClick) {
      var className = "bv-status-chip " + (state || "off");
      var node = el("div", { className: className, role: onClick ? "button" : null, tabindex: onClick ? "0" : null, onClick: onClick }, [el("span", { className: "bv-status-dot" }), el("span", { className: "bv-status-label" }, [label || (state === "live" ? "Live" : state === "ready" ? "Ready" : "Off")]), detail ? el("span", { className: "bv-status-detail" }, [detail]) : null]);
      if (onClick) node.addEventListener("keydown", function (event) { if (event.key === "Enter" || event.key === " ") onClick(event); });
      return node;
    }

    function panel(title, opts, children) {
      opts = opts || {};
      var movable = Boolean(opts.layoutId);
      var collapsed = Boolean(opts.collapsed);
      var section = el("section", {
        className: "bv-panel" + (opts.solid ? " solid" : "") + (opts.className ? " " + opts.className : "") + (movable ? " bv-panel-layout" : "") + (collapsed ? " bv-panel-collapsed" : ""),
        style: opts.style,
        "aria-label": title,
        "data-bso-panel": opts.layoutId,
        "data-bso-panel-layout": movable ? "true" : null,
        "data-bso-panel-resizable": movable && opts.resizable !== false ? "true" : "false",
        "data-bso-panel-collapsed": String(collapsed)
      });
      if (title || opts.actions) {
        var movementHelp = movable ? "Move the " + title.toLowerCase() + " panel. Drag this header or use arrow keys; Home resets the panel." : null;
        // Every movable overlay panel gets a header collapse/expand affordance.
        // A collapsed panel keeps only its header bar so it stops covering the
        // video while staying one click away from full content.
        var actions = (opts.actions || []).slice();
        if (movable && opts.collapsible !== false) {
          var collapseToggle = iconButton(collapsed ? "chevron-down" : "chevron-up", (collapsed ? "Expand " : "Collapse ") + title.toLowerCase() + " panel", {
            size: "sm",
            onClick: function (event) {
              if (event && event.stopPropagation) event.stopPropagation();
              if (opts.onToggleCollapse) opts.onToggleCollapse(!collapsed);
            }
          });
          collapseToggle.setAttribute("aria-expanded", String(!collapsed));
          collapseToggle.setAttribute("data-bso-panel-collapse", "true");
          actions.unshift(collapseToggle);
        }
        // Header dragging listens on the parent header. Explicitly fence every
        // action control at pointerdown so SVG/icon hit targets cannot be
        // retargeted into a panel move or leak to the page underneath. The
        // control's own click handler still runs normally.
        actions.forEach(function (action) {
          if (action && typeof action.addEventListener === "function") {
            action.addEventListener("pointerdown", function (event) {
              if (event && event.stopPropagation) event.stopPropagation();
            });
          }
        });
        var heading = el("header", {
          className: "bv-panel-header",
          tabindex: movable ? "0" : null,
          role: movable ? "group" : null,
          "aria-label": movable ? title + " panel header; drag to move, or use arrow keys" : null,
          "aria-keyshortcuts": movable ? "ArrowLeft ArrowRight ArrowUp ArrowDown Home" : null,
          "aria-grabbed": movable ? "false" : null,
          title: movementHelp,
          "data-bso-panel-drag-handle": movable ? "true" : null
        }, [opts.icon ? icon(opts.icon, 13) : null, title ? el("h2", {}, [title]) : null, opts.mediaTime ? el("span", { className: "bv-panel-time" + (opts.stale ? " stale" : "") }, [opts.mediaTime + (opts.stale ? " · stale" : "")]) : null, el("span", { className: "bv-panel-actions" }, actions)]);
        section.appendChild(heading);
      }
      if (!collapsed) section.appendChild(el("div", { className: "bv-panel-body", style: opts.bodyStyle }, children || []));
      if (!collapsed && opts.footer) section.appendChild(el("footer", { className: "bv-panel-footer" }, opts.footer));
      if (movable && opts.resizable !== false && !collapsed) section.appendChild(el("button", {
        className: "bv-panel-resize-handle",
        type: "button",
        "aria-label": "Resize " + title.toLowerCase() + " panel",
        "aria-keyshortcuts": "ArrowLeft ArrowRight ArrowUp ArrowDown Home",
        title: "Drag to resize. Use arrow keys for precise sizing; Home resets the size.",
        "data-bso-panel-resize-handle": "true"
      }, [icon("grip", 12)]));
      return section;
    }

    // Compact callouts (opts.tooltip) keep the standing copy to the body's first
    // sentence and open the full body in a tooltip on hover or keyboard focus,
    // so info boxes stop carrying long persistent text. Nothing is lost: the
    // summary line is keyboard-focusable and its aria-describedby points at the
    // role="tooltip" sibling that always carries the whole body. Single-sentence
    // bodies have nothing to collapse and keep the plain rendering.
    var calloutTooltipSeq = 0;
    function calloutFirstSentence(text) {
      var match = /^([\s\S]*?\.)\s+[\s\S]+$/.exec(String(text == null ? "" : text));
      return match ? match[1] : null;
    }
    function callout(tone, title, body, opts) {
      opts = opts || {};
      var iconName = tone === "warn" ? "triangle-alert" : tone === "info" ? "info" : "help";
      var fullText = String(body == null ? "" : body);
      var summary = opts.tooltip ? calloutFirstSentence(fullText) : null;
      var compact = summary !== null && summary.length < fullText.length;
      var copyChildren = [title ? el("strong", {}, [title]) : null];
      if (compact) {
        var tooltipId = "bv-callout-tooltip-" + (++calloutTooltipSeq);
        var summaryTrigger = el("span", { className: "bv-callout-body", tabindex: "0", "aria-describedby": tooltipId }, [summary]);
        copyChildren.push(summaryTrigger);
        copyChildren.push(el("span", { className: "bv-callout-tooltip", id: tooltipId, role: "tooltip" }, [fullText]));
      } else {
        copyChildren.push(el("span", { className: "bv-callout-body" }, [body]));
      }
      var content = [el("span", { className: "bv-callout-icon" }, [icon(iconName, 14)]), el("span", { className: "bv-callout-copy" }, copyChildren)];
      if (compact) dismissibleHelp(summaryTrigger, content[1]);
      if (opts.onDismiss) content.push(iconButton("x", "Dismiss", { size: "sm", onClick: opts.onDismiss }));
      var attrs = { className: "bv-callout " + (tone || "guide"), role: tone === "warn" ? "status" : null };
      if (compact) attrs["data-bso-callout-compact"] = "true";
      return el("div", attrs, content);
    }

    function stepDots(current, labels) {
      var node = el("div", { className: "bv-step-dots", "aria-label": "Court seed step " + Math.min(current + 1, 4) + " of 4" });
      for (var i = 0; i < 4; i += 1) node.appendChild(el("span", { className: "bv-step-dot " + (i < current ? "done" : i === current ? "active" : ""), title: labels && labels[i] }, [i + 1]));
      return node;
    }

    function segmented(options, value, onChange, full, valueAttribute) {
      var node = el("div", { className: "bv-segmented" + (full ? " full" : ""), role: "radiogroup" });
      options.forEach(function (option) {
        option = typeof option === "string" ? { value: option, label: option } : option;
        var attrs = { type: "button", role: "radio", "aria-checked": option.value === value, disabled: option.disabled, onClick: function () { if (onChange && !option.disabled) onChange(option.value); } };
        if (valueAttribute) attrs[valueAttribute] = option.value;
        node.appendChild(el("button", attrs, [option.icon ? icon(option.icon) : null, option.label]));
      });
      return node;
    }

    function toggle(label, description, checked, onChange, opts) {
      opts = opts || {};
      var sw = el("button", { className: "bv-toggle-switch", id: opts.id, type: "button", role: "switch", "aria-checked": Boolean(checked), disabled: opts.disabled, "aria-label": "Toggle " + label, onClick: function () { if (onChange && !opts.disabled) onChange(!checked); } }, [el("i")]);
      // A label wrapping a button can synthesize a second activation in Chrome;
      // that made one click look inert because the two toggles cancelled out.
      // The switch is the sole interactive control, so keep the copy in a
      // neutral container rather than using label activation semantics.
      return el("div", { className: "bv-toggle" + (opts.disabled ? " disabled" : "") }, [el("span", { className: "bv-toggle-copy" }, [el("strong", {}, [label]), description ? el("span", {}, [description]) : null]), sw]);
    }

    function chip(text, selected, onClick, count) { return el("button", { className: "bv-chip", type: "button", "aria-pressed": Boolean(selected), onClick: onClick }, [text, count == null ? null : el("span", { className: "bv-mono", style: { fontSize: "var(--fs-11)" } }, [count])]); }

    function stat(label, value, unit, note, accent) { return el("div", { className: "bv-stat" }, [el("span", { className: "bv-stat-label" }, [label]), el("span", { className: "bv-stat-value" + (accent ? " accent" : "") }, [value, unit ? el("small", { className: "bv-stat-unit" }, [unit]) : null]), note ? el("span", { className: "bv-stat-note" }, [note]) : null]); }

    function mixBar(segments) {
      var total = segments.reduce(function (sum, item) { return sum + item.value; }, 0) || 1;
      var bar = el("div", { className: "bv-mix-bar", role: "img", "aria-label": segments.map(function (item) { return item.label + " " + item.value; }).join(", ") });
      segments.forEach(function (item) { bar.appendChild(el("i", { style: { flex: String(item.value) + " 1 0", background: item.color || "var(--signal-unknown)" }, title: item.label + ": " + Math.round(item.value / total * 100) + "%" })); });
      var legend = el("div", { className: "bv-mix-legend" });
      segments.forEach(function (item) { legend.appendChild(el("span", { className: "bv-mix-item" }, [el("i", { className: "bv-mix-dot", style: { background: item.color || "var(--signal-unknown)" } }), item.label, el("b", {}, [Math.round(item.value / total * 100) + "%"])])); });
      return el("div", { className: "bv-mix" }, [bar, legend]);
    }

    function strokeFeedItem(stroke, onClick) {
      var unknown = stroke.status === "unclassified";
      var sourceTone = stroke.status === "corrected" ? "info" : stroke.status === "unclassified" ? "unknown" : "in";
      var player = root.BVAnalysis && root.BVAnalysis.hitter(stroke);
      var manual = ["manual", "manual-edit", "manual-correction"].includes(stroke.source);
      var sourceLabel = stroke.fixtureRow ? "fixture" : manual ? "manual" : stroke.source === "auto" ? "suggestion" : stroke.status;
      if (stroke.fixtureRow) sourceTone = "neutral";
      var row = el("div", { className: "bv-feed-row" + (stroke.selected ? " selected" : "") + (manual && !stroke.fixtureRow ? " manual" : ""), role: onClick ? "button" : null, tabindex: onClick ? "0" : null, "data-bso-event-id": stroke.eventId, "data-bso-label-source": stroke.fixtureRow ? "fixture" : stroke.source || "unknown", onClick: onClick }, [el("span", { className: "bv-feed-seq" }, [stroke.sequence]), el("span", { className: "bv-feed-player " + (!player ? "unknown" : player[0] === "B" ? "b" : "") }), el("span", { className: "bv-feed-copy" }, [el("span", { className: "bv-feed-shot" + (unknown ? " unknown" : "") }, [manual ? icon(stroke.shot) : null, unknown ? "unclassified" : stroke.shot]), el("span", { className: "bv-feed-time" }, [stroke.time || "—"]) ]), el("span", { className: "bv-feed-meta" }, [stroke.confidence !== undefined && stroke.confidence !== null ? confidence(stroke.confidence, { showValue: false }) : null, badge(sourceLabel, sourceTone)] )]);
      if (manual) {
        var copy = row.querySelector(".bv-feed-copy");
        var details = stroke.shot === "Serve" && [stroke.serveType, stroke.servePlacement].filter(Boolean).join(" · ");
        if (details) copy.appendChild(el("small", { className: "bv-serve-details" }, [details]));
        copy.appendChild(el("small", {}, [player || (root.BVAnalysis && root.BVAnalysis.exportPlayer(stroke)) || "Unknown"]));
      }
      if (onClick) row.addEventListener("keydown", function (event) { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); onClick(event); } });
      return row;
    }

    function suggestionRow(suggestion, onAccept, onCorrect) {
      return el("div", { className: "bv-suggestion" }, [el("span", { className: "bv-suggestion-copy" }, [el("span", { className: "bv-suggestion-line" }, [el("span", { className: "bv-suggestion-label" }, ["looks like"]), el("span", { className: "bv-suggestion-shot" }, [suggestion.shot]), el("span", { className: "bv-suggestion-time" }, [suggestion.time])]), confidence(suggestion.confidence, { showWord: true })]), button("Looks right", { variant: "primary", size: "sm", iconRight: null, onClick: onAccept }), button("Change it", { variant: "ghost", size: "sm", onClick: onCorrect })]);
    }

    function dimensionAxis(label, options, value, onChange) {
      return el("div", { className: "bv-axis", "data-bso-axis": label }, [el("span", { className: "bv-axis-label" }, [label]), el("span", { className: "bv-axis-options" }, options.map(function (option) { return el("button", { className: "bv-axis-option" + (option === value ? " selected" : ""), type: "button", "aria-pressed": option === value, "data-bso-axis-option": option, onClick: function () { onChange(option); } }, [option]); }))]);
    }

    function shotPicker(value, suggested, onChange) {
      var shots = ["Serve", "Clear", "Drop", "Smash", "Half Smash", "Lift", "Net Shot", "Net Kill", "Push", "Drive", "Block"];
      return el("div", { className: "bv-shot-picker" }, shots.map(function (shot, i) { var selected = value === shot; return el("button", { className: "bv-shot" + (selected ? " selected" : suggested === shot ? " suggested" : ""), type: "button", "aria-pressed": selected, "data-bso-shot": shot, onClick: function () { onChange(shot); } }, [icon(shot), shot, i < 9 ? kbd(i + 1, selected) : null]); }));
    }

    function courtDiagram(opts) {
      opts = opts || {};
      var margin = .55, width = 6.1 + margin * 2, height = 13.4 + margin * 2, svg = svgEl("svg", { viewBox: "0 0 " + width + " " + height, width: opts.renderWidth || 200, height: (opts.renderWidth || 200) * height / width, class: "bv-court", role: "img", "aria-label": opts.ariaLabel || "Canonical badminton court" });
      var X = function (x) { return x + margin; }, Y = function (y) { return y + margin; };
      svg.appendChild(svgEl("rect", { x: 0, y: 0, width: width, height: height, fill: "var(--court-fill-alt)" }));
      svg.appendChild(svgEl("rect", { x: X(0), y: Y(0), width: 6.1, height: 13.4, fill: "var(--court-fill)" }));
      function line(x1, y1, x2, y2, opacity) { svg.appendChild(svgEl("line", { x1: X(x1), y1: Y(y1), x2: X(x2), y2: Y(y2), stroke: "var(--court-line)", "stroke-width": .04, "stroke-linecap": "square", opacity: opacity == null ? 1 : opacity })); }
      line(0, 0, 6.1, 0); line(0, 13.4, 6.1, 13.4); line(0, 0, 0, 13.4); line(6.1, 0, 6.1, 13.4); line(.46, 0, .46, 13.4, .75); line(5.64, 0, 5.64, 13.4, .75); line(0, 4.72, 6.1, 4.72, .75); line(0, 8.68, 6.1, 8.68, .75); line(0, .76, 6.1, .76, .55); line(0, 12.64, 6.1, 12.64, .55); line(3.05, 0, 3.05, 4.72, .75); line(3.05, 8.68, 3.05, 13.4, .75);
      svg.appendChild(svgEl("line", { x1: X(-.28), y1: Y(6.7), x2: X(6.38), y2: Y(6.7), stroke: "var(--court-net)", "stroke-width": .07 }));
      if (opts.trajectory && opts.trajectory.length > 1) svg.appendChild(svgEl("polyline", { points: opts.trajectory.map(function (p) { return X(p.x) + "," + Y(p.y); }).join(" "), fill: "none", stroke: "var(--lime-500)", "stroke-width": .06, "stroke-linecap": "round", "stroke-dasharray": ".22 .16" }));
      if (opts.landing) { var landingColor = opts.call === "IN" ? "var(--signal-in)" : opts.call === "OUT" ? "var(--signal-out)" : "var(--signal-unknown)"; svg.appendChild(svgEl("circle", { cx: X(opts.landing.x), cy: Y(opts.landing.y), r: .34, fill: "none", stroke: landingColor, "stroke-width": .05, opacity: .55 })); svg.appendChild(svgEl("circle", { cx: X(opts.landing.x), cy: Y(opts.landing.y), r: .14, fill: landingColor })); }
      (opts.landings || []).forEach(function (p) { var color = opts.colorBy === "player" ? p.side === "b" ? "var(--player-b)" : "var(--player-a)" : p.call === "IN" ? "var(--signal-in)" : p.call === "OUT" ? "var(--signal-out)" : "var(--signal-unknown)"; svg.appendChild(svgEl("circle", { cx: X(p.x), cy: Y(p.y), r: .13, fill: p.call === "UNKNOWN" ? "transparent" : color, stroke: p.call === "UNKNOWN" ? color : "none", "stroke-width": .045, "stroke-dasharray": p.call === "UNKNOWN" ? ".09 .07" : "none", "fill-opacity": .72 })); });
      (opts.players || []).forEach(function (p) { var color = p.side === "b" ? "var(--player-b)" : "var(--player-a)"; svg.appendChild(svgEl("circle", { cx: X(p.x), cy: Y(p.y), r: .36, fill: color, opacity: .22 })); svg.appendChild(svgEl("circle", { cx: X(p.x), cy: Y(p.y), r: .19, fill: color })); });
      if (opts.labels) { var text = svgEl("text", { x: X(3.05), y: Y(-.16), "text-anchor": "middle", fill: "var(--text-faint)", "font-size": ".34", "font-family": "var(--font-mono)" }); text.textContent = "6.10 m"; svg.appendChild(text); }
      return svg;
    }

    function legend(items) { return el("div", { className: "bv-legend" }, items.map(function (item) { return el("span", { className: "bv-legend-item" }, [el("i", { className: "bv-legend-dot" + (item.dashed ? " dashed" : ""), style: item.dashed ? null : { background: item.color } }), item.label, item.value == null ? null : el("b", {}, [item.value])]); })); }

    function rallyRow(rally, rank, onReview) {
      return el("div", { className: "bv-rally-row" }, [el("span", { className: "bv-rally-rank" }, [rank]), el("span", { className: "bv-rally-index-wrap" }, [el("span", { className: "bv-rally-index" }, [rally.index == null ? "—" : rally.index]), rally.partial ? el("span", { className: "bv-mono", style: { color: "var(--signal-warn)", fontSize: "var(--fs-10)" } }, ["*"]) : null]), el("span", { className: "bv-rally-copy" }, [el("strong", {}, ["Rally " + rally.rallyId]), el("span", { className: "bv-rally-meta" }, [rally.shots + " shots · " + rally.duration])]), badge(rally.outcome, rally.outcome === "winner" ? "in" : rally.outcome === "forced error" ? "warn" : rally.outcome === "unforced error" ? "out" : "unknown"), el("button", { className: "bv-review", type: "button", onClick: function () { onReview(rally); } }, [rally.timestamp])]);
    }

    function emptyState(title, body, action, iconName) { return el("div", { className: "bv-empty" }, [el("span", { className: "bv-empty-icon" }, [icon(iconName || "info", 20)]), el("strong", {}, [title]), el("p", {}, [body]), action]); }

    function infoTip(term, body) {
      var wrapper = el("span", { style: { position: "relative", display: "inline-flex" } });
      var trigger = iconButton("help", term ? "What is " + term + "?" : "More information", { size: "sm", iconSize: 16 });
      var tooltip = el("span", { role: "tooltip", style: { display: "none", position: "absolute", zIndex: 40, width: "min(244px, 80vw)", left: "50%", bottom: "100%", padding: "9px 11px", borderRadius: "var(--radius-md)", background: "var(--ink-800)", border: "1px solid var(--border-subtle)", boxShadow: "var(--shadow-raised)", textAlign: "left" } }, [term ? el("strong", { className: "bv-label", style: { color: "var(--lime-500)" } }, [term]) : null, el("span", { style: { display: "block", marginTop: "4px", font: "var(--type-ui-sm)", fontSize: "var(--fs-12)", color: "var(--text-body)" } }, [body])]);
      function setOpen(open) {
        tooltip.style.display = open ? "block" : "none";
        if (!open) return;
        var center = wrapper.getBoundingClientRect().left + wrapper.offsetWidth / 2;
        var width = tooltip.offsetWidth;
        tooltip.style.left = Math.max(8, Math.min(center - width / 2, window.innerWidth - width - 8)) - wrapper.getBoundingClientRect().left + "px";
      }
      tooltip.id = "bv-help-" + (++calloutTooltipSeq);
      trigger.setAttribute("aria-describedby", tooltip.id);
      trigger.addEventListener("mouseenter", function () { setOpen(true); });
      wrapper.addEventListener("mouseleave", function () { if (document.activeElement !== trigger) setOpen(false); });
      trigger.addEventListener("focus", function () { setOpen(true); });
      trigger.addEventListener("blur", function () { setOpen(false); });
      trigger.addEventListener("click", function () { setOpen(true); });
      trigger.addEventListener("keydown", function (event) {
        if (event.key !== "Escape" || tooltip.style.display === "none") return;
        event.preventDefault();
        event.stopPropagation();
        setOpen(false);
      });
      wrapper.appendChild(trigger);
      wrapper.appendChild(tooltip);
      return wrapper;
    }

    function scoreBoard(rows, time, choose, scope, block) {
      var summary = time === null;
      var games = new Map();
      rows.forEach(function (row) { if (row.game && !games.has(row.game)) games.set(row.game, row); });
      var board = el("div", { className: "bv-score-board", role: "group", "aria-label": summary ? "Filter by game" : "Score at playhead" }, [
        el("div", { className: "bv-score-sides" }, ["Last marked", el("b", { className: "bv-side-a" }, ["Side A"]), el("b", { className: "bv-side-b" }, ["Side B"])])
      ]);
      function update(clock) {
        games.forEach(function (first, game) {
          var score = root.BVRallyLabeler.scoreAt(rows, game, clock);
          var column = columns.get(game);
          var label = (summary ? "Filter by Game " : "Go to first serve in Game ") + game + (score ? ", Side A " + score[0] + ", Side B " + score[1] : ", score unknown");
          if (column.button.getAttribute("aria-label") === label) return;
          column.button.setAttribute("aria-label", label);
          column.a.textContent = score ? String(score[0]) : "–";
          column.b.textContent = score ? String(score[1]) : "–";
        });
      }
      var columns = new Map();
      games.forEach(function (first, game) {
        var a = el("b"), b = el("b");
        var control = el("button", { type: "button", disabled: Boolean(block), "data-score-game": String(game), "aria-pressed": summary ? scope === game : null,
          onClick: function () { choose(first); } }, ["Game " + game, a, b]);
        columns.set(game, { button: control, a: a, b: b });
        board.appendChild(control);
      });
      if (!games.size) board.appendChild(el("div", {}, ["Score", el("b", {}, ["–"]), el("b", {}, ["–"])]));
      update(summary ? Infinity : time);
      board.updateScore = update;
      return board;
    }

    root.BVUI = { reviewState, playerCode, shotName, shotIcon, shotStyle, field, tool, disclosure, choiceGroup, scoreBoard: scoreBoard, el: el, icon: icon, button: button, iconButton: iconButton, badge: badge, kbd: kbd, confidence: confidence, statusChip: statusChip, panel: panel, callout: callout, stepDots: stepDots, segmented: segmented, toggle: toggle, chip: chip, stat: stat, mixBar: mixBar, strokeFeedItem: strokeFeedItem, suggestionRow: suggestionRow, dimensionAxis: dimensionAxis, shotPicker: shotPicker, courtDiagram: courtDiagram, legend: legend, rallyRow: rallyRow, emptyState: emptyState, infoTip: infoTip };
  })(typeof globalThis !== "undefined" ? globalThis : window);

/* src/review-tools/openings.js */
  (function (root) {
    'use strict';
    const { el, icon, button, field, playerCode, shotName, shotIcon, reviewState } = root.BVUI;
    const fields = { game: 'Scope', format: 'Format', side: 'Serving side', type: 'Serve', placement: 'Placement', reply: 'Return', third: 'Third shot' };

    // Each rally pairs a groupLabels group (ms bounds) with its scoreRows row.
    // Recheck the signature on every snapshot: a score edit need not change any shot.
    function classify(snapshot, rally) {
      const { group, score } = rally;
      const opening = root.BVAnalysis.opening(group, snapshot.videoKey, snapshot.confirmations, snapshot.pendingHits);
      const [serve, reply, third] = opening.shots;
      const current = score?.id === group.id && score.stale === false && score.eligible === true &&
        Math.round(score.bounds?.startSec * 1000) === group.start && Math.round(score.bounds?.endSec * 1000) === group.end;
      const row = {
        rally, opening, game: current ? score.game ?? null : null, format: opening.format, side: opening.side,
        type: serve?.type || '', placement: serve?.placement || '', reply: reply?.shot || '', third: third?.shot || ''
      };
      if (rally.removed) row.reason = 'Removed rally';
      else if (rally.conflict || score?.conflict) row.reason = 'Conflicting records';
      else if (!opening.confirmed) row.reason = opening.reason;
      else if (score && !current) row.reason = 'Check score';
      else if (score?.result === 'let') row.reason = 'Let';
      else if (!['A', 'B'].includes(score?.result)) row.reason = 'No result';
      else row.won = score.result === opening.side;
      return row;
    }

    function selectOutcomes(snapshot, filters = {}) {
      const patterns = new Map(), excluded = [], rows = [];
      const scope = { game: snapshot.game ?? undefined, ...snapshot.filters, ...filters };
      for (const rally of snapshot.rallies) {
        const row = classify(snapshot, rally);
        if (Object.keys(fields).some(key => scope[key] !== undefined && scope[key] !== row[key])) continue;
        rows.push(row);
        if (row.reason) excluded.push(row);
        if (!row.opening.signature || rally.removed || rally.conflict) continue;
        // Match scope pools games; a blank service detail is a value, not a wildcard.
        const key = JSON.stringify([row.format, row.side, row.type, row.placement, row.reply, row.third]);
        if (!patterns.has(key)) patterns.set(key, { key, rows: [], matches: [], wins: 0, losses: 0, decided: 0 });
        const pattern = patterns.get(key);
        pattern.matches.push(row);
        if (!row.opening.confirmed) continue;
        pattern.rows.push(row);
        if (!row.reason) {
          pattern.decided++;
          if (row.won) pattern.wins++;
          else pattern.losses++;
        }
      }
      return { rows, excluded, patterns: [...patterns.values()].filter(p => p.rows.length).sort((a, b) => b.decided - a.decided) };
    }

    function time(ms) {
      if (!Number.isSafeInteger(ms) || ms < 0) return 'Time unknown';
      return root.BVRallyLabeler.formatSeconds(ms / 1000);
    }

    function title(row) { return 'Rally ' + (row.rally.number ?? row.rally.group.id); }
    function result(row) { return row.reason || (row.won ? 'Won' : 'Lost'); }
    function controls(row, actions) {
      if (row.rally.removed || row.rally.conflict) return null;
      const buttons = [];
      function add(action, label, glyph) {
        if (action) buttons.push(button(label, { icon: glyph, ariaLabel: label + ' — ' + title(row), onClick: () => action(row.rally) }));
      }
      add(actions.openEditor, 'Open editor', 'pencil');
      add(actions.bookmark, 'Bookmark', 'plus');
      add(actions.goToServe, 'Go to serve', 'play');
      return buttons.length ? el('div', { className: 'bo-actions' }, buttons) : null;
    }

    function contacts(row) {
      const group = row.rally.group;
      return group.items.map(({ record }) => ({
        id: record.eventId, player: root.BVAnalysis.hitter(record.original), label: shotName(record.label, record.original?.serveType),
        ms: record.startSec == null ? NaN : Math.round(record.startSec * 1000)
      }));
    }

    function pendingNotes(snapshot, row) {
      const { start, end } = row.rally.group;
      return (snapshot.pendingHits || []).filter(hit => hit.timeMs >= start && hit.timeMs < end)
        .map(hit => el('div', {}, [reviewState('Pending hit at ' + time(hit.timeMs), 'pending')]));
    }

    // Bookmarks can compare incomplete rallies. Re-resolve both IDs against this
    // snapshot rather than using a display number or the previous selection's data.
    function renderComparison(snapshot, ids, actions = {}) {
      const pair = ids.map(id => snapshot.rallies.find(r => r.group.id === id));
      if (pair.length !== 2 || pair[0] === pair[1] || pair.some(r => !r || r.removed || r.conflict)) {
        return el('p', { role: 'status' }, ['Choose two different available rallies.']);
      }
      const rows = pair.map(r => classify(snapshot, r));
      const lists = rows.map(contacts);
      const count = Math.max(1, ...lists.map(list => list.length));
      const heads = rows.map(row => el('div', {}, [
        el('strong', {}, [title(row)]), ' — ', row.reason || `${row.side} ${result(row).toLowerCase()} on serve`, controls(row, actions),
        ...pendingNotes(snapshot, row)
      ]));
      const columns = lists.map((list, i) => el('ol', {
        'aria-label': title(rows[i]) + ' shots', style: { gridArea: `2 / ${i + 1} / span ${count}` }
      }, Array.from({ length: count }, (_, n) => {
        const shot = list[n];
        return el('li', { 'data-event-id': shot?.id }, shot ? [
          playerCode(shot.player), ' ', shotIcon(shot.label), shot.label,
          el('div', { className: 'bo-clock' }, [icon('clock', 13), time(shot.ms)])
        ] : ['No shot recorded']);
      })));
      return el('section', { className: 'bv-openings bo-compare', 'aria-label': 'Compare by shot number' }, [...heads, ...columns]);
    }

    function choice(label, options, value, change) {
      const select = field(label, { onChange: () => change(options[select.selectedIndex][0]) },
        options.map(([key, text]) => el('option', { selected: key === value }, [text])));
      return el('label', {}, [label, select]);
    }

    function drillDown(snapshot, pattern, actions) {
      const rows = pattern.matches;
      const list = el('div', { className: 'bo-list' });
      function show(filter) {
        const matches = rows.filter(row => filter === 'All' || (row.reason ? 'Excluded' : result(row)) === filter);
        list.replaceChildren(...matches.map(row => {
          const label = title(row) + ' at ' + time(row.rally.group.start);
          const game = row.game ? 'Game ' + row.game : 'No game marked';
          return el('div', { className: 'bo-row' }, [
            actions.select ? button(label, { onClick: () => actions.select(row.rally) }) : el('span', {}, [label]),
            el('span', {}, [game]), el('span', {}, row.opening.shots.flatMap((s, i) => [i ? ' → ' : '', playerCode(s.player)])),
            el('strong', {}, [result(row)]), controls(row, actions)
          ]);
        }));
      }
      const options = ['All', ...new Set(rows.map(row => row.reason ? 'Excluded' : result(row)))];
      show('All');
      const content = [choice('Show rallies', options.map(v => [v, v]), 'All', show), list];
      const decided = rows.filter(row => !row.reason);
      if (decided.length >= 2) {
        const first = decided.find(row => row.won) || decided[0];
        const second = decided.find(row => row.won !== first.won) || decided[1];
        const pair = [first, second];
        const output = el('div', { 'aria-live': 'polite' });
        const picks = pair.map((selected, i) => choice(i ? 'Second rally' : 'First rally',
          decided.map(row => [row, title(row) + ' — ' + result(row)]), selected, row => {
            pair[i] = row;
            output.replaceChildren();
          }));
        const compare = button('Compare', { icon: 'layout', onClick: () => {
          output.replaceChildren(renderComparison(snapshot, pair.map(row => row.rally.group.id), actions));
          if (pair[0] !== pair[1]) actions.compare?.(...pair.map(row => row.rally));
        } });
        content.unshift(el('div', { className: 'bo-actions' }, [...picks, compare]), output);
      }
      return content;
    }

    function render(snapshot, actions = {}) {
      const filters = { game: snapshot.game ?? undefined, ...snapshot.filters };
      const all = selectOutcomes({ ...snapshot, game: null, filters: {} }).rows;
      const output = el('div', {});
      const status = el('div', { role: 'status' });
      function refresh() {
        const { patterns, excluded, rows } = selectOutcomes(snapshot, filters);
        status.textContent = rows.length ? `${patterns.length} ${patterns.length === 1 ? 'opening' : 'openings'} across ${rows.length} ${rows.length === 1 ? 'rally' : 'rallies'}` : 'No rallies match these filters.';
        const views = patterns.map(pattern => {
          const { wins, losses, decided, rows } = pattern;
          const { side, format, type, placement, reply, third } = rows[0];
          const headline = decided ? `${wins} of ${decided} won, ${losses} lost` : 'No decided points';
          const details = el('details', {}, [el('summary', {}, [
            el('strong', {}, [headline]), decided > 0 && decided < 5 ? ' (small sample)' : '',
            el('div', {}, [format + ', ' + side + ' serves: ', shotIcon(shotName('Serve', type)), type ? shotName('Serve', type) : 'Serve (type unknown)', ', ', placement || 'placement unknown',
              ' → ', shotIcon(reply), reply, ' → ', shotIcon(third), third]),
            `${rows.length} confirmed, ${pattern.matches.length - decided} excluded`
          ])]);
          details.addEventListener('toggle', () => {
            if (details.open && details.children.length === 1) details.append(...drillDown(snapshot, pattern, actions));
          });
          return details;
        });
        if (excluded.length) {
          const counts = new Map();
          for (const row of excluded) {
            const reason = row.reason.startsWith('Label the hit at ') ? 'Pending hit' : row.reason;
            counts.set(reason, (counts.get(reason) || 0) + 1);
          }
          views.push(el('details', {}, [el('summary', {}, [`All exclusions (${excluded.length}): `,
            [...counts].map(([reason, n]) => `${reason} (${n})`).join(', ')]),
            ...excluded.map(row => el('div', { className: 'bo-row' }, [el('strong', {}, [title(row)]), reviewState(row.reason, ['Let', 'Removed rally'].includes(row.reason) ? 'neutral' : 'pending'), controls(row, actions)]))]));
        }
        output.replaceChildren(...views);
      }
      const filterControls = [];
      for (const [key, label] of Object.entries(fields)) {
        const values = [...new Set(all.map(row => row[key]))];
        if (filters[key] !== undefined && !values.includes(filters[key])) values.push(filters[key]);
        if (values.length < 2 && filters[key] === undefined && (key !== 'game' || !values[0])) continue;
        const options = values.map(value => [value, key === 'game' ? value ? 'Game ' + value : 'No game marked' : value || 'Not marked']);
        options.unshift([undefined, key === 'game' ? 'Match' : 'All']);
        filterControls.push(choice(label, options, filters[key], value => {
          filters[key] = value;
          refresh();
          actions.filter?.({ ...filters });
        }));
      }
      refresh();
      return el('section', { className: 'bv-openings', 'aria-label': 'Opening outcomes' }, [
        el('h3', {}, [icon('racket'), ' Points won on serve']),
        el('div', { className: 'bo-filters' }, filterControls), status, output
      ]);
    }

    root.BVOpenings = { selectOutcomes, renderComparison, render };
  })(globalThis);

/* src/review-tools/doubles.js */
  (function (root) {
    "use strict";

    const roles = { partner: "Partner", server: "Server", unknown: "Unknown hitter" };
    const formations = { "front-back": "Front and back", "side-by-side": "Side by side", unsure: "Not sure" };

    function teammate(id) {
      return typeof id === "string" && /^[AB][12]$/.test(id) ? id[0] + (id[1] === "1" ? "2" : "1") : null;
    }

    // Openings owns filters and results. Its excluded unknown hitters can be
    // supplied separately because they cannot normally pass opening confirmation.
    function split(snapshot) {
      const groups = { partner: [], server: [], unknown: [] };
      function add(row, excluded) {
        if (row.format !== "Doubles") return;
        const server = row.shots[0]?.player;
        const hitter = row.shots[2]?.player;
        let role = "unknown";
        if (!excluded && teammate(server) && server[0] === row.side) {
          if (hitter === server) role = "server";
          if (hitter === teammate(server)) role = "partner";
        }
        groups[role].push(row);
      }
      snapshot.eligibleOpenings.forEach(row => add(row, false));
      (snapshot.unknownHitters || []).forEach(row => add(row, true));
      return Object.entries(groups).filter(([, rows]) => rows.length).map(([role, rows]) => ({
        role, rows, wins: role === "unknown" ? null : rows.filter(row => row.servingWon).length
      }));
    }

    // A new save version guards writes, not reads: unrelated saves must not
    // orphan notes. Compare the effective interval and opening instead of its number.
    function reference(snapshot, row) {
      const shots = row.shots.slice(0, 3);
      if (shots.length !== 3 || new Set(shots.map(s => s.id)).size !== 3 || shots.some(s => !s.id)) return null;
      return { videoKey: snapshot.videoKey, reviewId: snapshot.reviewId, rallyId: row.rallyId,
        startMs: row.startMs, endMs: row.endMs,
        opening: JSON.stringify(shots.map(s => [s.id, s.player, s.shot, s.start, s.end, s.type, s.placement])) };
    }

    function annotation(snapshot, row) {
      const ref = reference(snapshot, row);
      const note = snapshot.annotations?.doubles?.[row.rallyId];
      if (!ref || !note || !Object.keys(ref).every(key => note.ref?.[key] === ref[key])) return null;
      const target = note.suggestedTarget;
      return {
        formation: Object.hasOwn(formations, note.formation) ? note.formation : null,
        suggestedTarget: target && target.player === teammate(row.shots[2].player) &&
          [target.x, target.y].every(n => Number.isFinite(n) && n >= 0 && n <= 1) ? target : null
      };
    }

    const clamp = n => Math.max(0, Math.min(1, n));
    // Half-court fractions from the serving pair's perspective, facing the net:
    // x runs left to right, y from net to baseline, regardless of camera end.
    function courtPoint(rect, x, y) {
      return { x: clamp((x - rect.left) / rect.width), y: clamp((y - rect.top) / rect.height) };
    }

    function targetEditor(ui, player, name, initial, edit) {
      const el = ui.el;
      const court = ui.courtDiagram();
      // Crop BVUI's padded 6.10 x 13.40 m diagram at its net and doubles lines.
      court.setAttribute("viewBox", "0.55 7.25 6.1 6.7");
      court.setAttribute("aria-hidden", "true");
      const marker = el("span", { className: "bv-doubles-marker", "aria-hidden": true });
      const pad = el("button", { type: "button", className: "bv-doubles-pad" }, [court, marker]);
      const status = el("output");
      const clear = ui.button("Clear target", { icon: "x", onClick() { commit(null); pad.focus(); } });
      let saved = initial, pointer = null;
      function paint(point) {
        marker.hidden = !point;
        if (point) {
          marker.style.left = point.x * 100 + "%";
          marker.style.top = point.y * 100 + "%";
        }
      }
      function show() {
        paint(saved);
        clear.disabled = !saved;
        status.textContent = saved ? `${Math.round(saved.x * 100)}% from left, ${Math.round(saved.y * 100)}% from net` : "No target";
        pad.setAttribute("aria-label", `Suggested target for ${name}. ${status.textContent}. Enter to centre, arrows to move, Delete to clear.`);
      }
      function commit(point) {
        const suggestedTarget = point ? { player, x: point.x, y: point.y } : null;
        if (edit({ suggestedTarget }) !== false) saved = suggestedTarget;
        show();
      }
      const position = e => courtPoint(pad.getBoundingClientRect(), e.clientX, e.clientY);
      pad.onpointerdown = e => {
        if (pointer !== null || e.button !== 0) return;
        pad.setPointerCapture(e.pointerId);
        pointer = e.pointerId;
        paint(position(e));
      };
      pad.onpointermove = e => { if (pointer === e.pointerId) paint(position(e)); };
      pad.onpointerup = e => {
        if (pointer !== e.pointerId) return;
        pointer = null;
        commit(position(e));
      };
      pad.onpointercancel = pad.onlostpointercapture = e => {
        if (pointer !== e.pointerId) return;
        pointer = null;
        paint(saved);
      };
      pad.onclick = e => { if (e.detail === 0) commit({ x: .5, y: .5 }); };
      pad.onkeydown = e => {
        const delta = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
        if (!delta && e.key !== "Delete" && e.key !== "Backspace") return;
        e.preventDefault();
        e.stopPropagation();
        const { x, y } = saved || { x: .5, y: .5 };
        commit(delta ? { x: clamp(x + delta[0] / 20), y: clamp(y + delta[1] / 20) } : null);
      };
      show();
      return el("div", { className: "bv-doubles-target" }, [pad, el("div", {}, [
        el("strong", {}, [ui.reviewState(`Suggested cover for ${name}`, "suggested")]),
        el("p", {}, ["Serving pair facing the net at the top. Tap, drag or use arrow keys. This is a suggestion, not a tracked position."]), status, clear
      ])]);
    }

    function render(snapshot, actions) {
      const groups = split(snapshot);
      if (!groups.length) return null;
      const ui = root.BVUI, el = ui.el;
      const name = id => snapshot.playerNames?.[id] || id;
      const heading = el("summary", {}, [ui.icon("racket", 16), " Doubles: who played the third shot?"]);
      const filters = el("div", { className: "bv-doubles-filters" });
      const detail = el("div", { className: "bv-doubles-detail" });
      const view = el("details", { className: "bv-doubles" }, [heading, filters, detail]);
      const selected = groups.find(g => g.rows.some(r => r.rallyId === snapshot.selectedRallyId));
      view.open = !!snapshot.doublesOpen;

      function picker(label, rows, current, onChange) {
        const select = ui.field(label, {}, rows.map(row => el("option", { value: row.rallyId }, [
          `Rally ${row.number} · ${row.shots[2]?.shot || "Third shot"}${typeof row.servingWon === "boolean" ? row.servingWon ? " · Won" : " · Lost" : ""}`
        ])));
        select.value = current.rallyId;
        select.onchange = () => onChange(rows.find(r => String(r.rallyId) === select.value));
        return el("label", {}, [label, select]);
      }

      function inspect(group, notify) {
        const row = group.current;
        detail.setAttribute("data-review-row", "doubles:" + row.rallyId);
        filters.childNodes.forEach((button, i) => button.setAttribute("aria-pressed", String(group === groups[i])));
        const point = picker("Rally", group.rows, row, next => {
          group.current = next;
          inspect(group, true);
          detail.querySelector("select").focus();
        });
        detail.replaceChildren(point);
        if (group.role === "unknown") {
          detail.append(el("p", {}, ["Check the hitters before comparing this rally."]));
        } else {
          const server = row.shots[0].player, hitter = row.shots[2].player, other = teammate(hitter);
          detail.append(el("strong", {}, [`${name(server)} served. ${name(hitter)} played shot three.`]));
          const opposite = groups.find(g => g.role !== group.role && g.role !== "unknown");
          if (opposite) {
            detail.append(el("div", { className: "bv-doubles-pair" }, [
              picker(`Compare with ${roles[opposite.role].toLowerCase()}`, opposite.rows, opposite.current, next => { opposite.current = next; }),
              ui.button("Compare", { icon: "layout", onClick: () => actions.compare(row.rallyId, opposite.current.rallyId) })
            ]));
          }
          const ref = reference(snapshot, row);
          if (ref) {
            const note = annotation(snapshot, row);
            const edit = patch => actions.annotate({ ref, version: snapshot.version, patch });
            const formation = ui.field("Formation you saw at shot three", { onChange: e => {
              if (edit({ formation: e.target.value || null }) === false) e.target.value = note?.formation || "";
            } }, [
              el("option", { value: "" }, ["Not marked"]),
              ...Object.entries(formations).map(([value, text]) => el("option", { value }, [text]))
            ]);
            formation.value = note?.formation || "";
            detail.append(el("label", {}, ["Formation you saw at shot three", formation]),
              targetEditor(ui, other, name(other), note?.suggestedTarget, edit));
          }
        }
        if (notify) actions.select(row.rallyId);
      }
      groups.forEach(group => {
        const { role, wins, rows } = group;
        group.current = rows.find(row => row.rallyId === snapshot.selectedRallyId) || rows[0];
        const count = wins === null ? `${rows.length} excluded` : `${wins}/${rows.length} won`;
        filters.append(ui.button(`${roles[role]} · ${count}`, { onClick: () => inspect(group, true) }));
      });
      inspect(selected || groups[0], false);
      return view;
    }

    root.BVDoubles = { split, reference, annotation, courtPoint, render };
  })(globalThis);

/* src/review-tools/bookmarks.js */
  (function (root) {
    'use strict';

    const limit = 3;
    const questionLimit = 120;

    // reviewId identifies a review incarnation, not its mutable write version.
    // The host checks the context again at dispatch and before committing an edit.
    function context(snapshot) {
      const { videoKey, reviewId, version } = snapshot;
      return { videoKey, reviewId, version };
    }

    function reference(snapshot, rally) {
      const { intervalId, startMs, endMs } = rally;
      return { reviewId: snapshot.reviewId, intervalId, startMs, endMs };
    }

    function sameReference(a, b) {
      return a.reviewId === b.reviewId && a.intervalId === b.intervalId &&
        a.startMs === b.startMs && a.endMs === b.endMs;
    }

    function project(snapshot) {
      const saved = snapshot.annotations?.bookmarks;
      const list = saved && saved.videoKey === snapshot.videoKey ? saved : { items: [], question: '' };
      const rows = list.items.map(ref => {
        const rally = snapshot.rallies.find(r => r.intervalId === ref.intervalId);
        if (!rally) return { ref, status: 'missing' };
        if (!snapshot.reviewId || !sameReference(ref, reference(snapshot, rally))) return { ref, status: 'stale' };
        const incomplete = rally.complete !== true || rally.pendingHits?.length > 0;
        return { ref, rally, status: incomplete ? 'incomplete' : 'current' };
      });
      return { rows, question: list.question || '' };
    }

    function name(rally) {
      return `Rally ${rally.number}`;
    }

    function time(ms) {
      return root.BVRallyLabeler.formatSeconds(ms / 1000).replace(/\.000$/, '');
    }

    function edit(snapshot, actions, change) {
      actions.editAnnotation(context(snapshot), 'bookmarks', change);
    }

    // Mount beside a rally in either host view. A stale ID is not a toggle for its replacement.
    function renderToggle(snapshot, actions, intervalId) {
      const ui = root.BVUI;
      const rally = snapshot.rallies.find(r => r.intervalId === intervalId);
      if (!rally || !snapshot.reviewId) return null;
      const { rows } = project(snapshot);
      const existing = rows.find(row => row.ref.intervalId === intervalId);
      const feedback = ui.el('span', { role: 'status' });
      const button = ui.button(existing?.rally ? 'Remove bookmark' : 'Bookmark', {
        size: 'sm', icon: existing?.rally ? 'check' : 'plus',
        ariaLabel: existing?.rally ? `Remove bookmark for ${name(rally)}` : `Bookmark ${name(rally)}`,
        onClick() {
          if (existing && !existing.rally) {
            feedback.textContent = 'Reconnect the old bookmark in Bookmarks first.';
          } else if (!existing && rows.length >= limit) {
            feedback.textContent = 'Three rallies bookmarked. Remove one to make room.';
          } else {
            const items = rows.filter(row => row !== existing).map(row => row.ref);
            if (!existing) items.push(reference(snapshot, rally));
            edit(snapshot, actions, { items });
          }
        }
      });
      return ui.el('span', { className: 'bv-bookmark-toggle', 'data-review-row': 'bookmark:' + intervalId }, [button, feedback]);
    }

    function reconnect(snapshot, rows, row, replace) {
      const { el, button } = root.BVUI;
      const candidates = snapshot.rallies.filter(rally => !rows.some(other =>
        other !== row && other.ref.intervalId === rally.intervalId));
      if (!snapshot.reviewId || !candidates.length) return null;
      const picker = root.BVUI.field(`New rally for bookmark at ${time(row.ref.startMs)}`, {}, [
        el('option', { value: '' }, 'Choose rally'),
        ...candidates.map(rally => el('option', { value: rally.intervalId }, `${name(rally)} at ${time(rally.startMs)}`))
      ]);
      const connect = button('Reconnect', { size: 'sm', disabled: true, onClick() {
        const rally = candidates.find(r => r.intervalId === picker.value);
        if (rally) replace(rows.map(other => other === row ? reference(snapshot, rally) : other.ref));
      } });
      picker.addEventListener('change', () => { connect.disabled = !picker.value; });
      return el('div', { className: 'bv-mark-line' }, [el('label', {}, ['New rally', picker]), connect]);
    }

    function comparison(snapshot, actions, rows) {
      const { el, button } = root.BVUI;
      const available = rows.filter(row => row.rally);
      if (available.length < 2) return null;
      const pairs = available.flatMap((first, i) => available.slice(i + 1).map(second =>
        button(`${first.rally.number} and ${second.rally.number}`, {
          size: 'sm', ariaLabel: `Compare ${name(first.rally)} and ${name(second.rally)}`,
          onClick: () => actions.compare(context(snapshot), [first.ref, second.ref])
        })));
      return el('div', { className: 'bv-mark-line' }, ['Compare rallies', ...pairs]);
    }

    function render(snapshot, actions) {
      const { el, button, tool, icon } = root.BVUI;
      const { rows, question } = project(snapshot);
      const replace = items => edit(snapshot, actions, { items });
      function move(row, delta) {
        const items = rows.map(other => other.ref);
        const index = items.indexOf(row.ref);
        items.splice(index, 1);
        items.splice(index + delta, 0, row.ref);
        replace(items);
      }
      function entry(row, index) {
        const { ref, rally, status } = row;
        const stamp = time(ref.startMs);
        const label = rally ? name(rally) : `Bookmark at ${stamp}`;
        const winner = { A: 'Side A won', B: 'Side B won', let: 'Let' };
        const result = rally?.scoreValid && rally.result ? winner[rally.result] || rally.result : 'Result unknown';
        return el('li', { 'data-review-row': 'bookmark:' + ref.intervalId }, [
          el('div', { className: 'bv-mark-line' }, [
            rally && el('strong', {}, label), icon('clock', 14), el('span', {}, stamp),
            rally ? result : root.BVUI.reviewState(status === 'missing' ? 'Rally missing' : 'Rally changed', 'pending'),
            status === 'incomplete' && el('strong', {}, 'Incomplete')
          ]),
          !rally && reconnect(snapshot, rows, row, replace),
          el('div', { className: 'bv-mark-line' }, [
            rally && button('Open editor', { size: 'sm', icon: 'pencil', ariaLabel: `Open editor for ${label}`,
              onClick: () => actions.openEditor(context(snapshot), ref) }),
            index > 0 && tool('chevron-up', `Move ${label} up`, { onClick: () => move(row, -1) }),
            index < rows.length - 1 && tool('chevron-down', `Move ${label} down`, { onClick: () => move(row, 1) }),
            tool('x', `Remove ${label}`, { onClick: () => replace(rows.filter(r => r !== row).map(r => r.ref)) })
          ])
        ]);
      }
      function practiceQuestion() {
        if (actions.question) return button('Practice question in Match summary', { icon: 'pencil', onClick: actions.question });
        const count = el('span', {}, `${question.length}/${questionLimit}`);
        const field = el('textarea', { className: 'bv-field', rows: 2, maxlength: questionLimit, spellcheck: 'false' });
        field.value = question;
        field.addEventListener('input', () => {
          count.textContent = `${field.value.length}/${questionLimit}`;
          actions.draft?.(field.value, question);
        });
        field.addEventListener('change', () => {
          if (field.value !== question && field.value.length <= questionLimit) edit(snapshot, actions, { question: field.value });
        });
        actions.restore?.(field, count, question);
        return el('label', {}, [el('span', { className: 'bv-mark-line' }, ['Practice question (optional)', count]), field]);
      }
      return el('section', { className: 'bv-bookmarks', 'aria-label': 'Bookmarks' }, [
        el('div', { className: 'bv-mark-line' }, [icon('list'), el('strong', {}, 'Bookmarks'), `${rows.length} of ${limit}`, el('span', {}, 'Private')]),
        practiceQuestion(),
        rows.length ? el('ol', {}, rows.map(entry)) : 'Bookmark a rally in the match to review it here.',
        comparison(snapshot, actions, rows),
        el('div', { className: 'bv-mark-line' }, [
          snapshot.canUndoBookmarks && button('Undo', { size: 'sm', icon: 'undo', onClick: () => actions.undoBookmarks(context(snapshot)) }),
          rows.length > 0 && button('Clear bookmarks', { size: 'sm', variant: 'ghost', onClick: () => replace([]) })
        ])
      ]);
    }

    root.BVBookmarks = { render, renderToggle, project };
  })(globalThis);

/* src/review-tools/errors.js */
  (function (root) {
    "use strict";

    const calls = { unsure: "Not sure", unforced: "Unforced", forced: "Forced" };
    const known = value => typeof value === "string" && value.trim() !== "";
    const side = value => value === "A" || value === "B";
    const matches = (saved, current) => saved && Object.keys(current).every(key => saved[key] === current[key]);

    // The host normalizes reviewed intervals and current score rows. Review identity
    // changes on replacement, not on each edit to a private annotation.
    function identity(snapshot, rally) {
      const { videoKey, reviewId } = snapshot;
      const { id: rallyId, startMs, endMs, result } = rally;
      return { videoKey, reviewId, rallyId, startMs, endMs, result };
    }

    function reference({ eventId, timeMs, side, hitter, label }) {
      return { eventId, timeMs, side, hitter, label };
    }

    function evidence(rally) {
      const shots = rally.shots || [];
      const seen = new Set(), ambiguous = new Set();
      // Pending contacts can make a timestamp ambiguous but cannot supply a label.
      for (const shot of shots.concat(rally.pendingHits || [])) {
        for (const key of [shot.eventId, shot.timeMs]) {
          if (seen.has(key)) ambiguous.add(key);
          seen.add(key);
        }
      }
      // Hitter codes are canonical across changes of ends; display names are not identities.
      return shots.map((shot, i) => ({ ...reference(shot), number: i + 1, valid: shot.valid }))
        .filter(s => s.valid === true && known(s.eventId) && !ambiguous.has(s.eventId) &&
          Number.isSafeInteger(s.timeMs) && !ambiguous.has(s.timeMs) && s.timeMs >= rally.startMs &&
          s.timeMs < rally.endMs && side(s.side) && known(s.hitter) &&
          s.hitter === root.BVAnalysis.hitter({ player: s.hitter }) && s.hitter[0] === s.side &&
          root.BVAnalysis.families.includes(s.label));
    }

    function inspect(snapshot, rally) {
      const key = identity(snapshot, rally);
      const saved = rally.annotations?.error;
      const eligible = [key.videoKey, key.reviewId, key.rallyId].every(known) &&
        Number.isSafeInteger(key.startMs) && key.startMs >= 0 && Number.isSafeInteger(key.endMs) &&
        key.endMs > key.startMs && rally.reviewed === true && rally.scoreValid === true && side(key.result);
      const canClear = eligible && Boolean(matches(saved, { videoKey: key.videoKey, reviewId: key.reviewId, rallyId: key.rallyId }));
      const shots = eligible ? evidence(rally) : [];
      const choices = shots.filter(s => s.side !== key.result);
      const miss = matches(saved, key) ? choices.find(s => matches(saved.miss, reference(s))) : undefined;
      const call = miss && Object.hasOwn(calls, saved.call) ? saved.call : null;
      const opponents = miss && call === "forced" ? shots.filter(s =>
        s.side === key.result && s.hitter.length === miss.hitter.length && s.timeMs < miss.timeMs) : [];
      const pressure = opponents.find(s => matches(saved.pressure, reference(s)));
      const stale = Boolean(saved && (!miss || (saved.pressure && !pressure) || (saved.call != null && !call)));
      return { key, eligible, canClear, choices, miss, call, opponents, pressure, stale };
    }

    function select(snapshot) {
      const counts = { forced: 0, unforced: 0, unsure: 0, unreviewed: 0 };
      const rows = snapshot.rallies.map(rally => inspect(snapshot, rally));
      for (const row of rows) {
        if (row.miss) counts[row.call || "unreviewed"]++;
      }
      const index = rows.findIndex(row => row.key.rallyId === snapshot.rallyId);
      const next = rows.slice(index + 1).concat(rows.slice(0, Math.max(0, index)))
        .find(row => row.miss && !row.call);
      return { current: rows[index], counts, next: next?.key };
    }

    // The host checks snapshot version and evidence before applying a proposal.
    // Undefined rejects the edit; null removes just the error annotation, never a shot or the point result.
    function edit(snapshot, change) {
      const rally = snapshot.rallies.find(r => r.id === snapshot.rallyId);
      if (!rally) return;
      const row = inspect(snapshot, rally);
      if (!row.eligible) return;
      if (change.type === "clear") return row.canClear ? null : undefined;
      if (change.type === "miss") {
        const shot = row.choices.find(s => s.eventId === change.eventId);
        if (shot) return { ...row.key, miss: reference(shot), call: null, pressure: null };
        return;
      }
      if (!row.miss) return;
      const note = { ...row.key, miss: reference(row.miss), call: row.call, pressure: null };
      if (change.type === "call" && Object.hasOwn(calls, change.call)) {
        return { ...note, call: change.call, pressure: change.call === "forced" && row.pressure ? reference(row.pressure) : null };
      }
      if (change.type === "pressure" && row.call === "forced") {
        if (change.eventId === null) return note;
        const shot = row.opponents.find(s => s.eventId === change.eventId);
        if (shot) return { ...note, pressure: reference(shot) };
      }
    }

    function describe(shot) {
      const ms = shot.timeMs;
      const minutes = String(Math.floor(ms / 60000)).padStart(2, "0");
      const seconds = ((ms % 60000) / 1000).toFixed(3).padStart(6, "0");
      return `Shot ${shot.number}  ${shot.hitter} ${shot.label}  ${minutes}:${seconds}`;
    }

    function render(snapshot, actions) {
      const { el, button } = root.BVUI;
      const { current: row, counts, next } = select(snapshot);
      const group = (...children) => el("div", { className: "bv-errors-row" }, children);
      const view = el("section", { className: "bv-errors", "aria-label": "Errors" });
      const save = change => {
        const value = edit(snapshot, change);
        if (value !== undefined) actions.setError(row.key, value);
      };
      const rally = snapshot.rallies.find(r => r.id === snapshot.rallyId);
      if (row?.stale) view.append(el("strong", { role: "status" }, root.BVUI.reviewState("The rally or its shots changed. Check the miss and pressure shot again.", "pending")));
      if (!row?.eligible) {
        view.append("Choose a reviewed rally with a confirmed winner.");
      } else {
        view.append(group(el("strong", {}, `Rally ${rally.number}`), `Side ${row.key.result} won`));
        if (row.canClear && !row.miss) {
          view.append(button("Remove miss", { variant: "ghost", onClick: () => save({ type: "clear" }) }));
        }
        if (!row.choices.length) view.append("No confirmed shot to mark as a miss.");
        else {
          const picker = root.BVUI.field("Which shot was missed?", { onChange: event => {
            const eventId = event.target.value;
            save(eventId ? { type: "miss", eventId } : { type: "clear" });
          } }, [el("option", { value: "" }, row.miss ? "Remove miss" : "Mark a miss…"),
            ...row.choices.map(s => el("option", { value: s.eventId, selected: s === row.miss }, describe(s)))]);
          view.append(el("label", {}, ["Which shot was missed?", picker]));
        }
        if (row.miss) {
          view.append(group(...Object.entries(calls).map(([call, label]) => button(label, {
            pressed: call === row.call, onClick: () => save({ type: "call", call })
          }))));
          if (row.call === "forced") {
            view.append(row.opponents.length ? "Pressure shot (optional)" : "No earlier opponent shot confirmed.");
            if (row.opponents.length > 3) {
              view.append(root.BVUI.field("Pressure shot", { onChange: event =>
                save({ type: "pressure", eventId: event.target.value || null })
              }, [el("option", { value: "" }, row.pressure ? "Remove pressure shot" : "Choose a shot…"),
                ...row.opponents.map(s => el("option", { value: s.eventId, selected: s === row.pressure }, describe(s)))]));
            } else {
              for (const shot of row.opponents) {
                const linked = shot === row.pressure;
                view.append(button(describe(shot), { shot: shot.label, pressed: linked,
                  onClick: () => save({ type: "pressure", eventId: linked ? null : shot.eventId }) }));
              }
            }
            if (row.pressure) view.append(button("Select pressure shot", { icon: "crosshair", variant: "ghost",
              onClick: () => actions.selectShot(row.key, row.pressure.eventId) }));
          }
        }
      }
      const totals = group(...Object.entries({ ...calls, unreviewed: "Not reviewed" }).map(([key, label]) =>
        el("span", {}, [label + " ", el("b", {}, counts[key])])));
      totals.setAttribute("role", "status");
      view.append(totals, group(
        next && button("Next unreviewed miss", { iconRight: "arrow-right", onClick: () => actions.selectRally(next) }),
        snapshot.canUndoError && button("Undo", { icon: "undo", onClick: () => actions.undoError() })
      ));
      return view;
    }

    root.BVReviewErrors = { select, edit, render };
  })(globalThis);

/* src/review-tools/rally-check.js */
  (function (root) {
    "use strict";

    // Review prompts, not detection thresholds. One second catches a nearby stroke
    // but can include a practice swing. Twelve seconds also catches ordinary pauses
    // between points; shorter gaps without an edge hit deliberately stay quiet.
    const EDGE_MS = 1000;
    const GAP_MS = 12000;
    const id = value => typeof value === "string" && value.trim().length > 0;
    const range = ({ startMs, endMs }) => ({ startMs, endMs });
    const valid = value => value && Number.isSafeInteger(value.startMs) && Number.isSafeInteger(value.endMs) &&
      value.startMs >= 0 && value.startMs < value.endMs;
    const within = (value, outer) => valid(value) && value.startMs >= outer.startMs && value.endMs <= outer.endMs;
    const byTime = (a, b) => a.atMs - b.atMs;

    // The host supplies saved effective (not preview) bounds for all active rallies,
    // including pending ones. shots and pendingHits are disjoint saved event lists.
    function inspect(snapshot) {
      if (!snapshot) return null;
      const { videoKey, reviewId, version, window, rallies, shots, pendingHits, breaks = [] } = snapshot;
      if (!id(videoKey) || !id(reviewId) || typeof version !== "string" || !valid(window) ||
          ![rallies, shots, pendingHits, breaks].every(Array.isArray)) return null;
      const rows = rallies.slice().sort((a, b) => a?.startMs - b?.startMs);
      const ids = new Set();
      for (const [i, row] of rows.entries()) {
        if (!within(row, window) || !id(row.id) || ids.has(row.id) || rows[i - 1]?.endMs > row.startMs) return null;
        ids.add(row.id);
      }
      const events = new Set();
      const hits = [];
      for (const hit of [...shots, ...pendingHits]) {
        if (!id(hit?.eventId)) continue;
        if (events.has(hit.eventId)) return null;
        events.add(hit.eventId);
        if (!Number.isSafeInteger(hit.atMs) ||
            hit.atMs < window.startMs || hit.atMs >= window.endMs) continue;
        if (hit.rallyId == null) hits.push({ eventId: hit.eventId, atMs: hit.atMs, label: hit.label || "Unlabelled hit" });
      }
      hits.sort(byTime);
      const checks = [];
      let cursor = 0;
      // As in BVAnalysis.groupLabels, a shared endpoint belongs to the later row.
      for (let i = 0; i <= rows.length; i++) {
        const left = rows[i - 1], right = rows[i];
        const startMs = left?.endMs ?? window.startMs, endMs = right?.startMs ?? window.endMs;
        const nearby = [], before = [], after = [];
        while (cursor < hits.length && hits[cursor].atMs < endMs) {
          const hit = hits[cursor++];
          if (hit.atMs < startMs) continue;
          nearby.push(hit);
          const toStart = endMs - hit.atMs, fromEnd = hit.atMs - startMs;
          // Attribute a hit only once in a short gap. A serve is never evidence
          // that the previous point's finish was cut off.
          const serve = hit.label === "Serve";
          if (right && toStart <= EDGE_MS && (serve || !left || toStart <= fromEnd)) before.push(hit);
          else if (left && !serve && fromEnd <= EDGE_MS) after.push(hit);
        }
        function edge(row, kind, evidence) {
          if (!evidence.length) return;
          checks.push({ kind, rallyId: row.id, saved: range(row), hits: evidence });
        }
        edge(left, "end", after);
        if (left && right && endMs - startMs >= GAP_MS) {
          const gap = { videoKey, reviewId, leftId: left.id, rightId: right.id, startMs, endMs };
          if (!breaks.some(mark => Object.keys(gap).every(key => mark?.[key] === gap[key]))) {
            checks.push({ kind: "gap", gap, hits: nearby });
          }
        }
        edge(right, "start", before);
      }
      return checks;
    }

    // Keep the ticket from preview start through save. The serialized editor writer
    // still has to compare its version and evidence at commit, not just at click.
    function ticketFor(snapshot, check) {
      const { videoKey, reviewId, version } = snapshot;
      return { videoKey, reviewId, version, check };
    }

    function request(snapshot, ticket, type, bounds, fields) {
      if (!snapshot || !ticket || snapshot.videoKey !== ticket.videoKey || snapshot.reviewId !== ticket.reviewId || snapshot.version !== ticket.version) return null;
      const expected = JSON.stringify(ticket.check);
      const check = inspect(snapshot)?.find(item => JSON.stringify(item) === expected);
      if (!check) return null;
      const action = { type, ...ticketFor(snapshot, check) };
      if (type === "select") return action;
      if (check.kind === "gap") {
        if (type === "markBreak") return action;
        if (type !== "addPending" || !within(bounds, check.gap)) return null;
        return { ...action, bounds: range(bounds), status: "pending" };
      }
      if (type === "preview") return action;
      if (!["adjust", "save"].includes(type) || !within(bounds, snapshot.window)) return null;
      if (snapshot.rallies.some(row => row.id !== check.rallyId && row.startMs < bounds.endMs && bounds.startMs < row.endMs)) return null;
      if (type === "save") {
        if (bounds.startMs === check.saved.startMs && bounds.endMs === check.saved.endMs) return null;
        if (!fields) return null;
        const { comment, verifier, verifiedAt } = fields;
        action.evidence = { comment, verifier, verifiedAt };
        if (root.BVRallyLabeler.missingMetadataFields(action.evidence).length) return null;
      }
      return { ...action, bounds: range(bounds), recheckOpening: true, recheckResult: true };
    }

    // The host retains the exact accepted preview action as activePreview(). A
    // separate hit save can change the version without replacing this draft. Only
    // discarding that same draft may bypass the saved evidence and version guard.
    function timeline(ticket, actions) {
      let closed = false;
      function send(type, bounds, fields) {
        if (closed || actions.activePreview() !== ticket) return false;
        const current = actions.current();
        if (current?.videoKey !== ticket.videoKey || current.reviewId !== ticket.reviewId) return false;
        const action = type === "cancel" ? { type, ...ticketFor(ticket, ticket.check) } : request(current, ticket, type, bounds, fields);
        if (!action || actions.dispatch(action) === false) return false;
        if (type === "cancel" || type === "save") closed = true;
        return true;
      }
      return {
        adjust: bounds => send("adjust", bounds),
        nudge(bounds, edge, deltaMs) {
          if (!valid(bounds) || !["start", "end"].includes(edge) || ![-100, 100].includes(deltaMs)) return false;
          const key = edge + "Ms";
          return send("adjust", { ...bounds, [key]: bounds[key] + deltaMs });
        },
        cancel: () => send("cancel"),
        save: (bounds, fields) => send("save", bounds, fields)
      };
    }

    // History is match-scoped rather than warning-scoped: saving can remove the
    // selected warning. Bind the editor toolbar to the new snapshot after each edit.
    function history(snapshot, actions) {
      const { videoKey, reviewId, version } = snapshot;
      function send(type) {
        const current = actions.current();
        if (!current || current.videoKey !== videoKey || current.reviewId !== reviewId || current.version !== version) return false;
        return actions.dispatch({ type, videoKey, reviewId, version }) !== false;
      }
      return { undo: () => send("undo"), redo: () => send("redo") };
    }

    function clock(ms) {
      return root.BVRallyLabeler.formatSeconds(ms / 1000).replace(/0{1,2}$/, "");
    }

    // actions.current reads the latest saved snapshot. actions.dispatch selects
    // without seeking or opens the existing timeline with the ticket above. Its
    // drag, keyboard and 0.1 s controls pass proposed bounds through request;
    // cancel, undo and redo remain available there even after a warning disappears.
    function render(snapshot, actions) {
      const ui = root.BVUI;
      const checks = inspect(snapshot);
      const panel = ui.el("section", { className: "bv-rally-check", "aria-label": "Rally check" });
      const status = ui.el("div", { role: "status" });
      if (!checks?.length) {
        status.textContent = checks ? "No cuts or gaps flagged." : "Check rally times and shot records on the timeline.";
        panel.appendChild(status);
        return panel;
      }
      const key = check => JSON.stringify(check.gap ?? [check.rallyId, check.kind]);
      const select = ui.el("select", { className: "bv-field", "aria-label": "Timing to check" }, checks.map(check => {
        const row = snapshot.rallies.find(item => item.id === check.rallyId);
        const title = row ? `Rally ${row.number ?? row.id} ${check.kind}` : `${(check.gap.endMs - check.gap.startMs) / 1000} s gap`;
        return ui.el("option", { value: key(check) }, [title + " at " + clock(row ? row[check.kind + "Ms"] : check.gap.startMs)]);
      }));
      const body = ui.el("div", { className: "bv-check-body" });
      let selected;
      function show(check, navigate) {
        const ticket = ticketFor(snapshot, check);
        function send(type, bounds) {
          const action = request(actions.current(), ticket, type, bounds);
          if (!action) {
            status.textContent = "Timing or shots changed. Reopen Rally check.";
            return false;
          }
          status.textContent = "";
          if (type === "select") action.selectedCheckKey = key(check);
          return actions.dispatch(action, type === "preview" ? timeline(action, actions) : undefined) !== false;
        }
        if (navigate && !send("select")) {
          select.value = key(selected);
          return;
        }
        selected = check;
        const { gap, saved, hits, kind } = check;
        const span = gap || saved;
        const title = gap ? "Break or missing rally?" : kind === "end" ? "Finish cut short?" :
          hits.some(hit => hit.label === "Serve") ? "Serve cut off?" : "Start cut short?";
        const controls = ui.el("div", { className: "bv-check-actions" });
        function button(label, icon, type, bounds, variant) {
          controls.appendChild(ui.button(label, { icon, size: "sm", variant, onClick: () => send(type, bounds) }));
        }
        if (gap) {
          button("Show on timeline", "clock", "select", null, "primary");
          button("Mark break", "pause", "markBreak");
          button("Add pending rally", "plus", "addPending", gap);
        } else button("Preview timing", "clock", "preview", null, "primary");
        const describe = hit => `${hit.label} at ${clock(hit.atMs)}`;
        const list = ui.el("div", {}, [hits.slice(0, 3).map(describe).join(", ") || "No saved hits in this gap."]);
        if (hits.length > 3) {
          list.appendChild(ui.el("details", {}, [
            ui.el("summary", {}, [`Show ${hits.length - 3} more`]),
            ui.el("div", {}, [hits.slice(3).map(describe).join(", ")])
          ]));
        }
        body.replaceChildren(ui.el("strong", {}, [title]),
          ui.el("div", {}, [(gap ? "Gap " : "Saved cut ") + clock(span.startMs) + "–" + clock(span.endMs)]),
          list, controls);
      }
      select.addEventListener("change", () => show(checks[select.selectedIndex], true));
      const initial = checks.find(item => key(item) === snapshot.selectedCheckKey) || checks[0];
      select.value = key(initial);
      show(initial, false);
      panel.append(ui.el("label", {}, ["Timing to check", select]), body, status);
      return panel;
    }

    root.BVRallyCheck = { inspect, ticketFor, request, timeline, history, render };
  })(globalThis);

/* src/review-tools/match.js */
  (function (root) {
    'use strict';
    const ms = seconds => Math.round(seconds * 1000);
    // Extension storage may reorder object keys, but bookmark order is meaningful.
    function same(a, b) {
      if (a === b) return true;
      if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
      const keys = Object.keys(a);
      return keys.length === Object.keys(b).length && keys.every(k => Object.hasOwn(b, k) && same(a[k], b[k]));
    }

    function snapshot(raw, videoKey, scope) {
      const doc = root.BVState.lookupSavedReview(raw, videoKey, scope).document;
      if (!doc) return null;
      const api = root.BVRallyLabeler, analysis = root.BVAnalysis;
      const notes = raw.reviewNotesByVideo?.[videoKey];
      const annotations = notes?.schema === 1 ? notes : {};
      const reviewId = JSON.stringify([doc.source.id, raw.reviewEpochs?.[videoKey] || '']);
      const records = analysis.normalizeManualLabels(raw, { videoKey, manualScope: analysis.videoScope(videoKey), fixtureRows: root.BVFixtures.strokes });
      const scores = api.scoreRows(doc, raw.scoresByVideo?.[videoKey]);
      const rows = api.shotRows(doc, false);
      const groups = analysis.groupLabels(rows, records).groups;
      const byId = new Map(groups.map(g => [g.id, g]));
      const rallies = scores.filter(row => row.bounds).map(score => {
        const { id, number, bounds, eligible, result } = score;
        const startMs = ms(bounds.startSec), endMs = ms(bounds.endSec);
        const group = byId.get(id) || { id, start: startMs, end: endMs, items: [] };
        return { id, intervalId: id, number, startMs, endMs, score, group, conflict: !byId.has(id),
          reviewed: eligible, complete: eligible, scoreValid: eligible && !score.stale, result,
          shots: [], pendingHits: [], annotations: { error: annotations.errors?.[id] } };
      });
      const owners = new Map();
      for (const rally of rallies) for (const item of rally.group.items) owners.set(item.record, rally);
      const shots = records.filter(r => !r.invalidStart && Number.isFinite(r.startSec)).map(record => {
        const owner = owners.get(record), hitter = analysis.hitter(record.original), atMs = ms(record.startSec);
        const shot = { eventId: record.eventId, timeMs: atMs, atMs, hitter, side: hitter?.[0], label: record.label,
          rallyId: owner?.id, valid: !!owner && !record.invalidEnd };
        owner?.shots.push(shot);
        return shot;
      });
      const pendingHits = root.BVState.hitsForVideo(raw, videoKey).map(hit => {
        const owner = rallies.find(r => hit.timeMs >= r.startMs && hit.timeMs < r.endMs);
        const event = { eventId: hit.id, atMs: hit.timeMs, timeMs: hit.timeMs, rallyId: owner?.id };
        owner?.pendingHits.push(event);
        return event;
      });
      for (const rally of rallies) rally.shots.sort((a, b) => a.timeMs - b.timeMs);
      const range = doc.source.reviewWindow;
      return { videoKey, reviewId, version: raw.matchVersions?.[videoKey] || '', revision: annotations.revision || 0,
        confirmations: raw.openingsByVideo?.[videoKey] || {}, annotations, breaks: annotations.breaks || [],
        rallies, shots, pendingHits, window: { startMs: ms(range.startSec), endMs: ms(range.endSec) } };
    }

    function doubles(match) {
      const eligibleOpenings = [], unknownHitters = [];
      for (const row of root.BVOpenings.selectOutcomes(match).rows) {
        const { rally, opening, format, side, won } = row;
        const item = { rallyId: rally.id, number: rally.number, startMs: rally.startMs, endMs: rally.endMs,
          shots: opening.shots, format, side, servingWon: won };
        if (!row.reason) eligibleOpenings.push(item);
        else if (rally.reviewed && format === 'Doubles' && opening.shots.length === 3 && !opening.shots[2].player) unknownHitters.push(item);
      }
      return { ...match, eligibleOpenings, unknownHitters };
    }

    function context(match) {
      const { videoKey, reviewId, version, revision, confirmations } = match;
      return { videoKey, reviewId, version, revision, confirmations };
    }

    function ref(match, rally) {
      return { reviewId: match.reviewId, intervalId: rally.id, startMs: rally.startMs, endMs: rally.endMs };
    }

    // The worker and the editor must distinguish a rejected stale write from a
    // storage failure on the same base, including note-only changes to a gap.
    function matchesEditBase(raw, message) {
      const { key, reviewBase, previous, checks, replacement, gaps } = message;
      if (previous !== (raw.matchVersions?.[key] || '') || !same(checks, raw.openingsByVideo?.[key] || {})) return false;
      if (reviewBase && !same(reviewBase, [raw.reviewEpochs?.[key] || '', raw.rallyReviewsByVideo?.[key] || null])) return false;
      if (replacement) {
        const saved = raw.reviewNotesByVideo?.[key];
        if ((saved?.revision || 0) !== replacement.base || (saved && saved.schema !== 1)) return false;
      }
      if (!gaps?.length) return true;
      const match = snapshot(raw, key, 'specified');
      const available = match && root.BVRallyCheck.inspect(match);
      return gaps.every(({ gap }) => available?.some(item => item.gap && same(item.gap, gap)));
    }

    // Reconstruct proposals from the worker's saved evidence, not the sender's view.
    function update(match, command) {
      if (!match || !same(context(match), command.context)) return null;
      const { kind, id, value } = command;
      const notes = { ...match.annotations, schema: 1, revision: match.revision + 1 };
      if (kind === 'bookmarks') {
        const list = notes.bookmarks?.videoKey === match.videoKey ? notes.bookmarks : { videoKey: match.videoKey, items: [], question: '' };
        const { items = list.items, question = list.question } = value;
        if (!Array.isArray(items) || items.length > 3 || new Set(items.map(i => i.intervalId)).size !== items.length ||
            typeof question !== 'string' || question.length > 120) return null;
        if (command.remove && !same(items, notes.previousBookmarks)) return null;
        if (!command.remove && !items.every(item => list.items.some(old => same(old, item)) || match.rallies.some(r => same(ref(match, r), item)))) return null;
        if (command.remove) delete notes.previousBookmarks;
        else notes.previousBookmarks = list.items;
        notes.bookmarks = { videoKey: match.videoKey, items, question };
      } else if (kind === 'breaks') {
        if (!root.BVRallyCheck.inspect({ ...match, breaks: [] })?.some(check => check.gap && same(check.gap, value))) return null;
        notes.breaks = match.breaks.filter(gap => !same(gap, value));
        if (!command.remove) notes.breaks.push(value);
      } else if (kind === 'doubles') {
        const row = doubles(match).eligibleOpenings.find(r => r.rallyId === id && r.format === 'Doubles');
        if (!row || !value.ref || !same(root.BVDoubles.reference(match, row), value.ref)) return null;
        const old = root.BVDoubles.annotation(match, row);
        const { formation = old?.formation ?? null, suggestedTarget = old?.suggestedTarget ?? null } = value.patch;
        const target = suggestedTarget && { player: suggestedTarget.player, x: suggestedTarget.x, y: suggestedTarget.y };
        const note = { ref: value.ref, formation, suggestedTarget: target };
        notes.doubles = { ...notes.doubles, [id]: note };
        if (!same(root.BVDoubles.annotation({ ...match, annotations: notes }, row), { formation, suggestedTarget: target })) return null;
      } else if (kind === 'errors') {
        const rally = match.rallies.find(r => r.id === id);
        if (!rally) return null;
        const probe = { ...match, rallyId: id, rallies: [{ ...rally, annotations: { error: value } }] };
        const row = root.BVReviewErrors.select(probe).current;
        if (!row.eligible || !same(row.key, command.key)) return null;
        notes.errors = { ...notes.errors };
        if (value === null) delete notes.errors[id];
        else {
          if (row.stale || !row.miss) return null;
          const normalized = root.BVReviewErrors.edit(probe, { type: 'miss', eventId: row.miss.eventId });
          if (row.call) Object.assign(normalized, root.BVReviewErrors.edit(probe, { type: 'call', call: row.call }));
          if (!same(normalized, value)) return null;
          notes.errors[id] = normalized;
        }
      } else return null;
      return notes;
    }
    root.BVMatchTools = { snapshot, doubles, context, ref, update, same, matchesEditBase };
  })(globalThis);

/* src/review-tools/view.js */
  (function (root) {
    'use strict';
    const { snapshot, doubles, context, ref, same } = root.BVMatchTools;
    const { el, button, icon, field, reviewState } = root.BVUI;

    function questionState(question, saved) {
      if (!question) return { phase: 'clean' };
      const { base, draft, submitted, result } = question;
      if (submitted !== undefined && result === undefined) return { phase: 'pending', text: 'Saving…', tone: 'pending' };
      if (draft === saved) return result && submitted === draft
        ? { phase: 'saved', text: 'Practice question saved.', tone: 'approved' } : { phase: 'clean' };
      if (base !== saved) return { phase: 'conflict', text: 'Question changed in another tab. Saved: ' + (saved || '(empty)'), tone: 'failed' };
      if (submitted === draft && result === false) return { phase: 'rejected', text: 'Practice question not saved.', tone: 'failed' };
      return { phase: 'editing', text: 'Unsaved practice question', tone: 'pending' };
    }

    function create(host) {
      let local = {};
      // Both hosts replace the review subtree on storage notifications, sometimes before the reply.
      const announcer = el('div', { className: 'bv-sr-only', role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true' });
      function announce(text) { announcer.textContent = text; }
      function rememberFocus(panel, page) {
        const selector = 'button,select,textarea,summary';
        function identity(node) {
          const row = node.closest('[data-review-row]');
          let action = node.getAttribute('data-focus-action') || node.getAttribute('aria-label');
          if (node.closest('.bv-bookmark-toggle')) action = 'toggle';
          else if (node.classList.contains('bv-doubles-pad')) action = 'target';
          else if (node.tagName === 'TEXTAREA') action = 'question';
          else if (!action) action = node.closest('label')?.firstChild?.textContent || node.textContent;
          return [node.tagName, row?.getAttribute('data-review-row'), action];
        }
        panel.addEventListener('focusin', e => { page.focus = identity(e.target); });
        panel.addEventListener('focusout', e => {
          if (e.relatedTarget && !panel.contains(e.relatedTarget)) page.focus = null;
        });
        if (page.focus) queueMicrotask(() => {
          if (!panel.isConnected || page !== local || page.busy || !page.focus) return;
          const matches = Array.from(panel.querySelectorAll(selector)).filter(node => same(identity(node), page.focus));
          const fallback = panel.querySelector('[aria-label="Rally to bookmark"]');
          const [tag, row, action] = page.focus;
          if (matches.length === 1 && !matches[0].disabled) matches[0].focus({ preventScroll: true });
          else if (tag === 'BUTTON') {
            if (row?.startsWith('error:') || action === 'retry:errors') panel.querySelector('[aria-label="Review a miss"]')?.focus();
            else if (['Save question', 'Retry question', 'Use saved question'].includes(action)) panel.querySelector('textarea')?.focus();
            else if (['Undo break', 'Mark break', 'retry:breaks'].includes(action)) panel.querySelector('summary')?.focus();
            else if (['Clear target', 'retry:doubles'].includes(action)) panel.querySelector('.bv-doubles-pad')?.focus();
            else if (action === 'retry:formation') panel.querySelector('[aria-label="Formation you saw at shot three"]')?.focus();
            else if (page.open.Bookmarks && (row?.startsWith('bookmark:') || ['Undo', 'Clear bookmarks', 'retry:bookmarks'].includes(action) || action.startsWith('Bookmark —'))) fallback?.focus();
          }
        });
      }
      function mount(raw, videoKey, selected, game) {
        const match = snapshot(raw, videoKey, host.editor ? 'specified' : 'active');
        if (!match) return null;
        if (local.review !== match.reviewId || local.video !== videoKey) {
          local = { review: match.reviewId, video: videoKey, open: { Bookmarks: !host.editor && root.location?.hash === '#bookmarks' }, undo: {}, filters: {} };
        }
        const page = local;
        if (page.game !== game) { page.game = game; page.filters = { ...page.filters, game }; }
        match.game = game;
        match.filters = page.filters;
        const panel = el('div', { className: host.editor ? 'bv-match-tools bv-product' : 'bv-match-tools' });
        function busy(value) {
          panel.inert = value;
          panel.setAttribute('aria-busy', String(value));
        }
        busy(!!page.busy);
        const status = el('div');
        function notice(text, tone = 'pending') {
          page.notice = text;
          page.tone = tone;
          status.replaceChildren(...(text ? [reviewState(text, tone)] : []));
          if (panel.isConnected && !panel.inert && local === page) announce(text);
          return false;
        }
        if (page.notice) {
          status.replaceChildren(reviewState(page.notice, page.tone));
          if (page.tone === 'approved') page.notice = '';
        }
        const savedQuestion = match.annotations.bookmarks?.question || '';
        const feedback = el('div', { className: 'bv-mark-line' });
        function questionConflict() {
          return questionState(page.question, savedQuestion).phase === 'conflict';
        }
        const restoredDraft = page.question?.draft;
        function showQuestion() {
          const { phase, text, tone } = questionState(page.question, savedQuestion);
          feedback.replaceChildren();
          if (text) feedback.appendChild(reviewState(text, tone));
          if (phase === 'conflict') {
            feedback.appendChild(button('Use saved question', { onClick() { page.question = null; host.refresh(); } }));
          } else if (phase === 'rejected' || (phase === 'editing' && page.question.draft === restoredDraft)) {
            // Restoring value programmatically resets the browser's change-on-blur baseline.
            const retry = phase === 'rejected';
            const action = button(retry ? 'Retry note' : 'Save question', { icon: retry ? 'redo' : 'check', onClick() {
              return page.question && save('bookmarks', { question: page.question.draft });
            } });
            action.setAttribute('data-focus-action', retry ? 'Retry question' : 'Save question');
            feedback.appendChild(action);
          }
          if (page.question && page.question.announced !== text) {
            announce(text || '');
            page.question.announced = text;
          }
          if (phase === 'clean' || phase === 'saved') page.question = null;
        }
        function save(kind, value, id, key, undo = false) {
          if (page !== local || !host.ready(match) || page.busy) return notice('Finish the current save first.');
          if (kind === 'bookmarks' && value.question !== undefined && questionConflict()) return false;
          const command = { context: context(match), kind, value, id, key, remove: undo };
          const next = root.BVMatchTools.update(match, command);
          if (!next) return notice('Check the latest rally before saving.');
          const old = match.annotations;
          const previous = kind === 'bookmarks' ? old.bookmarks || { items: [], question: '' } :
            kind === 'errors' ? old.errors?.[id] || null : value;
          page.busy = true;
          busy(true);
          announce('');
          const questionOnly = kind === 'bookmarks' && !undo && value.question !== undefined;
          if (questionOnly) {
            page.question.submitted = value.question;
            page.question.result = undefined;
            showQuestion();
          } else notice('Saving…');
          function finish(ok) {
            page.busy = false;
            if (questionOnly) {
              page.question.result = !!ok;
            } else if (!ok) {
              page.failed = command;
              notice('Not saved. Check the latest rally and try again.', 'failed');
            } else {
              page.failed = null;
              const saved = { bookmarks: 'Bookmarks saved.', errors: 'Miss review saved.', doubles: 'Doubles note saved.', breaks: 'Break saved.' };
              notice(undo ? 'Change undone.' : saved[kind], 'approved');
            }
            if (ok) page.undo[kind] = undo ? null : { previous, id, key, after: next[kind] };
            if (local === page) {
              busy(false);
              if (!questionOnly) announce(page.notice);
              host.refresh();
            }
          }
          try {
            chrome.runtime.sendMessage({ type: 'REVIEW_NOTE', key: videoKey, command }, ok => finish(!chrome.runtime.lastError && ok));
          } catch {
            finish(false);
            return false;
          }
          return true;
        }
        function canUndo(kind) {
          const item = page.undo[kind];
          if (kind === 'bookmarks' && questionConflict()) return false;
          return item && same(item.after, match.annotations[kind]) && Boolean(root.BVMatchTools.update(match, {
            context: context(match), kind, value: item.previous, id: item.id, key: item.key, remove: true
          }));
        }
        function undo(kind) {
          const item = page.undo[kind];
          return canUndo(kind) && save(kind, item.previous, item.id, item.key, true);
        }
        function fold(name, glyph, build) {
          const box = el('details', {}, [el('summary', {}, [icon(glyph), ' ' + name])]);
          function show() {
            page.open[name] = box.open;
            if (box.open && box.children.length === 1) box.appendChild(build());
          }
          box.addEventListener('toggle', show);
          if (page.open[name]) { box.open = true; show(); }
          panel.appendChild(box);
        }
        function pick(label, current, onPick) {
          const select = field(label, { onChange: e => onPick(e.target.value) }, match.rallies.map(r =>
            el('option', { value: r.id }, `Rally ${r.number} · ${root.BVRallyLabeler.formatSeconds(r.startMs / 1000)}`)));
          select.value = current;
          return select;
        }
        function open(rally, seek = false) {
          if (!rally || !host.ready(match)) return notice('Check the current rally first.');
          return host.open(rally, match, seek, notice);
        }
        const actions = { openEditor: r => open(r), goToServe: r => open(r, true) };
        const marks = {
          question: host.question,
          draft(text, saved) {
            if (page.tone === 'approved') {
              status.replaceChildren();
              page.tone = null;
              page.notice = '';
            }
            page.question ??= { base: saved };
            page.question.draft = text;
            showQuestion();
          },
          restore(field, count) {
            if (!page.question) return;
            field.value = page.question.draft;
            count.textContent = `${field.value.length}/120`;
            showQuestion();
          },
          editAnnotation: (_, kind, value) => {
            // A native change may fire while the old focused subtree is being removed.
            if (value.question !== undefined && (page !== local || page.panel !== panel ||
                questionState(page.question, savedQuestion).phase !== 'editing')) return;
            return save(kind, value);
          },
          undoBookmarks: () => undo('bookmarks'),
          openEditor: (_, link) => open(match.rallies.find(r => same(link, ref(match, r)))),
          compare: (_, refs) => compare(...refs.map(link => link.intervalId))
        };
        const comparison = el('div', { tabindex: '-1' });
        function compare(a, b) {
          const origin = panel.getRootNode().activeElement;
          comparison.replaceChildren(root.BVOpenings.renderComparison(match, [a, b], actions),
            button('Close comparison', { icon: 'x', onClick() {
              comparison.replaceChildren();
              origin?.focus();
            } }));
          comparison.focus();
        }
        if (host.editor) {
          fold('Rally check', 'clock', () => {
            const box = el('div', {}, [host.check(match, gap => save('breaks', gap))]);
            if (canUndo('breaks')) box.appendChild(button('Undo break', { icon: 'undo', onClick: () => undo('breaks') }));
            return box;
          });
        } else {
          const roles = el('div');
          function drawRoles() {
            const split = doubles(match);
            const view = root.BVDoubles.render({ ...split, selectedRallyId: page.role, doublesOpen: page.open.roles }, {
              compare, select: id => { page.role = id; }, annotate: value => {
                page.role = value.ref.rallyId;
                return save('doubles', value, page.role);
              }
            });
            if (view) view.addEventListener('toggle', () => { page.open.roles = view.open; });
            roles.replaceChildren(...(view ? [view] : []));
          }
          panel.appendChild(root.BVOpenings.render(match, { ...actions, select: r => host.select(r.id),
            bookmark(r) {
              const items = match.annotations.bookmarks?.items || [];
              if (items.some(i => i.intervalId === r.id)) return notice('Already in Bookmarks. Check the saved rally there.');
              if (items.length >= 3) return notice('Remove a bookmark to make room.');
              page.open.Bookmarks = true;
              save('bookmarks', { items: [...items, ref(match, r)] });
            },
            filter(filters) {
              match.filters = page.filters = filters;
              if (filters.game !== game) host.scope(filters.game);
              else drawRoles();
            }
          }));
          drawRoles();
          panel.appendChild(roles);
        }
        fold('Bookmarks', 'list', () => {
          const current = page.bookmark ? match.rallies.find(r => r.id === page.bookmark) :
            match.rallies.find(r => r.id === selected) || match.rallies[0];
          const toggle = el('div');
          function show(id) { page.bookmark = id; toggle.replaceChildren(root.BVBookmarks.renderToggle(match, marks, id)); }
          if (current) show(current.id);
          const view = root.BVBookmarks.render({ ...match, canUndoBookmarks: canUndo('bookmarks') }, marks);
          view.id = 'bookmarks';
          if (!host.editor) view.appendChild(feedback);
          return el('div', {}, [match.rallies.length ? el('label', {}, ['Rally to bookmark', pick('Rally to bookmark', current?.id || '', show)]) : null, toggle, view]);
        });
        if (!host.editor && match.rallies.length) fold('Errors', 'pencil', () => {
          const detail = el('div');
          const picker = pick('Review a miss', selected, show);
          function show(id) {
            picker.value = page.error = id;
            detail.setAttribute('data-review-row', 'error:' + id);
            const rally = match.rallies.find(r => r.id === id);
            const shot = el('ol', { 'aria-label': `Rally ${rally.number} shots` });
            detail.replaceChildren(root.BVReviewErrors.render({ ...match, rallyId: id, canUndoError: canUndo('errors') && page.undo.errors.id === id }, {
              setError: (key, value) => save('errors', value, id, key), undoError: () => undo('errors'),
              selectRally: key => { show(key.rallyId); picker.focus(); }, selectShot: (_, eventId) => {
                const rows = rally.shots.map((s, i) => el('li', { tabindex: '-1', 'aria-current': s.eventId === eventId },
                  [`${s.eventId === eventId ? 'Pressure · ' : ''}Shot ${i + 1} · `, root.BVUI.playerCode(s.hitter), ` ${s.label} · ${root.BVRallyLabeler.formatSeconds(s.timeMs / 1000)}`]));
                shot.replaceChildren(...rows);
                rows[rally.shots.findIndex(s => s.eventId === eventId)]?.focus();
              }
            }), shot);
          }
          show(match.rallies.find(r => r.id === page.error)?.id || match.rallies.find(r => r.scoreValid && ['A','B'].includes(r.result))?.id || match.rallies[0].id);
          return el('div', {}, [el('label', {}, ['Review a miss', picker]), detail]);
        });
        panel.appendChild(status);
        const failed = page.failed;
        if (failed && same(failed.context, context(match)) && (failed.remove || failed.value?.question === undefined)) {
          const patch = failed.kind === 'doubles' && failed.value.patch;
          if (patch) {
            const point = patch.suggestedTarget;
            panel.appendChild(el('p', {}, point ? `Unsaved target for ${point.player}: ${Math.round(point.x * 100)}% from left, ${Math.round(point.y * 100)}% from net` :
              'formation' in patch ? `Unsaved formation: ${patch.formation || 'Not marked'}` : 'Target removal not saved.'));
          }
          const retry = button(page.question ? 'Retry other edit' : 'Retry note', { icon: 'redo', onClick() {
            return save(failed.kind, failed.value, failed.id, failed.key, failed.remove);
          } });
          retry.setAttribute('data-focus-action', 'retry:' + (patch && 'formation' in patch ? 'formation' : failed.kind));
          panel.appendChild(retry);
        }
        panel.appendChild(comparison);
        page.panel = panel;
        rememberFocus(panel, page);
        return panel;
      }
      return { mount, announcer, announce };
    }
    root.BVReviewView = { create };
  })(globalThis);

/* src/hough-guidance.js */
  /* One-shot Hough guidance burst policy + line consensus.
   *
   * Court calibration is a burst-then-stop flow: seeding start (or a
   * recalibration event that invalidates the current fit/scene) runs ONE burst
   * of a few temporally spaced Hough detection passes, the per-pass line votes
   * are aggregated into a consensus set, and then nothing keeps running - zero
   * steady-state CPU between bursts. The court is static per camera scene, so
   * the aggregated guidance stays valid until the scene or the fit changes.
   *
   * The content script owns the burst lifecycle (it owns the video capture and
   * the seeding state machine) and reads the cadence below at burst time; this
   * module owns the pure policy + consensus math so both stay unit-testable
   * without a DOM. CONFIG is intentionally a mutable plain object so tests can
   * shrink the cadence; production uses the defaults.
   */
  (function (root, factory) {
    var api = factory();
    if (typeof module === "object" && module.exports) module.exports = api;
    root.BVHoughGuidance = api;
  })(typeof globalThis !== "undefined" ? globalThis : self, function () {
    "use strict";

    var CONFIG = {
      // Detection passes per one-shot burst (research recommendation: 3-5).
      passes: 4,
      // Temporal gap between successive captures. Each pass is chained on the
      // previous pass's response, so consecutive frames are spaced by at least
      // this much plus the detection time (~60-160ms at the 640px capture).
      spacingMs: 300,
      // A dispatched pass that answers nothing within this window (wedged
      // offscreen document) ends the burst; the next recalibration event
      // re-triggers it. Generous: a slow machine only stretches pass spacing.
      stallMs: 2500,
      // Max long edge for guidance captures. Court lines survive a 0.5x
      // downscale too (~4x cheaper), but a 640px capture is already ~1/3 of a
      // 1080p edge and keeps the JSON message bounded.
      captureEdge: 640,
      // Consensus defaults (see mergeBurstLines).
      angleToleranceDeg: 6,
      // Perpendicular distance, in normalized frame units, that two near-
      // parallel segments may sit apart and still be one physical court line.
      // ~8px at the 640px capture; genuinely distinct parallel court lines are
      // tens of pixels apart and stay separate.
      gapTolerance: 0.012,
      // A merged line must have been seen on at least this many distinct burst
      // passes to survive (transient player occlusion/compression noise lands
      // on one pass, real court lines on most).
      minPasses: 2,
      maxLines: 12
    };

    function finite(value, fallback) {
      return Number.isFinite(Number(value)) ? Number(value) : fallback;
    }

    /** Undirected line direction in degrees over [0, 180). */
    function geometryOf(line) {
      var x1 = finite(line && line.x1, NaN), y1 = finite(line && line.y1, NaN);
      var x2 = finite(line && line.x2, NaN), y2 = finite(line && line.y2, NaN);
      if (!(x1 >= 0 && x1 <= 1 && y1 >= 0 && y1 <= 1 && x2 >= 0 && x2 <= 1 && y2 >= 0 && y2 <= 1)) return null;
      var dx = x2 - x1;
      var dy = y2 - y1;
      var len = Math.hypot(dx, dy);
      if (len < 1e-4) return null;
      // The adapter already reports its own angle, but grouping must be
      // consistent across passes, so derive the direction from the endpoints.
      var raw = (Math.atan2(-dy, dx) * 180) / Math.PI;
      var angle = ((raw % 180) + 180) % 180;
      return {
        line: line,
        x1: x1, y1: y1, x2: x2, y2: y2,
        mx: (x1 + x2) / 2, my: (y1 + y2) / 2,
        ux: dx / len, uy: dy / len,
        len: len,
        angle: angle,
        votes: Math.max(0, finite(line.votes, 0))
      };
    }

    function angleDelta(a, b) {
      var delta = Math.abs(a - b);
      return Math.min(delta, 180 - delta);
    }

    /**
     * Merge one burst's per-pass line sets into a consensus guidance set.
     *
     * passSets: array (one entry per pass, in dispatch order) of normalized
     * line arrays [{ x1, y1, x2, y2, angle?, votes? }]. Empty/missing entries
     * are passes that returned nothing.
     *
     * Two segments from different passes describe one physical line when their
     * undirected directions agree within angleToleranceDeg AND the midpoint of
     * the weaker one lies within gapTolerance (normalized units) of the
     * stronger one's infinite line. Each merged group keeps the geometry of its
     * longest member, sums the member votes, and must have been observed on at
     * least minPasses distinct passes to be emitted - a transient occluder or
     * compression artifact rarely repeats across temporally spaced frames.
     */
    function mergeBurstLines(passSets, options) {
      var opts = Object.assign({}, CONFIG, options || {});
      var groups = [];
      if (!Array.isArray(passSets)) return [];
      // Strongest-first so the first member of a group anchors the comparison.
      var items = [];
      passSets.forEach(function (passLines, passIndex) {
        if (!Array.isArray(passLines)) return;
        passLines.forEach(function (line) {
          var item = geometryOf(line);
          if (!item) return;
          item.passIndex = passIndex;
          items.push(item);
        });
      });
      items.sort(function (a, b) { return b.votes - a.votes || b.len - a.len; });
      items.forEach(function (item) {
        for (var i = 0; i < groups.length; i++) {
          var ref = groups[i];
          if (angleDelta(item.angle, ref.angle) > opts.angleToleranceDeg) continue;
          // Perpendicular distance from this midpoint to the reference line
          // (cross product of the reference direction and the offset vector).
          var perp = Math.abs(ref.ux * (item.my - ref.my) - ref.uy * (item.mx - ref.mx));
          if (perp > opts.gapTolerance) continue;
          ref.members.push(item);
          return;
        }
        groups.push({ members: [item], angle: item.angle, mx: item.mx, my: item.my, ux: item.ux, uy: item.uy });
      });
      var out = [];
      groups.forEach(function (group) {
        var passSeen = {};
        var votes = 0;
        var anchor = group.members[0];
        group.members.forEach(function (member) {
          passSeen[member.passIndex] = true;
          votes += member.votes;
          if (member.len > anchor.len) anchor = member;
        });
        var passes = Object.keys(passSeen).length;
        if (passes < opts.minPasses) return;
        out.push({
          x1: anchor.x1, y1: anchor.y1, x2: anchor.x2, y2: anchor.y2,
          angle: anchor.angle, votes: votes, passes: passes
        });
      });
      out.sort(function (a, b) { return b.votes - a.votes; });
      return out.slice(0, Math.max(1, Number(opts.maxLines) || 1));
    }

    return {
      CONFIG: CONFIG,
      mergeBurstLines: mergeBurstLines,
      geometryOf: geometryOf,
      angleDelta: angleDelta
    };
  });

/* src/content.js */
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

})(typeof globalThis === "object" ? globalThis : self);
