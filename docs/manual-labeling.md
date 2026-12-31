# Manual labeling

## Mark shots and check the opening

If saving fails, reopen **Label it myself** and choose **Retry save**. If another tab changed the match, **Keep a copy and refresh** loads its saved work without writing over it. Expand **Local edits before refresh** to read or download your previous hits, labels, drafts in both formats, timing and evidence. This reference copy stays on the page until reload and is not an import file.

**Label it myself** opens the **Match editor** without inference. Drag the header, resize from the grip, or collapse the editor. Choose **Match format** once per video. **All shots** lets you mark any shot in the match. Keep the same player names after changing ends: **Singles** offers A/B and **Doubles** offers A1/A2 against B1/B2. Choose a player again to clear the name. Switching formats never assigns players or changes a saved label.

### Mark now, label later

Tap **Mark hit** at each contact, or press **H** while the Match editor has focus. Collapse the panel to see the court; closing it turns the shortcut off. The button reads the current video time, not the last displayed clock. Watch the count and wait for **Saved** before leaving. **Not saved** means the work is still on this page: choose **Recover** to expand the editor and retry or keep a copy. A reload keeps only acknowledged work.

**Label hits** opens the earliest unfinished hit in view. Choose a **To label** row or a dashed dot on the timeline to work out of order without seeking. **This rally** uses the saved start (included) and end (excluded); use **All shots** for contacts outside those bounds or without a rally. Preview the time directly or in 0.1-second steps. Choose **Save time** to keep just the time, **Save label** to save both, or **Cancel** to discard the preview. Equal times stay separate: fix the time or remove the extra hit before saving. **Undo hit** removes the most recent pending tap, **Remove hit** removes the selected one and **Restore hit** brings the last removal back.

Choose the shot and optionally the player, serve details and dimensions. **Save label** replaces only this hit. The next unfinished hit opens with no shot or player selected, wrapping once or returning to the list. **Save correction** keeps the saved shot open. **Undo** after a conversion brings back the hit. Start and End still edit one draft; repeated starts are not separate taps.

Pending hits stay local under `hitsByVideo`, separate from labels, scoring and review evidence. They never add shot numbers, change linked ends, or count in statistics, the stroke feed or exports. A hit from the rally start through the third saved shot blocks confirmation and comparison. **Edit labels** returns to the rally. Check the opening again after resolving the gap, even if you undid the mark.

### Label a shot directly

1. Mark **Start** at contact. For an ungrouped shot you can also mark **End**. Choose one of the eleven strokes (keys 1–9 select the first nine). Expand **Dimensions** if needed.
2. For **Serve**, optionally choose Short, Flick or High, then To the T (along the centre line), Middle (halfway across the receiving half-court), Across (angled out) or Outside (towards the sideline). Use the header to jump between steps. Choose a detail again to clear it. Changing to another stroke clears both details.
3. Choose **Save label** beside the pending shot. Select a saved row to edit it, then **Save correction** or **Cancel**. Saving changes one shot, not the opening check.
4. Expand **Rally timeline**. Start or import a review if needed. Add a missing rally, adjust the edges, then open **Review details** to record the decision. **This rally** shows all matching shots, with no restriction on the hitter. **All shots** includes ungrouped labels. White is A, outlined black is B, and gray means unassigned. Select a shot bar, dot or list row without seeking. For a changed shot, save, discard or keep editing before switching.

   Clear contacts run to the next hit or to the rally end. The numbers restart in each rally. Ties are not ordered by guesswork. Timing changes preview the affected shots before saving. Neither a derived end nor a rally correction rewrites a shot in the exported files. Fold the timeline to label shots alone. The optional developer panel uses the same saved review, not a second copy.

   Open **Match summary → First 3 shots** once that rally is reviewed, even if another is pending. The return must come from the receiving side and the third shot from the server or their partner. **Next unchecked** finds another eligible opening. **Edit labels** returns to the selected rally without seeking.
5. Choose **Confirm first 3 shots** only if you marked every contact from the serve through the third shot. A fifth-shot smash can look like the third shot if you skipped two contacts. Mark missing shots in All shots first. **Undo confirmation** keeps the labels. Changing the opening, its serve details or rally bounds requires a fresh check, even after undo. A later shot does not. Confirmations stay local to the video and never travel in an export.

## Find a rally by score

In **Rally timeline**, choose a saved, reviewed rally. **Set score** records the game and score *before* the serve, Side A first. Start anywhere, even at 20-all in Game 3. **Love-all** fills both zeros; **Unknown** records just the game. Keep A and B on the same players when they change ends.

**A won** or **B won** marks the point, not the last hitter. **Let** adds no point. You can mark any of these without a score or shots. Change your choice, **Clear result** to leave it unknown, or **Undo score** to reverse the last scoring edit on that rally. A suggested score counts only when you mark that next rally. Change an earlier result and linked scores follow until a score you entered separately. After a cut, set the score yourself. **Check score** means a link or time changed; set it again before using it for lookup. A replacement review starts without scores, even if the rally numbers match. Timeline **Undo** brings back the original review with its own scores.

The board shows the last marked score at the playhead. Points appear at rally end, not before. Select a game to jump to its first recorded serve, or use **Find score** and choose **Go to serve** by rally number and time. A let and its replay can have the same score. In **Match summary**, game buttons instead filter reviewed rallies and openings without seeking. **Match** restores all games and unscored rallies. These local marks do not affect opening checks, rankings, CSV or JSON exports.

## Review a match

- **Match editor → Rally check** flags contacts within a second outside a cut and gaps of at least 12 seconds. These are prompts, not detections. Choose a warning, **Preview timing**, adjust the edge on the existing timeline and save the correction with review details, or **Cancel timing**. A new hit can make an open preview out of date. Cancel and reopen it. Mark a pause as a break or add a pending rally, then check its timing before scoring it. The timeline’s Undo and Redo apply to saved cuts. Undo break is separate.
- **Match summary → Points won on serve** pools the same serve, return and third shot across hitters. Choose a game, format, serving side, serve, return or third shot. Only confirmed openings with a current point winner count as decisions. Open the exclusions to check missing results, lets and unchecked starts. Compare two rallies by shot number, player and clock time. A difference is not proof of what won the point.
- **Bookmarks** in either screen keeps up to three rallies in order and a private practice question of up to 120 characters. The editor opens the question in Match summary so the video page never receives its text. If the score changes while you type, choose **Save question** to save the restored draft without retyping. Only a failed attempt offers **Retry note**. Save before reloading. Saving a bookmark does not save that draft. Reorder, remove, undo or compare two. An incomplete rally can still be useful. Reconnect a changed or missing rally yourself. **Open editor** selects without seeking. Only **Go to serve** jumps to that rally in the original player.
- **Doubles** splits the same decided openings by who played shot three. Compare server and partner, mark the formation you saw and suggest cover for the other player. Facing the net at the top, tap or drag on the half court, or use Enter, arrows and Delete. This suggestion is not a measured position.
- **Errors** starts with a reviewed point. Mark a missed shot by the losing side, then choose Forced, Unforced or Not sure. A forced error can link to an earlier shot by the opponents. Unforced clears the link. A miss without a call remains unreviewed. None of these choices awards a point.

These notes stay in this browser, separately for each video. They do not appear in shot, score or rally exports. No clips or questions are sent.

## Compare returns

Open **Match summary** from the editor header. Above the full Reviewed rallies table, **Patterns in the first 3 shots** compares confirmed openings by format and serving side. Choose a return bar to see the replies, then choose it again to clear the filter. Counts use all confirmed openings on that side in the selected game or match. The most frequent sequences appear first, earliest first on ties. Different hitters, strokes or serve details (including blanks) make separate patterns.

The compact arrows beside the shot names illustrate typical shots. On wide screens, the arrows between player codes show shot order. The separate guide marks attack with a red sword (Smash, Half Smash and Net Kill), defence with a blue shield (Lift) and neutral play with a grey flat arrow (Drive). These cues do not measure shuttle flight, rate a player or change Intention. Choose a time to open the rally without seeking. Unconfirmed openings, tied times, missing or conflicting shots and unassigned servers have separate explanations. A shot may end on the rally boundary, but an overrun appears only under **Not grouped**.

**Export** and **Import** each offer CSV and JSON. Use the arrow keys and Enter, or Escape to dismiss. Open **Source rights & provenance** below them to review the source, then fold it to return to the draft. JSON keeps both serve details. Shots CSV keeps Serve but not its details; importing it preserves quick exchanges of the same stroke less than half a second apart only for distinct IDs and clearly different hitters in the same format. Repeated IDs still count as duplicates.

## Reproduced interaction

The regression path is the normal playback-neutral flow: open **Match editor** from the overlay, mark **Start** and **End**, choose a shot family, optionally choose player identity/dimensions, save, and repeat for sequential shots.

The first interaction could succeed when it happened between UI updates. The captain-reported third/subsequent failure was reproducible when playback/runtime delivered an update while the form was open:

- **Trigger:** a `timeupdate` or `publishRuntimeView` callback landed while the user was interacting with the manual form.
- **Masking condition:** the manual panel was open (`state.labeling`) while the live path was enabled, and the callback called the global `render()`. Individual Start/End, shot-family, player, and dimension handlers also called `render()` after each click.
- **Visible symptom:** `render()` replaced the form DOM between pointer-down and pointer-up, so the browser click targeted a retired control; the selected value or timestamp stayed unchanged. The same replacement made the failure appear intermittent and more common by the third or later shot.

## Reliability contract

While Match editor is open, media/runtime updates patch the panel clock in place. Form controls update the current draft and their ARIA state in place, without retaining a panel or control reference. A direct new save persists the normalized record under `manualLabelsByVideo`, clears edit mode, resets a ready-for-next-label draft, and keeps the panel open. The explicit close actions are the normal close path. Existing-label edit, delete, undo, and CSV export retain their prior event-id/provenance and deterministic behavior.

The focused regression path is in `tests/live-onboarding.test.mjs` (`manual labeling survives three sequential saves, rerenders, reload, and CRUD`). It creates three sequential labels, injects the update that previously masked the third interaction, exercises every third-label control, verifies the open/reset state and video-local reload, then verifies edit/delete/undo/export and unchanged playback fields.

## Source rights and provenance

Each video may have one canonical `bv-source-provenance/v1` record in `bvState.sourceProvenanceByVideo[videoKey]`. **Source rights & provenance** in the manual panel edits and reviews that record without touching playback. `src/provenance.js` normalizes and validates the record, assigns the whole match to a deterministic split from its stable match key, and exposes a conservative source gate. A public-URL reference is always normalized to `not-cleared`, `mediaIncluded: false`, and `reference-only`; no import can upgrade it.

**Export → JSON** writes `bv-manual-label-package/v1`, containing the active video's manual labels and source record. **Import → JSON** validates the complete source before applying either source or labels and rejects non-manual labels. Uncleared status survives round-trip unchanged. CSV export/import remains available and labels-only for compatibility; CSV never creates, changes, or clears source rights.

The machine-readable schema is `corpus/source-provenance.schema.json`. Capture procedure, private consent-evidence handling, and the reusable release are in `docs/capture-and-consent.md` and `docs/player-consent-template.md`. Source-gate eligibility is not training authorization.
