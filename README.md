# FlashGuard

Chrome (Manifest V3) extension that detects hazardous flashing in web
`<video>` in real time and dims/blurs it, for people with photosensitive
epilepsy. See `SPEC.md` for the full product/engineering spec.

## What changed in the pre-freeze update (Dec 2)

Five changes, each with tests. Everything below is in `src/`, `test/` and
`scripts/`; no detection threshold was changed.

### 1. One status line in the popup, plus "Show everything on this page"

Peer review 3 found that users had to read two places, a site badge
("PROTECTED") and a separate STATUS row, to know what FlashGuard was doing.
They are now one line: the state pill next to what's happening on the
page, e.g. **PROTECTED** · *1 video hidden*. The line also covers videos that can't
be checked and videos you chose to show anyway.

The site card also gains **Show everything on this page** whenever something
is hidden. It reveals every hidden video in every frame of the tab until the
page reloads, which is the only way out when the hidden video is fullscreen
and its own overlay (with "Show anyway") can't render (SPEC.md §6.2).

![Popup before and after: the PROTECTED badge and STATUS row become one line, with a new "Show everything on this page" button](docs/screenshots/popup-before-after.png)

Files: `src/popup/page-status.ts` (new, pure status logic),
`src/popup/popup.ts`, `src/popup/popup.css`, `src/shared/messages.ts`
(new `flashguard:show-all` message), `src/content/index.ts`,
`src/content/video-registry.ts`, `src/content/intervention.ts`.

### 2. "Hide videos FlashGuard can't check" now exists

This README and SPEC.md §5.7 listed this setting, but it was never built.
It's now on the options page (default **off**). When on, a video FlashGuard
can't read (DRM, cross-origin players) starts dimmed and blurred, and its
notice button reads **Show** instead of **Hide**. Toggling the setting
applies live to open pages.

| Setting off: notice + Hide button | Setting on: hidden, with Show button |
|---|---|
| ![Can't check this video notice over a playing video](docs/screenshots/cant-check-notice.png) | ![The same video dimmed and blurred, with a Show button](docs/screenshots/cant-check-hidden.png) |

![Options page with the new "Videos FlashGuard can't check" section](docs/screenshots/options-hide-setting.png)

The popup reports these videos instead of implying the page is safe:

![Popup reading "Protected · 1 video can't be checked"](docs/screenshots/popup-cant-check.png)

Files: `src/shared/settings.ts` (new `hideUnanalyzable` field, migrates
older saved settings), `src/options/options.ts`, `src/options/options.css`,
`src/content/intervention.ts`, `src/content/video-registry.ts`.

### 3. The clip battery now runs automatically, with a results table

`test/e2e/clip-battery.spec.ts` plays every clip from
`test/clips/manifest.json` (real ffmpeg video, decoded by real Chrome, at
exactly 640×480 CSS px) through the built extension and writes the results
table SPEC.md §9.3 requires to `test/results/clip-battery.md` and `.json`.

Latest run (Low = the WCAG preset; H9 is also run under Balanced, as
SPEC.md §9.2 specifies):

| Clip | Sensitivity | Description | Expected | Actual | Latency (ms) | Result |
|---|---|---|---|---|---|---|
| H1 | low | Full-screen B/W square, 5 Hz, 30 fps | hazard | hazard | -6 | PASS |
| H2 | low | Full-screen B/W, 6 Hz | hazard | hazard | 5 | PASS |
| H3 | low | Full-screen B/W, 16 Hz, 60 fps (aliasing regression) | hazard | hazard | 14 | PASS |
| H4 | low | Full-screen B/W, 20 Hz, 60 fps | hazard | hazard | 36 | PASS |
| H5 | low | Full-screen B/W, 24 Hz, 60 fps | hazard | hazard | -5 | PASS |
| H6 | low | #FF0000<->black, 5 Hz | hazard | hazard | -13 | PASS |
| H7 | low | 4 Hz triangle (ramped), 120 fps source | hazard | hazard | -90 | PASS |
| H8 | low | 5 Hz soft-edged square (2-3 frame ramps), 60 fps | hazard | hazard | -51 | PASS |
| H9 | balanced | 200x150 region flashing 10 Hz (30,000 px^2) | hazard | hazard | 15 | PASS |
| H9 | low | 200x150 region flashing 10 Hz (30,000 px^2) | safe | safe | — | PASS |
| S1 | low | Full-screen B/W, 1 Hz | safe | safe | — | PASS |
| S2 | low | Full-screen B/W, 2 Hz | safe | safe | — | PASS |
| S3 | low | Full-screen B/W, 3 Hz (boundary — never tune away from this at H1's expense) | safe | hazard | 152 | FAIL |
| S4 | low | 2-second fades black<->white, repeating | safe | safe | — | PASS |
| S5 | low | Single hard cut white->black | safe | safe | — | PASS |
| S6 | low | 5 Hz flash between gray 128 and 146 (delta ~= 0.07) | safe | safe | — | PASS |
| S7 | low | 5 Hz flash between 235 and 255 (darker state ~= 0.83) | safe | safe | — | PASS |
| S8 | low | 160x120 region flashing 5 Hz (19,200 px^2) | safe | safe | — | PASS |
| S9 | low | ~80x80 region flashing 5 Hz (6,400 px^2) | safe | safe | — | PASS |

Hazards detected: 9/9. False positives: 1/10. Latency: max 36 ms, median -5 ms.

**Latency** is measured on the video's own clock, from the frame where the
hazard condition is first met (the 7th alternating transition on Low, the
5th on Balanced) to the moment the filter lands on the video. Its
resolution is about one frame (±17–33 ms), so small negative values mean
"within the same frame". H7 and H8 ramp instead of switching instantly, so
their reference frame is a nominal estimate and detection lands earlier.
Every hazard is caught well inside the 250 ms target (SPEC.md §9.4).

**Known issue, needs a team decision: S3 (3 Hz, the boundary clip).** At
exactly 3 Hz, the 7 transitions are 1000 ms apart, so it must count as
safe. Chrome's frame timestamps have sub-millisecond jitter, so some
spans measure 999.x ms and the detector counts them as "under one second".
`TIME_EPSILON_MS` in `src/detection/config.ts` (1e-6 ms) only absorbs
floating-point rounding, not clock jitter. Raising it to 1 ms fixes S3
(confirmed in a local run, with H1 unaffected) but changes a boundary
value and one unit test (`aggregate.test.ts`, "drops events that have aged
out of the 1 s window"), so per our rules it was **not** changed without
the team's sign-off.

Files: `test/e2e/clip-battery.spec.ts`, `test/e2e/fixtures/clip.html`,
`scripts/serve.mjs` (new `/clips=test/clips` mount so clips play
same-origin), `playwright.config.ts`.

### 4. A test page for videos FlashGuard can't check

`test/e2e/fixtures/unanalyzable.html` loads a calm (non-flashing) video
from `127.0.0.1` while the page itself is on `localhost`. That's
cross-origin with no CORS headers, which blocks pixel reads exactly like
DRM does, so the "Can't check this video" state can be demoed and tested
without Netflix. Covered by `test/e2e/unanalyzable.spec.ts`.

### 5. Tests can use a locally installed Chrome

Set `FLASHGUARD_CHROME=/path/to/chrome` before `npm run test:e2e` to use an
existing Chrome or Chromium instead of Playwright's bundled browser
(`test/e2e/fixtures.ts`).

### Test totals after this update

- Unit: **137 passing** (was 129). New: `test/unit/page-status.test.ts`,
  plus settings migration tests.
- Browser (Playwright): **29 of 30 passing**. New:
  `clip-battery.spec.ts` (19 clip runs), `unanalyzable.spec.ts`,
  `popup-status.spec.ts`. The one failure is S3, above.

### Still open

- **Default sensitivity.** Balanced (the current default) flags the safe
  160×120 patch on `vs-neuroshield.html` (a WCAG-safe 6.25% of the frame),
  because partly covered grid cells count as fully flashing. Options:
  switch the default to Low (the WCAG preset, one line in
  `src/detection/config.ts`), or weight each cell by how much of it is
  flashing. Not changed in this update.
- Balanced and High preset values are still untuned starting guesses.

## Setup

Navigate to source folder flashguard-main in terminal.

Run the following (may need to download and install Node.js from nodejs.org):

```sh
npm install 
```

## Build

```sh
npm run build
```

Type-checks with `tsc --noEmit`, then bundles each entry point with esbuild
and copies static assets into `dist/`.

## Load unpacked in Chrome

1. `npm run build`
2. Open `chrome://extensions`
3. Enable **Developer mode** (top right)
4. **Load unpacked** → select the `dist/` folder
5. After any rebuild, click the reload icon on the extension's card

## Tasks for Testing
To see it actually intervene: open the popup and turn on **Debug HUD** (it's
in the popup itself, and also under "Advanced" on the options page)
1. Visit any page with a real `<video>` playing a fast
flash (5 Hz+, full-frame, high contrast) — the HUD overlay shows live fps,
grid size, transitions-in-window, and peak flashing area.

2. Look at the different settings for covering hazardous content, note how the extension reacts.

3. Adjust the sensitivity in the extension, how does it differ on different content?

4. Try trusting a site, does it continue to trust as you navigate to different areas of the site?

5. You don't need a real flashing site to check this either, for a demo we have created, run: `node scripts/serve.mjs
test/e2e/fixtures 8743`, then open
- `http://localhost:8743/flashing-video.html?hz=5` (or `?hz=1` for safe) — one live canvas-driven video, Hz controlled by the query param
- `http://localhost:8743/demo.html` — four side by side (hazard, safe, red flash, sub-threshold region), good for a quick demo
- `http://localhost:8743/unanalyzable.html` — a video FlashGuard can't check (cross-origin), for the "Can't check this video" notice
- `http://localhost:8743/vs-neuroshield.html` — the two NeuroShield comparison clips (set sensitivity to Low first)

6. With something hidden, open the popup: the status line should read
"PROTECTED · 1 video hidden". Try **Show everything on this page**.

7. On the options page, turn on **Hide videos FlashGuard can't check**, then
revisit `unanalyzable.html`.

## Unit tests

```sh
npm test        # run once
npm run test:watch
```

Vitest, against `test/unit/`. `src/detection/` is pure (no DOM, no
`chrome.*`), so these run in Node.

## Browser tests and the clip battery

```sh
npm run clips      # once: generates test/clips/*.mp4 (needs ffmpeg)
npm run build      # test:e2e does not build dist/ itself
npm run test:e2e
```

Playwright loads the built extension from `dist/` into Chromium and drives
real `<video>` pages served over `http://localhost` (never `file://`).
`clip-battery.spec.ts` writes `test/results/clip-battery.md`; clips that
haven't been generated are skipped. To use your own Chrome instead of
Playwright's, set `FLASHGUARD_CHROME=/path/to/chrome`.

## Open items

Anything marked **[OPEN]** in `SPEC.md` is implemented as a config value,
never hard-coded. Current list (see `SPEC.md` for each one's section):

- Hazard window size: 416×416 CSS px vs. the WCAG note's 341×256 (both kept
  in config; "balanced"/"high" presets use the smaller one).
- `balanced` and `high` sensitivity preset values are starting guesses, to
  tune against the clip battery.
- Default intervention mode (`blur`, per SPEC.md §6.1).
- Default sensitivity (`balanced`, matching the Figma prototype's slider
  default — not necessarily the "right" default for real-world tuning; see
  "Still open" above).
- "Hide videos FlashGuard can't check" setting: built, default off
  (`hideUnanalyzable` in `src/shared/settings.ts`).
- `TIME_EPSILON_MS` (1e-6 ms): absorbs floating-point rounding at the 3 Hz
  boundary but not Chrome's frame-clock jitter; see the S3 known issue above.
- `RED_DARK_STATE_MAX_LUM` (0.01): how dark a state must be to count as
  "different" from saturated red regardless of chromaticity. SPEC.md §5.1
  says "very dark" without a number.
- `BLACK_FRAME_STREAK_FOR_UNANALYZABLE` (30 consecutive samples, ~1s at
  30fps): not in SPEC.md, a starting guess for how long a video must paint
  all-black before we call it unanalyzable rather than genuinely dark.
- The exact definition of the ≤250ms latency target. The clip battery
  measures it from the 7th alternating qualifying transition (not flash
  onset), on the video's clock; the team should confirm this definition.
