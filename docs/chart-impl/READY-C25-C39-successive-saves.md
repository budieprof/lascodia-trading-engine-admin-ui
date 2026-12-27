# C25 and C39 · 17 · Follow successive saved revisions without reviving removed rows

Review `84ec9883be61d0d2af5de4ca812f3c6b1c7616fa` on `origin/wip/feat/chart-readability`. This change uses `chart-readability`. Flag defaults and live order paths are unchanged.

The detail lookup recognizes a preceding saved calculation that lands while it waits. A duplicate notification leaves that calculation alone. Reverting to older text can supersede it. Linked additions and restored rows carry an in-memory attachment identity so current inputs can change while removal and re-addition still invalidate a read. Editor replacements and older replies remain excluded.

## Regression evidence

At `c4110b39`, `chart-analysis-page.runs.spec.ts` failed 6/427 cases with the original viewer retained across calculations. The lost third revision, repeated echo, missed revert, two input changes and re-addition are covered. Both orders of the responses now keep the newest applicable revision.

**574/574 passed** across 5 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Component specs also used `--config vitest.components.config.mts`. Both app and spec `tsc --noEmit` checks passed before commit.

| Spec | Runner | Passed |
| --- | --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.editor.spec.ts` | Unit | 47 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | Unit | 427 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-linked-charts.spec.ts` | Unit | 70 |
| `src/app/features/chart-analysis/workspace/chart-panels.spec.ts` | Unit | 4 |
| `src/app/features/chart-analysis/workspace/workspace-state.spec.ts` | Unit | 26 |

## Risks and handoff

The attachment identity is session-only and omitted from workspace records. Check two quick saves, changed inputs and removal during a slow read in the combined mocked journey.

The integrator owns the [combined checks](REPORT.md#turn-75-checks). The operator reviews and ships.
