# C25 and C39 · 19 · Keep the newest saved text through restarts

Review `24fd0fd8e849e2d787ca0b4b2504dc0b8c70a337` on `origin/wip/feat/chart-readability`. The change uses `chart-readability`. Flag defaults and live order paths are unchanged.

Ordinary saved revisions and permission recovery use the same verified calculation. Settings changes during a read stay on the row. After verification the new inputs run with the confirmed source. A failure keeps its message and prevents quiet restarts of old text. A deliberate editor Update can still replace it. Matching linked panes withhold the superseded result.

## Regression evidence

At `9c8a8241`, `chart-analysis-page.runs.spec.ts` failed 15/508 cases. Settings, series and style changes could restart the old source. A quiet tick could clear the failure. Another 3/511 failed during development when a pane already shared the older result. The same spec then failed 2/513 because the warm session still resynced old text during and after a failed calculation.

**1108/1108 passed** across 5 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Both app and spec `tsc --noEmit` checks passed before commit.

| Spec | Runner | Passed |
| --- | --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.editor.spec.ts` | Unit | 47 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | Unit | 447 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | Unit | 513 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-linked-charts.spec.ts` | Unit | 70 |
| `src/app/features/chart-analysis/scripts/script-settings.spec.ts` | Unit | 31 |

## Risks and handoff

Review recovery and ordinary saves together. Test input changes before the read, during calculation and after refusal. Include a save echo, a third revision, a deliberate editor Update, a removed row and the flag-off path.

The integrator owns the [combined checks](REPORT.md#turn-76-checks). The operator reviews and ships.
