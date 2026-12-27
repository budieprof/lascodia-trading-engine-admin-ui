# C25 and C39 · Report a refused Save after switching Pine scripts

Review `6032a64747bc0f837e23bd86eda6f13139f28d8d` on `origin/wip/feat/chart-readability`. The change uses `chart-readability`. Flag defaults and live order paths are unchanged.

A late refusal or conflict names the original script for the same reader. The editor retains its local draft, leaves the new script alone and stops before any conflict lookup or retry. The check applies to both creating a script and saving another version.

## Regression evidence

At `c81f262a`, `script-editor-panel.component.spec.ts` failed 3/85. A refused version, a conflict and a refused create all lacked a notice. The passing cases keep the original draft and the new edit, with one Save, zero lookups and zero conflict prompts. `chart-script.service.spec.ts` also checks a change of person and a change of organisation during the write. Both invalidate the original editor’s notice.

**185/185 passed** across 3 files. Each file ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Component files also used `--config vitest.components.config.mts`. Both app and spec `tsc --noEmit` checks passed before commit.

| Spec | Runner | Passed |
| --- | --- | ---: |
| `src/app/features/chart-analysis/scripts/chart-script.service.spec.ts` | Unit | 93 |
| `src/app/features/chart-analysis/scripts/script-editor-panel.component.spec.ts` | jsdom component | 85 |
| `src/app/features/scripting/shared/script-choice-dialog.component.spec.ts` | jsdom component | 7 |

## Risks and handoff

A notice is transient. Reopen the original script to review a saved draft or resolve a conflict. A change of reader or loss of viewer access suppresses the notice. Check delayed replies in the mounted editor with two different scripts.

The integrator owns the [combined checks](REPORT.md#turn-72-checks). The operator reviews and ships.
