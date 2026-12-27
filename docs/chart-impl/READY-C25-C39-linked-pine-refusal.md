# C25 and C39 · Share a candle refusal across matching charts

Review `37d058334815e88e7783af52f54fcf03681ca800` on `origin/wip/feat/chart-readability` with `chart-readability` enabled. Flag defaults and live order paths are unchanged.

A main candle refusal clears linked results for the same symbol before they can start a new calculation. A refusal from a split panel or comparison withdraws that symbol’s main-chart Pine work. A refusal matching the chart held in Focus invalidates the return snapshot. A secondary refusal uses the feed’s existing symbol invalidation without resetting other instruments.

At `ad882aef`, with the existing secondary refusal callbacks extracted intact, `isolates linked Pine calculations on a candle refusal from %s` in `chart-linked-charts.spec.ts` failed 4/51 cases. The main, panel and comparison paths left another matching chart active. A saved Focus snapshot also remained available.

The six cases now retire the matching requests and ignore a late result while an unrelated USDJPY panel still publishes its answer. A network failure and a different main symbol preserve valid work. Two requested panel calculations remain two in every case.

## Checks

**662/662** targeted tests passed in 6 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 rule. Both `tsc --noEmit` checks passed before each commit.

- `src/app/features/chart-analysis/compare/` · `split-panel-recovery.spec.ts` 24.
- `src/app/features/chart-analysis/pages/chart-analysis-page/` · `chart-analysis-page.compare.spec.ts` 20, `chart-analysis-page.route.spec.ts` 431, `chart-analysis-page.runs.spec.ts` 133, `chart-linked-charts.spec.ts` 51, `secondary-candle-reader.spec.ts` 3.

## Risk and handoff

A secondary refusal carries the instrument and shows a generic access warning on the main chart. The original pane retains its own denial details. Verify retry and Return with the same instrument on multiple intervals. The integrator owns the combined build, component, mocked browser, visual, accessibility and performance checks.
