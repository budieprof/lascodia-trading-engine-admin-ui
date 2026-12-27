# C39 · First load, recovery and market status for spreads and ratios

Review through `21ad724438c7ac80cde645000190d887800938ed` on `origin/wip/feat/chart-readability`. Item 1 was handed over separately at `11d043af`. Items 2–5 use the existing `chart-readability` guard. No flag defaults, orders, styles or thresholds changed.

2. `85a957fe` · Keep the first missing leg provisional even with no pair yet. On `fdcdbf84`, 3/59 failed in `chart-synthetic-recovery.spec.ts` including `keeps the first %s load provisional until the open leg arrives on the timer` for M1 and H1. At 11:00:03 the 10:00 ratio stays absent. At 11:00:05 it closes at 4 with the late leg. **259/259** passed in eight files.
3. `abaabf5e` · Start each session read at the earliest provisional UTC instant. On `85a957fe`, 12/71 failed in the same file including `returns to the first open gap on %s after later pairs arrive` on all ten session intervals and two first-load cases. An additional check caught a lost forming row at equal end times. Fixtures carrying a closed venue now state its actual break, with the original price assertions unchanged. **244/244** passed in six files.
4. `c1a1a309` · Check actual trading time through the next bar or venue close. On `abaabf5e`, 3/76 failed in the same file including `waits for %s trading entirely inside the other hour on first load and resync` for 09:30–09:45 and 09:59–10:00 plus the 2h opening. The exact right boundary and an entirely closed period still permit a carry. **195/195** passed in six files.
5. `21ad7244` · Watch and release both real instruments. On `c1a1a309`, 5/11 failed in `datafeed/market-status.spec.ts` including `identifies the closed leg independently of fresh activity on the other one`. A missing or expired calendar now says unknown. The page tests cover both synthetic kinds, ordinary symbols and flag off. **198/198** passed in seven files.

**398/398 distinct targeted cases** across items 2–5 using the latest run of each file during the four changes. Each ran separately with `LASCODIA_HEAVY_HELD=1 npm test -- <file>`. Both app and spec `tsc --noEmit` checks passed before each commit. Paths under `src/app/features/chart-analysis/` follow.

- `pages/chart-analysis-page/` · `chart-synthetic-recovery.spec.ts` 76, `chart-analysis-page.route.spec.ts` 36, `chart-analysis-page.live.spec.ts` 30, `chart-analysis-page.quote-age.spec.ts` 4, `chart-candle-recovery.spec.ts` 52, `chart-session-store.spec.ts` 9.
- `datafeed/` · `candle-feed.spec.ts` 49, `candle-reader.spec.ts` 21, `session-bars.spec.ts` 32, `session-calendar.spec.ts` 20, `aggregate.spec.ts` 10, `market-status.spec.ts` 12, `quality/data-quality.spec.ts` 30, `feed-age.spec.ts` 10.
- `compare/synthetic.spec.ts` 7.

Risks at this revision include longer reads for a quiet open leg, legitimate gaps while a price is unavailable and two real session-state GET watchers per synthetic. The integrator should verify both flag states, no new display writes, the late 10:00 price, venue boundaries and the unknown and closed labels in the combined mocked browser gate.
