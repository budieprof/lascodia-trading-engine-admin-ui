# C39 · Date and replay choices during candle loads

Review `2732307ce253937ec25f65820dcda69209e6984e` on `origin/wip/feat/chart-readability`. The change uses `chart-readability`. Flag defaults and all order paths are unchanged.

A date jump or replay start belongs to its main load, signed-in reader and access version. It can wait for the first candles, use the retained series after a transient error or continue paging while the account list fills. The first usable page applies a waiting choice once. A date before available history shows the oldest bars with a warning. Scroll-back by dragging retains its own cancellation rules.

Review this together with `d0399b9d` under the 09:53 operator note.

## Evidence

**693/693** targeted tests passed in 15 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 rule. Both `tsc --noEmit` checks passed with `tsconfig.app.json` and `tsconfig.spec.json`. Paths start at `src/app/features/chart-analysis/`.

- `datafeed/` · `candle-feed.spec.ts` 49, `candle-reader.spec.ts` 21, `candle-recovery-pages.spec.ts` 16.
- `datafeed/quality/` · `request-sequencer.spec.ts` 15.
- `pages/chart-analysis-page/` · `chart-analysis-page.history.spec.ts` 4, `chart-analysis-page.live.spec.ts` 30, `chart-analysis-page.route.spec.ts` 258, `chart-candle-recovery.spec.ts` 132, `chart-page-sections.spec.ts` 40, `chart-session-store.spec.ts` 9, `chart-synthetic-recovery.spec.ts` 95, `secondary-candle-reader.spec.ts` 3.
- `replay/` · `replay-controller.c23.spec.ts` 10, `replay-controller.spec.ts` 8.
- `workspace/modes/` · `focus-session.spec.ts` 3.

On `c27e0741`, eight of 253 tests failed in `chart-analysis-page.route.spec.ts` before the fix.

- `uses retained candles for %s after a 500 refresh` and `applies a queued %s once the first candles arrive` both missed the range for date and replay.
- `keeps the first date across %s` lost the choice made before loading or across a retry when accounts arrived.
- `continues %s paging when the account list fills and warns at the oldest bar` stopped both jumps. Each now finishes after three reads including the initial load, with one warning and one range containing the oldest bar.

The final 258 include 18 new tests. The other ten check replacement, a previous symbol, reader and permission loss, refusal and destruction.

## Risks and combined checks

An in-range date now uses the available bars without loading more history just to pad its window. A deferred jump still needs usable bars for the requested series. In the combined mocked browser, check the chart clock and viewport with both flag states, including a 500, a late account list, a refusal, Return and history exhaustion. Confirm that no display control sends a write.
