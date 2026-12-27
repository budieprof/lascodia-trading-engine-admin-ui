# C25 and C39 · Keep warm frames with their Pine calculation

Review `6a0b3f95998def91f7fb99eaa118286238c4deb8` on `origin/wip/feat/chart-readability` with `chart-readability` enabled. Flag defaults and live order paths are unchanged.

A repeated selection of the same symbol and interval can finish a new Pine calculation before the candles arrive. When Return restores an earlier calculation, the page detaches the newer warm session locally and cancels its frame read. A pending full run on the restored series can still finish.

At `657948eb`, `retires temporary Pine work locally on Return (%s)` failed 4/403 cases in `chart-analysis-page.route.spec.ts`. On both symbol and interval switches, with the reload pending or failed, the replacement calculation with length 12 retained a frame subscription after the original result with default inputs returned. A late reset sent one session end, one unsubscribe and one full run.

All four now preserve the saved object, cancel the in-flight frame read and ignore the reset. Ten seconds on the fake clock add zero full runs, candle reads or cleanup requests. Disposal releases the detached session once.

## Checks

**582/582** targeted tests passed in 6 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 rule. Both `tsc --noEmit` checks passed before each commit.

- `src/app/features/chart-analysis/pages/chart-analysis-page/` · `chart-analysis-page.editor.spec.ts` 10, `chart-analysis-page.live.spec.ts` 30, `chart-analysis-page.route.spec.ts` 403, `chart-analysis-page.runs.spec.ts` 123.
- `src/app/features/chart-analysis/scripts/` · `warm-sessions.spec.ts` 13.
- `src/app/features/chart-analysis/workspace/modes/` · `focus-session.spec.ts` 3.

## Risk and handoff

Session cleanup can wait until another full run or page disposal. Verify reconnects after repeated selections with different Pine inputs. The integrator owns the combined build, component, mocked browser, visual, accessibility and performance checks.
