# C39 · Recover a tick-only minute when a later close arrived first

Review `b58352986e98d4a09df01d723bc4026cd3f76fd6` on `origin/wip/feat/chart-readability`. The change uses `chart-readability`. Flag defaults and all order paths are unchanged.

Real one-minute charts now finish a pending recovery only once the confirmed opening catches up to the last closed row seen. A successful quiet reply still finishes when there is no known hole. The existing visible live poll handles missing history. Neither Return nor a display action starts a new read.

## Evidence

**807/807** targeted tests passed in 21 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 rule. Both `tsc --noEmit` checks passed with `tsconfig.app.json` and `tsconfig.spec.json`. Paths start at `src/app/features/chart-analysis/`.

- `datafeed/` · `aggregate.spec.ts` 10, `candle-feed.spec.ts` 49, `candle-reader.spec.ts` 21, `candle-recovery-pages.spec.ts` 16, `forming-bar.spec.ts` 15, `live-tick.spec.ts` 7, `live-tick.wick.spec.ts` 7, `minute-prints.spec.ts` 3.
- `datafeed/quality/` · `request-sequencer.spec.ts` 15.
- `pages/chart-analysis-page/` · `chart-analysis-page.history.spec.ts` 4, `chart-analysis-page.live.spec.ts` 30, `chart-analysis-page.route.spec.ts` 279, `chart-candle-recovery.spec.ts` 132, `chart-catch-up.spec.ts` 9, `chart-scheduler.spec.ts` 3, `chart-secondary-recovery.spec.ts` 82, `chart-session-store.spec.ts` 9, `chart-synthetic-recovery.spec.ts` 95.
- `replay/` · `replay-controller.c23.spec.ts` 10, `replay-controller.spec.ts` 8.
- `workspace/modes/` · `focus-session.spec.ts` 3.

On `8cd849ee`, five of 279 tests in `chart-analysis-page.route.spec.ts` failed.

- `recovers a missing tick-only minute after a later close arrived first (%s)` · timer, replay, empty and older answers stopped after one read. A reconnect that repeated the later close stopped after two. The real reader and scheduler now retry at the confirmed cursor plus 1 ms after minute 5002 arrives ahead of 5001. The cursor stays at 5000 until the complete response through 5003. The test compares every restored OHLC, UTC, volume and spread field, retains the newer 1.31 price and sees no extra reads over two further polls. It also verifies the 300 ms reconnect delay and two quiet minutes in replay.
- `retires a delayed one-minute close on %s change` · changing the reader, losing permission or loading a replacement stops retries. Existing quiet-market controls still pass.

## Risks and combined checks

A tick-only minute that never receives a stored close can keep the current recovery pending. It can cause one further read per visible live minute, potentially paged, until the history catches up or the selection or access changes. Monitor the read count in the combined mocked run. Include empty and older responses, then a complete answer, and verify that normal 1m polling remains idle once caught up.
