# Developer rally-boundary review widget

## Scope and enablement

Players open **Label it myself → Match editor → Rally timeline**. The separate developer panel is off by default. Both panels share the review, selection, and history without starting inference. The Match editor previews edge changes until a review decision or **Cancel timing**. With the player timeline closed, the developer panel retains its direct edge edits. Shot saves are independent. The service worker serializes match writes and compares the video's version and local confirmations before replacing its data. A stale tab must not overwrite newer edits.

To open the separate panel:

On a YouTube watch page:

1. Open **Settings** from the popup gear or overlay access menu.
2. Expand **Developer tools**.
3. Enable **Rally boundary review**.
4. Import one source review JSON file, or start an empty full-duration review
   for the current video.

Turning the developer toggle off hides the widget without deleting its review.
The toggle is global; review documents, panel geometry, and collapse state are
video-local. Review documents are stored in
`bvState.rallyReviewsByVideo[videoKey]`, using the same
`BVState.videoKeyForUrl` identity as manual labels.

Manual point marks live separately in `bvState.scoresByVideo[videoKey]`, guarded by the same match version. Each mark names the review, interval and effective times. Linked marks refer to the preceding interval, not a row number. See [Find a rally by score](manual-labeling.md#find-a-rally-by-score).

The switch controls only the separate panel. Neither opening the player timeline nor viewing the summary turns it on.

### Add latest estimate

**Add latest estimate**, above the timeline, explicitly saves the latest
completed, synchronized current-video estimate as one **pending review** draft.
It does not start inference, seek the player, change live counts, or approve a
rally. Detector accuracy remains unmeasured. Enable inference separately to
receive estimates; the editor remains off by default.

The action reads both original bounds and identity from the same completed
`rallyEnd` record, even when `rally` already describes the next active rally.
Unfinished, stale, fallback, fixture, foreign-session and out-of-review-window
results cannot be added. Unavailable actions explain why beside the button.
The saved interval uses the existing version-1 JSON format, with immutable
`original` bounds, the same initial `corrected` bounds, `action: unresolved`,
and empty review evidence. Use the existing editor to correct, approve or
remove it; verified export still requires human evidence.

Repeated result identities and identical original ranges cannot duplicate,
overwrite or restore corrected/removed entries. Video-local intake receipts
in `bvState.rallyEstimateReceiptsByVideo` survive reload, undo and JSON
replacement, independently of the review document; undoing intake therefore
does not make that estimate eligible again. Receipts contain only identity
and range keys and are not exported. A new review can still add missing rallies
manually. A pending estimate makes previously complete totals provisional and
blocks Reviewed CSV until the review is complete again. Draft and verified JSON
rules, ranked exports, Shots CSV and manual shot labels are unchanged.

## Playback and timeline interaction

The widget uses the content script's existing video discovery, replacement, SPA
navigation, rendered-video anchoring, and media-time updates. The blue playhead
tracks the active `HTMLVideoElement.currentTime`. In either timeline, clicking a
retained rally bar seeks to its start. Clicking or dragging the playhead or
empty track seeks to the chosen time. The Match editor also reuses the bar seek for deliberate game-column and **Go to serve** jumps. Only these actions assign `currentTime`.
Selecting a shot or opening the editor from Match summary never seeks. The explicit Go to serve action uses the editor’s existing score jump. Neither panel
changes `paused`, `muted`, `playbackRate`, `src`, player
geometry, or player styles. Play, pause, rate, theater, and fullscreen remain
YouTube controls.

- **Zoom in/out** expands or contracts the complete review window around the
  center of the visible viewport.
- A single compact toolbar directly above the timeline contains **Zoom out**,
  scale, **Zoom in**, **Scroll left/right**, **Undo/Redo**, and the right-aligned
  **Set start/end from playhead** actions. Every action has a visible button
  treatment, familiar icon, accessible label, tooltip, and disabled state where
  it cannot currently apply. **Add missing rally** is available in that same
  toolbar.
- The timeline's native horizontal scrollbar exposes the expanded range.
- **Undo** and **Redo** reverse saved interval boundary changes, additions,
  removals/restores, and review evidence/state changes. They write the restored
  document immediately; disabled buttons indicate an empty history stack.
- Each active rally is exactly one interval bar. Bars are packed horizontally
  on one lane in time order; a second row opens only when two ranges would
  overlap. The contained left and right edge hit zones edit start and end.
  There are no separate boundary markers.
- Click/tap the bar body to select it and seek the blue playhead and YouTube
  player to that interval's start. Selection never changes review state. The
  bar body is not draggable. Only the start/end edge hit zones stretch or
  shorten the interval; edge drags snap/clip to the blue playhead when they
  pass near it.
- Timeline colors and the editor badges below use the same coding: orange
  dashed = pending review, green = approved, lime = added, purple =
  corrected, red labeled removed = false-positive removal kept at its original
  start/end. The selected bar gets a bright ring only; selection is not a
  correction. The playhead line is centered on the exact media second so it
  coincides with interval edges at the same time.
- **Set start from playhead** / **Set end from playhead** copy the current
  playhead time onto the selected interval (clamped and ordered so start stays
  before end). Newly added missing rallies use the same editor and edge handles.
- With an edge focused, `Left`/`Right` changes it by 0.1 seconds and
  `Shift+Left`/`Shift+Right` changes it by 1 second. The compact Start/End
  fields are the one authoritative editable current range. They accept human
  clocks (`h:mm:ss.sss`, `m:ss.sss`) as well as plain seconds; the stored value
  remains a millisecond-rounded second number. The original proposal is shown
  once as compact provenance only when the current range differs.
- While a comment, reviewed-by, date, or clock field inside the widget is focused,
  widget keybinds and YouTube page shortcuts are suppressed for those keys.
  Focus leaving the field restores both.
- **Reviewed by** is the human recording the decision. It uses a plain-language
  label and remembers the last non-empty value (for example `Jin-Ho Lee`) so it
  does not need retyping on every interval. **Review date** autofills with the
  current UTC timestamp whenever the field is empty on open or save.
- Every edit is clamped to the review window and enforces `start < end`.
  Changing seconds reopens comment/verifier/date evidence.

**Add missing rally** saves an interval at the observed media time. Both this
and **Add pending rally** give each new addition a fresh, stable UUID, even
when its times match an undone rally. Restoring the same rally through history
preserves its ID. The editor and summary show rally numbers and times instead.
**Remove false positive**
turns either a proposed or added interval into a durable removal kept at the
same start/end on the timeline (red, labeled removed) and requires the same
non-empty comment/Reviewed by/date evidence as an approval so later analysis
can see why it was removed. If those fields are empty, the panel keeps the
interval and shows an inline error that names the exact empty fields. Removal
evidence stays editable; the bar can be restored.

When the developer widget is enabled on a fresh supported video, the
workspace is created automatically after video metadata is available. It uses
the active video's canonical identity and duration, starts with zero intervals,
and remains incomplete until the reviewer explicitly confirms the empty set or
adds/reviews a rally. JSON import still replaces that video-local document
only after its identity check succeeds.

Imported reviews keep every interval as a visible, selectable timeline
record, including short late-window records: bars have a small visual minimum
and their narrower edge hit zones leave a center body target. The viewport's
bounded pan controls then expose records beyond the first fit-width view without
changing media time or selection.

The timeline navigation buttons are disabled when the review fits the viewport,
and become bounded earlier/later pan controls only after zoom creates real
horizontal pan state. Panning does not change media time or interval selection;
zoom and layout rerenders recompute the boundary state. Set start/end use
separate interval/playhead icons, while the collapsed playback-help affordance
is a compact question-mark button with the accessible name `Show help`.
Review actions reuse the approved, corrected, and removed semantic tokens used
by their resulting timeline bars as subordinate leading-border/icon cues. The
neon priority fill remains reserved for the single primary action; neutral
secondary action surfaces never imply a timeline outcome. Text and icons stay
present as non-color cues.

The panel's user-resize bounds follow the rendered YouTube presentation
container. Fullscreen removes the theater-mode width ceiling and permits a
larger user-sized panel while preserving its current pixel size when valid;
leaving fullscreen clamps it back inside the normal player margins and above
the native control strip. Layout and fullscreen/resize transitions recompute
these bounds without forcing the panel to full width.

Hit testing treats every visible pixel of the rally panel as a hit target: the
Developer playback help callout, black/empty body background, buttons, fields,
and timeline controls. Clicks never reach YouTube while the cursor is over the
panel; within the panel, the foreground control under the cursor still receives
the event first. The panel body scroll position is preserved across selection
changes, button clicks, and other re-renders so the view does not jump back to
the top. Developer playback help is placed after the primary review content
near the bottom of the panel; it can be dismissed and restored with **Show
playback help** in that same lower area. Overlay panels use one restrained
translucent surface token so
video details remain faintly visible behind them without blur; text, fields,
controls, focus states, and boundaries remain opaque/readable, and transparency
never changes pointer hit-testing. The **Validation cases** section contains
optional expected outcomes, kept distinct from rally intervals: **Expected no
rally · fixed-camera badminton** and **Expected non-badminton content ·
basketball**. Each case can be added or removed with the same toggle action;
**Confirm expected result** and **Not true** preserve explicit evidence state.
The canonical JSON keeps the stable `empty-set` and `inactive` kinds for
compatibility. A basketball/non-badminton case does not acquire a phantom
no-rally requirement merely because it contains zero rally intervals.

## Canonical JSON contract

Exports use UTF-8 JSON with schema `badminton-vision.rally-review`, version 1.
`src/rally-labeler.js` is the canonical normalizer and serializer. Seconds are
finite non-negative JSON numbers rounded to milliseconds.

```json
{
  "schema": "badminton-vision.rally-review",
  "version": 1,
  "source": {
    "id": "bwf-ws-2026",
    "label": "BWF women's singles 2026",
    "videoKey": "youtube:VIDEO_ID",
    "videoUrl": "https://www.youtube.com/watch?v=VIDEO_ID",
    "reviewWindow": { "startSec": 100, "endSec": 220 }
  },
  "intervals": [
    {
      "id": "bwf-ws-2026:rally-001",
      "sourceId": "bwf-ws-2026",
      "original": { "startSec": 110, "endSec": 114.5 },
      "corrected": { "startSec": 110.125, "endSec": 114.75 },
      "action": "correction",
      "comment": "Serve contact and shuttle-down transition checked.",
      "verifier": "reviewer-handle",
      "verifiedAt": "2026-09-20"
    }
  ],
  "controls": [
    {
      "id": "club-fixed-cam:empty",
      "sourceId": "bwf-ws-2026",
      "kind": "empty-set",
      "label": "Expected no rally · fixed-camera badminton",
      "state": "rejected",
      "comment": "Rallies are visible in this source.",
      "verifier": "reviewer-handle",
      "verifiedAt": "2026-09-20"
    }
  ]
}
```

### Identities and interval fields

- `source.id`, `intervals[].id`, and `controls[].id` are stable identities.
  Import rejects duplicates.
- `source.videoKey` must match the active video's canonical key. A missing key
  is filled from the active video; a conflicting key is rejected rather than
  leaking data across videos.
- Proposed intervals keep immutable `original` seconds. `corrected` carries the
  current accepted/editable seconds. An addition has `original: null`; a
  removal retains its original and last corrected values even though it has no
  active bar.
- Interval `action` is `unresolved`, `approve`, `correction`, `addition`, or
  `removal`.
- A validation-case `kind` remains `empty-set` or `inactive` for canonical
  compatibility; the UI presents these as expected no-rally/fixed-camera
  badminton and expected non-badminton/basketball outcomes. `state` is
  `unresolved`, `confirmed`, or `rejected`. `rejected` explicitly records that
  the proposed expected outcome is not true; it is not an unresolved omission.
- `verifiedAt` is `YYYY-MM-DD` or an ISO UTC timestamp.

The importer also accepts the corpus-oriented shorthand below and normalizes it
to the canonical shape. This preserves the manifest's `source`, `start`, and
`end` seconds semantics while generating stable sequential IDs only when an
input omitted one:

```json
{
  "source": "bwf-ws-2026",
  "videoKey": "youtube:VIDEO_ID",
  "reviewWindow": { "start": 100, "end": 220 },
  "rallies": [
    { "id": "bwf-ws-2026:rally-001", "start": 110, "end": 114.5 }
  ]
}
```

Import followed by export always passes through `normalizeDocument`; exporting
that result again is byte-stable under `serialize`. **Export draft JSON** is
available while work remains. **Export verified JSON** is disabled until every
interval and supplied validation case has an action/state plus required
verifier/date evidence (approval comments are optional; correction/removal
comments remain required), and until no confirmed empty/inactive case
contradicts an active interval. Active rallies in the same review must also
share no time. The check uses corrected bounds when present, otherwise the
original bounds. Nested and identical ranges conflict; touching endpoints do
not. Each overlapping pair lists both IDs and times. Select either to focus
its editor without seeking. Correct a boundary or mark a false positive with
the required evidence. Removals stay in JSON but do not count as overlaps.
Draft import, editing, undo/redo and draft export remain available; the check
never merges or deletes records.

If a browser extension reload invalidates the content context during a save,
the widget keeps the in-page evidence visible and reports an actionable
reconnect/reload message instead of surfacing an uncaught context error. No
review data is silently treated as saved in that state.

When completion is blocked, the panel lists each unresolved rally label or
validation case by identity, time range/review window, and exact missing
requirement. Each entry is a focusable action that returns to the relevant
editor when it still exists.

The review store and JSON contain timestamps and text evidence only. The widget
never stores or exports video, audio, image data, decoded frames, or model
output.

## Match summary and Rallies CSV

Open Match summary from the video. For a saved review, **Reviewed rallies** follows Manual labels even with Developer tools off. Check **First 3 shots** for each reviewed rally even while others are pending. The hitter-specific frequency table and Reviewed CSV wait for completion. The [match review tools](manual-labeling.md#review-a-match) can use individually checked rallies sooner.
The editor range can span the whole video; only retained, saved decisions
count. Zero retained intervals does not mean there was no play. While review
is unfinished, provisional totals count only resolved, fully evidenced active
intervals. Overlaps or contradictory controls suppress those totals.

After completing the review, open a **Manual labels** count with a click,
Enter or Space. One list opens at a time, in video time order. **None** means
no matching saved labels, not no shots. The column needs both retained rallies
and saved labels. **Not grouped** below the table explains any remaining labels.
In **Match**, the lists together account for Total labels. Selecting a game hides other rallies, unscored rallies and **Not grouped**. Manual totals and CSV exports still cover the whole match. Even with review off, manual
statistics and the manual rows in Shots CSV use only the opening video's saved
labels. Corrections replace the same event, never an event from another video.

A label starts inside a retained rally from its corrected start up to but not
including its end, to the millisecond. For unambiguous contacts, the display links each shot to the next hit or the rally end. The saved end remains in the raw export and opening identity. A label ending later is inconsistent and appears only under
Not grouped, as do missing or invalid times and starts outside retained ranges.
The summary neither adjusts times nor fills in missing shots.

**Rallies CSV** shows the selected source and downloadable row count. Reviewed
is the default with a review. The review must pass the same completion check
as verified JSON and retain at least one rally. The list and CSV use corrected
times in chronological order, including additions but not removals. Each
`badminton-vision-rallies.csv` row fills only `rally_id`, `start_sec` and
`end_sec` (milliseconds shown as decimal seconds). The other five fields stay
empty; comments and reviewer details stay out. The summary rounds each duration
from millisecond endpoints and rounds the average to the nearest millisecond.
If a retained ID looks like a spreadsheet formula, the summary still shows the
saved rows but disables Reviewed CSV. Correct the ID in the source JSON before
importing it again. The extension does not rewrite IDs.

Choose Ranked explicitly when rankings exist. It keeps all ranked rows, not
just the five displayed highlights, and still needs ten completed inputs.
Ranked (demo) identifies the fixture. Without a review or the developer panel, only Ranked
is available. Neither source downloads just headers. After changing video,
open a fresh summary from that video. If data changes during a download request,
check the refreshed source and count before clicking again. Shots CSV and the
editor's draft and verified JSON exports remain separate.

## Test gates

```sh
node --test tests/rally-labeler.test.mjs tests/summary-rallies.test.mjs
node --test tests/live-onboarding.test.mjs
npm run check
```

`tests/rally-labeler.test.mjs` covers normalization, zoom/scroll, pointer math,
resize invariants, add/remove, controls, completion, and canonical round-trip.
The content behavior path covers playhead updates, pointer/keyboard/numeric edge
edits, persistence/reload, developer opt-in, completion, and JSON import/export.
Its estimate-intake journeys replay committed `bwf-ws-2026` timeline annotations
through the real offscreen composition with annotation-derived detector seams
(`tests/support/estimate-replay.mjs`), then exercise content intake, the next
active rally, repeats, correction, removal, navigation, reload, undo receipts,
and verified JSON export. The rejection matrix covers incomplete/stale/fallback/
fixture/foreign-session/out-of-window inputs. These are review-workflow checks,
not detector measurements; no source video frames are used.
The dedicated-browser acceptance procedure is in `docs/e2e-smoke.md` under
**Developer rally-boundary review acceptance**.


### Private review storage

`BVMatchTools.snapshot` joins `lookupSavedReview`, current shot groups, pending contacts, opening checks and validated score rows. `reviewEpochs` distinguishes imports that reuse source and interval IDs, and undo/redo restores each review’s identity and private notes against the current evidence. Import, undo of an import and redo of an import always clear opening confirmations, even for identical bounds. `reviewNotesByVideo` schema 1 holds the private bookmark list and question, break decisions, formation and cover suggestions, and miss/pressure references. The serving role is derived, never independently saved.

`REVIEW_NOTE` runs on the same worker queue as `STORE_MATCH` and `CHECK_OPENING`. It checks the active video, review identity, match version, confirmations and note revision, and reconstructs the relevant references before writing. Notes have their own revision so a note cannot reset a pending score undo. A pending addition must still have its exact unmarked gap at commit. Recovery downloads omit private notes. Ordinary editor and popup writes take the worker’s latest notes, not the page’s copy. Replacement and timing changes invalidate references on read without moving them to another rally. Use `tests/match-tools.test.mjs`, `tests/live-onboarding.test.mjs` and `tests/summary-rallies.test.mjs` for the combined checks.
