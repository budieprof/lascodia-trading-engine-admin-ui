# Correct the main attachment list before step 3

Review on `origin/wip/feat/chart-readability` under `chart-readability`. Flag defaults and order paths are unchanged.

[Items 33–37](OPERATOR.md#review-of-script-attachments-step-2-27-december-2026) are together in `b2d3c1a1fd1e43e96fe8c7c685a601927756e214`. All original expectations stayed intact. At `9424198b`, the added run cases failed 10/1,127 and the added route cases failed 2/450. The changed-reader control passed. One more case failed 1/1,128 during the correction when revisiting the same symbol that had produced the error.

| Item | Filter and result |
| --- | --- |
| 33 | `retries a failed first calculation once per new series without Focus` and `retries a failed addition only when the user revisits its Focus symbol` preserve the error on Return and retry once on an actual symbol or interval change. |
| 34 | `keeps a pending editor addition without an Update target on Return` covers indicator and strategy success and failure. The new run keeps the editor link and diagnostics. |
| 35 | `keeps only the same reader’s definitions for Reload when Focus cannot restore candles` uses a refused history request, discarded candles and a changed reader. Two definitions retained their numbers, order, inputs, display and strategy properties, with zero results or runs until Reload accepted bars. Reload dispatched once per script. A different reader retained zero rows. |
| 36 | `retires the Update of a first strategy before the next series` covers a later winning strategy and a lost target. Neither the first script nor its Update came back. |
| 37 | `keeps the replacement in its slot while another layout row loads` covers an editor Update and a strategy replacement before and after the later reply. |

**1,630/1,630 passed** in four individual runs using `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Scoped formatting, the diff check and both app and spec no-emit checks passed.

| Spec | Passed |
| --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.editor.spec.ts` | 47 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | 450 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | 1128 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.strategy.spec.ts` | 5 |

## Risks and handoff

The change affects first runs, editor targeting, the strategy slot and restoring scripts after unavailable candles. The route spec drives the candle request and Reload with a scripted Pine dispatcher. The runs spec uses the real chart script engine and mocked calculations. Keep this commit with the separate attachment set. The console integrator owns the combined gate.
