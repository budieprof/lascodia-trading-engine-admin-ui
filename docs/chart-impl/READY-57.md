# 57 · Undo and Redo across linked charts

Review `1bd2baa5f01c3afacebb95eefb8a0955d6a3bf03` after [56](READY-56.md) on `origin/wip/feat/chart-readability`. The existing `chart-readability` flag gates linked history. Its default stays unchanged.

Undo and Redo follow the history of editable instruments on screen. Each drawing step restores its own symbol without changing main scope, another symbol’s selection or a script. A pending chart edit is recorded before the next drawing step. A pane hidden by Focus, closed or switched to another instrument leaves its drawing steps waiting for that instrument to return. A read-only copy adds no steps. Multiple editable instruments show the list newest first, with the original jump positions and an accessible order label. A single instrument retains its existing list order.

The store retains 50 snapshots per symbol. The shared history drops that symbol’s expired markers before enforcing its 200-entry limit.

## Tests

**2,091/2,091** passed, one file per run under `src/app/features/chart-analysis/`. The component spec used the component runner.

| Spec | Passed |
| --- | ---: |
| `pages/chart-analysis-page/chart-drawing-scope.spec.ts` | 27 |
| `drawings/drawing-infra.spec.ts` | 44 |
| `drawings/drawing-panes.spec.ts` | 20 |
| `workspace/undo-history.spec.ts` | 6 |
| `workspace/undo-list/undo-list.spec.ts` | 4 |
| `workspace/undo-list/undo-list.component.spec.ts` | 7 |
| `workspace/chart-save-reader.spec.ts` | 60 |
| `pages/chart-analysis-page/chart-undo-controller.spec.ts` | 9 |
| `pages/chart-analysis-page/chart-linked-charts.spec.ts` | 74 |
| `pages/chart-analysis-page/chart-keyboard.spec.ts` | 42 |
| `pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | 1,334 |
| `pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | 464 |

On `ff54505b`, eight new history cases failed. A linked deletion or move took back the main edit, mixed jumps missed steps, hiding and restoring the pane lost access to Undo or Redo, and an earlier pending script edit took precedence. The 15 selection cases and three new controls for one chart, copies and a shared symbol passed. The newest-first component case failed while all six existing cases passed. The first fix still listed 53 steps after one main and 52 linked edits. The final result lists 51. After 50 linked undos the next Undo restores the main edit.

The linked delete and move tests verify zero chart settings, script runs or removals during Undo and Redo. The runs and route specs include the script regressions for 45–50. No existing assertion or count changed. See `tmp/chart88-57-{red,red-component,expiry-red}.log` and `tmp/chart88-57-final-*.log`. Scoped formatting, ESLint, both type checks and Git whitespace checks passed.

## Risks

The shared history still clears Redo on a new edit. Focus or pane closure alone keeps the waiting steps. The mocked browser check should cover the toolbar, keyboard and list jumps on two different symbols across Focus and Return, including copies and the flag off. The integrator owns that run.
