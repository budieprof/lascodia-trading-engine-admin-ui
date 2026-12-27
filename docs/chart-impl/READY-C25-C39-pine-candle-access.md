# C25 and C39 · Suspend main chart Pine work on lost candle access

Review `ad882aef38d010e12006f1e72139103c2612747f` on `origin/wip/feat/chart-readability` with `chart-readability` enabled. Flag defaults and live order paths are unchanged.

A change of reader or refusal of a candle read now retires active runs, warm frame reads, retries and diagnostics locally. The page keeps the layout definitions, inputs and display settings. A successful nonempty candle load for the original reader can run those definitions again. A layout chosen during the refusal replaces the suspended definitions.

At `1628047d`, `isolates main Pine work across a candle history read (%s)` in `chart-analysis-page.route.spec.ts` failed 7/430 cases. Subscriptions and results survived, a busy retry ran after refusal and the 600 ms history timer could still fire. The first correction also failed 1/431 when a replacement layout stayed stopped on successful reload.

After the fix there are zero active results, active requests, warm reads or sessions at refusal. Ten simulated seconds add zero Pine, candle or cleanup calls. A new reader gets zero reruns from the previous layout. A returning reader gets one fresh calculation with length 14 and precision 3, or the replacement script with length 25. An ordinary transport error and an account list refresh leave valid work intact.

Review together with [the held plot correction](READY-C25-C39-held-pine-plots.md). For the original reader, a refusal limited to older history keeps the already rendered plots on the current chart.

## Checks

**644/644** targeted tests passed in 7 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 rule. Both `tsc --noEmit` checks passed before each commit.

- `src/app/features/chart-analysis/pages/chart-analysis-page/` · `chart-analysis-page.editor.spec.ts` 10, `chart-analysis-page.live.spec.ts` 30, `chart-analysis-page.route.spec.ts` 431, `chart-analysis-page.runs.spec.ts` 133, `secondary-candle-reader.spec.ts` 3.
- `src/app/features/chart-analysis/scripts/` · `warm-sessions.spec.ts` 13.
- `src/app/features/chart-analysis/workspace/` · `workspace-state.spec.ts` 24.

## Risk and handoff

A suspended layout keeps its script definitions in memory. Session cleanup can wait for a subsequent full run or disposal. Check a fresh layout load after a reader change and a denied scroll-back on a linked chart. The integrator owns the combined build, component, mocked browser, visual, accessibility and performance checks.
