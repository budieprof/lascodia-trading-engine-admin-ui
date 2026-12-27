# C25 and C39 · Check candle access on live Pine updates

Review `8d4f9586dd48b9efecc0274d7169859d0e20a40c` on `origin/wip/feat/chart-readability` with `chart-readability` enabled. Flag defaults and live order paths are unchanged.

The chart checks the owner of a warm Pine calculation before it accepts a pushed frame, handles a reset, asks for missing frames or acts on a late hub join or frame response. This covers the interval before the page’s scope effect cancels the old work.

At `b361bbc8`, `checks the warm Pine reader before the page can cancel the session (%s)` in `chart-analysis-page.runs.spec.ts` failed 10/145 cases. A new reader could receive a late plot, request a catch-up, or end and retry a session while processing a reset or a failed read.

All ten cases retain the original result by identity, produce zero repaint findings and make zero new frame, full run, retry, end or unsubscribe calls after access changes. The original reader and flag-off controls each apply sequence 4 and plot value 7.

## Checks

**635/635** targeted tests passed in 5 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 rule. Both `tsc --noEmit` checks passed before each commit.

- `src/app/features/chart-analysis/pages/chart-analysis-page/` · `chart-analysis-page.live.spec.ts` 30, `chart-analysis-page.route.spec.ts` 438, `chart-analysis-page.runs.spec.ts` 145.
- `src/app/features/chart-analysis/scripts/` · `realtime-truth.spec.ts` 9, `warm-sessions.spec.ts` 13.

## Risk and handoff

This check protects incoming frames. The page still owns cancellation and detached-session cleanup. Verify a reconnect on an unchanged reader and a permission change during catch-up. The integrator owns the combined build, component, mocked browser, visual, accessibility and performance checks.
