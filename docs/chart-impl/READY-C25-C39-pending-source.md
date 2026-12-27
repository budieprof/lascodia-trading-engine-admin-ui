# C25 and C39 · Refresh the first saved layout calculation

Review `e46a2dd4680e518df35ba6e0b1f55177388bbd72` on `origin/wip/feat/chart-readability`. The change uses `chart-readability`. Flag defaults and live order paths are unchanged.

An ordinary saved script remains eligible for notifications while its first calculation is in flight. Changed text supersedes that calculation. Identical text preserves it. A pending editor Update retains its explicit source.

## Regression evidence

At `bd092b21`, 8/347 checks failed in `chart-analysis-page.runs.spec.ts`. A push or reconnect after the detail response and before the first layout result could leave the old calculation on the chart.

**856/856 passed** across 3 files. Each file ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Component files also used `--config vitest.components.config.mts`. Both app and spec `tsc --noEmit` checks passed before commit.

| Spec | Runner | Passed |
| --- | --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | Unit | 446 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | Unit | 347 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-linked-charts.spec.ts` | Unit | 63 |

## Risks and handoff

Check reconnect during slow first calculations, including manual replacement and reader changes. The new path depends on the earlier notification fix.

The integrator owns the [combined checks](REPORT.md#turn-74-checks). The operator reviews and ships.
