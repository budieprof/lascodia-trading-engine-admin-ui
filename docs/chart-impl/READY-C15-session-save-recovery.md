# C15 · Resume a pending layout save after session recovery

Review `cadddc95a362f77b570dfb3135adff103bb47b57` on `origin/wip/feat/chart-readability`. The chart changes use `chart-readability`. Flag defaults and live order paths are unchanged.

The layout timer shows “Waiting for session” and rechecks locally when the storage namespace is temporarily unavailable. It uses the existing debounce and backoff timer. The same reader can save the current edit once. Another signed-in reader stops retries. A pure display change stays local across older and newer captures as well as v3.

At `3114c6ab`, the first six recovery cases reported “Saving…” through a session gap. The existing layout, first create and longer gap received zero automatic saves. The first retry implementation exposed one unintended update in each v1, v2 and v4 display-only case. The extended checks now require zero across all four versions. They also cover a manual flush, a newer edit and a different returning reader.

## Checks

**193/193** targeted tests passed across 4 files. Each ran alone under the 23:58 rule with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Both app and spec `tsc --noEmit` checks passed before each commit.

- `src/app/features/chart-analysis/workspace/` · `chart-save-reader.spec.ts` 20, `tenant-switch.spec.ts` 3, `workspace-state.spec.ts` 24, `workspace-sync.service.spec.ts` 146.

## Risk and handoff

The retry interval starts at 1.5 seconds and backs off to 30 seconds. A prolonged gap can delay the next save by that interval. This covers a blocked timer. Already dispatched writes still depend on the existing version checks.

The integrator owns the combined build, component, mocked browser, visual, accessibility and performance checks. See [turn 69 filters](REPORT.md#turn-69-checks).
