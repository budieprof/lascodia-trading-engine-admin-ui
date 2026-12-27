# C25 and C39 · Editor draft autosave

Review `18b1082f5f4a61215747bc2ed1c30eda8f7cce4b` on `origin/wip/feat/chart-readability`. The chart changes use `chart-readability`. Flag defaults and live order paths are unchanged.

The mounted chart editor captures the catalog reader. A timer, close or discard checks both the session and the browser namespace before changing a local draft. The shared autosaver accepts an optional guard. Other callers retain the existing behavior.

At `11142b13`, five of 45 cases in `chart-script.service.spec.ts` failed. The timer, close, person change, storage-first transition and session-first transition replaced the other draft. The new checks preserve the other source and base revision in all five cases.

## Checks

**50/50** targeted tests passed across 2 files. Each ran alone under the 23:58 rule with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Both app and spec `tsc --noEmit` checks passed before each commit.

- `src/app/features/chart-analysis/scripts/` · `chart-script.service.spec.ts` 45.
- `src/app/features/scripting/shared/` · `draft-store.spec.ts` 5.

## Risk and handoff

The last 800 ms of typing can remain unsaved if the reader leaves before the timer. The editor cannot flush it into the new namespace. Run `script-editor-panel.component.spec.ts` for discard and destruction together.

The integrator owns the combined build, component, mocked browser, visual, accessibility and performance checks. See [turn 69 filters](REPORT.md#turn-69-checks).
