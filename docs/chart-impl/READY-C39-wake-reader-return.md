# C39 · Require a fresh page after a reader round trip

Review `40c6ef1c6f4cccc553dd955e40784895761ee980` on `origin/wip/feat/chart-readability` with `chart-readability` enabled. Flag defaults and live order paths are unchanged.

Switching A → B → A without an accepted page for B no longer makes A’s old grant valid again. Main recovery, navigation, Pine and export must wait for a fresh response.

At `678d52a9`, `drops delayed recovery when access changes between visibility and reconnect (%s)` in `chart-analysis-page.route.spec.ts` failed 2/438 cases. The first reader returning caused a second minute request. The expanded `requires a fresh candle response for the new reader before reviewing the same series` case also admitted an export preview, bringing the failures to 3/438.

With a three-minute delay and a reader switch, round trip, permission loss, refusal or rejected retry, four simulated minutes now add zero recovery reads. The confirmed cursor stays at 5003. The next accepted page establishes 5012 and restores the correct reader. Export review also waits for that new page.

## Checks

**625/625** targeted tests passed in 7 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 rule. Both `tsc --noEmit` checks passed before each commit.

- `src/app/features/chart-analysis/pages/chart-analysis-page/` · `chart-analysis-page.live.spec.ts` 30, `chart-analysis-page.route.spec.ts` 438, `chart-analysis-page.runs.spec.ts` 133, `chart-catch-up.spec.ts` 9, `chart-scheduler.spec.ts` 3, `chart-session-store.spec.ts` 9, `secondary-candle-reader.spec.ts` 3.

## Risk and handoff

A reader returning after an intervening identity requires a successful candle reload. A change of account list under the same person and organisation keeps the original grant. The integrator owns the combined build, component, mocked browser, visual, accessibility and performance checks.
