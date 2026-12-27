# C11 · Chart keyboard shortcuts · 27 December 2026

**Ready for combined verification** · Code `fc6b7ab3c4377b25794d2d6029d0e0135a364bf2` is on `origin/wip/feat/chart-readability`. The existing `chart-readability` flag gates this increment. The page passes the flag to its chart palette. Configuration, trading paths, exposure, layout persistence, Pine output and visual baselines are unchanged.

## Using the reference

Focus the chart and press Ctrl+Shift+K or Cmd+Shift+K. Tab to **Keyboard shortcuts** and press Enter. The reference groups shortcuts by workspace, main chart, inspection, drawings and Bar Replay. Search by action, group or keys. **Back to commands** restores the earlier query and selection. Escape closes the palette. The console’s global help retains `?`.

- `c6cebc9f` builds the reference from available palette choices, the physical Alt mappings and chart-only keys such as mark inspection. Each row contains a label and keys. A reference row cannot dispatch a command. The palette uses `appModalA11y` in the enabled path.
- `e4cab3c4` stops the chart palette key from reaching global search while typing. The unshifted Ctrl/Cmd+K remains available outside the dialog. The legacy editor path is preserved with the flag off.
- `fc6b7ab3` adds **Chart commands** and **Undo history** to **More** on the narrow toolbar. The menu aligns with the whole toolbar when buttons wrap. Keys on the trigger and menu items leave selected drawings alone.

## Checks and risks

[REPORT.md](REPORT.md#c11-shortcut-checks) gives the filters and prior failures. **107/107** targeted unit cases passed, one file at a time. `chart-shortcuts.spec.ts` passed 3, `chart-palette.spec.ts` 4, `chart-keyboard.spec.ts` 40 and `chart-commands.spec.ts` 60. Running the final keyboard spec against the previous implementation reproduced four failures and 36 passes. Both edited templates passed an Angular syntax parse. Two-pass formatting and Git whitespace checks passed.

The integrator still needs to verify native dialog focus, Mac and PC keyboard behaviour, mobile scrolling, both themes, axe, the display request guard and compiled style budgets. The five Angular component cases and the mocked C11 and C13 journeys were left for that run. The palette’s inline style source is 3,374 bytes. No compiled size was measured. The reference includes contextual keys that apply only with an open dock, a split layout, a selected object or an active replay. This increment covers shortcut help, text entry and the narrow More menu. Broader toolbar grouping remains a separate review.
