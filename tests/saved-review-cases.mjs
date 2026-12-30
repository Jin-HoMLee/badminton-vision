import { readFileSync } from "node:fs";

const { broadcasts } = JSON.parse(readFileSync(new URL("../corpus/rally-review.json", import.meta.url)));
const otherUrl = broadcasts[1].url;
const otherKey = `youtube:${new URL(otherUrl).searchParams.get("v")}`;

// Saved review ownership: keep the rally data identical so a valid opening
// signature alone cannot hide a missing video check.
export function reviewCases(review) {
  const withSource = fields => ({ ...review, source: { ...review.source, ...fields } });
  return [
    ["missing", null],
    ["invalid", { ...review, intervals: [review.intervals[0], review.intervals[0]] }],
    ["unidentified", withSource({ videoKey: "", videoUrl: "" })],
    ["wrong key", withSource({ videoKey: otherKey })],
    ["wrong URL", withSource({ videoUrl: otherUrl })],
    ["usable", review]
  ];
}
