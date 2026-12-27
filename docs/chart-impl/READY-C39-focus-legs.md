# C39 · Return to the latest spread or ratio in Focus

Review `8162b0ff283cd48ed042415735cf78f707f1e98c` on `origin/wip/feat/chart-readability`. The change is behind `chart-readability`. Flag defaults, liveQuote, ticket, ladder, order lines, Pine and request paths are unchanged.

While the original pair stays on screen in Focus, it can finish a pending read or receive a new price. The first replacement load now saves the latest accepted bars, waiting state, confirmed cursor, leg prices and print times together. A pair with a failed refresh keeps the displayed snapshot it had at entry. The stored reader guard still applies. If the account list changes, the chart keeps its bars and requires fresh prices from both instruments.

## Evidence

**644/644** targeted tests passed across 21 files. Each ran separately with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Paths are relative to `src/app/features/chart-analysis/`. Both `tsc --noEmit` checks passed with `tsconfig.app.json` and `tsconfig.spec.json` before the commit.

- `pages/chart-analysis-page/` · `chart-analysis-page.route.spec.ts` 129, `chart-analysis-page.live.spec.ts` 30, `chart-synthetic-recovery.spec.ts` 95, `chart-candle-recovery.spec.ts` 131, `chart-session-store.spec.ts` 9, `chart-catch-up.spec.ts` 9, `chart-secondary-recovery.spec.ts` 78, `chart-analysis-page.history.spec.ts` 4, `secondary-candle-reader.spec.ts` 3, `chart-analysis-page.compare.spec.ts` 20.
- `datafeed/` · `session-bars.spec.ts` 32, `aggregate.spec.ts` 10, `minute-prints.spec.ts` 3, `candle-recovery-pages.spec.ts` 16, `live-tick.spec.ts` 7, `live-tick.wick.spec.ts` 7, `feed-age.spec.ts` 10, `session-calendar.spec.ts` 20, `candle-reader.spec.ts` 21.
- `workspace/` · `modes/focus-session.spec.ts` 3.
- `compare/` · `synthetic.spec.ts` 7.

On `0617a58a`, 7/128 page cases failed. Saving only the candles still failed 6/128. An intermediate change that deferred capture even after a failed spread refresh failed 1/129 and left USDJPY bars on the returned chart. The regression check now verifies the original spread and 60m interval. [REPORT](REPORT.md) lists all test names.

On 15m and 1h the slower leg moved the spread to 11 either before the switch or after Return. The following push produced 12. Both cancelled leg responses were ignored. On 1m and 2h the ratio retained 3, the 350 ms older-leg age and both clocks. Older deliveries left the quote alone and a fresh price moved the chart to 5. Return added zero candle reads.

## Risks

This change covers synthetic pairs only. The 08:45 operator note assigns the real-instrument failure after a refresh on 2h and longer to turn 55. Keep that release group on hold. Review the symbol switch and waiting message on the combined mocked chart.
