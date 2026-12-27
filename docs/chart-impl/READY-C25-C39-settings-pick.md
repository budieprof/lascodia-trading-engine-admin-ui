# C25 and C39 · Keep a picked chart point with the original Settings dialog

Review `ce9582dbee6cb43332b55872154f82965fc04003` on `origin/wip/feat/chart-readability`. The change uses `chart-readability`. Flag defaults and live order paths are unchanged.

Each Settings opening owns its input pick. Closing the dialog releases its pending click without cancelling a different tool’s pick. A click or Escape from an older request cannot complete a new one. The selected symbol and interval must match the loaded and rendered series. A live rerun of the same item keeps the dialog and delivers the original price or UTC millisecond value.

## Regression evidence

At `9d4dd101`, `chart-analysis-page.editor.spec.ts` failed 11 of 39 cases, `script-settings-dialog.component.spec.ts` failed 1 of 23 and `chart-host.component.spec.ts` failed 2 of 12. Three more page cases failed out of 42 with the first fix while the old bars remained visible during a symbol or interval change. The final 43 page cases also check a host displaying different candles.

**146/146 passed** across 5 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Component files also used `--config vitest.components.config.mts`. Both app and spec `tsc --noEmit` checks passed before commit.

| Spec | Runner | Passed |
| --- | --- | ---: |
| `src/app/features/chart-analysis/chart/chart-host.component.spec.ts` | jsdom component | 12 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.editor.spec.ts` | Unit | 43 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-page-sections.spec.ts` | Unit | 40 |
| `src/app/features/chart-analysis/scripts/script-settings-dialog.component.spec.ts` | jsdom component | 23 |
| `src/app/features/chart-analysis/scripts/script-settings.spec.ts` | Unit | 28 |

## Risks and handoff

Check the real template, focus, Escape and consecutive confirm inputs in the combined mocked run. An outdated series cancels the pick. The user can pick again once the selected candles are visible. The flag-off path keeps the original picker handoff.

The [14:35 operator review](OPERATOR.md) requires correcting Pine permissions before `10b175fe` ships. The integrator owns the remaining [combined checks](REPORT.md#turn-71-checks). The operator reviews and ships.
