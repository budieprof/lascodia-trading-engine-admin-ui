# C25 and C39 · Limit saved-script refresh to the owning reader

Review `c95b9d189da17e755e1af1015a57f742d5a74d7b` on `origin/wip/feat/chart-readability` with `chart-readability` enabled. Flag defaults and live order paths are unchanged.

Reconnect and push now check main and linked script ownership before looking up a saved id. A foreign-only push cannot refresh the catalog. Source responses still have to match the reader and the attached script. Mixed panes sharing one key generate one read and update only the owned copy.

Seven of twelve cases failed at `83cde651` in `chart-analysis-page.runs.spec.ts`. Controls include permission loss, the same reader, the flag-off path and a shared id across owners.

## Checks

**275/275** targeted tests passed in 5 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 rule. Both `tsc --noEmit` checks passed before each commit.

- `src/app/features/chart-analysis/pages/chart-analysis-page/` · `chart-analysis-page.runs.spec.ts` 198, `chart-analysis-page.split.spec.ts` 12, `chart-linked-charts.spec.ts` 57.
- `src/app/features/chart-analysis/scripts/` · `script-changes.spec.ts` 4.
- `src/app/features/chart-analysis/workspace/` · `chart-panels.spec.ts` 4.

## Risk and handoff

An ignored push cannot refresh a paused row. Its owner can reload the chart. No additional request type was added. The integrator owns the combined build, component, mocked browser, visual, accessibility and performance checks.
