# C39 · Restore visible prices when returning to a tab

Review `3b38d5d66611299a3a13820aafa4a9587c67aa7d` on `origin/wip/feat/chart-readability` after `3142ef9e`. Uses `chart-readability`. Defaults, synthetic price handling and order paths are unchanged.

A tab can return while the first page is still loading, without a hub reconnect. The main chart now asks the existing scheduler whether a visible catch-up is pending. If history is accepted first, the chart applies fresh real prices immediately and lets the timer start the recovery read. This also replaces the separate reconnect timer state from `3142ef9e`. There is no new timer or request.

## Evidence

**565/565** targeted unit tests passed in 19 files. Ran `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` serially. Paths are relative to `src/app/features/chart-analysis/`. Both `tsc --noEmit` checks passed with `tsconfig.app.json` and `tsconfig.spec.json` before the commit.

- `pages/chart-analysis-page/` · `chart-candle-recovery.spec.ts` 109, `chart-session-store.spec.ts` 9, `chart-synthetic-recovery.spec.ts` 93, `chart-analysis-page.live.spec.ts` 30, `chart-analysis-page.route.spec.ts` 84, `chart-catch-up.spec.ts` 9, `chart-secondary-recovery.spec.ts` 78, `chart-analysis-page.compare.spec.ts` 20, `chart-analysis-page.history.spec.ts` 4, `secondary-candle-reader.spec.ts` 3.
- `datafeed/` · `session-bars.spec.ts` 32, `minute-prints.spec.ts` 3, `aggregate.spec.ts` 10, `candle-recovery-pages.spec.ts` 16, `session-calendar.spec.ts` 20, `live-tick.spec.ts` 7, `live-tick.wick.spec.ts` 7, `feed-age.spec.ts` 10, `candle-reader.spec.ts` 21.

On `3142ef9e` all four tab-return cases failed (4/109). On 1m, 1h, 2h and 4h, the high is now 1.32 and the close 1.25 both before and after the scheduled read. Prices of 9 before hide and 7 while hidden never entered the range. Each interval used one read. `chart-catch-up.spec.ts` also checks visibility, timer completion and disposal.

## Risks

The scheduling evidence comes from a deterministic timer and an in-memory feed. The integrator should exercise actual visibility events and delayed responses in the combined mocked browser gate. Earlier prices outside the retained minute still need history. Operator review is pending.
