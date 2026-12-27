# C25 and C39 · Keep Pine retries on the restored series

Review `fbae73a56cc9add909ff3286ed613f00a8d529b4` on `origin/wip/feat/chart-readability` with `chart-readability` enabled. Flag defaults and live order paths are unchanged.

The script engine now records the symbol and interval of each pending calculation. When Return beats the series change effect, the engine drops work for the temporary series, including first runs without plots. Existing requests for the restored chart can still finish under a valid reader.

At `cb32cec7`, `keeps only an authorised Pine request on Focus reselection (%s)` failed 6/421 cases in `chart-analysis-page.route.spec.ts`. The temporary request remained subscribed or the old series was sent again after a busy response. An initial run could leave a pending chip.

With the fix, the six temporary cases retain the saved candles and results, clear all pending and waiting entries and send zero retries in ten simulated seconds. There are three candle reads per case. Four same-reader controls retain exactly one already requested retry on the saved symbol and interval. Eight access-loss controls keep zero pending work and zero results.

## Checks

**627/627** targeted tests passed in 7 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 rule. Both `tsc --noEmit` checks passed before each commit.

- `src/app/features/chart-analysis/pages/chart-analysis-page/` · `chart-analysis-page.editor.spec.ts` 10, `chart-analysis-page.live.spec.ts` 30, `chart-analysis-page.route.spec.ts` 421, `chart-analysis-page.runs.spec.ts` 123.
- `src/app/features/chart-analysis/scripts/` · `live-bar.spec.ts` 27, `warm-sessions.spec.ts` 13.
- `src/app/features/chart-analysis/workspace/modes/` · `focus-session.spec.ts` 3.

## Risk and handoff

This change covers Return before the effect that normally switches the scripts. Include a quick symbol change and a busy first run in the integration pass. The integrator owns the combined build, component, mocked browser, visual, accessibility and performance checks.
