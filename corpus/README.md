# Phase-1 evaluation corpus: hand-marked broadcast timeline metadata

A small, metadata-only evaluation corpus for camera-grammar rally segmentation.
Each entry is a **public source URL plus media-time intervals and provenance** -
no video, no extracted frames, no screenshots, no browser profiles, no
machine-specific paths. The corpus is offline: nothing here needs network
access or playback to read or validate.

> Scope decision: this is the metadata-only Option A reference set. It makes no
> claim that any source clip is legally usable: `rights.status` is
> `not-cleared` because this change records no license, permission,
> public-domain, or reuse-rights evidence. A public URL is not a rights grant.
> No media is stored or redistributed.

It comes from the Phase-0 court-view probe (E1/E2 entry gates). That
investigation's report is not copied here; this directory is the durable
substrate, and `SCHEMA.md` is the field-level contract.

## Rights-cleared source records (separate from this evaluation manifest)

Manual-label sources use the machine-readable `source-provenance.schema.json`
and are persisted per video by the extension. Portable
`bv-manual-label-package/v1` JSON carries that source record alongside manual
labels; CSV remains labels-only and conveys no rights. `dataset-card.schema.json`
and `dataset-card.template.json` make media rights, annotation rights, consent,
match-level splits, intended uses, prohibited uses, and the no-training status
explicit. See `docs/manual-labeling.md` and `docs/capture-and-consent.md`.

These artifacts do **not** change this directory's broadcast boundary. BWF,
broadcast, and other uncleared public-URL entries remain metadata-only,
`mediaIncluded: false`, and evaluation/reference-only.

## Inventory

Five canonical broadcasts, each with a 300 s window. `courtView` is the marked
wide-court interval list; `rallyActive` is the captain-verified live-play
interval list; `transitions` is the hand-marked `sceneChanges` count; `verified`
is the per-candidate adjudication count. The inventory is extensible:
added broadcasts must add their manifest and timeline records plus their own manifest checksums;
the fixed Phase-0 fixture remains responsible only for the five canonical
records.

| key | discipline | render | window (s) | court-view | transitions | verified |
|---|---|---|---|---|---|---|
| `bwf-ws-2026` | women's singles | 1920x1080 | 1050-1350 | 11 intervals / 149.3 s | 44 | 48 |
| `bwf-md-2026` | men's doubles | 1920x1080 | 1200-1500 | 10 intervals / 94.9 s | 34 | 43 |
| `bwf-md-2018` | men's doubles (2018 era) | 1280x720 | 1200-1500 | 15 intervals / 103.9 s | 59 | 70 |
| `club-fixed-cam` | club match, one static camera | 1920x1080 | 900-1200 | 1 interval / 301.3 s | 0 | - |
| `negative-basketball` | basketball (negative) | 1920x1080 | 200-500 | 0 | 0 | 42 |

Totals: 649.4 s of marked court view, 137 hand-marked transitions, 203 verified
candidates. Axes covered: singles and doubles, 1080p and 720p, modern and
2018-era production, broadcast multi-camera grammar vs a single amateur fixed
camera, a zero-cut control, and a non-badminton negative.

The `rallyActive` intervals are independently adjudicated from direct playback
by the captain, separately from camera framing. `rally-review.json` contains
the accepted active boundaries plus a complete evidence ledger for all 32
reviewed proposals, including corrections, removals, comments, verifier
identities, and timestamps. The two control decisions are retained there as
well. `negative-basketball` and the fixed-camera control keep empty arrays
rather than inventing active play.

`negative-basketball` is different in kind and the schema says so:
`sceneChangesComplete: false` and `verifiedCandidatesOnly: true`. Its usable
transition list lives only in `verified/negative-basketball.json` and it must be
excluded from any recall/false-rate gate. `club-fixed-cam` has no verification
file because it raises no candidates (it is the zero-true-cut control).

## Adding a broadcast

1. Add one entry to `corpus/broadcasts.json` with a stable `key`, the public
   `url`/`videoId`, `discipline`, `production`, `quality`, and the 300 s
   `window` (`start` + `seconds`). For a noncanonical addition, also add
   `sourceChecksums.timeline` and, when applicable,
   `sourceChecksums.verified` to that manifest entry.
2. Add `corpus/timelines/<key>.json` following `SCHEMA.md`. `broadcast`, the
   filename, and the `url` must all agree with the manifest entry.
3. Mark from contact sheets rendered from the live player at the
   `markResolutionSeconds` quantum (this corpus uses 2 Hz sheets, 0.5 s).
   Record the exact court-view definition in `courtViewDefinition`. Rally
   activity must be adjudicated separately from framing; put accepted intervals
   in `rallyActive` and retain every proposal's evidence in `rally-review.json`.
   A missing optional field means "not marked", never "false". Do not infer
   `shuttleTrackable` from either label.
4. If you adjudicated detector candidates, add `corpus/verified/<key>.json`.
   Record verdict reversals in `correction`; never overwrite the original.
5. If a broadcast is only partially marked, set `sceneChangesComplete: false`
   and keep it out of gates.

Prefer extending this corpus over creating a parallel one. Imported datasets
(for example ShuttleSet or BadmintonDB) must keep their own `imported:*`
provenance value rather than being merged into a hand-marked array.

## Validating

```sh
node --test tests/timeline-corpus.test.mjs   # focused corpus validation
npm test                                     # full repository behavior suite
```

The focused test is offline and checks that: every file parses against its
`bv-timeline-corpus/*` schema string; the five canonical broadcasts remain
present while additional declared broadcasts are discovered automatically;
every timeline and verification file references a declared broadcast and URL;
`courtView`, `rallyActive`, and `sceneChanges` are ordered, non-overlapping,
finite intervals inside the measured window (within the marking quantum);
`sceneChangesComplete`/`provenance` semantics hold; verification files retain
their threshold, method, per-candidate verdicts, and the recorded correction;
and no committed file contains an absolute filesystem path.

It also pins the provenance chain for the five canonical broadcasts into the
derived evaluation fixture `test/fixtures/scene-change-evidence.json`, which
embeds a canonical manifest checksum, the canonical URLs/windows, and the sha256
of each committed canonical `timelines/<key>.json` and
`verified/<key>.json`. These checksums use the original file bytes with LF line
endings. The check accepts a Windows checkout that converts every LF to CRLF;
mixed line endings and all other byte changes still fail. The committed timeline
checksums cover the inherited records and captain-verified rally fields.
**If you change a canonical corpus file, regenerate that fixture; for a
noncanonical addition or change, update its manifest `sourceChecksums`** -
otherwise the recorded provenance no longer describes the corpus.

## Honest limits (carried with the data)

- Scene-change marking resolution is 0.5 s and the hand-marked scene-change
  record is one unreplicated marker; near-identical cuts can be under-marked.
  `verified/<key>.json` recovers the ones a 0.15 histogram could see, and
  records the one verdict that was reversed after a dense re-check.
- One 300 s window per broadcast, chosen for play density rather than sampled
  at random. Per-event recall and per-second-of-court-view rates are the
  comparable numbers; the transition rate is not unbiased across a whole match.
- `rallyActive` is captain-verified from direct playback, separately from
  camera framing; `rally-review.json` retains the complete evidence ledger,
  including removed proposals and corrections. `shuttleTrackable` remains
  absent because no shuttle-visibility labels were collected.
- The fixed-camera control remains intentionally unmarked for rally activity
  rather than treating its uninterrupted framing as continuous play.

## Provenance of the files themselves

The broadcast manifest, court-view intervals, scene-change intervals, and
verification records were inherited from the Phase-0 probe
(`data/badminton-court-view-probe/artifacts/corpus/`). The rally-active
intervals were imported from five widget review exports after direct-playback
verification by the captain. The committed metadata preserves corrections,
removals, comments, verifier identities, timestamps, and both control
verdicts; it redistributes no media and grants no rights to source videos. The
`markedFrom` and `method` strings refer to the probe's scratch workspace,
which is intentionally not committed because it holds debug imagery.
