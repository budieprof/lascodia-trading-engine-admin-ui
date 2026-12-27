# C24, C25 and C39 · Share the first matching live calculation on replay exit

Review `76913a6e69dc7f5af1b63ccbc54a6dd423298c32` on `origin/wip/feat/chart-readability`. The change uses `chart-readability`. Flag defaults and live order paths are unchanged.

A linked pane that is still waiting for a verified saved script now distinguishes a replay result from the live calculation scheduled on exit. It waits for the live result when the reader, chart, inputs and properties match. Hidden main indicators, removal and distinct inputs allow a separate pane run.

## Regression evidence

At `3b521dd0`, `chart-analysis-page.runs.spec.ts` failed 4/545 cases. The pane made a second detail request when recovery landed during replay and the main chart was about to return to live.

**1066/1066 passed** across 4 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Both app and spec `tsc --noEmit` checks passed before commit.

| Spec | Runner | Passed |
| --- | --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | Unit | 447 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | Unit | 545 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-linked-charts.spec.ts` | Unit | 70 |
| `src/app/features/chart-analysis/workspace/chart-panels.spec.ts` | Unit | 4 |

## Risks and handoff

Check live → replay → live and restored layouts. Inspect the pane while the first live request is still outstanding. The pane must never substitute the replay result or the previous live plot.

The integrator owns the [combined checks](REPORT.md#turn-76-checks). The operator reviews and ships.
