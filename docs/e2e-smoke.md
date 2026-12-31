# Live Chrome smoke check

This is the repeatable local E2E path for the canonical MV3 package and its
packed release artifact. It must use only a separate dedicated Chrome instance
through `chrome-devtools-axi`; never attach to the operator's ordinary browser,
reuse its profile, or copy account data. Run the commands from the repository
root. The dedicated instance must have a clean temporary profile and be
launched outside this checklist by the browser-test supervisor.

## 1. Build and install/reload

```sh
npm run build
npm run pack
export CHROME_DEVTOOLS_AXI_AUTO_CONNECT=0
export AXI=/Users/jin-holee/.pi/agent/bin/chrome-devtools-axi
# Point chrome-devtools-axi at the separately launched dedicated instance.
$AXI pages
```

Select the existing `chrome://extensions/` page with its reported page id:

```sh
$AXI selectpage <extensions-page-id>
$AXI snapshot --full
```

The expected Badminton Vision card is an **Unpacked extension**, version
`0.1.0`, with no `Errors` button. `npm run pack` additionally writes
`badminton-vision-extension-v0.1.0.zip` at the repository root. If the
unpacked package is not installed, the normal UI step is manual: click **Load
unpacked** on `chrome://extensions`, choose this worktree's `dist/` directory
in Chrome's file picker, and confirm **Open**. For a package already loaded
from this worktree, click its **Reload** button instead.

Chrome-branded 152 currently ignores the command-line `--load-extension` and
`--disable-extensions-except` flags in this remote-debugging setup (even when
`--enable-unsafe-extension-debugging` is present). Launch the clean headed
profile without extension flags, then use the native **Load unpacked** picker in
that same profile. Verify the card appears under **All extensions** before
opening YouTube; a transient “Extension loaded” toast alone is not sufficient.
The profile should be `/tmp/badminton-playing-ui-stability-chrome` (or the
supervisor's equivalent), not the operator's logged-in profile.

For the packed offline gate, extract
`badminton-vision-extension-v0.1.0.zip` into a fresh directory, compare the
extracted file set byte-for-byte with `dist/`, and load that extracted
directory. The dedicated browser supervisor may use the native picker or the
raw CDP `Extensions.loadUnpacked` command for this directory; the latter is
the automated path for a packed artifact and must be followed by a fresh
extension-card check. Apply `Network.emulateNetworkConditions({offline:true})`
to the YouTube page, offscreen document, and service worker before exercising
the local LiteOpenPose and EfficientDet paths, then restore network conditions
afterward.

### CDP boundary and agent procedure

`chrome-devtools-axi` can automate page targets in the dedicated instance,
including `chrome://extensions`, `chrome://inspect/#extensions`, and the
YouTube watch page. Use the bridge session attached to the supervisor's
explicit dedicated CDP endpoint; never use auto-connect to the operator's
browser:

```sh
export CHROME_DEVTOOLS_AXI_SESSION=badminton-live-integration
export CHROME_DEVTOOLS_AXI_BROWSER_URL=http://127.0.0.1:<dedicated-cdp-port>
$AXI pages
```

Select the reported extensions-manager and YouTube page ids, then use
`$AXI snapshot --full` or `$AXI run` with read-only `page.eval(...)` checks.
The YouTube page exposes the content-script host
`[data-badminton-vision]` and its sanitized `data-bso-*` status attributes;
querying those attributes and the video playback invariants is automatable
without touching playback.

Chrome's extensions manager also exposes **Reload**, enabled state, and
inspect-view links through its page UI. The `chrome://inspect/#extensions` page
can open a DevTools inspection view for an extension page or worker, but that
is a DevTools surface, not the extension's popup. `chrome-devtools-axi pages`
does not make `chrome-extension://` pages or service-worker targets selectable,
so an agent must not replace the YouTube tab with an extension URL or invoke
extension internals from a page console.

The toolbar action and native action popup are outside page CDP. They cannot
be clicked by `chrome-devtools-axi`; use the normal toolbar action as the one
manual step. On a paused watch page with inference off, choose **Label it
myself**. The popup should close without a connection warning and leave one
**Manual labeling** panel over the video. Close the panel and repeat. The video
clock should not move.

Repeat with a watch tab opened before installation. Only a missing receiver
triggers injection of the guarded `content.bundle.js` and one retry with the
same request ID. The popup waits for the content script to apply the action
after its storage read. A closed message port or failed injection should leave
the warning visible. After either a clean load or recovery, check for exactly one
`[data-badminton-vision]` host, one shadow overlay root, and one court-seeding
layer when setup is active; duplicate hosts/layers indicate a failed run. If
that injection is denied, manually reload the same YouTube tab and click the
toolbar action again. The
experimental CDP `Extensions.triggerAction` path is a separate test setup: the
Chrome DevTools MCP extension category requires a pipe-launched isolated browser
with `--categoryExtensions` (and unsafe extension debugging enabled), while the
current dedicated browser is a `--remote-debugging-port` session. If a
supervisor supplies that separate isolated test browser, MCP's
`trigger_extension_action` or Puppeteer's
`Extensions.triggerAction({ id, targetId })` can exercise the action; do not
change the product or attach that setup to the operator's browser. The
current port session is therefore sufficient for manager/content-script
verification but not for native toolbar automation.

### Captain-only mouse checklist

These actions are intentionally performed by the captain in the already-running
dedicated Chrome. Do not substitute the ordinary browser, a new profile, or a
page-console call:

1. In `chrome://extensions/`, choose **Load unpacked**, select exactly this
   worktree's `dist/` directory, and confirm **Open**. If the card already
   points to that directory, use its **Reload** button instead.
2. Keep the existing YouTube match tab open. Use the toolbar action to open
   **Badminton Vision**, then click **Turn on inference**. Confirm raw pose,
   shuttle, and racket evidence can run before court setup. Do not click the
   YouTube play, seek, mute, rate, theater, or fullscreen controls as part of
   this smoke.
3. Open the court map and confirm its first-use **Set up court** action. If
   testing mapped output, click the four visible outer doubles corners in order:
   near-left, near-right, far-right, far-left. Click **Lock court** only after
   the homography preview is accepted; the map should then offer
   **Recalibrate court**. Use **Skip to manual** only when testing the explicit
   manual-only path.
4. Confirm the overlay shows two-player/runtime status without requiring a
   playback action. If the local model cannot initialize, record the exact
   `inference=false`, analyzer, backend, and fallback markers; do not enable a
   fixture result or turn unknown evidence into a detection.
5. Drag each visible panel from its header and resize at least one panel from
   its corner. Use the dedicated browser's real mouse/pointer action for these
   gestures; do not synthesize a `pointerdown` with `dispatchEvent`, because
   `setPointerCapture` requires an active pointer and that synthetic action
   creates a false `NotFoundError`. Confirm the header action buttons,
   court-layer corner clicks, video playback, and evidence drawing are
   unaffected; resize must remain inside the video. Re-render with a density
   change and confirm the saved panel placement remains. Confirm the native
   player controls (pause, seek, time bar, settings) stay clickable with the
   overlay active — including while the four-corner setup surface is on screen
   — and that a panel dragged or resized toward the bottom still clamps above
   the control strip.
6. Open manual labeling with the pencil action (or `O`), mark Start/End while
   playback continues, choose a shot and optional player/dimensions, then click
   **Save label**. Re-open the saved row, change its label, and save the
   **Save correction** action to verify the same event id is updated. Click
   **Export** then **CSV** and verify the downloaded row contains the current video URL
   and label.
6. Capture the playback invariants before and after the sequence. `paused`,
   `muted`, `playbackRate`, and `currentSrc/src` must be unchanged; only natural
   `currentTime` advancement is allowed. If any invariant changes, stop and
   report it as a product defect.

After either action, take another full snapshot. A warning mentioning
`message_serialization` or `structured_clone` is a failure: the stable build
must not declare that Canary-only manifest key. A stale `Extension context
invalidated` entry is cleared by reloading the YouTube tab in step 2, not by
reloading another browser.

## 2. Detect and enable on a real YouTube match

Use `pages` and select the already-open YouTube watch page. If the selected
watch page is not a badminton match, navigate that same tab to a match URL
already approved by the captain (for example, the existing open match URL),
without opening a new page. Verify detection without reading account content:

```sh
$AXI selectpage <youtube-page-id>
$AXI eval '() => ({ url: location.href, watch: /^https?:\\/\\/(www\\.)?youtube\\.com\\/watch/.test(location.href), videoCount: document.querySelectorAll("video").length })'
```

Use the normal Chrome toolbar action to open **Badminton Vision**, then click
**Turn on inference**. The toolbar popup is native Chrome UI and is the manual
step when it is not exposed as an accessibility reference by
`chrome-devtools-axi`; do not invoke extension internals from the console.
The popup's `<main>` exposes these sanitized markers for repeatable checks:
`data-bso-youtube-detected`, `data-bso-enabled`, `data-bso-court-state`,
`data-bso-court-map-state`, `data-bso-runtime-phase`,
`data-bso-runtime-analyzer`,
`data-bso-frame-transport`, and `data-bso-fallback`.

## 3. Optionally calibrate, observe runtime, and verify no playback mutation

The content overlay has a stable host marker. Raw inference and its video
overlay do not require calibration. To verify mapped output, capture playback
invariants, open **Set up court**, seed the four outer full-court corners in
order (near-left, near-right, far-right, far-left), and lock the court before
capturing them again. This evaluation dispatches clicks only to the extension's
court-seed layer and its Lock court button; it does not touch YouTube controls
or video properties.

```sh
$AXI eval '() => { const v = document.querySelector("video"); const h = document.querySelector("[data-badminton-vision]"); const before = v && { paused: v.paused, muted: v.muted, playbackRate: v.playbackRate, src: v.currentSrc || v.src }; const points = [[.22,.82],[.78,.82],[.63,.33],[.37,.33]]; for (const [x,y] of points) { const s = h && h.shadowRoot && h.shadowRoot.querySelector("[data-bso-court-seeding]"); const r = s && s.getBoundingClientRect(); if (!s || !r.width || !r.height) return { ok: false, reason: "seed layer/video unavailable", before, seedCount: h && h.getAttribute("data-bso-seed-count") }; s.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: r.left + r.width*x, clientY: r.top + r.height*y })); } const lock = [...h.shadowRoot.querySelectorAll("button")].find(button => button.textContent.includes("Lock court")); if (!lock || lock.disabled) return { ok: false, reason: "court fit did not become lockable", before, seedCount: h.getAttribute("data-bso-seed-count") }; lock.click(); return { ok: true, before, seedCount: h.getAttribute("data-bso-seed-count"), courtState: h.getAttribute("data-bso-court-state") }; }'
$AXI wait 1500
$AXI eval '() => { const v = document.querySelector("video"); const h = document.querySelector("[data-badminton-vision]"); const s = h && h.shadowRoot; const after = v && { paused: v.paused, muted: v.muted, playbackRate: v.playbackRate, src: v.currentSrc || v.src }; return { host: Boolean(h), enabled: h && h.getAttribute("data-bso-enabled"), court: h && h.getAttribute("data-bso-court-state"), seedCount: h && h.getAttribute("data-bso-seed-count"), overlay: s && s.querySelector("[data-bso-overlay-state]")?.getAttribute("data-bso-overlay-state"), lines: s ? s.querySelectorAll("[data-court-line-id]").length : 0, runtimePhase: h && h.getAttribute("data-bso-runtime-phase"), analyzer: h && h.getAttribute("data-bso-runtime-analyzer"), frameTransport: h && h.getAttribute("data-bso-frame-transport"), analysisState: h && h.getAttribute("data-bso-analysis-state"), playerState: h && h.getAttribute("data-bso-player-state"), playerCount: h && h.getAttribute("data-bso-player-count"), shuttleState: h && h.getAttribute("data-bso-shuttle-state"), shuttleConfidence: h && h.getAttribute("data-bso-shuttle-confidence"), backend: h && h.getAttribute("data-bso-backend"), fallback: h && h.getAttribute("data-bso-fallback"), after }; }'
```

Expected uncalibrated markers are `court=not-seeded`,
`court-map=uncalibrated`, a live raw evidence layer, and no court-relative
output. After the optional fit, ready-path markers are `court=seeded`,
`court-map=calibrated`, `seedCount=4`, at least one court line, analyzer
`lightweight-openpose-lite-256-v1`, frame transport
`rgba-array-v1`, and a visible backend (`webgpu` or `wasm`). The production
pose state may be `tracked`, `partial`, or `unknown` based on the match frame;
the shuttle state may likewise be `tracked` or `unknown`. A tracked shuttle
value is only a bounded candidate/trajectory, never a stroke, landing, line
call, rally-end, or winner claim. If local model startup/inference fails, the
markers must show `inference=false`, `analyzer=none` in capability/status, an
explicit fallback reason, and unknown pose state — never `fixture-probe-v1`.
`fallback=none` is healthy only when offscreen, canvas, model, and backend
support are available; any non-`none` value must be visible and playback must
remain untouched. The explicit fixture branch is a diagnostic-only Node path
and is covered deterministically by:

```sh
npm run runtime-smoke
```

Finally compare the `before` and `after` playback fields. `paused`, `muted`,
`playbackRate`, and `src` must be unchanged; `currentTime` may advance
naturally. The extension must not pause, seek, mute, alter rate/source, or
modify YouTube controls.

## 4. Worker/offscreen lifecycle evidence

In `chrome://inspect/#extensions`, the Badminton Vision service worker should
have an inspect view while the session is active. A successful ready-path
status has `data-bso-runtime-phase` `result` (or `ready` between messages),
`data-bso-runtime-analyzer` `lightweight-openpose-lite-256-v1`, a backend
status, and the offscreen view remains local. On tab reload/navigation, the old
video-local session ends and a new session gets a new sanitized status; no
account URL or frame data is stored. If the real match cannot initialize the
cleared local artifact or backend, record the exact browser/runtime error as an
unresolved blocker rather than calling the MVP complete.

## 5. Developer rally-boundary review acceptance

This path is separate from the captain-only MVP checklist above. A worker may
run it only in a worker-owned Chrome process with a fresh temporary profile,
dedicated debugging port/session, and muted audio. Never attach to or reuse the
operator's browser/profile. Headless is preferred; use headed Chrome only when
a real pointer/fullscreen action cannot be exercised headlessly.

Load this worktree's `dist/` through the extension-manager procedure in §1 and
open a declared corpus YouTube match. The review JSON's `source.videoUrl` is
the declaration; do not substitute another account/private video. In
**Settings → Developer tools**, enable **Rally boundary review**, import that
source's JSON, and record the before snapshot:

```js
() => {
  const v = document.querySelector("video");
  const h = document.querySelector("[data-badminton-vision]");
  const p = h?.shadowRoot?.querySelector('[data-bso-panel="rallyLabeler"]');
  return {
    url: location.href,
    video: v && { currentTime: v.currentTime, paused: v.paused, muted: v.muted,
      playbackRate: v.playbackRate, src: v.currentSrc || v.src },
    widget: Boolean(p),
    intervals: p?.querySelectorAll("[data-bso-rally-interval]").length,
    complete: p?.querySelector("[data-bso-rally-complete]")?.getAttribute("data-bso-rally-complete")
  };
}
```

Exercise the real path with `chrome-devtools-axi` native mouse/key actions, not
page-injected synthetic pointer events:

1. Let playback advance, use YouTube's native seek bar, change playback rate,
   and verify the widget clock/playhead follows `video.currentTime`. Drag the
   blue playhead (or empty timeline track) and confirm the YouTube video seeks
   to that time. This widget-only `currentTime` write is intentional; play,
   pause, rate, mute, source, and player chrome stay on YouTube.
2. Toggle theater and fullscreen and verify the same widget/review remains
   anchored and usable. Audio must stay muted for the entire worker run.
3. Trigger a YouTube SPA navigation to another declared source and back, then
   exercise a DOM/video-element replacement. Verify source reviews stay under
   their own video keys and the original review returns.
4. Zoom and horizontally scroll. Drag a whole interval, resize both bar edges
   (including snap/clip to the playhead), use an edge's arrow-key path, type
   clock times (`h:mm:ss` / `m:ss`), and use **Set start/end from playhead**.
   Confirm `start < end` and that original proposal seconds remain unchanged.
5. Focus a comment field and type keys that YouTube normally binds (for
   example Space/J/K/L). Shortcuts must not fire while the field is focused and
   must resume after blur.
6. Add a missing rally, remove both an added interval and a proposed false
   positive with comment/verifier/date evidence on the removal itself, and
   resolve imported empty/inactive controls. Reload the page and verify all
   edits/tombstones and the completion gate persist.
7. Export canonical JSON, import it into a fresh state for the same video, and
   compare `BVRallyLabeler.serialize` output after normalization. Verify the
   download directory contains JSON only—no video, audio, image, or frame file.

Outside the rally playhead/timeline seek path above, the extension may observe
naturally advancing or natively sought `currentTime` but must not initiate other
playback changes. Compare `muted`, `playbackRate`, and `src` around widget-only
edits. They must stay unchanged. `paused` may change only when the acceptance
operator used YouTube's native play/pause control. Record theater/fullscreen and
SPA/replacement results along with the dedicated profile path, debugging port,
declared URL, and exported JSON hash.

## 6. Offline Match timeline clock spacing

To reproduce the overlapping clocks in a 360px window, open **Match editor →
Rally timeline** in an isolated browser with a paused offline video. Use a
0–1,010 second review with a rally at 462–466 seconds. The Node DOM fixture
does not lay out text. Run this read-only check at fit width, after zooming in,
and after widening the panel:

```js
() => {
  const root = document.querySelector('[data-badminton-vision]').shadowRoot;
  const ruler = root.querySelector('.bv-match-timeline .bv-rally-ruler');
  const labels = [...ruler.children].filter(label => label.getClientRects().length);
  const boxes = labels.map(label => label.getBoundingClientRect());
  if (labels.length < 2 || boxes.some((box, i) => i && box.left <= boxes[i - 1].right)) {
    throw new Error('Missing or touching timeline clocks');
  }
  return labels.map(label => label.textContent);
}
```

At 360px and 1×, expect `0:00.000`, `8:25.000` and `16:50.000`. Zooming in
must reveal more of the original clocks across the track. At 4× all nine should
fit, starting at `0:00.000` in 126.25-second steps. Return to 1× and resize the
panel to check that the labels adapt without a reload. Zoom, pan and resize must
not seek. At 1×, a click halfway along the track should seek to 505 seconds;
clicking the rally must still seek to 462 seconds.
