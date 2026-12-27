# Script attachments · Dialog picks and chart history during saved reads

Review [items 46–48](OPERATOR.md#review-of-the-corrections-after-step-4-27-december-2026) together at `f86d4d7299a54b0aa6fe09cc9eeccd2cd2222c20` on `origin/wip/feat/chart-readability`. Keep this commit with the [attachment set](SCRIPT-ATTACHMENTS.md) for integration.

## Changes

- **46** · Picking a saved script again keeps the verified calculation running or retries it once if it failed. The catalog cannot override the verified item, even for equal text. The attachment number, inputs and display stay. A late quiet result preserves the failed lookup and its Reload message.
- **47** · An unfinished addition belongs to its reader. Undo of a removal can replace that reader’s unfinished calculation with the latest saved text or the accepted editor copy. It preserves the new number and Redo. Another reader’s pending work stays untouched.
- **48** · Undo and Redo put inputs and display on the row immediately. The obsolete first or quiet calculation is cancelled locally. The shared read stays open. Its answer calculates once using the restored inputs, including when the source text is unchanged.

The existing `chart-readability` gate and default are unchanged. No workspace fields, styles, order paths or price, time or Pine transformations changed.

## Tests

All **2,116/2,116** passed with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` serially. Against `64126c92`, 50 new cases failed before the fixes. The other-reader control and 1,219 existing runs cases passed. No existing fixture, assertion or expected count changed. [REPORT](REPORT.md#dialog-picks-and-chart-history-during-saved-reads) lists the failures and measured counts.

| Spec | Passed |
| --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.editor.spec.ts` | 47 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | 450 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | 1270 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.strategy.spec.ts` | 5 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-linked-charts.spec.ts` | 74 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-secondary-recovery.spec.ts` | 86 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-undo-controller.spec.ts` | 9 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/saved-script-entries.spec.ts` | 21 |
| `src/app/features/chart-analysis/scripts/script-changes.spec.ts` | 4 |
| `src/app/features/chart-analysis/workspace/chart-panels.spec.ts` | 4 |
| `src/app/features/chart-analysis/workspace/workspace-sync.service.spec.ts` | 146 |

Both app and spec type checks, two scoped Prettier passes, ESLint and `git diff --check` passed.

## Risks and remaining checks

Reader isolation and the order of asynchronous responses matter. The tests exercise late results, retries, same-text replies, a restored grant and matching panes. Focus changes must preserve these boundaries when the original series returns. [Step 5](SCRIPT-ATTACHMENTS-5.md) awaits review. The integrator owns combined build, mocked browser, visual and sustained performance checks.
