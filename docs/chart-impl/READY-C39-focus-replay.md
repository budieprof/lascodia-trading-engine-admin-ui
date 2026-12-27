# C39 · Restore the original replay time and the oldest loaded opening

Review `a267357abdb5a089f7f6c8c51b1bd2ab2acbf307` on `origin/wip/feat/chart-readability`. The change is behind `chart-readability`. Defaults, flag-off behaviour, liveQuote, ticket, ladder and order lines are unchanged.

The page now captures replay alongside its accepted candles. After a different series has loaded, Return uses the original UTC opening, retains the partial bar’s minutes or loaded tick recording and skips the usual prefetch. Only the original bar objects can recover partial data. An exited replay stays closed and a changed reader gets no saved data. The replay-head effect skips Pine reruns during Return.

## Evidence

**715/715** targeted tests in 22 files passed. Each ran separately with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Paths are relative to `src/app/features/chart-analysis/`. Both `tsc --noEmit` checks passed with `tsconfig.app.json` and `tsconfig.spec.json` before the commit.

- `pages/chart-analysis-page/` · `chart-analysis-page.route.spec.ts` 175, `chart-candle-recovery.spec.ts` 132, `chart-session-store.spec.ts` 9, `chart-synthetic-recovery.spec.ts` 95, `chart-analysis-page.history.spec.ts` 4, `chart-catch-up.spec.ts` 9, `chart-secondary-recovery.spec.ts` 78, `chart-page-sections.spec.ts` 40, `chart-analysis-page.runs.spec.ts` 37, `chart-analysis-page.live.spec.ts` 30.
- `datafeed/` · `quality/request-sequencer.spec.ts` 15.
- `workspace/` · `modes/focus-session.spec.ts` 3.
- `replay/` · `replay-controller.spec.ts` 8, `replay-controller.c23.spec.ts` 10, `replay-cursor.spec.ts` 10, `replay-navigation.spec.ts` 6, `replay-isolation.spec.ts` 1, `tick-replay.spec.ts` 8, `cut/information-cut.spec.ts` 21, `cut/chart-projections.spec.ts` 8, `paper-broker.spec.ts` 12, `replay-status.spec.ts` 4.

Before the fix, 4/169 page tests failed on `d0399b9d`. With both charts extended on the left, the 04:00 UTC opening came back at 10:00 after a symbol switch or 06:00 after an interval switch. Both partial bars lost the 06:01 cutoff. The first version also lost the recorded tick in 1/8 tick tests. [REPORT](REPORT.md) gives the test names.

The restored 120 chart now starts at 00:00 UTC and retains its known history boundary, 04:00 closed opening and 06:00 cutoff. Its partial replay restores the 06:01 cutoff and the same visible bar values. The tick fixture retained its exact clock and recording with one total history call. Return added zero candle or recording reads.

## Risks

Only loaded data is held. Tick playback with no tape yet falls back to closed bars. As for a normal series change, paper trades priced on a different series are cleared. Confirm Pine and linked panes at the cutoff in the combined browser gate. Apply the step follow-up with this change for playback in progress. The operator’s 09:15 refresh case is separate.
