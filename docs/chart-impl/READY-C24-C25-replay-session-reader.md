# C24 and C25 · Bind Pine replay steps and cleanup to their reader

Review `69dfd71e5c4180771c0e69f606fe4752a02d3559` on `origin/wip/feat/chart-readability` with `chart-readability` enabled. Flag defaults and live order paths are unchanged.

A queued rerun checks the owner of the displayed run. A replay open must still belong to that reader before the first step. The session checks its reader before accepting a frame or releasing a session id. The chart checks once more before publishing a result or retrying a failed step in full.

At `8d4f9586`, `keeps a Pine replay session with its candle reader (%s)` in `chart-analysis-page.runs.spec.ts` failed 10/157 cases. `does not send a previous reader’s session id on reuse (%s)` in `replay-script-sessions.spec.ts` failed 2/10 after correcting the fixture’s second window to include bars 0 through 11. A previous reader’s id reached a step or a stop call after reuse.

In ten access-change cases, the original result stays unchanged, the scheduler releases its ticket and no full fallback or stop call is sent under the new reader. An open resolved after access changed sends zero steps. Both unchanged-reader and flag-off controls reach bar 11 with plot value 7 and stop once. A same-reader retry cleans up both sessions. A different reader steps and stops only its own session.

## Checks

**641/641** targeted tests passed in 5 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 rule. Both `tsc --noEmit` checks passed before each commit.

- `src/app/features/chart-analysis/pages/chart-analysis-page/` · `chart-analysis-page.route.spec.ts` 438, `chart-analysis-page.runs.spec.ts` 157.
- `src/app/features/chart-analysis/replay/cut/` · `chart-projections.spec.ts` 9.
- `src/app/features/chart-analysis/replay/` · `replay-script-sessions.spec.ts` 10.
- `src/app/features/chart-analysis/scripts/` · `live-bar.spec.ts` 27.

## Risk and handoff

A session whose owner has changed is left to expire on the engine. No attempt is made to close it with different credentials. Preserve the U185 restriction on raw Pine source and verify the replay close boundary on linked charts. The integrator owns the combined build, component, mocked browser, visual, accessibility and performance checks.
