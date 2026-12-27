# C25 and C39 · Report a confirmed Pine restore when History changes

Review `c81f262a563d571badee36b49f730744aee6223b` on `origin/wip/feat/chart-readability`. The change uses `chart-readability`. Flag defaults and live order paths are unchanged.

History owns the list, comparison and confirmation. Once sent, a restore reports success or refusal to the original reader even if History closes or another comparison opens. An unchanged editor takes the restored version. A newer edit, a rename or a version opened into the editor stays in place. A different script receives only a notice naming the restored script.

## Regression evidence

At `e08575b5`, `script-editor-panel.component.spec.ts` failed 8/80. Closing History lost both success and refusal. Comparing or opening another version lost the result, typing and renaming could be overwritten, and a different script got no notice. The passing cases observe one restore request and no notice after a reader change.

**178/178 passed** across 3 files. Each file ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Component files also used `--config vitest.components.config.mts`. Both app and spec `tsc --noEmit` checks passed before commit.

| Spec | Runner | Passed |
| --- | --- | ---: |
| `src/app/features/chart-analysis/scripts/chart-script.service.spec.ts` | Unit | 91 |
| `src/app/features/chart-analysis/scripts/script-editor-panel.component.spec.ts` | jsdom component | 80 |
| `src/app/features/scripting/shared/script-choice-dialog.component.spec.ts` | jsdom component | 7 |

## Risks and handoff

An edit made during the restore retains its earlier revision. A later Save can require conflict resolution. Check the History panel, status text and notices with a delayed mocked reply.

The integrator owns the [combined checks](REPORT.md#turn-72-checks). The operator reviews and ships.
