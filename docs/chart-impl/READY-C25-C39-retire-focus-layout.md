# Discard the old Focus work when applying a layout

Review `f4c9311bd9f512b11bdc9327ba2a8f46916de26f` on `origin/wip/feat/chart-readability`. The change uses `chart-readability`. Flag defaults and live order paths are unchanged.

Applying a layout cancels queued Focus rendering, a pending restart and script reads owned by the previous layout. A confirmed local restore goes through the same cleanup as an incoming layout. The next Focus can reuse the key without accepting an earlier save.

## Regression evidence

At `94a2cf31`, `chart-analysis-page.runs.spec.ts` failed 6/1,031 cases. In the page fixture, applying a layout could leave a previous pane, draft, render or detail request alive. A late answer could run the retired text on the new layout.

Test filters include `retires the Focus return point and old lookups when applying the next layout`.

**1680/1680 passed** across 4 targeted files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Both app and spec `tsc --noEmit` checks passed before commit.

| Spec | Passed |
| --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | 447 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | 1031 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-candle-recovery.spec.ts` | 132 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-linked-charts.spec.ts` | 70 |

## Risks and handoff

Replace the layout during Focus, between Return and paint and while a failed pane is retrying. Check selection, editor, zoom, split panes and same-key inputs. Only the confirmed edit should dirty the layout. Include the flag-off path.

The integrator owns the [combined checks](REPORT.md#turn-80-checks). The operator reviews and ships.
