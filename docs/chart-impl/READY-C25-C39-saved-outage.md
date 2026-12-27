# C25 and C39 · Remember missed saves during candle outages

Review `aaa5e465135c7a9c36a14924d61fdfa1402c6d7e` on `origin/wip/feat/chart-readability`. The change uses `chart-readability`. Flag defaults and live order paths are unchanged.

A save notification marks only the suspended definition that still belongs to the same reader. Reconnecting marks all its saved scripts. An interrupted detail read also marks its original attachment. The next accepted candles release one fresh lookup, including after repeated events. An editor copy still runs its own text.

## Regression evidence

At `07bee0e1`, `chart-analysis-page.runs.spec.ts` failed 7/576 cases. A push or reconnect during an outage, or an interrupted lookup, could run the layout’s stale text. During development 14/447 route tests caught an unnecessary scan of pending rows without an outstanding read.

Test names include `remembers saved changes across a candle outage`.

**1049/1049 passed** across 3 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Component specs also used `--config vitest.components.config.mts`. Both app and spec `tsc --noEmit` checks passed before commit.

| Spec | Runner | Passed |
| --- | --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | Unit | 447 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | Unit | 576 |
| `src/app/features/chart-analysis/workspace/workspace-state.spec.ts` | Unit | 26 |

## Risks and handoff

Check a reader change, removal, a replacement layout and a different script id during the outage. A failed lookup should remain paused until Reload, another notification or access recovery.

The integrator owns the [combined checks](REPORT.md#turn-77-checks). The operator reviews and ships.
