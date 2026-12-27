# C24 · Keep replay changes made during a candle load

Review `32a8423cf6df2cd4775a4263fe05bca3a90e128f` on `origin/wip/feat/chart-readability` with `chart-readability` on. Flag defaults and live order paths are unchanged.

The chart reads the replay opening and clock just before accepting replacement bars. This preserves a rewind made after dispatch and retires the held recording when replay started while the chart was waiting. The flag-off path still captures its opening at dispatch.

On `d556c674`, 4/363 cases in `chart-analysis-page.route.spec.ts` failed.

- `honours a rewind in %s while the replacement candles are loading` · A bar or tick rewind to 09:00 UTC was lost on a successful 1h → 15m switch. Replay now keeps the 08:00 opening, ending at 08:15. It previously advanced to 09:15.
- `drops the %s recording when replay starts during a symbol load` · EURUSD prices previously reached USDJPY candles with either an existing recording or one still in flight. Both now keep only the two closed USDJPY bars. Each test makes two candle requests and one recording request.

## Evidence

**476/476** targeted tests passed in 11 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 rule. Both `tsc --noEmit` checks passed before the commit. Paths start at `src/app/features/chart-analysis/`.

- `pages/chart-analysis-page/` · `chart-analysis-page.history.spec.ts` 4, `chart-analysis-page.route.spec.ts` 363, `chart-analysis-page.runs.spec.ts` 54, `chart-session-store.spec.ts` 9.
- `replay/` · `replay-controller.c23.spec.ts` 10, `replay-controller.spec.ts` 8, `replay-cursor.spec.ts` 10, `replay-isolation.spec.ts` 1, `replay-navigation.spec.ts` 6, `tick-replay.spec.ts` 8.
- `workspace/modes/` · `focus-session.spec.ts` 3.

## Risk and handoff

The clock in force at acceptance governs the replacement. Check manual stepping during a slow load and the pause on unavailable earlier history together with `3844202a` and `d556c674`. The integrator owns combined builds, components, mocked browser checks, visual comparisons, axe and performance.
