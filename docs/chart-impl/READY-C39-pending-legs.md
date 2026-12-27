# C39 · Keep the first live spread or ratio while history loads

Review `39f6ae8cf35f509cda3f60b770693ad81e3c067e` on `origin/wip/feat/chart-readability`. Uses the existing `chart-readability` flag. Defaults, storage, styles and live order editing are unchanged.

The main chart keeps the latest dated price from each requested leg while its history is pending. The selected reader, permission and history ticket must still match before acceptance. A hub reconnect can retire the old reads without losing these prices. A replacement load, hidden tab, replay or refusal retires the pending pair.

Each market supplies its own history cutoff. Recovery compares both prices with their own UTC times and feed delays. A spread or ratio can move on two current pushes even when no new minute has closed. When only one leg survives on M1, the chart can recompute its range with the recovered opposite price. The chart never sends buffered prices into the order quote.

## Evidence

**499/499** targeted tests passed in 16 files, including 36 new route cases. Ran `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` serially. Paths are relative to `src/app/features/chart-analysis/`. All six changed TypeScript files parsed. Both `tsc --noEmit` checks passed for `tsconfig.app.json` and `tsconfig.spec.json` before the code commit.

- `pages/chart-analysis-page/` · `chart-analysis-page.route.spec.ts` 84, `chart-analysis-page.live.spec.ts` 30, `chart-session-store.spec.ts` 9, `chart-candle-recovery.spec.ts` 67, `chart-synthetic-recovery.spec.ts` 93, `chart-secondary-recovery.spec.ts` 78, `chart-catch-up.spec.ts` 8, `chart-analysis-page.compare.spec.ts` 20.
- `compare/` · `synthetic.spec.ts` 7.
- `datafeed/` · `feed-age.spec.ts` 10, `live-tick.spec.ts` 7, `live-tick.wick.spec.ts` 7, `session-bars.spec.ts` 32, `aggregate.spec.ts` 10, `candle-reader.spec.ts` 21, `candle-recovery-pages.spec.ts` 16.

The six 1m, 1h and 2h spread and ratio cases closed at 9 and 4 respectively, with the older leg showing 300 ms at the first merge. No follow-up requests started before acceptance. The two leg reads started once each. A 403 on either released its sibling. The quiet 1m and 1h cases opened at 9. The M1 correction kept the high of 5 and low of 2 on both sides of a ratio. See [the handoff](REPORT.md) for the failing examples.

## Risks and review

Only the current M1 range of each leg is retained. Earlier minutes require history, and an unknown session boundary still requires a session response. Combined browser checks for subscription timing, replay, delayed feeds and both flag states remain with the integrator. The separate real-instrument issue in the 07:26 review is still open.
