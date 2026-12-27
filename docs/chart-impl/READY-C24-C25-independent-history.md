# C24 and C25 · Extend available scripts independently

Review `657948eb04cab6ce886b8bad94178953e2c52ed5` on `origin/wip/feat/chart-readability` with `chart-readability` enabled. Flag defaults and live order paths are unchanged.

The scroll-back timer tracks which script keys need the loaded window, independently of display order. An unanswered update only defers its own extension. A key that fails its extension is not retried by another script's timer for the same window.

At `b44b0a4b`, `extends a first script while a separate input run waits (%s)` failed 6/122 in `chart-analysis-page.runs.spec.ts`. After a symbol or interval switch and a 1,700-bar prepend, an input update blocked an unrelated first script past 600 ms. The first correction also failed 1/123 in `extends a late first result even if another script refused the same history size` because the set of short scripts changed while the number of candles stayed the same.

Each switch now sends zero requests while the old candles are held, resumes both scripts on the selected series, then extends the available one once at 600 ms through 11:00 UTC. The other script keeps length 7 in diagnostics while length 14 is pending, then reaches 1,702 bars with length 14 at the same close. A refusal stays visible. A late first result reaches 2,100 bars after another script's refusal. Flag off still waits for both scripts.

## Checks

**593/593** targeted tests passed in 5 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 rule. Both `tsc --noEmit` checks passed before each commit.

- `src/app/features/chart-analysis/pages/chart-analysis-page/` · `chart-analysis-page.live.spec.ts` 30, `chart-analysis-page.route.spec.ts` 399, `chart-analysis-page.runs.spec.ts` 123.
- `src/app/features/chart-analysis/scripts/` · `live-bar.spec.ts` 27, `script-settings.spec.ts` 14.

## Risk and handoff

Independent scripts can finish in a different order. Verify simultaneous scroll-back and input changes at multiple replay speeds. An outstanding request can still keep its own wait timer active. The integrator owns the combined build, component, mocked browser, visual, accessibility and performance checks.
