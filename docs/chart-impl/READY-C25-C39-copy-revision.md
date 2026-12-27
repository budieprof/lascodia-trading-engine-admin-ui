# C25 and C39 · 9 · Compare older chart copies with the saved version

Review `c64a50c536d31fe20a72134ed68e8fbb9b0cf509` on `origin/wip/feat/chart-readability`. The change uses `chart-readability`. Flag defaults and live order paths are unchanged.

The chart item and layout carry the base revision alongside the saved id. Saving newer text in the editor preserves the earlier base for a different chart copy. Saving the older copy uses that base, so a conflict opens the existing comparison. If the base is unknown and the texts differ, compare before writing. Identical text can use the current revision.

## Regression evidence

At `f73c9e8e`, `script-editor-panel.component.spec.ts` failed 5/95, `workspace-state.spec.ts` failed 1/26, `chart-analysis-page.editor.spec.ts` failed 1/47 and `chart-analysis-page.runs.spec.ts` failed 1/273. Cases cover a late library, tester round trip, reload, newer saved text, explicit comparison and equal text.

**534/534 passed** across 5 files. Each file ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Component files also used `--config vitest.components.config.mts`. Both app and spec `tsc --noEmit` checks passed before commit.

| Spec | Runner | Passed |
| --- | --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.editor.spec.ts` | Unit | 47 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | Unit | 273 |
| `src/app/features/chart-analysis/scripts/chart-script.service.spec.ts` | Unit | 93 |
| `src/app/features/chart-analysis/scripts/script-editor-panel.component.spec.ts` | jsdom component | 95 |
| `src/app/features/chart-analysis/workspace/workspace-state.spec.ts` | Unit | 26 |

## Risks and handoff

Review with items 8 and 10. Existing layouts may lack the optional revision and ask for a comparison. The revision selects the Save base only. The chart keeps running the submitted source.

The integrator owns the [combined checks](REPORT.md#turn-73-checks). The operator reviews and ships.
