# Chart implementation progress

27 December 2026 · `feat/chart-readability` · starting revision `3734fb12`. Application source, public assets and build inputs at that revision match `f4635f24` by Git diff.

## Done

- Turn 7 verified [strategy isolation from the marker](READY-isolation-evidence.md) in `cb7dad99`. Both starting filters took 2 presses to isolate and 1 to restore. This adds one browser regression to the earlier matrix. The application and flag are unchanged.
- Turn 6 finished [typed strategy search](READY-strategy-search.md) in `87c85f90` and the [local P0 measurements](evidence/p0-acceptance.json). All **18 assigned exits** are Met on the mocked fixture. See the §6.6 table below for the measurements and scope.
- The operator reports the earlier heap fix shipped dark on main `415bb78b`. Revision 3 assigns subsequent sustained work to HEAP. The current checkout covers P0 and leaves the parallel tracks to their owners.

- The operator reports dark1 shipped on main `e59e800e`, release `20261224-171615-e59e800e`, including the matrix and refresh work through `e3724ed9`. The flag remains off. Merge `e2f54782` brought no source changes. The operator reports the script cleanup through `94339e42` shipped with main `415bb78b`, release `20261225-010414-415bb78b`, flag off. Merge `3d2096ca` brought the shared confirm-dialog scroll fix and tests only. The operator saw a one-off five-pixel variation on the Linux light 1440×900 enabled frame and ten clean repeats. Investigate if it recurs. No threshold change.

- Read the console guide, implementation plan, roadmap and research UI kit. Installed the locked dependencies offline through the heavy-job wrapper.
- WS-K defines the mark, placement, obstacle and sparse display contracts. The `chart-readability` flag is off.
- The R0 reader in local commit `9b9d479d` accepts positive integer versions. R0 alone still creates v2 layouts. The branch now opts into v3 only with the flag enabled. Sync retains future fields across page recapture, saves, conflicts, reloads, cache recovery, switching, rename and duplicate. Unload now includes the active revision so a closing tab cannot overwrite a newer layout blindly. With the flag off a newer server save still wins on reopen. Turn 29 adds conflict review for unconfirmed edits with the flag on.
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

## MODES · C09, C10 and C15 · 26 December 2026

- **Implementation** · Item 6 on `7f98c1e1`, gated by `chart-readability`. A successful first save moves the unsaved mode to the assigned ID. A `-14` keeps the opening snapshot, takes an immediate `deleted` copy outside the 30-minute session throttle and makes that copy available under the replacement ID. Hover and keyboard focus share a versioned layout preview GET. Off keeps the legacy layout menu and sidebar, with no preview read or new controls.
- **Display safety** · Modes, layer groups and companion panes stay local through reload. An ordinary layout edit releases the staged mode preference after the layout save succeeds. The picker explains this delay. In fullscreen, the mock initially intercepted two forbidden PUTs after a range echo changed spacing from 8.68 to 8.64 and pane height from 106 to 278 px. The host now suppresses programmatic range callbacks through resize on all affected panes. The focused retest passed 2/2 with no forbidden requests or ticket.
- **Focus and Return** · Pauses layout saves, keeps mode changes temporary and restores the series, visible range, linked pane order and selection, drawing or mark, side pane and scroll. The return point lives in memory. A deliberate symbol change still uses the existing candle and script requests. Return across symbols uses the held bars and Pine results, resumes normal feed updates and refreshes account exposure. It does not issue a catch-up history or script request. A newer incoming layout supersedes the return point.
- **Immersive workspace** · Folds the sidebar into a keyboard-accessible drawer using the existing permission-filtered navigation. The strip names the account, mode and any replay or Focus state. Pointer and keyboard handles resize the tools, watchlist or side pane and bottom dock locally. Exit restores the shell. Fullscreen preserves the Pine draft, including input typed during the transition. Scrollable side panes are keyboard reachable. Data-window values retain the original output with the series colour alongside the text.
- **Targeted Vitest 283/283** · `chart-analysis-page.compare.spec.ts` (4), `chart-analysis-page.editor.spec.ts` (10), `chart-analysis-page.overlays-persist.spec.ts` (3), `chart-analysis-page.route.spec.ts` (15), `chart-analysis-page.split.spec.ts` (8), `chart-analysis-page.view.spec.ts` (3), `chart-display-layer.spec.ts` (7), `chart-layout-actions.spec.ts` (10), `chart-linked-charts.spec.ts` (16), `chart-mode.spec.ts` (12), `chart-overlay-settings.paper.spec.ts` (3), `chart-overlay-settings.spec.ts` (4), `chart-page-sections.spec.ts` (40), `chart-prefs.service.spec.ts` (8), `chart-session-store.spec.ts` (9), `device-sizes.spec.ts` (4), `dock-layout.spec.ts` (3), `focus-session.spec.ts` (3), `immersive-workspace.spec.ts` (6), `layout-conflict.spec.ts` (5), `layout-preview.spec.ts` (5), `layout-reset.spec.ts` (3), `mode-library.spec.ts` (11), `mode-store.service.spec.ts` (7), `previous-versions.spec.ts` (9), `trade-layers-loader.spec.ts` (15), `value-providers.spec.ts` (4), `workspace-state.spec.ts` (24), `workspace-sync.service.spec.ts` (32).
- **Angular components 30/30** · `chart-analysis-page.routing.component.spec.ts` (3), `chart-bottom-bar.component.spec.ts` (11), `chart-drawing-rail.component.spec.ts` (2), `chart-side-pane.component.spec.ts` (1), `layout-conflict.component.spec.ts` (4), `layout-preview.component.spec.ts` (3), `mode-picker.component.spec.ts` (6). The targeted Vitest checks include superseded retries, cache quota failure, pagehide, interrupted reads, in-session price updates, conflict recovery and input during fullscreen changes.
- **Mocked Chromium 45/46** · `chart-matrix.spec.ts` (32/33 including 3/4 MODES), `chart-dense.spec.ts` (8/8), `order-safety.spec.ts` (4/4) and `a11y.spec.ts` (1/1). Off made zero preview reads. On made one for hover and focus combined. Technical → Trading → Strategy and isolating #1208 kept bars, Pine, drawings and chart links unchanged. Refresh retained Strategy, #1208 and the draft. At 1440×650, EURUSD → GBPUSD in Focus → Return restored the original H1 view, selection, scroll and active linked pane. The immersive case completed the functional assertions including ±8 px resizing, drawer Escape and focus restoration, re-entry, fullscreen draft and sidebar restoration. Zero forbidden display requests or transient tickets. Only the watchlist axe findings below failed, in both the drawer and rails scans (`tmp/modes-browser.log`).
- **Dense measurements** · Zero geometry errors over 36 observations, all 120 hidden legs recoverable, no record, price, time or Pine changes over 60 combinations and zero missing endpoints in 1,130 checks. Pan p95 17 ms off and 18 ms on (123 and 124 frames, limit 20 ms), inspector p95 35 ms over 24 samples (limit 100 ms), stale warning 12,865.0 ms (limit 15,000 ms). The local flag-off light PNG matches the `f4635f24` SHA-256 `ec82be564b1bace21d372bef712fbd17bcd71871f72d2a3f71be9d2299f05f47`.
- **Side dock follow-up** · The added grid check first sampled the old chart row before the editor moved. It now waits for the rendered side dock before measuring either. One of two subsequent runs recorded a forbidden mocked layout PUT. A trace showed a resize 31 ms after the click, after the two animation frames of the initial hold. Linked range feedback changed spacing from 8.68 to 8.6060606. The guard now runs both on the gesture and after Angular renders. The test measures exact spacing after six frames in both dock positions as well as checking aligned panes, visible exposure and the original request guard. The corrected linked journey passed **5/5** consecutive repeats with exact bar spacing and no forbidden requests. The final four MODES checks passed **3/4**, with only the two watchlist findings below.
- **Visual investigation** · First strict Linux run of `chart-dense.visual.spec.ts` **14/15**. One 1440×900 light-on comparison reported 5 differing pixels at the Undo toolbar icon. The raw PNGs differed at 51 pixels within x795–928, y170–180 by at most two channel levels. Both repeats matched. In a separate temporary diagnostic adding only the operator's `--disable-partial-raster` switch, the unmasked suite passed **12/15**. All enabled frames matched. Three identical light-off captures each reported 5 pixels (42 raw pixels within x564–811, y212–267 by one channel level). Verification with the operator's complete harness awaits the merge. The final run with the repository configuration passed **15/15** with zero differences. No tracked config, baseline, mask or threshold edits.
- **Build and checks** · Production passed in 52.406 s, initial bundle 1.99 MB, scoped chart page CSS 21,470 bytes in `chunk-CFHuDzjS.js` against 28 kB. The first build exceeded Angular's 16 kB stylesheet warning by 23 bytes. Using a named grid row for the plot and editor removed the warning. Strict Angular compilation, scoped `npm run format`, ESLint and Git whitespace checks passed. Local logs include `tmp/modes-unit2.log`, `tmp/modes-comp.log`, `tmp/modes-focus9.log`, `tmp/modes-side-final.log`, `tmp/modes-linux2.log`, `tmp/modes-raster.log`, `tmp/modes-types4.log` and `tmp/modes-build2.log`. Heavy checks ran serially under `/tmp/lascodia-heavy.sh` using the isolated mocked engine for browser journeys.
- **Initial blocker, resolved in the watchlist follow-up below** · Full-page axe reported two serious findings with the watchlist open. Its column sorting row sits outside the grid and contains buttons directly (`aria-required-parent`, `aria-required-children`). The bar is zero serious or critical findings. Routed to P1-WL in [OPERATOR.md](OPERATOR.md) under exclusive watchlist ownership. No watchlist, HEAP, P1-E, trade-target or rollout edits. The assertion stayed in place. The passing rerun is recorded in [READY-MODES.md](READY-MODES.md).

## PINE · C25 · 26 December 2026

- **Implementation** · Integration item 7 on `72435440`, under the existing `chart-readability` flag. Pine Logs has a Diagnostics tab. A click on a visible plot or a keyboard selection of a legend value links the script key and output key to the source call. Selecting the series again focuses its details row. A transient chart view draws inspection rings. Click detection reuses the Pine painters on a 7×7 sample, leaving their actual data, geometry and styles intact. Trade and drawing interactions keep priority.
- **Run identity and versions** · Source is read-only and independent of the editor draft. The digest covers the exact source held for the run. Effective inputs come from the landed result even while settings are pending. A permission-gated GET reads the stored revision separately. The comparison pane reads versions on demand and cancels pending history on reader changes. No run, restore, migration or save. Missing call sites, source and historical results have explicit explanations. The engine does not attest to the revision that ran. Current stored revisions are labelled separately and withheld during replay.
- **Navigation** · The Repaints button keeps the detector's original UTC open, revalidates the active symbol, timeframe, basis and replay cut, then uses a temporary candle highlight. Editor errors, log bars and Tester rows share that safe jump in the enabled path. Off keeps plain values, the passive repaint badge and legacy navigation.
- **Targeted Vitest 134/134** · `chart-analysis-page.runs.spec.ts` (29), `script-renderer.spec.ts` (34), `script-status.spec.ts` (5), `script-hover.spec.ts` (3), `realtime-truth.spec.ts` (9), `bar-jump.spec.ts` (17), `plot-sources.spec.ts` (8), `source-identity.spec.ts` (12), `revision-compare.spec.ts` (14) and `series-probe.spec.ts` (3). The first ring fixture omitted the colour. Kept an explicit invisible-plot assertion and added a coloured plot with a gap for the exact coordinate checks.
- **Angular components 64/64** · `strategy-tester-panel.component.spec.ts` (22), `script-editor-panel.component.spec.ts` (15), `script-logs-panel.component.spec.ts` (6), `script-chip.component.spec.ts` (4), `chart-legend.component.spec.ts` (3), `chart-studies-strip.component.spec.ts` (1), `source-identity-panel.component.spec.ts` (6) and `revision-compare-pane.component.spec.ts` (7, including cancellation). Flattened the dock's nested CSS after the component runner flagged invalid selectors.
- **Visual 15/15** · All five `chart-dense.visual.spec.ts` baselines matched in three consecutive passes in isolated Linux Chromium. No changes to images, harness, masks or thresholds. The operator’s `5ef6350f` change is still pending here.
- **Mocked Chromium 30/30** · `chart-matrix.spec.ts` (19, including 3/3 PINE), `chart-dense.spec.ts` (6), `order-safety.spec.ts` (4) and `a11y.spec.ts` (1). The flag-on and flag-off plot journeys and separate-pane keyboard journey passed the forbidden-request and ticket guards. Verified a real plot hit, GET-only version selection, UTC repaint highlight, missing compiler locations, unchanged draft, focus return and unchanged bar and Pine snapshots. Four full-page axe scans reported zero serious or critical issues after fixing the empty Logs viewport's role.
- **Measurements** · Zero geometry errors in 36 observations. All 120 legs accounted for. Zero record, price, time or Pine differences in 60 combinations. No missing highs or lows in 1,130 endpoint checks. Dense pan p95 17 ms off and 18 ms on (125 and 123 frames, limit 20 ms). Inspector p95 34 ms over 24 samples (limit 100 ms). The local flag-off SHA-256 matches the `f4635f24` reference at `ec82be564b1bace21d372bef712fbd17bcd71871f72d2a3f71be9d2299f05f47`.
- **Build and static checks** · Production passed in 68.412 s. Initial bundle 1.99 MB. Scoped chart page CSS 21,470 bytes in `chunk-DKSPkoq7.js` against 28 kB. Scoped two-pass `npm run format`, ESLint, strict Angular compilation and Git whitespace checks passed. Local logs include `tmp/pine-unit3.log`, `tmp/pine-comp3.log`, `tmp/pine-browser.log`, `tmp/pine-linux.log`, `tmp/pine-build.log`, `tmp/pine-types3.log` and `tmp/pine-lint-final.log`. Heavy jobs ran serially under `/tmp/lascodia-heavy.sh`. All browser runs used isolated mocked engines.
- **Ready** · [READY-PINE.md](READY-PINE.md) for operator review. No PINE blocker. MODES is still blocked by two serious watchlist ARIA findings with the watchlist open. The header remains unchanged under P1-WL ownership. No edits to rollout, HEAP, order editing, trade-target, watchlist or order flow.

## LINK · C14 · 26 December 2026 · integration base `c684f5c6`

- **Implemented** · With `chart-readability` enabled, a UTC instant outside the target bar clears the linked crosshair. Both main and comparison charts show the active chart, link group, coverage and gap text. F6 and Shift+F6 move focus between charts. The status row (26 px on desktop, 44 px on mobile) sits outside the plot and replay strip. Each price scale stays independent.
- **Drawing sync** · The layout menu checkbox defaults off. Opting in projects compatible main-chart records to same-instrument panes in the same group. Hidden drawings and anchors beyond the replay cut stay out. The target paints the original coordinates without handles or hit targets. Link preferences stage locally by layout revision and travel with the next ordinary layout save. The disabled flag retains the legacy four switches, drawing store path and crosshair snap.
- **Targeted Vitest 226/226** · `chart-page-sections.spec.ts` (40), `chart-linked-charts.spec.ts` (19), `chart-keyboard.spec.ts` (12), `bar-match.spec.ts` (18), `linked-drawings.spec.ts` (10), `pane-chrome.spec.ts` (9), `drawing-panes.spec.ts` (17), `drawing-infra.spec.ts` (44), `workspace-state.spec.ts` (24) and `workspace-sync.service.spec.ts` (33). Covered two independent groups, replay slices, session breaks, copy drag, paste, delete and nudge, versioned layout staging, unload and reopen.
- **LINK browser checks 3/3** · `chart-matrix.spec.ts` (flag off, flag on and mixed H1/M15 at 390×844). The mixed-interval test first caught a stale legend and an overlapping mobile status row. The chart library suppresses synthetic move events, so the follower now updates its own legend and leaves OHLC blank in a gap. Exact preceding time, absent quarter, return to the next bar, both F6 directions, group removal, reload, no future copy, external exposure, two full-page axe scans and the display request and ticket guards passed. Reviewed both local screenshots at 1440×900 and 390×844. Long details scroll horizontally in the reserved row.
- **Mocked regression measurements** · Dense pan p95 18 ms off (126 frames), 18 ms on (124 frames), limit 20 ms. Inspector p95 35 ms over 24 samples, limit 100 ms. All 120 legs accounted for, zero errors in 36 geometry observations, matching records and Pine output across 60 combinations and zero missing highs or lows in 1,130 checks. Flag-off light SHA-256 `ec82be564b1bace21d372bef712fbd17bcd71871f72d2a3f71be9d2299f05f47` matches `f4635f24`.
- **Production** · Passed in 98.723 s. Initial bundle 1.99 MB. Compiled chart page CSS 21,492 bytes in `chunk-BhFvIlDX.js` against 28 kB. Scoped two-pass `npm run format`, ESLint and Git whitespace checks passed.
- **Regression verification** · First mocked run 29/30. C23 replay via the Tester list returned spacing 6.38235 and offset 0 in place of 8 and 5. The fix suppresses range echoes until the live series return and restores matching panel views. The expanded test now checks both viewports. Rerun **30/30** with `chart-matrix.spec.ts` (19), `chart-dense.spec.ts` (6), `order-safety.spec.ts` (4) and `a11y.spec.ts` (1). Production includes the correction. Strict Linux **15/15** across three repeats of the five `chart-dense.visual.spec.ts` frames before the harness merge. Local logs in `tmp/link-nav.log`, `tmp/link-recheck.log`, `tmp/link-linux.log`, `tmp/link-finaltypes.log` and `tmp/link-build.log`.

## MODES · Watchlist follow-up · 26 December 2026

- **Implemented** · The operator reassigned the watchlist at 12:52. The subsequent directive specified the toolbar from `9abe564e`, merged unchanged in `e02da8d5` with the rest of the operator’s console integration. Under `chart-readability`, `d0c87307` gives each data row a flag cell, symbol cell, one cell per chosen column and a removal cell when editable. Section controls use a spanning cell. The action overlay occupies no grid track. The disabled path retains the upstream toolbar and original rows.
- **Verification before the toolbar merge** · 46/46 Vitest in `watchlist-columns.spec.ts` (11), `watchlist.model.spec.ts` (17), `watchlist-view-prefs.spec.ts` (18). Angular 23/23 in `watchlist-panel.c12.component.spec.ts` (17), `watchlist-panel.component.spec.ts` (3) and `chart-analysis-page.routing.component.spec.ts` (3). Mocked `chart-matrix.spec.ts` 8/9, including 4/4 MODES, 3/3 LINK and C23 replay via list. Both immersive scans cleared the original two serious ARIA findings. The extra populated scan caught 3.56:1 market-status contrast against 4.5:1. The enhanced status now uses `--rk-tone-ok` (6.18:1 on white).
- **New coverage** · The populated GET fixture supplies two symbols and two data columns. The full-page axe check precedes assertions for five cells per row, section span, visible sort mark, 26 px toolbar, 30 px rows and Tab order through the second symbol. The upstream rows contain zero grid cells. No rule exclusions. Scoped two-pass format and Git whitespace checks passed.
- **Final permitted job** · `watch-final` completed on `d0c87307`. Angular **23/23** across `watchlist-panel.c12.component.spec.ts` (17), `watchlist-panel.component.spec.ts` (3), `chart-analysis-page.routing.component.spec.ts` (3). Development build passed in 93.549 s. Mocked `chart-matrix.spec.ts` **9/9** covering MODES (4), LINK (3), C23 via list (1) and populated watchlist (1). Both rows measured 30 px with five direct and accessible cells. Tab reached the second symbol in the expected order. Full-page scans returned zero serious or critical findings, with the request and ticket guards intact. Reviewed the 1440×900 screenshot. Local evidence in `tmp/watch-components.log`, `tmp/watch-final-dev.log`, `tmp/watch-recheck.log` and `tmp/watch-recheck/*/watchlist.png`. No further job queued.

## Integration handoff · 26 December 2026

- **Done** · [LINK](READY-LINK.md), [MODES](READY-MODES.md) and [watchlist rows](READY-WATCHLIST-GRID.md) have targeted evidence. [Release candidate](READY-RELEASE.md) `cba05d46bf9ff990d9a27f7e618937c30ed2772e` pushed only to `origin/wip/feat/chart-readability`. [REPORT.md](REPORT.md) records the filters and regression evidence.
- **Merges** · Main advanced while the queued job waited. Merged `origin/main` at `8bf0fcf6` in `09c8afc4`, then `chart/p1-int` at `5ef6350f` in `cba05d46`. Git confirms all of `public/config.json` matches main, including its operator-enabled live editing, link trade guard and ladder flags. The lab code came only from the operator's integration and main, with both lab flags disabled. No independent lab or trading edits. Source, matrix and mock support match tested `d0c87307`. All five visual baselines, footer mask and zero thresholds match the operator's harness. Its partial raster setting is restricted to chart visual runs.
- **In progress** · The integrator owns the single combined build and test gate, including Linux comparisons with the merged harness and order safety with main. Local 15/15 Linux and 21,492-byte production CSS evidence above precedes these merges.
- **Blocked** · No outstanding failure in the assigned checks. Overall completion still requires the combined evidence and operator authorisation. CH-0.sustained belongs to HEAP. Last local record at handoff was +617,716 bytes over 20 minutes, above the unchanged no-monotonic-growth bar.

## Turn 24 · LINK review · 26 December 2026

- **Done in code** · Pushed `1f17861e95a5e79f98dd5516d4aa1c1c1e42de91` only to `origin/wip/feat/chart-readability`. [REPORT.md](REPORT.md) lists the exact filters, risks and source comparisons for the combined run. Per the operator's 22:45 update, `989a2f8f` integrates reviewed `c49afe11` over the initial `685a69c0` merge. The candidate retains the three-page limit and the integrator's “loaded history” wording. The interim revision was never handed off separately.
- **One commit per review item** · `06621a01` refreshes gap captions and OHLC on changed bars under a stationary cursor. `e1139e57` uses the same plotted UTC bars in the host and captions, including empty Renko output. `d7fcef75` labels the main chart as the shortcut target after F6. `0d9e9d1c` adds the explicit **Save layout with links** command and protects pending choices during competing saves, reloads and layout switches. `db32266e` prevents a resized follower from moving the leader. `1f17861e` discards a stale linked range on view restore so a late history response cannot jump back to replay dates.
- **Coverage authored** · 15 new cases relative to `c49afe11`. Default Vitest has 2 in `chart-linked-charts.spec.ts`, 7 in `workspace-sync.service.spec.ts` and 1 in `layout-conflict.spec.ts`. Angular has 3 in `chart-host.component.spec.ts`. Mocked Chromium has 2 in `e2e/chart-matrix.spec.ts`. Extended existing flag, shortcut, paging and Focus checks. Display requests and ticket openings remain guarded through debounce before an intentional layout save. The older-history exception is limited to the explicit scroll window and exact mock read POSTs.
- **Measurements** · Scoped `npm run format` completed for changed source files. Git whitespace checks passed. Configuration matches main `8bf0fcf6` and `c49afe11`. No changes from `c49afe11` in trading, DOM, alerts or trade-target. No new SCSS or global styles. The visual harness and baselines match the previous WIP `24227edb`.
- **In progress and blocked** · Zero local builds and zero runtime cases executed this turn under the owner’s combined-run rule. The earlier 23/23 components, 9/9 mocked matrix, 15/15 visual comparisons and 21,492-byte CSS measurement predate this candidate. Runtime acceptance, the 28 kB budget and order safety await integrated evidence. CH-0.sustained remains with HEAP. The last local record was +617,716 bytes over 20 minutes against the unchanged no-monotonic-growth bar.

## Turn 25 · LINK and layout conflict review · 26 December 2026

- **Done in code** · Pushed `0066d05d9d5a1d99471b4b1f813f2a94c0ca9dab` to `origin/wip/feat/chart-readability`, including all changes from `1f17861e`. The latest operator note still names `c49afe11` as the reviewed history fix. It remains an ancestor.
- **Corrections** · `1df918d6` preserves future layout fields when keeping local links against a newer remote version. `3b32a0f2` protects the latest edit and pauses retries, route flushes and keepalives while a conflict is open. `95fdf8d9` adds focus management to the enabled saved-layout menu. `0066d05d` clears the host's outstanding range when time sync ends or the link context changes. Late bars still extend the series.
- **Coverage authored** · 5 new cases across `workspace-sync.service.spec.ts` (3), `chart-linked-charts.spec.ts` (1) and `chart-host.component.spec.ts` (1). Strengthened existing `chart-matrix.spec.ts` checks for the save command and disabled flag. [REPORT.md](REPORT.md) has exact filters and source comparisons. 20 new cases in all since `c49afe11`.
- **Measurements** · Scoped `npm run format` and Git whitespace checks passed. No configuration, trading, alerts, DOM, trade-target, SCSS, harness or PNG changes from `1f17861e`. The last measured page stylesheet was 21,492 bytes against 28 kB before these changes.
- **In progress and blocked** · No combined results for the follow-ups were supplied. The owner reserved execution for the integrator, so local runtime count is zero. Order safety, accessibility, visuals, migration and the compiled budget await that run. CH-0.sustained belongs to HEAP. The last local measurement was +617,716 bytes over 20 minutes. No fresh READY or DONE sign-off.

## Turn 26 · LINK drafts in layout management · 26 December 2026

- **Done in code** · Pushed `b5929ac47349bbd59becb12a43b4f59720ac6ee4` to `origin/wip/feat/chart-readability`. With `chart-readability` on and links pending, rename checks the layout revision (`b5b675ea`). A competing save opens the conflict chooser and the operator can retry the rename afterwards. Make a copy now creates the new layout from the current snapshot, excluding device sizes, while leaving the original's local draft intact (`b5929ac4`).
- **Coverage authored** · `workspace/workspace-sync.service.spec.ts` adds 5 cases for competing and successful renames, copying future fields and links, an edit during copying and a late response after switching. Strengthened both legacy request assertions. [REPORT.md](REPORT.md) lists the 25 new cases since `c49afe11` by spec and the combined filters.
- **Measurements and blocker** · Two-pass scoped `npm run format` and `git diff --check` passed. Only the service and its spec changed in source. No new runtime cases executed under the owner’s single-run rule. The latest operator note still refers to `c49afe11`. The 21,492-byte page stylesheet measurement against 28 kB and previous safety, migration, axe and visual results predate the follow-ups. CH-0.sustained remains with HEAP. No new READY or DONE evidence.

## Turn 27 · LINK keyboard safety and layout conflicts · 26 December 2026

- **Done in code** · Pushed `1a6201b550421ca4e12a0e7cec8fa93df834f3b0` to `origin/wip/feat/chart-readability`. With `chart-readability` on, `14889237` keeps display controls from moving or deleting a selected drawing behind them. F6 and Shift+F6 still move between charts. `1a6201b5` prevents duplicate Keep both requests, protects both drafts on dismissal and switch, and preserves edits made during the save. Escape closes the dialog and a server copy may still finish.
- **Coverage authored** · 8 new cases across `chart-keyboard.spec.ts` (3), `workspace-sync.service.spec.ts` (4) and `layout-conflict.component.spec.ts` (1). Extended the existing enabled LINK case in `chart-matrix.spec.ts` with real focus, drawing and request checks. [REPORT.md](REPORT.md) has the combined filters for all 33 additions since `c49afe11` and the previous failure paths.
- **Measurements** · Scoped two-pass `npm run format` and `git diff --check` passed. No changes to configuration, trading, SCSS, order paths or visual thresholds. The last compiled page stylesheet measured 21,492 bytes against 28 kB before these changes. The last local CH-0.sustained record was +617,716 bytes over 20 minutes. HEAP owns the outstanding measurement.
- **In progress and blocked** · The operator reserves all runtime checks for one combined run. Zero local runtime cases executed this turn. The latest operator note still concerns `c49afe11`. No newer safety, accessibility, visual, migration or compiled budget results are available here. No new READY or DONE evidence.

## Turn 28 · LINK and layout recovery · 26 December 2026

- **Done in code** · Pushed `32c561a952388d84597e71e8d50f567dd7bed9f6` to `origin/wip/feat/chart-readability`. Under `chart-readability`, `e721fe06` preserves “No link” on the main chart and panes when keeping a local edit. `8c6e3bad` verifies recovery copies before a conflict can replace either version. If the copy fails, the dialog explains why and still offers Keep both. `8b07e699` rejects stale confirmations, stops restore without a copy and requires a second confirmation for reset without one. `32c561a9` records confirmed resets and restores as ordinary edits while keeping display-only staging.
- **Coverage authored** · 12 new cases across `workspace-sync.service.spec.ts` (4), `previous-versions.spec.ts` (2), `chart-layout-actions.spec.ts` (4), `layout-conflict.component.spec.ts` (1) and mocked `chart-matrix.spec.ts` (1). [REPORT.md](REPORT.md) lists all 45 additions since `c49afe11` by spec, the combined filters and the earlier failure paths.
- **Measurements** · Scoped two-pass `npm run format` and `git diff --check` passed. No changes to flags, trading, order paths, styles or thresholds this turn. The last compiled page stylesheet measured 21,492 bytes against the 28 kB budget on an earlier revision. HEAP owns CH-0.sustained. The last local measurement was +617,716 bytes over 20 minutes against the unchanged no-monotonic-growth bar.
- **In progress and blocked** · The operator reserves runtime checks for the integrator. Zero local runtime cases executed this turn. The latest operator update covers `c49afe11` and supplies no results for these follow-ups. Migration, order safety, accessibility, visual and compiled budget evidence remain pending. No new READY or DONE.

## Turn 29 · LINK and unconfirmed layout edits · 26 December 2026

- **Done in code** · Pushed `4b3191ef0eb19d737b1378850495ccf2b3a3f1c8` to `origin/wip/feat/chart-readability`. With `chart-readability` on, `d1e1c043` offers conflict review when reopening an unconfirmed edit against a newer version of the same layout. It recognises a successful save during tab close even when object keys or device sizes differ. `abfb80dd` makes a choice during startup survive a delayed script list. `4b3191ef` stops switches, new layouts, copies and renames while an ordinary edit remains unsaved after a flush. Retry the command once the edit is saved. Display-only link settings still stay with their own layout.
- **Coverage authored** · 12 cases in `workspace-sync.service.spec.ts` and 1 in mocked `e2e/chart-matrix.spec.ts` for a delayed script list and competing link groups. [REPORT.md](REPORT.md) records the 58 cases added since `c49afe11`, the filters and the previous failure paths.
- **Measurements** · Scoped two-pass `npm run format` and `git diff --check` passed. No flag, order path, style or visual threshold changes. The last compiled page stylesheet measured 21,492 bytes against 28 kB on an earlier revision. The last local CH-0.sustained measurement was +617,716 bytes over 20 minutes against the no-monotonic-growth bar. HEAP owns the current measurement.
- **In progress and blocked** · Zero runtime tests or builds run locally under the operator's single-run rule. The latest note and local integration branch still reference `c49afe11`. Recovery requires an available browser cache for the same layout ID. Combined migration, safety, accessibility, visual and budget results are pending. No new READY or DONE evidence.

## Turn 30 · Saved layout safety · 26–27 December 2026

- **Done** · Pushed code `801a9978140753133c8215003abc80ade9db3780` to `origin/wip/feat/chart-readability`. Merged console-3 at `1d8d1d1a` including the resize test fix. Kept its visual config, unmasked dense visual spec, five pictures and “loaded history starts” wording. Updated the shared test double first and fixed the nine 23:55 operator findings in separate commits. [REPORT.md](REPORT.md) lists each commit and reverse result. [READY-layout-safety.md](READY-layout-safety.md) records the increment, flag and risks.
- **Measurements** · 150/150 targeted default Vitest cases passed. `workspace-sync.service.spec.ts` 86, `chart-layout-actions.spec.ts` 20, `previous-versions.spec.ts` 11, `layout-conflict.spec.ts` 6, `layout-reset.spec.ts` 3 and `workspace-state.spec.ts` 24. Final regression specs against pre-fix modules at `4c563b04` failed 20/86 and 6/20 respectively. The 23:58 operator note superseded the cancelled queue attempt. All actual runs used `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` serially. Scoped two-pass formatting and `git diff --check` passed.
- **In progress and blocked** · The operator confirmed `c49afe11` is live. The console-3 combined gate for this WIP is pending. No independent builds, component or browser runs. No changes to flags, order paths or styles. The last local page style result remains 21,492 bytes against 28 kB on an earlier revision. CH-0.sustained was +617,716 bytes over 20 minutes locally against no monotonic growth. HEAP owns the current verdict. P0 and P1 completion evidence is incomplete.

## Turn 31 · Layout saves across navigation · 27 December 2026

- **Done** · Pushed `787a7bbd0d318a385238dd034068b5229ea608e9` to `origin/wip/feat/chart-readability` including the nine fixes at `801a9978`. With `chart-readability` enabled, an old layout’s outstanding request no longer blocks the new layout’s autosave or explicit link save. A quick route return keeps the pending save or its confirmation. A newer competing draft still goes to review. See [READY-layout-navigation.md](READY-layout-navigation.md).
- **Measurements** · 150/150 targeted unit cases passed in separate runs under the 23:58 operator note. `workspace-sync.service.spec.ts` 92/92, `chart-keyboard.spec.ts` 35/35 and `chart-linked-charts.spec.ts` 23/23. Running the final workspace spec against the service at `801a9978` reproduced five failures with 87 passes. [REPORT.md](REPORT.md) records both reply orders and the missing writes. Scoped two-pass formatting and `git diff --check` passed.
- **In progress and blocked** · No combined results or newer assignments in the operator notes. No changes to configuration, styles, order paths or visual baselines. Production compilation, mocked browser safety, accessibility and Linux comparisons remain with the integrator. The earlier page style measurement was 21,492 bytes against 28 kB. The last local CH-0.sustained result was +617,716 bytes over 20 minutes against no monotonic growth. HEAP owns the current verdict.

## Turn 32 · Layout recovery and concurrent edits · 27 December 2026

- **Done** · The operator reviewed through `787a7bbd`. Pushed code `10b7d10dfb578633cda61881f4dd9e5334f64ee1` to `origin/wip/feat/chart-readability`. Confirmed deletion retires the matching offline draft. The 00:25 follow-ups A–G have separate commits for history limits, replacement and deletion, name prompts, overlapping rename and edit, typing during switches, activation-only revisions and browser coverage. See [READY-layout-recovery.md](READY-layout-recovery.md) and [REPORT.md](REPORT.md#checks-for-the-current-candidate).
- **Measurements** · 197/197 targeted default Vitest cases passed, one file per direct run under the 23:58 instruction. `workspace-sync.service.spec.ts` 119/119, `chart-layout-actions.spec.ts` 25/25, `previous-versions.spec.ts` 13/13 and `chart-page-sections.spec.ts` 40/40. The final workspace spec against the service from `787a7bbd` failed 20 and passed 99. The original deletion failure created one extra copy. The offline reopen now makes zero create or update calls. Scoped two-pass formatting and `git diff --check` passed.
- **In progress and blocked** · Two new mouse and keyboard cases in `e2e/chart-matrix.spec.ts` await the combined run. No local build, browser or visual job under the operator’s instruction. The earlier page style measurement was 21,492 bytes against 28 kB, before this revision’s recovery rows and phone wrapping. No new budget measurement. Last local CH-0.sustained was +617,716 bytes over 20 minutes against no monotonic growth. HEAP owns the current verdict. All 18 assigned P0 exits retain their earlier evidence. Overall P0 and P1 verification remains open.

## Turn 33 · Drafts before the first save completes · 27 December 2026

- **Done** · Pushed `e2bd7e28dd4df85292fbc4836ffcfa5c8a7791ff` to `origin/wip/feat/chart-readability`. Behind `chart-readability`, `89221607` keeps an offline draft separate from a different active layout on reload. An exact name and shared-state match retains browser sizes. `e2bd7e28` resumes the first save on a quick route return and sends any subsequent typing to its newly assigned ID. See [READY-first-layout.md](READY-first-layout.md) and [REPORT.md](REPORT.md#first-layout-checks).
- **Measurements** · 168/168 targeted unit cases passed, one file per direct run under the 23:58 rule. `workspace-sync.service.spec.ts` 125/125 and `layout-safety.spec.ts` 43/43 from integration commit `49453109` in a temporary copy with cleanup through `appStorage`. The earlier 18/18 on `94f72c82` are included in the expanded file. The final workspace spec reproduced 5 failures and 120 passes on the service from `10b7d10d`. Display change and focus on the recovered draft caused zero writes over six seconds. The empty-list route return now creates one layout instead of two. Scoped two-pass formatting and `git diff --check` passed.
- **In progress and blocked** · The 00:25 review remains the latest operator assignment. The combined build, mocked browser and visual evidence are pending with the integrator. No independent run is authorised. No new styles. The last page measurement of 21,492 bytes against 28 kB predates the recovery menu changes. The last local CH-0.sustained result was +617,716 bytes over 20 minutes against no monotonic growth. HEAP owns the current verdict. Overall P0 and P1 verification is open.

## Turn 34 · C11 chart shortcut help and text entry · 27 December 2026

- **Done** · No new routed failures in the operator notes. Pushed `fc6b7ab3c4377b25794d2d6029d0e0135a364bf2` to `origin/wip/feat/chart-readability`. Behind `chart-readability`, `c6cebc9f` adds a searchable keyboard reference inside the chart palette. It uses the available command choices and Alt mappings, explains main-chart targeting and keeps the command selection. `e4cab3c4` prevents Ctrl/Cmd+Shift+K opening global search while typing in the chart. `fc6b7ab3` adds Chart commands and Undo history under More and prevents menu keystrokes reaching selected drawings. See [READY-C11-shortcuts.md](READY-C11-shortcuts.md) and [REPORT.md](REPORT.md#c11-shortcut-checks).
- **Measurements** · 107/107 default Vitest cases passed, one file per direct run under the 23:58 instruction. `chart-shortcuts.spec.ts` 3, `chart-palette.spec.ts` 4, `chart-keyboard.spec.ts` 40 and `chart-commands.spec.ts` 60. The final keyboard spec on the previous implementation at `36be1a63` failed 4 and passed 36. Delete on More reached the selected drawing. Four text targets per modifier leaked the shortcut to the document. Now zero do, and plain Ctrl/Cmd+K still bubbles. Both Angular templates parsed with zero errors. Scoped two-pass formatting and `git diff --check` passed.
- **In progress and blocked** · Three new component cases, one new mocked 390 px browser case and both extended C13 flag cases await the operator’s combined run. The palette’s inline styles total 3,374 source bytes. No page stylesheet change here. The previous page result of 21,492 compiled bytes against 28 kB predates the layout menu work. Current production budgets, accessibility, order safety and visual comparisons remain unverified on this candidate. The last local CH-0.sustained result was +617,716 bytes over 20 minutes against no monotonic growth. HEAP owns that verdict.

## Turn 35 · C11 toolbar controls and interval shortcuts · 27 December 2026

- **Done** · Pushed `24a6959ed36d033a9b21098e38f30c5e8a91bc5a` to `origin/wip/feat/chart-readability`. Behind `chart-readability`, `a3af0c31` protects keyboard input on the toolbar, `6586f51d` names folded buttons and exposes picker states, `52a7f3f9` fits favourite intervals in the remaining width, `98446f37` groups commands in their existing order and `24a6959e` underlines the current favourite in both themes. No order or alert handler, rollout flag, page stylesheet or baseline changed. See [READY-C11-toolbar.md](READY-C11-toolbar.md) and [REPORT.md](REPORT.md#c11-toolbar-checks).
- **Measurements** · 61/61 default Vitest cases passed, one file at a time under the 23:58 instruction. `chart-keyboard.spec.ts` 42, `chart-toolbar.template.spec.ts` 7, `chart-interval-shortcuts.directive.spec.ts` 2, `chart-overlays-menu.template.spec.ts` 2 and `chart-analysis-page.split.spec.ts` 8. On `d5deaae5` the keyboard spec failed 2 and passed 40. The final seven template tests all failed against that revision’s HTML. The old row required at least 612 px for 18 favourites. The new row passed at and just below all 18 thresholds, with focus and observer cleanup checked. Calculated text contrast is 17.90:1 on light and 13.84:1 on dark. Both Angular templates parsed with zero errors. Scoped two-pass formatting and `git diff --check` passed.
- **In progress and blocked** · The 00:25 operator review is still the latest assignment. The integrator owns the combined gate. Two new mocked C11 cases await that run, covering flag off and on, the exact 1180/1179 and 910/909 px transitions, 1540 and 768 px widths, menu accessibility, focus, clipping, exposure, requests and bar/Pine identity. Zero serious or critical axe findings, zero visual differences, order safety and production budgets remain to be verified. The previous 21,492 compiled page bytes against 28 kB predate the recovery menu changes. The last local CH-0.sustained measurement was +617,716 bytes over 20 minutes against no monotonic growth. HEAP owns the current verdict. No DONE.md.

## Turn 36 · C11 and C37 toolbar focus and phone pickers · 27 December 2026

- **Done** · Pushed `6e4f8573b895eef5b1b72efb0a9513fc36364824` to `origin/wip/feat/chart-readability`. Behind `chart-readability`, `5a7c88a3` follows nine toolbar actions through More and closes a hidden menu. `d321744b` fits the interval, price style, indicator templates and split-layout pickers below wrapped toolbar rows. `5057f13f` restores lost focus to a visible button if the toolbar folds or unfolds during a dialog. `84c725c5` anchors Chart overlays to the same bar. `6e4f8573` keeps strategy search, its return button and density controls in view inside that menu. No rollout flag, order or alert handler, stylesheet or baseline changed. See [READY-C11-responsive.md](READY-C11-responsive.md) and [REPORT.md](REPORT.md#c11-responsive-checks).
- **Measurements** · 86/86 targeted default Vitest cases passed, one file per direct run under the 23:58 instruction. `chart-toolbar-focus.directive.spec.ts` 9, `chart-toolbar-return.directive.spec.ts` 7, `chart-overlay-menu-focus.directive.spec.ts` 4, `chart-toolbar.template.spec.ts` 10, `chart-overlays-menu.template.spec.ts` 4, `chart-keyboard.spec.ts` 42, `chart-interval-shortcuts.directive.spec.ts` 2 and `chart-undo-controller.spec.ts` 8. Against the two templates from `b452b0f4`, the final toolbar spec failed 3 and passed 7. Simulated nested focus scrolled the menu by 80 px and the page by 0 px. Both Angular templates parsed with zero errors. Scoped two-pass formatting and `git diff --check` passed.
- **In progress and blocked** · The 00:25 operator review remains the latest assignment. The integrator owns the combined gate, including the new component case, the 910/909 px transitions and the five phone popups at 390 px with nested focus at heights 844 and 700. Browser exposure, zero unapproved requests or tickets, bar and Pine identity, zero serious or critical axe findings and strict visual comparisons await that run. Page SCSS source is unchanged at 28,445 bytes. The last compiled page measurement of 21,492 bytes against 28 kB predates the recovery menu changes. The last local CH-0.sustained result was +617,716 bytes over 20 minutes against no monotonic growth. HEAP owns the current verdict. Overall P0 and P1 verification remains open.

## Turn 37 · C37 touch inspection and exposure refresh · 27 December 2026

- **Done** · Pushed `0982bd024bef2a8517c3399081995323dab15463` to `origin/wip/feat/chart-readability`. Behind `chart-readability`, `ffc4425b` cancels a mark or fit-chip tap once a drag exceeds 5 px. `8d058701` keeps secondary touches out of editable listeners while preserving native chart pinch events. `f3810aa3` makes details, pagination and Close reachable in short panes. `b2e46013` contains touch movement and cancellation inside the inspector. `e9356171` adds four mocked touch cases. `025e42c6` refreshes held and pinned lines by ID. `0982bd02` rejects obsolete fit chips. Existing primary editable-line handlers, flags, alert and order code, page styles and snapshots are unchanged. See [READY-C37-touch.md](READY-C37-touch.md) and [REPORT.md](REPORT.md#c37-touch-checks).
- **Measurements** · 50/50 default Vitest cases passed with one direct run per file under the 23:58 rule, excluding repeats. `chart-display-layer.spec.ts` 19, `inspector-model.spec.ts` 10, `placement.spec.ts` 7, `display-frame.spec.ts` 6, `edge-indicators-primitive.spec.ts` 5 and `overlay-hits.spec.ts` 3. The final display-layer spec failed 12 and passed 7 against `4748ab76`. Simulated drags caused zero pins or fit activations. A refreshed external hold showed 0.07 lots after 0.15. The two short-pane cases now fit 248×110 and 160×144 with zero candle or tag overlap. Static checks found 13/13 inspector event bindings, zero syntax errors across eight TypeScript files and zero Angular template parse errors. Scoped formatting and `git diff --check` passed.
- **In progress and blocked** · The latest operator note is still the 00:25 review. The integrator owns the combined gate. The 11 inspector component cases, four mocked touch cases at 390×700 and 768×1024, the order-safety and geometry suites, zero serious or critical axe findings and exact visuals await that run. Real touch capture, no ticket or unapproved requests, flag-off behavior and browser performance remain unverified here. The inspector has 1,915 bytes of inline style source. The last compiled page result of 21,492 bytes against the 28 kB budget predates the recovery menu. The last local CH-0.sustained result was +617,716 bytes over 20 minutes against no monotonic growth. HEAP owns the current verdict. Overall P0 and P1 verification remains open.

## Turn 38 · C39 inspector refresh and data isolation · 27 December 2026

- **Done** · Pushed `2975c555155b3936613ed9ea865ebc3941677f74` to `origin/wip/feat/chart-readability`. Behind `chart-readability`, `9a72b967` refreshes pinned history and its live region. `9b83ffa7` and `97323529` cancel stale previews and keep withdrawn read-only pixels out of editable handlers. `cb4d3bc2` and `2975c555` expire Tester selections and both panes’ hit regions on run changes. `6b3671a6` guards row actions. `f2ac5c98` clears the full dock and Tester detail across scope and permission changes. `48c108eb` and `f2ac5c98` add two mocked browser journeys. No trading, alert, flag configuration, global style, snapshot or engine edits. See [READY-C39-inspector.md](READY-C39-inspector.md) and [REPORT.md](REPORT.md#c39-inspector-checks).
- **Measurements** · 115/115 default Vitest cases passed, one direct invocation per file under the operator's 23:58 rule, excluding repeats. `chart-display-layer.spec.ts` 37, `inspector-model.spec.ts` 10, `tester-records.spec.ts` 2, `trade-inspector-selection.spec.ts` 8, `trade-inspector-subject.spec.ts` 5, `trade-inspector-loader.spec.ts` 6, `overlay-hits.spec.ts` 3, `chart-projections.spec.ts` 8, `script-renderer.spec.ts` 36. Against `b69982c8` the final display-layer spec passed the original 19 and failed all 18 new cases, including two missing-method failures. Corrected history showed 0.73 lots in place of 0.01 without moving focus. Withdrawn pixels leaked zero events in the two capture cases, down from two and three. A Tester exit exactly at the cut was unavailable. Pine data stayed byte-identical in the projection and renderer fixtures. Fourteen TypeScript files and two Angular templates parsed without syntax errors. Scoped formatting and whitespace checks passed.
- **In progress and blocked** · No new assignment since the operator’s 00:25 note. The combined gate belongs to the integrator. The 13 mark-inspector component cases and two C39 mocked browser cases are written and unrun here. Real focus and gesture delivery, account and external visibility, zero tickets or unapproved requests, flag-off behavior, zero serious or critical axe findings, exact visuals and current performance remain pending. No page styles changed. The last compiled page result of 21,492 bytes against the 28 kB limit predates the recovery menu. The last local CH-0.sustained result was +617,716 bytes over 20 minutes against no monotonic growth. HEAP owns the current verdict. Overall P0 and P1 verification remains open.

## Turn 39 · C39 exposure refresh and access changes · 27 December 2026

- **Done** · Pushed `50f35c5468c78d6ccbb97d2ed779e05cc318a242` to `origin/wip/feat/chart-readability`. Under `chart-readability`, `84312bb1` counts each reliable account and ticket pair once. `69bde247` and `55a9ac4c` isolate scoped account answers and retain the newer observation per account. `664109a1` refreshes the feed and book once after reconnect. `87d289be`, `2a6640d9` and `c9819108` withdraw private rows before reload and on access denials. `6daf06ec` prevents false zero counts on stale data. `50f35c54` keeps the authorised book through a paper permission change. `5a7ce946` adds the mocked pinned-ticket case. Live order handlers, alerts, flag configuration, styles, baselines and engine are unchanged. See [READY-C39-exposure.md](READY-C39-exposure.md) and [REPORT.md](REPORT.md#c39-exposure-checks).
- **Measurements** · 144/144 default Vitest cases passed, one direct invocation per file under the 23:58 rule, excluding repeats. `exposure-model.spec.ts` 12, `external-exposure.service.spec.ts` 12, `trade-layers-loader.spec.ts` 28, `chart-analysis-page.live.spec.ts` 7, `chart-catch-up.spec.ts` 7, `trade-layer.spec.ts` 16, `inspector-model.spec.ts` 10, `chart-display-layer.spec.ts` 37 and `request-sequencer.spec.ts` 15. Against each original `ce5b8b55` implementation, 6 model, 10 feed and 12 loader cases failed. The two-account fixture counted 2 on EURUSD and 2 elsewhere with 4 repeats skipped. An older empty page left one 1.14849 line and its five-second-old observation visible as stale. Four stale or invalid empty cases gave zero false flat readings. Hidden for 45 simulated seconds produced zero account calls, then one on return. All 11 TypeScript files parsed. Scoped formatting and whitespace checks passed.
- **In progress and blocked** · The latest operator note remains 00:25. The integrator owns the combined gate. Five exposure component cases and the new mocked browser scenario await that run. The earlier CH-0.external-counted result was 2/2, zero false empty states and 12,902.5 ms against 15,000 ms. CH-0.external-inert recorded zero grabs and zero tickets. These need reconfirmation on this candidate, along with request safety, both flag states, zero serious or critical axe findings, exact visuals and performance. The last compiled page result of 21,492 bytes against 28 kB predates the recovery menu. No style changes this turn. The last local CH-0.sustained result was +617,716 bytes over 20 minutes against no monotonic growth. HEAP owns the current verdict. Overall P0 and P1 verification remains open.

## Turn 40 · C39 duplicate fills and historical links · 27 December 2026

- **Done** · Pushed `8380f62dbfe62d3858ef82ed6c9c3f66969efc59` to `origin/wip/feat/chart-readability`. Behind `chart-readability`, `8fb6b42f` and `3b19b1d2` reconcile overlapping paper executions and preserve corrections on Show all. `a6bf0123` replaces closed legs together and distinguishes accounts. `73b55f2a`, `0963e1d7`, `5e82d149`, `fa524cec` and `93623774` check returned IDs, the historical instant, session, selected row and current permission before following links. `2c86a28c`, `297f587b` and `8380f62d` scope timeline fills and withhold ambiguous comparisons. `79e8fc51` adds the guarded browser journey. No live order, alert, flag configuration, style, baseline, HEAP or engine edits. See [READY-C39-fills.md](READY-C39-fills.md) and [REPORT.md](REPORT.md#c39-fill-and-link-checks).
- **Measurements** · 211/211 default unit cases passed, one direct invocation per file under the 23:58 rule, excluding repeats. `trade-layers-loader.spec.ts` 33, `chart-trade-timeline.spec.ts` 7, `chart-records.spec.ts` 7, `trade-inspector-links.spec.ts` 6, `inspector-link-guard.spec.ts` 7, `trade-inspector-loader.spec.ts` 14, `trade-inspector-selection.spec.ts` 11, `trade-inspector-reads.service.spec.ts` 11, `trade-inspector-subject.spec.ts` 5, `trade-inspector-model.spec.ts` 12, `execution-comparison.spec.ts` 8, `decision-reconstruction.spec.ts` 11, `strategy-filter.spec.ts` 4, `inspector-model.spec.ts` 10, `clusters.spec.ts` 4, `chart-display-layer.spec.ts` 37, `chart-projections.spec.ts` 8, `trade-layer.spec.ts` 16. Against seven original implementations 28 assertions failed. The separate unguarded anchor harness failed six cases. The corrected fixture retained three of three observable legs, the reported entry time and 0.73 lots. Two accounts with equal position IDs retained four of four legs. The 300-row cap stayed visible with 299 distinct paper IDs. The reused timeline ID case retained five of five marks with no ambiguous comparison. Stale activations forwarded zero events to the navigation listener. Scoped formatting, syntax parsing of 24 TypeScript files and two Angular templates and whitespace checks passed.
- **In progress and blocked** · No new assignment since the operator’s 00:25 note. The integrator owns the combined gate. The nine trade-inspector component cases and four C39 mocked journeys await that run. Current browser evidence is pending for 100% historical recovery, zero anchor or Pine differences, zero tickets and unapproved requests, both flags, ≤100 ms p95 inspector latency, zero serious or critical axe findings and exact visuals. No style changes. The last compiled page measurement of 21,492 bytes against 28 kB predates the recovery menu. The last local CH-0.sustained result was +617,716 bytes over 20 minutes against no monotonic growth. HEAP owns the current verdict. Overall P0 and P1 verification remains open.

## Turn 41 · C39 export isolation and C40 preview · 27 December 2026

- **Done** · Pushed `f774d3ffaf02297b0afdfc539a92b0c0dc26b468` to `origin/wip/feat/chart-readability`. Under `chart-readability`, `f04e7bcd` routes PNG, copy and CSV through review. `c3590cb9`, `1134e04c` and `30c6ad81` select only current painted fills and visible plot values, preserve UTC instants and raw numbers, redact private fields and protect CSV text. `e0126705`, `fe4679db` and `2b12a5a9` check the reader that loaded the candles, current scope, replay cut and replacements through the final file or clipboard operation. `17b2f5e5` and `f774d3ff` cover the mocked journeys and route harness. Enabled PNG uses a separate price plot and up to 12 visible fills with the total shown. CSV can include all eligible painted legs and explicitly selected raw Pine values. The flag-off path remains direct. No P1-E, HEAP, P2, engine, baseline, global style or flag edits. See [READY-C40-exports.md](READY-C40-exports.md) and [REPORT.md](REPORT.md#c40-export-checks).
- **Measurements** · 297/297 targeted default unit cases passed, one file per 23:58 invocation, excluding repeats. `chart-layout-actions.spec.ts` 30, `export-access.spec.ts` 14, `export-data.spec.ts` 18, `export-plots.spec.ts` 4, `export-review.spec.ts` 29, `chart-display-layer.spec.ts` 38, `snapshot.spec.ts` 6, `plotted-bars.spec.ts` 10, `chart-session-store.spec.ts` 9, `chart-keyboard.spec.ts` 42, `chart-commands.spec.ts` 60, `information-cut.spec.ts` 21, `chart-analysis-page.route.spec.ts` 16. Four regressions failed on the original action boundary. In separate reverse runs, 6 failed without spreadsheet protection, 18 without review checks, 1 on all records, 1 with data-window visibility alone, 12 without access checks and 2 before binding the Pine result. Fixed one incomplete page fixture and kept its assertions. The dense harness admitted 14/14 painted entries and zero stale marks. Replacing later observations gave identical CSV in all three replay bases. Stale confirmations produced zero writes. Scoped formatting, 18 TypeScript and three Angular template syntax checks and whitespace checks passed.
- **In progress and blocked** · No operator assignment since 00:25. The integrator owns the combined build, component, browser, visual and performance gates. Four new mocked C40 journeys are written and unrun. File and clipboard byte equality in Chromium, keyboard and 390 px behavior, zero serious or critical axe findings, zero changed price, time and Pine hashes, zero tickets and unapproved requests, both flags and exact visuals await that run. The new preview style initializer is 2,258 source bytes. Page SCSS is unchanged. Its last compiled size of 21,492 bytes against 28 kB predates the recovery menu. The last local sustained measurement was +617,716 bytes in 20 minutes against no monotonic growth. HEAP owns the current verdict. Overall P0 and P1 verification remains open.

## Turn 42 · C39 candle recovery and refused exports · 27 December 2026

- **Done** · Pushed `9dd1f480d67f126e9bf6dd7d0041c9713a28ed3c` to `origin/wip/feat/chart-readability`. Behind `chart-readability`, `e124de9f` isolates history and its busy state. `63b71178`, `0569315b` and `9dd1f480` replace interrupted live reads, guard the shared calendar and cache before effects flush and retire pre-gap session closes. `3606216a` blocks export after an access refusal, including a Focus return. `fb5614d8` and `b48482f0` guard late ticks, wicks and the closed-minute fold. `b1516ce4` adds the mocked refusal journey. No flag, P1-E, alert, HEAP, P2, style, engine or baseline edits. See [READY-C39-candles.md](READY-C39-candles.md) and [REPORT.md](REPORT.md#c39-candle-recovery-checks).
- **Measurements** · 303/303 targeted default unit cases passed in 19 files, separately under the 23:58 rule, excluding repeats. `chart-candle-recovery.spec.ts` 42, `chart-analysis-page.history.spec.ts` 4, `chart-session-store.spec.ts` 9, `chart-analysis-page.route.spec.ts` 24, `chart-analysis-page.live.spec.ts` 11, `chart-analysis-page.quote-age.spec.ts` 4, `chart-catch-up.spec.ts` 8, `candle-feed.spec.ts` 49, `aggregate.spec.ts` 10, `forming-bar.spec.ts` 15, `fx-golden.spec.ts` 7, `session-bars.spec.ts` 32, `live-tick.spec.ts` 7, `live-tick.wick.spec.ts` 7, `feed-age.spec.ts` 9, `request-sequencer.spec.ts` 15, `synthetic.spec.ts` 7, `export-access.spec.ts` 14, `export-review.spec.ts` 29. Before the respective fixes, 9 history, 20 interruption, 9 refusal, 9 tick, 9 minute, 4 cache and 1 session-close cases failed across the evolving harnesses. Current tests keep the replay anchor and exact recovered OHLCV, count identical minutes once and reject older scope replies and stale export readers. Scoped formatting, syntax parsing of 13 TypeScript files and whitespace checks passed.
- **In progress and blocked** · No new assignment since 00:25. The integrator owns type, build, component, isolated browser, accessibility, visual and performance verification. One new mocked history-refusal case awaits that gate. Both flags, 100% historical recovery, zero changed display anchors or Pine hashes, zero unapproved requests or tickets, zero serious or critical axe findings and exact visuals remain to verify together. The existing 5,000-row M1 limit remains. Page SCSS is unchanged. The last compiled 21,492 bytes against 28 kB predates the recovery menu. The last local sustained result was +617,716 bytes over 20 minutes against no monotonic growth. HEAP owns the current verdict. Overall P0 and P1 verification remains open.

## Turn 43 · operator review, long gaps and cached legs · 27 December 2026

- **Done** · Pushed `31773a14f3d28b2c65a2f2f5f920c39ad836083e` to `origin/wip/feat/chart-readability`. On receipt of the 04:23 review, paused the cache work and delivered `f9b4c133` for per-leg print ordering and `116fcfc7` for pending export paints. Handed over both fixes and reverse proof in `b7522ab4`. See [READY-C39-C40-review.md](READY-C39-C40-review.md). C39 now pages M1 across long interruptions (`60ca2f62`), advances only confirmed closed buckets (`665c6127`) and restores the held session on Focus return (`bbeed31d`). `9347c2f9`, `e2a9fbc0` and `31773a14` isolate cached and live legs across reader changes and attach each seed to the accepted result. See [READY-C39-long-gaps.md](READY-C39-long-gaps.md) and [REPORT.md](REPORT.md#long-interruption-checks). Behind `chart-readability`. No flag, keyboard, P1-E, alert, HEAP, P2, engine, style or picture edits.
- **Tests** · 377/377 targeted default unit cases passed across 20 files, excluding repeats. Each ran separately under the 23:58 instruction. `export-access.spec.ts` 14, `export-data.spec.ts` 18, `export-plots.spec.ts` 4, `export-review.spec.ts` 34, `synthetic.spec.ts` 7, `aggregate.spec.ts` 10, `bar-cache.spec.ts` 3, `candle-feed.spec.ts` 49, `candle-reader.spec.ts` 15, `candle-recovery-pages.spec.ts` 16, `forming-bar.spec.ts` 15, `fx-golden.spec.ts` 7, `chart-display-layer.spec.ts` 41, `chart-analysis-page.history.spec.ts` 4, `chart-analysis-page.live.spec.ts` 19, `chart-analysis-page.quote-age.spec.ts` 4, `chart-analysis-page.route.spec.ts` 26, `chart-candle-recovery.spec.ts` 52, `chart-layout-actions.spec.ts` 30, `chart-session-store.spec.ts` 9. Scoped formatting, syntax parsing of 15 TypeScript files and two Angular templates and whitespace checks passed.
- **Measurements** · Before the operator fixes, 2/14 live, 3/41 layer and 5/34 review cases failed. A at now−100 and B at now−300 now produce 2 at now−100. With the real layer, 14 identical paper fills kept the reviewed CSV, zero writes occurred pending paint, and changed or empty fills expired it. Exact M1 recovery for 4,998, 4,999, 5,000, 5,001 and 10,001 rows took 1, 1, 1, 2 and 3 reads respectively. The 5,303-minute weekend returned all four in-range rows in one read. H1, M30, M1, venue early close, held Focus state, cancellation, refusal, A → B → A and the unchanged disabled path have unit evidence. A concurrent historical build no longer changes the first live ratio from 3 to 1.5.
- **In progress and blocked** · The integrator owns type, build, component, isolated browser, accessibility, visual and performance evidence, including both flags, 100% history recovery, unchanged price and time anchors and Pine hashes under display changes, no unapproved requests or tickets, visible exposure, zero serious or critical axe findings and exact visuals. Page SCSS is unchanged. The last compiled 21,492 bytes against 28 kB predates the recovery menu. HEAP owns the current verdict after the earlier +617,716 bytes over 20 minutes against no monotonic growth. Interrupted synthetic background recovery still needs verification. Overall P0 and P1 remain open.

## Turn 44 · C39 interrupted spreads and ratios · 27 December 2026

- **Done** · Pushed `6318aebd3e75b428133d6f6f76f5b0183705dad8` to `origin/wip/feat/chart-readability`. Behind `chart-readability`, `e48f96b3` and `d21c5af9` recover the two instruments on session and stored grids. `675e3526` separates venue calendars. `edbb9f2d` checks coverage per leg across Focus. `49e63347` rejoins live prints with corrected closes. `3ca15c54` removes invalid ratio periods. `6318aebd` preserves refusals on shared lookups and rejects mismatched instruments before caching. `f9466f1c` adds the isolated ratio journey. See [READY-C39-synthetic-recovery.md](READY-C39-synthetic-recovery.md) and [REPORT.md](REPORT.md#synthetic-recovery-checks). No flag, keyboard, P1-E, alert, HEAP, P2, engine, style or baseline edits.
- **Tests** · 362/362 targeted default unit cases passed on the final source in 19 files, separately under the 23:58 rule, excluding repeats. `chart-synthetic-recovery.spec.ts` 47, `chart-candle-recovery.spec.ts` 52, `chart-session-store.spec.ts` 9, `chart-analysis-page.live.spec.ts` 27, `chart-analysis-page.route.spec.ts` 26, `chart-analysis-page.quote-age.spec.ts` 4, `chart-analysis-page.history.spec.ts` 4, `chart-catch-up.spec.ts` 8, `synthetic.spec.ts` 7, `candle-feed.spec.ts` 49, `candle-reader.spec.ts` 15, `candle-recovery-pages.spec.ts` 16, `session-bars.spec.ts` 32, `session-calendar.spec.ts` 20, `aggregate.spec.ts` 10, `forming-bar.spec.ts` 15, `fx-golden.spec.ts` 7, `live-tick.spec.ts` 7, `live-tick.wick.spec.ts` 7. Scoped formatting, syntax parsing of eight TypeScript files and whitespace checks passed.
- **Measurements** · The respective pre-fix runs failed 11/13 session, 14/28 minute, 4/33 calendar, 4/38 coverage, 5/25 live, 3/41 omission and 4/47 shared lookup and instrument cases. Eight ticks and a timer shared two leg reads. The M1 timer made zero reads. Recovered M1 closes were 5, 6 and 2 at the expected instants. The H1 spread had OHLCV 6, 18, −1, 4, 0. A live 12 joined a recovered 4 to give 8 with no stale high. Recovery rejected shortened or stale answers, held the replay cut and preserved disabled call signatures in unit tests. Initial guarded loads above M1 on the stored grid can read up to two one-bar calendars. Sharing a refused lookup in either order led to zero stored reads.
- **In progress and blocked** · The new ratio browser case is written and unrun. The integrator owns type, build, component, isolated browser, accessibility, visual and performance evidence. Full history recovery, unchanged display anchors and Pine hashes, both flag states, visible exposure, zero unapproved requests or tickets, zero serious or critical axe findings and exact visuals remain to verify together. Page SCSS is unchanged. Its last compiled size of 21,492 bytes against 28 kB predates the recovery menu. HEAP owns the current verdict after the earlier +617,716 bytes in 20 minutes against no monotonic growth. Overall P0 and P1 verification remains open.

## Turn 45 · C39 secondary candles and late legs, C40 export focus · 27 December 2026

- **Done** · Pushed `70c8791956d0681b315b005a6d62e04ff99d8d0e` to `origin/wip/feat/chart-readability`. Split and comparison reads, Focus, venue close and replay checks are in `676685cb`, `5751c4d5`, `57383c5f` and `cd138e03`. `de1728aa` corrects their account dependency. `5492ea6c` keeps a missing spread or ratio leg provisional. `269fc6ed` keeps export focus during a pending paint. `70c87919` ages the price from the older quote and names the lagging leg. See [panels](READY-C39-panels.md), [late legs](READY-C39-late-legs.md), [age and export](READY-C39-C40-followups.md) and [REPORT.md](REPORT.md#turn-45-checks). Behind `chart-readability`, no change to flag defaults, keyboard shortcuts, P1-E, alerts, HEAP, P2, engine, styles or pictures.
- **Operator integration** · The 05:15 and 05:18 corrections were already pushed at 05:27. Kept history and cherry-picked the four supplied fixes in order, then the 05:33 addition. `71ccfb65`, `0434d1c5`, `cb2ac514`, `3f1c4f03` and `e6e14a63` carry the accepted inspector, type, session and shared reader fixes. `e8eae7fe` fixes the panel and toolbar types. `6e215cf1` covers the split restore callback in the new Focus tests. The account startup blocker in the early 05:15 report is resolved.
- **Tests** · **704/704** on the final source in 35 targeted default unit files. Each ran separately under the 23:58 rule. Both app and spec type checks now pass after 15 errors each on the initial run. Scoped formatting, parsing 27 TypeScript files and four Angular templates, and whitespace checks passed.
  - Panels and reader integration, 270/270 · `compare-series.spec.ts` 6, `split-panel-recovery.spec.ts` 22, `candle-reader.spec.ts` 18, `live-tick.spec.ts` 7, `live-tick.wick.spec.ts` 7, `session-calendar.spec.ts` 20, `inspector-link-guard.spec.ts` 7, `panels.spec.ts` 31, `chart-analysis-page.compare.spec.ts` 18, `chart-analysis-page.history.spec.ts` 4, `chart-analysis-page.route.spec.ts` 31, `chart-analysis-page.split.spec.ts` 10, `chart-linked-charts.spec.ts` 23, `chart-toolbar-focus.directive.spec.ts` 9, `secondary-candle-reader.spec.ts` 3, `trade-layers-loader.spec.ts` 33, `information-cut.spec.ts` 21.
  - Late-leg recovery, 245/245 · `synthetic.spec.ts` 7, `aggregate.spec.ts` 10, `candle-feed.spec.ts` 49, `candle-recovery-pages.spec.ts` 16, `forming-bar.spec.ts` 15, `session-bars.spec.ts` 32, `chart-candle-recovery.spec.ts` 52, `chart-session-store.spec.ts` 9, `chart-synthetic-recovery.spec.ts` 55.
  - Export and age, 189/189 · `export-access.spec.ts` 14, `export-data.spec.ts` 18, `export-review.spec.ts` 36, `chart-display-layer.spec.ts` 41, `feed-age.spec.ts` 10, `market-status.spec.ts` 6, `data-quality.spec.ts` 30, `chart-analysis-page.live.spec.ts` 30, `chart-analysis-page.quote-age.spec.ts` 4.
- **Measurements** · The account startup spec went from 1/3 to 2/3 to 3/3. Six reads supplied three ready panels, two comparison series and six +20% tiles. All 33 private layer checks passed. A late M1 leg retained the tick and corrected the ratio to OHLC 3, 6, 2, 4 and spread to 4, 12, 0, 8 on the next poll. Four reads total then zero at the next M1 timer. An absent hour kept the confirmed boundary before the gap. Only a confirmed closure permitted carrying an idle leg. Three pending export paints retained focus, with zero writes. Prints at now−100 and now−300 ms placed the price at now−100 ms with a 300 ms age. The older leg is named from 3 s amber and 15 s red. See REPORT for reverse results, exact names and filters.
- **In progress and blocked** · Long gaps can reread growing windows of 5,000 rows per page on each leg. An initial guarded M1 synthetic can read up to two calendars. The integrator owns combined build, component, isolated browser, accessibility, visual and performance evidence. Verify both flag states, 100% history recovery, exact display price and time anchors and Pine hashes, visible exposure, zero unapproved requests or tickets, zero serious or critical axe findings and exact visuals. The last compiled page SCSS measurement of 21,492 bytes against 28 kB predates the recovery menu. HEAP owns the sustained check after +617,716 bytes in 20 minutes against no monotonic growth. Overall P0 and P1 remain open.

## Turn 46 · C39 recovery, Focus and linked chart ownership · 27 December 2026

- **Done** · Source pushed through `8b2282219d1509b98b28ab8ea94711687f74076a` to `origin/wip/feat/chart-readability`. The operator's 05:47 review accepted the reader integration, quote age, account correction and export focus. The five new review fixes are in order. [Shared calendar](READY-C39-shared-calendar.md) `11d043af` was handed over independently. [Synthetic recovery and market status](READY-C39-synthetic-calendar.md) cover first load `85a957fe`, all ten session intervals `abaabf5e`, trading inside a bar `c1a1a309` and watching the real markets `21ad7244`.
- **Follow-ups** · [Focus](READY-C39-focus-prices.md) names interrupted comparisons in `fb00d60a` and keeps existing pane subscriptions and prices through Return in `8d944dee`. [Quiet-leg polling](READY-C39-quiet-polls.md) in `52fe5e28` limits a routine unresolved check to one page per leg. [Linked Pine requests](READY-C39-panel-runs.md) in `38118caa`, [range cancellation](READY-C39-linked-ranges.md) in `d08aa1c4` and [completed results and saved source](READY-C39-linked-source.md) in `f7b1cf35` and `8b228221` cover the previous Next. Flag defaults and live orders are unchanged.
- **Targeted tests** · **597/597 in 29 files**, latest passing run of each file during the increments. Each default unit spec ran alone. Both type checks passed before every commit. The initial comparison spec type check caught two index access errors, corrected before commit. Scoped two-pass formatting, parsing 19 TypeScript files and one Angular template, and whitespace checks passed. [REPORT](REPORT.md) lists commits and failing-before cases. Filters under `src/app/features/chart-analysis/` follow.

- `pages/chart-analysis-page/` · `chart-linked-charts.spec.ts` 45, `chart-analysis-page.split.spec.ts` 10, `secondary-candle-reader.spec.ts` 3, `chart-analysis-page.route.spec.ts` 36, `chart-analysis-page.compare.spec.ts` 20, `chart-synthetic-recovery.spec.ts` 80, `chart-analysis-page.live.spec.ts` 30, `chart-candle-recovery.spec.ts` 52, `chart-session-store.spec.ts` 9, `chart-analysis-page.quote-age.spec.ts` 4, `chart-analysis-page.runs.spec.ts` 35, `chart-analysis-page.editor.spec.ts` 10, `chart-analysis-page.strategy.spec.ts` 5.
- `compare/` · `split-panel-recovery.spec.ts` 24, `synthetic.spec.ts` 7, `split-panels.spec.ts` 5.
- `workspace/` · `chart-panels.spec.ts` 4.
- `datafeed/` · `candle-reader.spec.ts` 21, `candle-feed.spec.ts` 49, `session-bars.spec.ts` 32, `session-calendar.spec.ts` 20, `aggregate.spec.ts` 10, `market-status.spec.ts` 12, `feed-age.spec.ts` 10, `live-tick.spec.ts` 7, `live-tick.wick.spec.ts` 7, `candle-recovery-pages.spec.ts` 16.
- `datafeed/quality/` · `data-quality.spec.ts` 30.
- `scripts/` · `script-changes.spec.ts` 4.

- **Measurements** · After one cancelled shared lookup, two waiters used one retry and kept the 14:30 UTC open. At 11:00:03 a missing leg left 10:00 provisional. Two seconds later the real ratio was 4. A venue open only at 09:59 prevented a false close. At 2, 14 and 60 days the unresolved timer requested 6 M1 or 124 H1 rows per leg. The Focus test preserved a wick and the next bar with zero extra candle reads. The retired-source test forwarded zero obsolete ranges and one valid UTC range.
- **In progress and blocked** · Operator review and combined evidence remain open. A quiet gap can remain provisional until a real answer or confirmed closure. Reconnects and completed repairs can still need multiple pages. Retained subscriptions cover delivered events during Focus. A split pane losing its connection entirely still needs recovery evidence. The integrator owns builds, component tests, mocked browser checks, axe, visual and performance gates. Verify both flag states, 100% history recovery, unchanged price and time anchors and Pine hashes, visible account and external exposure, zero unapproved requests or tickets, zero serious or critical axe findings and exact visuals. No style changes. The last compiled page measurement of 21,492 bytes against 28 kB predates the recovery menu. HEAP owns the 20-minute check after +617,716 bytes against no monotonic growth. P0 and P1 have no combined sign-off.

## Turn 47 · 06:30 review and C39 reconnect recovery · 27 December 2026

**Done for review** · Code pushed to `origin/wip/feat/chart-readability` through `427f67e26f658c02bed35c8048ec213661ffae43`. All changes use `chart-readability`. Flag defaults, P1-E, order entry and editing, global styles and storage are untouched. See [REPORT.md](REPORT.md), [06:30 readiness](READY-C39-0630-review.md) and [secondary reconnect readiness](READY-C39-secondary-reconnect.md).

1. `f0d343ff` separates historical omissions from a leg that is still behind. A missing price leaves its own opening absent. Later complete pairs advance the live cursor. A bounded repair can add one bar without changing any later prices or timestamps. Guarded synthetic M1 now polls the live edge too. Nine new cases failed on `1c6e1aca`.
2. `8409ac8d` keeps a saved Pine source update valid across the end of a candle load or retry. Both new cases failed on `f0d343ff`. The reader, item, inputs and superseded-request guards remain.
3. `427f67e2` recovers loaded split and comparison histories on a trading reconnect or tab show, including while detached. Matching owners share a read. Ticks, older pages and Return follow the original series. Stale readers and replacements cannot receive an old result. Five of six initial cases failed on `1c6e1aca`.

**Tests** · 413/413 distinct default unit cases in 17 files. Each ran individually under 23:58. The three increments passed 161, 82 and 222 cases respectively, with route and candle paging repeated. Both TypeScript configs passed before every code commit, and 13 changed TS files parsed.

- `pages/chart-analysis-page/` · `chart-synthetic-recovery.spec.ts` 93, `chart-session-store.spec.ts` 9, `chart-analysis-page.route.spec.ts` 36, `chart-analysis-page.runs.spec.ts` 37, `chart-linked-charts.spec.ts` 45, `chart-secondary-recovery.spec.ts` 29, `chart-analysis-page.compare.spec.ts` 20, `secondary-candle-reader.spec.ts` 3, `chart-analysis-page.live.spec.ts` 30, `chart-catch-up.spec.ts` 8.
- `compare/` · `synthetic.spec.ts` 7 and `split-panel-recovery.spec.ts` 24.
- `datafeed/` · `candle-recovery-pages.spec.ts` 16, `live-tick.spec.ts` 7, `live-tick.wick.spec.ts` 7, `session-bars.spec.ts` 32, `aggregate.spec.ts` 10.

**Measurements** · The 1m, 1h and 2h cases corrected the latest price despite gaps 2 and 72 hours back. Reconnects after two hours requested at most 264 M1 rows per leg or four session bars. Separate repairs were limited to one pair per poll, three attempts per gap, four gaps within seven days. The tests measured 12 pairs over 15 polls for six extra missing openings. At 2, 14 and 60 days of continuing silence the latest aligned M1 and H1 probes used 8 and 244 rows per leg respectively. This supersedes the turn 46 old-bucket timer. In the Focus fixture one read restored 5/5 expected bars on each owner at all three Return timings, with exact UTC opens and OHLC 13/19/13/18 on the latest bar. Zero additional secondary reads came from Focus, Return, scripting alone, replay or flag off.

**In progress and blocked** · The two 06:30 items and the reconnect increment await operator review. Historical holes outside the repair limits remain absent until new history is loaded. A secondary series still waiting for its first page has no recovery cursor yet. A failed tail keeps its opening for the next recovery. Unit counts cover the feed boundary. The operator reserves Angular builds, component tests, mocked browsers, Linux visuals, axe, hashes and performance for the combined gate. Still require 100% event recovery and external counts, zero anchor or Pine hash changes, zero unapproved display requests, grabs or tickets, zero serious or critical axe findings, both flag states, and p95 frame/placement/inspector at most 20/3/100 ms. No SCSS changed. The last 21,492 bytes against 28 kB predates the menu. HEAP owns the outstanding growth check after +617,716 bytes in 20 minutes against no monotonic growth. P0 and P1 lack combined sign-off.

## Turn 48 · C39 recovery during the first history request · 27 December 2026

**Done for review** · Pushed `530f9b01fc1dfe4ae530f3ff1c550524e4c13272` to `origin/wip/feat/chart-readability`. A trading reconnect or tab show can now recover a split or comparison whose initial request is pending. A valid first page supplies the starting point before buffered prices are applied. A second owner can join the same active read. A replacement, refusal, reader change, replay or cancellation cannot transfer a deferred read to another owner. No changes to `chart-readability` defaults, live order paths, storage or styles. See [REPORT.md](REPORT.md) and [first-page readiness](READY-C39-first-page-recovery.md).

**Tests** · 355/355 cases across 15 default unit files, run individually under 23:58. Seven new cases failed on `4939eb0b`. The final recovery file passes all 29 original and 30 additional cases. Seven changed TS files parsed. Both `tsc --noEmit` configs passed before the code commit.

- `pages/chart-analysis-page/` · `chart-secondary-recovery.spec.ts` 59, `chart-analysis-page.compare.spec.ts` 20, `secondary-candle-reader.spec.ts` 3, `chart-analysis-page.live.spec.ts` 30, `chart-catch-up.spec.ts` 8, `chart-analysis-page.route.spec.ts` 36, `chart-analysis-page.runs.spec.ts` 37, `chart-linked-charts.spec.ts` 45.
- `compare/split-panel-recovery.spec.ts` 24.
- `datafeed/` · `live-tick.spec.ts` 7, `live-tick.wick.spec.ts` 7, `session-bars.spec.ts` 32, `aggregate.spec.ts` 10, `candle-reader.spec.ts` 21, `candle-recovery-pages.spec.ts` 16.

**Measurements** · In the hourly fixture one shared read restored 5/5 openings for each owner whether neither or either first page was ready at catch-up. UTC opens matched exactly. The newest OHLC was 13/19/13/18, volume 6 and spread 6. Bid extrema were 29/7 and venue trade extrema 28/8. The new session kept high 27, low 13 and close 21 without carrying over the prior minute. A three-minute-old price of 93 yielded to 19. No additional secondary recovery reads from Focus, Return, scripting alone, replay or flag off. At most four prints per pending load cover the newest minute. Prior minutes depend on history.

**In progress and blocked** · The 07:00 review accepted both 06:30 corrections and released the earlier interruption group. Secondary recovery (`427f67e2` and this addition) still needs the rate limit. The second cached session owner can miss a pending price. The operator reserved both items for the next turn. This evidence stops at the feed boundary. Combined builds, component checks, mocked browsers, axe, visuals, hashes and performance belong to the integrator. Still require both flag states, 100% history and external exposure counts, zero anchor or Pine hash changes, visible account and external exposure, zero unapproved display requests or tickets, zero serious or critical axe findings, exact visuals and p95 frame/placement/inspector at most 20/3/100 ms. The last compiled page measurement of 21,492 bytes against 28 kB predates the recovery menu. HEAP owns the outstanding +617,716 bytes in 20 minutes against no monotonic growth. P0 and P1 lack combined sign-off.

## Turn 49 · 07:00 review and C39 main history · 27 December 2026

**Done for review** · Pushed through `cbd123a7fd777e0997ced410bc5823618113fd4a` to `origin/wip/feat/chart-readability`. Changes use the existing `chart-readability` flag. No flag, order, storage or style changes. See [REPORT.md](REPORT.md) for the four sets of filters and failure evidence.

1. [Recovery rate](READY-C39-recovery-rate.md) · `ad7052b5` limits active secondary reads to two and coalesces repeat triggers within 15 seconds of each start. Waiting series retain the earliest still-owned opening. Each owner keeps its confirmed history. Cancellation clears active reads, queued work and the timer. All four required cases failed on `07f6597b`.
2. [Shared session candle](READY-C39-shared-session.md) · `62b0864a` resolves a pending price once per clock and consumes it after every matching owner has merged. The second split pane lost the price in both new cases on `ad7052b5`.
3. [Main catch-up](READY-C39-main-first-history.md) · `110ec0a7` remembers an interruption while the main page is pending and resumes on the accepted history. Two cases failed on `62b0864a`.
4. [Pending prices](READY-C39-pending-prices.md) · `cbd123a7` retains real instrument prints across an interrupted main load or unknown session opening. Four cases failed on `110ec0a7`. The bounded helper is shared with secondary loads.

**Tests** · 455/455 distinct unit cases in 16 files, including 49 new tests. Each file ran individually under the 23:58 rule. The four increments passed 362, 261, 298 and 428 cases respectively with overlaps. Both TypeScript configs passed before each code commit and nine changed TS files parsed.

- `pages/chart-analysis-page/` · `chart-candle-recovery.spec.ts` 67, `chart-secondary-recovery.spec.ts` 78, `chart-session-store.spec.ts` 9, `chart-analysis-page.route.spec.ts` 48, `chart-analysis-page.live.spec.ts` 30, `chart-synthetic-recovery.spec.ts` 93, `chart-analysis-page.compare.spec.ts` 20.
- `compare/split-panel-recovery.spec.ts` 24.
- `datafeed/` · `minute-prints.spec.ts` 3, `live-tick.spec.ts` 7, `live-tick.wick.spec.ts` 7, `session-bars.spec.ts` 32, `aggregate.spec.ts` 10.
- Also `pages/chart-analysis-page/chart-catch-up.spec.ts` 8, `pages/chart-analysis-page/secondary-candle-reader.spec.ts` 3 and `datafeed/candle-recovery-pages.spec.ts` 16.

**Measurements** · Eight of eight series recovered with a maximum of two active reads. A spread reserves both slots. Five tab switches in ten seconds after the initial recovery produced two starts per series in total, at 0 and 15 seconds. Both series recovered the last missed minute. Zero requests from retired waiting owners, zero timers after cancellation. The two cached 2h owners each kept OHLC 19/27/13/21 while the comparison stayed at 19. On 1m, 1h and 2h a pending main load followed by two triggers recovered 3/3 fixture bars with one extra read. A burst of 10,001 prints retained four. Newest high, low and close were 1.41, 0.82 and 1.19 in the pending-price cases.

**In progress and blocked** · Operator review of the two 07:00 fixes and the main increments is pending. The rate limit is per page for secondary recovery. An abort counts toward the interval. The single-instrument buffer covers only the newest minute. Older history and synthetic pairs still rely on service responses and the existing leg logic. Combined builds, component tests, mocked network, accessibility, visuals, hashes and performance remain with the integrator. No new measurements for those gates. Still require both flags, 100% recoverable history and external counts, visible exposure, unchanged prices, UTC anchors and Pine hashes, zero unapproved requests, grabs or tickets, zero serious or critical axe findings, exact visuals and p95 frame/placement/inspector at most 20/3/100 ms. The last compiled page measurement of 21,492 bytes against 28 kB predates the recovery menu. HEAP owns the outstanding growth check after +617,716 bytes in 20 minutes against no monotonic growth. P0 and P1 lack combined sign-off.

## Turn 50 · C39 pending spread and ratio legs · 27 December 2026

**Done** · [Pending legs](READY-C39-pending-legs.md) · `39f6ae8c` on the WIP branch. A pending main load owns both real leg prices. On acceptance the chart checks each instrument's confirmed history and UTC clock independently. The current minute can open even on quiet responses. M1 can rebuild the provisional range when the other leg's close changes. A prior pair can no longer supply a quote during that load. The flag and order paths are unchanged. Ten of the first 58 route cases failed before the change. [REPORT](REPORT.md) records the later timing, stale price, delayed feed and range reproductions.

**Tests** · **499/499** targeted tests passed in 16 files, including 36 new route cases. Ran `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` serially. Paths are relative to `src/app/features/chart-analysis/`. All six changed TypeScript files parsed. Both `tsc --noEmit` checks passed for `tsconfig.app.json` and `tsconfig.spec.json` before the code commit.

- `pages/chart-analysis-page/` · `chart-analysis-page.route.spec.ts` 84, `chart-analysis-page.live.spec.ts` 30, `chart-session-store.spec.ts` 9, `chart-candle-recovery.spec.ts` 67, `chart-synthetic-recovery.spec.ts` 93, `chart-secondary-recovery.spec.ts` 78, `chart-catch-up.spec.ts` 8, `chart-analysis-page.compare.spec.ts` 20.
- `compare/` · `synthetic.spec.ts` 7.
- `datafeed/` · `feed-age.spec.ts` 10, `live-tick.spec.ts` 7, `live-tick.wick.spec.ts` 7, `session-bars.spec.ts` 32, `aggregate.spec.ts` 10, `candle-reader.spec.ts` 21, `candle-recovery-pages.spec.ts` 16.

**Measurements** · Six of six first spread and ratio joins recovered across 1m, 1h and 2h. The fixture closed at 9 for the spread and 4 for the ratio. The slower leg measured 300 ms, then 250 ms after its next push. Zero recovery reads before acceptance, one per leg afterwards. Either refusal aborted the other read. No buffered price changed the quote. M1 recovered open 4, high 5, low 2 and close 10/3 with either leg moving. One UTC minute of OHLC per leg is retained on M1. Older minutes need history.

**In progress and blocked** · The 07:26 operator review accepted `530f9b01`, `ad7052b5`, `62b0864a`, `110ec0a7` and `427f67e2`. It holds `cbd123a7` for turn 51. The new pair increment awaits review. The integrator owns the combined build, component tests, mocked browser checks, visuals, axe, hashes and performance. No new measurements for those gates. Both flags still need evidence of full recoverable history and external counts, visible exposure, unchanged prices, UTC anchors and Pine hashes, zero unapproved requests, grabs or tickets, zero serious or critical axe findings, exact visuals and p95 frame/placement/inspector ≤20/3/100 ms. The last compiled page measurement of 21,492 bytes against 28 kB predates the recovery menu. HEAP owns the outstanding growth check after +617,716 bytes in 20 minutes against no monotonic growth. P0 and P1 lack combined sign-off.

## Turn 51 · C39 real session prices and recovery timing · 27 December 2026

**Done for review** · Pushed through `3b38d5d66611299a3a13820aafa4a9587c67aa7d` on `origin/wip/feat/chart-readability`. All four increments use the existing `chart-readability` flag. No flag defaults, synthetic price rules, order quote or ticket paths, Pine code, storage or styles changed. [REPORT](REPORT.md) includes the exact tests, commits and failing examples.

1. [Session close](READY-C39-session-close.md) · `f5c5ee42` addresses 07:26 item 1 for `cbd123a7`. Real session closes use the feed clock when the answer lands, including ordinary polls. Sixteen of 87 cases failed on `66652d72`.
2. [Equal timestamps](READY-C39-equal-times.md) · `b03efdb1` addresses 07:26 item 2. Buffered prices at or before an already applied timestamp cannot change the close or wick. Prices within one buffer retain delivery order. One of 89 cases failed before the fix.
3. [Hub reconnects](READY-C39-hub-settlement.md) · `3142ef9e` keeps the pending real price range through both hub notifications and a cancelled rollover read. Nine of 98 cases failed before the fix.
4. [Tab return](READY-C39-tab-settlement.md) · `3b38d5d6` uses the existing scheduler for both hub and visibility timing. Four of 109 cases failed on `3142ef9e` when the first page arrived before visibility recovery.

**Tests** · 565/565 targeted cases in 19 files on the final source, including 43 new tests. Ran each file separately under the 23:58 rule. The earlier runs of 372, 418 and 533 overlap this set. All five TypeScript files parsed and both `tsc --noEmit` configs passed before every code commit.

- `pages/chart-analysis-page/` · `chart-candle-recovery.spec.ts` 109, `chart-session-store.spec.ts` 9, `chart-synthetic-recovery.spec.ts` 93, `chart-analysis-page.live.spec.ts` 30, `chart-analysis-page.route.spec.ts` 84, `chart-catch-up.spec.ts` 9, `chart-secondary-recovery.spec.ts` 78, `chart-analysis-page.compare.spec.ts` 20, `chart-analysis-page.history.spec.ts` 4, `secondary-candle-reader.spec.ts` 3.
- `datafeed/` · `session-bars.spec.ts` 32, `minute-prints.spec.ts` 3, `aggregate.spec.ts` 10, `candle-recovery-pages.spec.ts` 16, `session-calendar.spec.ts` 20, `live-tick.spec.ts` 7, `live-tick.wick.spec.ts` 7, `feed-age.spec.ts` 10, `candle-reader.spec.ts` 21.

**Measurements** · On 2h and 4h a real price of 1.283741 survived three responses in the same feed minute. At 60,000 ms a previously unmerged restore kept the close once. At 60,001 ms the engine's 1.169347 won even on a slow read. The following push closed at 1.142857 while the range stayed 0.93–1.283741. With equal UTC times a later applied 1.26 survived older buffered 1.44 and 0.75. Both delivery orders around the 300 ms hub timer produced one recovery read on 1m, 1h, 2h and 4h with high 1.36, low 0.90 and close 1.29. All four tab returns excluded prices received before and during hiding and retained the visible close of 1.25.

**In progress and blocked** · The 07:26 fixes and the additional timing cases await review. The turn 50 pair increment also awaits review. The deterministic clock and feed tests cover the price rules. The integrator owns combined builds, component tests, mocked browser timing, accessibility, visual comparisons, hashes and performance. No new measurements for those gates. Still require both flags, 100% recoverable history and external counts, visible exposure, unchanged prices, UTC anchors and Pine hashes, zero unapproved requests, grabs or tickets, zero serious or critical axe findings, exact visuals and p95 frame/placement/inspector ≤20/3/100 ms. The last compiled page measurement of 21,492 bytes against 28 kB predates the recovery menu. HEAP owns the outstanding growth check after +617,716 bytes in 20 minutes against no monotonic growth. P0 and P1 lack combined sign-off.

## Turn 52 · C39 Focus and Return at a session opening · 27 December 2026

**Done for review** · Pushed through `648efbc2afcf148d4ee270d5365b9b4fbd831c16` on `origin/wip/feat/chart-readability` under the existing `chart-readability` flag. Defaults, order quotes, ticket, ladder, order lines, Pine, storage and styles are unchanged. [REPORT](REPORT.md) has the test names, exact filters and failing examples.

1. [Session opening](READY-C39-focus-opening.md) · `d746e299` saves the last live state before the first switch, including pending prices. Return waits for the next ordinary recovery. Replay, hiding the tab and an incoming layout retire pending prices. Six of 121 failed on the previous implementation.
2. [Candle reader](READY-C39-focus-reader.md) · `1374d1b7` checks identity and permission continuity before restoring candles. A change of account alone retains the chart. After loss of access, Return preserves a refusal or shows the reload message and never revives the held series. Five of 90 failed before the fix.
3. [Feed delay](READY-C39-focus-delay.md) · `648efbc2` retains the feed delay with each pending session price and the applied close. The quote is still cleared on a symbol switch. Six of 98 failed after removing the change.

**Tests** · 598/598 targeted tests across 20 files on the final source, including 30 new cases. The 346 and 460 earlier passes overlap this set. Each file ran separately under the 23:58 rule. Both TypeScript configs passed before each code commit.

- `pages/chart-analysis-page/` · `chart-analysis-page.route.spec.ts` 98, `chart-candle-recovery.spec.ts` 125, `chart-session-store.spec.ts` 9, `chart-synthetic-recovery.spec.ts` 93, `chart-analysis-page.live.spec.ts` 30, `chart-catch-up.spec.ts` 9, `chart-secondary-recovery.spec.ts` 78, `chart-analysis-page.compare.spec.ts` 20, `chart-analysis-page.history.spec.ts` 4, `secondary-candle-reader.spec.ts` 3.
- `datafeed/` · `session-bars.spec.ts` 32, `minute-prints.spec.ts` 3, `aggregate.spec.ts` 10, `candle-recovery-pages.spec.ts` 16, `session-calendar.spec.ts` 20, `live-tick.spec.ts` 7, `live-tick.wick.spec.ts` 7, `feed-age.spec.ts` 10, `candle-reader.spec.ts` 21.
- `workspace/` · `modes/focus-session.spec.ts` 3.

**Measurements** · On 120 and 240 a rollover retained high 1.33, low 0.93 and close 1.26. The next push moved to 1.24. A late 7 from a cancelled request changed nothing before or after the next poll. Return started zero new history, session-hours or tail reads on these grids. A 15-minute-delayed 3.125 survived two reads. An earlier bid of 8 reached the quote and stayed off the candle. A subsequent live 3.25 aged out after 60,001 ms. All five access changes blocked restoration until a fresh authorised load. The account-only case retained the original array and pending close.

**In progress and blocked** · The 08:05 operator note accepts the turn 50 and 51 group together behind `110ec0a7`. Turn 52 awaits review. The slow-response correction belongs to turn 53. No new combined gate measurements. The integrator owns builds, component tests, mocked browsers, accessibility, visuals, hashes and timing. Both flags still require 100% recoverable history and external counts, visible exposure, unchanged prices, UTC anchors and Pine hashes, zero unapproved requests, grabs or tickets, zero serious or critical axe findings, exact visuals and p95 frame/placement/inspector ≤20/3/100 ms. The last compiled page size was 21,492 bytes against 28 kB before the recovery menu. HEAP owns the outstanding +617,716 bytes in 20 minutes against no monotonic growth. Full P0 and P1 evidence remains open.

## Turn 53 · C39 slow reads and unequal market coverage · 27 December 2026

**Done for review** · Pushed through `e3355896382c7d1fc08985865e96e282cc166a3c` on `origin/wip/feat/chart-readability`. Recovery stays behind `chart-readability`. No changes to defaults, the flag-off path, liveQuote, ticket, ladder, order lines, endpoints, Pine, storage or styles. [REPORT](REPORT.md) names the changed timing tests, including the four cases from the 08:05 note.

1. [Slow responses](READY-C39-slow-responses.md) · `50c7eb45` implements 08:05 item 1 in its own commit. Real and synthetic session reads now use request time. A stored pair compares each price with that market’s own closed minutes. Both pending restore limits stay at 60 s. Before the change, 12/131 candle tests and 7/104 page tests failed. Removing the session expiry check by itself failed 3/131.
2. [Unequal coverage](READY-C39-unequal-coverage.md) · `e3355896` preserves a valid price on the slower market when the other market has confirmed one more minute of an open interval. The faster market’s superseded timestamp no longer blocks the next valid delivery. Removing the change failed 6/111 page cases.

**Tests** · 624/624 targeted cases in 21 files, with 19 additional cases. The first commit’s 509 passes overlap this set. Each test file ran alone under the 23:58 rule. Both TypeScript configs passed before each code commit.

- `pages/chart-analysis-page/` · `chart-candle-recovery.spec.ts` 131, `chart-analysis-page.route.spec.ts` 111, `chart-analysis-page.live.spec.ts` 30, `chart-synthetic-recovery.spec.ts` 93, `chart-session-store.spec.ts` 9, `chart-catch-up.spec.ts` 9, `chart-secondary-recovery.spec.ts` 78, `chart-analysis-page.history.spec.ts` 4, `secondary-candle-reader.spec.ts` 3, `chart-analysis-page.compare.spec.ts` 20.
- `datafeed/` · `session-bars.spec.ts` 32, `aggregate.spec.ts` 10, `minute-prints.spec.ts` 3, `candle-recovery-pages.spec.ts` 16, `live-tick.spec.ts` 7, `live-tick.wick.spec.ts` 7, `feed-age.spec.ts` 10, `session-calendar.spec.ts` 20, `candle-reader.spec.ts` 21.
- `workspace/` · `modes/focus-session.spec.ts` 3.
- `compare/` · `synthetic.spec.ts` 7.

**Measurements** · On 120 and 240 a 61 s response retained 1.283741 with low 0.93. A price already 60,001 ms old at request time yielded to 1.169347. The next push moved to 1.142857. On 120 only the expired leg gave way, leaving the spread at 8 and the ratio at 3. On 1 and 60 a push survived past 61 s until its own history covered it, moving the spread from 8 to 7. An uneven hourly response preserved the slower leg on either side of the pair, while a completed 1m bar stayed unchanged.

**In progress and blocked** · Turn 52 and 53 candidates await operator review. The integrator owns combined builds, component tests, mocked browsers, accessibility, visuals, hashes and performance. No new measurements for those gates. Both flags still require 100% recoverable history and external counts, visible exposure, unchanged prices, UTC anchors and Pine hashes, zero unapproved requests, grabs or tickets, zero serious or critical axe findings, exact visuals and p95 frame/placement/inspector ≤20/3/100 ms. The last compiled page measurement of 21,492 bytes against 28 kB predates the recovery menu. HEAP owns the outstanding growth check after +617,716 bytes in 20 minutes against no monotonic growth. Full P0 and P1 evidence and approval remain open.

## Turn 54 · C39 interval changes and Focus for spreads and ratios · 27 December 2026

**Done for review** · Pushed through `8162b0ff283cd48ed042415735cf78f707f1e98c` on `origin/wip/feat/chart-readability`. Changes remain behind `chart-readability`. No changes to defaults, flag-off behaviour, liveQuote, ticket, ladder, order lines, endpoints, storage, styles or Pine. [REPORT](REPORT.md) has exact names and failure evidence.

1. [Missing numerator](READY-C39-missing-numerator.md) · `3f5d234e` removes a provisional ratio as soon as its divisor reaches or crosses zero, even if the numerator is still late. Previously 2/95 synthetic recovery cases and 1/112 page cases failed.
2. [First live interval](READY-C39-first-interval.md) · `0617a58a` accepts the slower market’s first valid price at an interval change, including a venue opening on the half-hour. Completed candles and each instrument’s own coverage stay protected. Previously 7/120 page cases failed.
3. [Focus and Return](READY-C39-focus-legs.md) · `8162b0ff` saves the latest accepted pair and its price clocks when switching away. A failed synthetic refresh keeps the displayed entry snapshot. Previously 7/128 page cases failed and saving the candles alone still failed 6/128.

**Tests** · 644/644 in 21 files, including 20 new cases. The 334 and 527 passes for earlier commits overlap this set. Each ran alone under the 23:58 rule. Both TypeScript configs passed before each code commit.

- `pages/chart-analysis-page/` · `chart-analysis-page.route.spec.ts` 129, `chart-analysis-page.live.spec.ts` 30, `chart-synthetic-recovery.spec.ts` 95, `chart-candle-recovery.spec.ts` 131, `chart-session-store.spec.ts` 9, `chart-catch-up.spec.ts` 9, `chart-secondary-recovery.spec.ts` 78, `chart-analysis-page.history.spec.ts` 4, `secondary-candle-reader.spec.ts` 3, `chart-analysis-page.compare.spec.ts` 20.
- `datafeed/` · `session-bars.spec.ts` 32, `aggregate.spec.ts` 10, `minute-prints.spec.ts` 3, `candle-recovery-pages.spec.ts` 16, `live-tick.spec.ts` 7, `live-tick.wick.spec.ts` 7, `feed-age.spec.ts` 10, `session-calendar.spec.ts` 20, `candle-reader.spec.ts` 21.
- `workspace/` · `modes/focus-session.spec.ts` 3.
- `compare/` · `synthetic.spec.ts` 7.

**Measurements** · At 15m and 1h the prior spread stayed at 6, the first new price was 11, the next was 9 and confirmed history gave 8. The 10:30 venue opening moved the ratio from 2 to 3 without changing the 10:00 close of 2.5. A calendar-closed market allowed confirmation. A late market kept its waiting text. On 1m and 2h, Return retained the 350 ms older-leg age. Return added zero candle reads in the pair cases and the two cancelled responses changed neither candles nor quote.

**In progress and blocked** · The 08:45 operator note accepts `1374d1b7`, `648efbc2`, `50c7eb45` and `e3355896` subject to the real-instrument Return fix for `d746e299` in turn 55. Turn 54 awaits review. The integrator owns combined builds, component tests, mocked browsers, accessibility, visuals, hashes and performance. No new combined measurements. Both flags still require 100% recoverable history and external counts, visible exposure, unchanged prices, UTC anchors and Pine hashes, zero unapproved requests, grabs or tickets, zero serious or critical axe findings, exact visuals and p95 frame/placement/inspector ≤20/3/100 ms. The last compiled page measurement was 21,492 bytes against 28 kB before the recovery menu. HEAP owns the outstanding +617,716 bytes in 20 minutes against no monotonic growth. Full P0 and P1 evidence and approval remain open.


## Turn 55 · C39 Focus after a failed refresh or reselection · 27 December 2026

**Done for review** · Pushed through `eeaa71e7a9e3aad8bdef7cf35e173388b37561fc` on `origin/wip/feat/chart-readability`. Changes stay behind `chart-readability`. No changes to defaults, flag-off behaviour, liveQuote, ticket, ladder, order lines, Pine, storage or styles. [REPORT](REPORT.md) lists commit order, exact test names and failure evidence.

1. [Session refresh](READY-C39-focus-refresh.md) · `8b93bfa8` addresses 08:45 item 1. Focus keeps an entry snapshot without pending prices. The first replacement load updates it once from accepted data. An unavailable snapshot clears the foreign chart, blocks recovery and export and shows a reload message. Before the fix, 4/135 page tests failed. Both controls with the 500 inside Focus already passed.
2. [Real minute candles](READY-C39-focus-minutes.md) · `bd0b9413` keeps the latest 1m to 1h candles, confirmed opening and print time from before the switch. A discarded callback cannot replace a newer layout. Previously 3/138 page tests and 1/132 candle tests failed.
3. [Reselection](READY-C39-focus-reselection.md) · `eeaa71e7` checks which series is actually displayed when the user reselects the original symbol or interval. The restored load rejects late candle responses while the selected market’s existing hours lookup can finish. Previously 7/147 page tests failed. Checking only the series still failed 3/147.

**Tests** · 719/719 in 24 files with 19 new cases. The 573 and 654 passes for the earlier commits overlap this set. Each file ran alone under the 23:58 rule. Both TypeScript configs passed before each code commit. After a tuple type correction the page reran at 147/147 and both compilers passed.

- `pages/chart-analysis-page/` · `chart-analysis-page.route.spec.ts` 147, `chart-candle-recovery.spec.ts` 132, `chart-session-store.spec.ts` 9, `chart-synthetic-recovery.spec.ts` 95, `chart-analysis-page.live.spec.ts` 30, `chart-analysis-page.history.spec.ts` 4, `chart-catch-up.spec.ts` 9, `chart-secondary-recovery.spec.ts` 78, `secondary-candle-reader.spec.ts` 3, `chart-analysis-page.compare.spec.ts` 20, `chart-analysis-page.runs.spec.ts` 37, `chart-analysis-page.quote-age.spec.ts` 4.
- `datafeed/` · `session-bars.spec.ts` 32, `minute-prints.spec.ts` 3, `candle-reader.spec.ts` 21, `aggregate.spec.ts` 10, `live-tick.spec.ts` 7, `live-tick.wick.spec.ts` 7, `feed-age.spec.ts` 10, `session-calendar.spec.ts` 20, `candle-recovery-pages.spec.ts` 16, `quality/request-sequencer.spec.ts` 15.
- `workspace/` · `modes/focus-session.spec.ts` 3.
- `compare/` · `synthetic.spec.ts` 7.

**Measurements** · On 120 and 240 the original EURUSD array, label, requested series and history boundary returned after a 500 with zero new reads. The next poll retained high 3 and close 2, excluding the buffered 7 and the foreign 100. The next price moved the close to 2.25. On 1m, 15m and 1h the restored close stayed 13.25 through a cancelled 99 and older 80, then moved to 13.5. The next read started 1 ms after the confirmed opening. The pending 1h lookup delivered America/New_York without an extra request. The denied reselection cleared the chart and blocked recovery.

**In progress and blocked** · The 08:45 group starting at `d746e299` awaits operator review of `8b93bfa8`. The follow-ups also await review. The integrator owns combined builds, component tests, mocked browsers, accessibility, visuals, hashes and performance. No new combined measurements. Both flags require 100% recoverable history and external counts, visible exposure, unchanged prices, UTC anchors and Pine hashes, zero unapproved requests, grabs or tickets, zero serious or critical axe findings, exact visuals and p95 frame/placement/inspector ≤20/3/100 ms. The last compiled page measurement was 21,492 bytes against 28 kB before the recovery menu. HEAP owns the outstanding +617,716 bytes in 20 minutes against no monotonic growth. Full P0 and P1 evidence and approval remain open.

## Turn 56 · C39 scroll-back, replay and Return · 27 December 2026

**Done for review** · Pushed through `5594dc4104636cf2276651cab2025d2209212de1` on `origin/wip/feat/chart-readability`. All fixes are behind `chart-readability`. Defaults, flag-off behaviour, liveQuote, ticket, ladder, order lines, storage and styles are unchanged. [REPORT](REPORT.md) lists SHAs, test names and evidence from before each fix.

1. [Host acknowledgement](READY-C39-focus-scroll.md) · `8eabd6b1` releases the host when Return replaces a pending page. Four of 153 page cases previously got no acknowledgement. A late original response can no longer affect a fresh scroll after Return.
2. [Date and replay jumps](READY-C39-focus-navigation.md) · `d0399b9d` ends the jump when its load or reader changes. Previously 10/165 failed through additional reads, an unintended replay start or a viewport change.
3. [Replay cutoff](READY-C39-focus-replay.md) · `a267357a` restores the UTC opening, partial fold or loaded tick recording with the original candles and avoids scheduling Pine reruns on Return. Four of 169 page cases lost the correct time. The first bar-only version still failed 1/8 tick cases.
4. [Pending replay steps](READY-C39-focus-step.md) · `5594dc41` pauses playback on a replaced chart and separates outstanding minute reads. Previously 8/183 failed through a late step, a blocked fresh step, a duplicate read or a timer request.

**Tests** · 37 new cases. The four serial runs passed 483/483, 584/584, 715/715 and 318/318 respectively. Using the last run per file gives **723/723 across 22 files**. Both TypeScript configs passed before each code commit. The 23:58 and 05:27 rules still apply.

- `pages/chart-analysis-page/` · `chart-analysis-page.route.spec.ts` 183, `chart-candle-recovery.spec.ts` 132, `chart-session-store.spec.ts` 9, `chart-synthetic-recovery.spec.ts` 95, `chart-analysis-page.history.spec.ts` 4, `chart-catch-up.spec.ts` 9, `chart-secondary-recovery.spec.ts` 78, `chart-page-sections.spec.ts` 40, `chart-analysis-page.runs.spec.ts` 37, `chart-analysis-page.live.spec.ts` 30.
- `datafeed/` · `quality/request-sequencer.spec.ts` 15.
- `workspace/` · `modes/focus-session.spec.ts` 3.
- `replay/` · `replay-controller.spec.ts` 8, `replay-controller.c23.spec.ts` 10, `replay-cursor.spec.ts` 10, `replay-navigation.spec.ts` 6, `replay-isolation.spec.ts` 1, `tick-replay.spec.ts` 8, `cut/information-cut.spec.ts` 21, `cut/chart-projections.spec.ts` 8, `paper-broker.spec.ts` 12, `replay-status.spec.ts` 4.

**Measurements** · The duplicate and overlapping rows produced one earlier opening at 00:00 UTC. Both switches restored the known boundary and the 04:00 opening, previously displaced to 10:00 or 06:00. The closed cutoff was 06:00 and the partial cutoff was 06:01. Recorded replay kept the exact tick with one history read overall. The page acknowledged an interrupted scroll once. No extra candle or recording read came from Return or one second of the retired play timer. The next explicit scroll used the oldest opening minus 1 ms. A reader change blocked the restore. Valid two-page jumps reached the requested opening.

**In progress and blocked** · The 09:15 review accepted the prior group, including `8b93bfa8` with `d746e299`. Turn 56 awaits review. The two operator findings below remain open. The integrator owns combined builds, component tests, mocked browsers, accessibility, visuals, hashes and performance. Neither flag has new combined measurements here. The bars remain 100% recoverable history and external counts, visible exposure, unchanged prices, UTC anchors and Pine hashes, zero unapproved requests, grabs or tickets, zero serious or critical axe findings, exact visuals and p95 frame/placement/inspector ≤20/3/100 ms. Last compiled page size was 21,492 bytes against 28 kB before the recovery menu. HEAP owns +617,716 bytes in 20 minutes against no monotonic growth. Full P0 and P1 evidence and operator approval remain open.

## Turn 57 · C39 refresh and missed minutes in Focus · 27 December 2026

**Done for review** · Pushed through `5a97bd36a1cff69c9c59cb6aed7b06ba72783140` on `origin/wip/feat/chart-readability`. The two 09:15 items are separate commits behind `chart-readability`. Defaults, flag-off behaviour, liveQuote, ticket, ladder, order lines, Pine, storage and styles are unchanged. [REPORT](REPORT.md) gives the test names and failures before each fix.

1. [Latest accepted snapshot](READY-C39-focus-refreshed-series.md) · `17464d0e` saves the eligible held series at every replacement load. Failed and pending refreshes preserve the last accepted bars, cursor, print and spread clocks. Both replay and the oldest history boundary follow the accepted bars. Before the change 6/197 page cases failed. All eight failed and pending refresh controls already passed.
2. [Deferred 1m recovery](READY-C39-focus-minute-poll.md) · `5a97bd36` uses the next live routine poll after a switched Return to read the missed minutes of a real instrument. Errors and incomplete results retry. A successful empty answer finishes the read. A new load, symbol or reader retires it. The same reader’s account list can fill before or during the request. Before the change 5/207 page cases failed. One of 212 still failed when the list changed before effects ran, fixed by checking the market reader independently of account selection.

**Tests** · The first run passed 564/564 across 15 files. The final run passed **776/776 across 25 files** including that set. There are 29 new page cases. Each spec ran alone under the 23:58 rule. Both TypeScript configs passed before each code commit.

- `pages/chart-analysis-page/` · `chart-analysis-page.route.spec.ts` 212, `chart-candle-recovery.spec.ts` 132, `chart-session-store.spec.ts` 9, `chart-synthetic-recovery.spec.ts` 95, `chart-analysis-page.live.spec.ts` 30, `chart-analysis-page.history.spec.ts` 4, `chart-catch-up.spec.ts` 9, `chart-secondary-recovery.spec.ts` 78, `secondary-candle-reader.spec.ts` 3, `chart-analysis-page.compare.spec.ts` 20.
- `datafeed/` · `aggregate.spec.ts` 10, `quality/request-sequencer.spec.ts` 15, `session-bars.spec.ts` 32, `minute-prints.spec.ts` 3, `candle-reader.spec.ts` 21, `candle-recovery-pages.spec.ts` 16, `forming-bar.spec.ts` 15, `live-tick.spec.ts` 7, `live-tick.wick.spec.ts` 7, `feed-age.spec.ts` 10, `session-calendar.spec.ts` 20.
- `workspace/` · `modes/focus-session.spec.ts` 3.
- `compare/` · `synthetic.spec.ts` 7.
- `replay/` · `replay-controller.spec.ts` 8, `replay-controller.c23.spec.ts` 10.

**Measurements** · On 1m, 1h and 4h, the restored close stayed at 13.25 through an older push and moved to 13.5 on the next valid push. The spread retained 11 and advanced to 14 with one fresh leg. After repeated refreshes and a final 500 the replay cutoff was 10:00 UTC, previously 06:00. The 1m poll started 1 ms after the 08:00 confirmed opening, restored 3/3 closed rows through 08:03 with exact prices, volume, spread and UTC openings, and preserved the newer 08:04 close of 14.25. Return and the second routine poll added zero candle reads.

**In progress and blocked** · Turn 56 and both 09:15 fixes await operator review. The integrator owns combined builds, component tests, mocked browsers, accessibility, visuals, hashes and performance. No new combined measurements. Both flags still require 100% recoverable history and external counts, visible exposure, unchanged prices, UTC anchors and Pine hashes, zero unapproved requests, grabs or tickets, zero serious or critical axe findings, exact visuals and p95 frame/placement/inspector ≤20/3/100 ms. Last compiled page size was 21,492 bytes against 28 kB before the recovery menu. HEAP owns the outstanding +617,716 bytes in 20 minutes against no monotonic growth. Full P0 and P1 evidence and approval remain open.

## Turn 58 · C39 minute recovery on wake and between pages · 27 December 2026

**Done for review** · Pushed through `a1a72db14c6dc61064d5bc8d74d325bfc2fb8456` on `origin/wip/feat/chart-readability`. [REPORT](REPORT.md) records the failing tests and exact commits. Flag defaults, flag-off behaviour, order quote, ticket, ladder, order lines, Pine, trading-hours lookup, storage and styles are unchanged.

1. [Scheduled 1m recovery](READY-C39-focus-wake.md) · `b3b4abef` · The due Focus poll defers to the 300 ms catch-up, even if the scheduler receives visibility first. Before the fix 4/216 page cases failed. Passed 629/629 in 12 files.
2. [Access between pages](READY-C39-minute-page-access.md) · `434a6396` · Main, split and comparison charts recheck eligibility before continuing. Before the fix 6/230 page and 3/82 secondary cases sent one extra request. Passed 830/830 in 25 files.
3. [Retry after a reconnect](READY-C39-minute-reconnect-retry.md) · `a1a72db1` · Real 1m recovery stays pending after a failed or incomplete tab or hub catch-up, including before the first main load completes. An account-list update for the same reader preserves the read. A successful empty reply counts as quiet. Refusal, a new reader or a replacement load ends recovery. Before the fix 6/240 page cases failed.

**Tests** · 32 new cases. Counts below include the two preceding sets once.

**860/860** targeted tests in 27 files passed. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 operator rule. Both `tsc --noEmit` checks passed with `tsconfig.app.json` and `tsconfig.spec.json` before the code commit. Paths start at `src/app/features/chart-analysis/`.

- `pages/chart-analysis-page/` · `chart-analysis-page.compare.spec.ts` 20, `chart-analysis-page.history.spec.ts` 4, `chart-analysis-page.live.spec.ts` 30, `chart-analysis-page.route.spec.ts` 240, `chart-candle-recovery.spec.ts` 132, `chart-catch-up.spec.ts` 9, `chart-scheduler.spec.ts` 3, `chart-secondary-recovery.spec.ts` 82, `chart-session-store.spec.ts` 9, `chart-synthetic-recovery.spec.ts` 95, `secondary-candle-reader.spec.ts` 3.
- `datafeed/` · `aggregate.spec.ts` 10, `candle-feed.spec.ts` 49, `candle-reader.spec.ts` 21, `candle-recovery-pages.spec.ts` 16, `feed-age.spec.ts` 10, `forming-bar.spec.ts` 15, `live-tick.spec.ts` 7, `live-tick.wick.spec.ts` 7, `minute-prints.spec.ts` 3, `session-bars.spec.ts` 32, `session-calendar.spec.ts` 20.
- `workspace/modes/` · `focus-session.spec.ts` 3.
- `datafeed/quality/` · `request-sequencer.spec.ts` 15.
- `compare/` · `synthetic.spec.ts` 7.
- `replay/` · `replay-controller.c23.spec.ts` 10, `replay-controller.spec.ts` 8.

**Measurements** · In four mocked timing cases, zero candle reads at Return and during the first 299 ms of settlement, one at 300 ms and no repeat on the following poll. One delayed two-page read recovered 5,002/5,002 missed rows with exact OHLC, UTC, volume and spread, preserving the 1.255 live close. Active 403 and entitlement refusals blocked export and further polls. Nine changes at a page boundary caused zero stale continuation requests. A later 500 retried on the next visible live poll and preserved the 1.27 close. Hidden tabs and replay can delay recovery. An ongoing outage may require another attempt each minute.

**In progress and blocked** · Turns 56–58 await operator review. No new combined measurements. Builds, component tests, mocked browsers, accessibility, visuals, hashes and performance are with the integrator. Acceptance still requires 100% recoverable history and external counts, visible exposure, unchanged prices, UTC anchors and Pine hashes, zero unapproved requests, grabs or tickets, zero serious or critical axe findings, exact visuals and p95 frame/placement/inspector ≤20/3/100 ms. Last compiled page size before the recovery menu was 21,492 bytes against 28 kB. HEAP owns +617,716 bytes in 20 minutes against no monotonic growth. Full P0 and P1 evidence and operator approval remain open.

## Turn 59 · C39 navigation, Focus snapshots and a delayed 1m close · 27 December 2026

**Done for review** · Pushed through `667498076a644cc5bd1defe017a654d7b90112cb` on `origin/wip/feat/chart-readability`. [REPORT](REPORT.md) records the full SHAs, exact filters and failures on each parent. The first three commits answer the 09:53 note in order. The changes use `chart-readability`. Flag defaults, flag-off order behaviour, quote, ticket, ladder, order lines, storage and styles are unchanged.

1. [Date and replay loads](READY-C39-date-replay-navigation.md) · `2732307c` · Retained bars survive a 500. Pending jumps wait for the first valid series and survive account updates. A replacement load or loss of the reader or permission stops them. Before the fix, 8/253 page cases failed. Passed 693/693 in 15 files.
2. [Focus results and spread note](READY-C39-focus-pine-note.md) · `058774db` · Hold the latest landed results and note alongside each accepted snapshot. Return restores them even after an unsuccessful reselection. Before the fix, 9/267 failed. Passed 443/443 in 9 files.
3. [Tick replay interval](READY-C39-focus-tick-interval.md) · `8cd849ee` · A tick recording that is loading or failed now uses the held chart's interval to find its last closed bar. Before the fix, 4/271 failed. Passed 399/399 in 13 files.
4. [Delayed one-minute close](READY-C39-minute-delayed-close.md) · `b5835298` · A later closed row no longer ends a recovery while the confirmed cursor is behind a tick-only minute. Before the fix, 5/279 failed. Passed 807/807 in 21 files.
5. [Queued calendar date](READY-C39-queued-date-clock.md) · `66749807` · The date retains its UTC instant when the display clock changes during the first load. Before the fix, 1/281 failed. Passed 460/460 in 16 files.

**Tests** · 41 new cases in the route spec. Counts below use each file's latest passing run once.

**961/961** targeted tests passed in 33 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 rule. Both `tsc --noEmit` checks passed with `tsconfig.app.json` and `tsconfig.spec.json`. Paths start at `src/app/features/chart-analysis/`.

- `compare/` · `synthetic.spec.ts` 7.
- `datafeed/` · `aggregate.spec.ts` 10, `candle-feed.spec.ts` 49, `candle-reader.spec.ts` 21, `candle-recovery-pages.spec.ts` 16, `forming-bar.spec.ts` 15, `live-tick.spec.ts` 7, `live-tick.wick.spec.ts` 7, `minute-prints.spec.ts` 3.
- `datafeed/quality/` · `request-sequencer.spec.ts` 15.
- `pages/chart-analysis-page/` · `chart-analysis-page.history.spec.ts` 4, `chart-analysis-page.live.spec.ts` 30, `chart-analysis-page.route.spec.ts` 281, `chart-analysis-page.runs.spec.ts` 37, `chart-candle-recovery.spec.ts` 132, `chart-catch-up.spec.ts` 9, `chart-page-sections.spec.ts` 40, `chart-scheduler.spec.ts` 3, `chart-secondary-recovery.spec.ts` 82, `chart-session-store.spec.ts` 9, `chart-synthetic-recovery.spec.ts` 95, `secondary-candle-reader.spec.ts` 3.
- `replay/cut/` · `chart-projections.spec.ts` 8, `information-cut.spec.ts` 21.
- `replay/` · `replay-controller.c23.spec.ts` 10, `replay-controller.spec.ts` 8, `replay-cursor.spec.ts` 10, `replay-isolation.spec.ts` 1, `replay-navigation.spec.ts` 6, `replay-script-sessions.spec.ts` 7, `replay-status.spec.ts` 4, `tick-replay.spec.ts` 8.
- `workspace/modes/` · `focus-session.spec.ts` 3.

**Measurements** · Both navigation actions use one range and one warning at history exhaustion. A queued New York midnight remains 04:00 UTC after switching to UTC. Return restored the exact Pine array in eight cases with zero direct scheduler or Pine calls. At 10:40 UTC, a 1h return stopped at 10:00 and a 15m return at 10:15. No additional recording or candle reads at Return. In the mocked reader, the 1m cursor stayed at minute 5000 while 5001 was missing and 5002 was available, then reached 5003 with exact stored bars and the 1.31 live close intact. Zero additional requests over the next two polls. A permanently missing stored close can keep a retry due each visible live minute.

**In progress and blocked** · The 09:53 review closed the 09:15 items and accepted `8eabd6b1`, `a267357a` together with `5594dc41`, `17464d0e` and `5a97bd36`. Review of `d0399b9d` with the navigation fixes and turns 58–59 remains open. No combined measurements this turn. The page doubles cannot prove the full effect graph or Pine hashes. The integrator owns builds, component tests, mocked browsers, visuals, accessibility, hashes and performance. Acceptance still requires 100% recoverable history and external counts, visible exposure, identical prices, UTC anchors and Pine hashes, zero unapproved requests, grabs or tickets, zero serious or critical axe findings, exact visuals and p95 frame/placement/inspector ≤20/3/100 ms. Last compiled page size before the recovery menu was 21,492 bytes against 28 kB. HEAP owns +617,716 bytes over 20 minutes against no monotonic growth. P0 and P1 combined evidence and operator approval remain open.

## Turn 60 · C24 tick replay and Pine before the first close · 27 December 2026

**Done for review** · Pushed through `d58f6474c48d257f80beb742a10f5a56eb680ac0` on `origin/wip/feat/chart-readability`. [REPORT](REPORT.md) records both SHA values, test filters and failures before the changes. The first-bar work from turn 59 was in progress when the 10:20 operator review arrived. Both commits use `chart-readability`. Defaults, liveQuote, ticket, ladder, order lines, styles and storage are unchanged.

1. [Pine before the first close](READY-C24-pine-before-first-close.md) · `6d6acf04` · Explicit, quiet and deferred busy requests settle locally until a closed candle exists. The page distinguishes a missing replay head from live mode. Before the change 3/41 run tests issued an extra request. Passed 424/424 in 10 files.
2. [Tick replay before the first close](READY-C24-first-tick.md) · `d58f6474` · A tick clock can have zero closed bars. Only revealed ticks form the candle. Focus restores the exact clock with its recording or an interruption message. Ticks off pauses and waits for a forward step to enter bar mode. A second press cancels. Before the fix 23/307 page cases failed. Passed 511/511 in 19 files.

**Tests** · 34 new cases. Each file counts once using its latest successful run.

**579/579** targeted tests passed in 22 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 rule. The app and spec type checks passed with `tsc --noEmit` before the commit. Paths start at `src/app/features/chart-analysis/`.

- `pages/chart-analysis-page/` · `chart-analysis-page.history.spec.ts` 4, `chart-analysis-page.route.spec.ts` 311, `chart-analysis-page.runs.spec.ts` 41, `chart-page-sections.spec.ts` 40, `chart-session-store.spec.ts` 9.
- `replay/cut/` · `chart-projections.spec.ts` 8, `information-cut.spec.ts` 21.
- `replay/` · `paper-broker.spec.ts` 12, `replay-bookmarks.spec.ts` 4, `replay-controller.c23.spec.ts` 10, `replay-controller.spec.ts` 8, `replay-cursor.spec.ts` 10, `replay-isolation.spec.ts` 1, `replay-navigation.spec.ts` 6, `replay-script-sessions.spec.ts` 7, `replay-selection.spec.ts` 4, `replay-status.spec.ts` 4, `tick-replay.spec.ts` 8.
- `scripts/` · `live-bar.spec.ts` 27, `script-renderer.spec.ts` 36, `script-status.spec.ts` 5.
- `workspace/modes/` · `focus-session.spec.ts` 3.

**Measurements** · With the first 1h candle open at 10:00 UTC, changing future prices from 90 to 900 left the 10:40 view unchanged. Four recording states showed no candle. A tick at the head showed OHLC 1.23, volume 1. No closed head or eligible Pine result until the 11:00 close. Ten Focus cases kept the exclusive cutoff at 10:40:00.001 and issued zero additional recording, candle or intrabar reads on Return. Permission loss discarded the recording. The Pine engine sent zero requests before the first close for all three tested paths. The ordinary one-bar minimum and flag-off controls passed.

**In progress and blocked** · The 10:20 review closed all 09:53 findings. `d0399b9d` requires `2732307c` and `66749807`. The operator holds `b5835298` for unbounded recovery and reports a replay leak while an interval change is pending or has failed. Turn 60 awaits review. No new combined measurements. The integrator owns builds, component tests, mocked browsers, rendered Pine hashes, accessibility, visuals and performance. Required bars include 100% recoverable history and external counts, visible exposure, unchanged prices, UTC and Pine hashes, zero future marks, unapproved requests, grabs or tickets, zero serious or critical axe findings, exact visuals and p95 frame/placement/inspector ≤20/3/100 ms. Last compiled page size before the recovery menu was 21,492 bytes against 28 kB. HEAP owns +617,716 bytes over 20 minutes against no monotonic growth. Combined P0 and P1 evidence and operator approval remain open.

## Turn 61 · C39 stalled minute and C24 replay on held candles · 27 December 2026

**Done** · Pushed through `d28d84d41e5a0363b89125122412c3629268feac` on `origin/wip/feat/chart-readability`. [REPORT](REPORT.md#turn-61-reverse-proof) records the commits, failing filters and separate counts. The 10:20 review ran in order 1, 3, 2. Both changes use `chart-readability`. Flag defaults, liveQuote, ticket, ladder, order lines, storage and styles are unchanged.

1. [C39 stalled recovery](READY-C39-stalled-minute.md) · `b04df4a0` · The operator accepted this with `b5835298` at 10:36. Ship only together. Seven of 319 route cases failed before the fix. Passed 818/818 in 17 files.
2. [C24 held interval](READY-C24-held-interval.md) · `d28d84d4` · Replay reads the held interval for candle ends, cursor, Pine, status, seeks, Focus capture and the reload anchor. Includes the 10:35 item 3 first-bar case. Nine of 328 route cases failed before the fix. Passed 516/516 in 19 files including two more source controls.
3. [First-bar replay](READY-C24-first-tick.md) and [Pine](READY-C24-pine-before-first-close.md) · Rechecked `6d6acf04` and `d58f6474` after both changes. Passed 466/466 in nine files. Ticks off waited for a forward step. Focus Return restored the first tick clock with zero extra candle, intrabar or recording reads. The pair remains held for the other consumers and script resumption.

**Tests** · 19 new cases. Counts use the latest successful run of each file once.

**1085/1085** targeted tests passed in 36 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 rule. The app and spec type checks passed with `tsc --noEmit` before the commit. Paths start at `src/app/features/chart-analysis/`.

- `datafeed/` · `aggregate.spec.ts` 10, `candle-feed.spec.ts` 49, `candle-reader.spec.ts` 21, `candle-recovery-pages.spec.ts` 16, `forming-bar.spec.ts` 15, `live-tick.spec.ts` 7, `minute-prints.spec.ts` 3.
- `datafeed/quality/` · `request-sequencer.spec.ts` 15.
- `pages/chart-analysis-page/` · `chart-analysis-page.history.spec.ts` 4, `chart-analysis-page.live.spec.ts` 30, `chart-analysis-page.route.spec.ts` 330, `chart-analysis-page.runs.spec.ts` 41, `chart-candle-recovery.spec.ts` 132, `chart-catch-up.spec.ts` 9, `chart-page-sections.spec.ts` 40, `chart-scheduler.spec.ts` 3, `chart-secondary-recovery.spec.ts` 82, `chart-session-store.spec.ts` 9, `chart-synthetic-recovery.spec.ts` 95.
- `replay/cut/` · `chart-projections.spec.ts` 8, `information-cut.spec.ts` 21.
- `replay/` · `paper-broker.spec.ts` 12, `replay-bookmarks.spec.ts` 4, `replay-controller.c23.spec.ts` 10, `replay-controller.spec.ts` 8, `replay-cursor.spec.ts` 10, `replay-isolation.spec.ts` 1, `replay-navigation.spec.ts` 6, `replay-script-sessions.spec.ts` 7, `replay-selection.spec.ts` 4, `replay-status.spec.ts` 4, `tick-replay.spec.ts` 8.
- `scripts/` · `live-bar.spec.ts` 27, `script-renderer.spec.ts` 36, `script-status.spec.ts` 5.
- `workspace/modes/` · `focus-session.spec.ts` 3.

**Measurements** · A missing minute 5001 stayed provisional at 1.28 while history confirmed through 5000 and preserved later rows through 5005. After three successful stalls there were zero further reads over eight simulated hours. A reconnect filled the gap through 5006 while the live close stayed 1.32. A 500 and a null response consumed zero attempts. At 10:40 UTC, pending and failed interval changes preserved the 09:00 closed head on 1h and 10:00 on 15m. With no prior close, four recording states showed zero candles and one revealed tick gave OHLC 1.23 with volume 1. No future first candle or eligible Pine result appeared. The exclusive cutoff remained 10:40:00.001.

**In progress and blocked** · The 10:35 and 10:36 reviews arrived during the turn. The first-bar pair awaits fixes for the lab cutoff and script resumption. A successful change to a longer interval, a multi-step assistant action in tick mode and the minute open at tab return or reconnect need separate checks. No new combined measurements. The integrator owns builds, component tests, mocked browsers, rendered Pine hashes, accessibility, visuals and performance. Required bars include 100% recoverable history and external counts, visible exposure, unchanged prices, UTC and Pine hashes, zero future marks, unapproved requests, grabs or tickets, zero serious or critical axe findings, exact visuals and p95 frame/placement/inspector ≤20/3/100 ms. The last compiled page size before the recovery menu was 21,492 bytes against 28 kB. HEAP owns +617,716 bytes over 20 minutes against no monotonic growth. Combined P0 and P1 evidence and operator approval remain open.

## Turn 62 · C24 replay cutoffs and C39 minute open at return · 27 December 2026

**Done** · Pushed through `32a8423cf6df2cd4775a4263fe05bca3a90e128f` on `origin/wip/feat/chart-readability`. [REPORT](REPORT.md#turn-62-reverse-proof) gives the failing filters and [checks](REPORT.md#turn-62-checks). All changes use `chart-readability`. Flag defaults, liveQuote, ticket, ladder, order lines, storage, styles and the lab implementation are unchanged.

| Increment | Code SHA | Targeted checks |
| --- | --- | --- |
| [C24 first-close limits](READY-C24-first-clock-limits.md) | `b62847283eaf46bbf6725adfdcf1fa646feafd60` | 450/450 in 8 files |
| [C24 resume Pine](READY-C24-resume-pine.md) | `199352bbb5dbfe83b948b25505b0d8c57625c54b` | 482/482 in 11 files |
| [C24 interval switch](READY-C24-replay-switch-clock.md) | `3844202a843f57ddd874fc228d1b64e23e252754` | 403/403 in 9 files |
| [C24 Pine report cutoff](READY-C24-pine-close-boundary.md) | `6f5a861e20f89ec3d354364938ccb182caf977f1` | 478/478 in 8 files |
| [C24 assistant paper step](READY-C24-paper-step.md) | `e276732fc8d82d58c40b59b392e5e61b125f87d6` | 478/478 in 7 files |
| [C39 minute open at return](READY-C39-open-minute.md) | `e02422a67349129910573c2d65acc0bbfcf8b820` | 664/664 in 9 files |
| [C24 held symbol](READY-C24-held-symbol.md) | `d556c67443902c8f87fec62be460943d72ea8c85` | 398/398 in 7 files |
| [C24 replay during a load](READY-C24-replay-during-load.md) | `32a8423cf6df2cd4775a4263fe05bca3a90e128f` | 476/476 in 11 files |

**Tests** · Added 48 cases. Counted each file once using its latest successful run across these commits. Each READY note lists the checks for that commit.

**1024/1024** targeted tests passed in 33 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 rule. Both `tsc --noEmit` checks passed before the commit. Paths start at `src/app/features/chart-analysis/`.

- `./` · `chart-commands.spec.ts` 61.
- `datafeed/` · `candle-recovery-pages.spec.ts` 16, `forming-bar.spec.ts` 15.
- `lab/overlays/` · `overlay-geometry.spec.ts` 7.
- `lab/results/` · `results-model.spec.ts` 11.
- `lab/selection/` · `selection.spec.ts` 10.
- `pages/chart-analysis-page/` · `chart-analysis-page.editor.spec.ts` 10, `chart-analysis-page.history.spec.ts` 4, `chart-analysis-page.live.spec.ts` 30, `chart-analysis-page.route.spec.ts` 363, `chart-analysis-page.runs.spec.ts` 54, `chart-analysis-page.strategy.spec.ts` 5, `chart-candle-recovery.spec.ts` 132, `chart-catch-up.spec.ts` 9, `chart-page-sections.spec.ts` 40, `chart-scheduler.spec.ts` 3, `chart-session-store.spec.ts` 9, `chart-synthetic-recovery.spec.ts` 95.
- `replay/cut/` · `chart-projections.spec.ts` 9, `information-cut.spec.ts` 21.
- `replay/` · `paper-broker.spec.ts` 12, `replay-controller.c23.spec.ts` 10, `replay-controller.spec.ts` 8, `replay-cursor.spec.ts` 10, `replay-isolation.spec.ts` 1, `replay-navigation.spec.ts` 6, `replay-script-sessions.spec.ts` 7, `tick-replay.spec.ts` 8.
- `scripts/diagnostics/` · `bar-jump.spec.ts` 17.
- `scripts/` · `live-bar.spec.ts` 27, `script-run-state.spec.ts` 6, `script-status.spec.ts` 5.
- `workspace/modes/` · `focus-session.spec.ts` 3.

**Measurements** · At 10:40 UTC with zero closed bars, 4/4 recording states refused a later selection. The first editor and Tester bar jumps waited for 11:00. Six symbol and interval cases resumed exactly two scripts once each, with zero early requests. While switching from 15m to 1h at 10:20, zero replacement reports were eligible and zero strategy reads ran on held candles. At 10:30 the last closed hour opened at 09:00. The shorter-interval control kept the original opening. When history cannot provide a predecessor the chart pauses without a made-up close. In tick mode both directions of a two-bar assistant step were refused. The open paper trade filled only on the next recorded tick, 2 ms later.

At return, storage restored minute 5006 including its 1.05206 high and the 5007 live close stayed 1.37. Missing storage stopped after three unchanged successful reads. EURUSD replay advanced from 1.25 to 1.26 with zero USDJPY ticks or finer candles on held bars. No EURUSD recording crossed the successful USDJPY load, even when replay started during it. A rewind to 09:00 during a shorter-interval load preserved the 08:00 opening and ended at 08:15.

**In progress and blocked** · The operator accepted `d28d84d4` at 10:45. It remains held with `6d6acf04` and `d58f6474` until review of the first-close limits and script resumption. The 10:36 approval of `b5835298` with `b04df4a0` applies only to the pair. The new changes await review. No new combined measurements. The integrator owns the build, component tests, mocked browsers, Pine output hashes, axe, visuals and performance. The combined gates still require 100% recoverable history and external counts, visible exposure, unchanged prices, UTC and Pine output, zero future marks, unapproved requests, grabs or tickets, zero serious or critical axe findings, exact visuals and p95 frame/placement/inspector ≤20/3/100 ms. The last compiled page size before the recovery menu was 21,492 bytes against 28 kB. HEAP owns +617,716 bytes over 20 minutes against no monotonic growth. P0 and P1 combined evidence and approval remain open.

## Turn 63 · C24 linked replay, Pine steps and C39 page coverage · 27 December 2026

**Done** · Pushed through `9c08ecfb716f22a6e99b0afecc87ee99a19d98da` on `origin/wip/feat/chart-readability`. The linked replay checks and the five 11:17 items have targeted evidence. See [reverse proof](REPORT.md#turn-63-reverse-proof) and [checks](REPORT.md#turn-63-checks). All changes use `chart-readability`. Flag defaults, live order paths, storage and styles are unchanged.

| Increment | Code SHA | Targeted checks |
| --- | --- | --- |
| [C24 · Linked candle close at the tick clock](READY-C24-linked-tick-close.md) | `6fd20ed199801009386fd00ff18cfc505236fc82` | 421/421 in 6 files |
| [C24 · Bound Pine session reads in replay (held)](READY-C24-pine-session-window.md) | `03cdc9738ce9cea8633377d512e16cdfec187a4c` | 155/155 in 9 files |
| [C24 · Pause linked live scripts in replay](READY-C24-linked-pine-pause.md) | `4415804c455c43a8f9bf64bcc32fc51bb6797e09` | 561/561 in 8 files |
| [C24 · Reuse Pine sessions without lookahead](READY-C24-pine-safe-steps.md) | `b6089c77fd010a6bb8e7ad2ee590b406abe9e34b` | 146/146 in 6 files |
| [C24 · Keep the latest close on an interval switch](READY-C24-repeat-interval.md) | `d7bb9342988fd13768840383cb2f06f33b2a8230` | 390/390 in 4 files |
| [C24 · Explain why a Pine script is waiting](READY-C24-pine-wait-message.md) | `27717b1055e8b02d91a7f430caa292ff58e10d2a` | 95/95 in 4 files |
| [C24 · Price paper trades on the held symbol](READY-C24-held-paper-facts.md) | `3bc42ae2ca5f3d0d30d9509fadad170806a43c51` | 403/403 in 4 files |
| [C24 and C39 · Page wiring for tab return and linked Pine](READY-C24-C39-page-coverage.md) | `9c08ecfb716f22a6e99b0afecc87ee99a19d98da` | 530/530 in 6 files |

**Tests** · Added 29 cases. Each file counts once at its latest successful run across the eight commits. Each READY note lists its own checks.

**747/747** targeted tests passed in 25 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 rule. Both `tsc --noEmit` checks passed before each code commit. Paths start at `src/app/features/chart-analysis/`.

- `compare/` · `split-panels.spec.ts` 5.
- `datafeed/` · `instrument-facts.spec.ts` 16.
- `pages/chart-analysis-page/` · `chart-analysis-page.editor.spec.ts` 10, `chart-analysis-page.live.spec.ts` 30, `chart-analysis-page.route.spec.ts` 368, `chart-analysis-page.runs.spec.ts` 75, `chart-analysis-page.strategy.spec.ts` 5, `chart-catch-up.spec.ts` 9, `chart-linked-charts.spec.ts` 45, `chart-page-sections.spec.ts` 40, `chart-trade-timeline.spec.ts` 7.
- `replay/cut/` · `chart-projections.spec.ts` 9, `information-cut.spec.ts` 24.
- `replay/` · `paper-broker.spec.ts` 12, `replay-controller.c23.spec.ts` 10, `replay-controller.spec.ts` 8, `replay-cursor.spec.ts` 10, `replay-isolation.spec.ts` 1, `replay-navigation.spec.ts` 6, `replay-script-sessions.spec.ts` 7, `tick-replay.spec.ts` 8.
- `scripts/` · `live-bar.spec.ts` 27, `script-run-state.spec.ts` 6, `script-status.spec.ts` 5.
- `workspace/` · `chart-panels.spec.ts` 4.

**Measurements** · A tick one millisecond before a close now shows the earlier minute at 1.1 with volume 10 whether the future close is 1.2 or 7.5. Linked layers went 1 → 2 → 1 through the exact close and rewind with zero new script requests. Two late live responses were discarded. Each ordinary three-step replay used one session, three one-bar steps and zero full runs. Four lookahead or unknown-source cases each used zero sessions and full runs ending at 11:00, 12:00 and 13:00 UTC, with exactly 11, 12 and 13 bars.

A 1h → 15m → 1h round trip held 10:00 UTC in three reads including the initial load. Rewinding during loading kept 09:00. Pending and failed USDJPY reads kept the EURUSD paper entry at 1.25012 and P&L at −1.2 pips. The flag-off control retained 1.262. A tab return at 59.900 s captured the feed minute once before the 300 ms settle delay. One read recovered minute 5005 and two further minutes added no reads.

**Review status** · The [11:17 decision](OPERATOR.md) lifts the hold on `6d6acf04`, `d58f6474` and `d28d84d4`. These ship only with all eight turn 62 changes and `6fd20ed1`. Keep `b5835298` with `b04df4a0`. **Hold `03cdc973`** pending review of its correction `b6089c77`. The intermediate change treated ordinary Pine prefetch as execution and forced a full run per step. The correction restores incremental replay when the source is known and excludes `lookahead_on`. The linked pause and remaining 11:17 changes await review.

**In progress and blocked** · Combined evidence and operator approval are outstanding. The integrator owns the build, components, mocked browsers, visuals, accessibility and timings. No new combined measurements. Require zero future marks, writes from display controls, exposure grabs, tickets, required overlaps, clipped selections, serious or critical axe findings and visual differences. Require 100% history recovery and external counts, unchanged price, UTC and Pine hashes and p95 frame/placement/inspector ≤20/3/100 ms. The last compiled page measurement before the recovery menu was 21,492 bytes against 28 kB. HEAP owns the last recorded +617,716 bytes over 20 minutes against no monotonic growth. No P0/P1 completion marker.

## Turn 64 · C24 and C25 Pine replay, Focus and C39 delayed feeds · 27 December 2026

**Done** · Seven code commits through `fa4c8e6cbdec987fb7b2106e35a3af4c9737b5ed` are on `origin/wip/feat/chart-readability`. See [reverse proof](REPORT.md#turn-64-reverse-proof) and [checks](REPORT.md#turn-64-checks). The chart fixes use `chart-readability`. The operator’s 11:50 protection also covers the editor and monitors independently of that flag. Flag defaults, live order paths, storage and styles are unchanged.

**Review status** · The [11:35 and 11:50 instructions](OPERATOR.md) supersede the earlier lookahead rule. **Keep `03cdc973` and `b6089c77` on hold** pending the operator’s review of `85862a7e`. The separate preview change `fa4c8e6c` applies cleanly to `85862a7e` in a local three-way merge check. Keep `4415804c`, `d7bb9342`, `27717b10`, `3bc42ae2` and `9c08ecfb` together after `6fd20ed1`. Its twelve-change group from 11:17 and the `b04df4a0` plus `b5835298` pairing still apply.

| Increment | Code SHA | Targeted checks |
| --- | --- | --- |
| [C24 · Keep a replay step through a display change](READY-C24-pine-step-display.md) | `696423d59eb98c3548f4e6d51c3eec64e7396744` | 143/143 in 5 files |
| [C24 · Bound Pine requests and imported scripts](READY-C24-pine-request-sources.md) | `85862a7eb87829342a6b36923c747aef67e99333` | 131/131 in 5 files |
| [C24 · Release a pending Pine step on replay exit](READY-C24-exit-pine-step.md) | `2e861589d4669c9af90c31fd04bbef69a27fe5aa` | 169/169 in 6 files |
| [C24 and C39 · Local Pine cleanup on Return](READY-C24-C39-focus-pine-return.md) | `bb94b07790ea4f35d868e1807440591bff20573b` | 539/539 in 7 files |
| [C39 · Delayed feeds on visibility and hub reconnects](READY-C39-delayed-hub-return.md) | `9d096a9f9a198e7c4174b5be404a2a3bcb041277` | 409/409 in 4 files |
| [C24 and C25 · Keep a single calculation across a replay plot](READY-C24-C25-replay-inputs.md) | `905e551affbefbda99fe316175ce414e24f93f47` | 159/159 in 5 files |
| [C24 · Refuse unsafe Pine preview replay](READY-C24-pine-preview-source.md) | `fa4c8e6cbdec987fb7b2106e35a3af4c9737b5ed` | 148/148 in 4 files |

**697/697** targeted tests passed in 19 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 rule. Both `tsc --noEmit` checks passed before each commit.

- `src/app/features/chart-analysis/pages/chart-analysis-page/` · `chart-analysis-page.editor.spec.ts` 10, `chart-analysis-page.live.spec.ts` 30, `chart-analysis-page.route.spec.ts` 388, `chart-analysis-page.runs.spec.ts` 99, `chart-catch-up.spec.ts` 9, `chart-scheduler.spec.ts` 3, `chart-session-store.spec.ts` 9.
- `src/app/features/chart-analysis/replay/cut/` · `chart-projections.spec.ts` 9.
- `src/app/features/chart-analysis/replay/` · `replay-controller.c23.spec.ts` 10, `replay-isolation.spec.ts` 1, `replay-script-sessions.spec.ts` 7.
- `src/app/features/chart-analysis/scripts/` · `live-bar.spec.ts` 27, `realtime-truth.spec.ts` 9, `script-display.spec.ts` 14, `script-settings.spec.ts` 14, `warm-sessions.spec.ts` 13.
- `src/app/shared/pine-chart/api/` · `scripting-run.service.spec.ts` 8.
- `src/app/shared/pine-chart/replay/` · `replay-session.spec.ts` 34.
- `src/app/features/chart-analysis/workspace/modes/` · `focus-session.spec.ts` 3.

**Measurements** · With 20 candles loaded, each of five ordinary Pine controls opened one session, took three steps and ran zero times in full. Each of eleven restricted cases opened zero sessions and ran in full through 11:00, 12:00 and 13:00 UTC with exactly 11, 12 and 13 bars. Display changes preserved the 12-bar result and added zero full runs. An input mismatch used one bounded calculation and zero steps. On exit the visible script refreshed once before the old reply and the hidden script stayed at zero. A late answer added zero runs through 30 simulated seconds.

Across 14 Focus returns, ten simulated seconds added zero candle reads, full runs, opens, steps, stops, session ends or hub unsubscribes. An idle session can remain on the server until the next permitted cleanup. On a three-minute delayed feed, visibility and both hubs shared one settled read at 300 ms. One subsequent poll recovered the missing high, retained the newer close of 1.37 and ended polling for the next three minutes.

The preview guard refused seven starts and seven bookmark opens with zero session calls and the specified message in state. An ordinary indicator stepped five bars. A separate mocked service check made one explicit full run. Both preview hosts now share the chart’s source test. `RESTRICT_REPLAY_SOURCES` stays true until U185. This also affects source-less chart lab fixtures.

**In progress and blocked** · The integrator owns the combined build, components, mocked browser runs, visual comparisons, accessibility and timing measurements. The three new cases in `src/app/shared/pine-chart/replay/pine-replay.component.spec.ts` are type-checked and pending that run. The inline template parsed with zero errors. Operator approval and combined evidence are outstanding. Require zero future data, non-allowlisted requests from display actions, exposure grabs, tickets, required overlaps, clipped selections, serious or critical axe findings and visual differences. Require 100% historical recovery and external counts, unchanged price, UTC and Pine hashes and p95 frame/placement/inspector ≤20/3/100 ms. The last compiled page measurement before the recovery menu was 21,492 bytes against 28 kB. HEAP owns the recorded +617,716 bytes over 20 minutes against no monotonic growth. No new combined measurements or completion marker.

## Turn 65 · C24 and C25 Pine history and C39 reconnects and Focus · 27 December 2026

**Done** · Seven code commits through `fbae73a56cc9add909ff3286ed613f00a8d529b4` are on `origin/wip/feat/chart-readability`. These fixes use `chart-readability`. Flag defaults, live order paths, storage and styles are unchanged. See [reverse proof](REPORT.md#turn-65-reverse-proof) and [checks](REPORT.md#turn-65-checks).

**Review status** · Under the [11:35 and 11:50 instructions](OPERATOR.md), keep `03cdc973` and `b6089c77` on hold pending review of `85862a7e`. Review the independent preview guard `fa4c8e6c` separately. Keep the 11:17 group of twelve together, then `4415804c`, `d7bb9342`, `27717b10`, `3bc42ae2` and `9c08ecfb` together after `6fd20ed1`. Preserve the `b04df4a0` and `b5835298` pairing.

| Increment | Code SHA | Targeted checks |
| --- | --- | --- |
| [C24 and C25 · Cover history loaded during a Pine run](READY-C24-C25-pine-history.md) | `898fc21f78c600e4d5459e510fdb9ce6eb83307d` | 558/558 in 5 files |
| [C25 and C39 · Preserve newer Pine frames across reconnects](READY-C25-C39-warm-read.md) | `1f9377c0caf2d137e3cbd485da54b6f43b218594` | 175/175 in 5 files |
| [C39 · Recover both sides of the delayed minute boundary](READY-C39-staggered-wake.md) | `b44b0a4b8e0d3f442c92a49dc60b9187138b7fd8` | 450/450 in 5 files |
| [C24 and C25 · Extend available scripts independently](READY-C24-C25-independent-history.md) | `657948eb04cab6ce886b8bad94178953e2c52ed5` | 593/593 in 5 files |
| [C25 and C39 · Keep warm frames with their Pine calculation](READY-C25-C39-focus-reselection.md) | `6a0b3f95998def91f7fb99eaa118286238c4deb8` | 582/582 in 6 files |
| [C25 and C39 · Cancel pending Pine work when Return loses candle access](READY-C25-C39-focus-pine-access.md) | `cb32cec71370d28eec187d17cda8545667f6c8b5` | 621/621 in 7 files |
| [C25 and C39 · Keep Pine retries on the restored series](READY-C25-C39-focus-pine-retries.md) | `fbae73a56cc9add909ff3286ed613f00a8d529b4` | 627/627 in 7 files |

**671/671** targeted tests passed in 12 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 rule. Both `tsc --noEmit` checks passed before each commit.

- `src/app/features/chart-analysis/pages/chart-analysis-page/` · `chart-analysis-page.editor.spec.ts` 10, `chart-analysis-page.live.spec.ts` 30, `chart-analysis-page.route.spec.ts` 421, `chart-analysis-page.runs.spec.ts` 123, `chart-catch-up.spec.ts` 9, `chart-scheduler.spec.ts` 3, `chart-session-store.spec.ts` 9.
- `src/app/features/chart-analysis/scripts/` · `live-bar.spec.ts` 27, `realtime-truth.spec.ts` 9, `script-settings.spec.ts` 14, `warm-sessions.spec.ts` 13.
- `src/app/features/chart-analysis/workspace/modes/` · `focus-session.spec.ts` 3.

**Measurements** · A prepend during a slow run extended once to 2,300 bars through 11:00 UTC with length 14. Continuous ticks allowed the 1,800-bar extension at 600 ms. With two scripts, the first extended while the second still showed length 7. The second reached 1,702 bars with length 14 at the same close. After a refusal, an unrelated late result reached 2,100 bars. Across four Focus controls no temporary history extension fired in five seconds. The next deliberate prepend extended once.

Late warm replies preserved sequence 5, close 3 and plot value 3. A valid catch-up to sequence 7 produced close and plot value 9. At a three-minute delay, visibility and reconnects at 59.900 and 0.050 s shared one settled read. A reconnect after 450 ms replaced a pending read once. Stored minutes 5006 and 5007 both recovered with the newer 5008 close still 1.37. Three unchanged reads stopped recovery when the earlier minute never arrived.

After Return, four replacement warm sessions with pending or failed candle loads caused zero added candle reads, full runs, ends or hub unsubscribes over ten simulated seconds. Cleanup waits for a later full run or page disposal. Eight reader-change and licence-refusal cases left zero candles, results or pending requests. Six temporary-series cases preserved the saved results without retrying the old series. Four same-reader controls, including account list changes, retained the requested retry on the original series. Each case used three candle reads.

**In progress and blocked** · Operator review and combined evidence are outstanding. The integrator owns the build, component tests including the three preview host cases, mocked browser checks, accessibility, visual comparison and performance. Require zero future data, non-allowlisted requests from display actions, exposure grabs, tickets, required overlaps, clipped selections, serious or critical axe findings and visual differences. Require 100% historical recovery and external counts, identical price, UTC and Pine hashes and p95 frame/placement/inspector ≤20/3/100 ms. Last compiled page size before the recovery menu was 21,492 bytes against 28 kB. HEAP owns the recorded +617,716 bytes over 20 minutes against no monotonic growth. No new combined measurements or completion marker.

## Turn 66 · C25 Pine access and C39 delayed recovery · 27 December 2026

**Done** · Six fixes through `2dfd0d4fdc369f313c12095cca18d451846cdd42` on `origin/wip/feat/chart-readability`. Review `ad882aef` with `2dfd0d4f` to preserve already displayed plots when older history is refused. These fixes use `chart-readability`. No flag defaults, order paths, storage or styles changed. See [failing cases](REPORT.md#turn-66-reverse-proof) and [combined filters](REPORT.md#turn-66-checks).

**Review status** · Under the [11:35 and 11:50 instructions](OPERATOR.md), keep `03cdc973` and `b6089c77` on hold pending review of `85862a7e`. Review the independent preview guard `fa4c8e6c` separately. Keep the 11:17 group of twelve together, then `4415804c`, `d7bb9342`, `27717b10`, `3bc42ae2` and `9c08ecfb` together after `6fd20ed1`. Preserve the `b04df4a0` and `b5835298` pairing.

| Increment | Code SHA | Targeted checks |
| --- | --- | --- |
| [C25 and C39 · Bind full Pine runs to the original reader](READY-C25-C39-pine-request-reader.md) | `1628047dd9d8f6da2a23ecab7b9666c1f9b63e9b` | 245/245 in 5 files |
| [C25 and C39 · Suspend main chart Pine work on lost candle access](READY-C25-C39-pine-candle-access.md) | `ad882aef38d010e12006f1e72139103c2612747f` | 644/644 in 7 files |
| [C25 and C39 · Share a candle refusal across matching charts](READY-C25-C39-linked-pine-refusal.md) | `37d058334815e88e7783af52f54fcf03681ca800` | 662/662 in 6 files |
| [C39 · Keep delayed minutes when the account list changes](READY-C39-wake-account-refresh.md) | `678d52a93278e84181fef30d84cca88b7e0205ec` | 487/487 in 6 files |
| [C39 · Require a fresh page after a reader round trip](READY-C39-wake-reader-return.md) | `40c6ef1c6f4cccc553dd955e40784895761ee980` | 625/625 in 7 files |
| [C25 and C39 · Preserve Pine plots when older history is refused](READY-C25-C39-held-pine-plots.md) | `2dfd0d4fdc369f313c12095cca18d451846cdd42` | 676/676 in 7 files |

**848/848** targeted tests passed in 18 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 rule. Both `tsc --noEmit` checks passed before each commit.

- `src/app/features/chart-analysis/compare/` · `split-panel-recovery.spec.ts` 24.
- `src/app/features/chart-analysis/pages/chart-analysis-page/` · `chart-analysis-page.compare.spec.ts` 20, `chart-analysis-page.editor.spec.ts` 10, `chart-analysis-page.history.spec.ts` 4, `chart-analysis-page.live.spec.ts` 30, `chart-analysis-page.route.spec.ts` 438, `chart-analysis-page.runs.spec.ts` 133, `chart-catch-up.spec.ts` 9, `chart-linked-charts.spec.ts` 51, `chart-scheduler.spec.ts` 3, `chart-session-store.spec.ts` 9, `secondary-candle-reader.spec.ts` 3.
- `src/app/features/chart-analysis/replay/cut/` · `chart-projections.spec.ts` 9.
- `src/app/features/chart-analysis/scripts/` · `live-bar.spec.ts` 27, `script-renderer.spec.ts` 36, `script-status.spec.ts` 5, `warm-sessions.spec.ts` 13.
- `src/app/features/chart-analysis/workspace/` · `workspace-state.spec.ts` 24.

**Measurements** · In the refusal and reader-change cases no active main results or warm reads survive. Over ten simulated seconds the cancelled work adds zero retry, history, end-session or hub unsubscribe calls. A successful reload by the original reader restores length 14 and precision 3, or length 25 after selecting a replacement layout. A different reader makes zero runs from the old layout. Matching linked calculations stop while an unrelated USDJPY result still lands.

Four older-history entitlement cases preserve the original reader’s displayed Pine result byte for byte, with close 2 and plot value 2. A general 403, lost permission or another reader sees zero held plots. The snapshot is discarded on reload. The browser comparison of the complete candle, price, Pine and exposure snapshot remains with the integrator. Detached session cleanup may wait until a later full run or disposal.

With a three-minute delay, account changes around visibility and reconnect at 59.900 and 0.050 seconds recover both stored minutes 5006 and 5007. Minute 5008 keeps close 1.37. Four further minutes add zero reads. With a reader change, refusal or failed retry, the cursor stays at 5003 for four minutes with zero recovery reads. An accepted page establishes 5012. Export review requires fresh candles after A → B → A.

**In progress and blocked** · Operator review and combined evidence are outstanding. The integrator owns the build, component tests including the three preview host cases, mocked browser checks, accessibility, visual comparison and performance. Require zero future data, non-allowlisted requests from display actions, exposure grabs, tickets, required overlaps, clipped selections, serious or critical axe findings and visual differences. Require 100% historical recovery and external counts, identical price, UTC and Pine hashes and p95 frame/placement/inspector ≤20/3/100 ms. Last compiled page size before the recovery menu was 21,492 bytes against 28 kB. HEAP owns the recorded +617,716 bytes over 20 minutes against no monotonic growth. No new combined measurements or completion marker.

## Turn 67 · C24, C25 and C39 Pine session ownership and linked retries · 27 December 2026

**Done** · Five fixes through `4e891cc17f3516c7f57b6512e9f916ce9b74a2fd` on `origin/wip/feat/chart-readability` cover live Pine frames, replay steps, session cleanup, reconnects and manual retries on linked charts. All use `chart-readability`. Flag defaults, order paths, storage and styles are unchanged. See [failing cases](REPORT.md#turn-67-reverse-proof) and [combined checks](REPORT.md#turn-67-checks).

**Review status** · [The 12:58 review](OPERATOR.md) accepted all of turn 66. Keep `1628047d`, `ad882aef`, `37d05833`, `678d52a9`, `40c6ef1c` and `2dfd0d4f` together in that order after `fbae73a5`. Review the five changes below together with the prior filters. Under the [11:35 and 11:50 instructions](OPERATOR.md), keep `03cdc973` and `b6089c77` on hold pending review of `85862a7e`. Review the independent preview guard `fa4c8e6c` separately. Keep the 11:17 group of twelve together, then `4415804c`, `d7bb9342`, `27717b10`, `3bc42ae2` and `9c08ecfb` together after `6fd20ed1`. Preserve the `b04df4a0` and `b5835298` pairing.

| Increment | Code SHA | Targeted checks |
| --- | --- | --- |
| [C25 and C39 · Check candle access on live Pine updates](READY-C25-C39-warm-reader.md) | `8d4f9586dd48b9efecc0274d7169859d0e20a40c` | 635/635 in 5 files |
| [C24 and C25 · Bind Pine replay steps and cleanup to their reader](READY-C24-C25-replay-session-reader.md) | `69dfd71e5c4180771c0e69f606fe4752a02d3559` | 641/641 in 5 files |
| [C25 and C39 · Retire live Pine sessions without crossing readers](READY-C25-C39-session-cleanup.md) | `05f36fa120b6c17d8365d28265108790ddf956e3` | 681/681 in 7 files |
| [C25 and C39 · Recheck the Pine reader on hub reconnect](READY-C25-C39-hub-rejoin.md) | `897ef80222bcec824714ae82724caa601439817a` | 638/638 in 5 files |
| [C24 and C25 · Keep linked Pine definitions with their reader](READY-C24-C25-linked-script-reader.md) | `4e891cc17f3516c7f57b6512e9f916ce9b74a2fd` | 311/311 in 7 files |

**874/874** targeted tests passed in 17 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 rule. Both `tsc --noEmit` checks passed before each commit.

- `src/app/core/realtime/` · `scripting-realtime.service.spec.ts` 7.
- `src/app/features/chart-analysis/compare/` · `split-panel-recovery.spec.ts` 24.
- `src/app/features/chart-analysis/pages/chart-analysis-page/` · `chart-analysis-page.compare.spec.ts` 20, `chart-analysis-page.editor.spec.ts` 10, `chart-analysis-page.live.spec.ts` 30, `chart-analysis-page.route.spec.ts` 439, `chart-analysis-page.runs.spec.ts` 170, `chart-analysis-page.split.spec.ts` 12, `chart-catch-up.spec.ts` 9, `chart-linked-charts.spec.ts` 57.
- `src/app/features/chart-analysis/replay/cut/` · `chart-projections.spec.ts` 9.
- `src/app/features/chart-analysis/replay/` · `replay-script-sessions.spec.ts` 10.
- `src/app/features/chart-analysis/scripts/` · `live-bar.spec.ts` 27, `realtime-truth.spec.ts` 9, `warm-sessions.spec.ts` 13.
- `src/app/features/chart-analysis/workspace/` · `chart-panels.spec.ts` 4, `workspace-state.spec.ts` 24.

**Measurements** · Ten changes of warm-session access before the page effect left the plot intact with zero new reads, retries, ends or unsubscribes. Same-reader and flag-off controls reached sequence 4 and value 7. The mocked hub made zero stale joins, including a fallback after permission loss. The unaffected room rejoined once.

Ten replay cases kept the original result, released the scheduler ticket and sent zero unauthorized full runs or session stops. Late opens sent zero steps. Same-reader and flag-off controls reached bar 11 with value 7. A different reader stepped and stopped only the new session. The replacement layout waited for fresh candles and ran `plot(high)` with length 32. The prior warm id was forgotten once without an end call or hub unsubscribe.

Four linked retry cases kept the request count at one, with no shared plot or previous name, inputs, source or diagnostics on the new reader’s row. The owner retained `plot(low)` and length 27. Returning to that reader and the flag-off control each accepted the second request. These checks cover execution and on-screen projection. Whole-layout saves and local cache ownership still need a separate test.

**In progress and blocked** · The new 12:58 instructions are for the next turn. Session ids that cannot safely be released under current credentials are left to expire on the engine. Detached same-reader cleanup still waits for a later script operation or teardown. Prompt cleanup remains open under item 5. No heap improvement is claimed.

Operator review and combined evidence are outstanding. The integrator owns the build, component tests including the three preview host cases, mocked browser checks, accessibility, visual comparison and performance. Require zero future data, non-allowlisted requests from display actions, exposure grabs, tickets, required overlaps, clipped selections, serious or critical axe findings and visual differences. Require 100% historical recovery and external counts, identical price, UTC and Pine hashes and p95 frame/placement/inspector ≤20/3/100 ms. Last compiled page size before the recovery menu was 21,492 bytes against 28 kB. HEAP owns the recorded +617,716 bytes over 20 minutes against no monotonic growth. No new combined measurements or completion marker.

## Turn 68 · C15, C24, C25, C26 and C39 layout and Pine reader boundaries · 27 December 2026

**Done** · Nine increments through `b0dc74d7d2fc40e84e547ec93abaaadea1deda8d` on `origin/wip/feat/chart-readability` cover whole-layout ownership, paused and explicit Pine scripts, waiting pairs, idle session cleanup, linked-pane lookups and the shared catalog. The first five address the 12:58 review. The 13:15 hub extension is covered in `863e3d3c`. The next three cover linked layouts, saved-script notifications and the removal-first choice for a paused duplicate. Service tests then exposed an additional cross-reader catalog problem, fixed in the last commit. All use `chart-readability`. No flag defaults, global styles, order code or storage keys changed. See [regression evidence](REPORT.md#turn-68-reverse-proof) and [combined filters](REPORT.md#turn-68-checks).

**Review status** · [The 13:15 review](OPERATOR.md) accepted turn 67. Keep `8d4f9586`, `69dfd71e`, `05f36fa1`, `897ef802` and `4e891cc1` together in that order after `2dfd0d4f`. Keep the turn 66 group `1628047d`, `ad882aef`, `37d05833`, `678d52a9`, `40c6ef1c` and `2dfd0d4f` in order after `fbae73a5`. Preserve the prior review groups and holds for `03cdc973`, `b6089c77`, `85862a7e`, `fa4c8e6c`, the 11:17 group, the five commits after `6fd20ed1`, and the `b04df4a0` and `b5835298` pairing.

| Increment | Code SHA | Targeted checks |
| --- | --- | --- |
| [C15 · Keep whole layouts with their reader](READY-C15-layout-reader.md) | `2fb816106c649f6bbcfd8180a3dbb15fdae6aeb0` | 134/134 in 1 file |
| [C25 and C39 · Show paused scripts until Reload](READY-C25-C39-pause-rows.md) | `a4726cf4ce6eb6e1317623980d30163ab8264f35` | 480/480 in 3 files |
| [C25 · Retain explicit Pine requests without candle access](READY-C25-explicit-pause.md) | `246450217d6eca3df7ee8d7d69ead81bc4eea494` | 647/647 in 5 files |
| [C25 and C26 · Resume Pine on the first accepted synthetic bars](READY-C25-C26-synthetic-resume.md) | `8dbcbf720f45850390bd9ab1821c3c845a5cf8e0` | 634/634 in 3 files |
| [C24 and C25 · Release idle Pine sessions and rooms](READY-C24-C25-idle-sessions.md) | `863e3d3c617e115a776c6a14493ce639310122b2` | 654/654 in 5 files |
| [C15 · Verify linked script ownership through layout capture](READY-C15-linked-layout-reader.md) | `83cde651fbc9e512adf2307e63a9a49eeba4ce45` | 175/175 in 4 files |
| [C25 and C39 · Limit saved-script refresh to the owning reader](READY-C25-C39-saved-script-lookup.md) | `c95b9d189da17e755e1af1015a57f742d5a74d7b` | 275/275 in 5 files |
| [C25 · Explain a blocked linked script addition](READY-C25-linked-script-add.md) | `15e2960c7df469178ee138322e30116d8e0dd6fa` | 278/278 in 4 files |
| [C25 · Keep the shared Pine catalog with its reader](READY-C25-script-catalog-reader.md) | `b0dc74d7d2fc40e84e547ec93abaaadea1deda8d` | 310/310 in 4 files |

Each spec counts once at its latest tested revision. Per-commit totals overlap. Final verification at `b0dc74d7` passed 518/518 across Route, live, compare, warm sessions and catch-up.

**1102/1102** targeted tests passed in 23 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 rule. Both `tsc --noEmit` checks passed before each commit.

- `src/app/core/realtime/` · `scripting-realtime.service.spec.ts` 9.
- `src/app/features/chart-analysis/pages/chart-analysis-page/` · `chart-analysis-page.compare.spec.ts` 20, `chart-analysis-page.editor.spec.ts` 10, `chart-analysis-page.live.spec.ts` 30, `chart-analysis-page.overlays-persist.spec.ts` 3, `chart-analysis-page.route.spec.ts` 446, `chart-analysis-page.runs.spec.ts` 201, `chart-analysis-page.split.spec.ts` 12, `chart-analysis-page.strategy.spec.ts` 5, `chart-catch-up.spec.ts` 9, `chart-linked-charts.spec.ts` 61, `chart-scheduler.spec.ts` 3, `chart-session-store.spec.ts` 9.
- `src/app/features/chart-analysis/replay/` · `replay-script-sessions.spec.ts` 10.
- `src/app/features/chart-analysis/scripts/` · `chart-script.service.spec.ts` 38, `script-changes.spec.ts` 4, `script-renderer.spec.ts` 36, `script-settings.spec.ts` 14, `script-status.spec.ts` 5, `warm-sessions.spec.ts` 13.
- `src/app/features/chart-analysis/workspace/` · `chart-panels.spec.ts` 4, `workspace-state.spec.ts` 24, `workspace-sync.service.spec.ts` 136.

**Measurements** · Under the mock, tenant and person switches left the other cache byte-identical. No stale create, update, unload save, previous-version copy or foreign-only script lookup occurred. A mixed script id produced one lookup and updated only the owned row. A shared list request still serves a same-reader refresh. No second legacy upload, old-reader input write or cross-reader draft deletion occurred after the switch.

Retained Pine results kept their object identity and serialized bytes. Paused status appeared on the retained layer and studies row and cleared on an accepted same-reader reload. Foreign names remained hidden. An explicit request without access sent zero runs and surfaced the error. Uncompiled updates wait in memory and a failed edit restores the original definition. The first accepted spread, ratio or session bars resumed once. Permission loss, reader change and a replacement request resumed zero times.

The seven idle cases accepted zero late frames and retained zero old hub rooms. While Focus Return was restoring the view there were zero session requests. At the first settled one-second visible-page maintenance tick the owning reader unsubscribed, ended the warm session and stopped replay exactly once. A different reader sent zero prior ids. A hidden foreign room closed locally. Same-reader network maintenance waits for visibility in a hidden tab. Sessions that cannot be released under the current credentials must expire server-side. Heap retention was not measured.

**In progress and blocked** · The integrator owns the combined build, component run including the new `chart-studies-strip.component.spec.ts` assertions and three previous preview cases, mocked browser checks, visual comparison, accessibility and performance. Operator review and sign-off remain open. Require zero future data, disallowed requests from display actions, exposure grabs, tickets, required overlaps, clipped selections, serious or critical axe findings and visual differences. Require 100% historical recovery and external counts, identical price, UTC and Pine hashes and p95 frame/placement/inspector ≤20/3/100 ms. The prior compiled chart page was 21,492 bytes before the recovery menu, against 28 kB. No stylesheet changed this turn. HEAP still owns the recorded +617,716 bytes over 20 minutes against no monotonic growth. No new combined measurements or completion marker.

## Turn 69 · C13, C15, C25 and C39 reader changes and pending saves · 27 December 2026

**Done** · Eight increments through `cadddc95a362f77b570dfb3135adff103bb47b57` on `origin/wip/feat/chart-readability`. Five isolate Pine inputs, draft timers, editor buffers, dialogs and recovery requests. After those five, the three items from the [13:46 operator review](OPERATOR.md) were completed in order. The shared storage identity now follows a successful BFF switch before announcement and navigation. The chart checks use `chart-readability`. No flag defaults, live quotes, tickets, order lines, ladder, storage keys or styles changed.

**Early release** · [`2a00dc90`](READY-C15-C39-tenant-switch.md) applies directly on `fa4c8e6c` plus `2fb81610`, without any later commit. A temporary Git index confirmed clean patch application. The auth and workspace services and the new spec matched the tested files byte for byte. The 166 tests for this increment ran on the working branch. The operator owns the release.

**Review order** · The operator accepted the turn 68 sequence `2fb81610`, `a4726cf4`, `24645021`, `8dbcbf72`, `863e3d3c`, `83cde651`, `c95b9d18`, `15e2960c`, `b0dc74d7` after `4e891cc1`. Preserve earlier review groups and holds, with the early pair above as directed. The new commits await review.

| Increment | Code SHA | Targeted checks |
| --- | --- | --- |
| [C25 and C39 · Pine Settings after a reader change](READY-C25-C39-settings-reader.md) | `11142b137c30ba212a0c45bb0a7382cfc1bcc4f6` | 233/233 in 4 files |
| [C25 and C39 · Editor draft autosave](READY-C25-C39-draft-owner.md) | `18b1082f5f4a61215747bc2ed1c30eda8f7cce4b` | 50/50 in 2 files |
| [C25 and C39 · Editor source and buffer isolation](READY-C25-C39-editor-owner.md) | `90c131a349bce3c4c089394d5c800515d775f328` | 678/678 in 4 files |
| [C25 and C39 · Retire Pine editor dialogs and replies](READY-C25-C39-editor-dialogs.md) | `0724021fe2f1d36eb5cbe825eb33c0b45d80fb9f` | 83/83 in 3 files |
| [C25 and C39 · Pine input recovery requests](READY-C25-C39-input-recovery.md) | `abb6c6ee6f1bed0d481c64aa11e561324bc238df` | 346/346 in 4 files |
| [C15 and C39 · Switch the storage reader before leaving](READY-C15-C39-tenant-switch.md) | `2a00dc904d38a10a62dedccdf962e1afa85f855e` | 166/166 in 4 files |
| [C13, C15 and C39 · Drawing and preference saves](READY-C13-C15-chart-save-reader.md) | `3114c6ab8d579b485206d08e9a04639104948c4c` | 99/99 in 6 files |
| [C15 · Resume a pending layout save after session recovery](READY-C15-session-save-recovery.md) | `cadddc95a362f77b570dfb3135adff103bb47b57` | 193/193 in 4 files |

The per-commit counts overlap. The totals below count each file once at its latest tested revision. Final verification at `cadddc95` passed 560/560 in app storage, drawing groups, Settings, the chart script service, editor and route specs.

**1188/1188** targeted tests passed across 24 files. Each ran alone under the 23:58 rule with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Both app and spec `tsc --noEmit` checks passed before each commit.

- `src/app/core/auth/` · `auth.service.spec.ts` 15, `expected-tenant.interceptor.spec.ts` 12.
- `src/app/core/storage/` · `app-storage.spec.ts` 11.
- `src/app/features/chart-analysis/drawings/` · `drawing-infra.spec.ts` 44, `drawing-panes.spec.ts` 17.
- `src/app/features/chart-analysis/drawings/ui/` · `drawing-groups.spec.ts` 7.
- `src/app/features/chart-analysis/pages/chart-analysis-page/` · `chart-analysis-page.dock.spec.ts` 11, `chart-analysis-page.editor.spec.ts` 20, `chart-analysis-page.live.spec.ts` 30, `chart-analysis-page.route.spec.ts` 446, `chart-analysis-page.runs.spec.ts` 201, `chart-analysis-page.strategy.spec.ts` 5, `chart-linked-charts.spec.ts` 61.
- `src/app/features/chart-analysis/scripts/` · `chart-script.service.spec.ts` 54, `script-input-templates.spec.ts` 5, `script-settings.spec.ts` 22.
- `src/app/features/chart-analysis/scripts/diagnostics/` · `revision-compare.spec.ts` 14.
- `src/app/features/chart-analysis/workspace/` · `chart-prefs.service.spec.ts` 8, `chart-save-reader.spec.ts` 20, `tenant-switch.spec.ts` 3, `workspace-state.spec.ts` 24, `workspace-sync.service.spec.ts` 146.
- `src/app/features/chart-analysis/workspace/modes/` · `mode-store.service.spec.ts` 7.
- `src/app/features/scripting/shared/` · `draft-store.spec.ts` 5.

**Measurements** · The real AuthService with mocked HTTP sent zero stale layout updates, creates or unload saves after a successful switch. Returning to the first organisation recovered the byte-identical dirty cache. A failed switch left the original save intact. Drawing and preference tests recorded zero stale sends or changes to the next reader’s cache. Reopening as the owner sent one batch containing the deletion and the new drawing. Session gaps of 1.6 and 35 seconds recovered once for the same reader. Display-only fit edits sent zero creates or updates across v1, v2, v3 and v4.

Same-id Pine tests kept source, saved inputs, drafts and late failures with their reader. A stale recovery started zero further requests. A same-reader validation retry preserved the three expected requests. The last 800 ms of local typing can be lost on a switch. Previously sent requests can still finish on the server. Full navigation is the reset for drawing and preference stores. The layout retry uses a local timer backed off to at most 30 seconds while the session is unavailable.

See [the failures before each fix](REPORT.md#turn-69-reverse-proof) and [combined filters](REPORT.md#turn-69-checks).

**In progress and blocked** · No combined result for this candidate is recorded. The integrator owns the combined build, component runner, mocked browser safety, accessibility, Linux visual comparison and performance checks. The new component assertions were type-checked only. Require zero future data, disallowed requests from display actions, exposure grabs, tickets, required overlaps, clipped selections, serious or critical axe findings and visual differences. Require 100% history recovery and external counts, identical price, UTC and Pine hashes and p95 frame, placement and inspector ≤20/3/100 ms. The last compiled page size before the recovery menu was 21,492 bytes against 28 kB. No stylesheet changed. HEAP retains the prior +617,716 bytes over 20 minutes against no monotonic growth. Operator sign-off is open. No new combined measurement or completion marker.

## Turn 70 · C12, C13, C15, C25 and C39 · 27 December 2026

**Done** · Seven increments through `83044ee0cf02bae1b625500f51195e38776f1b79` on `origin/wip/feat/chart-readability`. The first two cover C39 after `strategies.read` changes without a change of person. The [14:09 review](OPERATOR.md) then ran in the requested order of 4, 1, 2 and 3. The final change makes the page observe the chart service’s permission check while the Pine editor is closed. Everything is behind `chart-readability`. No flag defaults, order paths, price or timestamp calculations, Pine rendering, storage keys or styles changed.

**Review order** · The operator accepted turn 69. `2a00dc90` and `3114c6ab` go early with `2fb81610`. After `b0dc74d7` follow `11142b13`, `18b1082f`, `90c131a3`, `0724021f`, `abb6c6ee` and `cadddc95` in order. The operator closed turn 66 item 1 and turn 68 items 1–3. The seven increments below await review. Keep the Pine changes together and apply the shared retry helper before the watchlist change.

| Increment | Code SHA | Targeted unit checks |
| --- | --- | --- |
| [C25 and C39 · Retire saved Pine requests on permission loss](READY-C25-C39-history-grant.md) | `10b175fe0cd276bc61884efb0eac8cba2c0e5529` | 128/128 in 4 files |
| [C25 and C39 · Pine editor and Settings after a permission refresh](READY-C25-C39-script-access.md) | `2851471562653461ac7fb7cd28ae9555c9efa696` | 783/783 in 6 files |
| [C13 · Keep a pending drawing deletion off the chart](READY-C13-delete-merge.md) | `b9e1179d3fd5476930cc3e6bf492915e561244ab` | 86/86 in 3 files |
| [C25 and C39 · Preserve the last local edit during a switch](READY-C25-C39-draft-key.md) | `9f0cd20ce570c8f60786b224479e7e3a47c8848f` | 95/95 in 3 files |
| [C13 and C15 · Resume drawing and preference saves after a session gap](READY-C13-C15-save-gap.md) | `55f16f148d0db3bae7ebc0926050586347b71f6a` | 126/126 in 6 files |
| [C12 and C39 · Guard watchlist timers and panel close](READY-C12-C39-watchlist-reader.md) | `59bd6b4dc60eb3aa07a2dcc3bf6c96da5deb6e9b` | 132/132 in 5 files |
| [C25 and C39 · Share the saved script permission check with the page](READY-C25-C39-shared-grant.md) | `83044ee0cf02bae1b625500f51195e38776f1b79` | 790/790 in 5 files |

**1226/1226** across 24 files, counting each file at its latest tested revision. The table counts overlap. **1196/1196** are unit cases in 22 files and **30/30** are component cases in 2 files. Each unit file ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Both app and spec `tsc --noEmit` checks passed before each code commit.

- `src/app/core/storage/` · `app-storage.spec.ts` 11.
- `src/app/features/chart-analysis/dialog/` · `indicators-dialog.delete.spec.ts` 3.
- `src/app/features/chart-analysis/drawings/` · `drawing-infra.spec.ts` 44, `drawing-panes.spec.ts` 17.
- `src/app/features/chart-analysis/pages/chart-analysis-page/` · `chart-analysis-page.dock.spec.ts` 11, `chart-analysis-page.editor.spec.ts` 25, `chart-analysis-page.route.spec.ts` 446, `chart-analysis-page.runs.spec.ts` 212.
- `src/app/features/chart-analysis/scripts/` · `chart-script.service.spec.ts` 79, `script-input-templates.spec.ts` 5, `script-settings.spec.ts` 28.
- `src/app/features/chart-analysis/scripts/diagnostics/` · `revision-compare.spec.ts` 14.
- `src/app/features/chart-analysis/watchlist/` · `watchlist-columns.spec.ts` 11, `watchlist-view-prefs.spec.ts` 18, `watchlist.model.spec.ts` 17, `watchlist.service.spec.ts` 39.
- `src/app/features/chart-analysis/workspace/` · `chart-prefs.service.spec.ts` 8, `chart-save-reader.spec.ts` 47, `tenant-switch.spec.ts` 3, `workspace-sync.service.spec.ts` 146.
- `src/app/features/chart-analysis/workspace/modes/` · `mode-store.service.spec.ts` 7.
- `src/app/features/scripting/shared/` · `draft-store.spec.ts` 5.

The two component files requested in the 14:09 review passed individually at `83044ee0` in jsdom. The command was `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file> --config vitest.components.config.mts`.

- `src/app/features/chart-analysis/scripts/` · `script-editor-panel.component.spec.ts` 24.
- `src/app/features/scripting/shared/` · `script-choice-dialog.component.spec.ts` 6.

At `83044ee0` the additional workspace sync, chart save, watchlist service, dock and input-template checks passed 248/248. Angular parsed all three edited templates with zero errors. No build or browser was run.

**Measurements** · The page and real chart service rejected the stale history reply and dropped the old fallback after a permission loss and regrant. An unchanged grant kept the cached script and delivered one reply. The editor uses the existing Pine Logs permission because it can reopen private drafts and saved history. Losing market data alone does not remove editor access.

The mock recorded zero cross-reader drawing, preference or watchlist writes. A waiting drawing delete produced zero upserts after the next list. The first reader kept the final scheduled Pine edit with zero remote saves and the other reader’s two drafts stayed byte-identical. Checks covered drawing timers through a five-second interruption and preferences through a 17-second interruption. Each resumed once for the same reader. A delayed drawing acknowledgement did not send the batch again. An old preference list arriving after save preserved the newer local choice. The watchlist default was created once, with one follow-up update for a second edit to the assigned id.

**Limits** · Session recovery checks the local namespace after 1.5 seconds, then doubles the delay up to 30 seconds. A different signed-in reader ends the wait. The stores rely on full navigation to change people or organisations. A request already sent may still finish at the server. Unsaved watchlist edits remain in memory. Browser draft quota and size limits still apply.

See [the regression evidence](REPORT.md#turn-70-reverse-proof) and [combined filters](REPORT.md#turn-70-checks).

**In progress and blocked** · The integrator has not recorded a combined result for this candidate. The combined build, mocked browser safety and keyboard journeys, Linux comparisons, axe, timing and sustained checks remain open. Require zero future data, disallowed non-GETs, exposure grabs, tickets, required overlaps, clipped selections, serious or critical axe findings and visual differences. Require 100% external counts and history recovery, identical price, UTC and Pine hashes, and frame, placement and inspector p95 ≤20/3/100 ms. The last compiled page size before the recovery menu was 21,492 bytes against 28 kB. No new size measurement. HEAP still has the earlier +617,716 bytes over 20 minutes against no monotonic growth. Operator review and completion authority remain open.

## Turn 71 · C25 and C39 · 27 December 2026

**Done** · Five increments through `ea07006dcc939812ef19bf8f548fd9eb0619cf47` on `origin/wip/feat/chart-readability` cover Pine history, revision comparison, Settings point picks and editor actions across script changes within one signed-in session. They use `chart-readability`. No flag defaults, live order paths, styles, storage keys or Pine calculations changed.

**Release hold** · The [14:35 operator note](OPERATOR.md) arrived during this turn and applies to the next turn. It accepts turn 70 in order after `cadddc95` and closes all four items of the 14:09 review. It supersedes the earlier permission assumption. Correct the Pine grants before `10b175fe` ships. The five changes below await review.

| Increment | Code SHA | Targeted checks |
| --- | --- | --- |
| [Keep Pine history and restore choices with the original script](READY-C25-C39-history-owner.md) | `8bff19d72b79eef981cf749dfe208497158cc699` | 157/157 in 5 files |
| [Isolate revision lists and comparisons between script readers](READY-C25-C39-comparison-owner.md) | `9d4dd101b960ceca9c2860c6e3f1dc1767f33b73` | 51/51 in 3 files |
| [Keep a picked chart point with the original Settings dialog](READY-C25-C39-settings-pick.md) | `ce9582dbee6cb43332b55872154f82965fc04003` | 146/146 in 5 files |
| [Respect explicit Pine script keys when source text matches](READY-C25-C39-explicit-script-key.md) | `3bf678a76b1e0d21cf5dc09a4b8f01caefa410d1` | 187/187 in 5 files |
| [Retire pending editor actions when the Pine script changes](READY-C25-C39-editor-requests.md) | `ea07006dcc939812ef19bf8f548fd9eb0619cf47` | 205/205 in 5 files |

**322/322** across 10 files, counting each at its latest tested revision. The increment counts overlap. The 5 unit files passed 204 cases and the 5 jsdom component files passed 118. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Component files also used `--config vitest.components.config.mts`. Both app and spec `tsc --noEmit` checks passed before every code commit.

| Spec | Runner | Passed |
| --- | --- | ---: |
| `src/app/features/chart-analysis/chart/chart-host.component.spec.ts` | jsdom component | 12 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.editor.spec.ts` | Unit | 43 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-page-sections.spec.ts` | Unit | 40 |
| `src/app/features/chart-analysis/scripts/chart-script.service.spec.ts` | Unit | 79 |
| `src/app/features/chart-analysis/scripts/diagnostics/revision-compare-pane.component.spec.ts` | jsdom component | 12 |
| `src/app/features/chart-analysis/scripts/diagnostics/revision-compare.spec.ts` | Unit | 14 |
| `src/app/features/chart-analysis/scripts/script-editor-panel.component.spec.ts` | jsdom component | 64 |
| `src/app/features/chart-analysis/scripts/script-settings-dialog.component.spec.ts` | jsdom component | 23 |
| `src/app/features/chart-analysis/scripts/script-settings.spec.ts` | Unit | 28 |
| `src/app/features/scripting/shared/script-choice-dialog.component.spec.ts` | jsdom component | 7 |

[Regression evidence and combined filters](REPORT.md#turn-71-reverse-proof) include the initial cancellation errors and the delayed series switch. An explicitly confirmed write already sent for the first script can still finish remotely.

**Measurements** · Mocked cases observed zero restore requests from a retired prompt, zero detail lookups against the next reader from a late list and zero follow-up saves from an obsolete conflict choice. The next draft remained intact after late writes. A click or Escape never completed the replacement dialog. Exact price and UTC millisecond values reached the same input through a live rerun. Destroying an old picker left another tool’s active pick intact. These checks do not measure the browser network or rendered chart.

**In progress and blocked** · The integrator owns the combined build, mocked browser journeys, network guard, keyboard checks, Linux comparisons, axe and timing measurements. No combined result for this candidate is recorded. Targets remain zero future data, disallowed non-GETs, exposure grabs, tickets, required overlaps, clipped selections, serious or critical axe findings and visual differences. Require 100% external counts and history recovery, matching price, UTC and Pine hashes, and frame, placement and inspector p95 ≤20/3/100 ms. The last page size before the recovery menu was 21,492 bytes against 28 kB. No new size measurement. HEAP still has the earlier +617,716 bytes over 20 minutes against no monotonic growth. Operator review and completion authority remain open.

## Turn 72 · C12, C13, C25 and C39 · 27 December 2026

**Done** · Eight commits through `6146dff05b32f78f3860a0e75a351f079b57a80e` on `origin/wip/feat/chart-readability`. The first seven address the [14:35 and 14:47 reviews](OPERATOR.md) in order. A follow-up covers a layout that first opens without the grant for a saved script, editor copy or strategy. Changes use `chart-readability`. No changes to flag defaults, styles, price or UTC calculations, Pine output calculations, live quotes or order paths.

**Release dependencies** · The operator accepted turns 70 and 71 by reading. Keep `b1ba3bc3` with `10b175fe` and subsequent release candidates. Include `e08575b5` before shipping `3bf678a7` or `ea07006d`. The new commits await review. The combined gate is still pending.

| Increment | Code SHA | Targeted checks |
| --- | --- | --- |
| [Separate Pine read and write permissions](READY-C25-C39-pine-permissions.md) | `b1ba3bc3b1d214b27cbc3bc12eb7182015c225a1` | 891/891 in 7 files |
| [Keep confirmed drawings ahead of older lists](READY-C13-confirmed-drawings.md) | `156be3b93f419eecd27aa8ff5fcf135b3be92dbf` | 113/113 in 3 files |
| [Recover interrupted drawing reads and watchlist saves](READY-C12-C13-session-recovery.md) | `4ffb41e12f2dfa57b730ec8f54694a8f9421663f` | 161/161 in 4 files |
| [Pause affected Pine scripts on grant loss](READY-C25-C39-pine-pause.md) | `962870138d0edde2f03a1f1c8cbd660ea64e0f02` | 872/872 in 6 files |
| [Carry the saved script id through chart updates and reload](READY-C25-C39-editor-saved-id.md) | `e08575b5498c5d5738c3764e9d971b58d542daae` | 627/627 in 7 files |
| [Report a confirmed Pine restore when History changes](READY-C25-C39-confirmed-restore.md) | `c81f262a563d571badee36b49f730744aee6223b` | 178/178 in 3 files |
| [Report a refused Save after switching Pine scripts](READY-C25-C39-save-refusal.md) | `6032a64747bc0f837e23bd86eda6f13139f28d8d` | 185/185 in 3 files |
| [Pause a layout script when its first run lacks permission](READY-C25-C39-layout-permission.md) | `6146dff05b32f78f3860a0e75a351f079b57a80e` | 743/743 in 4 files |

**1,357/1,357 passed** in 17 distinct files at their latest tested revisions. The increment totals overlap. The 15 unit files passed 1,265 cases and the 2 jsdom component files passed 92. Each file ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Component files also used `--config vitest.components.config.mts`. Both app and spec `tsc --noEmit` checks passed before each code commit.

| Spec | Runner | Passed |
| --- | --- | ---: |
| `src/app/features/chart-analysis/dialog/indicators-dialog.delete.spec.ts` | Unit | 3 |
| `src/app/features/chart-analysis/drawings/drawing-infra.spec.ts` | Unit | 44 |
| `src/app/features/chart-analysis/drawings/drawing-panes.spec.ts` | Unit | 17 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.editor.spec.ts` | Unit | 46 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | Unit | 446 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | Unit | 226 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-linked-charts.spec.ts` | Unit | 62 |
| `src/app/features/chart-analysis/replay/replay-script-sessions.spec.ts` | Unit | 11 |
| `src/app/features/chart-analysis/scripts/chart-script.service.spec.ts` | Unit | 93 |
| `src/app/features/chart-analysis/scripts/script-editor-panel.component.spec.ts` | jsdom component | 85 |
| `src/app/features/chart-analysis/scripts/script-settings.spec.ts` | Unit | 29 |
| `src/app/features/chart-analysis/watchlist/watchlist.service.spec.ts` | Unit | 49 |
| `src/app/features/chart-analysis/workspace/chart-prefs.service.spec.ts` | Unit | 8 |
| `src/app/features/chart-analysis/workspace/chart-save-reader.spec.ts` | Unit | 60 |
| `src/app/features/chart-analysis/workspace/workspace-state.spec.ts` | Unit | 25 |
| `src/app/features/chart-analysis/workspace/workspace-sync.service.spec.ts` | Unit | 146 |
| `src/app/features/scripting/shared/script-choice-dialog.component.spec.ts` | jsdom component | 7 |

[Pre-fix failures and integration filters](REPORT.md#turn-72-reverse-proof) cover all eight increments. The strategy editor now separates new drafts from personal scratch drafts. Older unlabelled drafts and layouts without a recorded saved id remain unchanged.

**Measurements** · The viewer tests saw zero unauthorized writes. A revoked script sent zero runs on the next candle and ran once after regrant to the same reader. A different reader or removal produced zero resumes. A confirmed deletion produced zero further upserts from the old list. An interrupted watchlist save retried once for its reader and zero times for a different reader. A stale Save conflict after a script switch sent zero follow-up requests. These are mocked unit and component observations.

**In progress and blocked** · The integrator owns the build, mocked browser journeys, network guard, keyboard checks, axe, Linux comparisons and performance measurements. No combined result for this candidate is recorded. Targets remain zero future data, disallowed non-GETs, exposure grabs, tickets, required overlaps, clipped selections, serious or critical axe findings and visual differences. Require 100% external counts and history recovery, matching price, UTC and Pine hashes, and frame, placement and inspector p95 ≤20/3/100 ms. The last page size before the recovery menu was 21,492 bytes against 28 kB. No new size measurement. HEAP retains its earlier +617,716 bytes over 20 minutes against no monotonic growth. Operator review and completion approval remain open.

## Turn 73 · C24, C25 and C39 · 27 December 2026

**Done** · Ten code commits through `41642f788db6fa771dc154e69d0363adae582ffa` on `origin/wip/feat/chart-readability`. The first three cover the held Update, series switches and automatic reruns from turn 72’s Next. The next five address [operator items 8–12](OPERATOR.md#review-of-turn-72-27-december-2026) in order. The last two cover replay and overlapping candle and viewer outages. All changes use `chart-readability`. No flag defaults, global or component styles, price or time calculations, Pine calculations, order quotes, tickets, ladders or order lines changed.

**Review and release dependencies** · The operator accepted turn 72 by reading and closed items 1–4 and 6. Items 5 and 7 were partial. Keep `3bf678a7`, `ea07006d` and `e08575b5` held for review of items 8–10. Keep `10b175fe` with `b1ba3bc3` under the same hold. Pair `29947306` with `eae20607` to preserve exact symbol matching with the flag off. The ten changes below await review.

| Increment | Code SHA | Targeted checks |
| --- | --- | --- |
| [Keep an Update through candle and Pine permission loss](READY-C25-C39-held-update.md) | `5ea5c64c286f7b9a4628f1c429f9340321ba2d2a` | 817/817 in 5 files |
| [Keep pending Pine updates on the selected series](READY-C25-C39-series-update.md) | `29947306ea97fec0b98b1790190e39144ea0af29` | 772/772 in 4 files |
| [Recheck Pine ownership on automatic reruns](READY-C25-C39-automatic-reruns.md) | `eae2060727cbf55d2fa9c33f6683cb98d807fbb9` | 819/819 in 4 files |
| [8 · Keep the saved id on assistant runs and delayed saves](READY-C25-C39-assistant-save.md) | `f73c9e8ef50eafc3e8873b21d983a0574eb10047` | 526/526 in 5 files |
| [9 · Compare older chart copies with the saved version](READY-C25-C39-copy-revision.md) | `c64a50c536d31fe20a72134ed68e8fbb9b0cf509` | 534/534 in 5 files |
| [10 · Resolve a known script before Save](READY-C25-C39-known-script-save.md) | `72fcc499cf5f1c346263a5007d21290eda87caba` | 522/522 in 4 files |
| [11 · Read the current saved source before resuming Pine](READY-C25-C39-resume-source.md) | `cc795f0bcefd443252352759066107b0d8b49508` | 934/934 in 5 files |
| [12 · Report late conflict and restore outcomes](READY-C25-C39-late-pine-answers.md) | `2c23ca54bc8defaabd527835fe32fc276888ff5a` | 215/215 in 3 files |
| [Protect deferred Pine runs at the first replay close](READY-C24-C25-C39-replay-reader.md) | `5db54c32bb40e46035e091c375bbe7879246de64` | 751/751 in 3 files |
| [Refresh saved scripts across candle and viewer outages](READY-C25-C39-overlapping-grants.md) | `41642f788db6fa771dc154e69d0363adae582ffa` | 774/774 in 3 files |

**1,110/1,110 passed** across nine distinct files at their latest tested revisions. The increment totals overlap. Seven unit files passed 994 cases and two jsdom component files passed 116. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. The two component files used `--config vitest.components.config.mts`. App and spec `tsc --noEmit` passed before every code commit.

| Spec | Runner | Passed |
| --- | --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.editor.spec.ts` | Unit | 47 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | Unit | 446 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | Unit | 302 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-linked-charts.spec.ts` | Unit | 63 |
| `src/app/features/chart-analysis/replay/replay-script-sessions.spec.ts` | Unit | 11 |
| `src/app/features/chart-analysis/scripts/chart-script.service.spec.ts` | Unit | 99 |
| `src/app/features/chart-analysis/scripts/script-editor-panel.component.spec.ts` | jsdom component | 109 |
| `src/app/features/chart-analysis/workspace/workspace-state.spec.ts` | Unit | 26 |
| `src/app/features/scripting/shared/script-choice-dialog.component.spec.ts` | jsdom component | 7 |

**Measurements** · In the mocked tests, known-script Saves produced zero duplicate creates. A stale revision prompted comparison and an unknown base with different text required comparison before writing. A conflict lookup already in flight produced zero additional requests after switching. A sent restore returned its real result to the continuing viewer without another history read. The first eligible replay close or exit produced one run for the original reader and zero for another person or organisation. Access recovery used the latest saved source and the original inputs and display settings. Editor copies made zero recovery detail requests.

**In progress** · The console integrator owns the combined build, mocked browser journeys, request guard, keyboard and axe checks, Linux comparisons and performance measurements. This turn used only isolated tests and no-emit TypeScript checks under the operator’s 23:58 rule.

**Blocked** · No combined results for this candidate or operator completion approval yet. The last reported page size was 21,492 bytes before the recovery menu, against the 28 kB component budget. HEAP previously measured +617,716 bytes over 20 minutes. The required 30-minute run with subscriptions back at baseline and no monotonic growth remains unverified here. Keep all [acceptance targets](../CHARTING_IMPLEMENTATION_PLAN.md#66-acceptance-targets-exits), including zero future marks, disallowed non-GETs, exposure grabs, tickets, required overlaps, clipped selections, serious or critical axe findings and visual differences. Require 100% history recovery and external counts, unchanged price, UTC and Pine hashes, and p95 frame, placement and inspector times ≤20/3/100 ms.

## Turn 74 · C25 and C39 · 27 December 2026

**Done** · Eight changes through `ca14cb9eded7414219d754ae5526036d799e440e` on `origin/wip/feat/chart-readability`. The first three cover saved-script notifications during recovery, the first pending layout calculation and immediate removal of denied linked results. The next four address [operator items 13–16](OPERATOR.md#review-of-turn-73-27-december-2026) in order. The last change prevents a linked pane from displaying a pre-grant main result. All use `chart-readability`. No flag defaults, styles, price or time calculations, Pine calculations, order quotes, tickets, ladders or order lines changed.

**Release dependencies** · The operator closed items 8 and 12 and marked 9–11 partial. Keep `29947306` with `eae20607`. Hold `c64a50c5`, `72fcc499`, `3bf678a7`, `ea07006d`, `e08575b5` and the pair `10b175fe` with `b1ba3bc3` for review of items 13–15. Hold `cc795f0b` and `41642f78` for item 16. The eight changes below await operator review.

| Increment | Code SHA | Targeted checks |
| --- | --- | --- |
| [Supersede saved-script reads during permission recovery](READY-C25-C39-resume-push.md) | `bd092b2167ba42013c654b51e997df439630f59a` | 947/947 in 4 files |
| [Refresh the first saved layout calculation](READY-C25-C39-pending-source.md) | `e46a2dd4680e518df35ba6e0b1f55177388bbd72` | 856/856 in 3 files |
| [Remove denied scripts from linked views immediately](READY-C25-C39-linked-denial.md) | `6d606f0ec67da4e9f64e6d01abfb888709f63a7f` | 866/866 in 4 files |
| [13 · Preserve the revision behind the edited text](READY-C25-C39-draft-base.md) | `c08f01ec634335263d57b6b79206e00cf5d6c025` | 293/293 in 4 files |
| [14 · Preserve the outcome of a sent Save](READY-C25-C39-save-outcome.md) | `1eea0dc160e3ebe26f0d00be96ed0422bd5fdeef` | 635/635 in 4 files |
| [15 · Resolve interrupted Saves and offer a shared copy](READY-C25-C39-save-lookup.md) | `0135839a43c5a5553d0476a78acf234b3cc08e98` | 256/256 in 3 files |
| [16 · Retry failed reads after Reload or candle recovery](READY-C25-C39-retry-saved-read.md) | `6282a5e87ece81002b5d7bc8c6ec0ed57b6a26b0` | 989/989 in 4 files |
| [Share a linked result only after the new grant is verified](READY-C25-C39-linked-fresh-result.md) | `ca14cb9eded7414219d754ae5526036d799e440e` | 890/890 in 4 files |

**1,219/1,219 passed** across nine distinct files at their latest tested revisions. The increment counts overlap. Seven unit files passed 1,074 cases and two jsdom component files passed 145. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the operator’s 23:58 rule. The two component files also used `--config vitest.components.config.mts`. Both app and spec `tsc --noEmit` passed before each code commit.

| Spec | Runner | Passed |
| --- | --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.editor.spec.ts` | Unit | 47 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | Unit | 447 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | Unit | 369 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-linked-charts.spec.ts` | Unit | 70 |
| `src/app/features/chart-analysis/scripts/chart-script.service.spec.ts` | Unit | 111 |
| `src/app/features/chart-analysis/scripts/script-editor-panel.component.spec.ts` | jsdom component | 138 |
| `src/app/features/chart-analysis/workspace/chart-panels.spec.ts` | Unit | 4 |
| `src/app/features/chart-analysis/workspace/workspace-state.spec.ts` | Unit | 26 |
| `src/app/features/scripting/shared/script-choice-dialog.component.spec.ts` | jsdom component | 7 |

**Measurements** · In the mocked tests, interrupted Save lookups produced one notice and zero writes. Declining a copy produced zero creates. A successful first Save followed by operator regrant kept its id and revision for the next version. Restored drafts with a missing base and different text made zero writes before comparison. After one failed detail read, a successful Reload made one additional read and one calculation using the new source. Unrelated updates caused zero retries. Matching linked panes showed zero old layers and shared one fresh calculation. Different inputs produced two independent calculations.

**In progress** · [Turn 74 reverse proof](REPORT.md#turn-74-reverse-proof) and [combined checks](REPORT.md#turn-74-checks) are ready for the integrator. The combined build, mocked browser journeys, request guard, keyboard and axe checks, Linux comparisons and performance measurements remain with the integrator.

**Blocked** · No combined measurements for this candidate or operator completion approval yet. The previous page measurement was 21,492 bytes before the recovery menu against the 28 kB component budget. HEAP previously recorded +617,716 bytes over 20 minutes. A 30-minute run with subscriptions back at baseline and no monotonic growth remains unverified. Keep all [acceptance targets](../CHARTING_IMPLEMENTATION_PLAN.md#66-acceptance-targets-exits), including zero future marks, disallowed non-GETs, exposure grabs, tickets, required overlaps, clipped selections, serious or critical axe findings and visual differences. Require 100% history recovery and external counts, unchanged price, UTC and Pine hashes, and p95 frame, placement and inspector times ≤20/3/100 ms.

## Turn 75 · C25 and C39 · 27 December 2026

**Done** · Seven code commits through `31f863cf876a4e7efa6a693ec828cf5b52af168d` on `origin/wip/feat/chart-readability`. Saved-script recovery now waits for a successful calculation before releasing paused plots and logs. Matching panes share the recovered result, including the first run of a restored layout. The [turn 74 operator review](OPERATOR.md#review-of-turn-74-27-december-2026) arrived during series-switch testing. Items 17 and 18 were implemented in order, then the series-switch work resumed. These changes use `chart-readability`. Flag defaults, styles, pricing, timestamps, Pine calculation rules and live order paths are unchanged.

**Review and release dependencies** · The operator closed items 13–16 and accepted `6d606f0e`, `c08f01ec`, `1eea0dc1` and `0135839a`. The hold ends on `c64a50c5`, `72fcc499`, `3bf678a7`, `ea07006d`, `e08575b5` and the pair `10b175fe` with `b1ba3bc3`. Keep `29947306` with `eae20607`. Hold `cc795f0b`, `41642f78`, `bd092b21`, `e46a2dd4`, `6282a5e8` and `ca14cb9e` for review of turn 75 recovery. Items 17 and 18 add no further release hold. All seven changes below await review.

| Increment | Code SHA | Targeted checks |
| --- | --- | --- |
| [Keep saved rows paused through calculation](READY-C25-C39-retry-calculation.md) | `54b16819d40a3e75b4461b5f61a6a64eede0b8b6` | 949/949 in 4 files |
| [Withhold unverified main plots and logs](READY-C25-C39-paused-plots.md) | `5e6f750d77b3311a4c524e9e1a2e3731fe144c01` | 956/956 in 4 files |
| [Follow the main calculation across a later saved revision](READY-C25-C39-shared-save-order.md) | `da149c720a351ae8112d043d75b5ce50ac05c16e` | 474/474 in 3 files |
| [Wait for the matching first layout result](READY-C25-C39-shared-pending-layout.md) | `c4110b395902a67c0910691818edade02d21bff5` | 930/930 in 4 files |
| [17 · Follow successive saved revisions without reviving removed rows](READY-C25-C39-successive-saves.md) | `84ec9883be61d0d2af5de4ca812f3c6b1c7616fa` | 574/574 in 5 files |
| [18 · Keep sharing, default input and deletion outcomes with the viewer](READY-C25-C39-write-outcomes.md) | `45f8184ce4f4bc1f201c1b0f692bd562e110e3d4` | 736/736 in 4 files |
| [Retarget a verified Pine calculation after a series switch](READY-C25-C39-verified-series.md) | `31f863cf876a4e7efa6a693ec828cf5b52af168d` | 966/966 in 3 files |

**1,346/1,346 passed** in nine distinct files at their latest tested revisions. Counts per increment overlap. Eight unit files passed 1,208 cases and the jsdom component file passed 138. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the operator’s 23:58 rule. The component file also used `--config vitest.components.config.mts`. Both app and spec `tsc --noEmit` checks passed before each code commit.

| Spec | Runner | Passed |
| --- | --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.editor.spec.ts` | Unit | 47 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | Unit | 447 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | Unit | 449 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-linked-charts.spec.ts` | Unit | 70 |
| `src/app/features/chart-analysis/scripts/chart-script.service.spec.ts` | Unit | 134 |
| `src/app/features/chart-analysis/scripts/script-editor-panel.component.spec.ts` | jsdom component | 138 |
| `src/app/features/chart-analysis/scripts/script-settings.spec.ts` | Unit | 31 |
| `src/app/features/chart-analysis/workspace/chart-panels.spec.ts` | Unit | 4 |
| `src/app/features/chart-analysis/workspace/workspace-state.spec.ts` | Unit | 26 |

**Measurements** · In mocked tests, a failed calculation allowed zero quiet runs of the old source. One accepted retry produced one fresh calculation. Matching main and linked layout rows used one detail read and one calculation. Changing the linked series or inputs allowed one independent run. Successive revisions ran the newest text once in both reply orders. Removed and re-added rows accepted zero late updates. Losing operator access during the default-input read sent zero writes. Losing it during the conflict read sent zero retries. The original viewer received the real success or refusal from each sent action. Symbol and interval switches reused the verified source without another detail read.

**In progress** · [Reverse proof](REPORT.md#turn-75-reverse-proof) and [turn 75 checks](REPORT.md#turn-75-checks) are ready for review and integration. Combined build, mocked browser journeys, request guard, keyboard and axe checks, Linux comparisons and performance measurements remain with the integrator.

**Blocked** · No combined evidence for this candidate or completion approval yet. The last reported page measurement was 21,492 bytes before the recovery menu against the 28 kB component budget. HEAP previously recorded +617,716 bytes over 20 minutes. The required 30-minute sample with subscriptions back at baseline and no monotonic growth is outstanding. Keep the [acceptance bars](../CHARTING_IMPLEMENTATION_PLAN.md#66-acceptance-targets-exits), including zero future marks, disallowed non-GETs, exposure grabs, tickets, required overlaps, clipped selections, serious or critical axe findings and visual differences. Require 100% history recovery and external counts, unchanged price, UTC and Pine hashes and p95 frame, placement and inspector times ≤20/3/100 ms.

## Turn 76 · C24, C25 and C39 · 27 December 2026

**Done** · Seven commits through `47d8613439e253f84bf9798c20c900c2a316d57d` on `origin/wip/feat/chart-readability`. Main and restored Pine scripts now follow the selected candle style and replay boundary during their first verified calculation. Input changes, strategy properties and quiet refreshes no longer bring back superseded text. Linked panes wait for a matching live result and keep the latest saved revision if they need their own calculation. The changes use `chart-readability`. Flag defaults, component styles, price and time data, Pine calculation rules and order paths are unchanged.

**Operator review** · The [turn 75 review](OPERATOR.md#review-of-turn-75-27-december-2026) arrived after the first two commits. Item 19 took priority before the remaining replay work. The operator closed 17 and 18 and accepted all seven turn 75 commits. Ship `cc795f0b`, `41642f78`, `bd092b21`, `e46a2dd4`, `6282a5e8` and `ca14cb9e` only with those turn 75 commits in branch order. No review hold remains through `29891d98`. Turn 76 awaits review.

| Increment | Code SHA | Targeted checks |
| --- | --- | --- |
| [Recalculate verified text on the selected candle style](READY-C25-C39-verified-basis.md) | `bd4f7f444b60ab527d92cfe21806286474a99d4f` | 984/984 in 3 files |
| [Respect the replay boundary during saved-script recovery](READY-C25-C39-verified-replay.md) | `9c8a824127b9e734c1ec2012e73d207f88b3204d` | 1006/1006 in 3 files |
| [19 · Keep the newest saved text through restarts](READY-C25-C39-verified-restarts.md) | `24fd0fd8e849e2d787ca0b4b2504dc0b8c70a337` | 1108/1108 in 5 files |
| [Recheck a saved calculation when the response arrives](READY-C25-C39-verified-responses.md) | `3b521dd0a9b95d7c1106ff29247861d107552783` | 1046/1046 in 3 files |
| [Share the first matching live calculation on replay exit](READY-C25-C39-verified-replay-exit.md) | `76913a6e69dc7f5af1b63ccbc54a6dd423298c32` | 1066/1066 in 4 files |
| [Carry strategy properties through saved-script recovery](READY-C25-C39-verified-strategy-properties.md) | `5fdc4f1cb5d688b9db28bf55b5392c697eefbaa7` | 1149/1149 in 5 files |
| [Keep the latest saved text when a linked pane stops sharing](READY-C25-C39-verified-independent-pane.md) | `47d8613439e253f84bf9798c20c900c2a316d57d` | 1082/1082 in 4 files |

**1,160/1,160 passed** across six distinct unit files at their latest tested revisions. Counts by increment overlap. Each file ran alone under the 23:58 operator rule with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. App and spec `tsc --noEmit` checks passed before each code commit.

| Spec | Runner | Passed |
| --- | --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.editor.spec.ts` | Unit | 47 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | Unit | 447 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | Unit | 561 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-linked-charts.spec.ts` | Unit | 70 |
| `src/app/features/chart-analysis/scripts/script-settings.spec.ts` | Unit | 31 |
| `src/app/features/chart-analysis/workspace/chart-panels.spec.ts` | Unit | 4 |

**Measurements** · In the mocked cases, switching style and returning used one source read. No run started before the first eligible replay close. Two forward steps during a slow request produced one catch-up to the latest close. Late incompatible replies released zero paused rows. Matching panes used one saved detail read across replay entry and exit. No quiet run of stale text or warm-session refresh followed a failed saved calculation. Strategy property edits retained the verified text and current inputs. After a second or third revision, all seven independent-pane cases used the latest applicable source.

**In progress** · [Reverse proof](REPORT.md#turn-76-reverse-proof) and [turn 76 checks](REPORT.md#turn-76-checks) are ready for integration. Combined browser journeys, keyboard, request, axe, visual and performance checks remain with the integrator.

**Blocked** · No combined results or completion approval for this candidate. The last reported chart page measurement was 21,492 bytes before the recovery menu against the 28 kB component limit. HEAP previously reported +617,716 bytes over 20 minutes. The required 30-minute sample must show no monotonic growth and subscriptions back at baseline. The [acceptance bars](../CHARTING_IMPLEMENTATION_PLAN.md#66-acceptance-targets-exits) still require zero future marks, disallowed non-GETs, exposure grabs, tickets, required overlaps, clipped selections, serious or critical axe findings and visual differences. Require 100% history recovery and external counts, unchanged price, UTC and Pine hashes and p95 frame, placement and inspector times ≤20/3/100 ms.

## Turn 77 · C25 and C39 · 27 December 2026

**Done** · Eight code commits through `e7bb74f409be2dcc2b7cc9c37e1af6656a9e0187` on `origin/wip/feat/chart-readability`. C25 and C39 now keep Pine changes with the right reader and attachment through candle outages, layout suspension, Focus, Undo and the first accepted pair price. Ordinary saves keep the earlier result labelled on the main chart and in the Strategy Tester. Failed calculations retain the error and distinguish script corrections from connection retries. Permission pauses withhold the earlier result. All changes use `chart-readability`. No flag default, live order path, component style, workspace schema, price, UTC or Pine calculation rule changed.

**Operator review** · The [turn 76 review](OPERATOR.md#review-of-turn-76-27-december-2026) arrived during this turn. The operator accepted turn 76 for the release after next. Keep `24fd0fd8` and later commits together with fixes 21 and 20. Those fixes are `e439b584` and `678af465`, followed by 22 in `2cb32a2f`. Turn 77 awaits review. The combined release list remains closed at `31f863cf`.

| Increment | Code SHA | Targeted checks |
| --- | --- | --- |
| [Remember missed saves during candle outages](READY-C25-C39-saved-outage.md) | `aaa5e465135c7a9c36a14924d61fdfa1402c6d7e` | 1049/1049 in 3 files |
| [Keep strategy properties for the suspended chart session](READY-C25-C39-strategy-outage.md) | `d5552fde5a9c1fa9bb523a8a99f52de8c990779c` | 1094/1094 in 4 files |
| [Refresh the surviving linked pane after candle access returns](READY-C25-C39-linked-outage.md) | `30180719f607f7db1ae464ff8a702455fc9ed0f7` | 1129/1129 in 5 files |
| [Keep suspended Pine scripts with the original reader](READY-C25-C39-suspended-reader.md) | `23a77d0ec56088736dd35cfd758dffe885896857` | 1083/1083 in 3 files |
| [21 · Label the version before the last save](READY-C25-C39-earlier-version.md) | `e439b584c6b931e08f793ba659c7f6a2e2b8c5ed` | 1167/1167 in 5 files |
| [20 · Recover saved scripts after Focus or Undo](READY-C25-C39-return-saved.md) | `678af465ee1575a5fd46a9ec57a72fb2ff3a65a7` | 1219/1219 in 5 files |
| [22 · Recheck a save after the pair’s first accepted candle](READY-C25-C39-waiting-pair-save.md) | `2cb32a2f558e05d678b0b1fd4ede9424cd8a2433` | 1183/1183 in 3 files |
| [Keep a save that arrives just before candle suspension](READY-C25-C39-pre-suspension-save.md) | `e7bb74f409be2dcc2b7cc9c37e1af6656a9e0187` | 1191/1191 in 3 files |

**1,338/1,338 passed** across 11 distinct files at their latest tested revisions. Counts by increment overlap. Each file ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 operator rule. The component spec also used `--config vitest.components.config.mts`. App and spec `tsc --noEmit` passed before every code commit.

| Spec | Runner | Passed |
| --- | --- | ---: |
| `src/app/features/chart-analysis/compare/split-panels.spec.ts` | Unit | 5 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.editor.spec.ts` | Unit | 47 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | Unit | 447 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | Unit | 674 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.strategy.spec.ts` | Unit | 5 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-linked-charts.spec.ts` | Unit | 70 |
| `src/app/features/chart-analysis/scripts/script-run-state.spec.ts` | Unit | 6 |
| `src/app/features/chart-analysis/scripts/script-settings.spec.ts` | Unit | 31 |
| `src/app/features/chart-analysis/scripts/strategy-tester-panel.component.spec.ts` | jsdom component | 23 |
| `src/app/features/chart-analysis/workspace/chart-panels.spec.ts` | Unit | 4 |
| `src/app/features/chart-analysis/workspace/workspace-state.spec.ts` | Unit | 26 |

**Measurements** · The mocked outage tests kept the suspended strategy’s inputs, initial capital and pyramiding without new layout fields. Repeated notifications caused one fresh detail read on recovery. A replacement pane kept its own source. An ordinary save retained the earlier main result and report with a version notice. After a script error, a tick started zero old runs. Permission loss withheld both results. Across the four save stages, Return started zero synchronous runs and the follow-up calculated the verified text once on the original main series. A matching pane shared it. Undo restored the strategy’s own settings. For both a completed script and a first layout calculation, a newer save while waiting for a pair caused zero runs before accepted candles and one read and one run afterward. Removal and reader changes caused zero restarts.

**In progress** · The [reverse proof](REPORT.md#turn-77-reverse-proof) and [exact filters](REPORT.md#turn-77-checks) are ready for integration. The combined run still needs to cover display requests, keyboard and replay behaviour, accessibility, visual comparisons and performance.

**Blocked** · The integrator owns combined checks. No combined result or completion approval is recorded for this candidate. The last reported chart page size was 21,492 bytes before the recovery menu against 28 kB. No SCSS changed this turn. HEAP’s previous +617,716 bytes over 20 minutes does not establish the required 30 minutes with no monotonic growth and subscriptions back at baseline. The [acceptance bars](../CHARTING_IMPLEMENTATION_PLAN.md#66-acceptance-targets-exits) still require zero future marks, disallowed non-GET requests, exposure grabs, tickets, required overlaps, clipped selections, serious or critical axe findings and visual differences. History recovery and external counts must be 100%, price, UTC and Pine hashes unchanged, and p95 frame, placement and inspector times ≤20/3/100 ms.

## Turn 78 · C24, C25 and C39 · 27 December 2026

**Done** · Nine code commits through `56e18cd0380856044bb285e6b3900d635198feaf` on `origin/wip/feat/chart-readability`. C25 and C39 now recover saved Pine scripts across Focus, Undo, permission changes, a second notification, independent pane inputs and interrupted calculations. C24 coverage includes a rewind while a newer save is pending. After a successful strategy replacement or editor Update, the user’s chosen definition and inputs stay in the chart layout. A confirmed result can return to a linked pane without a price tick. These changes use `chart-readability`. Flag defaults, live order paths, global styles, workspace format, prices, UTC and Pine calculation rules are unchanged.

**Operator review** · The [turn 77 review](OPERATOR.md#review-of-turn-77-27-december-2026) arrived during this turn. The operator closed 21 and 22 and accepted the eight turn 77 code commits as a set with turn 76 from `24fd0fd8` onward for the release after next. That set requires 23 (`1e028dfd`) and 24 (`66d24f74`). Item 25 (`0c6d0a34`) may follow separately. Turn 78 awaits review. The combined release list remains closed at `31f863cf`.

| Increment | Code SHA | Targeted checks |
| --- | --- | --- |
| [Recover the newest save after Focus Return](READY-C25-C39-focus-first-render.md) | `64b9b9bbe559cf893c824fd5246c575932494362` | 1223/1223 in 3 files |
| [Reuse only the current lookup on strategy Undo](READY-C25-C39-undo-current-read.md) | `51e1e42c4f122bdaee7b429969e75e9c7d626885` | 1247/1247 in 5 files |
| [Keep the saved revision when linked inputs diverge](READY-C25-C39-focus-independent-inputs.md) | `a7b2d97e768c09747c6b2f5d677a538db42e4633` | 1280/1280 in 4 files |
| [Use the pending save after a replay rewind or series change](READY-C25-C39-pending-save-replay.md) | `3d25a0d85b2240ee5ce83fd442e863f1962c32cd` | 1291/1291 in 3 files |
| [23 · Retain the replacement in the chart and layout](READY-C25-C39-focus-replacement.md) | `1e028dfde28d2577a58349e5a99bcc04d5dccdfd` | 1315/1315 in 5 files |
| [24 · Keep a result verified before the symbol switch](READY-C25-C39-focus-current-result.md) | `66d24f7462c67e83e659ff9af029d2511ec80041` | 1324/1324 in 4 files |
| [25 · Settle the linked pane without a tick](READY-C25-C39-focus-linked-confirmation.md) | `0c6d0a34916ee95f0994b70f8cdd77d11c8cfc39` | 1342/1342 in 4 files |
| [Recover a re-added main script after a new save](READY-C25-C39-focus-reattach.md) | `a79f4992e70b2c52659bf33850d7f28a64110e3a` | 1391/1391 in 4 files |
| [Use the current saved source for a returning replacement](READY-C25-C39-focus-replacement-save.md) | `56e18cd0380856044bb285e6b3900d635198feaf` | 1364/1364 in 5 files |

**1,465/1,465 passed** across 7 distinct unit files at their latest tested revisions. Increment counts overlap. Each file ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 operator rule. Both app and spec `tsc --noEmit` passed before each code commit.

| Spec | Runner | Passed |
| --- | --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.editor.spec.ts` | Unit | 47 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | Unit | 447 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | Unit | 839 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.strategy.spec.ts` | Unit | 5 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-linked-charts.spec.ts` | Unit | 70 |
| `src/app/features/chart-analysis/scripts/script-settings.spec.ts` | Unit | 31 |
| `src/app/features/chart-analysis/workspace/workspace-state.spec.ts` | Unit | 26 |

**Measurements** · The chart-run spec grew from 674 to 839 cases. In the mocked cases Return started zero synchronous calculations. A matching linked pane shared the main result. Diverging inputs used one source read and separate calculations. A replay rewind during a newer lookup started zero extra runs of the older revision. Undo and a returning replacement reused the current lookup under the same grant. Re-adding the same id produced zero runs from the previous attachment’s late answer. A new notification triggered one fresh read and one calculation with the new inputs.

For 23, same-series and switched-series replacements, editor Updates, explicit removals and Undo kept chart and layout definitions aligned. For 24, a verified result captured on the original series required zero new calculations and no earlier-version notice. A changed grant required one fresh read. For 25, an unchanged answer released the existing result with zero price ticks and zero new calculations. Failed and empty reads displayed a retry in the linked pane.

**In progress** · [Regression evidence](REPORT.md#turn-78-reverse-proof) and [exact filters](REPORT.md#turn-78-checks) are ready for integration. Combined display, replay, keyboard, accessibility, visual and performance checks remain open.

**Blocked** · The integrator owns the combined checks. No combined result or completion approval is recorded for this candidate. No build, browser or visual run was started here. The chart page last measured 21,492 bytes before the recovery menu against 28 kB. No SCSS changed this turn. HEAP’s previous +617,716 bytes over 20 minutes leaves the 30-minute test with no monotonic growth and subscriptions back at baseline outstanding. The [acceptance bars](../CHARTING_IMPLEMENTATION_PLAN.md#66-acceptance-targets-exits) still require zero future marks, disallowed non-GET requests, exposure grabs, tickets, required overlaps, clipped selections, serious or critical axe findings and visual differences. History recovery and external counts must be 100%, price, UTC and Pine hashes unchanged, and p95 frame, placement and inspector times ≤20/3/100 ms.

## Turn 79 · C24, C25 and C39 · 27 December 2026

**Done** · Nine code commits through `aeec99dfe158f27b6208be6a8e6f50126f393cf9` on `origin/wip/feat/chart-readability`. C24, C25 and C39 now keep a single strategy and its inputs through Focus Return, competing replies, editor Updates, Undo and the first replay close. After a symbol switch, Return discards an unfinished calculation from the temporary symbol. A successful replacement keeps the user’s chosen definition on the original series. Same-series failures leave a working main indicator live and give a waiting linked copy a retry. All changes use `chart-readability`. Flag defaults, live order paths, styles, layout schema, recorded prices, UTC and Pine calculation rules are unchanged.

**Operator review** · The [turn 78 review](OPERATOR.md#review-of-turn-78-27-december-2026) closed 23–25 for their reported cases. It accepted the nine turn 78 commits as a set with turn 76 from `24fd0fd8` onward and turn 77 for the release after next. That set requires 26 (`a9aea70f`), 27 (`40c92306`) and `872de315` once reviewed. Item 28 (`7f8a1579`) may follow later. Turn 79 awaits review. The combined release list remains closed at `31f863cf`.

| Increment | Code SHA | Targeted checks |
| --- | --- | --- |
| [Respect a later strategy while the first result is pending](READY-C25-C39-returning-strategy.md) | `872de315f4c51a2b29f2adc64cfb8cdb127ed1e5` | 1374/1374 in 5 files |
| [Keep the target and settings of an editor Update](READY-C25-C39-returning-update.md) | `3cf08555f7f6ec85e94a98a5b7e1e3f7b950febf` | 1384/1384 in 5 files |
| [Keep a successful editor copy through a same-key Update](READY-C25-C39-returning-editor-copy.md) | `c6636fd2f74a3fbd5eeecd56abe8287322058cd5` | 1399/1399 in 4 files |
| [26 · Keep a save with the new same-series attachment](READY-C25-C39-focus-same-series-reattach.md) | `a9aea70f097740df28d6b1fdb1d9297c18db8470` | 1414/1414 in 3 files |
| [27 · Keep only the surviving scripts after a symbol switch](READY-C25-C39-focus-switch-attachments.md) | `40c92306718e974ee32acbcb063d9902155eea11` | 1437/1437 in 5 files |
| [28 · Keep the main indicator live after a failed read](READY-C25-C39-focus-read-retry.md) | `7f8a157935e7a42bb32ea288b831ee10f468e603` | 1471/1471 in 4 files |
| [Preserve explicit strategy choices across the first replay close](READY-C25-C39-focus-first-close.md) | `533cc4ee9486b212dd4a57f9b565eddf60367631` | 1459/1459 in 4 files |
| [Keep the later successful strategy across competing first runs](READY-C25-C39-focus-pending-choice.md) | `1f7d1fc4b8190472cf224bcae208aa59be6f496f` | 1513/1513 in 5 files |
| [Keep saves with scripts added to the original series in Focus](READY-C25-C39-focus-captured-revision.md) | `aeec99dfe158f27b6208be6a8e6f50126f393cf9` | 1533/1533 in 4 files |

**1,606/1,606 passed** across 6 distinct unit files at their latest tested revisions. Counts by increment overlap. Each file ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 operator rule. App and spec `tsc --noEmit` passed before every code commit.

| Spec | Runner | Passed |
| --- | --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.editor.spec.ts` | Unit | 47 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | Unit | 447 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | Unit | 1011 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.strategy.spec.ts` | Unit | 5 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-linked-charts.spec.ts` | Unit | 70 |
| `src/app/features/chart-analysis/workspace/workspace-state.spec.ts` | Unit | 26 |

**Measurements** · The chart-run spec grew from 839 to 1,011 cases. In the targeted fixtures, Return started zero synchronous calculations. A later successful choice left one strategy in the chart and layout. Undo restored the previous inputs, precision and session properties. The editor round trip retained its submitted text, inputs and precision. A rejected first addition kept its PC-05 error chip until removal. An interrupted editor Update retained the original definition as fallback. No old viewer or foreign series installed a result in the tested cases.

For 26, a save after re-adding a script required one read. A prior attachment’s late answer caused zero main calculations. For 27, the chart and workspace retained the chosen definition before, across and after a symbol switch. The removed strategy or draft stayed absent. For 28, a failed read allowed the main indicator to run once on the next price. The linked pane retained its Reload message. Retry shared one read, with zero new calculations for matching confirmed text. A different series ran once with its own inputs. Replay issued zero calculations before the first close. The first eligible requests ended at the closed bar’s exact end time.

**In progress** · [Regression evidence](REPORT.md#turn-79-reverse-proof) and [exact filters](REPORT.md#turn-79-checks) are ready for integration. The combined run still needs display, keyboard, replay, accessibility, visual and performance checks.

**Blocked** · The integrator owns the combined checks. No combined result or owner approval is recorded for this candidate. No build, browser or visual run was started here. The last reported chart page size was 21,492 bytes before the recovery menu against 28 kB. No SCSS changed this turn. HEAP’s previous +617,716 bytes over 20 minutes leaves the 30-minute run with no monotonic growth and subscriptions back at baseline outstanding. The [acceptance bars](../CHARTING_IMPLEMENTATION_PLAN.md#66-acceptance-targets-exits) still require zero future marks, disallowed non-GET requests, exposure grabs, tickets, required overlaps, clipped selections, serious or critical axe findings and visual differences. History recovery and external counts must be 100%, price, UTC and Pine hashes unchanged, and p95 frame, placement and inspector times ≤20/3/100 ms.

## Turn 80 · C24, C25 and C39 · 27 December 2026

**Done** · Seven code commits on `origin/wip/feat/chart-readability`. The first five address two Focus sessions, layout replacement, split and comparison cleanup, linked retries and editor Update fallback. The sixth and seventh start the separate [script attachment redesign](SCRIPT-ATTACHMENTS.md). All use `chart-readability`. Flag defaults, order paths, styles, workspace format, price, UTC and Pine calculation rules are unchanged.

**Release boundary** · The [operator review](OPERATOR.md#review-of-the-design-note-and-three-commits-27-december-2026) closed items 26–31 across the reviews and accepted all 38 code commits after `31f863cf` through `2d99c4f6` in branch order as one set for the release after next. The [step 1 review](OPERATOR.md#review-of-script-attachments-step-1-27-december-2026) accepted `1ca20f67` for the separate attachment set. Ship neither set piecemeal.

| Increment | Code SHA | Targeted checks |
| --- | --- | --- |
| [Keep a waiting strategy across two Focus sessions](READY-C25-C39-second-focus.md) | `94a2cf319ff93223c53f3054dfef5dde3f1fab5a` | 1522/1522 in 4 files |
| [Discard the old Focus work when applying a layout](READY-C25-C39-retire-focus-layout.md) | `f4c9311bd9f512b11bdc9327ba2a8f46916de26f` | 1680/1680 in 4 files |
| [Release detached symbols after a layout change](READY-C39-discard-held-panes.md) | `fda1f8c77a9615e047e7c99e0dcee7bfe0deb218` | 1567/1567 in 4 files |
| [Share a linked retry across two Focus sessions](READY-C25-C39-second-focus-retry.md) | `246e1c81cfecb57df2400686f38566b4bb576b06` | 1578/1578 in 3 files |
| [31 · Restore a loaded editor copy after a failed Update](READY-C25-loaded-editor-fallback.md) | `2d99c4f6b48dd2964b8c10a0b7a3e41b1a6c2bc6` | 1582/1582 in 4 files |
| [Number linked scripts and keep confirmations on their rows](READY-SCRIPT-ATTACHMENTS-1.md) | `1ca20f67ff1de57f5b59691ef4458ad2500a052c` | 1607/1607 in 4 files |
| [Give main scripts one ordered list](READY-SCRIPT-ATTACHMENTS-2.md) | `7835d8d53aa7466a410abf874717fe80ca0a041f` | 1956/1956 in 10 files |

`e06012fa574efe0718203186679591d6a4fdce3c` · Tests only. `keeps detached retry ownership on one numbered row without scheduling work` covers failure, success and a superseding save during a second Focus. Setting or clearing the confirmation or retry produced zero extra reads and zero calculations. Copying the item retained the retry, reusing it on another row did not. `keeps panelStates source and inputs with A across a %s switch` still asserts the exact layout with a number and retry supplied to the writer. Four fixture rows now use numbers. All existing expectations stayed intact.

The original design `a07598c1` and [correction](SCRIPT-ATTACHMENTS.md) `bb996ae60e7d22f456d001c70839cf93c0ed29f9` record the single-list migration, the changed Return expectations, result reuse by calculation inputs and the number check for late replies.

**Step 2** · The [review before step 2](OPERATOR.md#review-of-the-corrected-note-and-the-tests-before-step-2-27-december-2026) accepted `e06012fa`. The [updated design](SCRIPT-ATTACHMENTS.md) in `d98dae45f931719d84d8e5815e1c954f1df09d2d` includes those corrections. In `7835d8d53aa7466a410abf874717fe80ca0a041f`, one numbered main list supplies all three read-only projections. Return retains accepted definitions in order including changed inputs, display and session properties. A pending addition calculates once on the restored series. A failed one keeps its error. A pending Update leaves the accepted definition and the editor text intact. An earlier reply cannot replace a later choice. The saved layout still contains only accepted definitions. The [step 2 handoff](READY-SCRIPT-ATTACHMENTS-2.md) covers 1,956 passing cases in ten files.

**2,109/2,109 passed** across 13 distinct targeted files, counting the latest run of each file this turn. The per-commit totals overlap. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the operator’s 23:58 instruction. App and spec `tsc --noEmit` checks passed before each commit.

| Spec | Passed |
| --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.dock.spec.ts` | 11 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.editor.spec.ts` | 47 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | 447 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | 1117 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.strategy.spec.ts` | 5 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-candle-recovery.spec.ts` | 132 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-linked-charts.spec.ts` | 72 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-secondary-recovery.spec.ts` | 86 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-undo-controller.spec.ts` | 8 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/secondary-candle-reader.spec.ts` | 3 |
| `src/app/features/chart-analysis/scripts/script-settings.spec.ts` | 31 |
| `src/app/features/chart-analysis/workspace/chart-panels.spec.ts` | 4 |
| `src/app/features/chart-analysis/workspace/workspace-sync.service.spec.ts` | 146 |

**Measurements** · The covered Return paths made zero synchronous Pine calls. The layout switch released GBPUSD and kept USDJPY. Delayed replies could not restore the retired layout. A failed first Update resumed the original accepted text and settings on both indicator and strategy loads. Linked retry tests expected three reads through Reload, four with the superseding save, and zero duplicate calculations.

**In progress** · Steps 3–5 remain. [Item 32](OPERATOR.md#review-of-script-attachments-step-1-27-december-2026) reproduced at `7835d8d5`. The changed-inputs case ran `newest` on main followed by `earlier` in the pane and left that earlier text on the pane after main completed. The failed-main and successful-main controls passed. The local three-case probe produced 1 failure and 1,119 passes in the runs file. Keep it for step 3. No isolated fix or failing test was committed. See [regression evidence](REPORT.md#turn-80-reverse-proof).

**Blocked** · The integrator owns the combined checks. No build, browser or visual runs here. The chart page was last measured at 21,492 bytes before the recovery menu against 28 kB. HEAP last recorded +617,716 bytes over 20 minutes. The 30-minute check still needs no monotonic growth and subscription counts back at baseline. The [acceptance bars](../CHARTING_IMPLEMENTATION_PLAN.md#66-acceptance-targets-exits) still require zero future marks, disallowed non-GETs, exposure grabs, tickets, required overlaps, clipped selections, serious or critical axe findings and visual differences. History recovery and external counts must reach 100%, price, UTC and Pine hashes stay unchanged, and p95 frame, placement and inspector times stay within 20/3/100 ms.

## Turn 81 · C24, C25 and C39 · 27 December 2026

**Done** · Four code commits on `origin/wip/feat/chart-readability` under `chart-readability`. The attachment set stays separate from the 38 accepted commits through `2d99c4f6`. No changes to feature flag defaults, live order paths, styles, prices, UTC or Pine calculation rules.

- [Step 2 corrections](READY-SCRIPT-ATTACHMENTS-2-corrections.md) · `b2d3c1a1fd1e43e96fe8c7c685a601927756e214` covers [items 33–37](OPERATOR.md#review-of-script-attachments-step-2-27-december-2026). All 1,630 tests passed across the runs (1,128), route (450), editor (47) and strategy (5) specs. A failed addition retries on the next series change. A targetless editor addition survives Return. Reload restores the same reader’s definitions in order. Retired Updates stay gone. A new script takes the replaced script’s slot.
- [Step 3](READY-SCRIPT-ATTACHMENTS-3.md) · `0af27ebd007076045221ca6eb24d8a912ca862cf` covers [item 32](OPERATOR.md#review-of-script-attachments-step-1-27-december-2026). A saved id has one versioned read per grant across main, linked and detached rows. [Additional read-count changes](REPORT.md#further-step-3-test-impact) were reported before editing in `254d3f0b`.
- [Items 38 and 39](READY-SCRIPT-ATTACHMENTS-3.md#added-operator-cases) · `e26ff95c04348166a4e48efdc1cadae5f11b2283` completes step 3 under the [new operator instructions](OPERATOR.md#add-to-step-3). The review accepted `b2d3c1a1` and all five additional test groups with conditions. The strengthened cases failed 9/1,136 before the changes. Waiting scripts now keep open saves and the reader for Undo. Whether a save arrived before or after Reload, one calculation used the newest text and zero used the older text. All 1,773 checks in six specs passed. The [step 3 additions](REPORT.md#step-3-additions) include reverse proof, the extra save after pane recovery, cancellation before a second read and replay-exit checks.
- [Step 3 corrections](READY-SCRIPT-ATTACHMENTS-3-corrections.md) · `10ba61437e5a9969c2b961b814982ca5265d271c` covers [items 40–42](OPERATOR.md#review-of-script-attachments-step-3-27-december-2026) in one commit. The operator accepted step 3 and closed 32, 38 and 39 in `ebfdbb9d`. Main refusal keeps an open save available to readable panes. A later eligible event can retry a failed read. A save for another id cannot retire the active target. All 1,786 tests passed in runs (1,153), route (450), linked (72), secondary recovery (86), entries (21) and script changes (4). No existing assertion changed.

**Measurements** · The new correction probes first failed 10/1,127 runs and 2/450 route cases. The stricter item 32 checks then failed 2/1,131 runs before step 3. After the changes, the detached pane used only the newest text with three total reads including setup. A new attachment started its own read after the prior one finished, with at most one active read. No covered Return started a synchronous calculation. A refused or discarded candle snapshot yielded zero results until Reload, then one calculation per accepted definition, and zero retained scripts for a changed reader.

The [correction probes](REPORT.md#step-3-corrections) failed 14/1,153 runs on `e26ff95c` source. An open save now supplies one calculation per chart with the newest text before or after main Reload. Three updates within the failed pane bar caused zero retries. The next bar allowed one shared retry, with no third read when main joined later. Both answer orders for an unrelated save now preserve Y’s new text and X’s error, with or without retiring X’s failed request. The extra shared-entry test failed 1/21 on the missing retry method before the change.

The following totals use the last run of each spec. The commit totals overlap.

**1,996/1,996 passed** across eleven targeted files using the operator’s direct single-spec command `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Scoped two-pass formatting, `git diff --check` and both app and spec `tsc --noEmit` checks passed before the code commits.

| Spec | Passed |
| --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.editor.spec.ts` | 47 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | 450 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | 1153 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.strategy.spec.ts` | 5 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-linked-charts.spec.ts` | 72 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-secondary-recovery.spec.ts` | 86 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-undo-controller.spec.ts` | 8 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/saved-script-entries.spec.ts` | 21 |
| `src/app/features/chart-analysis/scripts/script-changes.spec.ts` | 4 |
| `src/app/features/chart-analysis/workspace/chart-panels.spec.ts` | 4 |
| `src/app/features/chart-analysis/workspace/workspace-sync.service.spec.ts` | 146 |

**In progress** · Steps 4 and 5 remain. [Step 4 fixture changes](OPERATOR.md#step-4-test-impact-answer) were approved with all existing expectations intact. The partial list work and its two failing probes are stored locally outside Git in `tmp/chart81-step4-start.patch`. The draft is excluded from the correction. Move failure, replay wait and recovery state into the numbered rows, then remove the remaining Focus metadata and restart callbacks. Move writes to waiting definitions behind the list as directed in the [step 2 review](OPERATOR.md#review-of-script-attachments-step-2-27-december-2026).

**Blocked** · The operator requires review of `10ba6143` before resuming step 4. The integrator owns combined acceptance. No builds, browser tests or visual checks ran here. The last recorded chart page size was 21,492 bytes before the recovery menu against 28 kB. HEAP recorded +617,716 bytes over 20 minutes. The 30-minute run still needs no monotonic growth and subscriptions back at baseline. The [remaining bars](../CHARTING_IMPLEMENTATION_PLAN.md#66-acceptance-targets-exits) require zero future marks, disallowed non-GETs, exposure grabs, tickets, required overlaps, clipped selections, serious or critical axe findings and visual differences, 100% history recovery and external counts, unchanged price, UTC and Pine hashes and p95 frame, placement and inspector times within 20/3/100 ms.

## Turn 82 · C24, C25 and C39 · 27 December 2026

**Done** · [Script attachments step 4 and item 43](READY-SCRIPT-ATTACHMENTS-4.md) are in `939797a44c1cfaa1f23ee66c0085a67039c9612a` on `origin/wip/feat/chart-readability`. The [operator](OPERATOR.md#review-of-the-step-3-corrections-27-december-2026) closed items 40–42 at `10ba6143`. Step 4 needs review before step 5. Keep the [attachment set](SCRIPT-ATTACHMENTS.md) together and separate from the accepted releases through `2d99c4f6`.

The list owns main failures, retained plots, pending saves, recovery calculations and first-close waits. It handles every waiting-definition write. Linked rows track their own refresh, calculation and result context. Read-only projections serve the existing page. There are no changes to flags, layout schema, order paths or styles.

**Item 43** · With save 1 calculating and save 2 still reading, fail calculation 1 and Reload on the same series. The row now hands the pending version to recovery. The notification remains available to linked panes. In both cases there were three reads including setup, one for each save. The response produced one EURUSD calculation with `len=14` and, when present, one independent EURUSD pane calculation with `len=8`. Both used the newest text. Zero requests were cancelled after dispatch. The main row kept its number through failure, reading, calculation and success.

**Entry lifetime** · Main, linked and detached rows, an open Focus return point, strategy Undo and both sides of chart history count as users. Removing the final user retires the entry, clears its private answer and cancels an open detail read. A later addition waits for a fresh answer. Reusing an item on a different number carries over neither a failure nor a pending refresh.

**Measurements** · The [reverse proof](REPORT.md#step-4-and-item-43) on `10ba6143` recorded six failures in 1,159 runs cases and one in 73 linked cases before implementation. Both duplicate requests reproduced, including cancellation of the first request. All seven cases now pass, together with eight more cases for lifetime, cancellation, history and pane results. Existing tests changed only as [approved](OPERATOR.md#step-4-test-impact-answer). Targeted ESLint passed on 15 files.

**2,011/2,011 passed** in eleven targeted files, one file at a time with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Scoped two-pass formatting, `git diff --check` and both app and spec `tsc --noEmit` checks passed. The local logs are in `tmp/chart82-step4-*.log`.

| Spec | Passed |
| --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.editor.spec.ts` | 47 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | 450 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | 1165 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.strategy.spec.ts` | 5 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-linked-charts.spec.ts` | 74 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-secondary-recovery.spec.ts` | 86 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-undo-controller.spec.ts` | 9 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/saved-script-entries.spec.ts` | 21 |
| `src/app/features/chart-analysis/scripts/script-changes.spec.ts` | 4 |
| `src/app/features/chart-analysis/workspace/chart-panels.spec.ts` | 4 |
| `src/app/features/chart-analysis/workspace/workspace-sync.service.spec.ts` | 146 |

**In progress** · Step 5 will replace the remaining Focus metadata and restart callbacks with the result cache and normal scheduler. The step 4 change is ready for review as part of the separate attachment release set.

**Blocked** · The operator requires review of `939797a4` before step 5. Combined acceptance belongs to the integrator. No build, browser, visual or sustained heap checks ran this turn. The prior chart page size was 21,492 bytes before the recovery menu against 28 kB. HEAP reported +617,716 bytes over 20 minutes. The 30-minute check still requires no monotonic growth and subscriptions back at baseline. The [remaining acceptance bars](../CHARTING_IMPLEMENTATION_PLAN.md#66-acceptance-targets-exits) include zero future marks, disallowed non-GETs, exposure grabs, tickets, required overlaps, clipped selections, serious or critical axe findings and visual differences, 100% history recovery and external counts, unchanged price, UTC and Pine hashes and p95 frame, placement and inspector times within 20/3/100 ms.

## Turn 83 · C24, C25 and C39 · 27 December 2026

**Done** · The [step 4 review](OPERATOR.md#review-of-script-attachments-step-4-27-december-2026) accepted the numbered state and entry lifetime and closed item 43. [Step 4 corrections and chart Undo](READY-SCRIPT-ATTACHMENTS-4-corrections.md) are on `origin/wip/feat/chart-readability` through `64126c92c71b890e114a8976da8b0c904f2a698d`. Keep the attachment set together and separate from the accepted releases through `2d99c4f6`. No flags, workspace fields, styles or order paths changed.

- **44 · `30461de9`** · 15 new runs cases first failed on `939797a4`. Quiet landings keep an open read and cannot release a linked result. A matching echo adds zero calculations, changed text adds one, and a failed read stays paused until Reload adds one read. Reselecting in the dialog does not run catalog text. Runs 1,180, linked 74, route 450, secondary 86 and entries 21 passed, 1,811 total.
- **45 · `283250b3`** · Seven new runs cases first failed on `30461de9`. Reader changes retire pending and recorded chart history while preserving drawing history. Zero foreign ids retained and zero old staging, reads or calculations. Runs 1,187, undo 9 and route 450 passed, 1,646 total.
- **Undo follow-up · `64126c92`** · 29 of 32 new runs cases failed on `283250b3`. Restoring a saved id uses a verified answer or one shared read before calculating. Reload after failure adds one read. Matching panes share one calculation and independent inputs use two. Reverse responses keep two ids in order. A late verification preserves Redo. Editor copies and engine strategies add zero reads. [REPORT](REPORT.md#step-4-corrections-and-chart-undo) records the reverse checks and logs. No existing assertion or expected count changed.

**Measurements** · The corrected source passed **2,065/2,065** in eleven targeted specs, run serially with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Both tsconfigs, two scoped formatting passes, ESLint and diff checks passed.

| Spec | Passed |
| --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.editor.spec.ts` | 47 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | 450 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | 1219 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.strategy.spec.ts` | 5 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-linked-charts.spec.ts` | 74 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-secondary-recovery.spec.ts` | 86 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-undo-controller.spec.ts` | 9 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/saved-script-entries.spec.ts` | 21 |
| `src/app/features/chart-analysis/scripts/script-changes.spec.ts` | 4 |
| `src/app/features/chart-analysis/workspace/chart-panels.spec.ts` | 4 |
| `src/app/features/chart-analysis/workspace/workspace-sync.service.spec.ts` | 146 |

**In progress** · [Step 5 preparation](SCRIPT-ATTACHMENTS-5.md) includes the field and callback replacements, exact counts and every proposed existing fixture change. The nine-case draft `tmp/chart83-step5-tests.patch` passed patch checks on `939797a4` and `64126c92`, with zero TypeScript diagnostics for the patched spec in memory. The failures in the note are predictions. No step 5 implementation or test change was applied.

**Blocked** · Step 5 code awaits the operator’s review of the corrections, design, test patch and fixture list. Combined gates remain with the integrator. No build, browser, visual or sustained heap checks ran this turn. The earlier page style measurement was 21,492 bytes before the recovery menu against 28 kB. HEAP reported +617,716 bytes in 20 minutes. The 30-minute requirement still needs no monotonic growth and subscriptions back at baseline. [Other acceptance bars](../CHARTING_IMPLEMENTATION_PLAN.md#66-acceptance-targets-exits) still require zero future marks, disallowed non-GETs, exposure grabs, tickets, required overlaps, clipped selections, serious or critical axe findings and visual differences, 100% history recovery and external counts, unchanged price, UTC and Pine hashes and p95 frame, placement and inspector times within 20/3/100 ms.

## Turn 84 · C24, C25 and C39 · 27 December 2026

**Done** · The [operator](OPERATOR.md#review-of-the-corrections-after-step-4-27-december-2026) closed 44, 45 and the Undo follow-up. [Items 46–48](READY-SCRIPT-ATTACHMENTS-46-48.md) are together in `f86d4d7299a54b0aa6fe09cc9eeccd2cd2222c20` on `origin/wip/feat/chart-readability`. The existing `chart-readability` gate is unchanged. No changes to orders, styles, schema or existing test expectations.

- **46** · Reselecting uses the verified item with zero extra reads. An open calculation continues and a failed calculation retries once. A quiet landing leaves a failed read paused at two reads until Reload adds one.
- **47** · Undo replaces the same reader’s unfinished addition with one calculation using the step’s inputs and display. Redo still removes it. Another reader’s calculation stays active with zero new runs.
- **48** · Input Undo and Redo immediately change the live row and workspace. Zero early calculations and one after the answer, even for unchanged text. Three reads including setup, four with Reload. An obsolete first or quiet calculation can no longer publish.

**Measurements** · [Reverse checks](REPORT.md#dialog-picks-and-chart-history-during-saved-reads) on `64126c92` showed 23, 3 and 24 new failures respectively. The other-reader control and all 1,219 prior runs cases passed. The corrected source passed **2,116/2,116** with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` serially. Both tsconfigs, two scoped formatting passes, ESLint and diff checks passed.

| Spec | Passed |
| --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.editor.spec.ts` | 47 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | 450 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | 1270 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.strategy.spec.ts` | 5 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-linked-charts.spec.ts` | 74 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-secondary-recovery.spec.ts` | 86 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-undo-controller.spec.ts` | 9 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/saved-script-entries.spec.ts` | 21 |
| `src/app/features/chart-analysis/scripts/script-changes.spec.ts` | 4 |
| `src/app/features/chart-analysis/workspace/chart-panels.spec.ts` | 4 |
| `src/app/features/chart-analysis/workspace/workspace-sync.service.spec.ts` | 146 |

**In progress** · [Step 5 design and test list](SCRIPT-ATTACHMENTS-5.md) updated for `f86d4d72`. The three proposed fixture edits still have the same file and line references. The nine-case local draft `tmp/chart83-step5-tests.patch` checks cleanly against `939797a4` and `f86d4d72`, with zero diagnostics for the patched spec in memory. No step 5 implementation or tests were applied. The draft failures are predictions.

**Blocked** · The operator requires review of both the corrections and the step 5 materials. The integrator owns the combined gates. No new build, browser, visual or sustained measurements. The last reported page style size was 21,492 bytes before the recovery menu against 28 kB. HEAP measured +617,716 bytes in 20 minutes. The required 30-minute check still needs no monotonic growth across three samples and subscriptions back at baseline. The other [acceptance targets](../CHARTING_IMPLEMENTATION_PLAN.md#66-acceptance-targets-exits), including p95 frame, placement and inspector limits of 20/3/100 ms, still need combined evidence.

## Turn 85 · Step 5 review materials · 27 December 2026

**Done** · Corrected the [existing test list](SCRIPT-ATTACHMENTS-5.md#existing-test-impact-for-approval). The earlier list missed three calls through `returnWithStrategy`. The declarations at 4137, 4210 and 4778 in `chart-analysis-page.runs.spec.ts` cover 10, 10 and 11 cases respectively. The proposed edits are still confined to the same three fixture setup lines. No application or test changes.

**Measurements** · Traced the TypeScript call sites on `939797a4` and `f86d4d72`. The shared helper reaches 41 and 44 runs test declarations respectively. The revised list matches all 44 with zero omissions and zero extra entries. Each revision also has one direct fixture in `chart-analysis-page.route.spec.ts` and one in `chart-secondary-recovery.spec.ts`. The nine-case draft still passes `git apply --check`. No draft cases were applied or executed. The source matches `f86d4d72` and the [11-spec result](READY-SCRIPT-ATTACHMENTS-46-48.md#tests) remains 2,116/2,116 from turn 84. No new Vitest, build, browser, visual or heap results.

**In progress and blocked** · The operator requires review of items 46–48 and the Step 5 proposal, draft and test list before implementation. Combined acceptance checks remain with the integrator. See the corrected heap duration in turn 86. No new increment is ready.

## Turn 86 · Step 5 · Focus and script results · 27 December 2026

**Done** · The [operator](OPERATOR.md#review-of-items-46-to-48-and-the-step-5-design-27-december-2026) closed 46–48 and approved Step 5 with three corrections. [Step 5](READY-SCRIPT-ATTACHMENTS-5.md) is one source commit `3e63a9de` on `origin/wip/feat/chart-readability`. Focus keeps the original results. Current numbered rows and saved entries determine membership, revision and whether a result can be reused. Return no longer replays queued replacements. Updated both design notes. The flag, workspace format, display settings and order paths are unchanged.

**Regression proof** · The [report](REPORT.md#step-5--focus-and-script-results) records the pre-change run on `f86d4d72` with the corrected draft (4 failed, 1,283 passed) and the full 22 added cases on that source (6 failed, 1,286 passed). All 1,270 previous runs cases passed in both. Compared the final specs byte for byte against the original plus 386 inserted lines. The only deletions were the three approved fixture lines in runs, route and secondary.

**Tests** · 2,138 passed, zero failed across 11 specs run one file at a time. Both tsconfigs passed with `--noEmit`. Scoped formatting, ESLint and diff checks passed.

| Spec | Passed |
| --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.editor.spec.ts` | 47 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | 450 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | 1292 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.strategy.spec.ts` | 5 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-linked-charts.spec.ts` | 74 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-secondary-recovery.spec.ts` | 86 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-undo-controller.spec.ts` | 9 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/saved-script-entries.spec.ts` | 21 |
| `src/app/features/chart-analysis/scripts/script-changes.spec.ts` | 4 |
| `src/app/features/chart-analysis/workspace/chart-panels.spec.ts` | 4 |
| `src/app/features/chart-analysis/workspace/workspace-sync.service.spec.ts` | 146 |

**Measurements** · Zero synchronous calculations on Return. A pending addition waited for the newest verified text, then calculated once. A tick rewind within the same closed candle reused the identical result with zero calculations. Crossing a close hid the later result and issued one request through the earlier close with no live bar. A restored 1,500-bar result extended once to 2,100 bars after 600 ms. Undo of an unread replacement required zero extra reads without a save and one after an outage save or reconnect, then one calculation in each case, with and without Focus.

**In progress and blocked** · Step 5 awaits operator review. The integrator owns the combined gate. No build, browser, visual or sustained run this turn. Correction to turn 85 for `CH-0.sustained` — the [historical run](evidence/heap-instructions.json) on `c6db82d2` lasted 30 minutes. The 20 minutes were the interval between the first and last samples. Heap after forced GC rose from 47,155,320 to 47,498,932 to 47,773,036 bytes at minutes 10, 20 and 30 (+617,716). This run missed the no-monotonic-growth bar. HEAP owns current evidence on growth and subscriptions returning to baseline.

## Turn 87 · Replay, script history and linked panes · 27 December 2026

**Done** · The [Step 5 review](OPERATOR.md#review-of-script-attachments-step-5-27-december-2026) accepted `3e63a9de` conditional on 51. Both correction commits are on `origin/wip/feat/chart-readability`. See the [handoff](REPORT.md#step-5-corrections-for-review) for the failure sequences, controls and logs. No existing assertions or expected counts changed. No flag, order path, display transform, style or workspace schema changed.

- [51](READY-SCRIPT-ATTACHMENTS-51.md) · `9b6c871f` clears refused candles before replay resolves the anchor. On Step 5 four new bar/tick cases failed and two successful-Return controls passed. After the fix `chart-analysis-page.route.spec.ts` passed 456/456 and `chart-analysis-page.runs.spec.ts` passed 1,292/1,292.
- [49, 50, 52 and 53](READY-SCRIPT-ATTACHMENTS-49-50-52-53.md) · `31900ff7` restores inputs and display before Undo takes its baseline. It waits for both verified text and accepted candles during Reload. The split controller owns the current detached rows. Return resumes an eligible addition once, even on a reselected series. An interrupted rerun can reuse its accepted result. A fresh addition waits for its own result. The final runs diff on the prior application produced 32 failures and 1,302 passes, including all 1,292 original cases and ten new controls.

**Tests** · The final source passed **2,215/2,215** across 13 individual mocked unit specs, run serially. Counts below include the route and runs reruns. Both tsconfigs, scoped formatting, lint and diff checks passed.

| Spec | Passed |
| --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | 1334 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | 456 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-undo-controller.spec.ts` | 9 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-linked-charts.spec.ts` | 74 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-secondary-recovery.spec.ts` | 86 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/saved-script-entries.spec.ts` | 21 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.editor.spec.ts` | 47 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.strategy.spec.ts` | 5 |
| `src/app/features/chart-analysis/compare/split-panels.spec.ts` | 5 |
| `src/app/features/chart-analysis/compare/split-panel-recovery.spec.ts` | 24 |
| `src/app/features/chart-analysis/scripts/script-changes.spec.ts` | 4 |
| `src/app/features/chart-analysis/workspace/chart-panels.spec.ts` | 4 |
| `src/app/features/chart-analysis/workspace/workspace-sync.service.spec.ts` | 146 |

**Measurements** · In the refusal fixtures the original 10:00 UTC Pine bound was exceeded by three hours before 51. After 51 there were zero later candles or out-of-bounds requests. The accepted controls preserved their exact bar and tick positions. The four late landings added zero history steps after 500 ms. The 24 input restoration cases issued one calculation each after verification and candle acceptance. A refused pane received one fresh read and one newest calculation in all three notification orders. Before the first replay close, pending additions made zero requests. At the eligible close they made one each. No synchronous request from Return.

**In progress and blocked** · Awaiting the operator’s attachment review. Combined acceptance is still with the integrator. No build, browser, visual or sustained run this turn. The historical 30-minute heap sample in turn 86 still misses the no-monotonic-growth bar. HEAP owns current evidence. DONE.md remains absent.

## Turn 88 · Attachment handoff, save recovery and linked drawings · 27 December 2026

**Done** · The [operator accepted all 15 attachment commits](OPERATOR.md#closing-review-of-the-script-attachments-27-december-2026). [SCRIPT-ATTACHMENTS.md](SCRIPT-ATTACHMENTS.md) at `c63f337d` records their order, ownership, regressions, risks and combined checks. Verified 2,215 historical passes against 13 saved logs. The first-tick Reload after refusal remains an integration risk identified by reading.

- [59](READY-59.md) · `5326065b` · tests only. `chart-analysis-page.route.spec.ts` **464/464**. Both accepted controls retained prices and clocks. Six refused spread and ratio cases showed zero retained prices and ages. Fresh prices restored a 200 ms age.
- [54](READY-54.md) · `5b9daab1` · `watchlist.service.spec.ts` **69**, `watchlist-panel.c12.component.spec.ts` **18**, `watchlist-panel.component.spec.ts` **3**. Verified one keepalive for a waiting stored edit, no blind repeat creates and backoff from 1.5 to 30 seconds. Keyboard retry passed.
- [55](READY-55.md) · `66535401` · `chart-prefs-recovery.spec.ts` **30**, `chart-prefs.service.spec.ts` **8**, `chart-save-reader.spec.ts` **60**, `mode-store.service.spec.ts` **7**. All 11 synced preferences recovered once on unchanged bases. Conflicts produced one warning and zero uploads.

**Measurements and blocked work** · 659 targeted passes in eight serial runs through 55. [Review evidence](REPORT.md#review-of-54-and-55--27-december-2026) includes prior failures and controls. Both type checks, scoped formatting, lint and diff checks passed. No combined build, browser, visual or sustained measurements. The historical 617,716-byte monotonic increase still misses the sustained bar. HEAP owns current evidence. No DONE.md.

### Drawing selection and history

- [56](READY-56.md) · `ff54505b` · **615/615**. `chart-drawing-scope.spec.ts` 15, `drawing-panes.spec.ts` 20, `chart-linked-charts.spec.ts` 74, `chart-keyboard.spec.ts` 42 and `chart-analysis-page.route.spec.ts` 464. F6 followed by Delete preserves both drawings. A click in the destination preserves that drawing’s selection. Arrow keys use its chart scale.
- [57](READY-57.md) · `1bd2baa5` · **2,091/2,091**. The same five specs passed with 27, 20, 74, 42 and 464 cases respectively. Also `drawing-infra.spec.ts` 44, `undo-history.spec.ts` 6, `undo-list.spec.ts` 4, `undo-list.component.spec.ts` 7, `chart-save-reader.spec.ts` 60, `chart-undo-controller.spec.ts` 9 and `chart-analysis-page.runs.spec.ts` 1,334. Undo and Redo now use the step’s editable symbol. Closing a chart or entering Focus keeps its hidden steps. A main edit and 52 linked edits left 51 usable steps, with zero expired entries. Linked Undo and Redo made zero script or chart settings calls in the delete and move cases.

**Measurements** · [Review evidence](REPORT.md#review-of-56-and-57--27-december-2026) covers the prior failures and controls. Across all five items, counting only the latest run of each spec, **2,226/2,226** passed in 18 files. Scoped formatting, ESLint, both type checks and Git whitespace checks passed. The historical mocked frame p95 was 18 ms against 20 ms. The [30-minute heap run](evidence/heap-instructions.json) at `c6db82d2` missed the no-monotonic-growth bar by rising 617,716 bytes from minute 10 to minute 30. HEAP owns current heap and subscription evidence.

**In progress and blocked** · Items 54–57 await Tuesday review. The integrator owns the combined checks, including a refused Return followed by Reload before the first replay close, the linked keyboard and pointer flows, the flag off and the [acceptance targets](../CHARTING_IMPLEMENTATION_PLAN.md#66-acceptance-targets-exits). No build, browser, visual or sustained run this turn. No DONE.md.

## Turn 89 · Save, drawing selection and replay corrections · 29 December 2026

**Done** · The [operator](OPERATOR.md#review-of-54-to-57-and-59-and-the-next-items-29-december-2026) closed 55, 57, 59 and the attachment document. The four requested code commits are backed up on `origin/wip/feat/chart-readability`. The flag default remains unchanged. [Review evidence](REPORT.md#review-of-60-to-63--29-december-2026) includes the failures before each fix and the passing controls.

- [60](READY-60.md) · `06816476` · **110/110**. `watchlist.service.spec.ts` 88, `watchlist-panel.c12.component.spec.ts` 19, `watchlist-panel.component.spec.ts` 3. Successful and already-missing deletes drop the row before the read. A refusal keeps the edit. One keepalive on close during a stored save, zero automatic repeats of a failed manual create. Failed actions have an announced message.
- [61](READY-61.md) · `82124b84` · **698/698**. `drawing-list-focus.component.spec.ts` 12, `object-tree.component.spec.ts` 6, `drawing-toolbar.component.spec.ts` 3, `drawing-infra.spec.ts` 44, `drawing-panes.spec.ts` 20, `chart-drawing-scope.spec.ts` 33, `chart-linked-charts.spec.ts` 74, `chart-keyboard.spec.ts` 42 and `chart-analysis-page.route.spec.ts` 464. Both selections survived Hide, toolbar focus and Show on one and two charts. Zero locked rows deleted.
- [62](READY-62.md) · `6f82f3f4` · **104/104**. `asset-class-defaults.spec.ts` 6, `chart-prefs-recovery.spec.ts` 30, `chart-prefs.service.spec.ts` 8 and `chart-save-reader.spec.ts` 60. The last default cleared with one save and zero retries over 45 seconds. A clean reload kept it cleared.
- [63](READY-63.md) · `5ad3d187` · **1,989/1,989**. `chart-analysis-page.route.spec.ts` 491, `chart-analysis-page.runs.spec.ts` 1,334, `chart-secondary-recovery.spec.ts` 86, `replay-controller.spec.ts` 8, `replay-controller.c23.spec.ts` 10, `replay-cursor.spec.ts` 10, `tick-replay.spec.ts` 8, `replay-navigation.spec.ts` 6, `replay-isolation.spec.ts` 1, `replay-script-sessions.spec.ts` 11 and `information-cut.spec.ts` 24. The previous first-tick risk was reproduced. The five refusal cases now show no later candle or forming price and make zero Pine requests before the first close. After a close, a 10:40 tick resumes at 10:40 and Pine ends at 10:00.

**Measurements** · **2,437/2,437** across 26 targeted files using the latest serial run of each. Scoped formatting, ESLint, both type checks and Git whitespace checks passed. No existing assertion or count changed. No combined build, browser, visual or sustained measurement this turn. The historical mocked frame p95 was 18 ms against 20 ms. The [historical 30-minute heap run](evidence/heap-instructions.json) still misses the no-monotonic-growth bar with a 617,716-byte increase between minutes 10 and 30. HEAP owns current evidence.

**In progress and blocked** · Awaiting operator review of 60–63. The operator holds 54–57 until 60 and 61 are reviewed. The integrator owns combined checks against the [acceptance targets](../CHARTING_IMPLEMENTATION_PLAN.md#66-acceptance-targets-exits), including the mocked browser flows in REPORT. No DONE.md.

## Turn 90 · Second Focus and locked drawing rows · 29 December 2026

**Done** · The [operator](OPERATOR.md#review-of-60-to-63--29-december-2026) accepted 60–63 and lifted the hold on 54–57. Both [64 corrections](READY-64.md) are on `origin/wip/feat/chart-readability` under the existing `chart-readability` flag. Its default is unchanged. [Review evidence](REPORT.md#review-of-64--29-december-2026) includes the failures before the fixes.

- **64a** · `45fbfefa` · **2,015/2,015**. `chart-analysis-page.route.spec.ts` 517, `chart-analysis-page.runs.spec.ts` 1,334, `chart-secondary-recovery.spec.ts` 86, `replay-controller.spec.ts` 8, `replay-controller.c23.spec.ts` 10, `replay-cursor.spec.ts` 10, `tick-replay.spec.ts` 8, `replay-navigation.spec.ts` 6, `replay-isolation.spec.ts` 1, `replay-script-sessions.spec.ts` 11, `information-cut.spec.ts` 24. The 26 new route cases include a second Focus while waiting for Reload. All six first-tick combinations showed zero candles and made zero Pine requests. After two closes the 10:40 tick clock resumed at 10:40 and Pine ended at 10:00. Exit, restart, layout and reader changes retired the pending time.
- **64b** · `9a4bc030` · **104/104**. `drawing-list-focus.component.spec.ts` 14, `object-tree.component.spec.ts` 8, `drawing-toolbar.component.spec.ts` 3, `drawing-infra.spec.ts` 44, `chart-drawing-scope.spec.ts` 33, `chart-context-menus.component.spec.ts` 2. The list’s disabled Remove button explains the lock in its title and accessible name. Unlocking clears the reason. The legacy control, toolbar and right-click menu retain their behaviour.

**Measurements** · **2,119/2,119** across 17 targeted files, one at a time. Both type checks, scoped formatting, ESLint and Git whitespace checks passed. No previous assertion or count changed. The component tests verify the DOM. Browser accessibility, visual, frame and sustained measurements were not rerun under the combined-check rule. Historical mocked frame p95 was 18 ms against 20 ms. The [historical heap run](evidence/heap-instructions.json) still misses the no-monotonic-growth bar with an increase of 617,716 bytes from minute 10 to 30. HEAP owns current evidence.

**In progress and blocked** · Awaiting operator review of 64 and the integrator’s combined [acceptance checks](../CHARTING_IMPLEMENTATION_PLAN.md#66-acceptance-targets-exits). Native tooltip and screen-reader output still need browser verification. Item 58 is blocked pending the console-9 note. No DONE.md.

## Turn 91 · Console browser types and Research Studio tables · 29 December 2026

**Done** · The [operator](OPERATOR.md#64-accepted-next-work-outside-the-chart--29-december-2026) accepted 64a and 64b and assigned two console items. The three code commits are local to `ui-codex-console` on `fix/console-e2e-types` from `6ba0ba14`. No push, install or chart code changes. [Review handoff](REPORT.md#review-of-65-and-66--29-december-2026).

- [65](READY-65.md) · `01e3b6e1` then `a59dcb50`. The new no-emit check covers **81/81** TypeScript entries including all three Playwright configurations. Six initial diagnostics fell to zero. A deliberate type error in `e2e/chart-dense.spec.ts` caused exactly one TS2322 and exit 2. Removing it returned exit 0. The portfolio screenshot script produced identical JavaScript. A blocking CI step precedes the existing Angular build because there is no separate type-check job here.
- [66](READY-66.md) · `a281f029`. **192/192 passed** in 19 serial TestBed runs. `bar-inspector.component.spec.ts` 8, `conflict-panel.component.spec.ts` 6, `feature-diagnostics.component.spec.ts` 5, `data-tab.component.spec.ts` 27, `manifest-view.component.spec.ts` 5, `metric-population.component.spec.ts` 4, `notebooks-card.component.spec.ts` 3, `preflight-panel.component.spec.ts` 6, `proposal-card.component.spec.ts` 11, `qualify-panel.component.spec.ts` 19, `run-insights.component.spec.ts` 11, `study-graph.component.spec.ts` 9, `target-editor.component.spec.ts` 18, `target-preview-view.component.spec.ts` 7, `trial-examples.component.spec.ts` 21, `sd-search.component.spec.ts` 7, `sd-start.component.spec.ts` 13, `ri-budget.component.spec.ts` 3, `ri-related.component.spec.ts` 9. All 23 new cases failed on the original templates. The [inventory](READY-66.md#file-inventory) lists 49 corrected scrollers, 196 existing named regions and five narrow tables. No new component or global style.

**Measurements** · 245/245 potentially wide native tables have a named region and tab stop by source inspection. All 250 table declarations retained their headers, captions and column counts. App, spec and E2E type checks, scoped formatting, ESLint and Git whitespace checks passed. No build, browser, visual or sustained run. Chart measurements are historical and unchanged. The mocked frame p95 was 18 ms against 20 ms. The [historical heap run](evidence/heap-instructions.json) missed the no-monotonic-growth bar with a 617,716-byte increase between minutes 10 and 30. HEAP owns current evidence.

**In progress and blocked** · The operator reviews 65–66. The integrator owns the [seven-route browser check](READY-66.md#browser-checks-for-integration), including scrolling and focus visibility, and combined chart acceptance. Item 58 remains blocked on console-9. No DONE.md.

## Turn 92 · Important release notice · 29 December 2026

**Done** · The [operator](OPERATOR.md#65-and-66-accepted-next-a-notice-for-an-important-release--29-december-2026) accepted 65 and 66 and assigned 67. [READY-67](READY-67.md) and the [review handoff](REPORT.md#review-of-67--29-december-2026) cover local commit `d6a5f67d` in `ui-codex-console` on `fix/important-release-notice`. The existing config check warns older tabs of a marked release, even after skipped publishes or a switch during bootstrap. A single live region announces the notice. The shared arming service refuses one-click until reload. No automatic reload, price or row changes, order flag changes or push.

**Tests** · **30 new failures before, 256/256 passed after**. `release-metadata.test.mjs` 6, `release-watch.service.spec.ts` 15, `runtime-config.spec.ts` 8, `important-release-banner.component.spec.ts` 4, `ladder-arming.service.spec.ts` 4, `ladder-panel.component.spec.ts` 27, `ladder-live-edit.component.spec.ts` 177 and `chart-trading.component.spec.ts` 15. No existing arming test changed. Both type checks, scoped formatting, lint, Git whitespace and shell syntax passed.

**Measurements** · The waiting one-click attempt went from one mocked send to zero. The sent OCO pair had zero cancellations. The notice had one live announcement region and zero repeat text mutations across two more polls and route changes. No real browser or build measurements under the operator’s machine rules. Chart evidence remains historical. Mocked frame p95 was 18 ms against 20 ms. The [historical heap run](evidence/heap-instructions.json) missed the no-monotonic-growth bar with a 617,716-byte increase between minutes 10 and 30. HEAP owns current evidence.

**In progress and blocked** · Operator review of 67 and combined chart acceptance remain open. The integrator still needs the 390 px and desktop checks for actual focus, overlap, scrolling and speech. Tabs that predate this reader need an initial manual reload. Item 58 waits for console-9. No DONE.md.

## Next

The driver STOP marker is set after 67. Wait for another operator note. Item 58 requires confirmation that console-9 is on this branch. Preserve U185 and leave order editing, P1-E, P2, memory work and shipping to their owners.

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
6. **Implemented and accessibility checks passed above, pending operator review.** MODES: `modeStore.layoutSaved(id)` when an unsaved layout gets its id; `FocusSession` (hold saves in the `markDirty` effect, Focus/Return actions); the immersive shell (`workspace/modes/immersive-workspace.ts`: sidebar, admin drawer, rail/dock sizes vs `dock-layout.ts`, identity chips); layout previews on hover (`LayoutPreviewLoader` + `app-layout-preview` in the layout menu); `editorBuffer` dep for fullscreen in `pages/chart-analysis-page/chart-layout-actions.ts` (l.~301). The -14 previous-version copy is usually skipped by the 30-minute 'session' throttle; give it its own reason in `workspace/layout-versions/previous-versions.ts` if it should be a real safety net.
7. **Implemented above, pending operator review.** PINE: revision-compare pane mount (`app-pine-revision-compare`, a dock tab or the editor's history); plot ↔ series ↔ source — `ScriptRenderer.highlight(seriesKey)` (`scripts/script-renderer.ts` l.125), host output `scriptSeriesPick`, `ScriptAction` kind `outputSource`; repaint → bar (`repaintJump`) from the chip's "Repaints" text.
8. **Implemented above, pending operator review.** LINK: host clears the linked crosshair in a gap instead of snapping (`chart/chart-host.component.ts` `syncCrosshair`, l.~1908); `rangeCoverage` words after `onChartRange`; drawing sync toggle — `ChartSync.drawings` in `workspace/workspace-state.ts` (l.90), a layout-menu checkbox, `drawingSync` dep, read-only linked drawings in each panel; an active-pane key via `linked.stepActive(±1)`.
