# C39 · Preserve real candles received during Focus

Review `bd0b94139b0a31e94dc2902ad28b8e56cbbae562` on `origin/wip/feat/chart-readability`. The change is behind `chart-readability`. Defaults, the flag-off path, liveQuote, ticket, ladder, order lines and Pine are unchanged.

The real 1m to 1h chart now uses the same snapshot at the first replacement load as session bars and synthetic pairs. Candles, the last confirmed opening and the last print time move together. Discarding Focus also retires the callback for these intervals. The existing trading-hours lookup on Return is unchanged.

## Evidence

**654/654** targeted tests passed across 21 files. Each ran separately with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Paths are relative to `src/app/features/chart-analysis/`. Both `tsc --noEmit` checks passed with `tsconfig.app.json` and `tsconfig.spec.json` before the commit.

- `pages/chart-analysis-page/` · `chart-analysis-page.route.spec.ts` 138, `chart-candle-recovery.spec.ts` 132, `chart-session-store.spec.ts` 9, `chart-synthetic-recovery.spec.ts` 95, `chart-analysis-page.live.spec.ts` 30, `chart-analysis-page.history.spec.ts` 4, `chart-catch-up.spec.ts` 9, `chart-secondary-recovery.spec.ts` 78, `secondary-candle-reader.spec.ts` 3, `chart-analysis-page.compare.spec.ts` 20.
- `datafeed/` · `session-bars.spec.ts` 32, `minute-prints.spec.ts` 3, `candle-reader.spec.ts` 21, `aggregate.spec.ts` 10, `live-tick.spec.ts` 7, `live-tick.wick.spec.ts` 7, `feed-age.spec.ts` 10, `session-calendar.spec.ts` 20, `candle-recovery-pages.spec.ts` 16.
- `workspace/` · `modes/focus-session.spec.ts` 3.
- `compare/` · `synthetic.spec.ts` 7.

On `8b93bfa8`, 3/138 page cases and 1/132 candle cases failed. The previous implementation returned to one candle after four were visible on 1m or three on 15m and 1h. A discarded hourly callback could also replace a newer layout. [REPORT](REPORT.md) lists the names.

After the fix the latest array and the confirmed cursor survived. The close stayed at 13.25 through a cancelled answer of 99, a temporary USDJPY close of 100 and an older price of 80. A fresh push moved the close to 13.5. Return added zero history or minute reads and left the cleared quote untouched. The next catch-up started one millisecond after the confirmed opening.

## Risks

The original instrument continues receiving prices until the switch. The snapshot only contains data accepted before departure. The combined mocked check should include a switch during a minute read and a layout replacement while Focus is active.
