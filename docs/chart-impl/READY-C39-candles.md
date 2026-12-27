# C39 · Candle recovery · 27 December 2026

**Ready for combined verification** at `9dd1f480d67f126e9bf6dd7d0041c9713a28ed3c` on `origin/wip/feat/chart-readability`. The existing `chart-readability` flag gates this increment. With the flag off, the chart keeps its original feed arguments, session polling, tick fallback, wick handling and export path. Configuration, P1-E, trade actions, alerts, HEAP, P2, the engine, styles and baselines are unchanged.

## Changes

- An interrupted history page releases only its own loading state. A replacement load owns its own completion. The pager checks account, reader, organisation, symbol and interval before prepending bars, marking the start of history, shifting replay or asking for related data. History in replay keeps the head on its original UTC bar.
- Hiding the tab and reconnecting invalidate the outstanding live poll immediately. The existing catch-up timer combines wake events. A new poll replaces the old one, including on a return to the same series. Replay blocks live merges. The feed checks selection again before recording calendars, metadata, synthetic results and cached bars.
- A current entitlement or access refusal on history, session or M1 recovery invalidates candle export access, including a saved Focus return. A successful new candle load can restore it. A transport failure leaves the current view in place. Account and external exposure stay visible.
- Late ticks cannot move a newer candle, widen another period or overwrite a synthetic leg. The order quote keeps its existing timestamp handling. Explicitly delayed quotes use their reported UTC instant. The chart records the age of an unlabelled print beyond the one-minute clock tolerance and keeps it off the candle.
- Identical M1 observations count once. A mixed, ambiguous or truncated recovery window leaves the held series intact. Closed minute rows recover the recorded OHLCV and spread. A folded bucket uses its widest component spread. A recent print can still move the open candle.

## Evidence

**303/303 targeted default unit cases passed** across 19 files. Each run used `LASCODIA_HEAVY_HELD=1 npm test -- <one file>` separately. Totals exclude repeats and runs before the fixes. Scoped two-pass `npm run format`, parsing 13 changed TypeScript files and `git diff --check` passed. Parsing does not establish type correctness.

| Spec under `src/app/features/chart-analysis/` | Passed |
| --- | ---: |
| `pages/chart-analysis-page/chart-candle-recovery.spec.ts` | 42 |
| `pages/chart-analysis-page/chart-analysis-page.history.spec.ts` | 4 |
| `pages/chart-analysis-page/chart-session-store.spec.ts` | 9 |
| `pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | 24 |
| `pages/chart-analysis-page/chart-analysis-page.live.spec.ts` | 11 |
| `pages/chart-analysis-page/chart-analysis-page.quote-age.spec.ts` | 4 |
| `pages/chart-analysis-page/chart-catch-up.spec.ts` | 8 |
| `datafeed/candle-feed.spec.ts` | 49 |
| `datafeed/aggregate.spec.ts` | 10 |
| `datafeed/forming-bar.spec.ts` | 15 |
| `datafeed/fx-golden.spec.ts` | 7 |
| `datafeed/session-bars.spec.ts` | 32 |
| `datafeed/live-tick.spec.ts` | 7 |
| `datafeed/live-tick.wick.spec.ts` | 7 |
| `datafeed/feed-age.spec.ts` | 9 |
| `datafeed/quality/request-sequencer.spec.ts` | 15 |
| `compare/synthetic.spec.ts` | 7 |
| `chart/export/export-access.spec.ts` | 14 |
| `chart/export/export-review.spec.ts` | 29 |

The [handoff](REPORT.md#c39-candle-recovery-checks) lists the commits, individual failures before each change and exact filters. The new mock-only case in `e2e/chart-matrix.spec.ts` covers a history refusal during an export preview. It is written and unrun here.

## Risks and remaining gates

- Session bars report no per-tick cutoff. On catch-up the chart uses one minute of the feed clock as the M1 lag allowance, accounting for an explicit delay. A tick arriving during the read still wins on the forming bar. The engine supplies closed session bars.
- Recovery stays within the existing single-page M1 limit of 5,000 rows. Ambiguous responses need a clean later read. Very long interruptions may still require a main reload. The implementation adds no display-triggered retry.
- The integrator owns production compilation, type and component checks, the isolated browser suite, both flag states, request and ticket safety, exposure, replay, accessibility, image comparisons and performance. No local result is claimed for those gates. The operator reviews and ships.
