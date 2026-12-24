# Chart implementation progress

24 December 2026 · `feat/chart-readability` · starting revision `3734fb12`. Application source, public assets and build inputs at that revision match `f4635f24` by Git diff.

## Done

- Read the console guide, implementation plan, roadmap and research UI kit. Installed the locked dependencies offline through the heavy-job wrapper.
- WS-K defines the mark, placement, obstacle and sparse display contracts. The `chart-readability` flag is off.
- The R0 reader in local commit `9b9d479d` accepts positive integer versions. New layouts still use v2. The pure v2 to v3 migration is opt-in with no runtime caller enabling it. Sync retains future fields across page recapture, saves, conflicts, reloads, cache recovery, switching, rename and duplicate. Unload now includes the active revision so a closing tab cannot overwrite a newer layout blindly. A conflicting unconfirmed edit on unload loses to the newer server save on reopen.
- A direct Node smoke check passed all 27 combinations of v3, v4 and v100 with three fit states and three strategy selections. Zero opaque fields were lost through recapture, symbol change and clearing the selection. This covers the pure helpers only. Targeted ESLint and `git diff --check` passed.
- Wrapped Vitest passed **250/250 tests across 36 files**. Counts use the latest targeted run of each spec, excluding repeats. R0 accounts for 61 tests in seven files.

| Spec | Passed |
| --- | ---: |
| `workspace-state.spec.ts` | 24 |
| `workspace-sync.service.spec.ts` | 18 |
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
| `chart-overlay-settings.spec.ts` | 3 |
| `chart-overlays-menu.template.spec.ts` | 2 |
| `chart-overlays-menu.component.spec.ts` | 4 |
| `overlay-renderer.spec.ts` | 4 |
| `scale-fit.spec.ts` | 6 |
| `script-renderer.spec.ts` | 34 |
| `chart-bottom-bar.component.spec.ts` | 11 |
| `edge-indicators-primitive.spec.ts` | 5 |
| `inspector-model.spec.ts` | 6 |
| `mark-inspector.component.spec.ts` | 6 |
| `overlay-hits.spec.ts` | 3 |
| `provenance.spec.ts` | 8 |

- **R0 ready for operator review** in [READY-R0.md](READY-R0.md). R0 is isolated in `9b9d479d`. Test harness and release notes are in `77120b83`. Mocked `e2e/chart-dense.spec.ts` passed 2/2 on the branch and 1/1 baseline on `f4635f24`. Repeats are excluded from the counts.
- The WS-A Pine marker refactor in `3bf81c31` shares stacking and projection math between the painter and the footprint probe. Repeating the flag-off check gave the same screenshot as R0. Targeted strict TypeScript checking including the new components, helpers and tests passed.
- WS-D in `6f5de8ba` adds an optional menu picker with strategy isolation and restoration, including hidden ids. WS-C in `5e7e16c4` supports priority price tags, hit boxes at their placed locations and read-only external lines. WS-E in `603e9451` adds an optional fit selector and a price-range policy for trade overlays and script layers. Each leaves the legacy path active until WS-F connects it.
- WS-E in `f20c901b` projects off-screen exposure using the series coordinate conversion, original price and instrument distance units. Seven chips and a stop tag had zero overlaps in the unit test. In `4a8dc85c` the inspector handles 60 records in two pages of 50 and 10. The model tests cover DST across entry and exit, replay cuts, stale external observations, reserved candle space and coincident external and managed lines. The component tests cover focus, permission loss, clipboard failure and pointer isolation. Targeted Angular compiler checks with strict templates passed, as did ESLint.

## In progress

- WS-0 uses the dense EURUSD fixture, a mocked engine and a local Playwright config with an isolated loopback dev server. The reference build inputs in ignored `tmp/chart-reference` were extracted with `git archive f4635f24` inside this checkout. The visual matrix and flag-on journeys remain open. The pinned offline mock in `bad85187` is Git blob `0474c7da152b06c9a98f90acdd79c0689613a19f`.
- WS-B transforms and WS-D candidate filtering and picker in `8a7aa874` are isolated. Numeric lookup uses GET. Name search is local. The symbol catalogue and supplying the optional picker from the page remain open. The user rule prohibits launching a strategy list POST from any display control.
- WS-A has tested placement, metrics, obstacles, a display frame and a trade mark primitive. Collecting actual pane obstacles, including script boxes and labels, and registering the layer with the host remain open.
- WS-C has DTOs, a pure summary, scoped polling, strip, badge and external line builders with unit tests. The grab set continues to contain only managed positions and orders. Connecting price tag placement to the frame, event interception where external and actionable lines coincide, browser order safety and page wiring remain open.
- WS-E needs the host to supply the edge and inspector layers, keyboard and hover triggers, temporary orders fit, accessibility announcements and study scale providers. Final WS-F wiring and the combined gate remain open. P1 follows the P0 gate. C20–C22 have not started and order editing is unchanged. P2 is outside this work.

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
- These are flag-off measurements. The baseline has 113 visible paper labels, approximately 566 overlapping text pairs and an off-screen target. The load-and-pan runs included pre-existing startup POSTs and one intercepted layout PUT. No new control has passed the browser request gate yet.
- The shared wrapper queued the first Vitest job for 94 minutes and the first Playwright attempt for over five hours. The initial Playwright helper had a duplicate declaration, corrected before the passing runs. No job bypassed the wrapper.
- No combined, Linux visual, sustained, owner or rollout evidence yet. Production, deployment, external tracking and live review are operator-only. P0 and P1 are incomplete. No DONE claim.

## Next

1. Complete WS-A script box and label bounds and WS-D symbol candidate sourcing. Connect the WS-C and WS-E hit checks in the capture phase before any trading handler.
2. Supply the WS-F host and page adapters behind the disabled flag, including replay cuts, inspector navigation, temporary fit, density, fading, exposure, commands, loader and the v3 mirrors. Confirm the chart never saves a temporary fit.
3. Complete the WS-0 visual matrix and P0 browser journeys. Verify display changes never trigger a non-GET, including a debounced layout save. Keep the flag off and the existing order path intact. Run targeted checks through the shared wrapper.
