# C39 · Limit recovery after a reconnect or tab switch

Review `ad7052b5cb0a0e424bb2c8ce9906433b5395ea83` on `origin/wip/feat/chart-readability` with `427f67e2` and `530f9b01`. The existing `chart-readability` flag controls this work. No flag, order, style or storage changes.

Two reads can run at once across split, comparison and detached panes. A spread reserves both slots. Repeated triggers for the same symbol and interval share one later recovery from the earliest missed opening. Each pane keeps its own confirmed history. Lost owners are skipped. Leaving the page, hiding, switching reader, cancelling or starting replay clears pending work and its timer.

## Evidence

**362/362** passed across 13 targeted unit files. Both TypeScript configs passed. Paths relative to `src/app/features/chart-analysis/`. The [handoff](REPORT.md) includes the command and all four failures before the change.

- `pages/chart-analysis-page/` · `chart-secondary-recovery.spec.ts` 76, `chart-catch-up.spec.ts` 8, `chart-analysis-page.compare.spec.ts` 20, `secondary-candle-reader.spec.ts` 3, `chart-analysis-page.live.spec.ts` 30, `chart-synthetic-recovery.spec.ts` 93, `chart-analysis-page.route.spec.ts` 36.
- `compare/split-panel-recovery.spec.ts` 24.
- `datafeed/` · `live-tick.spec.ts` 7, `live-tick.wick.spec.ts` 7, `session-bars.spec.ts` 32, `aggregate.spec.ts` 10, `candle-recovery-pages.spec.ts` 16.

Eight of eight series recovered with at most two open reads. With five tab switches in ten seconds after the first read, both series started once more at 15 seconds and held the last missed M1 close of 12. Zero requests went to a closed waiting pane or to six queued panes on exit. No timer remained after cancellation.

## Risks

The limit applies to secondary catch-up per chart page. It does not coordinate different browsers or change initial history reads or the main chart. An aborted request still counts. A slow spread can occupy both slots. The operator's combined mocked run still needs to verify actual network traffic, flag-off behaviour and timing.
