# C25 and C39 · 8 · Keep the saved id on assistant runs and delayed saves

Review `f73c9e8ef50eafc3e8873b21d983a0574eb10047` on `origin/wip/feat/chart-readability`. The change uses `chart-readability`. Flag defaults and live order paths are unchanged.

Assistant runs carry the saved id from the selected script or editor copy. A first Save can assign its id to a pending Add or Update and to the original copy after an editor switch or tester round trip. The copy must still belong to the same viewer and chart key. An identical script in a different editor stays separate.

## Regression evidence

At `eae20607`, `chart-analysis-page.runs.spec.ts` failed 6/272 and `script-editor-panel.component.spec.ts` failed 3/89. A further case failed 1/90 when the original copy reopened before the reply. The passing cases preserve the saved id after typing, on the next version and after a reload.

**526/526 passed** across 5 files. Each file ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Component files also used `--config vitest.components.config.mts`. Both app and spec `tsc --noEmit` checks passed before commit.

| Spec | Runner | Passed |
| --- | --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.editor.spec.ts` | Unit | 46 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | Unit | 272 |
| `src/app/features/chart-analysis/scripts/chart-script.service.spec.ts` | Unit | 93 |
| `src/app/features/chart-analysis/scripts/script-editor-panel.component.spec.ts` | jsdom component | 90 |
| `src/app/features/chart-analysis/workspace/workspace-state.spec.ts` | Unit | 25 |

## Risks and handoff

Review with items 9 and 10. Check a delayed Save across a tester switch with the draft still open and a second script that has identical source.

The integrator owns the [combined checks](REPORT.md#turn-73-checks). The operator reviews and ships.
