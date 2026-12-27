# C25 and C39 · 16 · Retry failed reads after Reload or candle recovery

Review `6282a5e87ece81002b5d7bc8c6ec0ed57b6a26b0` on `origin/wip/feat/chart-readability`. The change uses `chart-readability`. Flag defaults and live order paths are unchanged.

Every completed, cancelled, failed or empty read releases its active slot. A separate failure marker prevents incidental signal updates from retrying it. Accepted candles, regrant or a fresh notification allow one new read. Deleted or unshared scripts get specific messages without a calculation.

## Regression evidence

At `0135839a`, `chart-analysis-page.runs.spec.ts` failed 14/362 and `chart-analysis-page.route.spec.ts` failed 1/447. Reload accepted candles but made just one total detail read instead of two. A failed read while candles were unavailable also left a completed subscription in the active map.

**989/989 passed** across 4 files. Each file ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Component files also used `--config vitest.components.config.mts`. Both app and spec `tsc --noEmit` checks passed before commit.

| Spec | Runner | Passed |
| --- | --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | Unit | 447 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | Unit | 362 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-linked-charts.spec.ts` | Unit | 69 |
| `src/app/features/chart-analysis/scripts/chart-script.service.spec.ts` | Unit | 111 |

## Risks and handoff

The route test exercises Reload with a deferred candle response. Check the real button, transient failures, permission changes and the pause message during the combined mocked browser journey.

The integrator owns the [combined checks](REPORT.md#turn-74-checks). The operator reviews and ships.
