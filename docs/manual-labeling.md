# Manual labeling

## Mark shots and check the opening

Use **Label it myself** for ordinary entry without inference. **All shots** lets you mark any shot in the match. Keep the same player names after changing ends: **Singles** offers A/B and **Doubles** offers A1/A2 against B1/B2. Choose a player again to clear the name. Switching formats never assigns players or changes a saved label.

1. Mark **Start** at contact and **End** if known. Choose one of the eleven strokes (keys 1–9 select the first nine). Expand **Dimensions** if needed.
2. For **Serve**, optionally choose Short, Flick or High, then To the T (along the centre line), Middle (halfway across the receiving half-court), Across (angled out) or Outside (towards the sideline). Use the header to jump between steps. Choose a detail again to clear it. Changing to another stroke clears both details.
3. Choose **Save label** beside the pending shot. Select a saved row to edit it, then **Save correction** or **Cancel**. Saving changes one shot, not the opening check.
4. To check a rally, enable **Settings → Developer tools → Rally boundary review** on the same watch page. Check its bounds and review details, or use **Add missing rally**. In Manual labeling choose **First 3 shots** and select that rally. The same saved shots appear in time order. Only here, the return must come from the receiving side and the third shot from the server or their partner.
5. Choose **Confirm first 3 shots** only if you marked every contact from the serve through the third shot. A fifth-shot smash can look like the third shot if you skipped two contacts. Mark missing shots in All shots first. **Undo confirmation** keeps the labels. Changing the opening, its serve details or rally bounds requires a fresh check, even after undo. A later shot does not. Confirmations stay local to the video and never travel in an export.

## Compare returns

Complete the enabled review, then open **See match summary · download data** from the same watch tab. Above the full Reviewed rallies table, **Patterns in the first 3 shots** compares confirmed openings by format and serving side. Choose a return bar to see the replies, then choose it again to clear the filter. Counts always use all confirmed openings on that side. The most frequent sequences appear first, earliest first on ties. Different hitters, strokes or serve details (including blanks) make separate patterns.

The arrows show shot order. A red sword marks Smash, Half Smash and Net Kill, a blue shield marks Lift, and a grey flat arrow marks Drive. Other shots stay plain. These cues do not measure shuttle flight, rate a player or change Intention. Choose a time to open the rally without seeking. Unconfirmed openings, tied times, missing or conflicting shots and unassigned servers have separate explanations. A shot may end on the rally boundary, but an overrun appears only under **Not grouped**.

**Export** and **Import** each offer CSV and JSON. Use the arrow keys and Enter, or Escape to dismiss. Open **Source rights & provenance** below them to review the source, then fold it to return to the draft. JSON keeps both serve details. Shots CSV keeps Serve but not its details; importing it preserves quick exchanges of the same stroke less than half a second apart only for distinct IDs and clearly different hitters in the same format. Repeated IDs still count as duplicates.

## Reproduced interaction

The regression path is the normal playback-neutral flow: open **Manual labeling** from the overlay, mark **Start** and **End**, choose a shot family, optionally choose player identity/dimensions, save, and repeat for sequential shots.

The first interaction could succeed when it happened between UI updates. The captain-reported third/subsequent failure was reproducible when playback/runtime delivered an update while the form was open:

- **Trigger:** a `timeupdate` or `publishRuntimeView` callback landed while the user was interacting with the manual form.
- **Masking condition:** the manual panel was open (`state.labeling`) while the live path was enabled, and the callback called the global `render()`. Individual Start/End, shot-family, player, and dimension handlers also called `render()` after each click.
- **Visible symptom:** `render()` replaced the form DOM between pointer-down and pointer-up, so the browser click targeted a retired control; the selected value or timestamp stayed unchanged. The same replacement made the failure appear intermittent and more common by the third or later shot.

## Reliability contract

While Manual labeling is open, media/runtime updates patch the panel clock in place. Form controls update the current draft and their ARIA state in place, without retaining a panel or control reference. A completed new save persists the normalized record under `manualLabelsByVideo`, clears edit mode, resets a ready-for-next-label draft, and keeps the panel open. The explicit close actions are the normal close path. Existing-label edit, delete, undo, and CSV export retain their prior event-id/provenance and deterministic behavior.

The focused regression path is in `tests/live-onboarding.test.mjs` (`manual labeling survives three sequential saves, rerenders, reload, and CRUD`). It creates three sequential labels, injects the update that previously masked the third interaction, exercises every third-label control, verifies the open/reset state and video-local reload, then verifies edit/delete/undo/export and unchanged playback fields.

## Source rights and provenance

Each video may have one canonical `bv-source-provenance/v1` record in `bvState.sourceProvenanceByVideo[videoKey]`. **Source rights & provenance** in the manual panel edits and reviews that record without touching playback. `src/provenance.js` normalizes and validates the record, assigns the whole match to a deterministic split from its stable match key, and exposes a conservative source gate. A public-URL reference is always normalized to `not-cleared`, `mediaIncluded: false`, and `reference-only`; no import can upgrade it.

**Export → JSON** writes `bv-manual-label-package/v1`, containing the active video's manual labels and source record. **Import → JSON** validates the complete source before applying either source or labels and rejects non-manual labels. Uncleared status survives round-trip unchanged. CSV export/import remains available and labels-only for compatibility; CSV never creates, changes, or clears source rights.

The machine-readable schema is `corpus/source-provenance.schema.json`. Capture procedure, private consent-evidence handling, and the reusable release are in `docs/capture-and-consent.md` and `docs/player-consent-template.md`. Source-gate eligibility is not training authorization.
