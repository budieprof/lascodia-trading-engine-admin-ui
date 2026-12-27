# C39 · Stop one-minute recovery when a close never arrives

The operator accepted `b04df4a002d58dfe75a34ba1b4d82f51901ae684` with `b5835298` at 10:36 on `origin/wip/feat/chart-readability`. They ship only together. This closes item 1 of the 10:20 review.

With `chart-readability` on, the real M1 chart stops retrying a known gap after three successful reads from the same confirmed opening with no progress. A failed or null answer consumes no attempt. An empty successful answer counts when a later close already proves the gap. Cursor progress, another Focus Return, showing the tab or either hub reconnecting starts a fresh count. A quiet read without a known gap still finishes immediately.

The existing scheduler owns all retries. The limit clears only pending recovery. It leaves the candle built from ticks provisional and preserves the confirmed cursor. There is no new timer, request on Return, flag change or change to live order paths.

## Evidence

**818/818** targeted tests passed in 17 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 rule. The app and spec type checks passed with `tsc --noEmit` before the commit. Paths start at `src/app/features/chart-analysis/`.

- `datafeed/` · `aggregate.spec.ts` 10, `candle-feed.spec.ts` 49, `candle-reader.spec.ts` 21, `candle-recovery-pages.spec.ts` 16, `forming-bar.spec.ts` 15, `live-tick.spec.ts` 7, `minute-prints.spec.ts` 3.
- `datafeed/quality/` · `request-sequencer.spec.ts` 15.
- `pages/chart-analysis-page/` · `chart-analysis-page.live.spec.ts` 30, `chart-analysis-page.route.spec.ts` 319, `chart-candle-recovery.spec.ts` 132, `chart-catch-up.spec.ts` 9, `chart-scheduler.spec.ts` 3, `chart-secondary-recovery.spec.ts` 82, `chart-session-store.spec.ts` 9, `chart-synthetic-recovery.spec.ts` 95.
- `workspace/modes/` · `focus-session.spec.ts` 3.

With the eight new page cases on `67a1c425`, 7/319 failed in `chart-analysis-page.route.spec.ts` under `C39 scheduled 1m recovery after Focus Return`. Each failure was an extra `minuteBarsSince` read. The late-close control already passed. The fixture uses the page, scheduler, catch-up listeners and candle reader with fake time and mocked transports.

- `stops after three unchanged reads without confirming 5001, then recovers on reconnect` · After the first read advanced to 5000, three more recovered later closes through 5005. There were zero further reads over eight simulated hours. Minute 5001 retained its tick price 1.28. The live price moved from 1.31 to 1.32. Reconnect read from 5000 plus 1 ms, filled 5001 and confirmed through 5006 without replacing 1.32.
- `counts only successful reads when 5001 %s on the third` · Both cases interleave an HTTP 500 and null answer with three successful reads. A close on the third success confirmed through 5003. When it stayed missing the cursor remained at 5000.
- `allows three more unchanged reads after %s` · Five cases cover progress to another gap, Return, tab show, trading reconnect and scripting reconnect. After two stalls each reset allowed exactly three more unchanged reads.

## Risk and handoff

A close stored after the limit can remain provisional until a later recovery or reload. Persistent transport failures remain eligible on the normal schedule. The 10:36 follow-up covers the separate case of a minute still open when the tab returns or a hub reconnects. Its earlier high or low may be missing. No browser or build ran here. The integrator owns the combined checks including request safety, rendered fidelity and performance.
