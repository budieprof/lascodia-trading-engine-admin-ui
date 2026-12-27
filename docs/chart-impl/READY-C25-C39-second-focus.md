# Keep a waiting strategy across two Focus sessions

Review `94a2cf319ff93223c53f3054dfef5dde3f1fab5a` on `origin/wip/feat/chart-readability`. The change uses `chart-readability`. Flag defaults and live order paths are unchanged.

Focus now tracks a chosen strategy that still awaits a result on the original candles. After a symbol change, Return restores the surviving choice with its inputs, precision and session properties. A successful replacement or editor Update can take its place. Removing it leaves the slot empty.

## Regression evidence

At `f19034b4`, `chart-analysis-page.runs.spec.ts` failed 9/1,023 cases. A strategy still calculating after the first Return could vanish on the next Return or stay in the layout without a running calculation.

Test filters include `preserves a returning strategy through a second Focus before its first result`.

**1522/1522 passed** across 4 targeted files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Both app and spec `tsc --noEmit` checks passed before commit.

| Spec | Passed |
| --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.editor.spec.ts` | 47 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | 447 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | 1023 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.strategy.spec.ts` | 5 |

## Risks and handoff

Delay the first result into the next Focus. Try another symbol, a late save, an editor Update, a second replacement, removal, reattachment and a permission change. Return itself must issue no request. Only the original series can supply the plots.

The integrator owns the [combined checks](REPORT.md#turn-80-checks). The operator reviews and ships.
