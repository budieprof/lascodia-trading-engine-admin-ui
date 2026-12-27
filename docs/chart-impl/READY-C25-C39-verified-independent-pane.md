# C25 and C39 · Keep the latest saved text when a linked pane stops sharing

Review `47d8613439e253f84bf9798c20c900c2a316d57d` on `origin/wip/feat/chart-readability`. The change uses `chart-readability`. Flag defaults and live order paths are unchanged.

An attached pane now takes the verified saved revision while it waits for the matching main result. If a change of symbol or inputs, removal or a failed main run makes the pane independent, it uses that revision. A push that overlaps the first shared result follows only the original pane attachment.

## Regression evidence

At `5fdc4f1c`, `chart-analysis-page.runs.spec.ts` failed 7/561 cases. After a second or third save, a newly independent pane could calculate the first version.

**1082/1082 passed** across 4 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Both app and spec `tsc --noEmit` checks passed before commit.

| Spec | Runner | Passed |
| --- | --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | Unit | 447 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | Unit | 561 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-linked-charts.spec.ts` | Unit | 70 |
| `src/app/features/chart-analysis/workspace/chart-panels.spec.ts` | Unit | 4 |

## Risks and handoff

Verify that a pane changing inputs or symbol asks for its own run only when needed. A removed pane must never inherit a pending answer, even if it returns with the same id.

The integrator owns the [combined checks](REPORT.md#turn-76-checks). The operator reviews and ships.
