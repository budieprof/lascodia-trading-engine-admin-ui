# C24 · Resume Pine after the first replay close

Review `199352bbb5dbfe83b948b25505b0d8c57625c54b` on `origin/wip/feat/chart-readability` with `chart-readability` on. Flag defaults and live order paths are unchanged.

Explicit scripts stopped because the chart has no closed candle for the selected series retain their latest inputs. The page's replay effect resumes them once on the first eligible candle or replay exit. This includes scripts whose initial request had yet to land. Removal, supersession, layout replacement and teardown discard the deferred work. Explicit editor updates retain their existing failure handling. Focus Return and local trade replay stay request-free.

In `chart-analysis-page.runs.spec.ts`, 7/49 failed with the existing page effects extracted unchanged. Three additional controls brought the total to 52. The fixture runs the page effects through Angular TestBed with a real scheduler, replay controller and script engine and simulated transport.

- `resumes each stopped script once %s` · All six symbol and interval cases previously sent zero of two expected requests. Each now sends exactly one per key for the selected series, with inputs 7 and 3 and no remaining failure. With history already closed the request ends at 10:00 or 10:30 UTC. Advancing to the first close ends at 11:00 or 10:45. Only exit permits a live end. No earlier request, including over five seconds of simulated waiting.
- `resumes a first run without a switch and never restarts a removed script` · Only the existing script resumed before the fix. The first run now resumes too and the removed key stays absent.
- Added controls for no switch, a previous series closing during loading, unanswered transport with superseded inputs, and layout replacement. The latest inputs ran once through ten seconds of simulated time.

## Evidence

**482/482** targeted tests passed in 11 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 rule. Both `tsc --noEmit` checks passed before the commit. Paths start at `src/app/features/chart-analysis/`.

- `pages/chart-analysis-page/` · `chart-analysis-page.editor.spec.ts` 10, `chart-analysis-page.live.spec.ts` 30, `chart-analysis-page.route.spec.ts` 336, `chart-analysis-page.runs.spec.ts` 52, `chart-analysis-page.strategy.spec.ts` 5.
- `replay/` · `replay-isolation.spec.ts` 1, `replay-script-sessions.spec.ts` 7.
- `scripts/` · `live-bar.spec.ts` 27, `script-run-state.spec.ts` 6, `script-status.spec.ts` 5.
- `workspace/modes/` · `focus-session.spec.ts` 3.

## Risk and handoff

The retry is in memory. A real script error still needs its normal correction. Verify the chip message, delayed answers and request counts on both series changes. Review with the first-bar commits and the clock limits. The integrator owns combined builds, components, mocked browser checks, visual comparisons, axe and performance.
