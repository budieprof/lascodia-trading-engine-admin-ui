# C25 · Keep the shared Pine catalog with its reader

Review `b0dc74d7d2fc40e84e547ec93abaaadea1deda8d` on `origin/wip/feat/chart-readability` with `chart-readability` enabled. Flag defaults and live order paths are unchanged.

Reader checks at the page picker exposed another boundary in the shared catalog service. The reader now owns pending requests, remembered sources and fallback results. A late subscriber must still own a completed result. Legacy migration stops between uploads on a switch. Pending default-input reads cannot launch an update for someone else. Old replies cannot repopulate the catalog or retire a different reader’s draft.

At `15e2960c` seven cases failed before the change. An additional late subscriber saw a previous source before a check was added after `shareReplay`. Same-reader list sharing and the existing script tests passed.

## Checks

**310/310** targeted tests passed in 4 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 rule. Both `tsc --noEmit` checks passed before each commit.

- `src/app/features/chart-analysis/pages/chart-analysis-page/` · `chart-analysis-page.editor.spec.ts` 10, `chart-analysis-page.runs.spec.ts` 201, `chart-linked-charts.spec.ts` 61.
- `src/app/features/chart-analysis/scripts/` · `chart-script.service.spec.ts` 38.

## Risk and handoff

Already submitted requests can complete on the engine. The prior reader retains local migration entries for reconciliation on their next load. A new reader starts with an empty catalog until their own list succeeds. The integrator owns the combined build, component, mocked browser, visual, accessibility and performance checks.
