# C39 · Remove an invalid ratio while the numerator is late

Review `3f5d234e4aef1c4fbe0e39ce73f47cd34419fadb` on `origin/wip/feat/chart-readability`. The change is behind `chart-readability`. Flag defaults, liveQuote, ticket, ladder, order lines, Pine and request paths are unchanged.

A missing numerator left tick-only candles in place even when the divisor’s recorded range reached or crossed zero. The recovery join now withdraws those candles immediately. The missing-market message stays until the late history arrives.

## Evidence

**334/334** targeted tests passed across 6 files. Each ran separately with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Paths are relative to `src/app/features/chart-analysis/`. Both `tsc --noEmit` checks passed with `tsconfig.app.json` and `tsconfig.spec.json` before the commit.

- `pages/chart-analysis-page/` · `chart-synthetic-recovery.spec.ts` 95, `chart-analysis-page.route.spec.ts` 112, `chart-secondary-recovery.spec.ts` 78.
- `datafeed/` · `aggregate.spec.ts` 10, `session-bars.spec.ts` 32.
- `compare/` · `synthetic.spec.ts` 7.

With the tests on `540ce4ad`, 1/112 page cases and 2/95 synthetic recovery cases failed. The previous version kept invalid 1m, 1h and 2h candles. The new checks cover an exact zero, a move through zero and a low of zero. The hourly chart retained the last valid close of 2.5 even after another push. The next valid 1m closed at 5 and cleared the waiting message. [REPORT](REPORT.md) lists the test names.

## Risks

The check depends on the reported divisor range. While the divisor itself is missing, that range is unknown. Verify the missing-market message and omission on the combined mocked chart before rollout.
