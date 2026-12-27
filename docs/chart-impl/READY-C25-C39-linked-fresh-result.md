# C25 and C39 · Share a linked result only after the new grant is verified

Review `ca14cb9eded7414219d754ae5526036d799e440e` on `origin/wip/feat/chart-readability`. The change uses `chart-readability`. Flag defaults and live order paths are unchanged.

While a saved script recovers, the linked view withholds the old text, inputs and plot. Matching panes wait for the main chart’s new result and adopt its saved source. Removal or different inputs allow an independent run. Two panes created from the same catalogue item keep separate pauses.

## Regression evidence

At `6282a5e8`, 7/369 checks failed in `chart-analysis-page.runs.spec.ts`. The linked view exposed pre-grant data and could recalculate the same script twice. A further test failed 1/70 in `chart-linked-charts.spec.ts` before isolating the two panes’ pauses.

**890/890 passed** across 4 files. Each file ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Component files also used `--config vitest.components.config.mts`. Both app and spec `tsc --noEmit` checks passed before commit.

| Spec | Runner | Passed |
| --- | --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | Unit | 447 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | Unit | 369 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-linked-charts.spec.ts` | Unit | 70 |
| `src/app/features/chart-analysis/workspace/chart-panels.spec.ts` | Unit | 4 |

## Risks and handoff

The sharing check uses the completed result identity and the existing reader, series, source and input checks. Exercise pane changes during a slow calculation, including a failed main read, in the combined mocked journeys.

The integrator owns the [combined checks](REPORT.md#turn-74-checks). The operator reviews and ships.
