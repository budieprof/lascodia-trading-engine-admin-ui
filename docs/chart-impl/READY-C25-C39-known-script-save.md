# C25 and C39 · 10 · Resolve a known script before Save

Review `72fcc499cf5f1c346263a5007d21290eda87caba` on `origin/wip/feat/chart-readability`. The change uses `chart-readability`. Flag defaults and live order paths are unchanged.

An editor waiting for My scripts reads the known id before Save. A refusal or mismatched reply keeps the draft and reports why Save stopped. A deleted script requires explicit confirmation to create a replacement. The original viewer gets one library reload when the session or grant returns. That reload skips legacy uploads.

## Regression evidence

At `c64a50c5`, `script-editor-panel.component.spec.ts` failed 9/104, `chart-script.service.spec.ts` failed 1/94 and `chart-analysis-page.runs.spec.ts` failed 2/277. The first change exposed a deleted-script fixture in 1/104. The create assertion now runs after explicit confirmation. Waiting, failed list, session gap and viewer recovery cases create zero duplicates.

**522/522 passed** across 4 files. Each file ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Component files also used `--config vitest.components.config.mts`. Both app and spec `tsc --noEmit` checks passed before commit.

| Spec | Runner | Passed |
| --- | --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.editor.spec.ts` | Unit | 47 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | Unit | 277 |
| `src/app/features/chart-analysis/scripts/chart-script.service.spec.ts` | Unit | 94 |
| `src/app/features/chart-analysis/scripts/script-editor-panel.component.spec.ts` | jsdom component | 104 |

## Risks and handoff

Review with items 8 and 9. Simulate a delayed and failed list, a denied detail read, and both answers to the deletion prompt. Check that a replacement viewer receives no prior draft or automatic migration.

The integrator owns the [combined checks](REPORT.md#turn-73-checks). The operator reviews and ships.
