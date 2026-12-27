# C25 and C39 · Keep the saved revision when linked inputs diverge

Review `a7b2d97e768c09747c6b2f5d677a538db42e4633` on `origin/wip/feat/chart-readability`. The change uses `chart-readability`. Flag defaults and live order paths are unchanged.

A linked pane returning from Focus shares the main source lookup even if its inputs change before the answer or during calculation. Each input set calculates separately. The shared source stays with the original viewer grant and pane attachment. An interrupted candle load discards it.

## Regression evidence

At `51e1e42c`, `chart-analysis-page.runs.spec.ts` failed 6/728 cases. The pane requested the source again and its independent calculation waited. Four further failures out of 732 during development showed that reusing the item object after removal could transfer a lookup to the new attachment.

Test names include `uses the verified Focus revision if a matching pane changes inputs`, `does not hand a Focus read to a new attachment reusing the panel item`.

**1280/1280 passed** across 4 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Both app and spec `tsc --noEmit` checks passed before commit.

| Spec | Runner | Passed |
| --- | --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | Unit | 447 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | Unit | 732 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-linked-charts.spec.ts` | Unit | 70 |
| `src/app/features/chart-analysis/scripts/script-settings.spec.ts` | Unit | 31 |

## Risks and handoff

Check different inputs during lookup, after a failure and across a second push or candle outage. Re-add the same id and item under a new attachment and verify its independent lookup.

The integrator owns the [combined checks](REPORT.md#turn-78-checks). The operator reviews and ships.
