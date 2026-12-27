# C25 and C39 · Refresh saved scripts across candle and viewer outages

Review `41642f788db6fa771dc154e69d0363adae582ffa` on `origin/wip/feat/chart-readability`. The change uses `chart-readability`. Flag defaults and live order paths are unchanged.

When candle access pauses the chart, the layout definition records in memory whether its saved source needs a fresh read. A returned viewer still waits for accepted candles. If an editor Update fails, the saved script it replaces receives the same check. Editor copies keep their own text and the layout format is unchanged.

## Regression evidence

At `5db54c32`, `chart-analysis-page.runs.spec.ts` failed 5/301. The chart used the older layout text after the viewer returned ahead of candles. A further case failed 1/302 when candles returned before a denied Update and the Update was rejected. The passing cases include a canceled read, each order of access loss, a different reader, retained settings and the editor draft.

**774/774 passed** across 3 files. Each file ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Component files also used `--config vitest.components.config.mts`. Both app and spec `tsc --noEmit` checks passed before commit.

| Spec | Runner | Passed |
| --- | --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | Unit | 446 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | Unit | 302 |
| `src/app/features/chart-analysis/workspace/workspace-state.spec.ts` | Unit | 26 |

## Risks and handoff

Test both return orders in a mounted page with a slow My scripts list. A canceled detail read may require a new GET once candles are accepted. The interrupted read must cause zero runs.

The integrator owns the [combined checks](REPORT.md#turn-73-checks). The operator reviews and ships.
