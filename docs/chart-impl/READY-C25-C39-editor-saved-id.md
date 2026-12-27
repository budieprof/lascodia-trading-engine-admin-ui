# C25 and C39 · Carry the saved script id through chart updates and reload

Review `e08575b5498c5d5738c3764e9d971b58d542daae` on `origin/wip/feat/chart-readability`. The change uses `chart-readability`. Flag defaults and live order paths are unchanged.

An editor copy keeps its chart key, source and inputs. The optional `editorSavedId` travels separately through Add, Update, the editor target and layout storage. Saving a chart copy updates the binding on that copy only. A delayed catalog attaches the matching record without replacing typing. An older run response cannot undo the saved id.

## Regression evidence

At `96287013`, `script-editor-panel.component.spec.ts` failed 6/71, `chart-analysis-page.editor.spec.ts` failed 2/46 and `workspace-state.spec.ts` failed 1/25. With the first fix `chart-analysis-page.runs.spec.ts` failed 1/219 when an in-flight run replaced a newly assigned id. Both Save calls now use the same id and the second uses the newer revision, with zero creates in the saved-script cases. A different explicit key with identical text stays unbound.

**627/627 passed** across 7 files. Each file ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Component files also used `--config vitest.components.config.mts`. Both app and spec `tsc --noEmit` checks passed before commit.

| Spec | Runner | Passed |
| --- | --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.editor.spec.ts` | Unit | 46 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | Unit | 219 |
| `src/app/features/chart-analysis/scripts/chart-script.service.spec.ts` | Unit | 91 |
| `src/app/features/chart-analysis/scripts/script-editor-panel.component.spec.ts` | jsdom component | 71 |
| `src/app/features/chart-analysis/scripts/script-settings.spec.ts` | Unit | 29 |
| `src/app/features/chart-analysis/workspace/workspace-state.spec.ts` | Unit | 25 |
| `src/app/features/chart-analysis/workspace/workspace-sync.service.spec.ts` | Unit | 146 |

## Risks and handoff

Apply before shipping `3bf678a7` and `ea07006d`. Existing layouts without a saved id cannot establish an editor copy’s previous binding by text. Include delayed My scripts loading, a tester round trip and a hard reload in the mocked browser gate.

The integrator owns the [combined checks](REPORT.md#turn-72-checks). The operator reviews and ships.
