# C25 and C39 · Preserve the last local edit during a switch

Review `9f0cd20ce570c8f60786b224479e7e3a47c8848f` on `origin/wip/feat/chart-readability` for item 1 of the [14:09 review](OPERATOR.md). The changes use `chart-readability`. Flag defaults and live order paths are unchanged.

The enhanced editor fixes the physical `appStorage` draft key at schedule time. A later timeout or close writes the last authorised text to that key. A detached editor cannot schedule another edit, prune the current reader’s drafts or overwrite a draft that changed while it was leaving.

## Regression evidence

At `b9e1179d`, `chart-script.service.spec.ts` failed 5 of 79 cases. The timer, close, sign-out, session-first and storage-first transitions lost the last scheduled text. The final checks compare the other reader’s current and expired drafts byte for byte, verify cancellation and record zero script creates or updates.

**95/95** targeted cases passed in 3 files. Each unit file ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Both app and spec `tsc --noEmit` checks passed before each code commit.

- `src/app/core/storage/` · `app-storage.spec.ts` 11.
- `src/app/features/chart-analysis/scripts/` · `chart-script.service.spec.ts` 79.
- `src/app/features/scripting/shared/` · `draft-store.spec.ts` 5.

The two component files requested in the 14:09 review passed individually at `83044ee0` in jsdom. The command was `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file> --config vitest.components.config.mts`.

- `src/app/features/chart-analysis/scripts/` · `script-editor-panel.component.spec.ts` 24.
- `src/app/features/scripting/shared/` · `script-choice-dialog.component.spec.ts` 6.

## Risks and handoff

Autosave remains local and subject to the existing draft size and browser storage limits. A different copy written to the same physical key during detachment wins. The unguarded legacy autosaver is unchanged.

The integrator owns the remaining combined checks listed in [REPORT.md](REPORT.md#turn-70-checks). The operator reviews and ships.
