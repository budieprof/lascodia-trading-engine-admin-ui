# C25 and C39 · Use the current saved source for a returning replacement

Review `56e18cd0380856044bb285e6b3900d635198feaf` on `origin/wip/feat/chart-readability`. The change uses `chart-readability`. Flag defaults and live order paths are unchanged.

When a saved strategy replaces another in Focus, the original viewer can reuse the detail request already under way for that exact replacement. New saves and reconnects supersede the read through the first render and the series watcher. A change in permission or loss of candle access requires a fresh lookup before calculating. Removing the replacement retires it.

## Regression evidence

At `a79f4992`, `chart-analysis-page.runs.spec.ts` failed 4/838 cases. Return requested the same saved text twice for pending and early replies, missed a save just after rendering or issued an extra request after a second notification. During development, 1/839 failed when candle access returned without a fresh lookup. The refresh requirement now survives the interruption.

Test names include `uses one current detail for a saved strategy replacing another in Focus`.

**1364/1364 passed** across 5 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Both app and spec `tsc --noEmit` checks passed before commit.

| Spec | Runner | Passed |
| --- | --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.editor.spec.ts` | Unit | 47 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | Unit | 447 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | Unit | 839 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.strategy.spec.ts` | Unit | 5 |
| `src/app/features/chart-analysis/workspace/workspace-state.spec.ts` | Unit | 26 |

## Risks and handoff

Exercise early and late replies before and after the first paint. Send a new save, reconnect, revoke permission, interrupt candles or remove the replacement. Confirm the original series and layout use the newest permitted text and the replacement inputs exactly once.

The integrator owns the [combined checks](REPORT.md#turn-78-checks). The operator reviews and ships.
