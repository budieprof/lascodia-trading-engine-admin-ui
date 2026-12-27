# C37 · Touch inspection and exposure refresh · 27 December 2026

**Ready for combined verification** · Code `0982bd024bef2a8517c3399081995323dab15463` is on `origin/wip/feat/chart-readability`. The existing `chart-readability` flag gates the display layer and mark inspector. No configuration, live order editing, alert, engine or storage changes.

## What changed

- `ffc4425b` and `8d058701` keep the first contact in control. Moving more than 5 CSS pixels cancels activation even after returning to the start. A second finger cancels the mark tap and cannot start an edit or another drawing point. The chart still receives native touch events for a pinch that begins on open space.
- `f3810aa3` prefers at least 160×104 px for the inspector if that fits clear of the candle and protected labels. Below 220×180 px, pagination and status can scroll with the rows. If the header would crowd out the rows, the entire dialog scrolls. Changing page or focusing a member returns to the top and focuses Close.
- `b2e46013` keeps touch movement and cancellation inside the inspector while allowing native scrolling. `e9356171` adds four guarded browser cases.
- `025e42c6` and `0982bd02` resolve held and pinned exposure by its current line ID. Removed lines no longer reopen from old paint. A removed or repriced fit chip loses its pending activation and keyboard announcement.

## Evidence

**50/50 targeted unit cases passed** in six separate default Vitest runs. Paths are under `src/app/features/chart-analysis/`.

| Spec | Passed |
| --- | ---: |
| `display/chart-display-layer.spec.ts` | 19 |
| `display/inspector/inspector-model.spec.ts` | 10 |
| `display/placement/placement.spec.ts` | 7 |
| `display/display-frame.spec.ts` | 6 |
| `display/edge-indicators-primitive.spec.ts` | 5 |
| `overlays/overlay-hits.spec.ts` | 3 |

All 12 new display-layer cases failed against `4748ab76` while its original seven passed. The two constrained placement cases changed from 156×225 and 312×82 to 248×110 and 160×144 with no tag or candle overlap. A held external tag now shows 0.07 lots after a simulated refresh from 0.15 lots. The old snapshot remains unchanged.

The host includes all 13 event bindings exercised by the expanded component case. The inspector template and all eight edited TypeScript files parsed without syntax errors. Scoped formatting and whitespace checks passed. The [integration handoff](REPORT.md#c37-touch-checks) lists the reverse evidence and exact test filters.

## Risks and pending checks

The combined run must verify Chromium touch delivery, native list scrolling, gesture capture at both widths, focus after paging, exposure visibility and the unchanged flag-off path. The new guard acts on display hits and secondary touch pointers. Existing primary presses on editable lines remain under the trading handlers. Keep the order-safety suite and the four-read-POST limit. Browser and component results, axe, compiled style budgets, performance and zero-difference visual checks are pending with the integrator. No browser, component, build or visual run was made locally. No baselines changed.
