# C39 · Recover both sides of the delayed minute boundary

Review `b44b0a4b8e0d3f442c92a49dc60b9187138b7fd8` on `origin/wip/feat/chart-readability` with `chart-readability` enabled. Flag defaults and live order paths are unchanged.

The one-minute reader remembers distinct minutes open on visibility and reconnect events. A reconnect that replaces a pending read keeps the outstanding minutes for the same reader and symbol. A later stored row cannot move the cursor beyond a missing wake minute. The 300 ms catch-up and existing poll still own the reads.

At `1f9377c0`, `recovers both delayed minutes across staggered wake events (%s)` failed 5/399 cases in `chart-analysis-page.route.spec.ts`. The cursor advanced from 5005 to 5007 while 5006 was missing. This lost the earlier return minute when no live tick had arrived to hold the cursor back.

Seven cases now cover a three-minute delay. Events at 59.900 s and 0.050 s share one settled read. A reconnect 450 ms after the first event cancels its read and replaces it once. When 5007 is returned first, the next read starts just after 5005 and recovers both bars. The latest 5008 close remains 1.37. When 5006 never arrives, three successful reads at the unchanged cursor exhaust the retry budget. Four further minutes add no reads.

## Checks

**450/450** targeted tests passed in 5 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 rule. Both `tsc --noEmit` checks passed before each commit.

- `src/app/features/chart-analysis/pages/chart-analysis-page/` · `chart-analysis-page.live.spec.ts` 30, `chart-analysis-page.route.spec.ts` 399, `chart-catch-up.spec.ts` 9, `chart-scheduler.spec.ts` 3, `chart-session-store.spec.ts` 9.

## Risk and handoff

A minute with no stored trades can still exhaust the three-read budget. The cursor stays before the gap. Check delayed quotes near a market close in the combined run. The integrator owns the combined build, component, mocked browser, visual, accessibility and performance checks.
