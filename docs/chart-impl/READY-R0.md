# R0 ready for operator review

24 December 2026 · local commit `9b9d479d` on `feat/chart-readability`

Review this commit separately. Later display work is outside R0. This checkout has not been published, deployed or pushed.

## Behaviour

- `featureFlags["chart-readability"].enabled` is **false**. New layouts and edits to v1/v2 layouts use v2. No runtime caller enables the opt-in v3 conversion.
- The reader recognises any positive integer version. It reads familiar settings and retains newer layout fields when the page rebuilds its snapshot, including unknown display settings, nested options and metadata on surviving studies and scripts.
- A conflict reply, rename or duplicate can return a newer state. Its extra fields survive the next edit. A new layout starts clean. Screen-specific pane heights and watchlist width remain local.
- The day-one mark, placement, obstacle and display contracts are types and constants. This increment introduces no renderer or order-editing change.

## Evidence

The targeted Vitest run passed 76/76, including the **61 R0 tests** below. The other 15 cover separate isolated transforms. All heavy jobs used the shared wrapper.

| Spec | Passed |
| --- | ---: |
| `workspace-state.spec.ts` | 24 |
| `workspace-sync.service.spec.ts` | 18 |
| `device-sizes.spec.ts` | 4 |
| `undo-history.spec.ts` | 5 |
| `chart-analysis-page.overlays-persist.spec.ts` | 3 |
| `chart-analysis-page.view.spec.ts` | 3 |
| `chart-undo-controller.spec.ts` | 4 |

- Node 24.15.0 verified 27 future-version combinations through recapture, changing symbol and clearing filters with zero lost opaque fields. A 204,850-byte v2 layout with 50 scripts and seven secondary panes took at most 0.078 ms to migrate across 10,000 timed iterations after 40 warmups. The budget is 2 ms.
- Mocked `e2e/chart-dense.spec.ts` passed **2/2** locally. Opening v4 restored the v2 paper filter for #1208. Opening and dismissing the menu issued no PUT, PATCH, DELETE or order/position mutation. The dense baseline also passed **1/1** against the `f4635f24` build inputs extracted locally with Git.
- Chromium 160.0.8195.19 at 1440×900, DPR 2, light theme and the fixed fixture clock produced **0 differing pixels** out of 5,184,000. The settled PNGs have identical SHA-256 `ec82be564b1bace21d372bef712fbd17bcd71871f72d2a3f71be9d2299f05f47`. The first captures during the route transition differed by 534,036 pixels. Waiting for finite animations on both builds and using the repository's disabled-animation screenshot setting fixed the timing without masking any area or allowing a pixel tolerance.
- Panning measured 19 ms p95 in the reference (123 frames) and 18 ms p95 in R0 (124 frames). Both rendered 113 paper labels and approximately 566 intersecting text pairs. The distant target was outside the pane on both. This is the pre-improvement baseline.
- Fixture Git blob `6afc6307100a301d52c08633cb7004baa2b3e40d`, engine mock blob `1ba0c108120aba7cef0782c8c4fa6beda1eb8ac0`. The local comparison files are `tmp/chart-evidence/f4635f24.png` and `tmp/chart-evidence/9b9d479d.png`. They are excluded from Git and the Linux baselines.

## Risks and release boundary

- Unload includes the active layout revision. A closing tab cannot merge a simultaneous server edit. On next load, a newer server revision wins over an unconfirmed cached change. Ordinary open-tab conflicts still reapply the local edit with the server's extra fields.
- The mock uses recorded H1 candles and two deterministic Pine outputs. Captures for those exact overlays and dates were unavailable. Both dense runs recorded existing startup read POSTs and one layout PUT during the load-and-pan exercise. The mock intercepted all of them. The P0 control-by-control request gate is still open.
- Only local development builds and targeted tests ran. Production build, Linux visual gates, full P0 acceptance and rollout remain separate. Keep the flag off. Once newer layouts are in use, the minimum rollback target is R0.
