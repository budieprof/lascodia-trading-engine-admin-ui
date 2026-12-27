# C39 · Keep the open candle aligned with both markets

Review `e3355896382c7d1fc08985865e96e282cc166a3c` on `origin/wip/feat/chart-readability` after [the request timing correction](READY-C39-slow-responses.md). This is a separate follow-up behind `chart-readability`. No flag default, order, quote, Pine, style or request changes.

The page already checks pushes against each market’s confirmed minutes. The main chart also applied the later cutoff to the whole spread or ratio. A price could therefore survive in the leg tracker and disappear from the displayed candle. Where both markets have contributed to the latest open interval, only minutes confirmed on both legs close that shared interval to pushes. A superseded price on the faster market no longer blocks the slower market by its timestamp. Each leg’s own checks stay in force. The original cutoff remains for completed bars, a missing leg and callers without individual leg checks.

## Evidence

**624/624** targeted tests passed in 21 files. Ran `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` serially. Paths are relative to `src/app/features/chart-analysis/`. Both `tsc --noEmit` checks passed with `tsconfig.app.json` and `tsconfig.spec.json` before the commit.

- `pages/chart-analysis-page/` · `chart-candle-recovery.spec.ts` 131, `chart-analysis-page.route.spec.ts` 111, `chart-analysis-page.live.spec.ts` 30, `chart-synthetic-recovery.spec.ts` 93, `chart-session-store.spec.ts` 9, `chart-catch-up.spec.ts` 9, `chart-secondary-recovery.spec.ts` 78, `chart-analysis-page.history.spec.ts` 4, `secondary-candle-reader.spec.ts` 3, `chart-analysis-page.compare.spec.ts` 20.
- `datafeed/` · `session-bars.spec.ts` 32, `aggregate.spec.ts` 10, `minute-prints.spec.ts` 3, `candle-recovery-pages.spec.ts` 16, `live-tick.spec.ts` 7, `live-tick.wick.spec.ts` 7, `feed-age.spec.ts` 10, `session-calendar.spec.ts` 20, `candle-reader.spec.ts` 21.
- `workspace/` · `modes/focus-session.spec.ts` 3.
- `compare/` · `synthetic.spec.ts` 7.

Removing the store change on `50c7eb45` failed 6/111 in `chart-analysis-page.route.spec.ts`. Four cases covered either market being one minute behind for a spread or ratio. Two covered the first price following the response, with and without an earlier push on the faster market. Keeping the faster market’s superseded timestamp still failed one of the two. [REPORT](REPORT.md) lists the names.

With one hour still open, the spread closed at 4 or 2 and the ratio at 2 or 1.25 according to which market was behind. The next covering answers produced 6 and 2.5. A delivery exactly at the slower market’s cutoff moved the spread to 8 with a declared delay. The older and unlabelled stale deliveries stayed out. A separate 1m control preserved the completed candle and the missing-market message.

## Risks

The tests use a fixed UTC grid and controlled responses. Confirm price order across venue calendars and the transition to a new interval in the combined mocked run. The fix depends on the existing per-market timestamp checks and the two coverage values. Operator review is pending.
