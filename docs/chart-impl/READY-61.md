# 61 · Drawings list focus and locked rows

Review `82124b847ee2f6070d3f43b4cb861e2cbb05708d` after [56](READY-56.md) on `origin/wip/feat/chart-readability`. The existing `chart-readability` flag gates the correction and its default stays unchanged. The operator holds 54–57 until 60 and 61 are reviewed.

Focus within the main chart retains the symbol’s selected rows, including drawings hidden by the eye or excluded from the interval. Switching chart, symbol or interval still filters by visibility. Read-only copies cannot edit drawings. The list skips locked rows on bulk Delete and disables their individual Remove button. The keyboard implementation is unchanged.

## Tests

**698/698** passed in nine serial runs under `src/app/features/chart-analysis/`.

| Spec | Passed |
| --- | ---: |
| `drawings/ui/drawing-list-focus.component.spec.ts` | 12 |
| `drawings/ui/object-tree.component.spec.ts` | 6 |
| `drawings/ui/drawing-toolbar.component.spec.ts` | 3 |
| `drawings/drawing-infra.spec.ts` | 44 |
| `drawings/drawing-panes.spec.ts` | 20 |
| `pages/chart-analysis-page/chart-drawing-scope.spec.ts` | 33 |
| `pages/chart-analysis-page/chart-linked-charts.spec.ts` | 74 |
| `pages/chart-analysis-page/chart-keyboard.spec.ts` | 42 |
| `pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | 464 |

On `06816476` the 12 focus cases failed. After Hide the toolbar received focus and the selection fell from two to zero. Ctrl and Shift selection, Delete on another interval, bulk Delete and locked Remove failed with one and two charts. Four new keyboard cases also failed. Both real interval switches protected the old drawing as required. All 27 original scope cases and six original object tree cases passed. No existing assertion or count changed.

The first test harness detached a root element and changed the grouping tests’ storage identity. The separate focus spec mounts both controls together. Use its red run in `tmp/chart89-61-focus-red-*.log` and `tmp/chart89-61-red-chart-drawing-scope.log`. The final runs are `tmp/chart89-61-final-*.log`. Both tsconfigs, scoped formatting, ESLint and Git whitespace checks passed.

## Risks

The component harness uses real focus events, store, linked charts, list, toolbar and page keyboard factory. The surrounding page and drawing transport are simulated. The integrator should check focus order and locked rows with the full page and merged console keyboard changes.
