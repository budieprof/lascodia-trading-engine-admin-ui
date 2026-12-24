# Chart implementation progress

24 December 2026 · `feat/chart-readability` · starting revision `3734fb12`. Application source, public assets and build inputs at that revision match `f4635f24` by Git diff.

## Done

- Read the console guide, implementation plan, roadmap and research UI kit. Installed the locked dependencies offline through the heavy-job wrapper.
- WS-K defines the mark, placement, obstacle and sparse display contracts. The `chart-readability` flag is off.
- The R0 reader in local commit `9b9d479d` accepts positive integer versions. R0 alone still creates v2 layouts. The branch now opts into v3 only with the flag enabled. Sync retains future fields across page recapture, saves, conflicts, reloads, cache recovery, switching, rename and duplicate. Unload now includes the active revision so a closing tab cannot overwrite a newer layout blindly. A conflicting unconfirmed edit on unload loses to the newer server save on reopen.
- A direct Node smoke check passed all 27 combinations of v3, v4 and v100 with three fit states and three strategy selections. Zero opaque fields were lost through recapture, symbol change and clearing the selection. This covers the pure helpers only. Targeted ESLint and `git diff --check` passed.
- Wrapped Vitest passed **389/389 tests across 48 files**. Counts use the latest targeted run of each spec, excluding repeats. R0 was handed to the operator with 61 tests in seven files. This turn covered 278 passing cases in 28 files including reruns of existing specs.

| Spec | Passed |
| --- | ---: |
| `workspace-state.spec.ts` | 24 |
| `workspace-sync.service.spec.ts` | 20 |
| `device-sizes.spec.ts` | 4 |
| `undo-history.spec.ts` | 5 |
| `chart-analysis-page.overlays-persist.spec.ts` | 3 |
| `chart-analysis-page.view.spec.ts` | 3 |
| `chart-undo-controller.spec.ts` | 4 |
| `clusters.spec.ts` | 4 |
| `density.spec.ts` | 4 |
| `fade.spec.ts` | 3 |
| `strategy-filter.spec.ts` | 4 |
| `placement.spec.ts` | 5 |
| `placement.bench.spec.ts` | 1 |
| `text-metrics.spec.ts` | 3 |
| `obstacles.spec.ts` | 2 |
| `display-frame.spec.ts` | 5 |
| `trade-marks-primitive.spec.ts` | 2 |
| `exposure-model.spec.ts` | 6 |
| `exposure-strip.component.spec.ts` | 4 |
| `strategy-picker.component.spec.ts` | 4 |
| `shared/pine-chart/lwc/paint-markers.spec.ts` | 18 |
| `trade-layer.spec.ts` | 16 |
| `position-lines.spec.ts` | 13 |
| `chart-overlay-settings.paper.spec.ts` | 3 |
| `chart-overlay-settings.spec.ts` | 4 |
| `chart-overlays-menu.template.spec.ts` | 2 |
| `chart-overlays-menu.component.spec.ts` | 4 |
| `overlay-renderer.spec.ts` | 5 |
| `scale-fit.spec.ts` | 6 |
| `script-renderer.spec.ts` | 34 |
| `chart-bottom-bar.component.spec.ts` | 11 |
| `edge-indicators-primitive.spec.ts` | 5 |
| `inspector-model.spec.ts` | 6 |
| `mark-inspector.component.spec.ts` | 6 |
| `overlay-hits.spec.ts` | 3 |
| `provenance.spec.ts` | 8 |
| `chart-commands.spec.ts` | 60 |
| `shared/pine-chart/lwc/paint-drawings.spec.ts` | 20 |
| `script-display.spec.ts` | 14 |
| `trade-layers-loader.spec.ts` | 9 |
| `chart-display-layer.spec.ts` | 5 |
| `pine-obstacles.spec.ts` | 7 |
| `event-marks-renderer.spec.ts` | 6 |
| `chart-palette.spec.ts` | 4 |
| `chart-records.spec.ts` | 4 |
| `trade-link-renderer.spec.ts` | 1 |
| `strategy-catalogue.component.spec.ts` | 3 |
| `layer-groups-menu.component.spec.ts` | 2 |

- **R0 ready for operator review** in [READY-R0.md](READY-R0.md). R0 is isolated in `9b9d479d`. Test harness and release notes are in `77120b83`. Mocked `e2e/chart-dense.spec.ts` passed 2/2 on the branch and 1/1 baseline on `f4635f24`. Repeats are excluded from the counts.
- The WS-A Pine marker refactor in `3bf81c31` shares stacking and projection math between the painter and the footprint probe. Repeating the flag-off check gave the same screenshot as R0. Targeted strict TypeScript checking including the new components, helpers and tests passed.
- WS-D in `6f5de8ba` adds an optional menu picker with strategy isolation and restoration, including hidden ids. WS-C in `5e7e16c4` supports priority price tags, hit boxes at their placed locations and read-only external lines. WS-E in `603e9451` adds an optional fit selector and a price-range policy for trade overlays and script layers. Each leaves the legacy path active until WS-F connects it.
- WS-E in `f20c901b` projects off-screen exposure using the series coordinate conversion, original price and instrument distance units. Seven chips and a stop tag had zero overlaps in the unit test. In `4a8dc85c` the inspector handles 60 records in two pages of 50 and 10. The model tests cover DST across entry and exit, replay cuts, stale external observations, reserved candle space and coincident external and managed lines. The component tests cover focus, permission loss, clipboard failure and pointer isolation. Targeted Angular compiler checks with strict templates passed, as did ESLint.

- Integration checkpoint `09bf402642ea` connects WS-A through WS-F on the primary chart behind the off flag. Targeted strict Angular compilation, ESLint and Git checks passed. The mocked browser run passed **11/11** in one invocation. It covered eight cases in `e2e/chart-dense.spec.ts`, two in `e2e/order-safety.spec.ts` and one in `e2e/a11y.spec.ts`. This checkpoint has not cleared the P0 release gate.

## In progress

- WS-0 uses the dense EURUSD fixture, a mocked engine and a local Playwright config with an isolated loopback dev server. The reference build inputs in ignored `tmp/chart-reference` were extracted with `git archive f4635f24` inside this checkout. The Linux visual matrix remains open. The pinned offline mock in `bad85187` is Git blob `0474c7da152b06c9a98f90acdd79c0689613a19f`.
- WS-A and WS-B now supply the primary chart with a shared frame, Pine box, label and marker obstacles, true-price tags, age fading and the hidden list. Per-script box and label opacity is opt-in on display copies. Event flags and trade links consume display settings.
- WS-C and WS-D now connect identity and account scoped book reads, the strip and catalogue to the page. Symbol context changes load the catalogue. Name filtering stays local and numeric ID lookup uses debounced GET. The operator requested a read-POST exception in `OPERATOR.md`. The user's unchanged display control rule takes precedence pending clarification. A typed name does not trigger a POST.
- WS-E and WS-F now connect capture-phase read-only hits, edge chips, keyboard and hover inspection, fit modes, density, commands and v3 mirrors behind disabled `chart-readability`. Display-only preferences wait in the device cache to accompany the next ordinary edit. The temporary edge fit is outside the saved preferences.
- The mocked browser journeys pass, including symbol and replay changes. Wider viewport evidence, sustained measurements and the Linux matrix remain open. P1 follows P0. C20–C22 remain untouched and P2 stays out of scope.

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
- Targeted strict Angular compilation and updated TypeScript lint passed. Compressed Sass output measured 15,317 bytes for the page, 3,362 for the overlay menu and 1,356 for the legend. Angular production budget verification remains open. Shared wrapper waits included 27 minutes for the first Vitest group and about 92 minutes for compilation. No job bypassed the wrapper.
- The full overlap and clipping matrix, unchanged-anchor and Pine combinations, complete history and unknown-only recovery counts, sustained run and Linux baseline review remain open. No live review, release or rollout was attempted. The operator controls those steps. No new shippable increment yet.

## Next

1. Complete P0 measurement coverage on `09bf402642ea`. Measure overlap, clipping and hidden-record membership at three viewports, three zooms and two themes. Include the inspector, a viewport change during keyboard navigation and a dense right edge. Exercise all density × fade × fit × flag combinations against the unmodified source records and Pine outputs.
2. Finish the WS-F audit of console-owned signal, analysis and rollover marks, Tester navigation and per-layout recovery of staged display preferences. Keep typed name search local until the conflict between the original no-POST rule and the operator's four-route exception is resolved.
3. Complete the Linux visual matrix and review, the 30-minute synthetic feed with layout cycling, production budget verification under the local-only constraint and the final P0 gate. Keep the default flag off. P1 follows the gate with C20–C22 separately flagged off. The operator handles all shipping and live review.
