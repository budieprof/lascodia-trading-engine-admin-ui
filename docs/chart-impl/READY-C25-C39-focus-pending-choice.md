# C25 and C39 · Keep the later successful strategy across competing first runs

Review `1f7d1fc4b8190472cf224bcae208aa59be6f496f` on `origin/wip/feat/chart-readability`. The change uses `chart-readability`. Flag defaults and live order paths are unchanged.

A successful strategy choice cancels earlier pending additions for the same reader using the chart scheduler’s request order. A failed choice leaves its predecessor intact. Return keeps a still-running request on the same series and discards a temporary symbol’s unconfirmed result.

## Regression evidence

At `533cc4ee`, `chart-analysis-page.runs.spec.ts` failed 5/988 cases. An earlier first run or busy retry could overwrite a successful strategy or editor Update, even after Undo. The fixture also checks the existing PC-05 error chip for a rejected first run and its explicit removal.

Test names include `handles competing first runs still pending at Focus Return`.

**1513/1513 passed** across 5 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Both app and spec `tsc --noEmit` checks passed before commit.

| Spec | Runner | Passed |
| --- | --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.editor.spec.ts` | Unit | 47 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | Unit | 447 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | Unit | 988 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.strategy.spec.ts` | Unit | 5 |
| `src/app/features/chart-analysis/workspace/workspace-state.spec.ts` | Unit | 26 |

## Risks and handoff

Delay the earlier response past the next choice, Undo and the busy retry. Reverse the response order. Confirm that a failed choice and an unrelated indicator do not cancel the earlier request, and an old viewer cannot install a result.

The integrator owns the [combined checks](REPORT.md#turn-79-checks). The operator reviews and ships.
