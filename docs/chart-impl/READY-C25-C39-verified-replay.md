# C24, C25 and C39 · Respect the replay boundary during saved-script recovery

Review `9c8a824127b9e734c1ec2012e73d207f88b3204d` on `origin/wip/feat/chart-readability`. The change uses `chart-readability`. Flag defaults and live order paths are unchanged.

The page tracks the close used for the first verified calculation. Replay entry, rewind and exit supersede requests that cross the boundary. Before a close on the selected series, the existing deferred run waits. Forward playback keeps the shorter calculation and schedules one catch-up.

## Regression evidence

At `bd4f7f44`, `chart-analysis-page.runs.spec.ts` failed 18/487 cases. A live request could survive replay entry or a wait for matching candles, and a replay request could survive rewind or exit. Two additional forward-playback tests measure actual calculations with a simulated clock.

**1006/1006 passed** across 3 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Both app and spec `tsc --noEmit` checks passed before commit.

| Spec | Runner | Passed |
| --- | --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | Unit | 447 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | Unit | 489 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-linked-charts.spec.ts` | Unit | 70 |

## Risks and handoff

Check the first eligible close, mismatched candle series and exit before a close. On forward steps the initial result may lag the head until the scheduled run completes. Keep the U185 guard in place.

The integrator owns the [combined checks](REPORT.md#turn-76-checks). The operator reviews and ships.
