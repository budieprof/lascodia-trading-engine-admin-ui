# C39 · Choose the session close at answer time

Review `f5c5ee42af971026f70cc4fe5d385b3f8f1707a5` on `origin/wip/feat/chart-readability` with `cbd123a7`. This addresses item 1 of the 07:26 review behind `chart-readability`. Flag defaults, synthetic reconciliation, order quotes and order editing are unchanged.

The main chart now compares the last real price with the feed clock after the session response passes its ownership checks. A price in the current feed minute keeps the close through repeated polls and catch-ups. An earlier-minute price that is at most 60 seconds old has priority for one merge if still unmerged. Prices restored from the buffer also count. Beyond 60 seconds the response supplies the close. The forming bar still widens to both ranges.

## Evidence

**372/372** targeted unit tests passed in 10 files. Ran `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` serially. Paths are relative to `src/app/features/chart-analysis/`. Both `tsc --noEmit` checks passed with `tsconfig.app.json` and `tsconfig.spec.json` before the commit.

- `pages/chart-analysis-page/` · `chart-candle-recovery.spec.ts` 87, `chart-session-store.spec.ts` 9, `chart-synthetic-recovery.spec.ts` 93, `chart-analysis-page.live.spec.ts` 30, `chart-analysis-page.route.spec.ts` 84, `chart-catch-up.spec.ts` 8.
- `datafeed/` · `session-bars.spec.ts` 32, `minute-prints.spec.ts` 3, `aggregate.spec.ts` 10, `candle-recovery-pages.spec.ts` 16.

On `66652d72` the new 2h and 4h cases failed 16/87. Repeated reads replaced 1.283741 with 1.169347. Expired prints caused the reverse error. Both intervals now retain the real price after three reads in its minute, give an unmerged restored price one read at exactly 60 seconds and use the response at 60,001 ms. The next push closes at 1.142857 with high 1.283741 and low 0.93. See [REPORT](REPORT.md) for test names.

## Risks

The policy relies on the page's feed clock, including its venue delay. Without a clock the existing counter applies. The tests use controlled responses. Confirm delayed feeds, session changes and repeated polls in the combined mocked-engine gate. Operator review is pending.
