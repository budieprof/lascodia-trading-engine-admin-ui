# 31 · Restore a loaded editor copy after a failed Update

Review `2d99c4f6b48dd2964b8c10a0b7a3e41b1a6c2bc6` on `origin/wip/feat/chart-readability`. The change uses `chart-readability`. Flag defaults and live order paths are unchanged.

A script awaiting its first result after a normal load keeps the accepted definition just like a returning strategy. A failed same-key Update reruns the original text with the original inputs and display. A successful Update takes its place. Removal, a reader change and another layout prevent a stale fallback.

## Regression evidence

At `330f1c7c`, `chart-analysis-page.runs.spec.ts` failed 12/1,083 cases. The indicator and strategy fixtures each failed on rejection, a connection error, rejection of a second edit and three Focus switch cases.

Test filters include `copy as fallback until Update succeeds`.

**1582/1582 passed** across 4 targeted files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Both app and spec `tsc --noEmit` checks passed before commit.

| Spec | Passed |
| --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.editor.spec.ts` | 47 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | 447 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | 1083 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.strategy.spec.ts` | 5 |

## Risks and handoff

Open a layout with an editor copy. Delay its first answer and Update before it lands. Verify the text, values, precision and single result after rejection, a dropped connection, a second Update, a different symbol and removal. This fix precedes the separate attachment redesign.

The integrator owns the [combined checks](REPORT.md#turn-80-checks). The operator reviews and ships.
