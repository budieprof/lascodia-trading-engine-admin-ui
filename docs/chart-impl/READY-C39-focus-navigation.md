# C39 · Cancel the entire date or replay jump with the history page

Review `d0399b9d9f2f3b417e2e4e184d44f7a125947914` on `origin/wip/feat/chart-readability`. The change is behind `chart-readability`. Defaults, flag-off behaviour, liveQuote, ticket, ladder and order lines are unchanged.

A cancelled page could leave its caller paging through a different chart. Date jumps, replay starts and replay re-anchoring now check the original load and reader after each wait and before applying the result. A round trip to the same symbol and interval still replaces the load. The selected-trade path is unchanged.

## Evidence

**584/584** targeted tests in 14 files passed. Each ran separately with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Paths are relative to `src/app/features/chart-analysis/`. Both `tsc --noEmit` checks passed with `tsconfig.app.json` and `tsconfig.spec.json` before the commit.

- `pages/chart-analysis-page/` · `chart-analysis-page.route.spec.ts` 165, `chart-candle-recovery.spec.ts` 132, `chart-session-store.spec.ts` 9, `chart-synthetic-recovery.spec.ts` 95, `chart-analysis-page.history.spec.ts` 4, `chart-catch-up.spec.ts` 9, `chart-secondary-recovery.spec.ts` 78, `chart-page-sections.spec.ts` 40.
- `datafeed/` · `quality/request-sequencer.spec.ts` 15.
- `workspace/` · `modes/focus-session.spec.ts` 3.
- `replay/` · `replay-controller.spec.ts` 8, `replay-controller.c23.spec.ts` 10, `replay-cursor.spec.ts` 10, `replay-navigation.spec.ts` 6.

Before the change, 10/165 page tests failed on `8eabd6b1`. Six cases started a fourth candle read. Two restarted replay after a round trip and two changed the viewport after a reader change. Both symbol and interval controls reached the requested opening over two valid history pages. The corrected page spec passed 165/165 again after adding two missing host methods to the fixture. [REPORT](REPORT.md) lists the test names.

## Risks

The guard depends on a fresh `requested` object per main load and the existing recovery scope. In the combined gate, keep the temporary page pending until after Return, then resolve it. Check the date window, replay head, error messages and network log.
