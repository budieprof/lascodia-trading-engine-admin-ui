# C25 and C39 · 23 · Retain the replacement in the chart and layout

Review `1e028dfde28d2577a58349e5a99bcc04d5dccdfd` on `origin/wip/feat/chart-readability`. The change uses `chart-readability`. Flag defaults and live order paths are unchanged.

A successful strategy replacement or editor Update takes the held script’s place. The layout holds the chosen source and inputs immediately. The normal series watcher calculates that definition after the original candles and replay head return. No result from the temporary symbol is shown on the original series. An explicit removal stays removed.

## Regression evidence

At `3d25a0d8`, `chart-analysis-page.runs.spec.ts` failed 3/790 cases. A strategy replacement, an editor Update and two successive replacements all left the chart and its layout empty after switching symbols. The existing editor regression then caught a calculation started inside Return. Its assertion remains unchanged.

Test names include `retains the chosen script and its layout after Focus`, `checks the held attachment and grant on Return`.

**1315/1315 passed** across 5 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Both app and spec `tsc --noEmit` checks passed before commit.

| Spec | Runner | Passed |
| --- | --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.editor.spec.ts` | Unit | 47 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | Unit | 447 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | Unit | 790 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.strategy.spec.ts` | Unit | 5 |
| `src/app/features/chart-analysis/workspace/workspace-state.spec.ts` | Unit | 26 |

## Risks and handoff

Compare the displayed and saved definitions before and after reload for a successful edit, failed edit, repeated replacement, removal and Undo. Check the same series and a switch. Verify that the replacement runs on the restored series through the series watcher.

The integrator owns the [combined checks](REPORT.md#turn-78-checks). The operator reviews and ships.
