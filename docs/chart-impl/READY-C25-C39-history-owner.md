# C25 and C39 · Keep Pine history and restore choices with the original script

Review `8bff19d72b79eef981cf749dfe208497158cc699` on `origin/wip/feat/chart-readability`. The change uses `chart-readability`. Flag defaults and live order paths are unchanged.

Opening a new comparison, closing history, switching scripts or removing the editor now cancels outstanding list and detail reads and closes that comparison’s detached dialog. A stale answer cannot restore a version into a different script. A reply from an already confirmed restore cannot replace the new buffer. The shared dialog service also accepts an AbortSignal and removes its listener on close.

## Regression evidence

At `19292ecf`, `script-editor-panel.component.spec.ts` failed 14 of 39 cases and `script-choice-dialog.component.spec.ts` failed 1 of 7 with an unhandled rejection. The first cancellation implementation passed its assertions but raised six RxJS EmptyErrors. Cancelled reads now complete cleanly. The final runs reported no unhandled errors.

**157/157 passed** across 5 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Component files also used `--config vitest.components.config.mts`. Both app and spec `tsc --noEmit` checks passed before commit.

| Spec | Runner | Passed |
| --- | --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.editor.spec.ts` | Unit | 25 |
| `src/app/features/chart-analysis/scripts/chart-script.service.spec.ts` | Unit | 79 |
| `src/app/features/chart-analysis/scripts/diagnostics/revision-compare-pane.component.spec.ts` | jsdom component | 7 |
| `src/app/features/chart-analysis/scripts/script-editor-panel.component.spec.ts` | jsdom component | 39 |
| `src/app/features/scripting/shared/script-choice-dialog.component.spec.ts` | jsdom component | 7 |

## Risks and handoff

Server work already accepted for the first script may still complete. Exercise switching scripts twice while a detail GET, restore choice or confirmation is open. Check keyboard focus after the dialog closes and verify no stale restore is sent.

The [14:35 operator review](OPERATOR.md) requires correcting Pine permissions before `10b175fe` ships. The integrator owns the remaining [combined checks](REPORT.md#turn-71-checks). The operator reviews and ships.
