# C39 · Reconnect before a split or comparison finishes loading

Candidate `530f9b01fc1dfe4ae530f3ff1c550524e4c13272` is on `origin/wip/feat/chart-readability` for operator review. The existing `chart-readability` flag controls this change. Flag defaults, live order paths, storage and styles are unchanged.

A trading reconnect or a visible tab can now request missed prices as soon as the first usable candle page arrives. A pending comparison waits for the group. The read starts from the last confirmed opening, even if a later push has arrived. Superseded requests, lost access, replay and cancellation retire the pending work. Empty or failed pages create no candles.

## Evidence

**355/355** targeted unit tests passed, one file at a time. Both TypeScript checks passed. See the [handoff](REPORT.md) for the command and failures before the fix. Paths are relative to `src/app/features/chart-analysis/`.

- `pages/chart-analysis-page/` · `chart-secondary-recovery.spec.ts` 59, `chart-analysis-page.compare.spec.ts` 20, `secondary-candle-reader.spec.ts` 3, `chart-analysis-page.live.spec.ts` 30, `chart-catch-up.spec.ts` 8, `chart-analysis-page.route.spec.ts` 36, `chart-analysis-page.runs.spec.ts` 37, `chart-linked-charts.spec.ts` 45.
- `compare/split-panel-recovery.spec.ts` 24.
- `datafeed/` · `live-tick.spec.ts` 7, `live-tick.wick.spec.ts` 7, `session-bars.spec.ts` 32, `aggregate.spec.ts` 10, `candle-reader.spec.ts` 21, `candle-recovery-pages.spec.ts` 16.

The two panes each recovered all five hourly bars with one shared read in all three first-page orderings. The latest OHLC was 13/19/13/18 with volume 6 and spread 6. Intervening venue trades preserved high 28 and low 8. A three-minute-old print yielded to the confirmed session price. Focus, Return, replay, scripting alone and flag off added zero secondary recovery reads.

## Risks and review dependencies

Each pending load retains at most four actual prints in the newest minute. Recovery of older minutes depends on candle history. This increment shares the 07:00 review hold on `427f67e2`. Many distinct series can still start at once, and two split panels sharing a cached session candle can disagree until the next tick. Rate limiting and shared-clock reconciliation are assigned to the next turn. The integrator owns the mocked subscription, network, accessibility, visual and performance checks.
