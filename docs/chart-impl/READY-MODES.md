# MODES · C09, C10 and C15 · 26 December 2026

Integration item 6 plus the watchlist accessibility follow-up assigned by the operator at 12:52. The implementation began on `7f98c1e1` and the final watchlist checks ran at `d0c87307`.

**Flag** · `chart-readability`. Switching it off keeps the prior shell, menu, data rows and keyboard path. Both paths inherit the sort toolbar from the operator’s `9abe564e`.

## What to review

- Mode selection and layout previews retain the current series, Pine output, drawings and links. A mode follows the first acknowledged layout ID. Display changes stage locally and accompany a subsequent ordinary save. Hover and keyboard focus share a preview read. A deleted layout has its own recovery point under the replacement ID.
- Focus suspends layout saving. Return restores the original symbol, range, pane order, selection and scroll. The immersive drawer retains permission filtering. Rail and dock resizing, fullscreen and returning from fullscreen preserve the Pine draft and exposure. Resize feedback is held during the gesture and again after render.
- The watchlist retains its 26 px sticky sort toolbar and native buttons. The symbol, data and action cells now belong to the row. Sections span the grid. See [READY-WATCHLIST-GRID.md](READY-WATCHLIST-GRID.md) for the populated-list check.

## Verification

- The first MODES handoff recorded 283/283 Vitest tests and 30/30 component tests. The initial mocked run passed 45/46. Two serious ARIA findings in the open watchlist blocked the immersive case. Both original axe rules remain enabled.
- **46/46 watchlist unit tests** · `watchlist-columns.spec.ts` 11, `watchlist.model.spec.ts` 17 and `watchlist-view-prefs.spec.ts` 18.
- **23/23 Angular tests** · `watchlist-panel.c12.component.spec.ts` 17, `watchlist-panel.component.spec.ts` 3 and `chart-analysis-page.routing.component.spec.ts` 3. Covered ordering, native button focus, saved sort direction, selection, row navigation, density, details and the disabled path.
- **9/9 mocked Chromium cases in `chart-matrix.spec.ts`** · Four guarded MODES cases, a populated watchlist, three LINK cases and C23 replay via the trade list. The added populated scan first caught 3.56:1 status contrast against a 4.5:1 minimum. The corrected token on white computes to 6.18:1. The full-page scans now have zero serious or critical findings. No forbidden request or transient ticket was observed.
- Development build passed in 93.549 s. Scoped two-pass formatting and Git whitespace checks passed. Earlier strict Angular compilation and ESLint passed before the toolbar merge. The MODES build and measurement history is in [PROGRESS.md](PROGRESS.md). The LINK run also passed all 15 strict Linux visual comparisons before the harness merge. Local follow-up logs include `tmp/watch-unit.log`, `tmp/watch-components.log`, `tmp/watch-recheck.log` and `tmp/link-finaltypes.log`.

## Risks

Display-only edits remain local until an ordinary save. Clearing browser storage can discard them. A deliberate symbol switch in Focus still loads that symbol. A long or wide watchlist requires scrolling. Existing persisted sort changes were tested against a stubbed watchlist store. The browser checks use a local mocked engine and never exercise an actual account.
