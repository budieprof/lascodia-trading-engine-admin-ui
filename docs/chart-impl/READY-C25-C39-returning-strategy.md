# C25 and C39 · Respect a later strategy while the first result is pending

Review `872de315f4c51a2b29f2adc64cfb8cdb127ed1e5` on `origin/wip/feat/chart-readability`. The change uses `chart-readability`. Flag defaults and live order paths are unchanged.

After Focus, a user can replace a strategy that already has a layout entry but no result on the original series. A successful replacement retires the earlier calculation and its layout entry. Undo restores the strategy with its own values, display and session properties. A failed second choice leaves the first intact.

## Regression evidence

At `219ec1ae`, `chart-analysis-page.runs.spec.ts` failed 7/849 cases. An older calculation could put the earlier strategy back, a failed strategy could remain in the layout or Undo could choose the wrong definition.

Test names include `keeps a later strategy when the returning replacement has no result yet`.

**1374/1374 passed** across 5 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Both app and spec `tsc --noEmit` checks passed before commit.

| Spec | Runner | Passed |
| --- | --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.editor.spec.ts` | Unit | 47 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | Unit | 447 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | Unit | 849 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.strategy.spec.ts` | Unit | 5 |
| `src/app/features/chart-analysis/workspace/workspace-state.spec.ts` | Unit | 26 |

## Risks and handoff

Check the gap before the first paint and after the first run starts. Deliver the earlier reply last, then use Undo. Verify one strategy in the chart and layout and no session-only properties in the saved state.

The integrator owns the [combined checks](REPORT.md#turn-79-checks). The operator reviews and ships.
