# Give main scripts one ordered list

Review `7835d8d53aa7466a410abf874717fe80ca0a041f` on `origin/wip/feat/chart-readability`. The change uses `chart-readability`. Flag defaults and live order paths are unchanged.

[Step 2](SCRIPT-ATTACHMENTS.md) replaces the page’s parallel waiting, pending and completed lists with one numbered list. The page, engine, Settings, replay and Undo read its projections. The list owns accepted layout definitions, waiting edits, reader, saved refresh and session properties. It replaces `focusMain` and the independent removal mark on `focusScripts`. A request must still own its attachment and editor target to land.

Focus keeps the list the user left. An accepted addition stays. A pending addition starts once on restored candles after render. The incumbent strategy stays in the layout until its replacement succeeds. A failed addition keeps its error. An unfinished Update falls back to accepted text and leaves the editor draft intact. Display changes reuse a matching result. Changed inputs, properties or basis require a matching calculation. A result already computed on the original series can be reused. Pending rows keep their position even when replies arrive in reverse order.

## Regression evidence

At `d98dae45`, the new and newly specified Return cases failed 19/1,095 in `chart-analysis-page.runs.spec.ts`. The old implementation lost additions, settings and error chips. During migration 3/1,113 failed on indicator order and 3/1,117 failed on changed properties and an unintended retry of a failed addition alongside another restart. The final suite includes these cases.

Test filters include `keeps one main attachment number across a run`, `uses the surviving definition and matching original result on Return`, `matches the inputs and properties of the actual result when Focus leaves`, `keeps the indicator order and calculation owner through Return`, `handles competing first runs still pending at Focus Return`, `retires temporary Pine work locally on Return`.

**1956/1956 passed** across 10 targeted files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Both app and spec `tsc --noEmit` checks passed before commit.

| Spec | Passed |
| --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.dock.spec.ts` | 11 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.editor.spec.ts` | 47 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | 447 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | 1117 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.strategy.spec.ts` | 5 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-candle-recovery.spec.ts` | 132 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-linked-charts.spec.ts` | 72 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-secondary-recovery.spec.ts` | 86 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-undo-controller.spec.ts` | 8 |
| `src/app/features/chart-analysis/scripts/script-settings.spec.ts` | 31 |

## Risks and handoff

Review with step 1 in the separate attachment set. The [operator’s test decisions](OPERATOR.md#review-of-the-corrected-note-and-the-tests-before-step-2-27-december-2026) govern the changed expectations. The replay head and history checks still require identical result objects and ordered rows. Shared test setup seeds the actual list. The Undo controller fixture now receives that list. No step 3 read changes are included. Verify detached reads in item 32 before shipping the set.

The integrator owns the [combined checks](REPORT.md#turn-80-checks). The operator reviews and ships.
