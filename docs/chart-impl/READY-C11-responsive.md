# C11 and C37 · Toolbar focus and phone pickers · 27 December 2026

**Ready for combined verification** · Code `6e4f8573b895eef5b1b72efb0a9513fc36364824` is on `origin/wip/feat/chart-readability`. The existing `chart-readability` flag gates the changes. Rollout settings and the separate live order editing flag are unchanged.

## What changed

- `5a7c88a3` follows the rendered More button when the toolbar folds. A focused action moves to More and can return to its wide button. Nine pairs are linked without firing their commands. Chart settings takes focus if More disappears without an available counterpart. A hidden More menu closes and releases Escape.
- `d321744b` fits the interval, price style, indicator templates and split-layout pickers below all wrapped rows. Each side has a 4 px inset and height is limited to the smaller of 480 px and 58% of the dynamic viewport.
- `5057f13f` restores a visible toolbar button after a resize during history, comparison, palette or settings. The fallback only runs if the original button has become hidden and focus has been lost.
- `84c725c5` gives the separate Chart overlays menu the same phone placement.
- `6e4f8573` scrolls Chart overlays to reveal nested focus, including return from strategy search and height changes while editing density. The page and the chart viewport stay under the user’s control.

## Evidence

**86/86 targeted unit cases passed** in eight separate default Vitest runs. Counts exclude repeated runs. The [handoff](REPORT.md#c11-responsive-checks) includes failing cases without each fix and the exact filters for the combined run.

| Spec | Passed |
| --- | ---: |
| `chart-toolbar-focus.directive.spec.ts` | 9 |
| `chart-toolbar-return.directive.spec.ts` | 7 |
| `chart-overlay-menu-focus.directive.spec.ts` | 4 |
| `chart-toolbar.template.spec.ts` | 10 |
| `chart-overlays-menu.template.spec.ts` | 4 |
| `chart-keyboard.spec.ts` | 42 |
| `chart-interval-shortcuts.directive.spec.ts` | 2 |
| `chart-undo-controller.spec.ts` | 8 |

The final toolbar template spec failed the three new cases on `b452b0f4` and passed the other seven. The simulated overlay scrolled 80 px to expose the search field and its ring while page scroll stayed at zero. Both current Angular templates parsed without errors. Scoped two-pass formatting and whitespace checks passed.

## Review risks

The integrator must verify real browser blur timing and container queries at 910/909 px, Escape through both dialog levels, clipping and hit testing at 390×844 and 390×700, and the original flag-off behavior. The new component check covers removal of inline insets while the same popup stays mounted. The mocked cases retain the request and ticket guard, exposure assertions, bar and Pine identity checks and zero serious or critical axe threshold.

No order or alert handler, saved setting, stylesheet or baseline changed. The operator’s combined component, browser, order safety, production budget and strict visual results are pending. No independent build or browser run was made.
