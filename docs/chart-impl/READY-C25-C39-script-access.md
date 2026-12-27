# C25 and C39 · Pine editor and Settings after a permission refresh

Review `2851471562653461ac7fb7cd28ae9555c9efa696` on `origin/wip/feat/chart-readability`. The changes use `chart-readability`. Flag defaults and live order paths are unchanged.

The editor drops cached source, undo history, assistant text and draft links when the reader loses `strategies.read`. The dock explains why the editor is unavailable. Settings closes for saved scripts and refuses stale input reads, saves and reruns. The Studies menu drops old descriptions and confirmations. Reconnect and push handlers check the grant on both main and linked panes.

## Regression evidence

At `10b175fe`, `chart-analysis-page.editor.spec.ts` failed 3/25, `script-settings.spec.ts` failed 4/28 and `chart-analysis-page.runs.spec.ts` failed 5/209. Revocation left editable source, strategy defaults, menu rows or a saved script lookup active. The new tests include regrant, unrelated permission refresh, the flag-off path and bundled examples.

**783/783** targeted cases passed in 6 files. Each unit file ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Both app and spec `tsc --noEmit` checks passed before each code commit.

- `src/app/features/chart-analysis/dialog/` · `indicators-dialog.delete.spec.ts` 3.
- `src/app/features/chart-analysis/pages/chart-analysis-page/` · `chart-analysis-page.editor.spec.ts` 25, `chart-analysis-page.route.spec.ts` 446, `chart-analysis-page.runs.spec.ts` 209.
- `src/app/features/chart-analysis/scripts/` · `chart-script.service.spec.ts` 72, `script-settings.spec.ts` 28.

The two component files requested in the 14:09 review passed individually at `83044ee0` in jsdom. The command was `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file> --config vitest.components.config.mts`.

- `src/app/features/chart-analysis/scripts/` · `script-editor-panel.component.spec.ts` 24.
- `src/app/features/scripting/shared/` · `script-choice-dialog.component.spec.ts` 6.

## Risks and handoff

The editor can display cached drafts and saved history, so its entire dock requires `strategies.read` while enhanced. The separate market-data check still permits paused edits. Confirm dock focus and access wording in the combined browser run. Include the later shared permission check.

The integrator owns the remaining combined checks listed in [REPORT.md](REPORT.md#turn-70-checks). The operator reviews and ships.
