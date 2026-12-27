# C39 · Show the first live price across a change of interval

Review `0617a58a89fd2d7e2198f29cc8e5bed8edfee773` on `origin/wip/feat/chart-readability`. The change is behind `chart-readability`. Flag defaults, liveQuote, ticket, ladder, order lines, Pine and request paths are unchanged.

A faster market’s first closed minute could block a valid price from the slower market at the new opening. The main chart now limits the shared cutoff to minutes both markets have covered, bounded below by the open interval’s start. The page still enforces individual cutoffs. A live price can move the provisional candle. Only recovered history can clear the wait and advance the confirmed cursor. Completed rows and invalid ratios stay protected.

## Evidence

**527/527** targeted tests passed across 16 files. Each ran separately with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Paths are relative to `src/app/features/chart-analysis/`. Both `tsc --noEmit` checks passed with `tsconfig.app.json` and `tsconfig.spec.json` before the commit.

- `pages/chart-analysis-page/` · `chart-analysis-page.route.spec.ts` 120, `chart-analysis-page.live.spec.ts` 30, `chart-synthetic-recovery.spec.ts` 95, `chart-candle-recovery.spec.ts` 131, `chart-session-store.spec.ts` 9, `chart-catch-up.spec.ts` 9.
- `datafeed/` · `session-bars.spec.ts` 32, `aggregate.spec.ts` 10, `minute-prints.spec.ts` 3, `candle-recovery-pages.spec.ts` 16, `live-tick.spec.ts` 7, `live-tick.wick.spec.ts` 7, `feed-age.spec.ts` 10, `session-calendar.spec.ts` 20, `candle-reader.spec.ts` 21.
- `compare/` · `synthetic.spec.ts` 7.

On `3f5d234e`, 7/120 page cases failed. Prices delivered during load, before the history response and after it failed on both 15m and 1h. The staggered venue case failed too. [REPORT](REPORT.md) lists the names.

The previous spread stayed at 6. With a real price from the late leg, the next close moved from 11 to 9 and then to 8 on confirmation. Both retries began one millisecond after the prior confirmed opening. The order quote was unchanged by both responses. At the venue’s 10:30 UTC opening the ratio moved from 2 to 3 while the 10:00 value remained 2.5. A calendar-confirmed closure let the following hour close at 11 without a wait.

## Risks

This correction relies on the page’s per-market checks. A tick-only candle can retain provisional open and range values until history supplies both markets. The operator’s combined run should cover a reconnect, staggered sessions and an absent leg in the rendered chart.
