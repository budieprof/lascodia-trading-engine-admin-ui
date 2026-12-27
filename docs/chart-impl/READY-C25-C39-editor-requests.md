# C25 and C39 · Retire pending editor actions when the Pine script changes

Review `ea07006dcc939812ef19bf8f548fd9eb0619cf47` on `origin/wip/feat/chart-readability`. The change uses `chart-readability`. Flag defaults and live order paths are unchanged.

Script changes, imports and rebinding retire pending prompts, compile results and busy states. Checking the original buffer after each wait prevents a late save, share, import or conflict response from updating the next script. A new save owns its own busy state. Returning to the first script does not revive the previous request.

## Regression evidence

At `3bf678a7`, `script-editor-panel.component.spec.ts` failed 18 of 64 cases. These cover nine pending responses, seven decisions, a second save while the first completes and a pending compile. Passing cases preserve the new script’s text, draft and binding and prevent follow-up requests from a retired prompt.

**205/205 passed** across 5 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Component files also used `--config vitest.components.config.mts`. Both app and spec `tsc --noEmit` checks passed before commit.

| Spec | Runner | Passed |
| --- | --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.editor.spec.ts` | Unit | 43 |
| `src/app/features/chart-analysis/scripts/chart-script.service.spec.ts` | Unit | 79 |
| `src/app/features/chart-analysis/scripts/diagnostics/revision-compare-pane.component.spec.ts` | jsdom component | 12 |
| `src/app/features/chart-analysis/scripts/script-editor-panel.component.spec.ts` | jsdom component | 64 |
| `src/app/features/scripting/shared/script-choice-dialog.component.spec.ts` | jsdom component | 7 |

## Risks and handoff

An explicit write already sent can still finish on the server. Check the refreshed catalog and local drafts in the combined mocked run. Exercise an outstanding conflict dialog and the second save’s lock while the first request finishes.

The [14:35 operator review](OPERATOR.md) requires correcting Pine permissions before `10b175fe` ships. The integrator owns the remaining [combined checks](REPORT.md#turn-71-checks). The operator reviews and ships.
