# C39 · Retired pane ranges

`d08aa1c4ed860789d7521833090917717d8c5e1b` on `origin/wip/feat/chart-readability`. With `chart-readability` on, check the emitting host, candle access, visibility and chart symbol and interval before forwarding a UTC range. Retiring the pane cancels queued range work and releases only its own affected links. No flag default, style, order or Pine changes.

**112/112** passed under `src/app/features/chart-analysis/`. In `pages/chart-analysis-page/`, `chart-linked-charts.spec.ts` 38, `chart-analysis-page.split.spec.ts` 10 and `chart-analysis-page.route.spec.ts` 36. Also `compare/split-panel-recovery.spec.ts` 24 and `workspace/chart-panels.spec.ts` 4. Each spec ran separately. Both type checks passed and Angular parsed the page template without errors.

On `52fe5e28`, 2/38 failed in `chart-linked-charts.spec.ts`. `rejects a retired host and a reused host still on the old symbol without moving the main chart` forwarded both events. `cancels the queued frame on retry and rejects ranges from loading, denied and obsolete readers` observed no cancellation. The tests now accept exactly one valid UTC span. The integrator still needs to check real library animation frames, fast panel replacement and linked scrolling in the mocked browser.
