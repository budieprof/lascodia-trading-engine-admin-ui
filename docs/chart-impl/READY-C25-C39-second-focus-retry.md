# Share a linked retry across two Focus sessions

Review `246e1c81cfecb57df2400686f38566b4bb576b06` on `origin/wip/feat/chart-readability`. The change uses `chart-readability`. Flag defaults and live order paths are unchanged.

A pane returning from a second Focus reuses the active confirmation for the same reader and grant. Failure or an empty answer during detachment restores the Reload message instead of issuing a second lookup. The main indicator keeps running.

## Regression evidence

At `fda1f8c7`, `chart-analysis-page.runs.spec.ts` failed 10/1,061 cases. An early error could leave the main row paused and the linked row waiting. A different pane series could request a duplicate read and miss the answer to the original one.

Test filters include `checks one linked retry across a second Focus on the same series`.

**1578/1578 passed** across 3 targeted files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Both app and spec `tsc --noEmit` checks passed before commit.

| Spec | Passed |
| --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | 447 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | 1061 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-linked-charts.spec.ts` | 70 |

## Risks and handoff

Fail the first read and select Reload. Enter Focus again before the reply. Check a matching pane and a different series before, across and after paint. A new save supersedes the retry. Removal, a viewer change or another layout must not inherit the old result.

The integrator owns the [combined checks](REPORT.md#turn-80-checks). The operator reviews and ships.
