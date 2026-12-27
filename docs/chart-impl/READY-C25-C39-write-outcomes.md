# C25 and C39 · 18 · Keep sharing, default input and deletion outcomes with the viewer

Review `45f8184ce4f4bc1f201c1b0f692bd562e110e3d4` on `origin/wip/feat/chart-readability`. This change uses `chart-readability`. Flag defaults and live order paths are unchanged.

The service authorizes each request before it is sent and checks the original viewer when a sent write answers. A conflict can retry once only while the writer is still authorized. Settings keeps the original viewer’s feedback when operator access changes. The deletion dialog cannot update or notify another viewer.

## Regression evidence

At `84ec9883`, `chart-script.service.spec.ts` failed 15/134, `script-settings.spec.ts` failed 2/31 and `chart-analysis-page.runs.spec.ts` failed 4/433. Sent writes lost their true outcomes, Settings lost feedback and the page could apply a late deletion to a different viewer.

**736/736 passed** across 4 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Component specs also used `--config vitest.components.config.mts`. Both app and spec `tsc --noEmit` checks passed before commit.

| Spec | Runner | Passed |
| --- | --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | Unit | 433 |
| `src/app/features/chart-analysis/scripts/chart-script.service.spec.ts` | Unit | 134 |
| `src/app/features/chart-analysis/scripts/script-editor-panel.component.spec.ts` | jsdom component | 138 |
| `src/app/features/chart-analysis/scripts/script-settings.spec.ts` | Unit | 31 |

## Risks and handoff

Check real request counts in the mocked journey. Drop write access before the first write, during a conflict read and after each write. Switch person and organisation while deletion is outstanding. These are existing library actions. Display controls gain no write path.

The integrator owns the [combined checks](REPORT.md#turn-75-checks). The operator reviews and ships.
