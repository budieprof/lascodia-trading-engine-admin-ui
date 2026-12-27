# C39 · Keep tick replay on the held chart’s interval

Review `8cd849ee8a37fd337467b098542e9126e6e2067d` on `origin/wip/feat/chart-readability`. The change uses `chart-readability`. Flag defaults and all order paths are unchanged.

Focus passes the original interval to the replay controller when saving the head. The calculation of completed bars uses that interval while the next series loads. With no recording available, Return uses the last closed bar. A loaded recording retains its existing restoration path.

## Evidence

**399/399** targeted tests passed in 13 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 rule. Both `tsc --noEmit` checks passed with `tsconfig.app.json` and `tsconfig.spec.json`. Paths start at `src/app/features/chart-analysis/`.

- `pages/chart-analysis-page/` · `chart-analysis-page.route.spec.ts` 271, `chart-page-sections.spec.ts` 40, `chart-session-store.spec.ts` 9.
- `replay/cut/` · `chart-projections.spec.ts` 8, `information-cut.spec.ts` 21.
- `replay/` · `replay-controller.c23.spec.ts` 10, `replay-controller.spec.ts` 8, `replay-cursor.spec.ts` 10, `replay-isolation.spec.ts` 1, `replay-navigation.spec.ts` 6, `replay-status.spec.ts` 4, `tick-replay.spec.ts` 8.
- `workspace/modes/` · `focus-session.spec.ts` 3.

On `058774db`, all four new cases of `with the recording %s restores only closed bars from %sm after visiting %sm` failed in `chart-analysis-page.route.spec.ts` (4/271). With a 10:40 UTC head and no explicit candle close times, both a pending and a failed recording admitted the hourly candle closing at 11:00. In reverse they dropped a 15-minute candle that had closed at 10:15.

The hourly chart now returns to two closed bars through 10:00 and the 15-minute chart to three through 10:15. The late recording failure changes neither view. Each case used two candle loads, two recording reads for start and seek, no intrabar calls and zero new reads on Return. `tick-replay.spec.ts` also covers the loaded recording.

## Risks and combined checks

Without a recording this path returns to whole bars. It cannot reconstruct a partial candle from ticks. In the combined mocked browser check both intervals, pending and failed recordings, the loaded tape with its book and identical replay cuts on linked displays.
