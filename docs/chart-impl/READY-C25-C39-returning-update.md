# C25 and C39 · Keep the target and settings of an editor Update

Review `3cf08555f7f6ec85e94a98a5b7e1e3f7b950febf` on `origin/wip/feat/chart-readability`. The change uses `chart-readability`. Flag defaults and live order paths are unchanged.

An Update submitted while a strategy returns from another symbol uses the target’s inputs and display. A second Update or successful strategy change cancels superseded edits. A failed edit preserves the original script.

## Regression evidence

At `872de315`, `chart-analysis-page.runs.spec.ts` failed 6/859 cases. The editor lost precision or inputs, or a late first Update overwrote the next edit or strategy.

Test names include `keeps exactly one definition through Update on a returning strategy`.

**1384/1384 passed** across 5 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Both app and spec `tsc --noEmit` checks passed before commit.

| Spec | Runner | Passed |
| --- | --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.editor.spec.ts` | Unit | 47 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | Unit | 447 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | Unit | 859 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.strategy.spec.ts` | Unit | 5 |
| `src/app/features/chart-analysis/workspace/workspace-state.spec.ts` | Unit | 26 |

## Risks and handoff

Submit before the series watcher runs and during a delayed response. Reload the saved layout. Check the final source, inputs, precision and editor link.

The integrator owns the [combined checks](REPORT.md#turn-79-checks). The operator reviews and ships.
