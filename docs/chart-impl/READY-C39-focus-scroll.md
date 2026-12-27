# C39 · Scroll back again after leaving Focus

Review `8eabd6b1be1c6369a11db47db4da62d8096c9fda` on `origin/wip/feat/chart-readability`. The change is behind `chart-readability`. Defaults, flag-off behaviour, liveQuote, ticket, ladder and order lines are unchanged.

The chart host waits for an acknowledgement before another drag can ask for older bars. On a switched Return the page now releases that wait if it replaced a busy chart. Both successful restores and reader changes release it. The cancelled request cannot complete a later scroll.

## Evidence

**483/483** targeted tests in 8 files passed. Each ran separately with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Paths are relative to `src/app/features/chart-analysis/`. Both `tsc --noEmit` checks passed with `tsconfig.app.json` and `tsconfig.spec.json` before the commit.

- `pages/chart-analysis-page/` · `chart-analysis-page.route.spec.ts` 153, `chart-candle-recovery.spec.ts` 132, `chart-session-store.spec.ts` 9, `chart-synthetic-recovery.spec.ts` 95, `chart-analysis-page.history.spec.ts` 4, `chart-catch-up.spec.ts` 9, `chart-secondary-recovery.spec.ts` 78.
- `workspace/` · `modes/focus-session.spec.ts` 3.

Before the fix, 4/153 page tests failed on `27cbe02f`. The host received zero acknowledgements after a symbol or interval switch, with either the same or a changed reader. An initial change to the session store also acknowledged an unrelated replacement twice. The existing `does not latch an empty page after A → B → A or release the new page early` caught it. The final change is confined to the page.

The page now sends one acknowledgement and zero requests on Return. The next explicit scroll reads through the oldest EURUSD opening minus 1 ms. A changed reader sees an empty chart and no further read. A late empty page during the next scroll leaves loading true and the history boundary open until the correct page arrives. [REPORT](REPORT.md) lists the test names.

## Risks

The unit tests count the host callback. In the combined mocked browser gate, drag to the left edge again after Return to confirm that the actual chart accepts it and that restoring the viewport triggers no candle POST.
