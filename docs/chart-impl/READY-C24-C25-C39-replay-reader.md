# C24, C25 and C39 · Protect deferred Pine runs at the first replay close

Review `5db54c32bb40e46035e091c375bbe7879246de64` on `origin/wip/feat/chart-readability`. The change uses `chart-readability`. Flag defaults and live order paths are unchanged.

A run waiting for the first closed replay candle keeps its reader. The first close and replay exit check that reader and the current permission before running. A permission pause releases the replay wait so the saved source refresh owns the restart.

## Regression evidence

At `2c23ca54`, `chart-analysis-page.runs.spec.ts` failed 8/294. At both the first close and exit the page could run across a person or organisation change, raise a permission error or run before a fresh saved source arrived. The passing cases include the original reader with and without a grant gap, ten seconds of simulated time and the exact replay cutoff.

**751/751 passed** across 3 files. Each file ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Component files also used `--config vitest.components.config.mts`. Both app and spec `tsc --noEmit` checks passed before commit.

| Spec | Runner | Passed |
| --- | --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | Unit | 446 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | Unit | 294 |
| `src/app/features/chart-analysis/replay/replay-script-sessions.spec.ts` | Unit | 11 |

## Risks and handoff

In the combined run, move the clock and change the viewer grant together. Verify one saved run through the first close, a live bound on exit and no request for a different reader.

The integrator owns the [combined checks](REPORT.md#turn-73-checks). The operator reviews and ships.
