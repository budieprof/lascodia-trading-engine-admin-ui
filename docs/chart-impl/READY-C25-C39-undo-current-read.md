# C25 and C39 · Reuse only the current lookup on strategy Undo

Review `51e1e42c4f122bdaee7b429969e75e9c7d626885` on `origin/wip/feat/chart-readability`. The change uses `chart-readability`. Flag defaults and live order paths are unchanged.

Undo reuses an outstanding saved detail for the same strategy and viewer grant. A new save or reconnect supersedes that request even while the strategy is absent. If candle access is interrupted, recovery holds the strategy settings until candles return.

## Regression evidence

At `64b9b9bb`, `chart-analysis-page.runs.spec.ts` failed 6/717 cases. Undo could issue a second detail request or accept a late answer for a revision superseded while the strategy was off the chart.

Test names include `keeps one current saved lookup for the strategy restored by Undo`.

**1247/1247 passed** across 5 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Both app and spec `tsc --noEmit` checks passed before commit.

| Spec | Runner | Passed |
| --- | --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.editor.spec.ts` | Unit | 47 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | Unit | 447 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | Unit | 717 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.strategy.spec.ts` | Unit | 5 |
| `src/app/features/chart-analysis/scripts/script-settings.spec.ts` | Unit | 31 |

## Risks and handoff

Check the previous strategy’s inputs, capital, pyramiding and display after Undo. A new attachment or another reader must never receive the earlier response.

The integrator owns the [combined checks](REPORT.md#turn-78-checks). The operator reviews and ships.
