# C24 · Bound Pine session reads in replay

**Held by the operator at 11:17.** The window rule below describes this intermediate commit. It disables ordinary incremental replay with later bars loaded. Review with [the correction in `b6089c77`](READY-C24-pine-safe-steps.md). Do not ship this commit alone.

Review `03cdc9738ce9cea8633377d512e16cdfec187a4c` on `origin/wip/feat/chart-readability` with `chart-readability` enabled. Flag defaults and live order paths are unchanged.

An incremental Pine session requests a full window when it starts. When the last stored close is later than the current replay head, the scheduler now uses its existing one-shot Pine request ending at that head. When a session fits the clock, stepping still runs just the new bars. A queued step with another symbol's or interval's candles waits for a matching series through the same guard as a full request.

In `chart-analysis-page.runs.spec.ts`, `bounds the incremental Pine window at the replay close (%s)` failed 3/58 cases on `6fd20ed1`. The window ended at 20:00 UTC for a 12:00 replay close. Both mismatched series also opened a session and stepped. The matching series now requests only through 12:00. Both mismatches issue zero session starts, steps or full requests and preserve the previous result. With 12 bars loaded the control still steps exactly two bars from bar 9. The existing legacy test keeps its 20-bar session.

## Checks

**155/155** targeted tests passed in 9 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 rule. Both `tsc --noEmit` checks passed before the commit. Paths start at `src/app/features/chart-analysis/`.

- `pages/chart-analysis-page/` · `chart-analysis-page.editor.spec.ts` 10, `chart-analysis-page.live.spec.ts` 30, `chart-analysis-page.runs.spec.ts` 58, `chart-analysis-page.strategy.spec.ts` 5.
- `replay/cut/` · `chart-projections.spec.ts` 9.
- `replay/` · `replay-controller.spec.ts` 8, `replay-isolation.spec.ts` 1, `replay-script-sessions.spec.ts` 7.
- `scripts/` · `live-bar.spec.ts` 27.

## Risk and handoff

On earlier replay candles a full run can cost more engine time than reusing a session. It stays on the existing throttled scheduler. Check request ends, step latency and rendered Pine hashes in the combined run. The integrator owns combined builds, components, mocked browser checks, visuals, accessibility and performance.
