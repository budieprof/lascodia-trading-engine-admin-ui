# C39 · Preserve newer prices across slow candle reads

Review `50c7eb4516897f7c6c731d7820d386f150da0089` on `origin/wip/feat/chart-readability`. This addresses the 08:05 correction for turn 53. It supersedes the answer-time rule in [the turn 51 session close note](READY-C39-session-close.md). The existing `chart-readability` flag gates recovery. Flag defaults and the legacy path are unchanged.

The main chart samples the clock once before requesting session bars. It uses that instant for both the current minute and 60 s cutoff, allowing for the real price’s delay even when the first delayed delivery arrives during the read. Both legs of a session spread or ratio share the same instant, with their own delays. Stored-minute pairs retain each leg’s price until its history covers it. The two 60 s checks on initially buffered prices still run at restoration. No changes to quote handling, order paths, requests, Pine or styles.

## Evidence

**509/509** targeted tests passed in 16 files. Ran `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` serially. Paths are relative to `src/app/features/chart-analysis/`. Both `tsc --noEmit` checks passed with `tsconfig.app.json` and `tsconfig.spec.json` before the commit.

- `pages/chart-analysis-page/` · `chart-candle-recovery.spec.ts` 131, `chart-analysis-page.route.spec.ts` 104, `chart-analysis-page.live.spec.ts` 30, `chart-synthetic-recovery.spec.ts` 93, `chart-session-store.spec.ts` 9, `chart-catch-up.spec.ts` 9.
- `datafeed/` · `session-bars.spec.ts` 32, `aggregate.spec.ts` 10, `minute-prints.spec.ts` 3, `candle-recovery-pages.spec.ts` 16, `live-tick.spec.ts` 7, `live-tick.wick.spec.ts` 7, `feed-age.spec.ts` 10, `session-calendar.spec.ts` 20, `candle-reader.spec.ts` 21.
- `compare/` · `synthetic.spec.ts` 7.

On `5f7d20d7`, 12/131 cases in `chart-candle-recovery.spec.ts` and 7/104 in `chart-analysis-page.route.spec.ts` failed. [REPORT](REPORT.md) lists the changed tests by name. Removing just the real session expiry guard failed three cases including both pre-expired controls.

- On 120 and 240 a 61 s response preserved 1.283741 and widened the low to 0.93. The next request took 1.169347. A price already 60,001 ms old at send yielded immediately. A second read sent 500 ms before the minute boundary retained the current price even when the reply crossed the boundary.
- On 120 the same response replaced only the expired leg. The spread was 8 and the ratio 3. The next request took 6 and 2.5 respectively.
- On 1 and 60 the spread stayed at 8 until the next closed minute covered the push, then moved to 7. The next live update closed at 6. A push exactly at its leg’s exclusive coverage also survived a request starting 61 s later. The order quote remained unchanged by history.

## Risks

Session history reports the opening of the forming period without precise closed-minute coverage. The 60 s policy still applies there. The tests use controlled clocks and deferred answers. Confirm latency, delayed feeds, replay, both flag states and unchanged quote behavior in the combined mocked gate. Operator review is pending.
