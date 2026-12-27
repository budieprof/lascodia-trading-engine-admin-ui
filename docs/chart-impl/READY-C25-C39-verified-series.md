# C25 and C39 · Retarget a verified Pine calculation after a series switch

Review `31f863cf876a4e7efa6a693ec828cf5b52af168d` on `origin/wip/feat/chart-readability`. This change uses `chart-readability`. Flag defaults and live order paths are unchanged.

Recovery records the series actually requested. A switch retires that calculation and reuses the verified source with the selected symbol, interval, inputs and display settings. A return to the original series still supersedes the intervening request. Missing candles hold the restart until the chart accepts its next load.

## Regression evidence

At `c4110b39`, `chart-analysis-page.runs.spec.ts` failed 8/423 cases before the series change. The old request survived a switch on both main and layout rows. A further immediate-result check failed 1/425 during development because the older row ran again after synchronous success.

**966/966 passed** across 3 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Component specs also used `--config vitest.components.config.mts`. Both app and spec `tsc --noEmit` checks passed before commit.

| Spec | Runner | Passed |
| --- | --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | Unit | 447 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | Unit | 449 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-linked-charts.spec.ts` | Unit | 70 |

## Risks and handoff

Check fast symbol and interval changes on a slow saved calculation, including a return to the first symbol and a candle interruption. Do not issue an extra detail read when the source is already verified.

The integrator owns the [combined checks](REPORT.md#turn-75-checks). The operator reviews and ships.
