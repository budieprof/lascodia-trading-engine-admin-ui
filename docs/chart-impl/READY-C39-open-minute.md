# C39 · Recover the minute open at return

Review `e02422a67349129910573c2d65acc0bbfcf8b820` on `origin/wip/feat/chart-readability` with `chart-readability` on. Flag defaults and live order paths are unchanged.

On real 1m charts the return or reconnect event records the open feed minute before the 300 ms settle delay. Recovery uses the existing routine poll to confirm that row from storage, including highs and lows missed while hidden. It keeps the open live price and stops after three unchanged successful reads if the row never arrives. No extra timer.

On `e276732f`, 7 of 355 route tests failed with two reads where three were required. The new cases cover tab return, trading and scripting reconnects, a return at 59.900 s, delayed quotes and missing storage with and without a local tick. After the fix the 5006 high is 1.05206, the next minute keeps 1.37 and later closes alone cannot confirm a missing 5006.

## Evidence

**664/664** targeted tests passed in 9 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 rule. Both `tsc --noEmit` checks passed before the commit. Paths start at `src/app/features/chart-analysis/`.

- `datafeed/` · `candle-recovery-pages.spec.ts` 16, `forming-bar.spec.ts` 15.
- `pages/chart-analysis-page/` · `chart-analysis-page.live.spec.ts` 30, `chart-analysis-page.route.spec.ts` 355, `chart-candle-recovery.spec.ts` 132, `chart-catch-up.spec.ts` 9, `chart-scheduler.spec.ts` 3, `chart-session-store.spec.ts` 9, `chart-synthetic-recovery.spec.ts` 95.

## Risk and handoff

If storage never provides the missing minute, its extremes can remain incomplete once the bound is reached. Review with the accepted pair `b04df4a0` and `b5835298`. The integrator owns combined builds, components, mocked browser checks, visual comparisons, axe and performance.
