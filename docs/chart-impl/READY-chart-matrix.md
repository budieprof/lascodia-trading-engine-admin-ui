# Dense chart verification ready for operator review

24 December 2026 · `feat/chart-readability` · through `16900af3`

This handoff covers the **offline geometry and Linux visual checks**. The full P0 gate remains open. Keep `featureFlags["chart-readability"].enabled` **false**. No order-editing path was added. The operator owns integration and release.

## What changed

- The matrix checks the rendered prices, selected labels, exposure, warnings, inspector, history, scale modes, keyboard resize and the link to existing Tester details. It compares record, fill and normalized Pine output hashes across 60 display combinations.
- Resize validation caught a stale volume margin. The enabled host now observes the rendered price pane. The matrix checks that the event lane reserves exactly 24 CSS px. Phone coverage checks both strip states at 390 px.
- The chart-only Linux runner compiles the app locally and renders it in the pinned offline Playwright image. Static assets come from an isolated server on `127.0.0.1:4372`. The engine HTTP and WebSocket replies are fixtures. The visual mock delivers the two studies in layout order and verifies both keys.
- Five reviewed Linux baselines are committed. The standard Chromium raster settings are retained. No existing v2 baseline, pixel tolerance or safety assertion changed.

## Evidence

| Target | Result |
| --- | --- |
| `e2e/chart-matrix.spec.ts` | 8/8 passed on `f338db8d`. Both desktop and phone cases passed again with the added 24 px assertion on the resize fix. |
| `e2e/chart-dense.spec.ts` | 8/8 passed in the same combined run. The flag-off 2880×1800 reference matched byte for byte. |
| `e2e/order-safety.spec.ts` and `e2e/a11y.spec.ts` | 2/2 and 1/1 passed. Zero serious or critical axe findings in the four tested states. |
| `e2e/chart-dense.visual.spec.ts` | 5/5 twice, 10/10 total with zero diffs on the merged tree, Playwright 1.66.0 Noble. |
| Focused Vitest | 86/86 unit cases and 23/23 component cases across 15 files. See [spec counts](PROGRESS.md). |

The final offline visual command used the laptop lock once for the entire script.

```sh
/tmp/lascodia-heavy.sh env VISUAL_HEAVY_WRAPPER=/usr/bin/env scripts/visual-linux.sh check --chart --repeat-each=2
```

Review the [matrix](evidence/geometry.json), [desktop inspector](evidence/desktop-inspector.png), [expanded](evidence/phone-false.png) and [collapsed](evidence/phone-true.png) phone views, and [Linux images](../../e2e/__screenshots__/chart-dense.visual.spec.ts/).

## Remaining risks

- The fixture contains 400 recorded H1 candles. The two Pine overlays use deterministic mock output. Matching recorded overlays are unavailable in this checkout.
- The runner needs a local image and populated offline dependencies. Its chart mode has no external network. The mocked browser covers no live account, order, or broker interactions.
- The sustained feed and legacy control failed their heap checks. Review the measurements in [progress](PROGRESS.md) before considering any wider release. Typed strategy search is still local under the user's display request restriction. This document grants no rollout approval.
