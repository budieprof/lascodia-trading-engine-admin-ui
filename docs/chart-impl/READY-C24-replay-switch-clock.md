# C24 · Preserve the replay clock across an interval change

Review `3844202a843f57ddd874fc228d1b64e23e252754` on `origin/wip/feat/chart-readability` with `chart-readability` on. Flag defaults and live order paths are unchanged.

The page captures both the UTC opening for the next chart and the clock that bounds it. The navigator takes the candle containing that opening only if the candle closed by the old clock. Otherwise it selects the preceding close. A missing predecessor pauses the clock without carrying a tape and uses the existing history pager after the main load releases its busy state. Losing the reader, leaving replay or changing the clock retires the lookup.

In `chart-analysis-page.route.spec.ts` 7/345 failed on `199352bb`. The previous anchor assertion now checks both the opening and exact clock.

- `selects a closed hour on a longer interval in %s` · Bar and tick replay at 10:30 UTC on 15m had advanced to 11:00 on 1h. They now show the 09:00 opening ending at 10:00. The first two loads suffice.
- `keeps the original opening when switching to a shorter interval in %s` · Both controls kept the 09:00 opening on 15m, ending 09:15.
- `withholds the unfinished first hour until older bars arrive (%s)` · All five previously showed the 10:00 candle early and omitted the older read. With only the 10:00 and 11:00 openings loaded, the cursor has no closed head while waiting. One additional page can supply 09:00. Exhaustion, failure or loss of reader yields no incomplete candle. Exit stays live. No recording or intrabar request.

## Evidence

**403/403** targeted tests passed in 9 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 rule. Both `tsc --noEmit` checks passed before the commit. Paths start at `src/app/features/chart-analysis/`.

- `pages/chart-analysis-page/` · `chart-analysis-page.history.spec.ts` 4, `chart-analysis-page.route.spec.ts` 345, `chart-session-store.spec.ts` 9.
- `replay/` · `replay-controller.c23.spec.ts` 10, `replay-controller.spec.ts` 8, `replay-cursor.spec.ts` 10, `replay-navigation.spec.ts` 6, `tick-replay.spec.ts` 8.
- `workspace/modes/` · `focus-session.spec.ts` 3.

## Risk and handoff

While no closed candle exists the chart uses the existing paused tick clock and reports absent history. It can remain paused after an exhausted or failed page. Check the clock, warning, paper reset and subsequent navigation in the integrated view. The integrator owns combined builds, components, mocked browser checks, visual comparisons, axe and performance.
