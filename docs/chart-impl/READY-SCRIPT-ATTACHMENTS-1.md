# Number linked scripts and keep confirmations on their rows

Review `1ca20f67ff1de57f5b59691ef4458ad2500a052c` on `origin/wip/feat/chart-readability`. The change uses `chart-readability`. Flag defaults and live order paths are unchanged.

Step 1 of [the design](SCRIPT-ATTACHMENTS.md) replaces linked script symbols with increasing numbers on add and layout restore. The pane row holds its confirmation and retry. The item-keyed returningPanes map is gone. Settings can copy the item without losing a read. The workspace writer still serializes only the definition.

## Regression evidence

At `a07598c1`, `chart-analysis-page.runs.spec.ts` failed 1/1,084 cases on a copied item and restored identity. With the prior linked implementation, `chart-linked-charts.spec.ts` failed 1/72 cases on numbered attachments. The new linked fixture was corrected to pass the reader in the dependency argument and rerun against the old implementation.

Test filters include `numbers each linked attachment once across key reuse`, `keeps a returning pane confirmation with its number across an item copy and a layout load`.

**1607/1607 passed** across 4 targeted files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Both app and spec `tsc --noEmit` checks passed before commit.

| Spec | Passed |
| --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | 447 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | 1084 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-linked-charts.spec.ts` | 72 |
| `src/app/features/chart-analysis/workspace/chart-panels.spec.ts` | 4 |

## Requested test coverage

`e06012fa574efe0718203186679591d6a4fdce3c` · Tests only. `keeps detached retry ownership on one numbered row without scheduling work` covers failure, success and a superseding save during a second Focus. Setting or clearing the confirmation or retry produced zero extra reads and zero calculations. Copying the item retained the retry, reusing it on another row did not. `keeps panelStates source and inputs with A across a %s switch` still asserts the exact layout with a number and retry supplied to the writer. Four fixture rows now use numbers. All existing expectations stayed intact.

**1233/1233 passed** in the two follow-up files. Both no-emit checks passed. The runs file overlaps the earlier step 1 results.

| Spec | Passed |
| --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | 1087 |
| `src/app/features/chart-analysis/workspace/workspace-sync.service.spec.ts` | 146 |

## Risks and handoff

The operator accepted this step by reading. Item 32 remains open for step 3. A newer save can supersede an answer while a detached pane still holds it. Include the changed-inputs and failed-main cases before shipping the set.

Review only with the separate attachment release set. Keep the grant, two panes, copied inputs, repeated key, layout switch, delayed confirmation and flag-off cases. Further steps will replace the remaining saved lookup and result state.

The integrator owns the [combined checks](REPORT.md#turn-80-checks). The operator reviews and ships.
