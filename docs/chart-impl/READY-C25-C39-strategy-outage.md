# C25 and C39 · Keep strategy properties for the suspended chart session

Review `d5552fde5a9c1fa9bb523a8a99f52de8c990779c` on `origin/wip/feat/chart-readability`. The change uses `chart-readability`. Flag defaults and live order paths are unchanged.

Input and property edits survive an interrupted run and a second candle outage. The page keeps strategy overrides with the exact suspended definition and reader. The workspace payload is unchanged. A reset and a new layout still use the script defaults.

## Regression evidence

At `aaa5e465`, `chart-analysis-page.runs.spec.ts` failed 10/590 cases. After candle recovery the Strategy Tester lost both initial capital and pyramiding overrides.

Test names include `keeps session-only strategy properties and inputs through a candle outage`.

**1094/1094 passed** across 4 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Component specs also used `--config vitest.components.config.mts`. Both app and spec `tsc --noEmit` checks passed before commit.

| Spec | Runner | Passed |
| --- | --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | Unit | 447 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | Unit | 590 |
| `src/app/features/chart-analysis/scripts/script-settings.spec.ts` | Unit | 31 |
| `src/app/features/chart-analysis/workspace/workspace-state.spec.ts` | Unit | 26 |

## Risks and handoff

Check pending edits, a second refusal, editor copies and a replacement layout with the same saved id. Session-only overrides must never become layout fields or follow a different reader.

The integrator owns the [combined checks](REPORT.md#turn-77-checks). The operator reviews and ships.
