# C39 · Keep delayed minutes when the account list changes

Review `678d52a93278e84181fef30d84cca88b7e0205ec` on `origin/wip/feat/chart-readability` with `chart-readability` enabled. Flag defaults and live order paths are unchanged.

During the 300 ms reconnect delay, a visible one-minute chart now keeps the feed minutes it observed under the same reader even before the first poll starts. No new timer or request type was added.

At `37d05833`, `recovers both delayed minutes across staggered wake events (%s)` in `chart-analysis-page.route.spec.ts` failed 2/433 cases. The account list filled just before or after both hubs reconnected. The first case advanced to minute 5007 while 5006 was missing. The second stopped with two reads instead of the required third.

Both cases recover the missing 5006 and stored 5007 after a three-minute feed delay. The newer 5008 close remains 1.37. Four further minutes add zero reads.

## Checks

**487/487** targeted tests passed in 6 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 rule. Both `tsc --noEmit` checks passed before each commit.

- `src/app/features/chart-analysis/pages/chart-analysis-page/` · `chart-analysis-page.live.spec.ts` 30, `chart-analysis-page.route.spec.ts` 433, `chart-catch-up.spec.ts` 9, `chart-scheduler.spec.ts` 3, `chart-session-store.spec.ts` 9, `secondary-candle-reader.spec.ts` 3.

## Risk and handoff

This preserves the existing three-read bound for an unchanged cursor. Verify staggered visibility and both hubs under the same reader in the combined run. The integrator owns the combined build, component, mocked browser, visual, accessibility and performance checks.
