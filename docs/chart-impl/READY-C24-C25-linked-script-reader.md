# C24 and C25 · Keep linked Pine definitions with their reader

Review `4e891cc17f3516c7f57b6512e9f916ce9b74a2fd` on `origin/wip/feat/chart-readability` with `chart-readability` enabled. Flag defaults and live order paths are unchanged.

A linked pane now records who added or restored a script in memory. A candle retry by another reader cannot run that definition, refresh its saved source, or display its own or a matching main-chart result. The other reader sees a paused row without the previous script name, source, inputs or diagnostics. Returning to the original reader keeps the original definition available. The owner tag stays outside the workspace format.

At `897ef802`, `keeps a linked script with its reader through a manual candle retry (%s)` in `chart-linked-charts.spec.ts` failed 4/57 cases. The reply guard rejected the old error but the next retry used the old definition and could show a shared plot. `tracks the reader of a restored linked script only with readability %s` in `chart-analysis-page.split.spec.ts` failed 1/12 cases because the previous row remained visible.

All four cross-reader retries stop at one original request with zero shared results. The old definition retains `plot(low)` and length 27, and a newly added script can run for its own reader. Returning to the original reader and the flag-off control each accept the next result. Restored rows show their original inputs to their owner.

## Checks

**311/311** targeted tests passed in 7 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 rule. Both `tsc --noEmit` checks passed before each commit.

- `src/app/features/chart-analysis/compare/` · `split-panel-recovery.spec.ts` 24.
- `src/app/features/chart-analysis/pages/chart-analysis-page/` · `chart-analysis-page.compare.spec.ts` 20, `chart-analysis-page.runs.spec.ts` 170, `chart-analysis-page.split.spec.ts` 12, `chart-linked-charts.spec.ts` 57.
- `src/app/features/chart-analysis/workspace/` · `chart-panels.spec.ts` 4, `workspace-state.spec.ts` 24.

## Risk and handoff

The full layout and script catalog are separate from the linked row projection. The 12:58 item 1 test for saving and caching across readers remains outstanding. Verify the paused row on a temporary identity change and a restored split layout. The integrator owns the combined build, component, mocked browser, visual, accessibility and performance checks.
