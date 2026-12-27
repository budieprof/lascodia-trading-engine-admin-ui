# C25 and C39 · Retire live Pine sessions without crossing readers

Review `05f36fa120b6c17d8365d28265108790ddf956e3` on `origin/wip/feat/chart-readability` with `chart-readability` enabled. Flag defaults and live order paths are unchanged.

Each warm session keeps its original reader in memory through removal or deferred cleanup. Before unsubscribing and ending a session, the page checks the signed-in reader and permission, including during teardown. A foreign room is forgotten locally and an idle connection closes. The chart never includes this ownership in a saved layout.

At `69dfd71e`, `keeps warm session cleanup with the original reader (%s)` in `chart-analysis-page.runs.spec.ts` failed 4/164 cases. The reader replacement case in `isolates main Pine work across a candle history read (%s)` in `chart-analysis-page.route.spec.ts` failed 1/439. A new reader cleaning up after a manual reload sent the previous session id through the hub and the end-session API.

In all five cases both calls now stay at zero and the old room is forgotten once. Same-reader teardown, a new run by that reader and flag-off cleanup each send the expected single end and unsubscribe. The new reader’s replacement layout waits for fresh candles and runs `plot(high)` with length 32. The mocked service retains the other room and closes once when idle.

## Checks

**681/681** targeted tests passed in 7 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 rule. Both `tsc --noEmit` checks passed before each commit.

- `src/app/core/realtime/` · `scripting-realtime.service.spec.ts` 1.
- `src/app/features/chart-analysis/pages/chart-analysis-page/` · `chart-analysis-page.editor.spec.ts` 10, `chart-analysis-page.live.spec.ts` 30, `chart-analysis-page.route.spec.ts` 439, `chart-analysis-page.runs.spec.ts` 164.
- `src/app/features/chart-analysis/scripts/` · `warm-sessions.spec.ts` 13.
- `src/app/features/chart-analysis/workspace/` · `workspace-state.spec.ts` 24.

## Risk and handoff

The prior engine session is left to expire when its owner cannot be verified. Detached rooms wait for normal cleanup. Check hub reconnection between an access change and cleanup. The integrator owns the combined build, component, mocked browser, visual, accessibility and performance checks.
