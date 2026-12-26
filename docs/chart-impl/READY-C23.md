# C23 · Replay this trade

26 December 2026 · `feat/chart-readability` · base `99f78c0c`

**Functional checks passed. Hold for visual review.**

**Flag** · `chart-readability` remains enabled by the operator. Disabling it removes both trade actions and all replay strips. The configuration, order paths and live editing flags are unchanged.

## What changed

- The pinned mark inspector can replay a paper execution, a closed account trade, a timeline entry or a Tester trade. The Tester list keys each row to the original report number. Both paths use the recorded UTC milliseconds. An exit with no corresponding entry cannot start replay.
- Playback starts with up to 20 lead-in bars and pauses when the recorded exit falls behind the clock. The displayed selection contains the trade number and omits the result. Open and closed trades use the same wording until an exit is observed.
- The simulation badge, clock, last closed bar, speed and source stay in each pane. A linked pane uses the common clock and its own closed candles. Clock text respects the chart time zone and tick milliseconds. Each strip has its own space above the pane boundary to keep candles and axes clear.
- Trade playback temporarily folds the Tester, suspends Pine output and uses locally held whole bars. The original runs and stored playback preference remain intact. Exit restores the live viewport, including fractional zoom and edge spacing.

## Verification

All heavy commands ran serially through `/tmp/lascodia-heavy.sh`. Chromium used the mocked chart engine with a dead outbound proxy. The local static server used private port 4379 because 4372 was occupied. Linux ran offline.

| Target | Result |
| --- | --- |
| Vitest · `replay-selection`, `replay-controller.c23`, `replay-controller`, `replay-navigation`, `replay-status`, `replay-isolation`, `chart-projections`, `chart-page-sections`, `chart-analysis-page.runs` | 4 + 10 + 8 + 6 + 4 + 1 + 8 + 38 + 29 = 108/108 |
| Component specs · `mark-inspector`, `strategy-tester-panel`, `replay-panel`, `replay-status` | 7 + 22 + 7 + 5 = 41/41 |
| Tester replay | Both the pinned Pine hit and the list resolved trade 7 to its original +123 ms entry and +456 ms exit. From 400 loaded bars both started at 326 visible bars. The exit became observable on the 352 → 353 step. Both restored the exact pre-replay range, bar spacing, right offset and pane heights. |
| Paper replay | All 14 shared entries offered replay. Selecting 7013 started at 356 bars and paused at 392 at 60 steps/s. The account and external exposure returned on exit. |
| Display safety | No trading dialog, ticket or forbidden request during the guarded journeys, including 2.3 seconds after exit. The off path had no replay action in the Tester and no pane or panel status in legacy replay. |
| Final mocked Chromium run | **33/33** across `chart-matrix.spec.ts` (20), `chart-dense.spec.ts` (8), `order-safety.spec.ts` (4) and `a11y.spec.ts` (1). Includes the four new C23 journeys and all three C24 flag and feed cases. |
| Geometry and invariance | 36 geometry observations, 60 record and Pine invariance cases and 1,130 candle endpoints with zero violations. Both linked panes at 1440×900 had every replay field inside the pane and the canvas above the strip. |
| Performance | Pan p95 was 18 ms off and 19 ms on (limit 20 ms). Inspector p95 was 33 ms across 24 samples (limit 100 ms). Stale transition was 12,884.3 ms (limit 15,000 ms). |
| Build | Strict Angular compilation passed. Targeted ESLint found no errors. The repo ignores the root Playwright config in ESLint. Production took 65.478 s, 2.00 MB initial and 21,042 bytes of scoped page CSS in `chunk-DkIXnUjs.js` against 28 kB. |

## Visual gate remains open

The new operator baselines at this merge resolved the earlier footer difference. The flag-off local capture matches the reference at `f4635f24` byte for byte (SHA-256 `ec82be564b1bace21d372bef712fbd17bcd71871f72d2a3f71be9d2299f05f47`).

- The initial Linux run passed 6/10. Four enabled frames differed by 5–26 pixels along toolbar SVG edges, then all five frames matched on the second pass. A single raster thread still gave 11/15. Forcing full rasterization changed the flag-off reference comparison by five pixels on each attempt. I discarded that setting and the temporary repaint experiments.
- Linux chart screenshot runs now ask Chromium to complete compositor stages before drawing. This applies equally to both flag states. The check on an existing build passed 10/10. The final wrapped `scripts/visual-linux.sh check --chart --repeat-each=3` run of `chart-dense.visual.spec.ts` passed **14/15**. The 1280×720 dark enabled frame on repeat 1 differed by **26 pixels** against **zero** allowed. All 79 raw RGB differences were ±1 in the toolbar at x 798–986, y 170–184. The other two renders of this frame and all three flag-off frames passed. The compositor setting has not fully stabilised rasterization.
- The screenshot test, reference images and thresholds are unchanged. The local comparison log is `tmp/c23-linux-release-check.log` and the failed frame is under `tmp/c23-linux-check-results/`. The functional results are in `tmp/c23-final-browser.log`, `tmp/c23-pure2.log`, `tmp/c23-components2.log` and `tmp/c23-final-build.log`.

## Risks and limits

- Candle history and finer bar retrieval both use POST. Trade replay stays on loaded candles and warns if no bar covers the entry. A gap, a missing entry or an old execution cannot silently start on a neighbouring bar. Full Bar Replay retains the existing reconstruction and recorded tick options.
- A replay over a standalone timeline entry has no paired exit to pause on. An active paper simulation cannot be replaced by a second trade selection.
