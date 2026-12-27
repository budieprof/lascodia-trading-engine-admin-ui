# C24 and C25 · Cover history loaded during a Pine run

Review `898fc21f78c600e4d5459e510fdb9ce6eb83307d` on `origin/wip/feat/chart-readability` with `chart-readability` enabled. Flag defaults and live order paths are unchanged.

The page now observes the selected series, its loaded history size and whether a matching script needs more bars. A first result can arrive after history. Price ticks and display edits no longer postpone the 600 ms debounce. The timer rechecks the selected series before sending.

At `8307e8d1` with the existing effect moved intact into `watchScriptHistory`, `chart-analysis-page.runs.spec.ts` failed 4/106. In `covers history prepended during a slow Pine run (%s)`, first, switched and busy requests never extended. The continuous last-bar test sent zero extensions after six updates at 100 ms intervals.

With the change, each successful case requested 2,300 bars once through 11:00 UTC and kept length 14. Removed and failed first runs stayed stopped. The flag-off case kept its original behavior. The continuous-update case reached 1,800 bars after 600 ms with the latest precision. Four `drops a temporary history extension on Focus Return (%s)` cases in `chart-analysis-page.route.spec.ts` cover symbol and interval changes. Neither an armed timer nor one waiting on a run added candle reads or Pine runs in five simulated seconds after Return. A subsequent history prepend extended the restored script once.

## Checks

**558/558** targeted tests passed in 5 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 rule. Both `tsc --noEmit` checks passed before each commit.

- `src/app/features/chart-analysis/pages/chart-analysis-page/` · `chart-analysis-page.live.spec.ts` 30, `chart-analysis-page.route.spec.ts` 392, `chart-analysis-page.runs.spec.ts` 106.
- `src/app/features/chart-analysis/scripts/` · `live-bar.spec.ts` 27.
- `src/app/features/chart-analysis/workspace/modes/` · `focus-session.spec.ts` 3.

## Risk and handoff

Check sustained scroll-back with several indicators and one slow response. A history extension is still a full calculation through the current replay close. The integrator owns the combined build, component, mocked browser, visual, accessibility and performance checks.
