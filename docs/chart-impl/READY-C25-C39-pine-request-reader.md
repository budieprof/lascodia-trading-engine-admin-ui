# C25 and C39 · Bind full Pine runs to the original reader

Review `1628047dd9d8f6da2a23ecab7b9666c1f9b63e9b` on `origin/wip/feat/chart-readability` with `chart-readability` enabled. Flag defaults and live order paths are unchanged.

A full Pine calculation now captures the reader before sending and checks it at each retry and response, including errors. A stale response releases the scheduler ticket and pending chip. The caller receives a generic access message instead of another reader’s result or diagnostics.

At `cd5d5820`, `keeps the original reader through a full Pine request and retry (%s)` in `chart-analysis-page.runs.spec.ts` failed 8/133 cases. A changed person, organisation or permission could receive a late result, a private error or a second request after a busy reply. A run without a reader also reached the service.

The eight refused cases now leave zero results, failed or pending chips, spinners and retries after ten simulated seconds. Starting without a reader makes zero calls. Both controls perform the one requested retry. The legacy result stays untagged.

## Checks

**245/245** targeted tests passed in 5 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 rule. Both `tsc --noEmit` checks passed before each commit.

- `src/app/features/chart-analysis/pages/chart-analysis-page/` · `chart-analysis-page.editor.spec.ts` 10, `chart-analysis-page.live.spec.ts` 30, `chart-analysis-page.runs.spec.ts` 133, `chart-linked-charts.spec.ts` 45.
- `src/app/features/chart-analysis/scripts/` · `live-bar.spec.ts` 27.

## Risk and handoff

This guard checks the signed-in reader at delivery. The page also needs to cancel work on a denial that is lifted before a reply arrives. The integrator owns the combined build, component, mocked browser, visual, accessibility and performance checks.
