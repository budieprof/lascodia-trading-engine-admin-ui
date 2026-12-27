# C25 and C39 · 15 · Resolve interrupted Saves and offer a shared copy

Review `0135839a43c5a5553d0476a78acf234b3cc08e98` on `origin/wip/feat/chart-readability`. The change uses `chart-readability`. Flag defaults and live order paths are unchanged.

When a known script needs a lookup and the editor switches away, the original viewer gets one notice naming the unsaved script and keeps its draft. If another operator owns the script, the editor offers a named copy. Declining, switching away or losing write permission before confirmation creates nothing.

## Regression evidence

At `1eea0dc1`, 7/138 checks failed in `script-editor-panel.component.spec.ts`. The original Save was silent after a switch or had no way to copy a shared script. The cases cover successful, refused and missing lookups and the copy decision.

**256/256 passed** across 3 files. Each file ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Component files also used `--config vitest.components.config.mts`. Both app and spec `tsc --noEmit` checks passed before commit.

| Spec | Runner | Passed |
| --- | --- | ---: |
| `src/app/features/chart-analysis/scripts/chart-script.service.spec.ts` | Unit | 111 |
| `src/app/features/chart-analysis/scripts/script-editor-panel.component.spec.ts` | jsdom component | 138 |
| `src/app/features/scripting/shared/script-choice-dialog.component.spec.ts` | jsdom component | 7 |

## Risks and handoff

Copy creation is an explicit editor action. Check confirmation focus and draft recovery after a switch in the combined editor journey.

The integrator owns the [combined checks](REPORT.md#turn-74-checks). The operator reviews and ships.
