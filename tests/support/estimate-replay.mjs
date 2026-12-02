import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

// The accepted estimate-review workflow requires committed annotation replay, not
// detector accuracy. Only the detector seams read labels; composition is real.
export async function estimateReplay() {
  const timeline = JSON.parse(await readFile('corpus/timelines/bwf-ws-2026.json', 'utf8'));
  const context = vm.createContext({ console, setTimeout, clearTimeout, Uint8ClampedArray, chrome: { runtime: { onMessage: { addListener() {} }, sendMessage: async () => true } }, BSO_DIAGNOSTIC_FIXTURE: true });
  for (const file of ['src/extension/common/protocol.js', 'src/extension/common/player-tracking.js', 'analysis/index.js', 'src/extension/offscreen/offscreen.js']) {
    vm.runInContext(await readFile(file, 'utf8'), context, { filename: file });
  }
  let frame;
  const contains = (intervals, time) => intervals.some(x => time >= x.start && time < x.end);
  const analyzer = new context.BSOOffscreenAnalyzer.LocalPoseShuttleAnalyzer({
    environment: context,
    poseAnalyzer: {
      identity: { id: 'annotation-pose-seam', productionModel: false },
      async initialize() { return { available: true, backend: 'annotation-replay' }; },
      async analyze(sample) {
        const playing = contains(timeline.rallyActive, frame.time);
        const players = playing ? ['a', 'b'].map((trackId, i) => ({ trackId, state: 'tracked', bbox: { x: .2 + i * .3 + (frame.time * .4) % .3, y: .3, width: .2, height: .5 }, confidence: .9, keypoints: [] })) : [];
        return { inferenceAvailable: true, status: 'ok', result: { kind: 'lightweight-openpose', players, tracking: { schema: 'bso.player-tracking.result.v1', version: 1, sessionId: sample.sessionId, requestId: sample.requestId, mediaTime: sample.mediaTime, state: players.length ? 'tracked' : 'unknown', accepted: true, players }, strokeEvents: [] } };
      }
    },
    shuttleAnalyzer: { async analyze() { return { result: { shuttle: { state: 'unknown', trajectory: [], reason: frame.cut ? 'camera-cut' : 'no-candidate', evidence: {} } } }; } },
    racketAnalyzer: { identity: { detectionMethod: 'efficientdet-lite0-tennis-racket' }, async analyze() { return { detectionMethod: 'efficientdet-lite0-tennis-racket', state: 'tracked', detections: contains(timeline.courtView, frame.time) ? [{ confidence: .6, bbox: { x: .3, y: .3, width: .1, height: .1 } }] : [] }; } }
  });
  await analyzer.initialize();
  const views = [];
  for (let time = timeline.window.start; time <= timeline.window.end + 12; time += .125) {
    frame = { time, cut: contains(timeline.sceneChanges, time) };
    const envelope = await analyzer.analyze({ sessionId: 'test-session', requestId: 'frame-' + time, mediaTime: time, frame: { width: 4, height: 4, data: new Uint8ClampedArray(64) } });
    if (envelope) views.push(JSON.parse(JSON.stringify({ phase: 'result', sessionId: 'test-session', inference: true, stale: false, analyzer: envelope.analyzer || 'annotation-composition', fallbacks: [], currentMediaTime: time, result: envelope.result })));
  }
  return { timeline, views };
}
