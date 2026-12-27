# C39 · Check which candles are visible when the original series is selected again

Review `eeaa71e7a9e3aad8bdef7cf35e173388b37561fc` on `origin/wip/feat/chart-readability`. The change is behind `chart-readability`. Defaults, the flag-off path, liveQuote, ticket, ladder, order lines and Pine are unchanged.

In Focus a user can select the original symbol or interval while the intermediate chart is still on screen. Return now compares the displayed series with the return point. A successful reselection keeps the freshly loaded bars. For a pending or failed load, Return restores the saved series if the reader still has access. A denial clears the foreign series and leaves the reload instruction.

Each guarded history request checks the identity of the session load that started it. Restoring the saved bars replaces that load even when the selected symbol and interval match. The existing hours lookup can still finish for the same selection. This path adds no history, hours or exposure requests and does not stop active script runs.

## Evidence

**719/719** targeted tests passed across 24 files. Each ran separately with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Paths are relative to `src/app/features/chart-analysis/`. Both `tsc --noEmit` checks passed with `tsconfig.app.json` and `tsconfig.spec.json` before the commit.

- `pages/chart-analysis-page/` · `chart-analysis-page.route.spec.ts` 147, `chart-candle-recovery.spec.ts` 132, `chart-session-store.spec.ts` 9, `chart-synthetic-recovery.spec.ts` 95, `chart-analysis-page.live.spec.ts` 30, `chart-analysis-page.history.spec.ts` 4, `chart-catch-up.spec.ts` 9, `chart-secondary-recovery.spec.ts` 78, `secondary-candle-reader.spec.ts` 3, `chart-analysis-page.compare.spec.ts` 20, `chart-analysis-page.runs.spec.ts` 37, `chart-analysis-page.quote-age.spec.ts` 4.
- `datafeed/` · `session-bars.spec.ts` 32, `minute-prints.spec.ts` 3, `candle-reader.spec.ts` 21, `aggregate.spec.ts` 10, `live-tick.spec.ts` 7, `live-tick.wick.spec.ts` 7, `feed-age.spec.ts` 10, `session-calendar.spec.ts` 20, `candle-recovery-pages.spec.ts` 16, `quality/request-sequencer.spec.ts` 15.
- `workspace/` · `modes/focus-session.spec.ts` 3.
- `compare/` · `synthetic.spec.ts` 7.

On `bd0b9413`, 7/147 page cases failed. With the displayed-series check alone, three still failed. Late responses replaced the restored chart twice and a late 500 set an erroneous failure message. [REPORT](REPORT.md) lists the names.

On the 4h fixtures the foreign USDJPY or 2h series was replaced with the original EURUSD candles, cleared after a 403 or left behind by a successful fresh load. A response delivered after Return could not change the restored close of 2. On 1h the existing lookup supplied America/New_York with two total hours reads and three explicit chart loads. Return made zero additional requests in these checks. The final page run and both type checks passed after correcting the cancellation argument tuple type.

## Risks

The guard relies on each `beginLoad` creating a fresh `requested` object. A pending reselection can still finish at the transport layer because the same selection may need its hours lookup. Its candle result, error and loading cleanup are ignored. Confirm these sequences in the combined mocked run.
