# C39 · Inspector refresh and data isolation · 27 December 2026

**Ready for combined verification** · Code `2975c555155b3936613ed9ea865ebc3941677f74` is on `origin/wip/feat/chart-readability`. The existing `chart-readability` flag gates the behavior. There is no live order, configuration, engine, storage or style change.

## Changes

- `9a72b967` keeps the selected historical rows, page and focus through a correction. The card and screen reader use the new values. Losing a member or reaching the replay cut dismisses the pin.
- `9b83ffa7` and `97323529` cancel pending marks across refreshes and keep withdrawn read-only pixels away from editable listeners until repaint. A scope change discards the old hit data and keeps only its geometry.
- `cb4d3bc2` and `2975c555` invalidate Tester selections on a different run, source, corrected report row or unobservable exit. A surviving selection can change its display zone and precision. The script renderer discards old hit regions on both panes before a replacement paints.
- `6b3671a6` checks button and keyboard actions against the rendered page. Focus mode has its own restore path. `f2ac5c98` clears the full inspector on access, scope or selected record changes. Identical polls retain the same subject and avoid triggering another set of reads.
- `48c108eb` and `f2ac5c98` add two mocked browser journeys with the existing request and transient ticket guards.

## Evidence

**115/115 targeted default unit cases passed** in separate runs. Paths are under `src/app/features/chart-analysis/`.

| Spec | Passed |
| --- | ---: |
| `display/chart-display-layer.spec.ts` | 37 |
| `display/inspector/inspector-model.spec.ts` | 10 |
| `display/inspector/tester-records.spec.ts` | 2 |
| `display/trade-inspector/trade-inspector-selection.spec.ts` | 8 |
| `display/trade-inspector/trade-inspector-subject.spec.ts` | 5 |
| `display/trade-inspector/trade-inspector-loader.spec.ts` | 6 |
| `overlays/overlay-hits.spec.ts` | 3 |
| `replay/cut/chart-projections.spec.ts` | 8 |
| `scripts/script-renderer.spec.ts` | 36 |

The previous display layer passed its 19 original cases and failed all 18 new cases, including two calls to the new page guard. The previous renderer returned the old trade #7 after replacement. The updated renderer rejected that hit with readability enabled and retained legacy behavior with it off. Tests observed zero events reaching editable listeners on withdrawn pixels, exact report milliseconds and unchanged serialized Pine data. The [handoff](REPORT.md#c39-inspector-checks) records each commit, reverse result and combined filter.

## Risks and remaining checks

A refreshed keyboard preview or withdrawn selection requires a new choice. A corrected full dock closes to avoid combining new data with earlier evidence. A change to the session permission set also closes both detail views, including when the changed permission is unrelated to the selected trade. The pinned mark card can remain open across corrections when its members remain observable.

The integrator still needs to verify Angular bindings and budgets, focus and clipboard timing, browser event delivery, the mocked permission change and Tester run replacement, both flag states, exposure visibility, request and ticket safety, accessibility, exact visuals and performance. Local checks covered unit behavior and syntax. No component, browser, visual or build run was made here.
