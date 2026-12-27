# C25 and C39 · Keep a successful editor copy through a same-key Update

Review `c6636fd2f74a3fbd5eeecd56abe8287322058cd5` on `origin/wip/feat/chart-readability`. The change uses `chart-readability`. Flag defaults and live order paths are unchanged.

An editor copy can reuse its key on Update. Its last successful definition stays available while the proposal is pending. A rejected edit restores the original. A candle interruption keeps the pending edit with that fallback, and Undo uses only the confirmed definition.

## Regression evidence

At `3cf08555`, `chart-analysis-page.runs.spec.ts` failed 8/879 cases. An early Update was lost or a rejected one left no result. Undo could restore an unaccepted proposal. The operator added the turn 78 review in `e1884e9f` during verification.

Test names include `keeps the last successful editor copy until its next Update succeeds`.

**1399/1399 passed** across 4 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Both app and spec `tsc --noEmit` checks passed before commit.

| Spec | Runner | Passed |
| --- | --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.editor.spec.ts` | Unit | 47 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | Unit | 447 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | Unit | 879 |
| `src/app/features/chart-analysis/workspace/workspace-state.spec.ts` | Unit | 26 |

## Risks and handoff

Exercise a refused edit, loss of the viewer, an interrupted candle load, a further Update, Undo and removal. The active definition and layout must agree after the result.

The integrator owns the [combined checks](REPORT.md#turn-79-checks). The operator reviews and ships.
