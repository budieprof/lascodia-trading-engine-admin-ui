# C25 and C39 · Recheck Pine ownership on automatic reruns

Review `eae2060727cbf55d2fa9c33f6683cb98d807fbb9` on `origin/wip/feat/chart-readability`. The change uses `chart-readability`. Flag defaults and live order paths are unchanged.

A delayed history extension, a change of candle style and a quiet rerun all recheck the script reader and permission. A held row waits for permission recovery. Series comparisons use the original exact symbol spelling.

## Regression evidence

At `29947306`, `chart-analysis-page.runs.spec.ts` failed 4/260 on the history timer and 5/261 with the additional flag-off case. A reader or permission change 599 ms into the 600 ms delay could send the old source, produce an error or race recovery. The final cases also exercise style changes for the same and different readers, with the grant missing and with readability off.

**819/819 passed** across 4 files. Each file ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Component files also used `--config vitest.components.config.mts`. Both app and spec `tsc --noEmit` checks passed before commit.

| Spec | Runner | Passed |
| --- | --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.editor.spec.ts` | Unit | 46 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | Unit | 446 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | Unit | 265 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-linked-charts.spec.ts` | Unit | 62 |

## Risks and handoff

Use this together with `29947306`. Check delayed history, a style change and permission recovery while market data is moving.

The integrator owns the [combined checks](REPORT.md#turn-73-checks). The operator reviews and ships.
