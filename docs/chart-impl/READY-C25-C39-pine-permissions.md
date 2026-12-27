# C25 and C39 · Separate Pine read and write permissions

Review `b1ba3bc3b1d214b27cbc3bc12eb7182015c225a1` on `origin/wip/feat/chart-readability`. The change uses `chart-readability`. Flag defaults and live order paths are unchanged.

My scripts, saved history and the editor require `access.viewer`. Save, defaults, sharing, restore, deletion, import and legacy upload require `access.operator`. Engine strategy source, stored inputs, versions and runs by id require `strategies.read`. A viewer can keep a local draft and inspect saved versions without uploading legacy scripts. Strategy drafts use a separate chart draft key. The editor reports a refused Save locally.

## Regression evidence

At `5d8bb1b7` the revised permission fixtures and new checks failed 23/91 in `chart-script.service.spec.ts`, 3/212 in `chart-analysis-page.runs.spec.ts`, 1/44 in `chart-analysis-page.editor.spec.ts`, 1/29 in `script-settings.spec.ts` and 1/65 in `script-editor-panel.component.spec.ts`. A further test failed 1/66 when the strategy draft was offered to a personal scratch editor. The final viewer checks recorded zero write subscriptions, including delayed subscriptions and loss of the operator grant before a default update.

**891/891 passed** across 7 files. Each file ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Component files also used `--config vitest.components.config.mts`. Both app and spec `tsc --noEmit` checks passed before commit.

| Spec | Runner | Passed |
| --- | --- | ---: |
| `src/app/features/chart-analysis/dialog/indicators-dialog.delete.spec.ts` | Unit | 3 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.editor.spec.ts` | Unit | 44 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | Unit | 446 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | Unit | 212 |
| `src/app/features/chart-analysis/scripts/chart-script.service.spec.ts` | Unit | 91 |
| `src/app/features/chart-analysis/scripts/script-editor-panel.component.spec.ts` | jsdom component | 66 |
| `src/app/features/chart-analysis/scripts/script-settings.spec.ts` | Unit | 29 |

## Risks and handoff

Apply before shipping `10b175fe` or subsequent changes. The existing chart scratch key cannot identify the origin of older drafts. No existing drafts were migrated or removed. Check grant changes while the editor, Settings and Studies are open and while history reads are pending.

The integrator owns the [combined checks](REPORT.md#turn-72-checks). The operator reviews and ships.
