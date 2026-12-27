# C25 and C39 · 24 · Keep a result verified before the symbol switch

Review `66d24f7462c67e83e659ff9af029d2511ec80041` on `origin/wip/feat/chart-readability`. The change uses `chart-readability`. Flag defaults and live order paths are unchanged.

When a save has landed on the original series before Focus leaves it, Return keeps the captured result if the verified source and grant still match. A linked pane may use that result immediately. A newer unread save, a different source, a withheld result or a change of permission still needs recovery.

## Regression evidence

At `1e028dfd`, `chart-analysis-page.runs.spec.ts` failed 4/802 cases. Both a changed save and an echo on the original series were labelled as earlier versions and ran a second time. The tests drive the candle session’s capture callback before leaving that series.

Test names include `keeps the latest verified result captured before leaving the Focus series`.

**1324/1324 passed** across 4 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Both app and spec `tsc --noEmit` checks passed before commit.

| Spec | Runner | Passed |
| --- | --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | Unit | 447 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | Unit | 802 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.strategy.spec.ts` | Unit | 5 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-linked-charts.spec.ts` | Unit | 70 |

## Risks and handoff

Compare the result identities and labels on the main and linked charts. Revoke and restore permission and confirm one fresh read. Deliver another save just before Return and verify that the original result stays labelled until the newer calculation succeeds.

The integrator owns the [combined checks](REPORT.md#turn-78-checks). The operator reviews and ships.
