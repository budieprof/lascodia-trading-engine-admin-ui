# C13 · Keep a pending drawing deletion off the chart

Review `b9e1179d3fd5476930cc3e6bf492915e561244ab` on `origin/wip/feat/chart-readability` for item 4 of the [14:09 review](OPERATOR.md). The changes use `chart-readability`. Flag defaults and live order paths are unchanged.

The drawing list merge skips a row whose delete is still queued. An old engine copy cannot reappear and turn into an upsert on the next empty list. Pending edits keep the local copy and Undo restores a deleted drawing.

## Regression evidence

At `28514715`, `chart-save-reader.spec.ts` failed 2 of 25 cases. A delayed acknowledgement and a refused batch followed by retry both restored the deleted row and caused an upsert. After the fix the recorded operations were one delete or two delete attempts, with zero upserts.

**86/86** targeted cases passed in 3 files. Each unit file ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Both app and spec `tsc --noEmit` checks passed before each code commit.

- `src/app/features/chart-analysis/drawings/` · `drawing-infra.spec.ts` 44, `drawing-panes.spec.ts` 17.
- `src/app/features/chart-analysis/workspace/` · `chart-save-reader.spec.ts` 25.

## Risks and handoff

The rule applies while the delete is pending. An explicit version conflict still uses the existing engine-wins policy. The flag-off control preserves the prior merge.

The integrator owns the remaining combined checks listed in [REPORT.md](REPORT.md#turn-70-checks). The operator reviews and ships.
