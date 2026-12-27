# C25 and C39 · Preserve newer Pine frames across reconnects

Review `1f9377c0caf2d137e3cbd485da54b6f43b218594` on `origin/wip/feat/chart-readability` with `chart-readability` enabled. Flag defaults and live order paths are unchanged.

The page checks the session ID on a resync response and compares its sequence with the last push already applied. It ignores a late or duplicate delta and treats an unchanged response as a sign of life. A reset for the current session still ends it. A newer response can still bridge a gap in pushes.

At `898fc21f`, `reconciles a late warm read with a newer Pine push (%s)` failed 5/114 in `chart-analysis-page.runs.spec.ts`. A response to a GET from sequence 3 could replace bars and plots after sequences 4 and 5 had arrived. An unchanged empty reply and a reset for a different ID ended the current session.

After the fix the five cases retain the exact run at sequence 5, bar close and plot value 3. No session ends and no refresh is requested. A catch-up to 7 updates the close and plot to 9. The genuine reset ends one session and schedules one refresh. Flag off retains the previous behavior.

## Checks

**175/175** targeted tests passed in 5 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 rule. Both `tsc --noEmit` checks passed before each commit.

- `src/app/features/chart-analysis/pages/chart-analysis-page/` · `chart-analysis-page.live.spec.ts` 30, `chart-analysis-page.runs.spec.ts` 114, `chart-catch-up.spec.ts` 9.
- `src/app/features/chart-analysis/scripts/` · `realtime-truth.spec.ts` 9, `warm-sessions.spec.ts` 13.

## Risk and handoff

Verify pushes while the GET is pending and a real session reset in the mocked integration run. The chart continues to treat a reset of its own session as authoritative. The integrator owns the combined build, component, mocked browser, visual, accessibility and performance checks.
