# DR · C13 drawings and studies · 26 December 2026

Integration item 5 on `feat/chart-readability`, based on `7436cad7`.

**Flag** · The operator's `chart-readability` setting stays on. Off keeps the original pane restoration and drawing coordinates. It omits the snap indicator, the two palette commands, search and history controls, quick options, grouping, recent-tool recording and legend disclosure. No rollout, order editing, alert or trading code changed.

## What changed

- The chart shows the snapped bar field and instrument price or Shift angle at the projected anchor. The label and live region clear on misses, leave, cancellation and tool changes. A drawing tool owns its placement gesture even over a mark. The readable chart intercepts that gesture above editable listeners.
- Clicking a grouped drawing selects visible members and keeps the one clicked primary. Successful drawing loads prune missing IDs after the merge, including on reload. Moving a group uses each pane's units. Screen-anchored text retains its price and time. Locked drawings stay put.
- The chart palette opens **Search drawing tools** and **Undo history**. Search favourite buttons are separate from the listbox and Tab reaches the active result's star. Long Pine status lines show three values and disclose the rest by keyboard or pointer. Expansion is local to the row.
- On reload the readable host applies the saved pane proportions together when all panes exist. Resizing updates device-local heights independently of zoom and scroll. This avoids resizing a sibling every time a pane is restored.

## Verification

| Check | Evidence |
| --- | --- |
| Targeted Vitest | **217/217** in `drawing-panes.spec.ts` (16), `drawing-infra.spec.ts` (44), `chart-display-layer.spec.ts` (7), `chart-commands.spec.ts` (60), `chart-palette.spec.ts` (4), `chart-drawing-tools.spec.ts` (7), `chart-undo-controller.spec.ts` (8), `drawing-groups.spec.ts` (7), `snap-feedback.spec.ts` (5), `contextual-options.spec.ts` (4), `tool-search.spec.ts` (10), `undo-list.spec.ts` (4), `undo-history.spec.ts` (6), `workspace-state.spec.ts` (24), `device-sizes.spec.ts` (4), `symbol-memory.spec.ts` (4) and `chart-analysis-page.view.spec.ts` (3). |
| Angular components | **34/34** in `object-tree.component.spec.ts` (6), `chart-legend.component.spec.ts` (3), `chart-drawing-rail.component.spec.ts` (2), `tool-search.component.spec.ts` (9), `undo-list.component.spec.ts` (6), `drawing-toolbar.component.spec.ts` (3), `chart-palette.component.spec.ts` (2) and `snap-indicator.component.spec.ts` (3). |
| Mocked Chromium | Final **42/42** across `chart-matrix.spec.ts` (29 including four C13 journeys), `chart-dense.spec.ts` (8), `order-safety.spec.ts` (4) and `a11y.spec.ts` (1). Zero forbidden requests or transient tickets in guarded interactions and zero serious or critical axe findings. Selecting the three grouped lines sent no drawing writes. Removing one from the mock and reloading retained exactly the other two members. |
| Study panes | At 1440×900, DPR 2, sequential restoration previously changed 265 / 102.5 / 98.5 px to 340 / 28 / 98 px. Final reload gave 264.5 / 103 / 98.5 px. Zoom, theme, viewport round trip and EURUSD → GBPUSD → EURUSD retained the original heights at equal available space. At 1280×720 the heights were 128.5 / 49.5 / 48 px, within 1 px of proportional. MACD then RSI in both state and rendered panes throughout. No pane heights sent in shared layout saves. |
| Dense regression | Zero geometry errors over 36 observations. All expected history recovered, 120 unique leg IDs across the views. No anchor, price, record or Pine output differences across 60 combinations. All 1,130 candle endpoints visible over five scales. Pan p95 18 ms off and on (123 and 124 frames) against 20 ms, inspector p95 34 ms over 24 samples against 100 ms, stale warning in 12,862.5 ms against 15,000 ms. |
| Strict visual | Final **15/15** in `chart-dense.visual.spec.ts`, five Linux frames repeated three times with zero differences. An idle full-chart stacking context initially changed 21–74 raw pixels on the right strip. Only the visible ring and label now set stacking order. No baseline, mask or threshold changes. Local flag-off SHA-256 matches `f4635f24` at `ec82be564b1bace21d372bef712fbd17bcd71871f72d2a3f71be9d2299f05f47`. |
| Production | Wrapped production build passed in 72.538 s. Initial bundle 2.00 MB. Scoped chart page CSS 21,127 bytes in `chunk-CJ_99UtF.js` against 28 kB. Scoped formatting, ESLint, Angular type checking and Git whitespace checks passed. |

## Risks and review

- The first wider run was **41/42**. The flag-off shortcut journey recorded one mocked `trade-signal/list` POST. The exact source was not established. The test now verifies chart palette focus, absence of the shell palette and dismissal before the next shortcut. Five consecutive guarded repeats passed. The final full run also asserts zero signal lookups across the entire journey. The non-GET allow-list is unchanged.
- Group names, membership, recent tools and pane heights are local to this browser. Restored heights use whole-pixel device storage. Changing the height of the account strip can resize the chart proportionally.
- The operator's separate `5ef6350f` raster change is pending merge here. Recheck the strict frames after integration. The operator retains release and review responsibility.

All checks ran locally. Heavy jobs used `/tmp/lascodia-heavy.sh`. Browser checks used the isolated static server with mocked HTTP and WebSocket traffic. Local logs include `tmp/dr-unit.log`, `tmp/dr-comp.log`, `tmp/dr-pre-pane.log`, `tmp/dr-focus3.log`, `tmp/dr-browser.log`, `tmp/dr-guard.log`, `tmp/dr-browser2.log`, `tmp/dr-linux2.log`, `tmp/dr-types.log` and `tmp/dr-build.log`.
