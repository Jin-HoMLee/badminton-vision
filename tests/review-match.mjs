import { match } from './openings-match.mjs';
import '../src/state.js';
import labeler from '../src/rally-labeler.js';

// Keep the approved rally numbers while using real saved intervals, not a row-number key.
export function savedPractice() {
  const { videoKey, reviewId, rallies, confirmations } = match();
  const videoUrl = 'https://www.youtube.com/watch?v=practice';
  const source = { id: reviewId, videoKey, videoUrl, reviewWindow: { startSec: 0, endSec: 1010 } };
  const labels = [], intervals = [], entries = [];
  let last = 0;
  for (const { number, group, score } of rallies) {
    const start = group.start / 1000, end = number === 37 ? start + 2.6 : group.end / 1000;
    const step = (start - last) / (number - intervals.length);
    while (intervals.length < number - 1) {
      last += step;
      intervals.push({ id: `point-${intervals.length + 1}`, original: { startSec: last, endSec: last + 4 } });
    }
    intervals.push({ id: group.id, original: { startSec: start, endSec: end } });
    last = start;
    if (score) entries.push({ start, end, id: group.id, game: score.game, result: score.result });
    for (const { record } of group.items) labels.push({ ...record.original, eventId: record.eventId,
      videoKey, videoUrl, startSec: record.startSec, endSec: null, label: record.label, source: 'manual', status: 'manual' });
  }
  const doc = labeler.normalizeDocument({ source, intervals: intervals.map(i => ({ ...i, action: 'approve', verifier: 'Coach', verifiedAt: '2026-12-30' })), controls: [] });
  return BVState.stateForVideo({ videoKey, videoUrl, labeling: true, settings: { rallyReviewerName: 'Coach' }, manualLabels: labels,
    manualLabelsByVideo: { [videoKey]: labels }, rallyReviewsByVideo: { [videoKey]: doc }, matchFormatsByVideo: { [videoKey]: 'Doubles' },
    scoresByVideo: { [videoKey]: { videoKey, review: reviewId, entries } }, openingsByVideo: { [videoKey]: confirmations } }, videoKey);
}
