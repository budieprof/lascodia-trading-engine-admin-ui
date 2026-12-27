# C25 and C39 · Carry strategy properties through saved-script recovery

Review `5fdc4f1cb5d688b9db28bf55b5392c697eefbaa7` on `origin/wip/feat/chart-readability`. The change uses `chart-readability`. Flag defaults and live order paths are unchanged.

The Strategy Tester now reports a property edit to the page before replacing the row. Its pending read, pause, failure and verified calculation follow that edit. A deliberate editor replacement and a new attachment remain separate. The flag-off host keeps its original behavior.

## Regression evidence

At `76913a6e`, `chart-analysis-page.runs.spec.ts` failed 8/553 cases. Changing strategy properties detached the saved-source check and could restart older text. An additional 1/554 failed during development when the first read returned identical text and a later save arrived after the edited result.

**1149/1149 passed** across 5 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Both app and spec `tsc --noEmit` checks passed before commit.

| Spec | Runner | Passed |
| --- | --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.editor.spec.ts` | Unit | 47 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | Unit | 447 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | Unit | 554 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-linked-charts.spec.ts` | Unit | 70 |
| `src/app/features/chart-analysis/scripts/script-settings.spec.ts` | Unit | 31 |

## Risks and handoff

Review a property change and a reset before the saved detail arrives, after refusal and while the first calculation is running. Check a later push, removal and editor Update. These are Pine Strategy Tester settings. The order ticket is unchanged.

The integrator owns the [combined checks](REPORT.md#turn-76-checks). The operator reviews and ships.
