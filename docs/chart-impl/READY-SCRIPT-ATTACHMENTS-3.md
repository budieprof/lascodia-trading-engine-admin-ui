# Share the saved script read across the chart

Review `0af27ebd007076045221ca6eb24d8a912ca862cf` on `origin/wip/feat/chart-readability` with the other [script attachment steps](SCRIPT-ATTACHMENTS.md). The existing `chart-readability` flag controls the change. Defaults, order paths and layout serialization are unchanged.

One page-scoped entry owns each saved id’s requested version, detail read and verified text for a reader and uninterrupted grant. The main chart, linked charts, Undo and Focus use the shared version. The separate notification and permission read maps, the pane’s confirmation source and the held copy of the latest answer are gone. Losing access, replacing the layout or receiving a newer notification invalidates the old answer. A fresh attachment reusing a prior item waits for any current read to finish before its own request starts.

**Item 32** · On `b2d3c1a1`, `never runs a superseded detached answer after the second Return` failed for changed inputs and a failed main calculation. The runs spec recorded 2 failures and 1,129 passes. Both paths sent `earlier` after `newest`. In the failure path the pane initially retained `first`. After step 3 each case uses three detail reads including initial recovery, no synchronous Pine call from Return and zero earlier results in the linked layer. Changing the length to 24 calculates `newest` exactly once for that pane. The main calculation can still be pending, failed or successful.

**Test changes** · The [operator review](OPERATOR.md#review-of-script-attachments-step-2-27-december-2026) covers the four original groups. The [additional report](REPORT.md#further-step-3-test-impact) in `254d3f0b` listed five more groups before editing. Their 13 redundant read expectations now require the single shared read. They still require independent calculations and results for differing series or inputs, a live boundary on replay exit, a fresh read on grant change and cancellation on removal. The new-number case still expects a fresh answer. Its four paths now check that only one subscription is active.

## Checks

**1,966/1,966 passed** across ten targeted files using the operator’s direct single-spec command `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Scoped two-pass formatting, `git diff --check` and both app and spec `tsc --noEmit` checks passed before commit.

| Spec | Passed |
| --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.editor.spec.ts` | 47 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | 450 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | 1132 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.strategy.spec.ts` | 5 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-linked-charts.spec.ts` | 72 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-secondary-recovery.spec.ts` | 86 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/saved-script-entries.spec.ts` | 20 |
| `src/app/features/chart-analysis/scripts/script-changes.spec.ts` | 4 |
| `src/app/features/chart-analysis/workspace/chart-panels.spec.ts` | 4 |
| `src/app/features/chart-analysis/workspace/workspace-sync.service.spec.ts` | 146 |

## Added operator cases

[Items 38 and 39](OPERATOR.md#add-to-step-3) are in `e26ff95c04348166a4e48efdc1cadae5f11b2283`. Review it with `0af27ebd`. The operator note `86c59993` landed during the step 3 commit, so the additions are a new commit and the original history is intact. The review also accepts items 33–37, requires `7835d8d5` and `b2d3c1a1` together and approves the five further read-count groups below with conditions. The integrator owns the earlier release sets’ separate item 35 fix.

- `carries the open save read through Return without candles` retains the shared read while waiting for bars. With the answer before or after Reload, only the newest text ran, once. The request count stayed at two including setup.
- `keeps an unfinished chart Undo through Return without candles until Reload` stages the item and its reader together. The number, inputs and display survived, with one calculation on accepted candles. A second case combines Undo and an open save.
- `uses only one further read when a new save follows a pane answer before main recovery` ends with both charts on the newest text and the same result. The first-layout tests assert that a separate pane starts before main answers. Removal cancels the original read before the next begins. All six separate replay-exit cases require explicit `toMs` null and exclude the replay result before and after live delivery.
- At `0af27ebd` the new checks failed 9/1,136 in `chart-analysis-page.runs.spec.ts`. Two ran old text, one lost the Undo row and six omitted the explicit live boundary. The service already treated an absent boundary as null. During correction two ordinary linked replay cases caught the broader change to their call shape. Only saved recovery now supplies explicit null. The combined Undo and save probe failed 1/1,137 until Undo staged the same item it sent for calculation.

**1,773/1,773 passed** across six targeted files for `e26ff95c`. Both no-emit checks, scoped formatting and the diff check passed.

| Spec | Passed |
| --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | 450 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | 1137 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-linked-charts.spec.ts` | 72 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-secondary-recovery.spec.ts` | 86 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-undo-controller.spec.ts` | 8 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/saved-script-entries.spec.ts` | 20 |

## Risks and handoff

The risk is incorrect reuse after changes to the reader, grant, script number, input values, layout or replay boundary. Verify the reported request-count changes with the integrator. The tests use mocked services. The combined build, browser, visual, heap and performance gates remain with the integrator. Keep the attachment changes separate from the release set through `2d99c4f6`.
