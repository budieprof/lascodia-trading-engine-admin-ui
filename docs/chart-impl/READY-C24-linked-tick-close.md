# C24 · Linked candle close at the tick clock

Review `6fd20ed199801009386fd00ff18cfc505236fc82` on `origin/wip/feat/chart-readability` with `chart-readability` enabled. Flag defaults and live order paths are unchanged.

The main cursor and linked bars, finer folds, indicator values and Pine reports agree on the instant of a candle close. A tick belongs to the visible recording as soon as it occurs. Its inclusive timestamp never adds a millisecond to the clock for deciding whether a candle has closed. Bar and intrabar steps retain their existing end times.

In `replay/cut/information-cut.spec.ts`, 3/24 cases failed on `fc62c6d6`.

- `waits until the tick clock reaches the %s close for a candle and its indicator` · The full 10:00 UTC candle and its indicator appeared one millisecond before the 11:00 hourly close or the 10:40 session close. Both now wait until the exact close. The recorded tick remains eligible.
- `does not fold the last unfinished minute into a linked candle at the preceding tick` · Changing the future close from 1.2 to 7.5 changed the preceding tick's candle. Both views now show 1.1 with volume 10. The next minute is folded on close, producing 1.2 with volume 20.

## Checks

**421/421** targeted tests passed in 6 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 rule. Both `tsc --noEmit` checks passed before the commit. Paths start at `src/app/features/chart-analysis/`.

- `pages/chart-analysis-page/` · `chart-analysis-page.route.spec.ts` 363, `chart-trade-timeline.spec.ts` 7.
- `replay/cut/` · `chart-projections.spec.ts` 9, `information-cut.spec.ts` 24.
- `replay/` · `replay-controller.c23.spec.ts` 10, `tick-replay.spec.ts` 8.

## Risk and handoff

Only candle-derived views use the stricter check. The exclusive observation and fill-span cutoffs remain intact. Check linked panes and main candles side by side at the boundary. The integrator owns combined builds, components, mocked browser checks, visuals, accessibility and performance.
