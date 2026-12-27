# 56 · Drawing selection on the active chart

Review `ff54505bd9ed883b8f83fcba4a8ed04279d5ed78` on `origin/wip/feat/chart-readability`. The existing `chart-readability` flag gates the change. Its default stays unchanged.

Changing panes now keeps only the selected drawings available to edit there. This also covers a click that selects a drawing before focus moves, modifier clicks across symbols and a key press immediately after a pane closes or changes. Arrow keys use the active chart’s scale. Paste, slash, digits and Alt shortcuts keep their main chart handlers. The page delegates to the existing keyboard code. `chart-keyboard.ts` is unchanged.

## Tests

**615/615** passed, one file per run under `src/app/features/chart-analysis/`.

| Spec | Passed |
| --- | ---: |
| `pages/chart-analysis-page/chart-drawing-scope.spec.ts` | 15 |
| `drawings/drawing-panes.spec.ts` | 20 |
| `pages/chart-analysis-page/chart-linked-charts.spec.ts` | 74 |
| `pages/chart-analysis-page/chart-keyboard.spec.ts` | 42 |
| `pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | 464 |

On `6aa375ef`, nine of 15 cases failed with the real drawing store and the original keyboard wiring. Both F6 directions allowed Delete on the previous chart. Linked nudging, additive selection, interval and copy visibility and three changes before the page effect ran also failed. Six controls passed covering selection before and after activation, main chart nudging, same symbol with sync off, locks and main shortcuts. In the pointer spec all three new Shift, Ctrl and Meta cases mixed symbols. The 17 originals passed.

The final fixture uses the page’s keyboard factory. Both F6 directions keep both drawings. Selecting a drawing in the destination pane and pressing Delete removes only that drawing. See `tmp/chart88-56-red-all.log`, `tmp/chart88-56-click-red.log` and the five `tmp/chart88-56-*.log` spec results. No existing assertion or count changed. Scoped formatting, ESLint, both type checks and Git whitespace checks passed.

## Risks

The tests exercise real store, controller and keyboard code with simulated hosts and coordinates. The integrator should verify pointer and focus order, both F6 directions and a linked nudge at a different scale in the mocked browser after combining the console keyboard changes.
