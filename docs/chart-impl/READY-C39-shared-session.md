# C39 · Share the pending session price across cached candles

Review `62b0864a48b3eadca324faf711b34b131ed643c9` on `origin/wip/feat/chart-readability`. Uses the existing `chart-readability` flag. No flag, order, style or storage changes.

Session recovery resolves each clock's pending price once, merges it with each owner's own history, then clears the covered print. A newer price stays pending when the response ends before its session. An independent comparison clock receives only its own prices.

## Evidence

**261/261** passed across seven targeted unit files. Both TypeScript configs passed. Paths relative to `src/app/features/chart-analysis/`. See the [handoff](REPORT.md) for the command and failure evidence.

- `pages/chart-analysis-page/` · `chart-secondary-recovery.spec.ts` 78, `chart-analysis-page.compare.spec.ts` 20, `chart-synthetic-recovery.spec.ts` 93.
- `compare/split-panel-recovery.spec.ts` 24.
- `datafeed/` · `live-tick.spec.ts` 7, `live-tick.wick.spec.ts` 7, `session-bars.spec.ts` 32.

Both 2h panes held the very same cached last bar. Their newest candles each recovered open 19, high 27, low 13 and close 21 whether the session arrived immediately or on the following read. The comparison kept 19. Earlier history, UTC opens, volume and the original cached object were preserved. Both panes ignored an older tick.

## Risks

Only a confirmed session boundary can place the print. A stale price is still excluded. The integrator owns the combined mocked subscription, visual and performance checks.
