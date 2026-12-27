# C39 · Delayed feeds on visibility and hub reconnects

Review `9d096a9f9a198e7c4174b5be404a2a3bcb041277` on `origin/wip/feat/chart-readability` with `chart-readability` enabled. Flag defaults and live order paths are unchanged.

Test coverage only. Added six cases to `recovers the minute open on %s at %i ms with %i minutes of feed delay` in `chart-analysis-page.route.spec.ts`. With a three-minute feed delay, each hub reconnects independently at 30.000 s and 59.900 s. Both also reconnect together just before or just after the tab becomes visible at 59.900 s. These controls already passed on the existing implementation.

The route uses the page's catch-up wiring, real scheduler and feed, fake time and mocked responses. Across all eleven cases there is one initial minute read, no extra read through 299 ms, one at 300 ms and one subsequent poll. The feed requests start just after stored minutes 5003 and 5005. The recovered 5006 candle matches all fields and the later live 5007 close stays 1.37. Three further minutes add no reads. Five total list calls include the original chart and temporary Focus chart.

## Checks

**409/409** targeted tests passed in 4 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 rule. Both `tsc --noEmit` checks passed before each commit. Paths start at `src/app/features/chart-analysis/`.

- `pages/chart-analysis-page/` · `chart-analysis-page.route.spec.ts` 388, `chart-catch-up.spec.ts` 9, `chart-scheduler.spec.ts` 3, `chart-session-store.spec.ts` 9.

## Risk and handoff

The delay is supplied by the fixture’s feed clock. Check the real delay signal and tab timer throttling in the mocked browser gate. The integrator owns combined builds, components, mocked browser checks, visuals, accessibility and performance.
