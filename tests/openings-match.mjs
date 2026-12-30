import labeler from '../src/rally-labeler.js';
import '../src/analysis.js';

// Fictional short serve, lift and smash examples from the approved Openings preview.
const examples = [
  [6, 139, 'A', 2], [7, 164, 'A', 1], [8, 196, 'A', 2], [15, 462, 'B', 2],
  [19, 550, 'let', 1], [20, 571, 'A', 2], [21, 609, 'A', 2], [22, 634, null, 2],
  [26, 741, null, 2], [28, 786, 'B', 1], [31, 849, 'A', 1], [33, 902, 'B', 1],
  [35, 959, null, 2], [37, 1001, null, 1]
];

export function match({ side = 'A', singles = false, type = 'Short', placement = 'Middle' } = {}) {
  const videoKey = 'youtube:practice', reviewId = 'practice';
  const other = side === 'A' ? 'B' : 'A';
  const doc = { source: { id: reviewId, videoKey }, controls: [], intervals: [] };
  const entries = [], labels = [];
  for (const [number, start, result, hitter] of examples) {
    const id = `serve-${start}`;
    doc.intervals.push({ id, original: { startSec: start, endSec: start + 4 }, action: 'approve', verifier: 'Coach', verifiedAt: '2026-12-30' });
    if (number !== 35) entries.push({ id, start, end: start + 4, game: number < 26 ? 1 : 2, result });
    const players = [side + '1', other + '1', side + hitter, other + '2', side + (3 - hitter)];
    const shots = ['Serve', 'Lift', 'Smash', 'Block', result === 'B' ? 'Net Shot' : 'Net Kill'];
    const offsets = [0, 0.8, 1.95, 2.66, 3.32];
    for (const [i, offset] of offsets.entries()) {
      if (number === 19 && i > 2) break;
      labels.push({ eventId: `hit-${start + offset}`, startSec: start + offset, endSec: null, label: shots[i],
        original: { player: singles ? players[i][0] : players[i], serveType: type, servePlacement: placement } });
    }
  }
  const scores = labeler.scoreRows(doc, { videoKey, review: reviewId, entries });
  const { groups } = BVAnalysis.groupLabels(labeler.shotRows(doc, true), labels);
  const confirmations = {};
  const rallies = groups.map((group, i) => {
    const number = examples[i][0];
    if (![22, 37].includes(number)) confirmations[group.id] = BVAnalysis.opening(group, videoKey).signature;
    return { number, group, score: scores.find(row => row.id === group.id) };
  });
  return { videoKey, reviewId, confirmations, rallies, pendingHits: [] };
}
