# C12 · Populated watchlist accessibility · 26 December 2026

**Change** · `d0c87307` on `feat/chart-readability`. The operator's sort toolbar from `9abe564e` remains intact. The enabled `chart-readability` path names the grid, supplies a cell for each visible data column, wraps flag and removal buttons in cells and spans the section controls across the row. The removal button keeps its existing overlay. Off retains the original row structure.

## Evidence

- Unit tests before the toolbar merge passed **46/46** across `watchlist-columns.spec.ts` (11), `watchlist.model.spec.ts` (17) and `watchlist-view-prefs.spec.ts` (18).
- The final component pass at `d0c87307` was **23/23** across `watchlist-panel.c12.component.spec.ts` (17), `watchlist-panel.component.spec.ts` (3) and `chart-analysis-page.routing.component.spec.ts` (3). Covers both flag states, sort cycling, persisted direction, keyboard focus and the four-cell case with Last only.
- Mocked Chromium passed **9/9** in `chart-matrix.spec.ts` including **readability watchlist grid with symbols retains the sort buttons and row tab order**, all four MODES, three LINK and C23 via list. Full-page axe found zero serious or critical violations in the populated case. Both rows had five cells and measured 30 px, the toolbar 26 px. Tab reached the second symbol in order through the sort controls, section actions, first row, flag and removal buttons. The request and transient ticket guards passed.
- The earlier populated scan caught market status contrast of 3.56:1 on white. The open status now uses `--rk-tone-ok` in the enabled view (6.18:1 against a 4.5:1 minimum). No axe rule was disabled. The development build passed in 93.549 s. Local evidence includes `tmp/watch-components.log`, `tmp/watch-recheck.log` and the reviewed `tmp/watch-recheck/*/watchlist.png`.

## Risks and scope

The fixture has two symbols in one editable section and two quote columns. The routing check uses a local mock. It exercises focus without mutating a watchlist. The component test uses a stub when it exercises saved sorting. Off retains the original cell-less data rows. The combined release gate remains with the integrator.
