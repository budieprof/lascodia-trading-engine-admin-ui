# C24, C25 and C39 · Recheck a saved calculation when the response arrives

Review `3b521dd0a9b95d7c1106ff29247861d107552783` on `origin/wip/feat/chart-readability`. The change uses `chart-readability`. Flag defaults and live order paths are unchanged.

A result can arrive after the selected candles or replay boundary changes and before the page effects run. Check the request again before accepting it. Keep the row paused until a compatible result lands.

## Regression evidence

At `24fd0fd8`, `chart-analysis-page.runs.spec.ts` failed 10/529 cases when the first reply beat the page effects. The obsolete result released the pause on both main and layout rows.

**1046/1046 passed** across 3 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Both app and spec `tsc --noEmit` checks passed before commit.

| Spec | Runner | Passed |
| --- | --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | Unit | 447 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | Unit | 529 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-linked-charts.spec.ts` | Unit | 70 |

## Risks and handoff

Exercise a reply in the same turn as a style change, entry, rewind, exit and the wait for the first close. Trade replay and Focus return must not start a fresh calculation.

The integrator owns the [combined checks](REPORT.md#turn-76-checks). The operator reviews and ships.
