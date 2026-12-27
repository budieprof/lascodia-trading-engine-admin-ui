# C24 · Release a pending Pine step on replay exit

Review `2e861589d4669c9af90c31fd04bbef69a27fe5aa` on `origin/wip/feat/chart-readability` with `chart-readability` enabled. Flag defaults and live order paths are unchanged.

The page's replay head effect already requests the live refresh. An unanswered session open or step no longer occupies its scheduler slot on exit. Only the matching replay ticket is cancelled. Existing session disposal still retires late opens. Layout replacement drops tracking and a reused key retains its newer run.

At `85862a7e`, `releases the live script on exit without a late replay fallback (%s)` failed 5/93 tests in `chart-analysis-page.runs.spec.ts`. The visible indicator sent zero live refreshes before the old answer and up to two after it. The hidden indicator sent one unwanted run. A late step during selected-trade playback requested data through the trade's head.

With the fix, a visible indicator sends one live refresh within four simulated seconds before any old answer. At 30 simulated seconds after the late open, frame or refusal, the count stays one. No extra run starts during trade playback. A hidden indicator sends zero. The flag-off path still waits. `forgets a step on layout replacement and leaves its reused key alone on exit` checks cleanup and a new explicit run.

## Checks

**169/169** targeted tests passed in 6 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 rule. Both `tsc --noEmit` checks passed before each commit. Paths start at `src/app/features/chart-analysis/`.

- `pages/chart-analysis-page/` · `chart-analysis-page.live.spec.ts` 30, `chart-analysis-page.runs.spec.ts` 94.
- `replay/` · `replay-controller.c23.spec.ts` 10, `replay-isolation.spec.ts` 1, `replay-script-sessions.spec.ts` 7.
- `scripts/` · `live-bar.spec.ts` 27.

## Risk and handoff

An active same-series reload still has its existing fallback. Check exit and rapid re-entry in the combined run, including an unanswered request and a subsequent fresh run on the same key. The integrator owns combined builds, components, mocked browser checks, visuals, accessibility and performance.
