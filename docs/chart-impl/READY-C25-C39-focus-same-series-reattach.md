# C25 and C39 · 26 · Keep a save with the new same-series attachment

Review `a9aea70f097740df28d6b1fdb1d9297c18db8470` on `origin/wip/feat/chart-readability`. The change uses `chart-readability`. Flag defaults and live order paths are unchanged.

A new notification inside Focus starts a fresh save record for the re-added main row. The former attachment cannot pause the new script, even with the same item object. A lookup for the former attachment can still serve its original linked pane.

## Regression evidence

At `c6636fd2`, `chart-analysis-page.runs.spec.ts` failed 14/897 cases. A save announced after reattachment could leave the main chart paused. A failed read could leave its linked pane waiting.

Test names include `follows only the new attachment saved inside same-series Focus`.

**1414/1414 passed** across 3 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Both app and spec `tsc --noEmit` checks passed before commit.

| Spec | Runner | Passed |
| --- | --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | Unit | 447 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | Unit | 897 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-linked-charts.spec.ts` | Unit | 70 |

## Risks and handoff

Remove and re-add a script before Return on the same series. Cover a shared pane, a late answer from before removal, a reconnect and a failed lookup. Check one detail read for the new save and no lingering pause.

The integrator owns the [combined checks](REPORT.md#turn-79-checks). The operator reviews and ships.
