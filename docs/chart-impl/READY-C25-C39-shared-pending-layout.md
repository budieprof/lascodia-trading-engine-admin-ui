# C25 and C39 · Wait for the matching first layout result

Review `c4110b395902a67c0910691818edade02d21bff5` on `origin/wip/feat/chart-readability`. This change uses `chart-readability`. Flag defaults and live order paths are unchanged.

The linked script now waits for an equivalent saved row that is still pending in the restored layout. Reload and reconnect recover the same pair. Removal, a different series or distinct inputs let the pane calculate independently. A completed result still has to pass the normal sharing checks.

## Regression evidence

At `da149c72`, `chart-analysis-page.runs.spec.ts` failed 9/409 cases. The matching pane started its own detail read before the layout had a result. That made two requests when the pair needed one.

**930/930 passed** across 4 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Component specs also used `--config vitest.components.config.mts`. Both app and spec `tsc --noEmit` checks passed before commit.

| Spec | Runner | Passed |
| --- | --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | Unit | 447 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | Unit | 409 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-linked-charts.spec.ts` | Unit | 70 |
| `src/app/features/chart-analysis/workspace/chart-panels.spec.ts` | Unit | 4 |

## Risks and handoff

Verify matching and changed pane settings during a slow layout load. Check the chart type, series, reader and inputs before reusing any result.

The integrator owns the [combined checks](REPORT.md#turn-75-checks). The operator reviews and ships.
