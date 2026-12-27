# C24 and C39 · Local Pine cleanup on Return

Review `bb94b07790ea4f35d868e1807440591bff20573b` on `origin/wip/feat/chart-readability` with `chart-readability` enabled. Flag defaults and live order paths are unchanged.

Return from Focus drops queued steps, invalidates replay work and detaches temporary live sessions locally. Returning while the original chart is loading preserves a live request already running for that chart. Only session IDs wait for cleanup. The next full run or teardown releases them. Replay can also release its retired IDs on its next step or normal stop.

At `2e861589`, `retires temporary Pine work locally on Return (%s)` in `chart-analysis-page.route.spec.ts` failed 12/380 cases. A queued step or a late frame after pending or failed reselection triggered a full run. A temporary open, step or warm session could send a stop, DELETE or hub unsubscribe. After the first fix, two additional warm reselection cases failed in 382 tests because the previous live session stayed attached.

The 14 cases cover symbol and interval switches. After ten simulated seconds the original bars and script results retain identity, with zero extra candle reads, full runs, opens, steps, stops, ends and hub unsubscribes. A valid in-flight live request remains subscribed. A later explicit run or disposal cleans up each temporary session once.

## Checks

**539/539** targeted tests passed in 7 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 rule. Both `tsc --noEmit` checks passed before each commit. Paths start at `src/app/features/chart-analysis/`.

- `pages/chart-analysis-page/` · `chart-analysis-page.editor.spec.ts` 10, `chart-analysis-page.live.spec.ts` 30, `chart-analysis-page.route.spec.ts` 382, `chart-analysis-page.runs.spec.ts` 94.
- `replay/` · `replay-script-sessions.spec.ts` 7.
- `scripts/` · `warm-sessions.spec.ts` 13.
- `workspace/modes/` · `focus-session.spec.ts` 3.

## Risk and handoff

An idle chart can keep the detached server session and hub subscription until cleanup. The chart ignores those frames. Check repeated switches with delayed session opens, including disposal before the reply. The integrator owns combined builds, components, mocked browser checks, visuals, accessibility and performance.
