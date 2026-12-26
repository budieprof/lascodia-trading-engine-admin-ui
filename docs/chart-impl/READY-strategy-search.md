# Strategy search ready for review

26 December 2026 · `87c85f90` on `feat/chart-readability`

Keep `featureFlags["chart-readability"].enabled` **false**. This increment finishes the typed-name lookup in §3.8. It adds no trading control and changes no order path.

## Changes

- The picker shows matching loaded rows immediately. After a 250 ms pause it looks beyond the initial 1,000-row symbol catalogue. Name searches read up to 100 rows via `POST strategy/list`, with nested `filter.search` and `filter.symbol`, sorted by name ascending. Numeric IDs still use `GET strategy/{id}`.
- The current engine matches names case-insensitively. An empty successful result may trigger one uppercase retry for a legacy engine. The picker reports caps, insufficient permission and unavailable search. It keeps loaded counts and unknown selections, and a refused ID stays hidden even if an older list response names it.
- Query edits and dismissal cancel outstanding work. Changes to the identity, account scope, permission or live symbol invalidate prior results. The live catalogue is unavailable in replay. The picker retains only the ID and name from a selected search hit.
- New mocked journeys find #8001 ORBIT beyond the initial page, check the exact requests on both engines, isolate, verify the account and external summary, close nested dialogs with focus restored and show all again. An additional axe scan covers remote results. A new density probe checks both zoom thresholds with request monitoring active for the full round trip.

## Verification

All heavy checks ran serially through the shared wrapper. Browser checks used only local mocks. [Progress](PROGRESS.md) reports the 18 assigned §6.6 exits with [measurements and revisions](evidence/p0-acceptance.json).

| Target | Passed |
| --- | ---: |
| `strategy-picker.component.spec.ts` | 14/14 |
| `strategy-catalogue.component.spec.ts` | 3/3 |
| `chart-overlays-menu.component.spec.ts` | 4/4 |
| Targeted display, workspace, view, loader and position-line specs listed in progress | 101/101 |
| `e2e/order-safety.spec.ts` chart block | 4/4 |
| `e2e/chart-dense.spec.ts` | 8/8 |
| `e2e/chart-matrix.spec.ts` | 12/12 |
| `e2e/a11y.spec.ts` chart block, five axe scans | 1/1 |
| `e2e/chart-dense.visual.spec.ts` on Linux, zero differing pixels | 5/5 |

The monitored search journey issued one scoped list POST on the current engine and two on the legacy engine. There were zero non-GETs outside the four permitted reads and zero tickets. Strict Angular checks, scoped ESLint, the production build and Git diff checks passed. Chart page CSS was 20,716 bytes within the 28 kB budget. The disabled screenshot matched `f4635f24` byte for byte.

## Review risks

- An empty query result can cost a second read on E4. Legacy mixed-case names can still need the exact spelling or numeric ID. A capped response asks the operator to refine the query or use the ID.
- The first browser run exposed a nested Escape race and an ordinary viewport save when the probe left the chart zoomed. The corrected tests assert focus and restore the starting zoom and offset under the original network guard. Production zoom persistence is unchanged.
- Pine comparisons used deterministic mock output on recorded candles. Live review, release and flag rollout belong to the operator. HEAP owns the separate sustained observation. This handoff does not close the full P0 or P1 gate.
