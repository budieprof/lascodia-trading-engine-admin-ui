# Script history, detached panes and pending additions · items 49, 50, 52 and 53

Commit `31900ff7058e81ce4961b86d7688d9ef3bd1ad9c` on `origin/wip/feat/chart-readability` follows [item 51](READY-SCRIPT-ATTACHMENTS-51.md) in the attachment set. It is ready for [operator review](OPERATOR.md#review-of-script-attachments-step-5-27-december-2026). The existing `chart-readability` gate and default are unchanged. No workspace fields, styles, order paths or Pine output transformations changed.

## Changes and regression proof

| Item | New runs cases on `9b6c871f` | Result after correction |
| --- | --- | --- |
| 49 | `keeps Redo after a late … result lands` failed 4/4 for editor copies and engine strategies with inputs alone and with display. | The row has both values immediately. After the microtask, the result and 500 ms cause zero history revisions. Redo applies the edited values. |
| 50 | `joins a save on … during same-series …` failed 20/24. All 16 no-grant or waiting cases missed the handoff. Four replies before a refresh with a still-valid reader ran too soon. The four replies after that refresh were controls. | Real page Reload with and without a navigation grant and the synthetic first-bar wait all defer dispatch until candles and verified text are available. The single save read feeds one calculation with the step’s inputs, including a same-text reply. |
| 52 | `keeps a saved change on a refused pane across Focus` failed 2/3 for a save or reconnect after refusal. Save before refusal passed. | Retry reads once and calculates the newest text once. Zero calculations with the old text. The split controller owns the held panels. |
| 53 | `starts a waiting … after replay reselects the loading original series` failed 4/6. The failed indicator and strategy stayed failed as required. | Both additions run once through the restored close. Before the first close they wait, then run once. No live bar and no synchronous request from Return. |
| 53 | `retains only the incumbent` and `uses the new indicator display` failed 2/5 with matching inputs. Controls were two different-input cases and a completed addition. | An unfinished re-addition cannot publish the removed row. Only the incumbent remains accepted until replacement succeeds. The indicator uses its own display. An interrupted rerun can still use the matching result. |

## Tests

**2,215/2,215 passed** across 13 specs, one at a time with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. The logs are `tmp/chart87-review-*.log`. Both TypeScript configurations, two-pass scoped formatting, ESLint and Git diff checks passed.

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

The additions and fixture setup in `tmp/chart87-group-final-tests.patch` produced **32 failed and 1,302 passed** on the prior application in `tmp/chart87-group-final-red.log`. All 1,292 existing runs cases passed there. The ten new controls are identified above. The patch compares byte for byte with the final runs spec diff. Only the split fixture and imports changed in existing code. All existing assertions and counts stayed intact.

## Risks

A first run and an interrupted rerun may have the same key and inputs. Keep the busy reselection route cases beside the pending addition cases during integration. A read can also land during a same-series refresh while the old window is still authorised. Keep the two reply orders, the missing grant and the synthetic first-bar cases in the gate. Browser, visual, build and sustained checks remain with the integrator and HEAP.
