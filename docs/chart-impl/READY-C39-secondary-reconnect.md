# C39 · Recover split and comparison prices across Focus

Candidate `427f67e26f658c02bed35c8048ec213661ffae43` on `origin/wip/feat/chart-readability` uses the existing `chart-readability` flag. No defaults, order paths or styles changed.

A trading reconnect or a newly visible tab now requests missed candles for loaded secondary series. Matching gaps share a request while at least one original owner remains. A detached comparison retains its own interval and price room. Return transfers the recovered history and ongoing work without a new read. Refusals withdraw the instrument, while retryable failures preserve held prices with a warning. Stored minutes respect the venue grid. Session pages must agree on a common opening before publication.

## Evidence

**222/222** targeted default unit cases passed across 12 files. The [handoff](REPORT.md) records full paths, command and failure proof. Both type checks passed.

- `chart-secondary-recovery.spec.ts` 29, `split-panel-recovery.spec.ts` 24, `chart-analysis-page.compare.spec.ts` 20, `secondary-candle-reader.spec.ts` 3.
- `chart-analysis-page.live.spec.ts` 30, `chart-catch-up.spec.ts` 8, `chart-analysis-page.route.spec.ts` 36.
- `live-tick.spec.ts` 7, `live-tick.wick.spec.ts` 7, `session-bars.spec.ts` 32, `aggregate.spec.ts` 10, `candle-recovery-pages.spec.ts` 16.

With Return before, during or after recovery, one shared read restored all five expected bars in each series. The newest bar retained open 13, high 19, low 13, close 18, volume 6 and spread 6. No secondary requests came from Focus, Return, replay, a scripting-only reconnect or flag off.

## Risks

This covers series with loaded candles. An initial request still pending at reconnect has no confirmed opening to recover from. A failed recovery keeps its starting point for the next interruption. Very long interruptions may page, and conflicting or stalled session pages remain unmerged. The integrator still needs to check actual subscriptions, network safety, both flags, visuals and performance with the mocked engine.
