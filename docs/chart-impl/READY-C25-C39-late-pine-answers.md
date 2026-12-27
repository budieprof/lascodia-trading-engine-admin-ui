# C25 and C39 · 12 · Report late conflict and restore outcomes

Review `2c23ca54bc8defaabd527835fe32fc276888ff5a` on `origin/wip/feat/chart-readability`. The change uses `chart-readability`. Flag defaults and live order paths are unchanged.

When the conflict comparison read finishes after a switch, a notice names the original script and the local draft remains available. A restore still requires operator permission at subscription. After it is sent the original viewer can receive the real result if write permission is lost. A different person or organisation gets no notice.

## Regression evidence

At `cc795f0b`, `script-editor-panel.component.spec.ts` failed 3/109 and `chart-script.service.spec.ts` failed 4/99. One service failure was an invalid test identity, corrected to `u15`. The other three cases lost the actual result or reported the wrong reason. The passing tests show one Save and one already-started comparison read, no further request, and one restore with no extra history request after operator loss.

**215/215 passed** across 3 files. Each file ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Component files also used `--config vitest.components.config.mts`. Both app and spec `tsc --noEmit` checks passed before commit.

| Spec | Runner | Passed |
| --- | --- | ---: |
| `src/app/features/chart-analysis/scripts/chart-script.service.spec.ts` | Unit | 99 |
| `src/app/features/chart-analysis/scripts/script-editor-panel.component.spec.ts` | jsdom component | 109 |
| `src/app/features/scripting/shared/script-choice-dialog.component.spec.ts` | jsdom component | 7 |

## Risks and handoff

The history list may remain at its earlier version until reopened when operator access is lost. Test restore success and refusal, editor switches, a changed organisation and a later edit.

The integrator owns the [combined checks](REPORT.md#turn-73-checks). The operator reviews and ships.
