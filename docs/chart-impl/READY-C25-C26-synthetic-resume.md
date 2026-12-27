# C25 and C26 · Resume Pine on the first accepted synthetic bars

Review `8dbcbf720f45850390bd9ab1821c3c845a5cf8e0` on `origin/wip/feat/chart-readability` with `chart-readability` enabled. Flag defaults and live order paths are unchanged.

An empty synthetic load waiting for a leg now remembers its main request and access grant. On the first nonempty join the live-bars effect consumes that marker and rechecks the series, request, reader and permission before resuming. It skips a duplicate quiet rerun on that bar.

After extracting the unchanged live-bars effect at `24645021`, all seven new route cases failed. Spread, ratio, account-list refresh and session-grid recovery missed the explicit resume. Reader change, refusal and replacement still reached the ordinary rerun callback. The tests use actual two-leg recovery with a fixed clock and assert a single resume or zero, then another bars notification.

## Checks

**634/634** targeted tests passed in 3 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 rule. Both `tsc --noEmit` checks passed before each commit.

- `src/app/features/chart-analysis/pages/chart-analysis-page/` · `chart-analysis-page.route.spec.ts` 446, `chart-analysis-page.runs.spec.ts` 179, `chart-session-store.spec.ts` 9.

## Risk and handoff

A refused or superseded load requires a fresh accepted request. No candle prices, bar times or leg joins changed. The integrator owns the combined build, component, mocked browser, visual, accessibility and performance checks.
