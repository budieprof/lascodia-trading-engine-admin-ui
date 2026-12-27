# C25 and C39 · Withhold unverified main plots and logs

Review `5e6f750d77b3311a4c524e9e1a2e3731fe144c01` on `origin/wip/feat/chart-readability`. This change uses `chart-readability`. Flag defaults and live order paths are unchanged.

Main chart plots and Pine Logs now use the same reader, permission and pause checks as the automatic scheduler. A queued quiet rerun also checks those conditions at execution. The retained definition, inputs and display settings remain available for recovery.

## Regression evidence

At `54b16819`, six of seven new cases failed in `chart-analysis-page.runs.spec.ts`. The chart could display an old result or logs after denial, regrant, read failure or reader change. A queued quiet run could execute stale text. The same run also identified the separate linked-pane race covered in the next increment.

**956/956 passed** across 4 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Component specs also used `--config vitest.components.config.mts`. Both app and spec `tsc --noEmit` checks passed before commit.

| Spec | Runner | Passed |
| --- | --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.editor.spec.ts` | Unit | 47 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | Unit | 447 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | Unit | 392 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-linked-charts.spec.ts` | Unit | 70 |

## Risks and handoff

The normal candle-refusal path still preserves plots for a permitted reader. Verify the first frame after access changes and the flag-off path in the combined mocked journey.

The integrator owns the [combined checks](REPORT.md#turn-75-checks). The operator reviews and ships.
