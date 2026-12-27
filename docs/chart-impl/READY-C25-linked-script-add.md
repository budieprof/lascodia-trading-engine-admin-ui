# C25 · Explain a blocked linked script addition

Review `15e2960c7df469178ee138322e30116d8e0dd6fa` on `origin/wip/feat/chart-readability` with `chart-readability` enabled. Flag defaults and live order paths are unchanged.

A person or organisation change can leave a paused row under a script key the new reader needs. The command now explains that the user must remove the paused script before adding it. The existing row and its inputs remain intact until removal. The page invalidates its picker on a reader switch without starting a request.

At `c95b9d18` two linked cases failed because no warning appeared. Both new readers can remove the row, add the same key from their own catalog and run it with clean inputs. Same-reader and flag-off duplicate commands remain unchanged. Page tests cover loaded and late picker responses.

## Checks

**278/278** targeted tests passed in 4 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 rule. Both `tsc --noEmit` checks passed before each commit.

- `src/app/features/chart-analysis/pages/chart-analysis-page/` · `chart-analysis-page.runs.spec.ts` 201, `chart-analysis-page.split.spec.ts` 12, `chart-linked-charts.spec.ts` 61.
- `src/app/features/chart-analysis/workspace/` · `chart-panels.spec.ts` 4.

## Risk and handoff

The selected removal-first approach needs an explicit click. A new reader must open Studies to populate the picker. The integrator owns the combined build, component, mocked browser, visual, accessibility and performance checks.
