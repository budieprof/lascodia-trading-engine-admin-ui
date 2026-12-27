# C25 and C39 · Respect explicit Pine script keys when source text matches

Review `3bf678a76b1e0d21cf5dc09a4b8f01caefa410d1` on `origin/wip/feat/chart-readability`. The change uses `chart-readability`. Flag defaults and live order paths are unchanged.

The editor uses the supplied script key when looking up a saved binding. If that key is missing from the library, the editor has no saved target. Examples, strategies and local copies cannot inherit another script’s history merely by having identical source. An unkeyed load can still match by source. Update on chart keeps an edited binding when its own text returns under a fresh editor key. A pending strategy load clears the previous source without emitting it into the next draft.

## Regression evidence

At `ce9582db`, `script-editor-panel.component.spec.ts` failed 6 of 46 cases. Four explicit keys borrowed a saved script, an editor copy inherited another id and a pending strategy load kept the prior text. The final checks verify no extra history lookup and no inferred update target for those four keys.

**187/187 passed** across 5 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Component files also used `--config vitest.components.config.mts`. Both app and spec `tsc --noEmit` checks passed before commit.

| Spec | Runner | Passed |
| --- | --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.editor.spec.ts` | Unit | 43 |
| `src/app/features/chart-analysis/scripts/chart-script.service.spec.ts` | Unit | 79 |
| `src/app/features/chart-analysis/scripts/diagnostics/revision-compare-pane.component.spec.ts` | jsdom component | 12 |
| `src/app/features/chart-analysis/scripts/script-editor-panel.component.spec.ts` | jsdom component | 46 |
| `src/app/features/scripting/shared/script-choice-dialog.component.spec.ts` | jsdom component | 7 |

## Risks and handoff

An unlisted id stays unbound for that load. The existing name collision prompt still applies on explicit Save. Check switching between equal-source scripts and a slow strategy load, including a dirty Update on chart.

The [14:35 operator review](OPERATOR.md) requires correcting Pine permissions before `10b175fe` ships. The integrator owns the remaining [combined checks](REPORT.md#turn-71-checks). The operator reviews and ships.
