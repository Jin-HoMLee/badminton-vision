import assert from "node:assert/strict";
import { test } from "node:test";
import "../src/analysis.js";

const { BVAnalysis } = globalThis;

test("11-column Shots CSV keeps shot details and leaves the hitter blank on re-export", () => {
  // README §4.5: the old label panel's export must stay readable even if the current writer changes.
  const header = "video_url,shot_id,start_sec,end_sec,label,longitudinal_position,lateral_position,timing,intention,impact,direction";
  const videoUrl = "https://video.example.test/club-final#t=0,30";
  const shots = [
    `"${videoUrl}",r1-s1,0,0.625,Serve,,,,,,`,
    `"${videoUrl}",r1-s2,0.625,,Lift,front,backhand,late,defensive,below,cross`
  ];
  const parsed = BVAnalysis.parseShotsCsv([header, ...shots, ""].join("\r\n"));
  assert.equal(parsed.ok, true, parsed.error);

  const { records } = BVAnalysis.normalizeImportedShots(parsed.rows, { now: "2026-01-01T00:00:00.000Z" });
  const summary = BVAnalysis.calculateManualDatasetSummary(records);
  const rows = summary.records.map((record, index) => BVAnalysis.manualRecordToShotRow(record, videoUrl, index));
  const csv = BVAnalysis.toShotsCsv(rows, { includeManualMetadata: true });
  assert.deepEqual(csv.trimEnd().split(/\r?\n/), [
    `${header},player,provenance`,
    ...shots.map(shot => `${shot},,manual`)
  ]);
});
