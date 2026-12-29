# 64 · Replay through a second Focus and the locked drawing explanation

Review these commits on `origin/wip/feat/chart-readability` after [63](READY-63.md) and [61](READY-61.md). Both use the existing `chart-readability` flag. The default is unchanged.

- **64a** · `45fbfefa5203ee5dbe0ef7723f0d43ed13ae0619` · Focus now captures the pending replay time on an empty chart before a temporary series can consume it. Returning to an empty chart with the same reader restores that time whether the snapshot was accepted or refused. Return also checks for a reader change before the normal change notification runs. The pending state holds UTC times and replay mode only.
- **64b** · `9a4bc0303accfd49b795cdf94a5ca200ed04e942` · A locked row’s disabled Remove button now shows “Unlock this drawing to remove it” in its title. Its accessible name retains the drawing name and includes the same explanation. Unlocking clears the explanation. The toolbar and right-click menu are unchanged.

## Tests

**2,119/2,119 passed** across 17 serial runs under `src/app/features/chart-analysis/`. Each file ran alone with `LASCODIA_HEAVY_HELD=1` using `npm run test:components --` for component specs and `npm test --` for the other files. Both TypeScript configurations passed with `--noEmit` before each code commit. Scoped formatting, ESLint and Git whitespace checks passed.

| Item | Spec | Passed |
| --- | --- | ---: |
| 64a | `pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | 517 |
| 64a | `pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | 1,334 |
| 64a | `pages/chart-analysis-page/chart-secondary-recovery.spec.ts` | 86 |
| 64a | `replay/replay-controller.spec.ts` | 8 |
| 64a | `replay/replay-controller.c23.spec.ts` | 10 |
| 64a | `replay/replay-cursor.spec.ts` | 10 |
| 64a | `replay/tick-replay.spec.ts` | 8 |
| 64a | `replay/replay-navigation.spec.ts` | 6 |
| 64a | `replay/replay-isolation.spec.ts` | 1 |
| 64a | `replay/replay-script-sessions.spec.ts` | 11 |
| 64a | `replay/cut/information-cut.spec.ts` | 24 |
| 64b | `drawings/ui/drawing-list-focus.component.spec.ts` | 14 |
| 64b | `drawings/ui/object-tree.component.spec.ts` | 8 |
| 64b | `drawings/ui/drawing-toolbar.component.spec.ts` | 3 |
| 64b | `drawings/drawing-infra.spec.ts` | 44 |
| 64b | `pages/chart-analysis-page/chart-drawing-scope.spec.ts` | 33 |
| 64b | `pages/chart-analysis-page/chart-context-menus.component.spec.ts` | 2 |

### 64a · 2,015 passed

On `a6104767`, the route spec recorded **13 failures and 504 passes** before the fix. Twelve cases lost the time after a symbol or interval load. At a first tick of 10:40 UTC the chart exposed the entire candle ending at 11:00 and Pine made one request through 11:00. After two closes, Reload showed only one. The remaining failure kept the pending time when another reader returned on the same empty chart.

The 18 combinations cover first tick, bar and tick after a close, with a symbol change, interval change or the same series, and either return outcome. An accepted empty retry establishes the reader grant without supplying candles. All six first-tick cases now have zero visible candles and zero Pine requests. After two closes, Pine ends at 10:00 with no forming price. The tick clock remains at 10:40. No recording crosses Return and no new tick history is requested.

All 491 previous route cases passed, including [63’s controls](READY-63.md#tests). New controls cover exit, restart, layout replacement and reader changes including a round trip. The initial layout fixture had no eligible close and could not distinguish a saved clock from the temporary chart’s active replay. Separate checks cover an empty chart, a layout with an eligible close and the original later-only range. The last checks that the ordinary navigator uses the temporary chart’s 09:00 opening, with no saved clock, no exposed candle and no Pine request.

### 64b · 104 passed

On `45fbfefa`, the list focus spec recorded **2 failures and 12 passes** and the object tree spec **1 failure and 7 passes**. The disabled title was just “Remove” and the accessible name gave no reason. Controls cover one and two charts, unlock, the existing toolbar action, the context menu command and the enabled legacy button with the flag off. The previous locked-row click selector used the old title, which would now find an unlocked row. The test targets the list’s first Remove control and verifies it is disabled before clicking. All pre-existing assertions and counts remain.

## Risks and combined checks

These are controlled page and component tests. The integrator should check the second Focus with the mocked engine, including a fresh grant with empty history, and verify the native tooltip and screen-reader announcement on a disabled control. DOM assertions do not establish how a browser and assistive technology announce it. No build, browser, visual or sustained run was performed here.
