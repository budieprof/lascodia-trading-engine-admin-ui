# C24 · Tick replay before the first loaded candle closes

Review `d58f6474c48d257f80beb742a10f5a56eb680ac0` on `origin/wip/feat/chart-readability`. The change uses `chart-readability`. Flag defaults and live order paths are unchanged.

Review with `6d6acf04`. Before any candle closes, a tick head has zero closed bars. The chart shows a partial candle only when the recording contains ticks at or before that instant. Pine and the replay status have no last closed bar. A series change carries the clock across without taking the recording to the other chart. Focus restores the original recording or interrupted clock only with its held bars. An interrupted read stays paused and offers a new jump.

Turning Ticks off here pauses at the current instant. The panel explains how a forward step switches to the first whole bar. A second press, back step or jump cancels the pending switch. Normal bar mode retains its one-bar minimum.

## Evidence

**511/511** targeted tests passed in 19 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 rule. The app and spec type checks passed with `tsc --noEmit` before the commit. Paths start at `src/app/features/chart-analysis/`.

- `pages/chart-analysis-page/` · `chart-analysis-page.history.spec.ts` 4, `chart-analysis-page.route.spec.ts` 311, `chart-analysis-page.runs.spec.ts` 41, `chart-page-sections.spec.ts` 40, `chart-session-store.spec.ts` 9.
- `replay/cut/` · `chart-projections.spec.ts` 8, `information-cut.spec.ts` 21.
- `replay/` · `paper-broker.spec.ts` 12, `replay-bookmarks.spec.ts` 4, `replay-controller.c23.spec.ts` 10, `replay-controller.spec.ts` 8, `replay-cursor.spec.ts` 10, `replay-isolation.spec.ts` 1, `replay-navigation.spec.ts` 6, `replay-script-sessions.spec.ts` 7, `replay-selection.spec.ts` 4, `replay-status.spec.ts` 4, `tick-replay.spec.ts` 8.
- `workspace/modes/` · `focus-session.spec.ts` 3.

With the new page cases and production code at `6d6acf04`, 23/307 tests failed in `chart-analysis-page.route.spec.ts`. Four additional controls brought this file to 311 cases.

- `ignores the stored first bar and future ticks with the recording %s` · Five cases. The stored candle was visible without any tick or Pine could see its close. Changing future prices from 90 to 900 now gives identical output at 10:40 UTC. Pending, failed, empty and future-only recordings show no candle. One revealed tick gives OHLC 1.23 and volume 1. At 11:00 the original closed bar becomes available.
- `requires a forward step to leave Ticks before the first close (%s)` · All five previously exposed the stored close immediately. A forward step now reveals exactly one closed bar. Cancellation and a late reply are covered separately.
- `a %s jump to the first opening cancels a pending switch to bars` · Three cases for the bookmark instant, previous decision and previous fill keep the tick clock at the first opening.
- `restores the first tick clock without revealing the full bar or rereading history (%s)` · Ten cases across symbol and interval changes. The earlier filter was `returns to the first tick clock without revealing the full bar or rereading a %s recording`. The clock now stays at 10:40 UTC with exclusive cutoff 10:40:00.001. The five recording states each used two chart loads, two recording reads for start and seek, no intrabar calls and no additional reads on Return. A late answer cannot revive the tape. Permission loss discards it on both switches.

## Risks and combined checks

This covers the first-bar work already underway when the operator sent the 10:20 note. It does not close the separate pending or failed interval-load issue. While that request is unresolved, the view can still use the newly selected interval for older bars. Hold combined acceptance until that has been checked. In the mocked browser verify the empty chart clears any previously drawn values, the prompt is visible and keyboard and pointer steps agree. Compare linked cuts, Pine hashes and request counts. The flag-off fallback stays unchanged.
