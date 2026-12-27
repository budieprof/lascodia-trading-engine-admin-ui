# C25 and C39 · 28 · Keep the main indicator live after a failed read

Review `7f8a157935e7a42bb32ea288b831ee10f468e603` on `origin/wip/feat/chart-readability`. The change uses `chart-readability`. Flag defaults and live order paths are unchanged.

A same-series Return leaves the main lookup alone when no linked copy needs it. A failed confirmation leaves the main indicator free to update on the next price. The pane keeps a visible Reload message until the saved text is verified. Reload or a newer save shares one new lookup. Matching panes can reuse a confirmed result, and other series calculate independently.

## Regression evidence

At `40c92306`, `chart-analysis-page.runs.spec.ts` failed 14/930 cases. Failed or empty reads stopped the main indicator. During development 7/937 cases exposed a missed retry or extra read on another series and 5/949 exposed a lost confirmation after another save or reconnect.

Test names include `keeps a live indicator running after an unread same-series Focus save`, `keeps the independent Focus pane retryable when its shared detail fails`, `checks only the newest same-series save across the Return render`.

**1471/1471 passed** across 4 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Both app and spec `tsc --noEmit` checks passed before commit.

| Spec | Runner | Passed |
| --- | --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | Unit | 447 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | Unit | 949 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.strategy.spec.ts` | Unit | 5 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-linked-charts.spec.ts` | Unit | 70 |

## Risks and handoff

Fail before Return, before paint and after paint. Check the next live price, another save, a reconnect, repeated failures, Reload, different pane inputs, removal and permission changes. An unverified result must stay out of the pane.

The integrator owns the [combined checks](REPORT.md#turn-79-checks). The operator reviews and ships.
