# C25 and C39 · Keep saved rows paused through calculation

Review `54b16819d40a3e75b4461b5f61a6a64eede0b8b6` on `origin/wip/feat/chart-readability`. This change uses `chart-readability`. Flag defaults and live order paths are unchanged.

A verified detail read now starts the calculation with the saved inputs while the pause remains attached. A failed calculation keeps its diagnostic and offers Reload. An accepted retry or a later saved revision can replace it. Only landing the result releases the row, including its linked copy.

## Regression evidence

At `f4f75db9`, `chart-analysis-page.runs.spec.ts` failed 16/385 cases. The first failed calculation lost the pause, allowed scheduling the old row and could ignore Reload or a return to the original saved text.

**949/949 passed** across 4 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Component specs also used `--config vitest.components.config.mts`. Both app and spec `tsc --noEmit` checks passed before commit.

| Spec | Runner | Passed |
| --- | --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.editor.spec.ts` | Unit | 47 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | Unit | 447 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | Unit | 385 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-linked-charts.spec.ts` | Unit | 70 |

## Risks and handoff

The checks use mock calculations. Exercise the Reload button and a failed calculation followed by a newer saved revision with matching linked inputs.

The integrator owns the [combined checks](REPORT.md#turn-75-checks). The operator reviews and ships.
