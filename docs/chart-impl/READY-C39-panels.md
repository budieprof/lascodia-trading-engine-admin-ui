# C39 · Split panels, comparisons and account startup

Candidate `70c8791956d0681b315b005a6d62e04ff99d8d0e` is on `origin/wip/feat/chart-readability`. The operator controls `chart-readability`. Flag defaults, trading actions and Pine output are unchanged.

## Changes

- `676685cb` and `5751c4d5` bind reads and scroll completion to the originating panel, request and chart host. Switching from A to B and back to A retires the first request. Returning from Focus restores confirmed prices. An interrupted first load offers Retry. A refusal removes that instrument's values, including from held state.
- `57383c5f` rechecks comparisons before publishing a group, follows an advancing history target and reports a refusal on the affected comparison. `cd138e03` keeps each venue's calendar, early close, tick and wick order in split, comparison and replay views.
- Review these together with `de1728aa` and `3f1c4f03`. The account list filling at startup preserves loaded and pending secondary candle reads. A new person or organisation invalidates the previous reader. Private trading data still clears on an account switch.
- The five accepted integrator patches are included. `e8eae7fe` supplies secondary argument and toolbar types. `6e215cf1` connects the new split restore callback in the integrator's Focus tests.

## Evidence

**270/270 targeted unit tests passed** in 17 files on `70c87919`. Both app and spec type checks passed. [REPORT.md](REPORT.md#turn-45-checks) lists the single-file command, full paths and combined checks.

`compare-series.spec.ts` 6, `split-panel-recovery.spec.ts` 22, `candle-reader.spec.ts` 18, `live-tick.spec.ts` 7, `live-tick.wick.spec.ts` 7, `session-calendar.spec.ts` 20, `inspector-link-guard.spec.ts` 7, `panels.spec.ts` 31, `chart-analysis-page.compare.spec.ts` 18, `chart-analysis-page.history.spec.ts` 4, `chart-analysis-page.route.spec.ts` 31, `chart-analysis-page.split.spec.ts` 10, `chart-linked-charts.spec.ts` 23, `chart-toolbar-focus.directive.spec.ts` 9, `secondary-candle-reader.spec.ts` 3, `trade-layers-loader.spec.ts` 33, `information-cut.spec.ts` 21.

The shared startup fixture went from 1/3 to 2/3 with the panel changes and 3/3 with the shared reader. Six reads supplied three ready panels, two comparison prices and all six +20% tiles. Focus kept the loaded prices. Returning to a chart with known trading hours sent zero additional session requests. A pending lookup restarted once. See [reader changes](REPORT.md#accepted-reader-changes) and [panel regressions](REPORT.md#secondary-charts-and-account-startup).

## Risks and remaining gates

A new reader can require fresh reads. An interrupted initial panel can need an explicit Retry. Inspect the refusal message, host boundaries, mixed calendars, account hydration and retained private rows in the integrator's isolated browser and component runs. The inspector listener fix still needs the four original component checks. Linked Pine run ownership is a separate follow-up. No build, browser, component, visual or performance gate ran here.
