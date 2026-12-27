# C25 and C39 · 25 · Settle the linked pane without a tick

Review `0c6d0a34916ee95f0994b70f8cdd77d11c8cfc39` on `origin/wip/feat/chart-readability`. The change uses `chart-readability`. Flag defaults and live order paths are unchanged.

A saved lookup still pending at same-series Return can confirm the existing result. The main chart releases it for sharing only when the grant, item, inputs, result, series, candle style and replay head still match. An empty or failed read exposes a retry in the linked pane. Changed text still calculates.

## Regression evidence

At `66d24f74`, `chart-analysis-page.runs.spec.ts` failed 10/820 cases. A strategy or indicator could remain paused in the linked pane without a new price after identical text, an early reply, a failed or empty read, or an echo with a hidden main script.

Test names include `settles a same-series Focus lookup in the linked`.

**1342/1342 passed** across 4 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Both app and spec `tsc --noEmit` checks passed before commit.

| Spec | Runner | Passed |
| --- | --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | Unit | 447 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | Unit | 820 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.strategy.spec.ts` | Unit | 5 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-linked-charts.spec.ts` | Unit | 70 |

## Risks and handoff

Check a closed market with a strategy and a hidden indicator. A same-text reply must release the exact existing result. A refusal should show Reload, with no private result shared while permission is missing.

The integrator owns the [combined checks](REPORT.md#turn-78-checks). The operator reviews and ships.
