# C24 · Bar Replay information cutoff

26 December 2026 · `feat/chart-readability` · integration base `701f6c1e`

**Functional checks passed. Hold for visual review.** The operator enabled `chart-readability` in the integration branch. This increment leaves the configuration and all order paths alone.

## What changed

- The page now gives both chart hosts one exclusive UTC cutoff. Linked candles require their own close. Comparison studies, event marks, the data window, crosshair values and the assistant read the replay view. A scheduled blackout can begin before a release without revealing its result.
- The inspector drops later legs and reopens simulated positions using their original entry and bracket. Timeline comparisons require both fills. The Tester checks the original report milliseconds, including exits within a plotted second. It withholds an unsafe report until a run to the head arrives. Pine outputs and execution records stay intact.
- A rewind invalidates cached dialogs and hover cards. A synchronized range change in replay cannot save a temporary bar spacing to the live layout. Current-only analysis and live side panels pause during enhanced replay. The assistant receives a replay warning and the last known bar.
- The linked mock acknowledges initial viewport synchronization before the measured actions. The request guard still checks the entire replay interaction and the following 2.3 seconds.

## Evidence

All heavy checks used `/tmp/lascodia-heavy.sh` serially. The Playwright runs used the isolated static server and mocked engine only.

| Check | Result |
| --- | --- |
| Vitest · `chart-projections`, `information-cut`, `replay-controller.c23`, `replay-isolation`, `chart-events`, `event-marks-renderer`, `chart-records`, `tester-records`, `trade-timeline`, `chart-linked-charts` specs | 93/93 across 10 files, including 8 new projection cases |
| Component specs · `strategy-tester-panel`, `replay-panel`, `mark-inspector` | 21 + 6 + 6 = 33/33 |
| Mocked Chromium · `chart-matrix.spec.ts`, `chart-dense.spec.ts`, `order-safety.spec.ts`, `a11y.spec.ts` | 16 + 8 + 4 + 1 = 29/29 |
| Replay comparison | At bar 347 of 400, changing all 53 later linked prices and the releases produced identical visible observations and assistant facts. An event 1 ms before the cutoff remained. The event at the cutoff disappeared. The disabled chart retained 400 linked bars and the original analysis path. |
| Display safety | No unexpected non-GET or ticket in the guarded journeys. The enhanced same-frame feed and replay case passed. |
| P0 regression samples | 36 geometry observations, 60 invariance cases, 1,130 candle endpoints, 80 density samples. Pan p95 18 ms in each mode, inspector p95 36 ms, stale warning 12,863.5 ms. The local disabled PNG matches the `f4635f24` reference byte for byte. |
| Strict Angular compiler, targeted ESLint and production build | Passed. The final build took 77.533 s, with 2.00 MB initial. Scoped page CSS measured 20,716 bytes in `chunk-BXBgLUpL.js` against 28 kB. |
| Strict Linux · `chart-dense.visual.spec.ts` | **8/10** over two complete passes. The two 1440×900 light flag-on comparisons each differ by 224 pixels against a limit of zero. Both flag-off comparisons passed. |

## Risks and open evidence

- **CH-0.visual-baselines remains open.** Three control renders built from the unchanged merge and both final C24 renders of the failing frame have the same SHA-256, `5257420cc4df4ffd371bb9704e236798b30c3d5557acb5285bb4c8a27b92a957`. All 434 different raw RGB pixels are within the footer at x 276–432, y 881–889. Every one matches the footer before the operator's baseline refresh in `6765628f`. An intermediate check also differed by 5 toolbar pixels. No images, masks or thresholds changed.
- A separate simultaneous linked-price and replay-start diagnostic on the unchanged merge saw a viewport save in **both** modes (spacing 8.68 → 8.51). The enabled chart now prevents that write. The disabled chart retains its existing autosave behavior. The normal disabled journey starts replay under the guard, then applies both feed changes after the initial paint.
- The engine supplies only the latest economic actual. A replay card explicitly warns it may contain a later revision. The analysis endpoint has no historical cutoff. A linked Pine run that extends past the last known close is withheld. No new engine endpoint is required.

The local logs are `tmp/c24-units.log`, `tmp/c24-components.log`, `tmp/c24-browser-final.log`, `tmp/c24-control-linux.log`, `tmp/c24-linux-final.log` and `tmp/c24-production-final.log`.
