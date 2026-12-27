# C39 · Retire pending steps and the temporary chart’s play timer

Review `5594dc4104636cf2276651cab2025d2209212de1` on `origin/wip/feat/chart-readability`. The change is behind `chart-readability`. Defaults, flag-off behaviour, liveQuote, ticket, ladder and order lines are unchanged.

When Return replaces another chart, the restored replay is paused. It gets a fresh set of pending minute reads. A step waiting on the old set can finish without moving the new cursor, clearing a new read for the same UTC opening or blocking the user’s next step. Staying on the original chart leaves playback alone.

## Evidence

**318/318** targeted tests in 14 files passed. Each ran separately with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Paths are relative to `src/app/features/chart-analysis/`. Both `tsc --noEmit` checks passed with `tsconfig.app.json` and `tsconfig.spec.json` before the commit.

- `pages/chart-analysis-page/` · `chart-analysis-page.route.spec.ts` 183, `chart-analysis-page.history.spec.ts` 4, `chart-page-sections.spec.ts` 40.
- `workspace/` · `modes/focus-session.spec.ts` 3.
- `replay/` · `replay-controller.spec.ts` 8, `replay-controller.c23.spec.ts` 10, `replay-cursor.spec.ts` 10, `replay-navigation.spec.ts` 6, `replay-isolation.spec.ts` 1, `tick-replay.spec.ts` 8, `cut/information-cut.spec.ts` 21, `cut/chart-projections.spec.ts` 8, `paper-broker.spec.ts` 12, `replay-status.spec.ts` 4.

On `a267357a`, 8/183 page cases failed. Both symbol and interval switches reproduced all four issues. The stale step advanced the replay clock by two hours. A new step could not run while that old step waited. A matching opening resulted in three reads instead of two. The timer also requested minutes after Return. [REPORT](REPORT.md) lists the test names.

The delayed response now leaves the 06:00 cutoff unchanged. A fresh step advances exactly one bar. The shared opening has one request per chart and the restored chart shows no pending minutes after completion. One second of simulated timer time after Return triggered zero minute reads.

## Risks

An already issued transport request may still finish. Its result is ignored. Resume is explicit after returning from a different chart. Check the pause indicator, linked ranges and network log in the combined mocked run, including a switch back while minutes are pending.
