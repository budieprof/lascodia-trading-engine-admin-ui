# C11 · Toolbar controls and interval shortcuts · 27 December 2026

**Ready for combined verification** · Code `24a6959ed36d033a9b21098e38f30c5e8a91bc5a` is on `origin/wip/feat/chart-readability`. The existing `chart-readability` flag gates all changes. Configuration and the separate live order editing flag are unchanged.

## What changed

- `a3af0c31` protects focused toolbar controls from drawing shortcuts, undo and dock commands. Ctrl/Cmd+Shift+K remains available from ordinary toolbar triggers. An active picker keeps its keyboard focus.
- `6586f51d` gives stable names to buttons when their text folds below 1,180 px. The overlay count no longer substitutes for the name. The interval, price style, templates and layout pickers expose their expanded state. The two-chart arrangements are labelled side by side and stacked.
- `52a7f3f9` fits starred intervals into the space remaining after primary actions. Each 44 px slot holds a complete shortcut. The picker lists all favourites even when no shortcut fits. Resizing neither changes the saved order nor switches intervals. When a focused shortcut disappears, focus returns to the interval button.
- `98446f37` names five groups of related actions. Both flag states use the same templates for the original commands. Below 910 px the existing More menu carries the folded actions.
- `24a6959e` underlines the selected favourite and uses the chart text colour for readable labels. An interval’s availability note inherits its own row’s foreground, including on the selected row.

## Evidence

The [handoff](REPORT.md#c11-toolbar-checks) gives the failing cases on previous revisions and the combined filters. **61/61 targeted unit cases passed** in five separate default Vitest runs.

| Spec | Passed |
| --- | ---: |
| `chart-keyboard.spec.ts` | 42 |
| `chart-toolbar.template.spec.ts` | 7 |
| `chart-interval-shortcuts.directive.spec.ts` | 2 |
| `chart-overlays-menu.template.spec.ts` | 2 |
| `chart-analysis-page.split.spec.ts` | 8 |

The final template checks failed 7/7 against the previous markup. The resize tests cover exact and fractional space at all 18 button thresholds, zero space, regrowth, preference updates, focus and observer cleanup. Both templates passed the Angular syntax parse. Scoped two-pass formatting and whitespace checks passed.

The chart text and background tokens give **17.90:1 light** and **13.84:1 dark** by relative luminance. The lower of the two hover ratios is 10.37:1. These are calculations from the declared colours. The browser still needs to verify rendered contrast.

## Review risks

The combined run must check the accessibility tree for groups using `display: contents`, actual flex sizing at both breakpoints, focus on resize and Escape, both themes, account and external exposure, and the flag-off path. The two new mocked cases seed favourites directly to test resizing and menu navigation without saving preferences or requesting an interval change. Explicit interval choices still use the existing data reload. Alert and order handlers are unchanged. Keep the request guard, order-safety cases, production build and exact visual comparisons. No page SCSS, global styles or snapshots changed. No browser or build job was run locally.
