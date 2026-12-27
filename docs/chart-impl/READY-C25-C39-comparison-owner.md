# C25 and C39 · Isolate revision lists and comparisons between script readers

Review `9d4dd101b960ceca9c2860c6e3f1dc1767f33b73` on `origin/wip/feat/chart-readability`. The change uses `chart-readability`. Flag defaults and live order paths are unchanged.

The comparison pane clears the previous list, choices, detail cache and error as soon as its reader changes. A late list cannot trigger a detail GET using the new reader. The new script can reuse the same version number. Stable readers retain their comparison through live reruns.

## Regression evidence

At `8bff19d7`, `revision-compare-pane.component.spec.ts` failed 5 of 12 cases. A delayed list issued a lookup against the next reader. A refused list, cached source, delayed detail and refused detail survived until render. The passing checks cover the gap between setting the new input and running change detection.

**51/51 passed** across 3 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Component files also used `--config vitest.components.config.mts`. Both app and spec `tsc --noEmit` checks passed before commit.

| Spec | Runner | Passed |
| --- | --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.editor.spec.ts` | Unit | 25 |
| `src/app/features/chart-analysis/scripts/diagnostics/revision-compare-pane.component.spec.ts` | jsdom component | 12 |
| `src/app/features/chart-analysis/scripts/diagnostics/revision-compare.spec.ts` | Unit | 14 |

## Risks and handoff

Check keyboard selection and a slow mocked history response when two scripts share a version id. The comparison pane remains read-only and makes no run or restore request.

The [14:35 operator review](OPERATOR.md) requires correcting Pine permissions before `10b175fe` ships. The integrator owns the remaining [combined checks](REPORT.md#turn-71-checks). The operator reviews and ships.
