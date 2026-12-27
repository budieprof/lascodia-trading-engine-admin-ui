# C25 and C39 · Keep saves with scripts added to the original series in Focus

Review `aeec99dfe158f27b6208be6a8e6f50126f393cf9` on `origin/wip/feat/chart-readability`. The change uses `chart-readability`. Flag defaults and live order paths are unchanged.

The candle snapshot also starts following revisions of strategies added since Focus opened. Return recovers the newest verified text for the same reader. A save for a row removed before the snapshot can still update its linked copy. It cannot pause or overwrite a re-added main row.

## Regression evidence

At `1f7d1fc4`, `chart-analysis-page.runs.spec.ts` failed 4/999 cases. A save during the symbol switch could leave a newly attached strategy with the previous text or the wrong calculation. In development 8/1,011 cases showed that a save before removal could still pause a re-added script captured on departure.

Test names include `remembers the saved strategy that joined the original series during Focus`, `leaves a pre-switch reattachment independent of a retired save`.

**1533/1533 passed** across 4 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Both app and spec `tsc --noEmit` checks passed before commit.

| Spec | Runner | Passed |
| --- | --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | Unit | 447 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | Unit | 1011 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.strategy.spec.ts` | Unit | 5 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-linked-charts.spec.ts` | Unit | 70 |

## Risks and handoff

Replace the strategy before switching. Deliver a save before departure, during a calculation and after a failure. Repeat with the main row removed and re-added, a matching linked pane and a later notification. Confirm the surviving definition in the layout and the correct source on each series.

The integrator owns the [combined checks](REPORT.md#turn-79-checks). The operator reviews and ships.
