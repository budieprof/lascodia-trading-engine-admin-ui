# C39 · Recheck the candle reader between minute pages

Review `434a63966b71237f6a073e933fe826e28c37f842` on `origin/wip/feat/chart-readability`. Main, split and comparison recovery behind `chart-readability` now pass their live selection check into the minute reader. The legacy two-argument call and the synthetic pair’s shared cutoff and preceding-minute rules are unchanged. No flag, order, storage or style changes.

An answer can arrive after the access signals change but before Angular runs the effect that cancels the request. The feed now checks the active reader, permission and chart ownership after each page, before using it or asking for more. A shared read stays active while one eligible owner remains.

## Evidence

**830/830** targeted tests in 25 files passed. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 operator rule. Both `tsc --noEmit` checks passed with `tsconfig.app.json` and `tsconfig.spec.json` before the code commit. Paths start at `src/app/features/chart-analysis/`.

- `pages/chart-analysis-page/` · `chart-analysis-page.compare.spec.ts` 20, `chart-analysis-page.history.spec.ts` 4, `chart-analysis-page.live.spec.ts` 30, `chart-analysis-page.route.spec.ts` 230, `chart-candle-recovery.spec.ts` 132, `chart-catch-up.spec.ts` 9, `chart-scheduler.spec.ts` 3, `chart-secondary-recovery.spec.ts` 82, `chart-session-store.spec.ts` 9, `chart-synthetic-recovery.spec.ts` 95, `secondary-candle-reader.spec.ts` 3.
- `datafeed/` · `aggregate.spec.ts` 10, `candle-feed.spec.ts` 49, `candle-reader.spec.ts` 21, `candle-recovery-pages.spec.ts` 16, `forming-bar.spec.ts` 15, `live-tick.spec.ts` 7, `live-tick.wick.spec.ts` 7, `minute-prints.spec.ts` 3, `session-bars.spec.ts` 32, `session-calendar.spec.ts` 20.
- `workspace/modes/` · `focus-session.spec.ts` 3.
- `datafeed/quality/` · `request-sequencer.spec.ts` 15.
- `compare/` · `synthetic.spec.ts` 7.
- `replay/` · `replay-controller.spec.ts` 8.

Before the change on `b3b4abef` the mocked service received an extra request in nine cases.

- `chart-analysis-page.route.spec.ts` · 6/230 failed in `sends no second minute page if %s changes before the cancellation effect runs`. Changing the person or organisation, permission, page lifetime, replay state, symbol or interval left four calls including the two initial loads. All six now stop at three. The confirmed cursor and held array are unchanged. An account list filling for the same reader still permits both pages.
- `chart-secondary-recovery.spec.ts` · 3/82 failed in `rechecks the split and comparison before paging again after a change of %s`. Losing permission, changing reader and removing both charts each sent a second request. Each now stops at one. With a comparison still open, both pages complete and the comparison receives the last recovered close.

Four exact call assertions now require the selection callback as well as the original symbol, start and abort signal. All legacy argument checks still apply.

## Risks

The first request can already have reached the transport before a change. Its reply cannot start another page after the reader is lost. Verify in the combined mocked browser run with the first response delayed and both flag states.
