# C39 · Keep the UTC instant of a queued calendar date

Review `667498076a644cc5bd1defe017a654d7b90112cb` on `origin/wip/feat/chart-readability`. The change uses `chart-readability`. Flag defaults and all order paths are unchanged.

A date chosen before the first candles arrive is converted to UTC on the chart clock at selection time. Waiting for the bars no longer reparses it using a later clock setting. Review this follow-up together with `2732307c` and `d0399b9d`.

## Evidence

**460/460** targeted tests passed in 16 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 rule. Both `tsc --noEmit` checks passed with `tsconfig.app.json` and `tsconfig.spec.json`. Paths start at `src/app/features/chart-analysis/`.

- `compare/` · `synthetic.spec.ts` 7.
- `pages/chart-analysis-page/` · `chart-analysis-page.route.spec.ts` 281, `chart-analysis-page.runs.spec.ts` 37, `chart-page-sections.spec.ts` 40, `chart-session-store.spec.ts` 9, `secondary-candle-reader.spec.ts` 3.
- `replay/cut/` · `chart-projections.spec.ts` 8, `information-cut.spec.ts` 21.
- `replay/` · `replay-controller.c23.spec.ts` 10, `replay-controller.spec.ts` 8, `replay-cursor.spec.ts` 10, `replay-isolation.spec.ts` 1, `replay-navigation.spec.ts` 6, `replay-script-sessions.spec.ts` 7, `replay-status.spec.ts` 4, `tick-replay.spec.ts` 8.

On `b5835298`, `keeps the requested UTC instant when the chart clock changes before a queued %s` failed for a calendar date in `chart-analysis-page.route.spec.ts` (1/281). The replay control passed. Changing New York to UTC while waiting for candles moved both date range edges 14,400,000 ms early.

Both paths now retain 04:00 UTC for midnight on 18 September 2026 in New York. Each uses one initial read, no extra page and exactly one range update. Replay lands on that same UTC opening.

## Risks and combined checks

The clock can still change a label. The saved instant and candle times stay fixed. Verify date and replay controls with delayed history, including clocks that change offset seasonally, in the integrator's combined mocked browser.
