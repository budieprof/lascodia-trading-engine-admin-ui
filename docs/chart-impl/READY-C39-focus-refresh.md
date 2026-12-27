# C39 · Return after a failed session refresh

Review `8b93bfa8bb8e0e12d651cb504110d9cb220c567b` on `origin/wip/feat/chart-readability`. The change is behind `chart-readability`. Defaults, the flag-off path, liveQuote, ticket, ladder, order lines and Pine are unchanged.

This addresses item 1 of the 08:45 review of `d746e299`. Entering Focus saves the displayed candles, history boundary and recovery state. The snapshot excludes prices buffered during a failed refresh. The first replacement load can update the snapshot once from the last accepted series, including valid pending rollover prices. A discarded snapshot or failed reader check leaves empty bars for the returned symbol and interval, disables export and recovery and displays the reload instruction or the original access refusal.

## Evidence

**573/573** targeted tests passed across 14 files. Each ran separately with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Paths are relative to `src/app/features/chart-analysis/`. Both `tsc --noEmit` checks passed with `tsconfig.app.json` and `tsconfig.spec.json` before the commit.

- `pages/chart-analysis-page/` · `chart-analysis-page.route.spec.ts` 135, `chart-candle-recovery.spec.ts` 131, `chart-session-store.spec.ts` 9, `chart-synthetic-recovery.spec.ts` 95, `chart-analysis-page.live.spec.ts` 30, `chart-analysis-page.history.spec.ts` 4, `chart-catch-up.spec.ts` 9, `chart-secondary-recovery.spec.ts` 78, `secondary-candle-reader.spec.ts` 3, `chart-analysis-page.compare.spec.ts` 20.
- `datafeed/` · `session-bars.spec.ts` 32, `minute-prints.spec.ts` 3, `candle-reader.spec.ts` 21.
- `workspace/` · `modes/focus-session.spec.ts` 3.

On `97747c76`, 4/135 page cases failed. A 500 before Focus left USDJPY candles on EURUSD after Return on both 120 and 240. Two discarded-snapshot checks also failed. Both controls with the 500 inside Focus already passed. Saving the entry snapshot alone still failed the two discarded-snapshot cases. [REPORT](REPORT.md) lists the test names.

After the fix both intervals restored the original array, series identity and history boundary. Return added zero history, hours or tail reads. The next deliberate poll retained high 3 and close 2. The failed request’s buffered 7 and the interim USDJPY close of 100 stayed out. A new price moved the close to 2.25.

## Risks

The fallback is the last displayed data. Ordinary polling supplies any newer candles. The integrator should check a mocked 500 before and during Focus, including the visible reload state when the saved point is gone. The 08:45 group remains subject to operator review.
