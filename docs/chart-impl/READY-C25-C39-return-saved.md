# C25 and C39 · 20 · Recover saved scripts after Focus or Undo

Review `678af465ee1575a5fd46a9ec57a72fb2ff3a65a7` on `origin/wip/feat/chart-readability`. The change uses `chart-readability`. Flag defaults and live order paths are unchanged.

The chart remembers a saved revision only for the same reader and the scripts held by Focus or the active Undo notice. Return invalidates stale rows and shares a pending or verified detail across eligible panes after rendering. Undo keeps the strategy’s own inputs, properties and display. A save or reconnect during the absence triggers a fresh lookup if needed. Removal and editor replacement retire the old attachment.

## Regression evidence

At `e439b584`, `chart-analysis-page.runs.spec.ts` failed 19/642 cases. Return could lose a save or leave a cancelled calculation paused. Undo ran an old strategy, even for a different reader. Further tests caught 3/649 attachment and sharing failures, then 1/650 withheld result. During development `chart-analysis-page.route.spec.ts` caught 30/447 changed snapshot identities. Unchanged returns now reuse the original array.

Test names include `restores the latest saved script on Return from Focus`, `checks the held attachment and grant on Return`, `keeps a withheld result hidden on Return during a verified permission recovery`, `restores verified strategy text and settings on Undo`.

**1219/1219 passed** across 5 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Component specs also used `--config vitest.components.config.mts`. Both app and spec `tsc --noEmit` checks passed before commit.

| Spec | Runner | Passed |
| --- | --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.editor.spec.ts` | Unit | 47 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | Unit | 447 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | Unit | 650 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.strategy.spec.ts` | Unit | 5 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-linked-charts.spec.ts` | Unit | 70 |

## Risks and handoff

Check permission loss during the return, a late read after removal and an editor Update. A matching linked pane should share the verified result. A different series or input needs its own calculation. Verify the display request guard and the held replay head.

The integrator owns the [combined checks](REPORT.md#turn-77-checks). The operator reviews and ships.
