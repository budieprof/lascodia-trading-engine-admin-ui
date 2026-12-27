# C39 · Keep the feed delay with real session prices

Review `648efbc2afcf148d4ee270d5365b9b4fbd831c16` on `origin/wip/feat/chart-readability` with the other turn 52 commits in [REPORT](REPORT.md). The existing `chart-readability` flag gates this behavior. All defaults and order paths are unchanged.

Each pending real session price retains its feed delay. The applied price’s delay stays with its UTC time across a Focus switch. The store checks age against the advancing server clock with the retained offset. A new live print supplies its own offset, including zero. The page does not restore a quote, manufacture a tick or change a timestamp.

## Evidence

**598/598** targeted tests passed in 20 files. Ran `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` serially. Paths are relative to `src/app/features/chart-analysis/`. Both `tsc --noEmit` checks passed with `tsconfig.app.json` and `tsconfig.spec.json` before the commit.

- `pages/chart-analysis-page/` · `chart-analysis-page.route.spec.ts` 98, `chart-candle-recovery.spec.ts` 125, `chart-session-store.spec.ts` 9, `chart-synthetic-recovery.spec.ts` 93, `chart-analysis-page.live.spec.ts` 30, `chart-catch-up.spec.ts` 9, `chart-secondary-recovery.spec.ts` 78, `chart-analysis-page.compare.spec.ts` 20, `chart-analysis-page.history.spec.ts` 4, `secondary-candle-reader.spec.ts` 3.
- `datafeed/` · `session-bars.spec.ts` 32, `minute-prints.spec.ts` 3, `aggregate.spec.ts` 10, `candle-recovery-pages.spec.ts` 16, `session-calendar.spec.ts` 20, `live-tick.spec.ts` 7, `live-tick.wick.spec.ts` 7, `feed-age.spec.ts` 10, `candle-reader.spec.ts` 21.
- `workspace/` · `modes/focus-session.spec.ts` 3.

On `1374d1b7`, removing the production changes failed six of 98 cases. On 120 and 240 the response replaced 3.125 with 2 for both an already open bar and a pending opening. A second delivery with an earlier time and a different delay could also cause that loss.

With a 15-minute delay, 3.125 remained the high and close through a poll and catch-up. Quote and delay signals stayed empty on Return. An earlier five-minute-delayed bid of 8 reached the quote while the chart kept 3.125. A new undelayed 3.25 moved the close. At 60,001 ms after that price the next read took the response close of 2 and kept the high of 3.25. Pending prices also expired during a long absence.

## Risks

The page tests use a controlled server clock and simulate clearing quote state on a symbol switch. Verify real effect ordering with a delayed venue in the combined mocked gate. The 08:05 operator correction for a read that itself takes over a minute is assigned to turn 53. The limits on restoring buffered prices still apply. Operator review is pending.
