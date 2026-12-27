# C39 · Keep a session opening across Focus and Return

Review `d746e299c1d0725428e24d62f0bff4efe2318288` on `origin/wip/feat/chart-readability` with the other turn 52 commits in [REPORT](REPORT.md). The existing `chart-readability` flag gates this behavior. All defaults and order paths are unchanged.

On a real instrument at 2h or longer, the main chart can receive prices after Focus starts. The first replacement load saves the latest accepted bars, their recovery state and any prices still waiting for the opening. The old request is cancelled. Return restores the prices for the next ordinary poll or catch-up. It sends no candle request. The existing session response must confirm a matching forming period before a price can move the bar.

A tab hide or replay clears the waiting prices. An incoming layout releases the held series. Return without a switch leaves the existing request running. Stored intervals and synthetic charts keep their original snapshot behavior.

## Evidence

**346/346** targeted tests passed in 6 files. Ran `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` serially. Paths are relative to `src/app/features/chart-analysis/`. Both `tsc --noEmit` checks passed with `tsconfig.app.json` and `tsconfig.spec.json` before the commit.

- `pages/chart-analysis-page/` · `chart-candle-recovery.spec.ts` 125, `chart-session-store.spec.ts` 9, `chart-synthetic-recovery.spec.ts` 93, `chart-analysis-page.route.spec.ts` 84.
- `datafeed/` · `session-bars.spec.ts` 32, `minute-prints.spec.ts` 3.

On `7bf628dd`, six of 121 cases in the first regression run failed. Before and during Focus on both 120 and 240, the first good answer closed at 1.11 instead of 1.26. An opening completed before switching disappeared too. Four further checks cover layout replacement and leaving the original read in place.

With the fix, the high was 1.33, low 0.93 and close 1.26. The next push closed at 1.24. The first price’s cross-period range of 0–9 and the retired answer’s 7 were excluded. The two main-series reads were the cancelled rollover and one subsequent poll. The intervening symbol’s price of 99 stayed separate.

## Risks

The calendar can be unknown on Return. A pending price waits for a qualifying response and remains subject to the existing 60 s limit. Check the chart when the opening is still missing, the response arrives late or the user switches layouts in the combined mocked gate. Operator review is pending.
