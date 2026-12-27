# C39 · Preserve the later delivery at equal UTC times

Review `b03efdb1d7f93a17c4c40aaa64090e44db59fe1b` on `origin/wip/feat/chart-readability` after `f5c5ee42`. This addresses item 2 of the 07:26 review behind `chart-readability`. Flag defaults and the order path are unchanged.

When a session becomes known, the main chart skips buffered prices at or before the last applied timestamp held at the start of restoration. This keeps an older delivery from replacing a price already on the chart or widening its wick. Equal timestamps inside one buffer retain their order. A subsequent live push at the same time still moves the close.

## Evidence

**418/418** targeted unit tests passed in 14 files. Ran `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` serially. Paths are relative to `src/app/features/chart-analysis/`. Both `tsc --noEmit` checks passed with `tsconfig.app.json` and `tsconfig.spec.json` before the commit.

- `pages/chart-analysis-page/` · `chart-candle-recovery.spec.ts` 89, `chart-session-store.spec.ts` 9, `chart-synthetic-recovery.spec.ts` 93, `chart-analysis-page.live.spec.ts` 30, `chart-analysis-page.route.spec.ts` 84, `chart-catch-up.spec.ts` 8.
- `datafeed/` · `session-bars.spec.ts` 32, `minute-prints.spec.ts` 3, `aggregate.spec.ts` 10, `candle-recovery-pages.spec.ts` 16, `session-calendar.spec.ts` 20, `live-tick.spec.ts` 7, `live-tick.wick.spec.ts` 7, `feed-age.spec.ts` 10.

On `f5c5ee42` one of 89 cases failed. Trading hours arrived during the rollover read. Buffered prices changed the later 1.26 close to 0.75 and widened the range to 0.75–1.44. The fixture now holds 1.00–1.26 and closes at 1.26. A later push at that timestamp closes at 1.18. The separate buffer-only case retains 0.75–1.44 with the last delivery at 1.26.

## Risks

UTC timestamps alone cannot order equal-time prices. This relies on the buffered deliveries having arrived before the live price that opened the period. Confirm the calendar and push ordering in the combined mocked-engine gate. Operator review is pending.
