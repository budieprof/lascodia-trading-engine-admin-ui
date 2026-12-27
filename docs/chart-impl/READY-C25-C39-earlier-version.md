# C25 and C39 · 21 · Label the version before the last save

Review `e439b584c6b931e08f793ba659c7f6a2e2b8c5ed` on `origin/wip/feat/chart-readability`. The change uses `chart-readability`. Flag defaults and live order paths are unchanged.

While an ordinary save calculates, the main chart and Strategy Tester keep the last permitted result and label its version. A script failure asks the reader to correct and save the source. A connection failure offers Reload. Linked charts and quiet work cannot use this earlier result. Losing permission withholds the plots and report through recovery.

## Regression evidence

At `23a77d0e`, `chart-analysis-page.runs.spec.ts` failed 11/621 cases and `strategy-tester-panel.component.spec.ts` failed 1/23. The ordinary save removed main layers and the report had no earlier-version notice.

Test names include `labels the previous save on the main plot and Strategy Tester only`, `keeps the earlier version notice beside the report until the new result lands`.

**1167/1167 passed** across 5 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Component specs also used `--config vitest.components.config.mts`. Both app and spec `tsc --noEmit` checks passed before commit.

| Spec | Runner | Passed |
| --- | --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | Unit | 447 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | Unit | 621 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-linked-charts.spec.ts` | Unit | 70 |
| `src/app/features/chart-analysis/scripts/script-run-state.spec.ts` | Unit | 6 |
| `src/app/features/chart-analysis/scripts/strategy-tester-panel.component.spec.ts` | jsdom component | 23 |

## Risks and handoff

Check the two notices, long diagnostics and report visibility on permission loss and replay. A compilation or runtime error without a source location still needs correction. The integrator owns the rendered visual and accessibility checks.

The integrator owns the [combined checks](REPORT.md#turn-77-checks). The operator reviews and ships.
