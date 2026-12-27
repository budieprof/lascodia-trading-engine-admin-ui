# C39 · Keep the latest accepted chart after a refresh inside Focus

Review `17464d0e04c23f5c76dea1f43d592e8ce70358a0` on `origin/wip/feat/chart-readability` for item 1 of the 09:15 operator note. The change is behind `chart-readability`. Defaults, flag-off behaviour, liveQuote, ticket, ladder, order lines and Pine are unchanged.

Every replacement load now saves the currently displayed candles when the held symbol and interval match and the load was accepted. This updates the confirmed cursor, last print, pending prices, spread legs and their clocks, history boundary and replay state together. A failed or pending refresh cannot replace the saved state. The entry fallback for a failed refresh before Focus remains in place.

## Evidence

**564/564** targeted tests in 15 files passed. Each ran separately with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Paths are relative to `src/app/features/chart-analysis/`. Both `tsc --noEmit` checks passed with `tsconfig.app.json` and `tsconfig.spec.json` before the commit.

- `pages/chart-analysis-page/` · `chart-analysis-page.route.spec.ts` 197, `chart-candle-recovery.spec.ts` 132, `chart-session-store.spec.ts` 9, `chart-synthetic-recovery.spec.ts` 95, `chart-analysis-page.live.spec.ts` 30, `chart-analysis-page.history.spec.ts` 4, `chart-catch-up.spec.ts` 9.
- `datafeed/` · `aggregate.spec.ts` 10, `quality/request-sequencer.spec.ts` 15, `session-bars.spec.ts` 32, `minute-prints.spec.ts` 3.
- `workspace/` · `modes/focus-session.spec.ts` 3.
- `compare/` · `synthetic.spec.ts` 7.
- `replay/` · `replay-controller.spec.ts` 8, `replay-controller.c23.spec.ts` 10.

Before the change, 6/197 cases in `chart-analysis-page.route.spec.ts` failed on `371ba7db`. The page returned the earlier array for 1m, 1h, 4h and the spread. After two successful refreshes and a final 500, both the symbol and interval cases returned a replay cutoff four hours too early. All eight failed and pending refresh controls already passed. [REPORT](REPORT.md) lists the tests.

The restored real close was 13.25 after success and 11.5 after failure or interruption. A push 1 ms older left the array unchanged. A newer push moved the close to 13.5. The spread returned at 11, ignored an older push on each leg and moved to 14 on the next EURUSD price. The latest 10:00 UTC replay cutoff and known history boundary returned together. No additional candle request came from Return.

## Risks

The snapshot holds the latest accepted array and associated clocks in memory. Pending transport answers can still arrive and must continue to pass the existing selection and reader checks. In the combined mocked gate, repeat the page tests with a live tick between each refresh and the switch. Check the axes, reader isolation and replay display at Return.
