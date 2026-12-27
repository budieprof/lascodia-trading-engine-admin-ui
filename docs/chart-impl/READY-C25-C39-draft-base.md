# C25 and C39 · 13 · Preserve the revision behind the edited text

Review `c08f01ec634335263d57b6b79206e00cf5d6c025` on `origin/wip/feat/chart-readability`. The change uses `chart-readability`. Flag defaults and live order paths are unchanged.

An inline saved script with different text no longer takes the latest list revision. Restored drafts retain their own base revision even when the list arrives late. Unknown bases with different text require comparison. Identical text can use the current revision. Changing sharing cannot assign that revision to unrelated text.

## Regression evidence

At `6d606f0e`, 8/120 checks failed in `script-editor-panel.component.spec.ts`, including a failed or late list and restored bases. A further visibility change case failed in the 121-case file. The two existing return-to-session cases still require the same single version update and now assert zero writes before explicit confirmation.

**293/293 passed** across 4 files. Each file ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Component files also used `--config vitest.components.config.mts`. Both app and spec `tsc --noEmit` checks passed before commit.

| Spec | Runner | Passed |
| --- | --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.editor.spec.ts` | Unit | 47 |
| `src/app/features/chart-analysis/scripts/chart-script.service.spec.ts` | Unit | 99 |
| `src/app/features/chart-analysis/scripts/script-editor-panel.component.spec.ts` | jsdom component | 121 |
| `src/app/features/chart-analysis/workspace/workspace-state.spec.ts` | Unit | 26 |

## Risks and handoff

Users restoring a draft without a base may see a comparison. Verify older, missing and current bases in the combined editor journey. Keep this with items 14 and 15 for review.

The integrator owns the [combined checks](REPORT.md#turn-74-checks). The operator reviews and ships.
