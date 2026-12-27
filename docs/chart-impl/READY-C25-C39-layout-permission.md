# C25 and C39 · Pause a layout script when its first run lacks permission

Review `6146dff05b32f78f3860a0e75a351f079b57a80e` on `origin/wip/feat/chart-readability`. The change uses `chart-readability`. Flag defaults and live order paths are unchanged.

A script restored without its required grant now has a pending row tied to the original reader. The pause strip names the permission. The first permitted run keeps the layout inputs and visibility. Other eligible scripts can run immediately.

## Regression evidence

At `6032a647`, `chart-analysis-page.runs.spec.ts` failed 7/226. The chart displayed a transient error and never scheduled the script on regrant. The passing cases cover a saved script, an engine strategy, an editor copy, removal, a different reader, candle recovery before Pine access and a grant arriving before the first permission check. There are zero requests for the denied script, one on a valid regrant and zero after removal or a reader change.

**743/743 passed** across 4 files. Each file ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Both app and spec `tsc --noEmit` checks passed before commit.

| Spec | Runner | Passed |
| --- | --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.editor.spec.ts` | Unit | 46 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | Unit | 446 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | Unit | 226 |
| `src/app/features/chart-analysis/workspace/workspace-state.spec.ts` | Unit | 25 |

## Risks and handoff

This change covers the layout’s first run. An explicit Update held during a candle outage still uses the existing replacement and rejection handling. Check a hard reload, two separate grant changes and the pause strip together with the mocked engine.

The integrator owns the [combined checks](REPORT.md#turn-72-checks). The operator reviews and ships.
