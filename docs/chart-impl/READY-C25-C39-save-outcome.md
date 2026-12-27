# C25 and C39 · 14 · Preserve the outcome of a sent Save

Review `1eea0dc160e3ebe26f0d00be96ed0422bd5fdeef` on `origin/wip/feat/chart-readability`. The change uses `chart-readability`. Flag defaults and live order paths are unchanged.

Save checks write permission before sending. After sending, the original viewer receives the actual id and revision or refusal even if the operator right has gone away. Losing the right cannot start a catalogue refresh, a second write or a conflict lookup. A changed person or organisation receives no outcome.

## Regression evidence

At `c08f01ec`, `chart-script.service.spec.ts` failed 8/111, `script-editor-panel.component.spec.ts` failed 1/129 and `chart-analysis-page.runs.spec.ts` failed 1/348. Save lost the original response or started follow-up reads after operator access changed.

**635/635 passed** across 4 files. Each file ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Component files also used `--config vitest.components.config.mts`. Both app and spec `tsc --noEmit` checks passed before commit.

| Spec | Runner | Passed |
| --- | --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.editor.spec.ts` | Unit | 47 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | Unit | 348 |
| `src/app/features/chart-analysis/scripts/chart-script.service.spec.ts` | Unit | 111 |
| `src/app/features/chart-analysis/scripts/script-editor-panel.component.spec.ts` | jsdom component | 129 |

## Risks and handoff

Verify request counts when write permission changes between send and response. Check that the next Save after regrant updates the returned id and revision.

The integrator owns the [combined checks](REPORT.md#turn-74-checks). The operator reviews and ships.
