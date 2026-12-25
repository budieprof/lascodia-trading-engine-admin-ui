# Chart refresh and filtered paper history ready for review

24 December 2026 · `aa00cee2` on `feat/chart-readability`

Keep `featureFlags["chart-readability"].enabled` **false**. This is a gated read-only increment. The full P0 gate remains open. The operator reports engine `049682367` is live. This change uses its E2, E5 and E6 capabilities when present. All verification here used fixtures.

## Behaviour

- The hub recognises `externalExposureChanged`, `orderCancelled`, `orderModified` and `positionUpdated`. Only enabled charts bind the new refresh handlers. The chart refreshes external exposure by reading the scoped snapshot and keeps the 15-second fallback poll.
- A burst of order and position changes requests one refresh of the existing book. One pending refresh can follow an in-flight read. A scope switch clears the old queue. This does not add a trade action, signal reload or script run.
- Isolating a paper strategy passes repeated `strategyIds` parameters to the existing chart GET. IDs are checked again locally, including unknown IDs. Restoring the selection immediately reuses the previous unfiltered page while the next GET runs. A 404 on the scoped GET retries the previous endpoint without the query filter. A permission denial clears the rows and never retries with a broader filter. The chip uses the received count before local filtering.
- On older engines the chart can still poll and consume the pre-existing events. The unfiltered page may still be capped at 300. E1 protection data is still unavailable. External protection continues to read “not reported”.

## Checks

All heavy jobs ran serially under the shared wrapper.

| Spec or check | Result |
| --- | --- |
| `trade-layers-loader.spec.ts` | 13/13 |
| `paper-trading.service.spec.ts` | 5/5 |
| `strategy-filter.spec.ts` | 4/4 |
| `exposure-strip.component.spec.ts` | 5/5 |
| `e2e/chart-matrix.spec.ts` | 11/11, including current and older engine responses and live event simulation |
| `e2e/chart-dense.spec.ts` | 8/8 |
| `e2e/order-safety.spec.ts` | 2/2 |
| `e2e/a11y.spec.ts` | 1/1 |
| `e2e/chart-dense.visual.spec.ts` | 5/5 strict Linux checks against committed frames |
| Production build, targeted strict Angular compilation and lint | Passed. Chart page scoped CSS 20,716 bytes against 28 kB. |

Both 22-test mocked runs passed. The last flag-off image matched the full `f4635f24` reference byte for byte. Pan p95 was 19 ms enabled and 18 ms disabled, inspector p95 37 ms, stale warning 12.964 s. No v2 baseline changed.

## Risks and exclusions

The 30-minute retained-heap bar is unresolved. See [measurements and blockers](PROGRESS.md). This increment does not add the P1 per-symbol risk summary, cursor paging or order editing. Name search still filters the loaded catalogue locally under the user's non-GET restriction. No release or flag change is authorised by this note.
