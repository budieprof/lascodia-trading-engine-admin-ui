# C13, C15 and C39 · Drawing and preference saves

Review `3114c6ab8d579b485206d08e9a04639104948c4c` on `origin/wip/feat/chart-readability`. The chart changes use `chart-readability`. Flag defaults and live order paths are unchanged.

Drawing and preference stores keep the storage reader from construction until full navigation. The checks cover debounce, retries, page close, late hydration, pending drawing list and migration responses, push refresh, save acknowledgements and conflicts. An old page cannot overwrite the next reader’s cached choices or release their staged mode.

At `2a00dc90`, `chart-save-reader.spec.ts` failed 18 of 20 cases. Both same-reader controls passed. After the fix the other reader’s stored values stay byte-identical, with zero stale writes or unload sends. Reopening as the first reader sends the original deletion and upsert together once.

## Checks

**99/99** targeted tests passed across 6 files. Each ran alone under the 23:58 rule with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Both app and spec `tsc --noEmit` checks passed before each commit.

- `src/app/features/chart-analysis/drawings/` · `drawing-infra.spec.ts` 44, `drawing-panes.spec.ts` 17.
- `src/app/features/chart-analysis/workspace/` · `chart-prefs.service.spec.ts` 8, `chart-save-reader.spec.ts` 20, `tenant-switch.spec.ts` 3.
- `src/app/features/chart-analysis/workspace/modes/` · `mode-store.service.spec.ts` 7.

## Risk and handoff

These root stores rely on the console’s full navigation on a change of person or organisation. Pending drawings remain in the original local outbox. A preference saved only in the browser can still yield to an existing server preference on hydration.

The integrator owns the combined build, component, mocked browser, visual, accessibility and performance checks. See [turn 69 filters](REPORT.md#turn-69-checks).
