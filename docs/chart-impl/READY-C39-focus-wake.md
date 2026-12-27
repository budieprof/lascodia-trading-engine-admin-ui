# C39 · One 1m recovery when a tab wakes or a hub reconnects

Review `b3b4abef215a14d68041be81eb3d8ff90ee46c74` on `origin/wip/feat/chart-readability`. Only `chart-readability` uses the new scheduling check. Flag defaults and the disabled path are unchanged.

After Focus Return the minute scheduler could run before the visibility listener, or while a reconnect timer was already running. A real 1m chart now waits for that catch-up when both paths are due. The existing 300 ms delay, other scheduler jobs, trading-hours lookup, exposure refresh and order paths are unchanged.

## Evidence

**629/629** targeted tests in 12 files passed. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 operator rule. Both `tsc --noEmit` checks passed with `tsconfig.app.json` and `tsconfig.spec.json` before the code commit. Paths start at `src/app/features/chart-analysis/`.

- `pages/chart-analysis-page/` · `chart-analysis-page.live.spec.ts` 30, `chart-analysis-page.route.spec.ts` 223, `chart-candle-recovery.spec.ts` 132, `chart-catch-up.spec.ts` 9, `chart-scheduler.spec.ts` 3, `chart-secondary-recovery.spec.ts` 78, `chart-session-store.spec.ts` 9, `chart-synthetic-recovery.spec.ts` 95.
- `datafeed/` · `aggregate.spec.ts` 10, `candle-reader.spec.ts` 21, `candle-recovery-pages.spec.ts` 16.
- `workspace/modes/` · `focus-session.spec.ts` 3.

On `686af3c0`, 4/216 page cases failed. The test `waits for one settled read when the minute poll coincides with %s` observed a minute request before 300 ms on showing the tab, showing it with both hubs back, and reconnecting either hub around a scheduled poll. With the fix all four recorded zero reads at 299 ms, one at 300 ms and no repeat at the next poll. The two explicit symbol loads accounted for both initial candle reads. Return added zero.

The page tests used the real scheduler, catch-up timer, session store and candle feed with a fake clock and mocked market and scripting services. The delayed two-page response recovered 5,002 closed minutes, including the correct spread, volume and UTC time on each row. The live close stayed 1.255. A 500 retried at the original cursor. An active HTTP 403 or entitlement refusal blocked export and further polls. Hiding, reconnecting or switching and returning again released the previous second page. Its late refusal could not invalidate the new chart.

## Risks

The scheduler and catch-up listeners were registered in page order on a test event target. The combined mocked browser check still needs to exercise native visibility events and hub timing. A return can wait until the next visible live poll. A successful empty reply completes the read.
