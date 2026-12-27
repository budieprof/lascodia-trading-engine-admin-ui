# C25 and C39 · Cancel pending Pine work when Return loses candle access

Review `cb32cec71370d28eec187d17cda8545667f6c8b5` on `origin/wip/feat/chart-readability` with `chart-readability` enabled. Flag defaults and live order paths are unchanged.

Return now determines whether the saved candles can be restored before retaining any outstanding Pine calculation. An organisation change or a candle licence refusal discards the snapshot, pending requests and retry timers together. An account list change under the same reader preserves a valid request.

At `6a0b3f95`, `keeps only an authorised Pine request on Focus reselection (%s)` failed 8/415 cases in `chart-analysis-page.route.spec.ts`. For both symbol and interval changes, a response was still subscribed or a busy request sent again after access to the saved candles was lost.

The eight affected cases now have empty candles, empty results, zero requests in flight and zero retries after ten simulated seconds. Four controls under the same reader retain the original bars and results and perform one already requested retry. All twelve use exactly the original three candle reads.

## Checks

**621/621** targeted tests passed in 7 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 rule. Both `tsc --noEmit` checks passed before each commit.

- `src/app/features/chart-analysis/pages/chart-analysis-page/` · `chart-analysis-page.editor.spec.ts` 10, `chart-analysis-page.live.spec.ts` 30, `chart-analysis-page.route.spec.ts` 415, `chart-analysis-page.runs.spec.ts` 123.
- `src/app/features/chart-analysis/scripts/` · `live-bar.spec.ts` 27, `warm-sessions.spec.ts` 13.
- `src/app/features/chart-analysis/workspace/modes/` · `focus-session.spec.ts` 3.

## Risk and handoff

This check covers the Focus restore decision. The account list can finish loading during a valid retry. Check the separate reader lifetime on linked panes and the main chart outside Focus. The integrator owns the combined build, component, mocked browser, visual, accessibility and performance checks.
