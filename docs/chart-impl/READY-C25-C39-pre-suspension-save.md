# C25 and C39 · Keep a save that arrives just before candle suspension

Review `e7bb74f409be2dcc2b7cc9c37e1af6656a9e0187` on `origin/wip/feat/chart-readability`. The change uses `chart-readability`. Flag defaults and live order paths are unchanged.

The page pauses matching rows when a push, reconnect or earlier lookup completes before the candle access effect. Ending a lookup releases only its original attachments. A replacement linked pane with the same saved id keeps its own text. The first accepted candles resume each surviving attachment.

## Regression evidence

At `2cb32a2f`, `chart-analysis-page.runs.spec.ts` failed 5/674 cases. The push, reconnect, late reply, refusal and replacement-pane cases could resume an older source or transfer a lookup to a different attachment.

Test names include `keeps only the original attachments when a save beats candle suspension`.

**1191/1191 passed** across 3 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Component specs also used `--config vitest.components.config.mts`. Both app and spec `tsc --noEmit` checks passed before commit.

| Spec | Runner | Passed |
| --- | --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | Unit | 447 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | Unit | 674 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-linked-charts.spec.ts` | Unit | 70 |

## Risks and handoff

Check a lookup cancelled just before suspension as well as a late success or error. Keep a replacement pane, a removed row and another reader out of the old request. A matching pane should use the main calculation once.

The integrator owns the [combined checks](REPORT.md#turn-77-checks). The operator reviews and ships.
