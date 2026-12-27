# C24 and C25 · Keep a single calculation across a replay plot

Review `905e551affbefbda99fe316175ce414e24f93f47` on `origin/wip/feat/chart-readability` with `chart-readability` enabled. Flag defaults and live order paths are unchanged.

After a Pine input change fails, Settings intentionally retains the requested overrides while diagnostics identify the previous successful result. If those inputs differ at the next step, the chart now retries the full calculation through the closed replay head. Equal overrides, including separate objects with equal values, can still step.

At `9d096a9f`, `keeps a single set of inputs across the replay plot after an input failure (%s)` in `chart-analysis-page.runs.spec.ts` failed 3/99 tests. A length change appended two 14s to ten 1s, a reset kept obsolete overrides, and a second failure advanced the old result. The tests apply changes through ScriptSettings with a simulated runtime failure.

After the fix all three cases send one full request through 12:00 UTC with the requested overrides and zero session calls. The successful plot has twelve values from one calculation. A second failure keeps the original ten bars, inputs, head and error. The equal-input and flag-off controls each take one step.

## Checks

**159/159** targeted tests passed in 5 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 rule. Both `tsc --noEmit` checks passed before each commit. Paths start at `src/app/features/chart-analysis/`.

- `pages/chart-analysis-page/` · `chart-analysis-page.live.spec.ts` 30, `chart-analysis-page.runs.spec.ts` 99.
- `replay/` · `replay-script-sessions.spec.ts` 7.
- `scripts/` · `realtime-truth.spec.ts` 9, `script-settings.spec.ts` 14.

## Risk and handoff

An outstanding input mismatch can cost a full run per advance until it succeeds. Verify the plot, diagnostic inputs and failure chip in the mocked browser gate. The integrator owns combined builds, components, mocked browser checks, visuals, accessibility and performance.
