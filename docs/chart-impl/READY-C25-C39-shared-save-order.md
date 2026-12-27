# C25 and C39 · Follow the main calculation across a later saved revision

Review `da149c720a351ae8112d043d75b5ce50ac05c16e` on `origin/wip/feat/chart-readability`. This change uses `chart-readability`. Flag defaults and live order paths are unchanged.

After a successful shared calculation, the linked row remembers that it follows the main result. When a saved revision arrives, the same reader, series, inputs and script identity are checked again. An eligible pane takes the updated source when the main result lands. Changing series allows independent recovery.

## Regression evidence

At `5e6f750d`, `chart-analysis-page.runs.spec.ts` failed 2/400 cases. A push just before the first result landed repeated the old calculation. One just after landing duplicated the new calculation.

**474/474 passed** across 3 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Component specs also used `--config vitest.components.config.mts`. Both app and spec `tsc --noEmit` checks passed before commit.

| Spec | Runner | Passed |
| --- | --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | Unit | 400 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-linked-charts.spec.ts` | Unit | 70 |
| `src/app/features/chart-analysis/workspace/chart-panels.spec.ts` | Unit | 4 |

## Risks and handoff

Verify a push on both sides of a slow calculation. Check that changing the linked symbol releases the pane independently and a later reply cannot replace the selected source.

The integrator owns the [combined checks](REPORT.md#turn-75-checks). The operator reviews and ships.
