# C25 and C39 · Refresh the surviving linked pane after candle access returns

Review `30180719f607f7db1ae464ff8a702455fc9ed0f7` on `origin/wip/feat/chart-readability`. The change uses `chart-readability`. Flag defaults and live order paths are unchanged.

A save or reconnect with candle access unavailable pauses the affected linked scripts. An interrupted lookup also marks a panel-only attachment. A matching pane waits for the main result. A pane on another series or one that resumes first reads its own current source.

## Regression evidence

At `d5552fde`, `chart-analysis-page.runs.spec.ts` failed 7/602 cases. A pane could calculate the original source before or instead of the new revision. The passing set adds a pending lookup with no main row.

Test names include `keeps a saved notification with the surviving pane during a candle outage`.

**1129/1129 passed** across 5 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Component specs also used `--config vitest.components.config.mts`. Both app and spec `tsc --noEmit` checks passed before commit.

| Spec | Runner | Passed |
| --- | --- | ---: |
| `src/app/features/chart-analysis/compare/split-panels.spec.ts` | Unit | 5 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | Unit | 447 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | Unit | 603 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-linked-charts.spec.ts` | Unit | 70 |
| `src/app/features/chart-analysis/workspace/chart-panels.spec.ts` | Unit | 4 |

## Risks and handoff

Exercise both recovery orders, a retry on a different symbol and a panel-only script. Check for stale plots, unsolicited calculations and duplicate requests.

The integrator owns the [combined checks](REPORT.md#turn-77-checks). The operator reviews and ships.
