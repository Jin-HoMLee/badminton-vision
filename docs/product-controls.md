# Badminton Vision product controls

Run `npm run build`, then open [the gallery](gallery.html) directly from disk. It loads the extension’s built CSS, local mark and BVUI, not a second implementation. No server, extension install, match, network or account is needed. The two practice areas are independent and reset on reload. Neither the gallery nor its script belongs in the extension.

## Using the controls

Keep the design export as provenance. Add product roles to `:root, :host` in `src/styles.css` and put `.bv-product` on the adopting surface. The popup, Match summary and the review controls inside Match editor use this layer. Review tools in the editor inherit their panel background; the parent owns video overlap. Use the same stylesheet inside the shadow root; do not rely on the page’s document styles crossing that boundary.

| Control | States to keep visible | Use |
| --- | --- | --- |
| `button`, `tool` | Default, hover, pressed, disabled with reason, keyboard focus | One lime next step. For familiar tools provide an accessible name, shown on hover, focus and touch. Do not hide names for shots or unfamiliar actions. |
| `field` | Selected, invalid, unavailable | Pass a visible label’s text as the first argument, attributes second and native options for a select. Keep model availability, reasons and fallback in the caller. |
| `choiceGroup`, `toggle` | Checked, unchecked, disabled | Check and outline the selection. Arrow keys move within the radio group. Switch position, not colour alone, conveys visibility. Render again from the chosen value and preserve focus. |
| `disclosure` | Collapsed, expanded | Supply a local region ID and synchronize hidden, expanded, name and chevron. Preserve the popup’s focus transfer into controls and back. Collapse is not close or hide all. |
| `statusChip`, `badge`, `callout` | Waiting, suggested, stale, unavailable, unsaved, failed, recovered | Name the state. Never substitute sample counts or timestamps. Announce a change once, not every frame. Keep the draft and a retry path on error. Use compact help for secondary detail, never the only recovery action. |
| `shotIcon` | Eleven families and three typed serves | Pair with a full visible name. Use `shotIcon("Clear")` or `shotIcon("Flick serve")`; `Serve` alone has no type. A named serve type also works without the suffix. Keep attack and defence separate. |

`BVUI.shotStyle` defaults to `arrows` (17 px tall). The optional `{style: "net"}` and `{style: "court"}` comparisons show contact, tape, post and tip at 37 × 24; `{inline: true}` uses 27 × 19. These are illustrations, not measurements or a new user setting. Use the same choice for shot choices, saved shots and openings as those surfaces adopt the controls. Do not change the generic navigation icons or infer a serve type from a trajectory.

Use solid `--bv-panel` in the popup, summary, ordinary watch mode and off video. Reserve `--bv-video` for a panel actually over footage in theater or fullscreen. That policy belongs to the overlay, not the popup. Re-evaluate overlap on movement, resize, restore and mode changes. Never lower text opacity or move a panel to apply a background. Keep side codes (white A, outlined black B) distinct from timing and review states: dashed amber pending, green approved, lime added, violet corrected, coral removed and blue playhead.

## Update checklist

1. Update the semantic role or BVUI helper, gallery example, state table, usage and focused test together. Recheck both roots after any design export refresh. Retire a replaced override only after checking all consumers.
2. Rebuild. Compare 320 and 360 px, 420 and 640 px, a laptop, 200% text and 400% zoom. Check long names, both disclosures, model errors, help, retry and disabled controls. Keep 13 px default text, 12 px metadata, 8 px padding, 6 px gaps, growing rows, 30 px desktop actions and 44 px coarse targets.
3. Check Tab and Shift+Tab, Enter, Space, arrows, Escape, focus after updates, screen-reader names and states, forced colours and reduced motion. Keep 4.5:1 for text and 3:1 for meaningful graphics, edges and focus. Recheck hover, selection and bright video samples before adopting translucent panels.
4. Run `npm run check` (includes onboarding, panel layout, overlay UI and package inventory), `node scripts/validate-extension.js` and `npm run pack`. Inspect the archive for local-only UI assets and no gallery. Follow [the release smoke procedure](e2e-smoke.md) before release.

## Match review

Keep First 3 shots in Match summary. `shotName(label, type)` takes the saved serve type, not a guess from the rally. Use `shotIcon` with that name, `playerCode` for the hitter and the separate Attack, Defence and Neutral key for patterns. A white A or outlined black B identifies a side, never a result. The existing map and chart legends have their own colours. `reviewState(text, tone)` pairs a visible label with an icon; put it in a status region for feedback that changes.

| View | States and interaction |
| --- | --- |
| First 3 shots and Points won on serve | Missing contacts, pending hits and unconfirmed openings stay distinct from approved timing. Correct a contact, then confirm again. Filters keep their names. Only Go to serve requests a seek. |
| Compare rallies | Use `BVOpenings.renderComparison` inside `.bv-match-tools` for points, bookmarks and partner comparisons. Align by shot number, not hit count. Below 40 rem of available width, stack each rally under its heading. |
| Rally check | Use a labelled native field in the editor. Keep timing warnings, preview and undo separate from approval. |
| Bookmarks | The editor links to the private question in summary. Keep an unsaved draft, retry and the changed-in-another-tab choice distinct. Move and remove tools show names on focus, hover and touch. |
| Doubles | Separate partner, server and unknown hitter. Formation is an observation; dashed suggested cover is not tracking. Tab to the court and use Enter, arrows or Delete. |
| Errors | Mark a miss and optional pressure shot only on eligible rallies. Keep stale calls, failure, retry and undo visible. |

Use native `details` for local folds and linked disclosure buttons for table rows. Keep `aria-busy` on pending edits and mount the live region outside the disabled tools. Listen for one result per save, rejection, retry or undo in each host. Check the editor with a 10 px page root: controls stay at least 13 px and metadata 12 px. On coarse pointers check visible tool names and 44 px targets in both hosts. Verify Tab and Shift+Tab, Enter, Space, editing text, returning from comparison, and focus after save and undo in both hosts. Check the same saved match after reload, including unchanged CSV content after private edits. Run `node --test tests/summary-rallies.test.mjs tests/match-tools.test.mjs tests/openings.test.mjs tests/rally-check.test.mjs tests/bookmarks.test.mjs tests/doubles.test.mjs tests/review-errors.test.mjs` after building.
