# C39 · Shared trading hours after a panel switch

Commit `11d043aff5324f57259227a3327c15555dfa0e3b` on `origin/wip/feat/chart-readability`. Uses the existing `chart-readability` request guards. No changes to flag defaults, styles or order paths.

Item 1 only of the 05:47 review. Guarded `learnSession` callers can share the same trading-hours request. When the first caller aborts or changes series before its answer lands, the remaining current callers share one replacement lookup. A cancelled waiter ignores the answer. A new reader causes no retry under the old reader. An actual access refusal still reaches the guarded chart.

**178/178 targeted unit tests passed** under `src/app/features/chart-analysis/`, each via `LASCODIA_HEAVY_HELD=1 npm test -- <one file>`. `datafeed/candle-reader.spec.ts` 21, `datafeed/candle-feed.spec.ts` 49, `pages/chart-analysis-page/chart-synthetic-recovery.spec.ts` 55, `pages/chart-analysis-page/chart-analysis-page.route.spec.ts` 31 and `compare/split-panel-recovery.spec.ts` 22. Both app and spec `tsc --noEmit` checks passed.

Reverse proof on `38118caa` · 3/21 failed in `datafeed/candle-reader.spec.ts`. `retries the main chart’s shared trading hours after panel %s and keeps the 14:30 open` failed for abort and selection change. `drops just the cancelled waiter, and sends no retry after a reader change` also failed. With the fix, one first read plus one retry serves two surviving callers and the 14:46 UTC print belongs to 14:30. The 05:47 items 2–5 remain separate.

The additional calendar request is possible only when another caller still needs the interrupted lookup. The combined browser gate should check the venue open after a fast pane switch and zero unexpected requests. No build or browser checks ran here.
