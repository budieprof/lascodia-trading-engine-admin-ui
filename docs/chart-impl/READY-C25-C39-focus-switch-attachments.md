# C25 and C39 · 27 · Keep only the surviving scripts after a symbol switch

Review `40c92306718e974ee32acbcb063d9902155eea11` on `origin/wip/feat/chart-readability`. The change uses `chart-readability`. Flag defaults and live order paths are unchanged.

Focus now tracks main chart attachments separately from the saved revisions used by linked panes. Its candle snapshot remembers scripts chosen before the switch. Re-additions on the temporary symbol keep their chosen text and inputs and run on the restored candles. A last removal stays effective for saved strategies and unsaved editor copies.

## Regression evidence

At `a9aea70f`, `chart-analysis-page.runs.spec.ts` failed 11/912 cases. A re-added script disappeared, a removed replacement or draft returned, or the old draft text won.

Test names include `returns the surviving script attachments and layout after a Focus symbol switch`.

**1437/1437 passed** across 5 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Both app and spec `tsc --noEmit` checks passed before commit.

| Spec | Runner | Passed |
| --- | --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.editor.spec.ts` | Unit | 47 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | Unit | 447 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | Unit | 912 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.strategy.spec.ts` | Unit | 5 |
| `src/app/features/chart-analysis/workspace/workspace-state.spec.ts` | Unit | 26 |

## Risks and handoff

Exercise removal and re-addition before, across and after the switch, including the same object. Compare the layout immediately and after render. Verify that unrelated additions on the temporary symbol stay temporary.

The integrator owns the [combined checks](REPORT.md#turn-79-checks). The operator reviews and ships.
