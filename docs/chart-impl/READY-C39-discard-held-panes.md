# Release detached symbols after a layout change

Review `fda1f8c77a9615e047e7c99e0dcee7bfe0deb218` on `origin/wip/feat/chart-readability`. The change uses `chart-readability`. Flag defaults and live order paths are unchanged.

Layout replacement clears the detached split and comparison data, including their symbol subscriptions. An obsolete return callback cannot overwrite a newer session. Recovery drops a read with no remaining owner and keeps the active series.

## Regression evidence

At `f4c9311b`, `chart-secondary-recovery.spec.ts` failed 4/86 cases. GBPUSD stayed subscribed after the layout changed to USDJPY, the retired recovery request stayed live and an old callback could replace a newer pane.

Test filters include `releases detached symbols and recovery when a layout replaces Focus`.

**1567/1567 passed** across 4 targeted files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Both app and spec `tsc --noEmit` checks passed before commit.

| Spec | Passed |
| --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | 447 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | 1031 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-secondary-recovery.spec.ts` | 86 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/secondary-candle-reader.spec.ts` | 3 |

## Risks and handoff

Switch layouts while split and comparison views share a recovery read. Check live subscriptions and the old callback across another Focus, a reader change and a reused pane id. The combined sustained run is still required.

The integrator owns the [combined checks](REPORT.md#turn-80-checks). The operator reviews and ships.
