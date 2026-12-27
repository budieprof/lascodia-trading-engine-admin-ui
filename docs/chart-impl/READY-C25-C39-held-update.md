# C25 and C39 · Keep an Update through candle and Pine permission loss

Review `5ea5c64c286f7b9a4628f1c429f9340321ba2d2a` on `origin/wip/feat/chart-readability`. The change uses `chart-readability`. Flag defaults and live order paths are unchanged.

The pending Pine run keeps the script it must replace and how to restore that script on failure. An accepted edit takes the original’s place. Rejection checks the original grant separately before restoring it. A second candle outage retains the held edit for the original reader. Removing either the original or the paused edit prevents a later restart. No pending callback is serialized into a layout.

## Regression evidence

At `f1fbe5a9`, `chart-analysis-page.runs.spec.ts` failed 10/236. Missing grants dropped a held Update, an interrupted request resumed without its replacement target, and removing the original could leave its edit running. Two more cases cover removal by the edit key and a rejected copy whose original needs `strategies.read`. The first changes also failed 18/446 route cases, then 5/446. The engine now returns its pending rows at suspension, and ordinary restores retain their three-argument call. All existing route assertions pass unchanged.

**817/817 passed** across 5 files. Each file ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Component files also used `--config vitest.components.config.mts`. Both app and spec `tsc --noEmit` checks passed before commit.

| Spec | Runner | Passed |
| --- | --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.editor.spec.ts` | Unit | 46 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | Unit | 446 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | Unit | 238 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-linked-charts.spec.ts` | Unit | 62 |
| `src/app/features/chart-analysis/workspace/workspace-state.spec.ts` | Unit | 25 |

## Risks and handoff

The edit and fallback run in memory. A browser restart still relies on the saved layout and local drafts. Check delayed success and failure, repeat candle denial, removal and draft recovery in a mounted editor. Revoking access must hide the editor for the affected reader.

The integrator owns the [combined checks](REPORT.md#turn-73-checks). The operator reviews and ships.
