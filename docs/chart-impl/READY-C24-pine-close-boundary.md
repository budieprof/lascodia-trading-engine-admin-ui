# C24 · Check the final Pine candle before showing a replay report

Review `6f5a861e20f89ec3d354364938ccb182caf977f1` on `origin/wip/feat/chart-readability` with `chart-readability` on. Flag defaults and live order paths are unchanged.

Review together with `199352bb` and `3844202a`. While replay is active, reports must belong to the held series and the final Pine candle must have closed by the clock. The main chart and linked panes resolve its close from the matching chart or the stored interval. An unknown session close withholds the result. A tick at 10:20:00.000 cannot admit a close at 10:20:00.001. No Pine output is edited.

- `chart-analysis-page.route.spec.ts` · `keeps the %sm Tester cutoff while %sm candles load or fail` · 2/347 failed before the fix. Both replacement reports were admitted during loading and after HTTP 500. At 10:20, the Tester now suspends the foreign report and its trades and equity even when stamped at the opening. The held report remains eligible in each direction.
- `replay/cut/chart-projections.spec.ts` · `requires the last Pine candle to have closed at the tick clock, including session ends` · 1/9 failed before the fix. A later, missing or non-finite close now withholds the run. A close exactly at the clock qualifies. The original report millisecond tests also supply the final close.
- `chart-analysis-page.runs.spec.ts` · `sends no strategy requests for a %sm to %sm switch while older candles are held` · The request guard from `199352bb` already passed. No request during a ten-second wait. The accepted interval ran once to 10:00 for the longer interval and 09:15 for the shorter interval.

## Evidence

**478/478** targeted tests passed in 8 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 rule. Both `tsc --noEmit` checks passed before the commit. Paths start at `src/app/features/chart-analysis/`.

- `pages/chart-analysis-page/` · `chart-analysis-page.editor.spec.ts` 10, `chart-analysis-page.route.spec.ts` 347, `chart-analysis-page.runs.spec.ts` 54, `chart-analysis-page.strategy.spec.ts` 5.
- `replay/cut/` · `chart-projections.spec.ts` 9, `information-cut.spec.ts` 21.
- `scripts/` · `live-bar.spec.ts` 27, `script-status.spec.ts` 5.

## Risk and handoff

Runs with an unprovable session close are unavailable until matching bars arrive. Check Tester rows, equity, editor and linked plots with the combined fixture and verify the request end times. The integrator owns combined builds, components, mocked browser checks, visual comparisons, axe and performance.
