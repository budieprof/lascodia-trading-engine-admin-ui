# C25 and C39 · 22 · Recheck a save after the pair’s first accepted candle

Review `2cb32a2f558e05d678b0b1fd4ede9424cd8a2433` on `origin/wip/feat/chart-readability`. The change uses `chart-readability`. Flag defaults and live order paths are unchanged.

A save or reconnect while a pair waits for its first joined price retires the earlier calculation. The first accepted candles release one lookup and one calculation using the latest source. A second push coalesces with the first. Without a save the verified source still resumes directly.

## Regression evidence

At `678af465`, `chart-analysis-page.runs.spec.ts` failed 8/666 cases. For an existing chart and a first layout run, a push, reconnect, repeated push or failed lookup could calculate the previous verified revision when the candles arrived.

Test names include `waits for accepted pair candles and checks the newest announced revision`.

**1183/1183 passed** across 3 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Component specs also used `--config vitest.components.config.mts`. Both app and spec `tsc --noEmit` checks passed before commit.

| Spec | Runner | Passed |
| --- | --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | Unit | 447 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | Unit | 666 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-linked-charts.spec.ts` | Unit | 70 |

## Risks and handoff

Check a delayed second leg, a superseded load, a failed detail request and a new reader. No calculation may precede candle acceptance. A removed script must stay removed.

The integrator owns the [combined checks](REPORT.md#turn-77-checks). The operator reviews and ships.
