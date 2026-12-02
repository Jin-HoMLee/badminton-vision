/* global chrome, BSOProtocol, BSOFixtureAnalyzer, BSOMoveNetAdapter, BSOLiteOpenPoseAdapter, BSOBlazePoseTfjsAdapter, BSoPoseModelSelector, BSOShuttleTrackingAdapter, BSOOnnxInferenceAdapter, BSOEfficientDetRacketAdapter, BSOYoloWorldRacketAdapter, BSoRacketModelSelector */
'use strict';

const ANALYZER_FALLBACK = 'fixture-probe-v1';
let analyzerStatusSessionId = null;

function unknownTracking(sample, reason) {
  if (globalThis.BSOPlayerTracking && typeof globalThis.BSOPlayerTracking.unknownTrackingResult === 'function') {
    return globalThis.BSOPlayerTracking.unknownTrackingResult({
      sessionId: sample.sessionId,
      requestId: sample.requestId,
      mediaTime: sample.mediaTime,
      detector: { id: 'mock-compatibility-seam', version: 1, kind: 'compatibility-seam' },
      source: { id: 'captured-frame', version: 1, kind: 'mv3-offscreen-frame' },
      reason
    });
  }
  return {
    schema: 'bso.player-tracking.result.v1',
    version: 1,
    sessionId: sample.sessionId,
    requestId: sample.requestId,
    mediaTime: sample.mediaTime,
    state: 'unknown',
    players: [],
    observations: [],
    duplicateObservations: [],
    invalidObservations: [],
    association: { method: 'gated-motion-box-keypoint-v1', maxTracks: 4, identityRisk: 'none' },
    accepted: true,
    reason
  };
}

/**
 * The fixture remains available only to explicit Node plumbing diagnostics.
 * The public browser package selects the cleared local pose + shuttle +
 * racket composition; no UI or capture code knows which analyzer is active.
 * Stable Chrome's serializable RGBA path is accepted by either analyzer.
 */
class MockAnalyzer {
  async analyze(sample) {
    return BSOProtocol.createAnalyzerResult({
      sessionId: sample.sessionId,
      requestId: sample.requestId,
      mediaTime: sample.mediaTime,
      analyzer: 'mock-compatibility-seam',
      analyzerIdentity: {
        id: 'mock-compatibility-seam',
        version: 1,
        kind: 'compatibility-seam',
        runtimeIntegrationTest: true,
        productionModel: false
      },
      inferenceAvailable: false,
      result: {
        kind: 'runtime-integration-probe',
        runtimeIntegrationTest: true,
        productionModel: false,
        state: 'partial',
        // The compatibility seam identifies no player or shuttle.
        players: [],
        tracking: unknownTracking(sample, 'compatibility-seam-no-detections'),
        shuttle: { state: 'unknown', confidence: null },
        strokeEvents: [],
        rally: { state: 'unknown', confidence: null, reason: 'rally-segmentation-not-available' },
        rallyEnd: { state: 'unknown', confidence: null, reason: 'rally-end-evidence-not-available' },
        winner: { state: 'unknown', confidence: null, reason: 'winner-evidence-not-available' },
        outcome: 'unclassified',
        shotFamily: 'unclassified',
        classificationConfidence: 0,
        geometryConfidence: 0,
        note: 'Compatibility seam only; no production CV model is bundled.'
      }
    });
  }
}

const ProductionAnalyzer = globalThis.BSOLiteOpenPoseAdapter &&
  globalThis.BSOLiteOpenPoseAdapter.LiteOpenPoseAnalyzer;
const MoveNetAnalyzer = globalThis.BSOMoveNetAdapter && globalThis.tf &&
  globalThis.BSOMoveNetAdapter.MoveNetMultiPoseLightningAnalyzer;
const FixtureAnalyzer = globalThis.BSOFixtureAnalyzer && globalThis.BSOFixtureAnalyzer.FixtureProbeAnalyzer;
const ShuttleAdapter = globalThis.BSOShuttleTrackingAdapter &&
  (globalThis.BSOShuttleTrackingAdapter.LocalShuttleTrajectoryAdapter ||
    globalThis.BSOShuttleTrackingAdapter.ShuttleTrajectoryAdapter);
// The cleared Apache-2.0 EfficientDet-Lite0 racket detector contributes real
// COCO tennis-racket boxes to the production composition (see
// vendor/efficientdet-lite0/MODEL-NOTICE.md). It is optional: while the
// adapter or its artifact is absent or cannot initialize (failed fetch or
// compile) the composition keeps the pose-derived wrist/elbow proxy it used
// before, and racket failures never affect pose.
const RacketDetector = globalThis.BSOEfficientDetRacketAdapter &&
  globalThis.BSOEfficientDetRacketAdapter.EfficientDetRacketDetector;
const OnnxInferenceAnalyzer = globalThis.BSOOnnxInferenceAdapter &&
  globalThis.BSOOnnxInferenceAdapter.OnnxInferenceAnalyzer;
const onnxInferenceConfig = globalThis.BSO_ONNX_INFERENCE_CONFIG;
const onnxInferenceEnabled = Boolean(OnnxInferenceAnalyzer && onnxInferenceConfig &&
  (globalThis.BSO_ONNX_INFERENCE_ENABLED === true || onnxInferenceConfig.enabled === true));

function unknownEvidence(reason) {
  return { state: 'unknown', confidence: null, reason };
}

// Phase-1 camera-grammar state is optional: it is built on the analysis
// primitives (analysis/index.js, packaged as analysis-primitives.js) and, when
// absent, the live envelope keeps the historical `unknown` rally/marker shape
// rather than failing a frame.
const PHASE1_PRIMITIVES = () => globalThis.BVAnalysisPrimitives || null;
const PLAYER_MOTION_DISPLACEMENT_THRESHOLD = 0.02;

function bboxCenter(player) {
  const box = player && player.bbox;
  if (!box || !Number.isFinite(box.x) || !Number.isFinite(box.y)) return null;
  return { x: box.x + (Number.isFinite(box.width) ? box.width : 0) / 2, y: box.y + (Number.isFinite(box.height) ? box.height : 0) / 2 };
}

function presentPlayers(players) {
  if (!Array.isArray(players)) return [];
  return players.filter((player) => player && player.bbox && player.state !== 'unknown');
}

function playerMotionScore(players, previous) {
  if (!previous || !Array.isArray(players) || !players.length) return 0;
  let maximum = 0;
  for (const player of players) {
    const center = bboxCenter(player);
    if (!center || !player.trackId) continue;
    const prior = previous.get(player.trackId);
    if (!prior) continue;
    maximum = Math.max(maximum, Math.hypot(center.x - prior.x, center.y - prior.y));
  }
  return Math.min(1, maximum);
}

function matchEvidenceFrom(snapshot) {
  if (!snapshot) return unknownEvidence('match-state-not-available');
  return {
    state: snapshot.state,
    confidence: snapshot.confidence,
    reason: snapshot.reason,
    corroborated: Boolean(snapshot.corroborated),
    players: snapshot.players
  };
}

function rallyEvidenceFrom(record) {
  if (!record || !record.rally_id) return unknownEvidence('rally-segmentation-not-available');
  const aggregate = record.aggregate_confidence;
  return {
    state: 'estimated',
    status: record.status || 'unknown',
    id: record.rally_id,
    rally_id: record.rally_id,
    start_media_time: record.start_media_time,
    end_media_time: record.end_media_time,
    confidence: aggregate && aggregate.status === 'known' ? aggregate.value : null,
    source: record.source || 'estimated',
    evidence_state: record.evidence_state || 'suggested',
    reason: 'estimated-from-scene-change-and-player-persistence',
    partial_reasons: Array.isArray(record.partial_reasons) ? record.partial_reasons.slice() : [],
    shot_count: record.shot_count || 0
  };
}

function rallyEndEvidenceFrom(record) {
  if (!record || !record.rally_id || record.end_media_time === null) return unknownEvidence('rally-end-evidence-not-available');
  return {
    state: 'estimated',
    confidence: null,
    reason: 'estimated-from-scene-change-and-player-persistence',
    start_media_time: record.start_media_time,
    end_media_time: record.end_media_time,
    status: record.status,
    evidence_state: record.evidence_state || 'suggested',
    rally_id: record.rally_id,
    source: record.source || 'estimated'
  };
}

function racketEvidence(players) {
  const hands = [];
  for (const player of Array.isArray(players) ? players : []) {
    const keypoints = Array.isArray(player.keypoints) ? player.keypoints : [];
    for (const side of ['left', 'right']) {
      const wrist = keypoints.find((point) => point.name === `${side}_wrist` && point.confidence != null);
      const elbow = keypoints.find((point) => point.name === `${side}_elbow` && point.confidence != null);
      if (!wrist) continue;
      const wristConfidence = Number(wrist.confidence) || 0;
      const elbowConfidence = elbow ? Number(elbow.confidence) || 0 : wristConfidence;
      hands.push({
        trackId: player.trackId || null,
        side,
        wrist: { x: wrist.x, y: wrist.y },
        elbow: elbow ? { x: elbow.x, y: elbow.y } : null,
        confidence: Math.min(wristConfidence, elbowConfidence),
        segmentation: 'deferred'
      });
    }
  }
  return {
    state: hands.length ? 'partial' : 'unknown',
    confidence: hands.length ? Math.max(...hands.map((hand) => hand.confidence)) : null,
    hands,
    segmentationAvailable: false,
    reason: hands.length ? 'wrist-elbow-pose-proxy' : 'racket-evidence-unavailable'
  };
}

/**
 * The public analyzer is a composition, not a fallback chain. Pose remains
 * the production capability and the local shuttle adapter contributes only
 * its accepted bounded candidate/trajectory. A pose/backend failure therefore
 * produces an honest unknown pose result with the same production identity;
 * it never switches to the fixture probe.
 */
class LocalPoseShuttleAnalyzer {
  constructor({ environment = globalThis, poseAnalyzer, shuttleAnalyzer, racketAnalyzer, onStatus = () => {} } = {}) {
    const resolvedPose = poseAnalyzer || (ProductionAnalyzer ? new ProductionAnalyzer({ environment }) : null);
    if (!resolvedPose || typeof resolvedPose.analyze !== 'function') throw new TypeError('A production pose analyzer is required');
    this.shuttleAnalyzer = shuttleAnalyzer || (ShuttleAdapter ? new ShuttleAdapter({ environment }) : null);
    if (!this.shuttleAnalyzer || typeof this.shuttleAnalyzer.analyze !== 'function') throw new TypeError('A local shuttle analyzer is required');
    this.racketAnalyzer = racketAnalyzer !== undefined ? racketAnalyzer : (RacketDetector ? new RacketDetector({ environment }) : null);
    if (this.racketAnalyzer && typeof this.racketAnalyzer.analyze !== 'function') throw new TypeError('A racket analyzer must expose analyze(frameSample)');
    this.onStatus = typeof onStatus === 'function' ? onStatus : () => {};
    // Forward backend and reset transitions without allowing status observers
    // to affect inference. The adapters retain their own resource ownership.
    if (Object.hasOwn(this.shuttleAnalyzer, 'onStatus')) this.shuttleAnalyzer.onStatus = (value) => this.status({ component: 'shuttle', ...value });
    if (this.racketAnalyzer && Object.hasOwn(this.racketAnalyzer, 'onStatus')) this.racketAnalyzer.onStatus = (value) => this.status({ component: 'racket', ...value });
    this.lastMediaBySession = new Map();
    this.phase1BySession = new Map();
    this.setPoseAnalyzer(resolvedPose);
  }

  /**
   * Swap the pose component of the composition (used when the user switches
   * pose models mid-session). The caller owns the previous analyzer's
   * lifecycle: the pose model switcher disposes it when the switch commits.
   */
  setPoseAnalyzer(nextPoseAnalyzer) {
    if (!nextPoseAnalyzer || typeof nextPoseAnalyzer.analyze !== 'function') throw new TypeError('A production pose analyzer is required');
    this.poseAnalyzer = nextPoseAnalyzer;
    if (Object.hasOwn(this.poseAnalyzer, 'onStatus')) this.poseAnalyzer.onStatus = (value) => this.status({ component: 'pose', ...value });
    return this.refreshCompositionIdentity();
  }

  /**
   * Swap the racket component of the composition (used when the user switches
   * racket models mid-session). The caller owns the previous analyzer's
   * lifecycle: the racket model switcher disposes it when the switch commits.
   * The experimental YOLO-World detector satisfies the same analyze()/identity
   * contract as the EfficientDet detector, so the swap never special-cases a
   * model id.
   */
  setRacketAnalyzer(nextRacketAnalyzer) {
    if (nextRacketAnalyzer && typeof nextRacketAnalyzer.analyze !== 'function') throw new TypeError('A racket analyzer must expose analyze(frameSample)');
    this.racketAnalyzer = nextRacketAnalyzer || null;
    if (this.racketAnalyzer && Object.hasOwn(this.racketAnalyzer, 'onStatus')) this.racketAnalyzer.onStatus = (value) => this.status({ component: 'racket', ...value });
    return this.refreshCompositionIdentity();
  }

  /**
   * Rebuild the composition identity, capability details, and initialization
   * state after a component swap. Initialization is cleared so the next
   * initialize() re-runs against the new component set.
   */
  refreshCompositionIdentity() {
    this.identity = Object.freeze({
      ...(this.poseAnalyzer.identity || { id: 'lightweight-openpose-lite-256-v1', version: 1, kind: 'local-litert-tflite-multipose' }),
      composition: 'pose-plus-shuttle-v1',
      components: {
        pose: this.poseAnalyzer.identity || null,
        shuttle: this.shuttleAnalyzer.identity || null,
        racket: this.racketAnalyzer ? (this.racketAnalyzer.identity || null) : null
      }
    });
    this.initialization = null;
    this.initializationState = null;
    this.capabilityDetails = {
      backend: this.poseAnalyzer.backend || null,
      fallbacks: Array.isArray(this.poseAnalyzer.backendReport?.fallbacks) ? this.poseAnalyzer.backendReport.fallbacks.slice() : [],
      shuttle: this.shuttleAnalyzer.identity?.id || 'local-shuttle-frame-difference-v1',
      racket: this.racketAnalyzer?.identity?.id || null
    };
    return this;
  }

  status(value) {
    try { this.onStatus(value); } catch (_) { /* status observers cannot break inference */ }
  }

  async initialize() {
    if (this.initialization) return this.initialization;
    this.initialization = (async () => {
      try {
        const poseInitialized = typeof this.poseAnalyzer.initialize === 'function'
          ? this.poseAnalyzer.initialize()
          : Promise.resolve({ available: true });
        const racketInitialized = this.racketAnalyzer && typeof this.racketAnalyzer.initialize === 'function'
          ? this.racketAnalyzer.initialize()
          : Promise.resolve({ available: false, reason: 'racket-detector-not-present' });
        const [poseResult, racketResult] = await Promise.all([poseInitialized, racketInitialized]);
        const initialized = poseResult || {};
        const available = initialized?.available !== false;
        const racketState = racketResult || { available: false, reason: 'racket-detector-initialization-failed' };
        this.initializationState = { ...initialized, available, racketAvailable: racketState.available === true };
        this.capabilityDetails = {
          backend: initialized?.backend || this.poseAnalyzer.backend || null,
          fallbacks: Array.from(new Set(initialized?.fallbacks || [])),
          shuttle: this.shuttleAnalyzer.identity?.id || 'local-shuttle-frame-difference-v1',
          racket: this.racketAnalyzer?.identity?.id || null
        };
        this.status({
          type: available ? 'composition-ready' : 'composition-pose-unavailable',
          pose: available,
          shuttle: this.capabilityDetails.shuttle,
          racket: racketState.available === true,
          backend: this.capabilityDetails.backend,
          fallbacks: this.capabilityDetails.fallbacks,
          reason: racketState.available !== true && racketState.reason ? racketState.reason : (initialized?.reason || '')
        });
        return {
          ...(initialized || {}), available, poseAvailable: available, shuttleAvailable: true,
          racketAvailable: racketState.available === true,
          backend: this.capabilityDetails.backend, fallbacks: this.capabilityDetails.fallbacks
        };
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        this.initializationState = { available: false, reason, fallbacks: ['local-pose-initialization-failed'] };
        this.capabilityDetails = { backend: null, fallbacks: this.initializationState.fallbacks, shuttle: this.shuttleAnalyzer.identity?.id || 'local-shuttle-frame-difference-v1', racket: this.racketAnalyzer?.identity?.id || null };
        this.status({ type: 'composition-pose-unavailable', pose: false, shuttle: this.capabilityDetails.shuttle, reason, fallbacks: this.capabilityDetails.fallbacks });
        return { available: false, poseAvailable: false, shuttleAvailable: true, reason, fallbacks: this.capabilityDetails.fallbacks };
      }
    })();
    return this.initialization;
  }

  resetSession(sessionId, reason = 'session-reset') {
    const id = sessionId == null ? null : String(sessionId);
    if (id !== null && typeof this.poseAnalyzer.resetSession === 'function') this.poseAnalyzer.resetSession(id, reason);
    if (id !== null && typeof this.shuttleAnalyzer.resetSession === 'function') this.shuttleAnalyzer.resetSession(id, reason);
    if (id !== null && this.racketAnalyzer && typeof this.racketAnalyzer.resetSession === 'function') this.racketAnalyzer.resetSession(id, reason);
    if (id !== null) {
      const phase1 = this.phase1BySession.get(id);
      if (phase1) {
        if (phase1.match && typeof phase1.match.reset === 'function') phase1.match.reset(reason);
        if (phase1.rally && typeof phase1.rally.reset === 'function') phase1.rally.reset(reason);
        phase1.previousPlayers = null;
      }
      this.lastMediaBySession.delete(id);
    }
    return { sessionId: id, reason };
  }

  endSession(sessionId, reason = 'session-end') {
    const id = sessionId == null ? null : String(sessionId);
    if (id !== null && typeof this.poseAnalyzer.endSession === 'function') this.poseAnalyzer.endSession(id, reason);
    else if (id !== null && typeof this.poseAnalyzer.resetSession === 'function') this.poseAnalyzer.resetSession(id, reason);
    if (id !== null && typeof this.shuttleAnalyzer.endSession === 'function') this.shuttleAnalyzer.endSession(id, reason);
    else if (id !== null && typeof this.shuttleAnalyzer.resetSession === 'function') this.shuttleAnalyzer.resetSession(id, reason);
    if (id !== null && this.racketAnalyzer && typeof this.racketAnalyzer.endSession === 'function') this.racketAnalyzer.endSession(id, reason);
    else if (id !== null && this.racketAnalyzer && typeof this.racketAnalyzer.resetSession === 'function') this.racketAnalyzer.resetSession(id, reason);
    if (id !== null) {
      this.lastMediaBySession.delete(id);
      this.phase1BySession.delete(id);
    }
    return { sessionId: id, reason };
  }

  phase1State(sessionId) {
    let entry = this.phase1BySession.get(sessionId);
    if (!entry) {
      const primitives = PHASE1_PRIMITIVES();
      entry = {
        match: primitives && typeof primitives.createMatchStateMachine === 'function' ? primitives.createMatchStateMachine() : null,
        rally: primitives && typeof primitives.createPhase1RallyStateMachine === 'function' ? primitives.createPhase1RallyStateMachine() : null,
        previousPlayers: null
      };
      this.phase1BySession.set(sessionId, entry);
    }
    return entry;
  }

  unknownShuttle(reason) {
    return { state: 'unknown', confidence: null, candidate: null, candidates: [], trajectory: [], accepted: false, reason, evidence: {} };
  }

  async analyze(sample) {
    const sessionId = String(sample?.sessionId || 'unknown-session');
    const mediaTime = sample?.mediaTime;
    if (!Number.isFinite(mediaTime) || mediaTime < 0) return this.poseAnalyzer.analyze(sample);
    const previous = this.lastMediaBySession.get(sessionId);
    if (Number.isFinite(previous) && mediaTime < previous) this.resetSession(sessionId, 'media-time-reset');
    if (Number.isFinite(previous) && mediaTime === previous) return null;
    if (sample?.cameraCut) this.resetSession(sessionId, 'camera-cut');

    // Shuttle runs first so an automatically detected global cut resets pose
    // association before this frame can establish a new player identity.
    let shuttleEnvelope = null;
    try {
      shuttleEnvelope = await this.shuttleAnalyzer.analyze(sample);
    } catch (error) {
      this.status({ component: 'shuttle', type: 'shuttle-failure', reason: error instanceof Error ? error.message : String(error) });
    }
    const shuttle = shuttleEnvelope?.result?.shuttle || this.unknownShuttle('shuttle-result-unavailable');
    const cut = sample?.cameraCut === true || shuttle.reason === 'camera-cut';
    const poseSample = cut && !sample?.cameraCut ? { ...sample, cameraCut: true } : sample;
    let poseEnvelope;
    try {
      poseEnvelope = await this.poseAnalyzer.analyze(poseSample);
    } catch (error) {
      this.status({ component: 'pose', type: 'pose-failure', reason: error instanceof Error ? error.message : String(error) });
      poseEnvelope = null;
    }
    if (!poseEnvelope) return null;
    this.lastMediaBySession.set(sessionId, mediaTime);

    // Racket detection runs on the same accepted frame after pose. The
    // detector marks an envelope with its detectionMethod only after the
    // model initialized and ran on the frame, so accepted detector evidence
    // (real boxes, or an honest unknown when the run found no racket)
    // replaces the pose-derived wrist/elbow proxy. While the artifact is
    // absent or cannot initialize the detector emits no marked envelope and
    // the proxy stays in place; failures never fail the frame and are
    // surfaced as status.
    let racketResult = null;
    if (this.racketAnalyzer) {
      try {
        racketResult = await this.racketAnalyzer.analyze(sample);
      } catch (error) {
        this.status({ component: 'racket', type: 'detection-failed', sessionId, reason: error instanceof Error ? error.message : String(error) });
      }
    }
    // Evidence is accepted only when the active racket analyzer marked it
    // with its own detectionMethod (real boxes, or an honest unknown when the
    // run found no racket). The marker travels on the analyzer identity, so
    // the EfficientDet default and the experimental YOLO-World detector both
    // feed the same composition gate without model-id branching. Analyzers
    // without an identity marker (legacy stubs) keep the historical
    // EfficientDet-only acceptance.
    const activeRacketMethod = this.racketAnalyzer && this.racketAnalyzer.identity && typeof this.racketAnalyzer.identity.detectionMethod === 'string'
      ? this.racketAnalyzer.identity.detectionMethod
      : null;
    const racketEvidenceFromDetector = racketResult && typeof racketResult === 'object' &&
      typeof racketResult.detectionMethod === 'string' && racketResult.detectionMethod &&
      (activeRacketMethod === null
        ? racketResult.detectionMethod === 'efficientdet-lite0-tennis-racket'
        : racketResult.detectionMethod === activeRacketMethod)
      ? racketResult
      : null;

    const poseResult = poseEnvelope.result || {};
    const tracking = poseResult.tracking || null;
    const players = Array.isArray(poseResult.players) ? poseResult.players : tracking?.players || [];
    const poseAvailable = Boolean(poseEnvelope.inferenceAvailable);
    const poseKind = typeof poseResult.kind === 'string' && poseResult.kind ? poseResult.kind : null;

    // Phase-1 match/rally state runs on the per-frame evidence the composition
    // already produces (scene change, persistent player tracks, racket/shuttle
    // corroboration and a coarse player-motion signal). It forms no court-view
    // opinion. When the analysis primitives are absent the envelope keeps the
    // historical `unknown` rally/marker shape instead of failing the frame.
    let matchEvidence = unknownEvidence('match-state-not-available');
    let rallyEvidence = unknownEvidence('rally-segmentation-not-available');
    let rallyEndEvidence = unknownEvidence('rally-end-evidence-not-available');
    if (PHASE1_PRIMITIVES()) {
      const phase1 = this.phase1State(sessionId);
      if (phase1.match && phase1.rally) {
        const present = presentPlayers(tracking && tracking.accepted === false ? [] : players);
        const playerCount = present.length;
        const motionScore = playerMotionScore(present, phase1.previousPlayers);
        const motion = motionScore >= PLAYER_MOTION_DISPLACEMENT_THRESHOLD;
        phase1.previousPlayers = present.length
          ? new Map(present.map((player) => [player.trackId, bboxCenter(player)]).filter(([, center]) => center))
          : null;
        const racketDetected = Boolean(racketEvidenceFromDetector && Array.isArray(racketEvidenceFromDetector.detections) && racketEvidenceFromDetector.detections.length > 0);
        const shuttleTracked = shuttle.state === 'tracked';
        const matchSnapshot = phase1.match.update({ media_time: mediaTime, player_count: playerCount, racket_detected: racketDetected, shuttle_tracked: shuttleTracked, scene_change: cut });
        const rallySnapshot = phase1.rally.update({ media_time: mediaTime, match_active: matchSnapshot.state === 'MATCH DETECTED', player_count: playerCount, motion, scene_change: cut });
        matchEvidence = matchEvidenceFrom(matchSnapshot);
        const activeRecord = rallySnapshot.active_rally_id ? rallySnapshot.rallies.find((rally) => rally.rally_id === rallySnapshot.active_rally_id) : null;
        rallyEvidence = rallyEvidenceFrom(activeRecord || rallySnapshot.last_ended_rally);
        rallyEndEvidence = rallyEndEvidenceFrom(rallySnapshot.last_ended_rally);
      }
    }

    const analysis = {
      kind: poseKind && poseKind !== 'lightweight-openpose' ? `${poseKind}-pose-shuttle` : 'lightweight-openpose-pose-shuttle',
      composition: 'pose-plus-shuttle-v1',
      runtimeIntegrationTest: false,
      productionModel: poseAvailable && poseEnvelope.analyzerIdentity?.productionModel === true,
      state: tracking?.state || poseResult.state || 'unknown',
      poseState: tracking?.state || 'unknown',
      shuttleState: shuttle.state || 'unknown',
      cameraCut: cut,
      players,
      tracking,
      shuttle,
      racket: racketEvidenceFromDetector || poseResult.racket || racketEvidence(players),
      temporal: {
        state: Array.isArray(shuttle.trajectory) && shuttle.trajectory.length ? 'partial' : 'unknown',
        trajectory: Array.isArray(shuttle.trajectory) ? shuttle.trajectory : [],
        reason: 'tracknet-post-processing-not-run-in-live-cycle'
      },
      // The current adapters do not classify hits or segment rallies. Keep
      // these fields explicit so downstream UI/export can edit them instead
      // of mistaking a candidate or pose box for a badminton event.
      strokeEvents: Array.isArray(poseResult.strokeEvents) ? poseResult.strokeEvents : [],
      shotFamily: poseResult.shotFamily || 'unclassified',
      classificationConfidence: Number.isFinite(poseResult.classificationConfidence) ? poseResult.classificationConfidence : 0,
      geometryConfidence: Number.isFinite(poseResult.geometryConfidence) ? poseResult.geometryConfidence : 0,
      match: matchEvidence,
      rally: rallyEvidence,
      rallyEnd: rallyEndEvidence,
      winner: unknownEvidence('winner-evidence-not-available'),
      outcome: 'unclassified',
      detector: this.identity,
      reason: poseResult.reason || (poseAvailable ? '' : 'local-pose-inference-unavailable'),
      evidence: {
        pose: { available: poseAvailable, analyzer: poseEnvelope.analyzer || this.identity.id },
        shuttle: shuttleEnvelope?.analyzerIdentity || this.shuttleAnalyzer.identity || null,
        racket: racketEvidenceFromDetector
          ? { available: true, analyzer: this.racketAnalyzer.identity?.id || 'efficientdet-lite0-racket-v1', detections: racketEvidenceFromDetector.detections || [] }
          : { available: false, analyzer: null, detections: [] }
      }
    };
    return BSOProtocol.createAnalyzerResult({
      sessionId,
      requestId: String(sample.requestId),
      mediaTime,
      status: poseEnvelope.status === 'fallback' || !poseAvailable ? 'fallback' : 'ok',
      analyzer: this.identity.id,
      analyzerIdentity: this.identity,
      inferenceAvailable: poseAvailable,
      result: analysis
    });
  }

  dispose() {
    if (typeof this.poseAnalyzer.dispose === 'function') this.poseAnalyzer.dispose();
    if (typeof this.shuttleAnalyzer.dispose === 'function') this.shuttleAnalyzer.dispose();
    if (this.racketAnalyzer && typeof this.racketAnalyzer.dispose === 'function') this.racketAnalyzer.dispose();
    this.lastMediaBySession.clear();
    this.phase1BySession.clear();
  }
}

// The pose model switcher owns the active pose analyzer when the production
// composition (cleared LiteRT pose + local shuttle + EfficientDet racket) is
// selected. It lets the popup swap the pose model mid-session; the
// deterministic fixture and the explicit ONNX pipeline are separate
// selections and never route through it.
const poseModelSwitcher = Boolean(globalThis.BSoPoseModelSelector) && Boolean(ProductionAnalyzer) && Boolean(ShuttleAdapter) && !onnxInferenceEnabled
  ? (() => {
    try {
      return new globalThis.BSoPoseModelSelector.PoseModelSwitcher({
        initialModelId: globalThis.BSoPoseModelSelector.DEFAULT_MODEL,
        environment: globalThis,
        onModelChange: (result) => {
          // The preference is committed only when the model actually
          // activated; a failed switch never rewrites the stored choice.
          if (result && result.ok && typeof result.modelId === 'string') {
            persistPoseModelPreference(result.modelId);
          }
        },
        onStatus: (status) => {
          if (globalThis.BSOOffscreenLogger && typeof globalThis.BSOOffscreenLogger.debug === 'function') {
            globalThis.BSOOffscreenLogger.debug('pose-model-selector', status);
          }
        }
      });
    } catch (error) {
      if (globalThis.BSOOffscreenLogger && typeof globalThis.BSOOffscreenLogger.error === 'function') {
        globalThis.BSOOffscreenLogger.error('pose-model-selector-init', error instanceof Error ? error.message : String(error));
      }
      return null;
    }
  })()
  : null;

// The racket model switcher owns the active racket detector the same way the
// pose switcher owns the pose analyzer. Its default model is exactly the
// production EfficientDet-Lite0 detector, so an untouched user starts (and
// stays) on the shipped path with no added per-frame work. The experimental
// YOLO-World model is instantiated only when the user prepares its runtime
// and artifact and explicitly selects it (see racket-model-selector.js).
const racketModelSwitcher = Boolean(globalThis.BSoRacketModelSelector) && Boolean(RacketDetector) && Boolean(ShuttleAdapter) && !onnxInferenceEnabled
  ? (() => {
    try {
      return new globalThis.BSoRacketModelSelector.RacketModelSwitcher({
        initialModelId: globalThis.BSoRacketModelSelector.DEFAULT_RACKET_MODEL,
        environment: globalThis,
        onModelChange: (result) => {
          // The preference is committed only when the model actually
          // activated; a failed switch never rewrites the stored choice.
          if (result && result.ok && typeof result.modelId === 'string') {
            persistRacketModelPreference(result.modelId);
          }
        },
        onStatus: (status) => {
          if (globalThis.BSOOffscreenLogger && typeof globalThis.BSOOffscreenLogger.debug === 'function') {
            globalThis.BSOOffscreenLogger.debug('racket-model-selector', status);
          }
        }
      });
    } catch (error) {
      if (globalThis.BSOOffscreenLogger && typeof globalThis.BSOOffscreenLogger.error === 'function') {
        globalThis.BSOOffscreenLogger.error('racket-model-selector-init', error instanceof Error ? error.message : String(error));
      }
      return null;
    }
  })()
  : null;

// The racket analyzer handed to the live composition. When the switcher is
// present it supplies the active detector instance (default: EfficientDet);
// when it is absent (selector module or adapter not loaded) the analyzer
// falls back to its own default construction, preserving the pre-selector
// behavior exactly.
function resolvedRacketAnalyzer() {
  const current = racketModelSwitcher && typeof racketModelSwitcher.getCurrentModel === 'function'
    ? racketModelSwitcher.getCurrentModel()
    : null;
  return current && current.analyzer ? current.analyzer : undefined;
}

// The cleared local LiteRT analyzer is the only production selection. The
// deterministic fixture is selected only when the explicit diagnostics flag
// is present; it is never silently substituted after a model or backend
// failure, which keeps capability identity honest.
const diagnosticFixture = globalThis.BSO_DIAGNOSTIC_FIXTURE === true;
let activeAnalyzer = poseModelSwitcher && poseModelSwitcher.getCurrentModel().analyzer
  ? new LocalPoseShuttleAnalyzer({ environment: globalThis, poseAnalyzer: poseModelSwitcher.getCurrentModel().analyzer, racketAnalyzer: resolvedRacketAnalyzer(), onStatus: analyzerStatus })
  : onnxInferenceEnabled
    ? new OnnxInferenceAnalyzer({ environment: globalThis, inferenceConfig: onnxInferenceConfig, onStatus: analyzerStatus })
    : ProductionAnalyzer && ShuttleAdapter
      ? new LocalPoseShuttleAnalyzer({ environment: globalThis, racketAnalyzer: resolvedRacketAnalyzer(), onStatus: analyzerStatus })
      : ProductionAnalyzer
        ? new ProductionAnalyzer({ environment: globalThis })
        : diagnosticFixture && FixtureAnalyzer ? new FixtureAnalyzer() : new MockAnalyzer();

const sessions = new Map();
const sessionQueues = new Map();
const frameStates = new Map();

function analyzerStatus(value) {
  // Status events raised while analyzing a frame carry that frame's
  // sessionId; initialization events fall back to the session currently
  // being started.
  const sessionId = (value && value.sessionId) || analyzerStatusSessionId;
  const session = sessionId ? sessions.get(sessionId) : null;
  // Per-frame shuttle observations are evidence on the result envelope, not
  // runtime capability transitions: forwarding them as global status would
  // make a healthy shuttle appear to restart every sampled frame. Racket
  // events are filtered the same way except genuine detector failures
  // (initialization failure or a run that could not complete), which
  // surface as status while the pose capability stays unchanged.
  if (!session || !value || value.component === 'shuttle') return;
  const details = activeAnalyzer.capabilityDetails || {};
  if (value.component === 'racket') {
    if (value.type !== 'model-failure' && value.type !== 'inference-failure' && value.type !== 'detection-failed') return;
    const poseReady = activeAnalyzer.initializationState?.available !== false;
    void send(BSOProtocol.createRuntimeStatus({
      sessionId: session.sessionId,
      phase: poseReady ? 'ready' : 'fallback',
      message: poseReady ? 'Racket detection is unavailable; pose and shuttle analysis continue.' : 'Racket detection is unavailable; playback is unaffected.',
      capabilities: capabilityState(session.capabilities, {
        inference: poseReady,
        analyzer: poseReady ? (activeAnalyzer.identity?.id || analyzerId()) : 'none',
        backend: details.backend || null,
        fallbacks: details.fallbacks || [],
        shuttle: details.shuttle || null
      }),
      reason: value.reason ? `racket-${value.type}:${value.reason}` : `racket-${value.type}`
    }));
    return;
  }
  const isFailure = value.type === 'model-failure' || value.type === 'composition-pose-unavailable' ||
    value.type === 'inference-failure' || value.type === 'pose-failure';
  const isReady = value.type === 'model-ready' || value.type === 'composition-ready';
  const phase = isFailure ? 'fallback' : isReady ? 'ready' : 'starting';
  void send(BSOProtocol.createRuntimeStatus({
    sessionId: session.sessionId,
    phase,
    message: isFailure ? 'Local production inference unavailable; playback is unaffected.' :
      isReady ? 'Local pose and shuttle analyzers are ready.' :
        value.backend ? `Local backend ${value.backend} is being prepared.` : 'Local analyzer is initializing.',
    capabilities: capabilityState(session.capabilities, {
      inference: isReady && activeAnalyzer.initializationState?.available !== false,
      analyzer: isReady && activeAnalyzer.identity?.id ? activeAnalyzer.identity.id : isFailure ? 'none' : analyzerId(),
      backend: value.backend || details.backend || null,
      fallbacks: value.fallbacks || details.fallbacks || [],
      shuttle: details.shuttle || null
    }),
    reason: value.reason || (value.backend ? `backend-${value.backend}` : value.type || '')
  }));
}

function analyzerIdentity() {
  const identity = activeAnalyzer && activeAnalyzer.identity;
  if (identity) return identity;
  return {
    id: activeAnalyzer?.constructor?.name || ANALYZER_FALLBACK,
    version: 1,
    kind: 'local-analyzer',
    runtimeIntegrationTest: false,
    productionModel: false
  };
}

function analyzerId() {
  return analyzerIdentity().id || ANALYZER_FALLBACK;
}

function setAnalyzer(nextAnalyzer) {
  if (!nextAnalyzer || typeof nextAnalyzer.analyze !== 'function') {
    throw new TypeError('Analyzer must expose analyze(frameSample)');
  }
  activeAnalyzer = nextAnalyzer;
}

function capabilityState(input = {}, {
  inference = input.capture !== 'unavailable',
  analyzer = analyzerId(),
  offscreen = true,
  backend = input.backend || null,
  fallbacks = input.fallbacks || [],
  shuttle = input.shuttle || null
} = {}) {
  return {
    capture: input.capture || 'unknown',
    transferableFrames: Boolean(input.transferableFrames),
    offscreen: Boolean(offscreen),
    inference: Boolean(inference),
    analyzer,
    backend,
    fallbacks: Array.isArray(fallbacks) ? fallbacks.slice() : [],
    shuttle,
    transport: 'mv3-runtime-messaging',
    frameTransport: input.frameTransport || 'unknown'
  };
}

// This narrow seam is intentionally the only place an inference backend needs
// to plug in. Capture and UI code never imports a model implementation.
globalThis.BSOOffscreenAnalyzer = Object.freeze({
  MockAnalyzer,
  FixtureProbeAnalyzer: FixtureAnalyzer,
  MoveNetMultiPoseLightningAnalyzer: MoveNetAnalyzer,
  LiteOpenPoseAnalyzer: ProductionAnalyzer,
  OnnxInferenceAnalyzer,
  LocalPoseShuttleAnalyzer,
  ShuttleTrajectoryAdapter: ShuttleAdapter,
  setAnalyzer,
  getActiveAnalyzer: () => activeAnalyzer
});

function send(message) {
  if (!chrome.runtime || typeof chrome.runtime.sendMessage !== 'function') return Promise.resolve(false);
  return Promise.resolve(chrome.runtime.sendMessage(message)).then(() => true).catch(() => false);
}

function enqueue(sessionId, task) {
  const previous = sessionQueues.get(sessionId) || Promise.resolve();
  const next = previous.catch(() => undefined).then(task);
  sessionQueues.set(sessionId, next);
  return next;
}

function resultWithState(result, inputCapabilities) {
  if (!result) return null;
  const details = activeAnalyzer.capabilityDetails || {};
  const inference = Boolean(result.inferenceAvailable);
  // Keep the attempted production analyzer in the result for provenance, but
  // report analyzer=none in capabilities when its model did not initialize.
  const state = capabilityState(inputCapabilities, {
    inference,
    analyzer: inference ? (result.analyzer || analyzerId()) : 'none',
    backend: details.backend || null,
    fallbacks: details.fallbacks || [],
    shuttle: details.shuttle || null
  });
  return {
    ...result,
    analyzer: result.analyzer || analyzerId(),
    analyzerIdentity: result.analyzerIdentity || analyzerIdentity(),
    capabilities: state,
    capabilityState: state
  };
}

async function handleSessionStart(message) {
  return enqueue(message.sessionId, async () => {
    sessions.set(message.sessionId, { sessionId: message.sessionId, capabilities: message.capabilities || {} });
    frameStates.set(message.sessionId, {
      busy: false,
      starting: true,
      pending: null,
      watermark: -Infinity,
      generation: 0,
      waiters: []
    });
    const input = message.capabilities || {};
    analyzerStatusSessionId = message.sessionId;
    // The offscreen document can outlive sessions (Chrome closes and the
    // service worker recreates it), so the stored pose-model preference is
    // re-applied at every session start. An unavailable preference falls back
    // to the production default and the stored key converges to what runs.
    if (poseModelSwitcher && activeAnalyzer instanceof LocalPoseShuttleAnalyzer) {
      try {
        const storedModel = await readStoredPoseModelPreference();
        if (storedModel && storedModel !== poseModelSwitcher.getCurrentModel().id) {
          const committed = await commitPoseModelSwitch(storedModel);
          if (!committed.ok) persistPoseModelPreference(poseModelSwitcher.getCurrentModel().id);
        }
      } catch (_) {
        persistPoseModelPreference(poseModelSwitcher.getCurrentModel().id);
      }
    }
    // The stored racket-model preference is re-applied the same way. The
    // default is the production EfficientDet detector; an experimental
    // YOLO-World preference only re-activates when its runtime and artifact
    // are present, and otherwise converges back to the production default.
    if (racketModelSwitcher && activeAnalyzer instanceof LocalPoseShuttleAnalyzer) {
      try {
        const storedRacketModel = await readStoredRacketModelPreference();
        if (storedRacketModel && storedRacketModel !== racketModelSwitcher.getCurrentModel().id) {
          const committed = await commitRacketModelSwitch(storedRacketModel);
          if (!committed.ok) persistRacketModelPreference(racketModelSwitcher.getCurrentModel().id);
        }
      } catch (_) {
        persistRacketModelPreference(racketModelSwitcher.getCurrentModel().id);
      }
    }
    let initialized;
    try {
      initialized = typeof activeAnalyzer.initialize === 'function'
        ? await activeAnalyzer.initialize()
        : { available: true, fallbacks: ['runtime-integration-probe-not-production-cv'], reason: 'runtime-integration-probe' };
    } catch (error) {
      initialized = {
        available: false,
        reason: error instanceof Error ? error.message : String(error),
        fallbacks: ['local-analyzer-initialization-failed']
      };
    } finally {
      if (analyzerStatusSessionId === message.sessionId) analyzerStatusSessionId = null;
    }
    activeAnalyzer.initializationState = initialized || { available: false, reason: 'analyzer-initialization-returned-no-state' };
    const inference = input.capture !== 'unavailable' && initialized.available !== false;
    const fallbacks = (initialized.fallbacks || []).slice();
    if (activeAnalyzer.identity?.runtimeIntegrationTest) fallbacks.push('runtime-integration-probe-not-production-cv');
    if (input.capture === 'unavailable') fallbacks.push('capture-unavailable');
    const reason = inference
      ? (activeAnalyzer.identity?.runtimeIntegrationTest
        ? 'A deterministic local fixture is active; production CV is not bundled.'
        : activeAnalyzer.identity?.productionModel
          ? 'Cleared local Lightweight OpenPose inference is active.'
          : 'Local analyzer is active.')
      : initialized.reason || (input.capture === 'unavailable'
        ? 'Frame capture is unavailable; production inference did not run.'
        : 'Local production inference is unavailable; playback is unaffected.');
    await send(BSOProtocol.createCapabilityReport({
      sessionId: message.sessionId,
      capture: input.capture || 'unknown',
      transferableFrames: Boolean(input.transferableFrames),
      offscreen: true,
      inference,
      analyzer: inference ? analyzerId() : 'none',
      frameTransport: input.frameTransport || 'unknown',
      backend: initialized.backend || activeAnalyzer.capabilityDetails?.backend || null,
      components: activeAnalyzer.identity?.components || null,
      fallbacks: Array.from(new Set(fallbacks.concat(activeAnalyzer.capabilityDetails?.fallbacks || []))),
      reason
    }));
    await send(BSOProtocol.createRuntimeStatus({
      sessionId: message.sessionId,
      phase: inference ? 'ready' : 'fallback',
      message: inference ? (activeAnalyzer.identity?.runtimeIntegrationTest
        ? 'Local runtime integration probe ready; not production CV.'
        : activeAnalyzer.identity?.productionModel
          ? 'Local Lightweight OpenPose pose + shuttle analyzers ready.'
          : 'Local analyzer ready.') : 'Local inference unavailable; playback is unaffected.',
      capabilities: capabilityState(input, {
        inference,
        analyzer: inference ? analyzerId() : 'none',
        backend: initialized.backend || activeAnalyzer.capabilityDetails?.backend || null,
        fallbacks: Array.from(new Set(fallbacks.concat(activeAnalyzer.capabilityDetails?.fallbacks || []))),
        shuttle: activeAnalyzer.capabilityDetails?.shuttle || null
      }),
      reason
    }));
    releaseSessionStart(message.sessionId);
  });
}

function closeFrame(message) {
  if (message?.frame && typeof message.frame.close === 'function') message.frame.close();
}

async function reportFrameStatus(session, phase, message, reason) {
  await send(BSOProtocol.createRuntimeStatus({
    sessionId: session.sessionId,
    phase,
    message,
    capabilities: capabilityState(session.capabilities, {
      inference: phase !== 'fallback' && activeAnalyzer.initializationState?.available !== false,
      analyzer: phase === 'fallback' || activeAnalyzer.initializationState?.available === false ? 'none' : analyzerId(),
      backend: activeAnalyzer.capabilityDetails?.backend || null,
      fallbacks: activeAnalyzer.capabilityDetails?.fallbacks || [],
      shuttle: activeAnalyzer.capabilityDetails?.shuttle || null
    }),
    reason
  }));
}

function waitForFrames(sessionId) {
  const state = frameStates.get(sessionId);
  if (!state || !state.busy) return Promise.resolve();
  return new Promise((resolve) => state.waiters.push(resolve));
}

function finishFrame(sessionId) {
  const state = frameStates.get(sessionId);
  if (!state) return;
  if (state.pending) {
    const next = state.pending;
    state.pending = null;
    void processFrame(sessionId, next, state.generation).catch(async (error) => {
      const session = sessions.get(sessionId);
      if (session) await reportFrameStatus(session, 'fallback', 'Local analyzer failed; playback is unaffected.', error instanceof Error ? error.message : String(error));
    });
    return;
  }
  state.busy = false;
  const waiters = state.waiters.splice(0);
  waiters.forEach((resolve) => resolve());
}

function releaseSessionStart(sessionId) {
  const state = frameStates.get(sessionId);
  if (!state) return;
  state.starting = false;
  if (!state.pending) {
    const waiters = state.waiters.splice(0);
    waiters.forEach((resolve) => resolve());
    return;
  }
  const pending = state.pending;
  state.pending = null;
  state.busy = true;
  void processFrame(sessionId, pending, state.generation).catch(async (error) => {
    const session = sessions.get(sessionId);
    if (session) await reportFrameStatus(session, 'fallback', 'Local analyzer failed; playback is unaffected.', error instanceof Error ? error.message : String(error));
  });
}

async function processFrame(sessionId, message, generation = frameStates.get(sessionId)?.generation || 0) {
  const session = sessions.get(sessionId);
  const state = frameStates.get(sessionId);
  if (!session || !state) {
    closeFrame(message);
    if (state) finishFrame(sessionId);
    return;
  }
  try {
    const result = await activeAnalyzer.analyze(message);
    // A backward media-time jump/camera cut may arrive while inference is
    // running. Discard that old result and reset once more after inference so
    // late model completion cannot repopulate the new timeline's tracks.
    if (state.generation !== generation) {
      if (typeof activeAnalyzer.resetSession === 'function') activeAnalyzer.resetSession(sessionId, 'timeline-generation-changed');
      return;
    }
    const envelope = resultWithState(result, session.capabilities);
    if (envelope) await send(envelope);
  } finally {
    // ImageBitmap.close releases the snapshot even when an analyzer throws.
    closeFrame(message);
    finishFrame(sessionId);
  }
}

/**
 * Keep at most one active and one latest pending frame per session. Capture
 * already bounds bitmap creation; this second gate prevents a slow local
 * backend from turning MV3 messages into an unbounded analysis queue.
 */
function handleFrame(message) {
  const session = sessions.get(message.sessionId);
  const state = frameStates.get(message.sessionId);
  if (!session || !state) {
    closeFrame(message);
    return;
  }
  if (!BSOProtocol.isFrameSample(message)) {
    closeFrame(message);
    void reportFrameStatus(session, 'fallback', 'Frame sample did not satisfy the runtime contract.', 'message-contract-rejected');
    return;
  }
  // A backwards media-time jump or explicit camera cut starts a new local
  // timeline. Drop any pending old-timeline frame before applying the stale
  // gate, and use a generation so an active inference cannot leak across it.
  const timelineReset = message.cameraCut === true || (state.watermark !== -Infinity && message.mediaTime < state.watermark);
  if (timelineReset) {
    if (state.pending) closeFrame(state.pending);
    state.pending = null;
    state.watermark = -Infinity;
    state.generation += 1;
    if (typeof activeAnalyzer.resetSession === 'function') activeAnalyzer.resetSession(message.sessionId, message.cameraCut === true ? 'camera-cut' : 'media-time-reset');
  }
  // A pending newer frame is already the session watermark; an older arrival
  // cannot replace it after the reset check above.
  if (state.busy && state.pending && message.mediaTime <= state.pending.mediaTime) {
    closeFrame(message);
    void reportFrameStatus(session, 'ready', 'Stale frame sample discarded.', 'stale-frame-dropped');
    return;
  }
  if (message.mediaTime === state.watermark) {
    closeFrame(message);
    void reportFrameStatus(session, 'ready', 'Stale frame sample discarded.', 'stale-frame-dropped');
    return;
  }
  state.watermark = message.mediaTime;
  if (state.starting) {
    if (state.pending) closeFrame(state.pending);
    state.pending = message;
    return;
  }
  if (state.busy) {
    if (state.pending) closeFrame(state.pending);
    state.pending = message;
    void reportFrameStatus(session, 'ready', 'Local analyzer busy; keeping only the newest frame.', 'backpressure');
    return;
  }
  state.busy = true;
  void processFrame(message.sessionId, message, state.generation).catch(async (error) => {
    await reportFrameStatus(session, 'fallback', 'Local analyzer failed; playback is unaffected.', error instanceof Error ? error.message : String(error));
  });
}

async function handleSessionEnd(message) {
  return enqueue(message.sessionId, async () => {
    const session = sessions.get(message.sessionId);
    // Wait for the active frame and its one coalesced successor before
    // acknowledging the end marker. Dropped pending frames are closed by the
    // frame scheduler, so navigation cannot leak ImageBitmaps.
    await waitForFrames(message.sessionId);
    if (typeof activeAnalyzer.endSession === 'function') activeAnalyzer.endSession(message.sessionId, 'session-end');
    else if (typeof activeAnalyzer.resetSession === 'function') activeAnalyzer.resetSession(message.sessionId, 'session-end');
    sessions.delete(message.sessionId);
    frameStates.delete(message.sessionId);
    await send(message);
    if (session) {
      await send(BSOProtocol.createRuntimeStatus({
        sessionId: message.sessionId,
        phase: 'ended',
        message: 'Local runtime session ended.',
        capabilities: capabilityState(session.capabilities),
        reason: 'session-end-ack'
      }));
    }
    sessionQueues.delete(message.sessionId);
  });
}

function persistPoseModelPreference(modelId) {
  if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local ||
      typeof chrome.storage.local.set !== 'function') return;
  try {
    chrome.storage.local.set({ bvSelectedPoseModel: String(modelId) });
  } catch (_) { /* preference persistence must never break inference */ }
}

function readStoredPoseModelPreference() {
  return new Promise((resolve) => {
    if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local ||
        typeof chrome.storage.local.get !== 'function') {
      resolve(null);
      return;
    }
    try {
      chrome.storage.local.get('bvSelectedPoseModel', (result) => {
        const stored = result && typeof result.bvSelectedPoseModel === 'string' ? result.bvSelectedPoseModel : null;
        resolve(stored || null);
      });
    } catch (_) {
      resolve(null);
    }
  });
}

function persistRacketModelPreference(modelId) {
  if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local ||
      typeof chrome.storage.local.set !== 'function') return;
  try {
    chrome.storage.local.set({ bvSelectedRacketModel: String(modelId) });
  } catch (_) { /* preference persistence must never break inference */ }
}

function readStoredRacketModelPreference() {
  return new Promise((resolve) => {
    if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local ||
        typeof chrome.storage.local.get !== 'function') {
      resolve(null);
      return;
    }
    try {
      chrome.storage.local.get('bvSelectedRacketModel', (result) => {
        const stored = result && typeof result.bvSelectedRacketModel === 'string' ? result.bvSelectedRacketModel : null;
        resolve(stored || null);
      });
    } catch (_) {
      resolve(null);
    }
  });
}

function isPoseSwitchingComposition() {
  return Boolean(poseModelSwitcher) && activeAnalyzer instanceof LocalPoseShuttleAnalyzer &&
    typeof activeAnalyzer.setPoseAnalyzer === 'function';
}

function isRacketSwitchingComposition() {
  return Boolean(racketModelSwitcher) && activeAnalyzer instanceof LocalPoseShuttleAnalyzer &&
    typeof activeAnalyzer.setRacketAnalyzer === 'function';
}

async function waitForFrameIdle() {
  const sessionIds = Array.from(frameStates.keys());
  for (const sessionId of sessionIds) {
    await waitForFrames(sessionId);
  }
}

function announcePoseModelChange(modelId) {
  const identity = activeAnalyzer.identity || {};
  const details = activeAnalyzer.capabilityDetails || {};
  const ready = activeAnalyzer.initializationState?.available !== false;
  for (const [sessionId] of sessions) {
    const session = sessions.get(sessionId);
    if (!session) continue;
    void send(BSOProtocol.createRuntimeStatus({
      sessionId,
      phase: ready ? 'ready' : 'fallback',
      message: ready ? `Local pose model is now ${identity.model || modelId}.` : 'The selected pose model could not start; playback is unaffected.',
      capabilities: capabilityState(session.capabilities, {
        inference: ready,
        analyzer: ready ? identity.id || modelId : 'none',
        backend: details.backend || null,
        fallbacks: details.fallbacks || [],
        shuttle: details.shuttle || null
      }),
      reason: 'pose-model-switched'
    }));
  }
}

/**
 * Activate a pose model on the live composition. The target model is probed
 * and initialized before the active analyzer is touched, so an unavailable
 * model (missing TensorFlow.js, missing local artifact, backend failure)
 * leaves the current model serving frames and reports ok:false.
 */
async function commitPoseModelSwitch(modelId) {
  if (!poseModelSwitcher) {
    return { ok: false, reason: 'pose-model-selector-unavailable' };
  }
  if (!isPoseSwitchingComposition()) {
    return { ok: false, reason: 'pose-model-switching-unavailable-in-current-mode' };
  }
  if (poseModelSwitcher.getCurrentModel().id === modelId) {
    return { ok: true, modelId, message: 'Model already active', changed: false };
  }
  const probe = await poseModelSwitcher.probeModelAvailability(modelId);
  if (!probe.available) {
    return { ok: false, modelId, reason: probe.reason, changed: false };
  }
  // Prepare and initialize the target while the current analyzer keeps
  // serving frames; then wait for idle sessions so the synchronous commit
  // never disposes an analyzer that is still running a frame.
  const prepared = await poseModelSwitcher.prepareModel(modelId);
  if (!prepared.ok) {
    return { ok: false, modelId, reason: prepared.reason, changed: false };
  }
  if (prepared.alreadyActive) {
    return { ok: true, modelId, message: 'Model already active', changed: false };
  }
  await waitForFrameIdle();
  const committed = poseModelSwitcher.commitModel(modelId, prepared.prepared);
  if (committed.ok && activeAnalyzer instanceof LocalPoseShuttleAnalyzer) {
    activeAnalyzer.setPoseAnalyzer(poseModelSwitcher.getCurrentModel().analyzer);
    announcePoseModelChange(modelId);
  } else if (!committed.ok && prepared.prepared && typeof prepared.prepared.dispose === 'function') {
    prepared.prepared.dispose();
  }
  return committed;
}

function handleModelSwitch(message) {
  const modelId = typeof message?.modelId === 'string' ? message.modelId.trim() : '';
  if (!modelId) {
    return Promise.resolve({ ok: false, reason: 'no-model-id-specified' });
  }
  return commitPoseModelSwitch(modelId);
}

async function handleGetAvailableModels(message) {
  if (!poseModelSwitcher || !globalThis.BSoPoseModelSelector) {
    return { ok: false, models: [], reason: 'pose-model-selector-unavailable' };
  }
  const selector = globalThis.BSoPoseModelSelector;
  const models = [];
  for (const modelId of Object.keys(selector.AVAILABLE_MODELS || {})) {
    const probe = await poseModelSwitcher.probeModelAvailability(modelId);
    models.push({
      id: modelId,
      label: selector.AVAILABLE_MODELS[modelId].label,
      available: probe.available,
      reason: probe.available ? '' : probe.reason,
      current: poseModelSwitcher.getCurrentModel().id === modelId
    });
  }
  return { ok: true, models, currentModel: poseModelSwitcher.getCurrentModel().id };
}

function announceRacketModelChange(modelId) {
  const identity = activeAnalyzer.identity || {};
  const details = activeAnalyzer.capabilityDetails || {};
  const ready = activeAnalyzer.initializationState?.available !== false;
  const config = globalThis.BSoRacketModelSelector && globalThis.BSoRacketModelSelector.AVAILABLE_MODELS
    ? globalThis.BSoRacketModelSelector.AVAILABLE_MODELS[modelId]
    : null;
  for (const [sessionId] of sessions) {
    const session = sessions.get(sessionId);
    if (!session) continue;
    void send(BSOProtocol.createRuntimeStatus({
      sessionId,
      phase: ready ? 'ready' : 'fallback',
      message: ready
        ? `Racket detection model is now ${(config && config.label) || modelId}.`
        : 'The selected racket model could not start; pose, shuttle, and the previous racket evidence continue.',
      capabilities: capabilityState(session.capabilities, {
        inference: ready,
        analyzer: ready ? identity.id || modelId : 'none',
        backend: details.backend || null,
        fallbacks: details.fallbacks || [],
        shuttle: details.shuttle || null
      }),
      reason: 'racket-model-switched'
    }));
  }
}

/**
 * Activate a racket model on the live composition, mirroring the pose-model
 * switch. The target model is probed and initialized before the active
 * detector is touched, so an unavailable model (missing ONNX Runtime Web,
 * missing local artifact, backend failure) leaves the current detector
 * serving frames and reports ok:false. The experimental YOLO-World model can
 * never displace the EfficientDet default through this path unless the user
 * explicitly selected it and every prerequisite is present.
 */
async function commitRacketModelSwitch(modelId) {
  if (!racketModelSwitcher) {
    return { ok: false, reason: 'racket-model-selector-unavailable' };
  }
  if (!isRacketSwitchingComposition()) {
    return { ok: false, reason: 'racket-model-switching-unavailable-in-current-mode' };
  }
  if (racketModelSwitcher.getCurrentModel().id === modelId) {
    return { ok: true, modelId, message: 'Model already active', changed: false };
  }
  const probe = await racketModelSwitcher.probeModelAvailability(modelId);
  if (!probe.available) {
    return { ok: false, modelId, reason: probe.reason, changed: false };
  }
  // Prepare and initialize the target while the current detector keeps
  // serving frames; then wait for idle sessions so the synchronous commit
  // never disposes a detector that is still running a frame.
  const prepared = await racketModelSwitcher.prepareModel(modelId);
  if (!prepared.ok) {
    return { ok: false, modelId, reason: prepared.reason, changed: false };
  }
  if (prepared.alreadyActive) {
    return { ok: true, modelId, message: 'Model already active', changed: false };
  }
  await waitForFrameIdle();
  const committed = racketModelSwitcher.commitModel(modelId, prepared.prepared);
  if (committed.ok && activeAnalyzer instanceof LocalPoseShuttleAnalyzer) {
    activeAnalyzer.setRacketAnalyzer(racketModelSwitcher.getCurrentModel().analyzer);
    announceRacketModelChange(modelId);
  } else if (!committed.ok && prepared.prepared && typeof prepared.prepared.dispose === 'function') {
    prepared.prepared.dispose();
  }
  return committed;
}

function handleRacketModelSwitch(message) {
  const modelId = typeof message?.modelId === 'string' ? message.modelId.trim() : '';
  if (!modelId) {
    return Promise.resolve({ ok: false, reason: 'no-model-id-specified' });
  }
  return commitRacketModelSwitch(modelId);
}

async function handleGetAvailableRacketModels(message) {
  if (!racketModelSwitcher || !globalThis.BSoRacketModelSelector) {
    return { ok: false, models: [], reason: 'racket-model-selector-unavailable' };
  }
  const selector = globalThis.BSoRacketModelSelector;
  const models = [];
  for (const modelId of Object.keys(selector.AVAILABLE_MODELS || {})) {
    const probe = await racketModelSwitcher.probeModelAvailability(modelId);
    const config = selector.AVAILABLE_MODELS[modelId];
    models.push({
      id: modelId,
      label: config.label,
      experimental: Boolean(config.experimental),
      available: probe.available,
      reason: probe.available ? '' : probe.reason,
      current: racketModelSwitcher.getCurrentModel().id === modelId
    });
  }
  return { ok: true, models, currentModel: racketModelSwitcher.getCurrentModel().id };
}

/**
 * Handle Hough line detection for court calibration guidance.
 * Detects court lines in a frame and returns their coordinates.
 */
async function handleHoughDetection(message) {
  console.log("[Hough-Handler] Starting Hough detection");
  if (!globalThis.BSOHoughCourtLinesAdapter) {
    console.log("[Hough-Handler] Adapter unavailable!");
    return { ok: false, lines: [], reason: 'hough-adapter-unavailable' };
  }

  try {
    const { frameData, width, height } = message;
    console.log("[Hough-Handler] Frame data:", { frameData: !!frameData, width, height });
    if (!frameData || !width || !height) {
      return { ok: false, lines: [], reason: 'invalid-frame-data' };
    }

    // Convert frameData back to ImageData if needed
    let frame;
    if (frameData instanceof ImageData) {
      console.log("[Hough-Handler] Received ImageData directly");
      frame = frameData;
    } else if (frameData && frameData.data && typeof frameData.width === 'number' && typeof frameData.height === 'number') {
      // frameData might be a serialized object with array data
      // Create a new ImageData with the same dimensions and data
      try {
        console.log("[Hough-Handler] Creating ImageData from serialized object. Data length:", frameData.data ? frameData.data.length : 'undefined');
        // Handle both Uint8ClampedArray and regular arrays
        let dataArray = frameData.data;
        if (Array.isArray(dataArray) && typeof Uint8ClampedArray !== 'undefined') {
          dataArray = new Uint8ClampedArray(dataArray);
        } else if (!Array.isArray(dataArray) && typeof Uint8ClampedArray !== 'undefined') {
          // If it's already a typed array, convert to Uint8ClampedArray
          dataArray = new Uint8ClampedArray(dataArray);
        }
        console.log("[Hough-Handler] Expected data length:", frameData.width * frameData.height * 4, "Actual:", dataArray.length);
        frame = new ImageData(dataArray, frameData.width, frameData.height);
      } catch (e) {
        console.error('[Hough-Handler] Failed to create ImageData from frameData:', e);
        return { ok: false, lines: [], reason: 'failed-to-create-imagedata' };
      }
    } else if (typeof OffscreenCanvas !== 'undefined') {
      // If frameData is a bitmap or raw data, create a canvas and draw it
      const canvas = new OffscreenCanvas(width, height);
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        return { ok: false, lines: [], reason: 'canvas-context-unavailable' };
      }
      // Assume frameData is a bitmap
      ctx.drawImage(frameData, 0, 0);
      frame = ctx.getImageData(0, 0, width, height);
    } else {
      return { ok: false, lines: [], reason: 'unsupported-frame-format' };
    }

    console.log("[Hough-Handler] Calling detectCourtLines...");
    const result = await globalThis.BSOHoughCourtLinesAdapter.detectCourtLines(frame);
    console.log("[Hough-Handler] detectCourtLines returned", result.lines.length, "lines");
    return {
      ok: true,
      lines: result.lines || [],
      config: result.config
    };
  } catch (error) {
    console.error('Hough detection error:', error);
    return {
      ok: false,
      lines: [],
      reason: error instanceof Error ? error.message : 'hough-detection-failed'
    };
  }
}

function handle(message) {
  if (message.type === BSOProtocol.TYPES.SESSION_START) return handleSessionStart(message);
  if (message.type === BSOProtocol.TYPES.SESSION_END) return handleSessionEnd(message);
  if (message.type === BSOProtocol.TYPES.FRAME_SAMPLE) return handleFrame(message);
  // Handle custom model switching messages (non-protocol messages)
  if (message.action === 'switchPoseModel') return handleModelSwitch(message);
  if (message.action === 'getAvailablePoseModels') return handleGetAvailableModels(message);
  if (message.action === 'switchRacketModel') return handleRacketModelSwitch(message);
  if (message.action === 'getAvailableRacketModels') return handleGetAvailableRacketModels(message);
  return Promise.resolve();
}

if (typeof chrome !== 'object' || !chrome.runtime || !chrome.runtime.onMessage ||
    typeof chrome.runtime.onMessage.addListener !== 'function') {
  // The analyzer module can also be opened as a local diagnostics page; an
  // MV3 offscreen context is required for message handling.
} else {
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  // Handle Hough line detection for calibration (only via relay from service-worker)
  // The service worker relays the original 'detectHoughLines' message as 'detectHoughLinesRelay'
  // to avoid listener collision where both service-worker and offscreen would respond to the same message
  if (message && message.action === 'detectHoughLinesRelay') {
    console.log("[Hough-Offscreen] Received detectHoughLinesRelay message");
    Promise.resolve(handleHoughDetection(message)).then((result) => {
      console.log("[Hough-Offscreen] Sending response with", result.lines ? result.lines.length : 0, "lines");
      sendResponse(result);
    }).catch((error) => {
      console.log("[Hough-Offscreen] Error:", error);
      sendResponse({ ok: false, lines: [], reason: error instanceof Error ? error.message : String(error) });
    });
    return true; // Keep the channel open for async response
  }
  // Handle custom model switching messages (before protocol check)
  if (message && message.action === 'switchPoseModel') {
    Promise.resolve(handleModelSwitch(message)).then((result) => {
      sendResponse(result);
    }).catch((error) => {
      sendResponse({ ok: false, reason: error instanceof Error ? error.message : String(error) });
    });
    return true; // Keep the channel open for async response
  }
  if (message && message.action === 'getAvailablePoseModels') {
    Promise.resolve(handleGetAvailableModels(message)).then((result) => {
      sendResponse(result);
    }).catch((error) => {
      sendResponse({ ok: false, models: [], reason: error instanceof Error ? error.message : String(error) });
    });
    return true; // Keep the channel open for async response
  }
  if (message && message.action === 'switchRacketModel') {
    Promise.resolve(handleRacketModelSwitch(message)).then((result) => {
      sendResponse(result);
    }).catch((error) => {
      sendResponse({ ok: false, reason: error instanceof Error ? error.message : String(error) });
    });
    return true; // Keep the channel open for async response
  }
  if (message && message.action === 'getAvailableRacketModels') {
    Promise.resolve(handleGetAvailableRacketModels(message)).then((result) => {
      sendResponse(result);
    }).catch((error) => {
      sendResponse({ ok: false, models: [], reason: error instanceof Error ? error.message : String(error) });
    });
    return true; // Keep the channel open for async response
  }

  if (!BSOProtocol.isRuntimeMessage(message)) return false;
  void Promise.resolve(handle(message)).catch(async (error) => {
    const session = sessions.get(message.sessionId);
    if (message.sessionId && session) {
      await send(BSOProtocol.createRuntimeStatus({
        sessionId: message.sessionId,
        phase: 'fallback',
        message: 'Local analyzer failed; playback is unaffected.',
        capabilities: capabilityState(session.capabilities, { inference: false }),
        reason: error instanceof Error ? error.message : String(error)
      }));
    }
  });
  return false;
});
}
