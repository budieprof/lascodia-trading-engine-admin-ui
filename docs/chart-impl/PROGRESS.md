# Chart implementation progress

26 December 2026 · `feat/chart-readability` · starting revision `3734fb12`. Application source, public assets and build inputs at that revision match `f4635f24` by Git diff.

## Done

- Turn 7 verified [strategy isolation from the marker](READY-isolation-evidence.md) in `cb7dad99`. Both starting filters took 2 presses to isolate and 1 to restore. This adds one browser regression to the earlier matrix. The application and flag are unchanged.
- Turn 6 finished [typed strategy search](READY-strategy-search.md) in `87c85f90` and the [local P0 measurements](evidence/p0-acceptance.json). All **18 assigned exits** are Met on the mocked fixture. See the §6.6 table below for the measurements and scope.
- The operator reports the earlier heap fix shipped dark on main `415bb78b`. Revision 3 assigns subsequent sustained work to HEAP. The current checkout covers P0 and leaves the parallel tracks to their owners.

- The operator reports dark1 shipped on main `e59e800e`, release `20261224-171615-e59e800e`, including the matrix and refresh work through `e3724ed9`. The flag remains off. Merge `e2f54782` brought no source changes. The operator reports the script cleanup through `94339e42` shipped with main `415bb78b`, release `20261225-010414-415bb78b`, flag off. Merge `3d2096ca` brought the shared confirm-dialog scroll fix and tests only. The operator saw a one-off five-pixel variation on the Linux light 1440×900 enabled frame and ten clean repeats. Investigate if it recurs. No threshold change.

- Read the console guide, implementation plan, roadmap and research UI kit. Installed the locked dependencies offline through the heavy-job wrapper.
- WS-K defines the mark, placement, obstacle and sparse display contracts. The `chart-readability` flag is off.
- The R0 reader in local commit `9b9d479d` accepts positive integer versions. R0 alone still creates v2 layouts. The branch now opts into v3 only with the flag enabled. Sync retains future fields across page recapture, saves, conflicts, reloads, cache recovery, switching, rename and duplicate. Unload now includes the active revision so a closing tab cannot overwrite a newer layout blindly. A conflicting unconfirmed edit on unload loses to the newer server save on reopen.
- A direct Node smoke check passed all 27 combinations of v3, v4 and v100 with three fit states and three strategy selections. Zero opaque fields were lost through recapture, symbol change and clearing the selection. This covers the pure helpers only. Targeted ESLint and `git diff --check` passed.
- Wrapped Vitest passed **546/546 tests across 60 files**. Counts use the latest targeted run of each spec, excluding repeats. R0 was handed to the operator with 61 tests in seven files. The shared script lifecycle checks passed 95/95 across seven files. The matrix and refresh work covered 127 distinct cases in 18 files. The initial 86 unit and 23 component cases passed. The later engine refresh checks passed 22 unit and 5 component cases, including 9 repeated loader tests.

| Spec | Passed |
| --- | ---: |
| `chart-analysis-page.editor.spec.ts` | 10 |
| `chart-analysis-page.live.spec.ts` | 5 |
| `chart-analysis-page.runs.spec.ts` | 28 |
| `chart-analysis-page.strategy.spec.ts` | 5 |
| `replay-script-sessions.spec.ts` | 7 |
| `live-bar.spec.ts` | 27 |
| `warm-sessions.spec.ts` | 13 |
| `workspace-state.spec.ts` | 24 |
| `workspace-sync.service.spec.ts` | 22 |
| `device-sizes.spec.ts` | 4 |
| `undo-history.spec.ts` | 5 |
| `chart-analysis-page.overlays-persist.spec.ts` | 3 |
| `chart-analysis-page.view.spec.ts` | 3 |
| `chart-undo-controller.spec.ts` | 4 |
| `clusters.spec.ts` | 4 |
| `density.spec.ts` | 4 |
| `fade.spec.ts` | 3 |
| `strategy-filter.spec.ts` | 4 |
| `placement.spec.ts` | 7 |
| `placement.bench.spec.ts` | 2 |
| `text-metrics.spec.ts` | 3 |
| `obstacles.spec.ts` | 2 |
| `display-frame.spec.ts` | 6 |
| `trade-marks-primitive.spec.ts` | 2 |
| `exposure-model.spec.ts` | 6 |
| `exposure-strip.component.spec.ts` | 5 |
| `strategy-picker.component.spec.ts` | 14 |
| `shared/pine-chart/lwc/paint-markers.spec.ts` | 18 |
| `trade-layer.spec.ts` | 16 |
| `position-lines.spec.ts` | 13 |
| `chart-overlay-settings.paper.spec.ts` | 3 |
| `chart-overlay-settings.spec.ts` | 4 |
| `chart-overlays-menu.template.spec.ts` | 2 |
| `chart-overlays-menu.component.spec.ts` | 4 |
| `overlay-renderer.spec.ts` | 6 |
| `scale-fit.spec.ts` | 6 |
| `script-renderer.spec.ts` | 34 |
| `chart-bottom-bar.component.spec.ts` | 11 |
| `edge-indicators-primitive.spec.ts` | 5 |
| `inspector-model.spec.ts` | 7 |
| `mark-inspector.component.spec.ts` | 6 |
| `overlay-hits.spec.ts` | 3 |
| `provenance.spec.ts` | 8 |
| `chart-commands.spec.ts` | 60 |
| `shared/pine-chart/lwc/paint-drawings.spec.ts` | 20 |
| `script-display.spec.ts` | 14 |
| `trade-layers-loader.spec.ts` | 13 |
| `core/services/paper-trading.service.spec.ts` | 5 |
| `chart-display-layer.spec.ts` | 5 |
| `pine-obstacles.spec.ts` | 7 |
| `event-marks-renderer.spec.ts` | 6 |
| `chart-palette.spec.ts` | 4 |
| `chart-records.spec.ts` | 5 |
| `trade-link-renderer.spec.ts` | 1 |
| `strategy-catalogue.component.spec.ts` | 3 |
| `layer-groups-menu.component.spec.ts` | 2 |
| `strategy-tester-panel.component.spec.ts` | 17 |
| `bar-countdown.spec.ts` | 12 |
| `tester-records.spec.ts` | 2 |
| `futures-series.spec.ts` | 2 |

- **R0 shipped by the operator** per [OPERATOR.md](OPERATOR.md), main `1bbc8215`, release `20261224-090210-1bbc8215`. The operator merged this into the branch at `fc1fe4d2` during this turn. See [READY-R0.md](READY-R0.md). R0 is isolated in `9b9d479d`. Test harness and release notes are in `77120b83`. Mocked `e2e/chart-dense.spec.ts` passed 2/2 on the branch and 1/1 baseline on `f4635f24`. Repeats are excluded from the counts.
- The WS-A Pine marker refactor in `3bf81c31` shares stacking and projection math between the painter and the footprint probe. Repeating the flag-off check gave the same screenshot as R0. Targeted strict TypeScript checking including the new components, helpers and tests passed.
- WS-D in `6f5de8ba` adds an optional menu picker with strategy isolation and restoration, including hidden ids. WS-C in `5e7e16c4` supports priority price tags, hit boxes at their placed locations and read-only external lines. WS-E in `603e9451` adds an optional fit selector and a price-range policy for trade overlays and script layers. Each leaves the legacy path active until WS-F connects it.
- WS-E in `f20c901b` projects off-screen exposure using the series coordinate conversion, original price and instrument distance units. Seven chips and a stop tag had zero overlaps in the unit test. In `4a8dc85c` the inspector handles 60 records in two pages of 50 and 10. The model tests cover DST across entry and exit, replay cuts, stale external observations, reserved candle space and coincident external and managed lines. The component tests cover focus, permission loss, clipboard failure and pointer isolation. Targeted Angular compiler checks with strict templates passed, as did ESLint.

- Integration checkpoint `09bf402642ea` connects WS-A through WS-F on the primary chart behind the off flag. Targeted strict Angular compilation, ESLint and Git checks passed. The mocked browser run passed **11/11** in one invocation. It covered eight cases in `e2e/chart-dense.spec.ts`, two in `e2e/order-safety.spec.ts` and one in `e2e/a11y.spec.ts`. This checkpoint has not cleared the P0 release gate.

- Price tags now pack at neighbouring edges and can retain compact text when Pine blocks full text. The inspector reserves space after required text and keeps clear of the selected wick during resize. Enabled axis views keep a stable array so Lightweight Charts retains its collision offsets through paint. A 15% bottom margin leaves room for the price stack. Flag off retains 8%.
- Signals, rungs, analysis and rollover marks now use the enabled frame, without duplicating Pine geometry. The Tester inspector resolves existing hit numbers to the report's original millisecond values and opens the existing detail modal without activating the dock. Per-layout staged display preferences recover only against the same server revision and never reinstate a view, drawing or script.
- The phone legend now scrolls in its own row above the chart with readability on. Enabled trade links and dashed lines paint before the tag text. A canvas test checks painting order. The initial 390 px test failed because the floating legend left no space for five tags. The repaired view passes with expanded and collapsed exposure.
- Combined mocked run on `f338db8d` in `tmp/matrix-final.log` passed **19/19** on Chromium 160.0.8195.19 with DPR 2. `e2e/chart-matrix.spec.ts` passed 8/8, `e2e/chart-dense.spec.ts` 8/8, `e2e/order-safety.spec.ts` 2/2 and `e2e/a11y.spec.ts` 1/1. Strict targeted Angular compilation, lint on the changed TypeScript files and production build passed. The app flag is still off.

- [Offline chart matrix](READY-chart-matrix.md) and [engine refresh](READY-engine-refresh.md) have separate review notes. These are bounded increments with the feature flag off. Neither is a P0 release decision.
- Read the operator's revision 1 notes during this turn. The operator reports E2–E6 live on engine `049682367`. In `aa00cee2`, the console recognises all four new events, coalesces in-flight book refreshes, retains the 15 s external poll and sends `strategyIds` on a scoped paper GET. Older-engine fallback, local ID filtering, restoring all rows, the capped state and denial are covered. E1 remains “not reported”. The operator's on-demand Docker rule applies. Linux checks used the wrapper.

## In progress

- WS-0 uses the dense EURUSD fixture, a mocked engine and a local Playwright config with an isolated loopback dev server. The reference build inputs in ignored `tmp/chart-reference` were extracted with `git archive f4635f24` inside this checkout. The Linux visual matrix passed twice on the merged checkout. The pinned offline mock in `bad85187` is Git blob `0474c7da152b06c9a98f90acdd79c0689613a19f`.
- WS-A and WS-B now supply the primary chart with a shared frame, Pine box, label and marker obstacles, true-price tags, age fading and the hidden list. Per-script box and label opacity is opt-in on display copies. Event flags and trade links consume display settings.
- WS-C and WS-D now connect identity and account scoped book reads, the strip and catalogue to the page. Symbol context changes load the catalogue. Local matching is immediate. After 250 ms the picker uses the operator-approved `POST strategy/list` for names or `GET strategy/{id}` for numeric IDs. The new checks cover current and legacy engines.
- WS-E and WS-F now connect capture-phase read-only hits, edge chips, keyboard and hover inspection, fit modes, density, commands and v3 mirrors behind disabled `chart-readability`. Display-only preferences wait in the device cache to accompany the next ordinary edit. The temporary edge fit is outside the saved preferences.
- The mocked browser journeys pass, including symbol and replay changes. The latest full diagnostic feeds restored subscriptions and failed the raw heap bar in both modes. See the shared chart heap investigation below. Plan revision 3 reports P1-WL and P1-OF merged. The other P1 tracks and HEAP own the exclusive files in §7. This worktree continues P0 only, with page and host integration when routed by the operator. C20–C22 remain untouched and P2 stays out of scope.

## Measurements and blockers

Preliminary Node 24.15.0 measurements on the dev laptop after 40 warmups. These do not establish the Chromium gate.

| Work | Timed samples | Measured | Target |
| --- | ---: | ---: | ---: |
| v2 migration, 204,850 bytes, 50 scripts, seven secondary panes | 10,000 | 0.078 ms maximum | ≤ 2 ms |
| v4 recapture of the same layout | 1,000 | 0.0683 ms p95 | informational |
| Seeded clustering, 2,000 marks | 200 | 0.656 ms p95 | ≤ 1 ms |
| Local search, 1,000 candidates | 200 | 0.070 ms p95 | ≤ 5 ms |
| Placement, 600 requests with 80 obstacles at 1440×900, Vitest, 20 warmups | 100 | 0.6855 ms p95 | ≤ 3 ms |
| Fading, 600 marks | 200 | 0.0124 ms p95 | ≤ 0.3 ms |

- The repository has the recorded 400 H1 candles. The available captured Bollinger run has a different date range. The two fixture overlays use deterministic mock output on the fixture clock. Matching recorded overlays remain unavailable under the local-only restriction.
- Mocked Chromium 160.0.8195.19 at 1440×900, DPR 2 and the fixed clock. R0 pan p95 was 18 ms over 124 frames against 19 ms over 123 reference frames. The initial page transitions caused 534,036 pixel differences. After waiting for finite animations, the full PNG matched byte for byte. A further repeat exposed the laptop's changing online status, which added or removed a banner and caused 1,436,070 differences. Mock commit `bad85187` now fixes the browser status to offline and asserts the warning is visible. With that mock, `f4635f24` and the Pine refactor each measured 18 ms p95 over 125 and 124 frames respectively. Fit modes in `603e9451` measured 18 ms p95 over 123 frames and the latest check on `4a8dc85c` measured 18 ms p95 over 124 frames. All matched the R0 PNG, **0 differing pixels** across the full 2880×1800 frame. Local evidence is under `tmp/chart-evidence`.
- The flag-off baseline has 113 paper labels, approximately 566 overlapping text pairs and an off-screen target. Startup includes the existing script runs and layout restore. The request assertion starts after startup and covers 2.3 seconds beyond the last display gesture, including the workspace debounce.
- The new `playwright.chart.config.ts` isolates the mocked browser on `127.0.0.1:4372` with no server reuse. All other hosts go to a dead proxy. The first proxy rule order blocked even the static server. Reversing the order kept the block and allowed only the private server. HTTP and WS routes mock the engine before navigation. The production tunnel was never contacted.
- The first Pine bounds check found a path starting 6.2 CSS px above the canvas. The spec now checks both the complete canvas path and its clipped obstacle. The loader fixture initially returned an immediate order for the new account. Separate cases check that valid response and cancellation of all three old requests.
- Mocked Chromium 160.0.8195.19, 1440×900, DPR 2. The combined run in `tmp/p0-full-current.log` passed **11/11** on `09bf402642ea`. The fixture is Git blob `6afc6307100a301d52c08633cb7004baa2b3e40d` and the mock is `e7a9e24c9bbd0f3b92cec9d260c13e589cd663b2`. Run through `/tmp/lascodia-heavy.sh env NG_CLI_ANALYTICS=false NG_BUILD_MAX_WORKERS=2 node_modules/.bin/playwright test --config playwright.chart.config.ts e2e/chart-dense.spec.ts e2e/order-safety.spec.ts e2e/a11y.spec.ts --reporter=list`. Local evidence in `tmp/chart-evidence` includes `p0-adapter-off.png` and `p0-adapter-on-stale.png`.
- Flag off matched `f4635f24` byte for byte at 2880×1800, SHA-256 `ec82be564b1bace21d372bef712fbd17bcd71871f72d2a3f71be9d2299f05f47`. Pan p95 measured **18 ms over 124 frames** off and **18 ms over 129 frames** on against ≤20 ms. Earlier enabled runs measured 18 and 20 ms. Cluster inspector p95 measured **47 ms over 24 samples** against ≤100 ms, from pointer release to a painted 14-row list.
- The list contained IDs 7001–7014 exactly. Keyboard navigation, Escape and focus return passed. The pointer journey took two actions to focus #7001 and isolate #1208 from the open cluster, one to restore. The strip counted both external positions, one on EURUSD and one elsewhere, and displayed a stale 74-second snapshot. The external drag, long press, double click, entry tag, edge fit and display control checks observed zero ticket or action forms and zero non-GETs outside the exact four read routes. The empty, closed trade dialog already exists at startup. The guard observes transient opens and forms as well as ticket elements. Axe found zero serious or critical violations in all four tested states after fixing contrast, roles and accessible labels. No rules were disabled for these views.
- The unknown-ID test caught a stale keyboard hit list on the frame between a filter change and the repaint. The layer now invalidates traversal synchronously and retains pointer interception until repaint. Selecting #9999 returned zero paper fills and five distinct exposure targets including the off-screen target. The stale warning appeared in **13.068 s** against ≤15 s. A delayed EURUSD poll did not replace GBPUSD data. Rewinding replay from 400 to 399 removed the tab-local fill, closed its pinned details and left zero navigable marks. Replay explicitly reports that live exposure is unavailable.
- Targeted strict Angular compilation and updated TypeScript lint passed. Compressed Sass output measured 15,317 bytes for the page, 3,362 for the overlay menu and 1,356 for the legend. The production measurement is below. Shared wrapper waits included 27 minutes for the first Vitest group and about 92 minutes for compilation. No job bypassed the wrapper.
- The first browser matrix exposed missing external tags at 4 px/bar, clipped inspector and selected marks, and native axis chips painted over each other. After fixes, **36/36** frames passed at 1920×1080, 1440×900 and 1280×720 with 4, 8 and 18 px/bar, light and dark, open and closed inspector. All five exposure targets were present. Zero required overflows, overlaps, clipped selections or leaders over 24 px. The membership comparison accounted for **3,368/3,368** in-view observations including 996 hidden ones. The list recovered **120/120** suppressed legs in pages of 50, 50 and 20. Resize during keyboard stepping passed.
- All 60 density × fade × fit × flag combinations produced one hash per data set, including the v2 fit mirror while disabled. The mock's raw trade record SHA-256 was `cfa2b2ca185e543aa14a2fb2f128cfeedf9cd23b6ea57051d50e038e9d4f4c87`, its time and price pair hash was `61f051161270d7d5ac845a2fb2f9cd9d8824faf27dd1d6ee21b9ab3c093a709d` and normalized Pine outputs were `341607017d09cb7bec8baaa7a800ebd9d03a9b884ef7993df6ce76c99c74f073`. Raw mock Pine JSON omits some default fields, so the comparison uses the same input normalization on the fixture before display settings. Candle fit omitted zero highs or lows across 113 bars on each of five scales.
- Placement p95 **0.953 ms** for 600 requests and 80 obstacles. The 200-sample checks measured **0.0265 ms** for a five-tag update over 120 cached fills with zero re-projections, **0.0078 ms** for exposure and **0.0174 ms** for 600-line autoscale, against 0.5, 1 and 0.3 ms. These are the final focused Vitest measurements.
- The combined browser run on `f338db8d` measured pan **18 ms** p95 over 124 frames each way against ≤20 ms, **35 ms** inspector p95 over 24 samples against ≤100 ms and **12.930 s** to show stale against ≤15 s. The flag-off PNG again matched the full `f4635f24` reference byte for byte. Dense fixture blob `6afc6307100a301d52c08633cb7004baa2b3e40d`, engine mock blob `99f2ac8dcbbae42e088b339944a542239ff3889b`. See the [36 frames](evidence/geometry.json), [1920 px inspector](evidence/desktop-inspector.png) and 390 px strip [expanded](evidence/phone-false.png) and [collapsed](evidence/phone-true.png).
- Wrapped production build passed in 84.644 seconds with a 1.99 MB initial bundle. `chart-analysis-page.component.scss` compiles to 15,433 bytes with compressed Sass. The scoped style string in the production bundle (`chunk-DlAcLExg.js`) is **20,716 bytes**, below 28 kB. The unrelated analysis monitors page is 36 bytes above the 16 kB warning threshold. No budget changed.
- Mocked `chart-sustained.spec.ts` smoke passed 1/1 over 18.039 seconds, with three layout cycles, 18 pushes and the initial and final quotes received. Early heap samples increased from 46,790,900 through 47,044,828 to 47,341,780 bytes. This short run does not meet the 30-minute observation requirement.
- Two offline Linux runner starts exited 137 while compiling Angular in the 9 GiB container, before any baselines were written. The chart-only mode now builds locally under the same wrapper, then serves the bundle in the pinned Linux container on its private static route. The mock blocks every other route and the container has no external network.

- Linux candidate review found dashed lines over labels and a transitional saving status. The enabled renderer now paints text last. The visual spec waits for layout restore and checks that saving has settled. Committed five reviewed frames in `f338db8d`.
- First strict Linux check passed 2/5. Volume bars differed by 1,625, 1,627 and 1,137 pixels. A new assertion reproduced the cause on desktop and phone. The 24 px event lane reserved 21.6 to 60.44 px because the size callback read the old pane height. `da38e58e` watches the actual rendered price row when the flag is on. All 36 matrix frames and both phone states then met the 24 px assertion. The corrected 1280 dark baseline matched the previous post-fix render byte for byte.
- Another Linux difference involved five antialiased pixels on the zoom icons. The 1440 light image after the resize fix was identical across six renders, including four with full-tile rasterisation. `e95c6f0a` records that reviewed frame and Linux full-tile configuration. Both targeted corrections to the initial images are recorded separately. Existing v2 images, masks, pixel thresholds and diff limits were left unchanged.
- The next strict Linux repeat passed 8/10. Both flag-off runs differed, by 5 and 2,185 pixels. One restored the two mock script responses in reverse order. The visual fixture now sequences those responses and asserts both keys. The ordered run passed all eight enabled frames. Both disabled frames still had a five-pixel toolbar difference with forced full-tile rendering. Restoring the repository’s standard Chromium arguments eliminated that difference. No further images changed.

- **CH-0.visual-baselines passed** on the merged tree at `16900af3`. Wrapped offline `scripts/visual-linux.sh check --chart --repeat-each=2` passed **10/10** in 36.4 s on Playwright 1.66.0 Noble, log `tmp/matrix-default-tiles.log`. Zero pixel diffs at threshold 0 with no retries. The mock blob is `4cbf55f8270492529729a0276783479685e359fc`. Only five chart PNGs differ from main. Reviewed [1440 light](../../e2e/__screenshots__/chart-dense.visual.spec.ts/1440-900-light-on.png), [dark](../../e2e/__screenshots__/chart-dense.visual.spec.ts/1440-900-dark-on.png), [flag off](../../e2e/__screenshots__/chart-dense.visual.spec.ts/1440-900-light-off.png), [1280 light](../../e2e/__screenshots__/chart-dense.visual.spec.ts/1280-720-light-on.png) and [dark](../../e2e/__screenshots__/chart-dense.visual.spec.ts/1280-720-dark-on.png). Shared lock waits for the last two visual runs were about 60 and 64 minutes.

## Sustained feed and merged build

- The merged production build passed in **63.453 seconds**, 1.99 MB initial, 20,716 scoped bytes for the chart page in `chunk-DTJlS0Z1.js`. The existing analysis monitors warning remains. The merged Chromium run on code in `7b1ae218` passed **20/21** in `tmp/matrix-merged.log`. `chart-dense.spec.ts` 8/8, `chart-matrix.spec.ts` 8/8, `a11y.spec.ts` 1/1, `order-safety.spec.ts` 2/2 and `chart-sustained.spec.ts` 1/2. Flag off again matched the reference, all 36 geometry records matched the committed evidence, pan p95 was 18 ms, inspector p95 39 ms and stale appeared after 12.901 s.
- **CH-0.sustained failed.** Each run used a Chromium page for 30 real minutes, alternating two layouts, checking 120 marks after each change and comparing the complete subscription baseline after each round trip. The browser received initial and final quotes from the mocked WebSocket. All 30 cycles in each run returned to one realtime observer, EURUSD, one price room and six scheduler jobs. The table shows retained bytes after garbage collection.

| Run | 10 min | 20 min | 30 min | Growth from 10 min |
| --- | ---: | ---: | ---: | ---: |
| [First observation](evidence/feed-before.json) | 46,520,888 | 46,847,420 | 47,121,420 | +600,532 |
| [Background poll mocks](evidence/feed-missing-session.json) | 46,571,208 | 46,894,456 | 47,167,324 | +596,116 |
| [Session mock and diagnostics](evidence/feed-merged.json) | 46,542,948 | 46,876,420 | 47,211,748 | +668,800 |

The second run uncovered a periodic 404 for the session-state GET. The third run added that fixture response and recorded no poll errors, 1,796 synthetic ticks and 8,015 DOM nodes at every sample. Listener counts were 1,189, 1,189 and 1,203. [Heap snapshot categories](evidence/heap-categories.json) show one chart page, host, display layer, label cache and loader throughout. V8 code self size increased by 469,420 bytes. Object and closure counts fell by 78 and 77. Angular’s tracked view map doubled its backing storage with 2,122 edges unchanged. Chromium retained 1,860 more network resource and XHR replay entries each. These categories have different accounting from the JS heap measurement. They do not establish the cause or offset any growth in the gate. The raw snapshots were collected after each measured sample with `CHART_HEAP_DIAGNOSTICS=1` and deleted after analysis. The 30-minute assertion is unchanged.

## Final targeted regression on `aa00cee2`

- Wrapped Vitest 27/27 on the changed services, loader, filter and strip. The two complete runs in `tmp/matrix-api-e2e.log` passed **22/22 each**. `chart-matrix.spec.ts` passed 11, `chart-dense.spec.ts` 8, `order-safety.spec.ts` 2 and `a11y.spec.ts` 1. New checks exercise the actual hub dispatch, both versions of the paper GET and zero non-GET requests during isolation and restore. The original 36 geometry rows were unchanged. The flag-off PNG continued to match the reference exactly. Dense mock blob `780703a211e60209a8d025ef81806bacf29581b3`.
- Pan p95 was 17 and 19 ms on, 18 ms off. Inspector p95 was 49 and 37 ms. Stale warnings appeared in 12.687 and 12.964 s. The strict Linux check in `tmp/matrix-api-visual.log` passed 5/5 again. No changes to the existing v2 baselines.
- Production build passed in **60.739 s** with 1.99 MB initial, 20,716 scoped bytes in `chunk-DAjmmtVe.js` and only the existing unrelated 36-byte warning. Strict Angular compilation and lint passed.

## Blocked

- **Current scope, 26 December, turn 15.** At `50b0b4c8` the handoff check found no new operator instructions or integration changes. The last tested revision remains `cb7dad99`. All 18 assigned local exits match the plan and remain Met. The flag is off. No tests were rerun or new increment produced. Full sign-off awaits the separate HEAP report and operator review. The earlier sustained evidence below is historical.

### Earlier sustained findings

- **CH-0.sustained** is still below the acceptance bar. [Pre-fix comparison](evidence/feed-comparison.json) on app `aa00cee2`, harness through `227cf8b5`, dense mock `4659f63deda1709f08a6377c3431c4cb8b5a7445`. Both cold runs used the same browser, fixture, real-time duration, 30 layout cycles and 1,797 periodic quotes. No diagnostic heap snapshots ran in this pair. No failed polls. Both passed all subscription comparisons and failed the unchanged heap assertion in `e2e/chart-sustained.spec.ts`. Two earlier control starts failed before the observation window because the existing v2 viewport save was still dirty. The flag-off control now answers the existing PUT in memory, checks its version and waits for the save to finish before switching. The enabled harness does not use this route.

| Run | 10 min bytes | 20 min bytes | 30 min bytes | Growth from 10 min | DOM nodes | Listener samples |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| Readability on | 46,555,376 | 46,887,088 | 47,179,244 | +623,868 | 8,015 | 1,195 / 1,189 / 1,189 |
| Flag-off control | 45,815,120 | 46,080,572 | 47,147,176 | +1,332,056 | 7,946 | 1,157 / 1,157 / 1,171 |

Growth also occurs in the legacy path. Neither a specific application leak nor a browser-only cause is established. No pass is inferred from the relative difference. Test-only changes compiled under strict Angular and passed lint. To reproduce both runs on the same development bundle, use the isolated runner after a wrapped Linux visual check.

```sh
/tmp/lascodia-heavy.sh env CHART_VISUAL=1 CHART_SUSTAINED=1 CHART_CONTROL=1 node_modules/.bin/playwright test --config playwright.chart.config.ts e2e/chart-sustained.spec.ts -g '30 minutes' --reporter=list
```

- Matching recorded Pine overlays are unavailable locally. The gate uses mock outputs with recorded candles. Live review and rollout belong to the operator. `chart-readability` remains false. No P0 sign-off or DONE file.

## Shared chart heap investigation

- The operator's note on `b8c65932` prioritises both chart paths. The typed search draft and tests are set aside in ignored `tmp/strategy-search-20261224.patch` inside this worktree. Its queued Vitest invocation was cancelled before it acquired the lock. No test results are claimed for that draft.
- The unmodified flag-off build in `tmp/chart-visual` passed one 30-minute diagnostic control with four snapshots (warm-up and every 10 minutes). Raw heap **46,819,396 → 47,765,572 → 46,684,452** bytes, delta −134,944. All 30 subscription comparisons passed, 1,793 ticks, 7,946 DOM nodes, one pane, two series, two script layers, zero failed polls. The final sample coincided with two pending reads. The earlier snapshot-free failure remains relevant.
- Across its three timed snapshots there was one page, host, live scheduler and undo history, two script renderers, nine ResizeObservers, 517 OperatorSubscribers, 164 RxJS subscriptions and 1,147 native EventListeners at every sample. The enabled snapshots from the preceding turn had one in-flight paper history XHR in the first snapshot with five additional listeners. These disappeared on the next sample. The raw gate still counts all memory.
- In both flag states the largest native growth comes from `blink::DevToolsSession → InspectorNetworkAgent → NetworkResourcesData → ResourceData → XHRReplayData`. Compiled V8 code grew by 443,008 bytes off and 469,420 bytes on. Angular’s `TRACKED_LVIEWS → Map.table` grew 57,344 bytes in each case with the same edge counts (2,107 off, 2,122 on). Lightweight Charts’ bounded text-width cache retains new label metrics. No category is subtracted from the gate.
- The original layouts alternate density and fit, retaining the same two script keys. A separate regression now changes the keys on each switch. Before the fix, both new browser cases failed. The count of retained forming-bar keys grew **2 → 12 → 22** across zero, five and ten switches, with just two active scripts, two series and one pane at each sample. Both CDP traces show `_ChartAnalysisPageComponent.engine → ChartScriptEngine.formingByKey → Map.table` growing **76 → 244 → 468** shallow bytes. This is a separate reproducible leak. It cannot explain the entire fixed-key feed increase.
- Layout replacement now releases forming and repaint history, cancels pending warm reads and retires old replay sessions. Replaced scripts lose their warm subscription and per-key history. A late replay start cannot reattach a retired session. A failed stale replay step cannot retire a new session using the same script key. Page destruction cancels busy-retry timers between requests. These lifecycle changes apply in both flag states. Wrapped strict Angular compilation, 95/95 targeted Vitest cases in `tmp/heap-unit.log` and 5/5 unchanged Linux chart baselines in `tmp/heap-linux.log` passed.

### Verification after the reboot

- The operator recovered the lifecycle changes in `c6db82d2`. The interrupted Playwright invocation had produced no output. Reviewed the diff and checked the restored local development bundle includes the new cleanup. The flag remains disabled. Removed all 13 previously analysed heap snapshots, recovering 2,035,281,969 bytes. Each new run takes three gzip-compressed snapshots, only after forced GC. Each set is analysed after Chromium exits and deleted before the next run.
- [Distinct-script regression](evidence/heap-script-keys.json) on mocked Chromium 1440×900, DPR 2. The two `chart-sustained.spec.ts` cases failed on the old bundle as expected and passed **2/2** after the change. The same 22 script IDs were used over the initial layout and ten switches. Snapshot readings are at zero, five and ten switches.

| Mode | Retained keys before | Retained keys after | Map table bytes before | Map table bytes after | Native listeners after |
| --- | --- | --- | --- | --- | --- |
| Off | 2 / 12 / 22 | 2 / 2 / 2 | 76 / 244 / 468 | 76 / 76 / 76 | 1,147 / 1,147 / 1,147 |
| On | 2 / 12 / 22 | 2 / 2 / 2 | 76 / 244 / 468 | 76 / 76 / 76 | 1,179 / 1,178 / 1,179 |

- Each switch kept two active script renderers, one chart pane, two series and one realtime observer. Each snapshot contained nine ResizeObservers and 517 (off) or 545 (on) OperatorSubscribers. The analyzer tests in `tools/visual-review/chart-heap.test.mjs` passed 2/2 under Node. The compressed captures took 31–32 MiB each. Both isolated static servers exited. No heap snapshots were added to Git.

### Full feed on the fixed build

App `c6db82d2`, harness `82adc52e`. Chromium 160.0.8195.19, 1440×900, DPR 2. Dense EURUSD fixture blob `6afc6307100a301d52c08633cb7004baa2b3e40d` and mocked engine blob `232ee92184cdd2c824ce021bb03f54341e9607be`. [Before and after profiles and measured samples](evidence/heap-feed-retainers.json). Both diagnostic runs lasted the full 30 minutes and failed the original `Runtime.getHeapUsage().usedSize` criterion. No bytes are excluded from the comparison.

| Mode with CDP snapshots | 10 min bytes | 20 min bytes | 30 min bytes | Net bytes | Ticks | DOM nodes | JS listeners |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Off | 45,783,132 | 46,081,480 | 46,350,272 | +567,140 | 1,796 | 7,946 | 1,163 |
| On | 46,557,836 | 46,847,352 | 47,269,596 | +711,760 | 1,797 | 8,015 | 1,195 |

- The 30 subscription checks and final check passed per run. Every sample had one active symbol, one realtime room, one observer, six scheduler jobs, two forming-bar keys and a 76-byte map table. No failed polls. Each of the six snapshots had one chart page and host, two script renderers, one undo history, one live rerun scheduler and nine ResizeObservers. Native EventListeners stayed at 1,147 off and 1,179 on. The enabled label map kept 329 edges and 7,188 bytes. Both sets of three snapshots were deleted after analysis.
- V8 code self size increased **388,948** bytes off and **457,072** on. One retaining path was `ChartHostComponent.scriptLayers → ScriptLayers.prototype.sync → Code → InstructionStream`. Both Angular `TRACKED_LVIEWS` map tables again added 57,344 bytes with unchanged edge counts. Each mode had six surviving JavaScript objects totalling 116 shallow bytes whose IDs and types first appeared at 20 minutes and remained at 30. Four were cached Lightweight Charts text measurements and two were V8 allocation-site objects. This comparison does not classify all retained bytes.
- DevTools’ network inspector held an additional 1,789 resource records and XHR replay entries each off and 1,849 each on. Native counts cannot explain the JS heap directly. The readings establish that retired script keys no longer accumulate. They do not establish a cause for all of the measured heap growth.
- The wrapped production build passed in 55.201 s. Initial bundle 1.99 MB, chart page scoped CSS **20,716 bytes** in `chunk-BJWMyy5s.js` against 28 kB. The existing analysis monitors warning exceeded its 16 kB threshold by 36 bytes. Wrapped `tmp/heap-fixed-regression.log` passed 22/22. The counts were 8 `chart-dense.spec.ts`, 11 `chart-matrix.spec.ts`, 2 `order-safety.spec.ts` and 1 `a11y.spec.ts`. All 36 geometry rows passed and the full flag-off PNG matched `f4635f24` byte for byte. Pan p95 was 18 ms in both modes. Inspector p95 was 36 ms over 24 samples and the stale warning appeared in 12.845 s.

### Standard feed without snapshots

Both `chart-sustained.spec.ts` cases failed the unchanged heap assertion (**0/2 passed**) in `tmp/heap-fixed-ordinary.log`. All 30 cycle checks and the final subscription comparison passed in each mode. No mock poll failures. The test used the same bundle, clock, mock, browser, duration, viewport and GC calls without the optional heap profiler captures. [Full samples](evidence/heap-feed-retainers.json) are retained. Strict compilation of the updated harness and lint across all changed TypeScript and analysis tools passed.

| Mode | 10 min bytes | 20 min bytes | 30 min bytes | Net bytes | Ticks | DOM nodes | Listener samples |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Off | 45,801,932 | 46,045,680 | 46,283,416 | +481,484 | 1,796 | 7,946 | 1,163 / 1,147 / 1,147 |
| On | 46,636,792 | 46,940,912 | 47,199,980 | +563,188 | 1,797 | 8,015 | 1,195 / 1,195 / 1,195 |

[Shipped script lifecycle fix](READY-heap-fix.md) covers only the confirmed retired-key and session cleanup. **CH-0.sustained remains open.** The ordinary measurement still grows. No display feature has been added on top of the cleanup.

### Separating causes of retained heap

- Interpreter diagnostic only, `tmp/heap-off-interpreter.log`. Wrapped Chromium with `--js-flags=--jitless`, same mocked flag-off fixed-key feed for 30 minutes, no snapshots. One case passed with 1,796 ticks and 30 cycles. GC samples at minutes 10, 20 and 30 were 38,424,276 → 37,374,548 → 38,376,300 bytes (−47,976 bytes). This changes V8 execution and provides no passing evidence for standard Chromium.
- Following operator review of `94339e42`, the rotating feed restores two fresh keys on each switch and alternates H1 with synthetic M15. A separate empty-route control replays only request timings and transport kinds as mocked GETs with the same quote cadence. Offline `chart-heap.test.mjs` passed 3/3, including a population that grows across disjoint object IDs. Targeted ESLint passed.
- Wrapped `chart-sustained.spec.ts` short cases passed 6/6 in `tmp/heap-rotate-check.log` after the rotating mock answered the drawings read. This includes the original fixed-key smoke and two retirement checks, both new rotating cases and one empty-route replay. Strict Angular compilation with the new harness passed.

### Rotating layouts and empty-route control · 25 December

App `c6db82d2`, harness `40afd953`. [Samples, collection sizes, surviving objects and paths](evidence/heap-rotation.json). Fixed-key measurements are above. Both new rotating cases of `chart-sustained.spec.ts` failed the unchanged raw heap assertion **0/2 passed**. The empty route also failed that assertion **0/1 passed**. Each run used its own mocked Chromium instance, 30 real minutes, quote pushes every second, a layout switch every 30 seconds, GC and then a snapshot at each measurement. All nine compressed snapshots were analyzed and deleted in sets of three. The server stopped after every run.

| Run | 10 min bytes | 20 min bytes | 30 min bytes | Change | Ticks | Requests at sample times |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| Rotating off | 46,216,132 | 46,505,000 | 46,806,524 | +590,392 | 1,796 | 1,104 / 2,209 / 3,313 |
| Rotating on | 47,013,040 | 47,412,204 | 47,698,136 | +685,096 | 1,798 | 1,133 / 2,268 / 3,405 |
| Empty, enabled traffic | 1,270,052 | 1,274,756 | 1,280,024 | +9,972 | 1,796 | 1,133 / 2,268 / 3,405 |

- Each chart run restored 62 pairs of fresh script IDs including two warmup switches, through `mine:226`. The chart loaded alternating M15 and H1 bars and both matching runs. Every switch retained only the active forming keys. All 30 subscription comparisons and the final one passed. No failed polls. One host, two script renderers, one observer, six jobs, one active symbol and room, 76-byte forming and candle cache tables and nine ResizeObservers at every sample. The enabled label cache held 331 edges and 7,188 bytes. No accumulation of old script keys was seen.
- **Ordinary objects** gained 3,860 shallow bytes off and lost 40 on. Two objects totalling 40 bytes per mode first appeared at minute 20 and survived to 30. Both paths lead through `ChartHostComponent.chart → rt.Ls → Map.table` in Lightweight Charts. Native `TextMetrics` counts were 59 / 61 / 63 off and 21 / 23 / 25 on. This axis text cache evicts the oldest measurement at 200 entries. The disabled final snapshot also caught one pending `XMLHttpRequest → ZoneTask → OperatorSubscriber → _HttpRequest` and a nonempty `runsInFlight` table. Subscriber counts were 517 / 517 / 529 off and 545 / 545 / 545 on. The page had no pending requests at raw measurement time. The snapshot follows it, with quotes still arriving. The extra subscribers were absent at minute 20.
- **Angular** kept 2,105 off and 2,120 on graph edges in `ChartHostComponent.container → context → TRACKED_LVIEWS → Map.table`. In both runs table capacity grew from 57,364 to 114,708 bytes at minute 30. DOM counts stayed at 7,939 off and 8,008 on. The enabled `AnimationRendererFactory._rendererCache` table stayed at 89 edges and the `handledEventElements` weak table did not rise in bytes.
- **Code** grew by 419,068 bytes off and 454,800 on. Examples of retained compiled code include `ChartHostComponent.scriptLayers → ScriptLayers.prototype.sync → Code → InstructionStream` and `object shape → dependent_code → WeakArrayList`. The empty page also added 11,756 code bytes, including `__pwClock → ClockController.prototype._runTo → Code → InstructionStream`.
- **Inspection records** grew through `DevToolsSession → InspectorNetworkAgent → NetworkResourcesData → ResourceData → XHRReplayData`. Both native record counts added 2,210 off and 2,274 on. The empty document replayed all 3,407 timed requests as local GETs without errors, with two completing after the last measurement. It added 2,272 of each native record type while ordinary object, closure and array bytes stayed flat. The control shows browser and driver growth without Angular or the chart. It does not explain the entire difference. No shallow, code, native or control amount is subtracted from the gate.

### Angular view registrations · 25 December

[View counts and template names](evidence/heap-angular-views.json) from two targeted local probes, both through the heavy wrapper and the same isolated mock build. `tmp/chart-views.spec.ts` passed **2/2** for registration counting (`tmp/heap-views.log`) and **2/2** for the view census (`tmp/heap-views-count.log`). No application code changed. A waiting census invocation was canceled when swap crossed the resource guard, then retried through the wrapper with a second check at browser launch.

- The probe observed the Angular registry in page context, restoring the original Map methods on exit. The steady fixed-key switches registered 35 views off or 35–36 on, including 18 chart icons. Switching both interval and keys registered 44 off or 44–45 on, including 22 chart icons. The other templates included the chip controls and legend status lines. The chart rebuilds these when it retires a run and installs a new one. No new registrations during either idle quote window.
- After the first change of each kind the live count returned to the same value on every round trip. Fixed-key counts were 2,106 off and 2,120–2,121 on. Rotating counts were 2,104 off and 2,118–2,119 on. A separate census after three fixed-key switches found 1,544 Lucide dynamic icon views, 324 sidebar item and label views and 79 chart icon views in each mode. These totals describe a shared navigation and chart registry. The larger backing table in the long runs does not establish retained retired views.
- **Blocked** on attributing the remaining raw growth to a fixable source. The empty route reproduces some growth and much of the native inspection activity. Its JS growth is far smaller than either chart run. No second unbounded chart collection was established. No shared shell, trading, display, Pine, flag or threshold changes were made for this investigation. No new shippable fix or completion marker.

### Turn 5 handoff to HEAP

The operator assigned CH-0.sustained to HEAP in revision 3 while one final capture was running. [Last capture and top code paths](evidence/heap-instructions.json) from `tmp/heap-fixed-codes-on.log` and the offline analyzer. The enabled rotating case in `chart-sustained.spec.ts` failed the raw assertion **0/1 passed**, 47,155,320 → 47,498,932 → 47,773,036 bytes, **+617,716** over 20 minutes. It ran all 30 minutes with 1,798 ticks, 30 subscription comparisons plus the final check, and no poll failures. The private server stopped. All three snapshots were analyzed and deleted.

- `chart-heap.test.mjs` now passes **4/4**. The new case validates grouping by strong retaining path, ranking by shallow bytes and exclusion of old and final-only instruction streams. Targeted ESLint and diff checks passed.
- Net code growth was 450,024 bytes, including 216,896 instruction bytes. The 188 newly surviving streams totalled 313,600 bytes across 174 paths. The five largest paths each held one stream. The leaders were `ScriptLayers.prototype.sync → Code → InstructionStream` (14,336 bytes), `innerSerialize` (12,000) and `ChartScriptEngine.prototype.landRun` (10,272). Three paths with multiple streams accounted for only 7,040 bytes. Equal paths do not imply multiple compilations of the same function.
- The Angular table again grew 57,344 bytes at 2,120 edges. Five ordinary objects totalling 92 shallow bytes survived, all reached through the Lightweight Charts price series or text cache. No new application leak was established. The measured failure, the empty control and previous observations are preserved for HEAP. No `READY-heap-fix-2.md` or `DONE.md`.

## Turn 6 · P0 on the formatted branch · `87c85f90`

- Adapted the turn 5 draft to `69865a87`. The catalogue and picker share the same scoped read and only keep the candidate ID and name. A change of account scope, identity, permission or live symbol invalidates the results. A new query or dismissal cancels the pending timer and subscription, including a legacy uppercase retry. The flag remains off.
- Wrapped components passed **21/21** in `tmp/p0-search-components-retry.log`. `strategy-picker.component.spec.ts` passed 14, `strategy-catalogue.component.spec.ts` 3 and `chart-overlays-menu.component.spec.ts` 4. The first Angular compilation caught a nullable response code in the new helper. After the fix, the wrapped chart Linux check passed **5/5** in 31.6 s with zero pixel differences including 1440 light. No baselines changed.
- The first mocked Chromium check passed **23/25**. A new zoom probe left the layout at 14.7 px/bar and saw the existing viewport autosave. It now measures all 80 samples and returns to the starting zoom and offset with the same network watcher active throughout the two debounces. No change to production viewport saves or the allow-list. The current-engine journey pressed Escape while the child picker was still closing, leaving the parent over Show all. The test now checks focus return, dismisses the parent and checks that it has closed.
- Rerun `tmp/p0-search-browser2.log` passed **25/25** with retries disabled in 3.2 minutes. `chart-matrix.spec.ts` 12/12, `chart-dense.spec.ts` 8/8, `order-safety.spec.ts` 4/4, `a11y.spec.ts` 1/1. The private server stopped. Scoped ESLint and Git diff checks passed.
- Wrapped `tmp/p0-search-units.log` passed **101/101**. `workspace-state.spec.ts` 24, `workspace-sync.service.spec.ts` 22, `chart-analysis-page.view.spec.ts` 3, `trade-layers-loader.spec.ts` 13, `position-lines.spec.ts` 13, `strategy-filter.spec.ts` 4, `density.spec.ts` 4, `clusters.spec.ts` 4, `exposure-model.spec.ts` 6, `scale-fit.spec.ts` 6 and `placement.bench.spec.ts` 2. Quote, exposure and autoscale p95 measured 0.0219, 0.0082 and 0.0186 ms. Two earlier wrapper waits ended before Vitest started and are excluded from all counts.
- Targeted strict Angular compilation and wrapped production build passed. The latter took 147.577 s, 2.00 MB initial bundle, 20,716 scoped chart page CSS bytes in `chunk-3Nlo1b2Y.js` against the 28 kB limit. The two-pass repository formatter ran only on the seven edited source files. All 14 tested file hashes matched after commit.

### §6.6 local acceptance · 18/18 assigned exits Met

The [measurement record](evidence/p0-acceptance.json) includes Git revisions, counts, hashes, scale and density samples. All browser cases used isolated chart mocks on Chromium 160.0.8195.19, DPR 2, fixed clock, 1440×900 unless otherwise stated. The fixture has 400 recorded EURUSD H1 candles and two deterministic mock Pine outputs. Matching recorded Pine overlays were unavailable locally. HEAP reports the separate sustained observation.

| Exit | Status | Measurement and evidence |
| --- | --- | --- |
| `CH-0.no-required-overlap` | Met | 0 overlaps or other geometry errors in `chart-matrix.spec.ts`. 1920×1080, 1440×900 and 1280×720 at 4, 8 and 18 px/bar in light and dark. Each of 18 cases ran open and pinned. |
| `CH-0.no-clipped-selected` | Met | 0 clipped and 0 missing selections in 18 pinned cases. Keyboard selection also survived resize in `chart-matrix.spec.ts`. |
| `CH-0.history-recoverable` | Met | Exact ID equality in 36/36 observations covering 3,368 in-view legs including 996 hidden, counting repeated views. Union 120/120 unique IDs. With paper Off the list returned 50 + 50 + 20 in `chart-matrix.spec.ts`. |
| `CH-0.anchor-invariance` | Met | 0 record, Pine, fill time/price or line price differences in 5 densities × 2 fade states × 3 fits × 2 flags. `chart-matrix.spec.ts` compared all 60 against the fixture, with 5 enabled prices and the 4 legacy prices while disabled. |
| `CH-0.external-counted` | Met | 2/2 external positions counted, one here and one elsewhere. 0 false empty states with reported exposure. Stale warning in 12,902.5 ms against 15,000 ms. `chart-dense.spec.ts` also rejected the old symbol’s late poll. |
| `CH-0.external-inert` | Met | 0 grabs and 0 tickets. `order-safety.spec.ts` covered line drag, 800 ms touch hold, popover double click, tag and edge. `position-lines.spec.ts` checks read-only hit behavior. |
| `CH-0.isolation-two-actions` | Met | [Turn 7 direct measurement](READY-isolation-evidence.md) from the canvas marker in `chart-matrix.spec.ts`. 2 presses to isolate #1208 and 1 to restore in both the 14-member and 6-member clusters. Exact filter, scope and leg IDs restored. The keyboard journey also passed. |
| `CH-0.never-widens` | Met | 0 matching historical marks for #9999. `chart-dense.spec.ts` traversed only the 5 mandatory account and external targets. The picker also rejects a stale name after a refused ID lookup. |
| `CH-0.candle-fit` | Met | 0 missing highs or lows in 1,130 endpoint checks, 113 candles per scale across normal, log, percent, indexed and inverted in `chart-matrix.spec.ts`. |
| `CH-0.density-stable` | Met | 0 level changes across 80 browser samples with 7 sources, ±5% around 6 and 14 px/bar from both sides in `chart-matrix.spec.ts`. Started and ended at 8 px/bar and offset 5. The 800 unit samples in `density.spec.ts` also had 0 flips. |
| `CH-0.frame-time` | Met | `chart-dense.spec.ts` measured 18 ms pan p95 in each flag state over 124 frames each against 20 ms. `placement.bench.spec.ts` measured 0.6695 ms p95 for 600 requests and 80 obstacles after 20 warmups over 100 timed solves, limit 3 ms. |
| `CH-0.inspector-latency` | Met | 34 ms p95 across 24 samples on the 14-fill cluster in `chart-dense.spec.ts`, limit 100 ms. |
| `CH-0.no-order-request` | Met | 0 non-GETs outside the four approved list reads during monitored display actions, 0 tickets. `order-safety.spec.ts` passed 4/4. Typed search issued exactly 1 current or 2 legacy list POSTs and numeric #1208 used GET. The watcher includes the 2.3 s post-action wait. |
| `CH-0.a11y` | Met | 1/1 keyboard journey including all 14 IDs, Escape, focus return, isolate and restore. 0 serious or critical findings in 5 axe scans in `a11y.spec.ts` including remote results. |
| `CH-0.visual-baselines` | Met | 0 differing pixels across 5/5 `chart-dense.visual.spec.ts` frames in Linux check mode. Both themes at 1440×900 and 1280×720 plus flag off at 1440 light. All 14 v2 page baselines identical to Linux baseline commit `000c41d7`. |
| `CH-0.migration-lossless` | Met | 0 lost fields in `workspace-state.spec.ts` (24/24) and `workspace-sync.service.spec.ts` (22/22), including all three v2 fit mirrors and v3, v4 and v100 extensions. Earlier smoke test passed 27/27 round trips. |
| `CH-0.flag-off-identical` | Met | `chart-dense.spec.ts` off frame byte-identical to `f4635f24`, 0 different bytes at 2880×1800. SHA-256 `ec82be564b1bace21d372bef712fbd17bcd71871f72d2a3f71be9d2299f05f47`. |
| `CH-0.replay-cut` | Met | 0 future marks, simulated rows or pinned details after rewinding from bar 400 to 399 in `chart-dense.spec.ts`. |

## Turn 7 · Strategy isolation from the marker · `cb7dad99`

- The earlier action count started at the open cluster. The roadmap starts at the marker. The new regression starts counting at the canvas, opens the cluster and clicks **Only this strategy** directly on the #7001 row. Both controls were fully in view before the click. The test also watches for keystrokes and wheel events.
- The default view went from 120 loaded legs to 20 and back to 120, with the same 112 in-view IDs restored. Starting with #1208 and #1209 and backtest filtering disabled gave 40 → 20 → 40, with the same 39 in-view IDs restored. Both journeys took **2 presses to isolate and 1 to restore** against limits of 2 and 2. All five exposure prices were present after both restores. Zero disallowed requests or tickets.
- Wrapped mocked Chromium run `tmp/p0-isolation.log` passed **5/5** in 48.1 s with no retries. `chart-matrix.spec.ts` passed 3/3 including current and legacy paper reads, `chart-dense.spec.ts` 1/1 keyboard journey and `order-safety.spec.ts` 1/1 display actions. One new test and four repeats. Strict targeted TypeScript, ESLint and Git diff checks passed. The private server stopped.
- No app, CSS, mock, fixture or flag changes from `87c85f90`. The 18 assigned P0 exits remain Met on the local fixture. The latest operator note is still `69865a87`. Full sign-off remains pending the separate sustained report and operator gate.

## Turn 8 · P0 evidence check · `ee3dca74`

- Compared the [acceptance record](evidence/p0-acceptance.json) and [isolation handoff](READY-isolation-evidence.md) with the plan and five saved logs. The 18 assigned exits match §6.6. The logs confirm all 36 geometry observations, 60 invariance cases, 1,130 candle endpoints and 80 zoom samples. Both marker journeys took 2 presses to isolate and 1 to restore.
- The application, mock, fixture and both baseline trees still match the tested revisions. The two local flag-off PNGs match byte for byte (1,126,474 bytes each). The recorded timings remain within limits at 18 ms pan p95 in both modes, 0.6695 ms placement p95, 34 ms inspector p95 and 12,902.5 ms to stale.
- This was a check of existing results. No new test runs, application changes or release increment. `chart-readability` remains off. The latest operator note is `69865a87`, with no new P0 fixes or integration hooks assigned. The separate HEAP report and operator gate are still pending.

## C24 · Replay information cut · 26 December · integration base `701f6c1e`

**Done for review** · [C24 handoff and measurements](READY-C24.md). The operator's `chart-readability` flag remains enabled. The shared exclusive cutoff covers linked and comparison bars, Pine and Tester output, events and blackout schedules, hover cards, crosshair values, timelines, inspectors, order flow and assistant facts. Current-only analysis pauses in replay. No application changes to the legacy order path.

- **Vitest 93/93** in `chart-projections.spec.ts` (8 new), `information-cut.spec.ts`, `replay-controller.c23.spec.ts`, `replay-isolation.spec.ts`, `chart-events.spec.ts`, `event-marks-renderer.spec.ts`, `chart-records.spec.ts`, `tester-records.spec.ts`, `trade-timeline.spec.ts` and `chart-linked-charts.spec.ts`. **Components 33/33** in `strategy-tester-panel.component.spec.ts` (21), `replay-panel.component.spec.ts` (6) and `mark-inspector.component.spec.ts` (6).
- **Mocked Chromium 29/29** in `chart-matrix.spec.ts` (16), `chart-dense.spec.ts` (8), `order-safety.spec.ts` (4) and `a11y.spec.ts` (1). At bar 347/400 two different futures gave identical enabled observations, including both legends, releases and assistant context. The disabled path retained the 400-bar comparison history. No forbidden requests or tickets in guarded checks. A simultaneous linked feed and replay start used to persist a viewport change in both modes on the unmodified merge. The new enabled regression passes. The disabled autosave is unchanged.
- **Measurements** · 0 geometry violations across 36 observations, 0 record or Pine changes across 60 cases, 0 missing candle endpoints out of 1,130. Pan p95 18 ms both flags against 20 ms. Inspector p95 36 ms against 100 ms, stale transition 12,863.5 ms against 15,000 ms. Local flag-off SHA-256 still equals `f4635f24`'s reference. Targeted strict Angular compiler and ESLint checks passed. Production build passed, 2.00 MB initial, 20,716 bytes scoped chart page CSS against 28 kB.
- **Blocked for release** · `CH-0.visual-baselines` is **Open** on this merge. Strict Linux `chart-dense.visual.spec.ts` passed 8/10, both 1440×900 light flag-on renders off by 224 footer pixels against the zero-diff bar. Three controls compiled from the unchanged merge produced the same PNG as both final C24 renders. The difference lies entirely in the version footer and matches the pixels before `6765628f`. No baselines, test thresholds or masks changed. Operator review is needed before a correction to the refreshed image. The pre-integration 18/18 table above is historical.
- **In progress** · P1 integration items 2–8 remain. Live editing, HEAP and the link trade-target guard stay with their respective owners. The latest-only economic feed lacks vintages. Replay labels that uncertainty.

## C23 · Replay this trade · 26 December · integration base `99f78c0c`

**Done for review** · [C23 handoff](READY-C23.md). The pinned inspector and Tester list start a local trade replay with original millisecond fills. The main and linked panes each reserve room for the simulation badge, clock, last closed candle, speed and source. Exit restores the live viewport and Tester. The operator's `chart-readability` setting remains on. Both actions and strips are absent with the flag off.

- **Vitest 108/108** in `replay-selection.spec.ts` (4), `replay-controller.c23.spec.ts` (10), `replay-controller.spec.ts` (8), `replay-navigation.spec.ts` (6), `replay-status.spec.ts` (4), `replay-isolation.spec.ts` (1), `chart-projections.spec.ts` (8), `chart-page-sections.spec.ts` (38) and `chart-analysis-page.runs.spec.ts` (29).
- **Components 41/41** in `mark-inspector.component.spec.ts` (7), `strategy-tester-panel.component.spec.ts` (22), `replay-panel.component.spec.ts` (7) and `replay-status.component.spec.ts` (5).
- **Mocked Chromium 33/33** in `chart-matrix.spec.ts` (20), `chart-dense.spec.ts` (8), `order-safety.spec.ts` (4) and `a11y.spec.ts` (1). Both Tester paths started at 326 of 400 bars and crossed the exit at 353. Paper trade 7013 from the 14-entry cluster paused at 392. The final geometry checks require the strips and time axes to fit together. Zero forbidden requests or trading tickets during guarded interactions.
- **Measurements** · Zero geometry errors in 36 observations, zero record or Pine changes in 60 cases and zero missing candle endpoints out of 1,130. Pan p95 18 ms off and 19 ms on against 20 ms. Inspector p95 33 ms against 100 ms. Stale warning 12,884.3 ms against 15,000 ms. Local flag-off PNG still matches `f4635f24`. Targeted Angular compiler and ESLint passed for application and spec files. Production page CSS measured 21,042 bytes against 28 kB.
- **In progress** · P1 items 3–8. Trade replay uses held whole bars to avoid history and Pine POSTs. The UI warns on a missing entry candle. P1-E, HEAP and the link trade-target guard stay with their owners.
- **Blocked for release** · The operator's new baselines cleared C24's footer difference. The strict Linux gate remains open. `chart-dense.visual.spec.ts` passed 14/15 in the final three-pass check. One 1280×720 dark enabled frame differed by 26 pixels on the toolbar against the limit of zero. The 79 raw RGB changes were all ±1 within x 798–986, y 170–184. Finishing compositor work before capture improved repeatability but did not eliminate this issue. All three flag-off comparisons passed. No thresholds or baselines changed.

## INSP · Keyboard inspection and first mismatch · 26 December · integration base `e7e84f39`

**Done for review** · [INSP handoff](READY-INSP.md). With `chart-readability` on, Shift+Enter opens the announced trade or the exact focused cluster row. The Execution jump centres and marks the containing loaded candle at the current zoom. Escape clears the band. Gaps, price-based charts and the exclusive replay boundary cannot select a neighbour. The off path has no shortcut, inspection DOM or viewport change. No rollout change.

- **Vitest 81/81** in `candle-highlight.spec.ts` (3), `chart-display-layer.spec.ts` (6), `chart-keyboard.spec.ts` (12), `decision-reconstruction.spec.ts` (11), `execution-comparison.spec.ts` (8), `trade-inspector-links.spec.ts` (4), `trade-inspector-loader.spec.ts` (6), `trade-inspector-model.spec.ts` (12), `trade-inspector-reads.service.spec.ts` (8), `trade-inspector-subject.spec.ts` (5) and `exit-replay.logic.spec.ts` (6). **Components 16/16** in `mark-inspector.component.spec.ts` (8) and `trade-inspector.component.spec.ts` (8).
- **Mocked Chromium 35/35** in `chart-matrix.spec.ts` (22), `chart-dense.spec.ts` (8), `order-safety.spec.ts` (4) and `a11y.spec.ts` (1). A keyboard-only journey opened 7001 from the preview and 7002 from its row. The fill one minute into H1 candle 376 painted at its UTC open within one pixel of pane centre, with unchanged bar data and spacing. The oldest loaded bar jump also passed. No forbidden requests, tickets or serious or critical axe findings in the three new views.
- **Measurements** · No geometry errors in 36 observations, record or Pine differences in 60 cases, or missing highs or lows in 1,130 endpoints. Pan p95 17 ms off and 18 ms on against 20 ms. Inspector p95 35 ms against 100 ms. External stale transition 12,859.7 ms against 15,000 ms. Strict Angular compilation, targeted ESLint and production build passed. Scoped page CSS measured 21,042 bytes against 28 kB.
- **Visual** · `chart-dense.visual.spec.ts` **15/15** on Linux with zero diffs over three repetitions. Local flag-off PNG matches `f4635f24` byte for byte. This meets the numerical target on this checkout. The operator's `5ef6350f` raster change had not yet merged. Keep the previous intermittent toolbar issue under review on the merged harness. Config, masks, baselines and thresholds unchanged.
- **In progress and blocked** · P1 items 4–8 remain. No INSP implementation blocker. First mismatch navigation stays within loaded time-based bars because fetching history requires a POST. Release and final sign-off remain with the operator. P1-E, HEAP and the link trade-target guard stay with their owners.

## DATA · C26 request sequencing and feed quality · 26 December · integration base `236eddf1`

**Done for review** · [DATA handoff](READY-DATA.md). The enabled main reload and trade book use selection tickets. Late candles, errors and loading cleanup cannot replace the current selection. A scope switch cancels HTTP reads. Timeframe refresh keeps confirmed exposure for the same account and symbol visible. The chip reports live price provenance, reported delay, candle entitlement refusal and active CME mapping when available. The quote axis uses the model's quote rules at the original 250 ms cadence. Replay suppresses live quote age and source. The operator's flag setting and legacy order path are unchanged.

- **Vitest 169/169** in `request-sequencer.spec.ts` (15), `data-quality.spec.ts` (29), `missing-intervals.spec.ts` (14), `candle-feed.spec.ts` (32), `live-tick.spec.ts` (7), `feed-age.spec.ts` (9), `orderflow-feed.spec.ts` (16), `stream-heatmap.spec.ts` (12), `chart-analysis-page.route.spec.ts` (15), `chart-analysis-page.live.spec.ts` (5) and `trade-layers-loader.spec.ts` (15). **Components 16/16** in `data-quality-chip.component.spec.ts`.
- **Mocked Chromium 38/38** across `chart-matrix.spec.ts` (25), `chart-dense.spec.ts` (8), `order-safety.spec.ts` (4) and `a11y.spec.ts` (1) before the additional interval-count check. Both flag states and pending account replacement passed. The old account's refusal left loading active until the new 400-bar answer arrived. No forbidden display requests or tickets. The initial axe scan found 14 low-contrast text nodes at 4.22:1 against 4.5:1. Using scoped secondary text for the row labels and details cleared the unchanged full-page scan, with zero serious or critical findings.
- **Measurements** · No geometry violations in 36 observations, no record or Pine differences across 60 cases and no missing extrema among 1,130 endpoints. Pan p95 17 ms off and 18 ms on against 20 ms. Inspector p95 34 ms against 100 ms. External stale transition 12,871.4 ms against 15,000 ms. Flag-off PNG still matches `f4635f24`.
- **Final regression** · An H1 to M15 switch initially made four position reads. Removing interval tracking from the account effect restored a single refresh of two position and three working-order reads. **15/15** in `chart-matrix.spec.ts` (11) and `order-safety.spec.ts` (4), including all three DATA cases and C23/C24. Final strict Linux `chart-dense.visual.spec.ts` **15/15** with zero differences. Strict Angular compilation, targeted ESLint and production build passed. Scoped chart page CSS measured 21,042 bytes against 28 kB.
- **In progress and blocked** · Items 5–8 remain. No DATA implementation blocker. Delays require explicit source metadata and backfill provenance remains unavailable. The operator's separate raster change is pending merge and needs its own visual recheck. P1-E, HEAP and the trade-target guard stay with their owners. Final sign-off remains with the operator.

## DR · C13 drawings and studies · 26 December 2026

- **Done for review** · [DR handoff](READY-DR.md). Readable charts show projected magnet and Shift snap feedback. Canvas selection keeps visible group members with the clicked drawing primary. The store prunes after successful hydration and merge. Cross-pane moves use each scale and preserve fixed text anchors. Both palette commands open their existing controls. Long script rows expand without changing the values. The legacy path skips the new controls, grouping, recent-tool recording and pane restoration changes.
- **Pane measurement** · Before the fix, the price, MACD and RSI panes went from 265 / 102.5 / 98.5 px to 340 / 28 / 98 px on reload. The library's sequential height setters resized siblings. Restoring the saved proportions together gave 265 / 102 / 99 px before and after reload, theme, zoom, viewport round trip and EURUSD → GBPUSD → EURUSD with equal available space. At 1280×720 the panes measured 128.5 / 49.5 / 48 px. Proportions stayed within 1 px. The displayed and saved order remained MACD, RSI. Device sizes stayed out of the shared layout request.
- **Targeted Vitest 217/217** · `drawing-panes.spec.ts` (16), `drawing-infra.spec.ts` (44), `chart-display-layer.spec.ts` (7), `chart-commands.spec.ts` (60), `chart-palette.spec.ts` (4), `chart-drawing-tools.spec.ts` (7), `chart-undo-controller.spec.ts` (8), `drawing-groups.spec.ts` (7), `snap-feedback.spec.ts` (5), `contextual-options.spec.ts` (4), `tool-search.spec.ts` (10), `undo-list.spec.ts` (4), `undo-history.spec.ts` (6), `workspace-state.spec.ts` (24), `device-sizes.spec.ts` (4), `symbol-memory.spec.ts` (4) and `chart-analysis-page.view.spec.ts` (3).
- **Components 34/34** · `object-tree.component.spec.ts` (6), `chart-legend.component.spec.ts` (3), `chart-drawing-rail.component.spec.ts` (2), `tool-search.component.spec.ts` (9), `undo-list.component.spec.ts` (6), `drawing-toolbar.component.spec.ts` (3), `chart-palette.component.spec.ts` (2) and `snap-indicator.component.spec.ts` (3).
- **Mocked C13 Chromium 4/4** · `chart-matrix.spec.ts` at 1440×900, DPR 2. The first checks found nested favourite buttons, a mismatched legend disclosure name and a mark taking the first click of a trend line. The final checks confirmed the projected high, 45° preview, unchanged bars, Pine and drawing data, both commands, recents, flag off and group selection. An armed gesture stays above editable trade listeners. A reload with one of three lines removed kept the two surviving group members. No drawing writes from selection, forbidden display requests, tickets or serious or critical axe findings. At fractional sizes the reload changed 265 / 102.5 / 98.5 to 264.5 / 103 / 98.5 px, within half a pixel. Strict Angular compilation, scoped formatting, ESLint and Git whitespace checks passed.
- **Final mocked regression 42/42** · `chart-matrix.spec.ts` (29), `chart-dense.spec.ts` (8), `order-safety.spec.ts` (4), `a11y.spec.ts` (1). The first run was 41/42 with one unexpected mocked `trade-signal/list` POST during the flag-off shortcut case. Its origin is unconfirmed. Added chart focus, shell absence and dismissal assertions. Five consecutive guarded repeats passed. The final 42 also assert zero signal lookups throughout that journey. The original non-GET guard and thresholds stand.
- **Measurements** · No geometry errors across 36 observations, all 120 history IDs recoverable across views, no anchor or Pine differences across 60 combinations, no missing endpoints in 1,130 checks. Pan p95 18 ms off and on, inspector p95 34 ms, stale warning 12,862.5 ms. Strict Linux `chart-dense.visual.spec.ts` **15/15** with zero differences after removing the idle snap overlay's full-chart stacking context. Initially the right-hand strip differed by 21–74 raw pixels. Local flag-off PNG matches the `f4635f24` SHA-256. Production passed in 72.538 s, initial 2.00 MB, scoped page CSS 21,127 bytes against 28 kB.
- **In progress and blocked** · Items 6–8 remain. No current DR implementation blocker. Review the earlier isolated request and rerun the strict frames after the operator's separate harness merge. Groups and recent tools stay local to this browser. HEAP, P1-E and the link trade-target guard stay with their owners.

## Next

1. Continue with **item 6, MODES**. Connect `layoutSaved`, `FocusSession`, the immersive shell, layout previews and the editor buffer. Check the previous-version safety copy against the session throttle. Cover off behaviour and the display request guard. See the operator list below.
2. Check strict Linux frames again after the operator's `5ef6350f` harness merge. Preserve the chart-only raster setting and shell footer mask. No `DONE.md` until P1 is complete and the operator authorises it.

## P1 integration (operator, 2026-12-25) — wired, and what is left open

The seven parallel P1 tracks (DATA, DR, INSP, LINK, MODES, PINE, REPLAY) are merged on `chart/p1-int` and wired into the page and host. Everything new is behind `chart-readability`; with the flag off there is no new DOM, request or behaviour. Paths below are under `src/app/features/chart-analysis/`; `page` = `pages/chart-analysis-page/chart-analysis-page.component`. Line numbers are as of the integration merge and will drift.

**Wired:** INSP items 1–5 (popover "Open trade inspector" via `isInspectable`, host `inspectRecord`, `ChartDisplayLayer.record()`, the docked `app-trade-inspector`; go-to-candle now uses `revealMismatch` and host `revealTime`). DATA chip in the legend + page `dataQuality`. DR undo-history toolbar menu, rail search (`toolSearch`), recents on every arming path. MODES picker, layout restore/reset items, `layoutState`/`layoutRemoved` deps, the visible -409 conflict in `workspace-sync.service.ts`, modes pref key synced. REPLAY C23 strip/jumps/bookmarks (`enhanced` input), jump targets, load-back-to, live viewport restored on exit (`ChartHostComponent.visibleRangeMs`). PINE identity panel under Pine Logs, editor and tester bar jumps. LINK active pane, per-panel link chip, crosshair gap captions.

**Decided by the operator:** the LINK trade-target guard (`workspace/linking/trade-target.ts`) goes behind its own flag `chart-link-trade-guard`, default off, as a separate follow-up (not part of this list).

**Open — for Codex or a follow-up agent:**

1. **Implemented above, pending visual review.** REPLAY C24 information cut across every layer (`replay/cut/information-cut.ts`):
   - linked panes: feed each pane `cutBars(replay.cut(), …)` while replay is active — `page.ts` `comparePanels` bars / `workspace/chart-panels.ts`;
   - events: `cutEvents` in `pages/chart-analysis-page/chart-events-state.ts` (class at l.44) before drawing, notes into the hover card; blackout bands with `{after: 'schedule'}`;
   - tooltips and crosshair legend in `chart/chart-host.component.ts` (`cutValue` before printing a value);
   - P0 display: `cutDisplayMarks` in `page.ts` `displayRecords` (l.~1545) / `chartDisplay` (l.~1659); the inspector, the Tester report and the trade timeline through `cutSpans`;
   - AI context: `cutPreamble` / `cutContext` where the assistant and analysis panel build prompts;
   - order flow: optionally `orderFlowReplayClip` (`page.ts` l.~1811) → `replay.cut().until`.
2. **Implemented above, pending visual review.** REPLAY: "Replay this trade" in `display/inspector/mark-inspector.component.ts` and the Strategy Tester trade list → `timeNav.startReplayAtMs(entry)` then `replay.replayTrade(...)`; the replay status strip overlaid on the main and linked panes (`app-replay-status`, host or `page.html` near `<app-replay-panel>` l.~1713).
3. **Implemented above, pending operator review.** INSP: bar highlight on go-to-candle (a host `revealTime(ms)` that also marks the bar); `Shift+Enter` on a focused mark to open the inspector (`pages/chart-analysis-page/chart-keyboard.ts`).
4. **Implemented above, pending operator review.** DATA: request sequencer in the page `reload()` (`page.ts` l.~3467, `if (!current()) return`) and in `pages/chart-analysis-page/trade-layers-loader.ts` (l.317, 349, 383, 574: `seq !== loads.x`); optional liveSourceId / delayedMinutes / notEntitled / cmeLabel inputs to `dataQuality`; optional host `tickFeedAge()` tone from the model (`chart/chart-host.component.ts` l.~1235).
5. **Implemented above, pending operator review.** DR: snapping feedback — `drawings/drawing-controller.ts` `lastSnap` signal set in `toModel` (l.~470) and the Shift angle path (l.~522), host mounts `app-snap-indicator`; group selection on click (l.~541 `selectedId.set` → `selectionFor(...)`); `DrawingGroups.prune` after a symbol's drawings load; palette commands "Search drawing tools" (rail `openToolSearch()`) and "Undo history" in `chart-commands.ts` (`chartCommands`, l.~365); expandable legend values; pane heights and study order across symbol/zoom/resize/theme/reload (P0 check).
6. MODES: `modeStore.layoutSaved(id)` when an unsaved layout gets its id; `FocusSession` (hold saves in the `markDirty` effect, Focus/Return actions); the immersive shell (`workspace/modes/immersive-workspace.ts`: sidebar, admin drawer, rail/dock sizes vs `dock-layout.ts`, identity chips); layout previews on hover (`LayoutPreviewLoader` + `app-layout-preview` in the layout menu); `editorBuffer` dep for fullscreen in `pages/chart-analysis-page/chart-layout-actions.ts` (l.~301). The -14 previous-version copy is usually skipped by the 30-minute 'session' throttle; give it its own reason in `workspace/layout-versions/previous-versions.ts` if it should be a real safety net.
7. PINE: revision-compare pane mount (`app-pine-revision-compare`, a dock tab or the editor's history); plot ↔ series ↔ source — `ScriptRenderer.highlight(seriesKey)` (`scripts/script-renderer.ts` l.125), host output `scriptSeriesPick`, `ScriptAction` kind `outputSource`; repaint → bar (`repaintJump`) from the chip's "Repaints" text.
8. LINK: host clears the linked crosshair in a gap instead of snapping (`chart/chart-host.component.ts` `syncCrosshair`, l.~1908); `rangeCoverage` words after `onChartRange`; drawing sync toggle — `ChartSync.drawings` in `workspace/workspace-state.ts` (l.90), a layout-menu checkbox, `drawingSync` dep, read-only linked drawings in each panel; an active-pane key via `linked.stepActive(±1)`.
