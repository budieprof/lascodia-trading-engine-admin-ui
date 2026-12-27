# C25 and C39 · Keep pending Pine updates on the selected series

Review `29947306ea97fec0b98b1790190e39144ea0af29` on `origin/wip/feat/chart-readability`. The change uses `chart-readability`. Flag defaults and live order paths are unchanged.

A pending layout run moves to a new symbol or interval with its original replacement target and failure handling. Each restart checks the reader and grant. A pending grant recovery owns the restart even if the series changes at the same time. For an empty synthetic chart the first accepted join resumes the edit.

## Regression evidence

At `5ea5c64c`, `chart-analysis-page.runs.spec.ts` failed 9/251. The old path could run a different reader’s script, lose an edit’s replacement target, send a duplicate on regrant or leave an edit stalled. Four additional synthetic cases check the first accepted join, a different reader, a superseded read and refusal.

**772/772 passed** across 4 files. Each file ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Component files also used `--config vitest.components.config.mts`. Both app and spec `tsc --noEmit` checks passed before commit.

| Spec | Runner | Passed |
| --- | --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.editor.spec.ts` | Unit | 46 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | Unit | 446 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | Unit | 255 |
| `src/app/features/chart-analysis/workspace/workspace-state.spec.ts` | Unit | 25 |

## Risks and handoff

Keep this together with the following automatic restart checks, which restore the original exact symbol comparison with the flag off. Check multiple quick interval changes, replay and an empty synthetic chart in the combined run.

The integrator owns the [combined checks](REPORT.md#turn-73-checks). The operator reviews and ships.
