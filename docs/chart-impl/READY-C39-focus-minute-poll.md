# C39 · Recover missed 1m candles at the next routine poll

Review `5a97bd36a1cff69c9c59cb6aed7b06ba72783140` on `origin/wip/feat/chart-readability` for item 2 of the 09:15 operator note. The change is behind `chart-readability`. Defaults, flag-off behaviour, liveQuote, ticket, ladder, order lines and Pine are unchanged.

A real 1m chart restored from a Focus snapshot now marks one minute-history read as pending. Return itself reads no candles. The next live poll starts at the confirmed opening plus 1 ms, even when a newer live price has already opened another minute. Overlapping routine polls share the request. A successful reconnect read can satisfy it first.

A replacement load, different symbol, reader change or access loss retires the pending work. An account-list update for the same reader preserves it. The page still checks access, ownership of the displayed candles, error state and destruction. Other intervals and synthetic series retain their existing polling rules.

## Evidence

**776/776** targeted tests in 25 files passed. Each ran separately with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Paths are relative to `src/app/features/chart-analysis/`. Both `tsc --noEmit` checks passed with `tsconfig.app.json` and `tsconfig.spec.json` before the commit.

- `pages/chart-analysis-page/` · `chart-analysis-page.route.spec.ts` 212, `chart-candle-recovery.spec.ts` 132, `chart-session-store.spec.ts` 9, `chart-synthetic-recovery.spec.ts` 95, `chart-analysis-page.live.spec.ts` 30, `chart-analysis-page.history.spec.ts` 4, `chart-catch-up.spec.ts` 9, `chart-secondary-recovery.spec.ts` 78, `secondary-candle-reader.spec.ts` 3, `chart-analysis-page.compare.spec.ts` 20.
- `datafeed/` · `aggregate.spec.ts` 10, `quality/request-sequencer.spec.ts` 15, `session-bars.spec.ts` 32, `minute-prints.spec.ts` 3, `candle-reader.spec.ts` 21, `candle-recovery-pages.spec.ts` 16, `forming-bar.spec.ts` 15, `live-tick.spec.ts` 7, `live-tick.wick.spec.ts` 7, `feed-age.spec.ts` 10, `session-calendar.spec.ts` 20.
- `workspace/` · `modes/focus-session.spec.ts` 3.
- `compare/` · `synthetic.spec.ts` 7.
- `replay/` · `replay-controller.spec.ts` 8, `replay-controller.c23.spec.ts` 10.

Before the change, 5/207 cases in `chart-analysis-page.route.spec.ts` failed on `17464d0e`. No routine minute read started. An initial version still lost a valid response when the account list changed before Angular effects ran, failing 1/212. [REPORT](REPORT.md) gives the test names.

The fixture restored the 08:00 UTC confirmed opening, and an unconfirmed 08:01 price. A newer 08:04 price arrived after Return. The first poll requested EURUSD from 08:00:00.001 and returned the exact 08:01, 08:02 and 08:03 rows. The confirmed opening moved to 08:03. The 08:04 close stayed 14.25. The two explicit symbol loads were the only main history reads. Return and the second routine poll each added zero candle reads. An exception and an incomplete result retried the same cursor. A cancelled response could not consume a second Return’s pending read.

## Risks

The scheduled poll runs once a minute while live and visible. Recovery may therefore wait up to a polling interval or longer during a failure, replay or a hidden tab. A successful empty result counts as a quiet market. An incomplete or failed read stays pending. The existing trading-hours lookup can still complete or retry independently. Verify the network and timing in the combined mocked gate.
