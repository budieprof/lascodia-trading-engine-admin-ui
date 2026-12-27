# C25 and C39 · Recalculate verified text on the selected candle style

Review `bd4f7f444b60ab527d92cfe21806286474a99d4f` on `origin/wip/feat/chart-readability`. The change uses `chart-readability`. Flag defaults and live order paths are unchanged.

The basis and series watchers now compare the outstanding verified calculation with the selected candles. Main and first layout runs use the saved text, current inputs and display settings through a switch and a return to the original style.

## Regression evidence

At `29891d98`, `chart-analysis-page.runs.spec.ts` failed 8/467 cases. A standard-candle calculation stayed attached after a change to Heikin-Ashi. The displayed row could still describe the chart before the switch, and the pending layout had no completed row.

**984/984 passed** across 3 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Both app and spec `tsc --noEmit` checks passed before commit.

| Spec | Runner | Passed |
| --- | --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | Unit | 447 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | Unit | 467 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-linked-charts.spec.ts` | Unit | 70 |

## Risks and handoff

Review standard → Heikin-Ashi → standard with a slow first response. A price-based style still suspends the plots. Reader changes, denial and removal must leave the superseded result off the chart.

The integrator owns the [combined checks](REPORT.md#turn-76-checks). The operator reviews and ships.
