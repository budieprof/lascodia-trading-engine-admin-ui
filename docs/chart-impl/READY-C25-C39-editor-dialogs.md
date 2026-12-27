# C25 and C39 · Retire Pine editor dialogs and replies

Review `0724021fe2f1d36eb5cbe825eb33c0b45d80fb9f` on `origin/wip/feat/chart-readability`. The chart changes use `chart-readability`. Flag defaults and live order paths are unchanged.

The reader check now covers compile, version lists, version details and imports. Editor actions recheck ownership after confirmation and before sending follow-up requests. The optional dialog owner cancels a body-mounted comparison when its editor leaves.

At `90c131a3`, four of 49 cases in `chart-script.service.spec.ts` accepted a private result after the switch. The tests now require rejection of stale replies and late subscriptions for all four methods.

## Checks

**83/83** targeted tests passed across 3 files. Each ran alone under the 23:58 rule with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Both app and spec `tsc --noEmit` checks passed before each commit.

- `src/app/features/chart-analysis/pages/chart-analysis-page/` · `chart-analysis-page.editor.spec.ts` 20.
- `src/app/features/chart-analysis/scripts/` · `chart-script.service.spec.ts` 49.
- `src/app/features/chart-analysis/scripts/diagnostics/` · `revision-compare.spec.ts` 14.

## Risk and handoff

A request already sent may still complete. The component checks for overwrite, rename, share, restore, import and dialog cancellation await the combined runner. Include `script-editor-panel.component.spec.ts` and `script-choice-dialog.component.spec.ts`.

The integrator owns the combined build, component, mocked browser, visual, accessibility and performance checks. See [turn 69 filters](REPORT.md#turn-69-checks).
