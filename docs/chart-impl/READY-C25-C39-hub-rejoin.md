# C25 and C39 · Recheck the Pine reader on hub reconnect

Review `897ef80222bcec824714ae82724caa601439817a` on `origin/wip/feat/chart-readability` with `chart-readability` enabled. Flag defaults and live order paths are unchanged.

With readability enabled, a standing scripting subscription checks that the same calculation is still attached and its reader can still use it. The hub checks on initial connection, when rejoining each room, and before falling back from a patch subscription to a full-frame subscription. Unguarded callers retain the original single-argument call.

At `05f36fa1`, `checks the reader of a scripting room at every join (%s)` in `scripting-realtime.service.spec.ts` failed 4/7 cases. The hub sent an obsolete session id after connection, while rejoining rooms, after local removal or during fallback. `keeps a scripting hub join tied to its warm calculation (%s)` in `chart-analysis-page.runs.spec.ts` failed 5/170 because the chart supplied no ownership check.

The mocked hub makes zero joins for the stale room after the change. Fallback sends only the original authorized patch request. Same-reader and unguarded reconnects each rejoin the room once. The engine rejects a different reader, revoked permission, a detached room and a replacement calculation.

## Checks

**638/638** targeted tests passed in 5 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 rule. Both `tsc --noEmit` checks passed before each commit.

- `src/app/core/realtime/` · `scripting-realtime.service.spec.ts` 7.
- `src/app/features/chart-analysis/pages/chart-analysis-page/` · `chart-analysis-page.route.spec.ts` 439, `chart-analysis-page.runs.spec.ts` 170, `chart-catch-up.spec.ts` 9.
- `src/app/features/chart-analysis/scripts/` · `warm-sessions.spec.ts` 13.

## Risk and handoff

This prevents a stale join. The schedule for releasing detached rooms is a separate task under the 12:58 operator note. No heap measurement was taken. The integrator owns the combined build, component, mocked browser, visual, accessibility and performance checks.
