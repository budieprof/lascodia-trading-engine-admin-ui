# C39 · Sharing completed Pine results and refreshing saved scripts

Pushed through `8b2282219d1509b98b28ab8ea94711687f74076a` on `origin/wip/feat/chart-readability`. The `chart-readability` guard applies to both deciding whether to start a pane run and drawing the shared result. No change to flag defaults, Pine arithmetic, engine payloads, workspace schema or order editing.

- `f7b1cf35a09a98215ba4b8957b4853f25ae026cb` · Record the active reader at dispatch on the in-memory run. Require the same reader, source, kind, strategy and actual inputs that produced the result. On `d08aa1c4`, 7/45 failed in `chart-linked-charts.spec.ts` including `refuses a same-key main result from another %s`. In `chart-analysis-page.runs.spec.ts`, `captures the candle reader when a shareable run starts, before the reply lands` failed (1/30).
- `8b228221` · A newer saved-script lookup cancels the earlier one for that id. Keep a response through a tick and reject it after a reader change or replacement of its pane, script or inputs. On `f7b1cf35`, 4/35 failed in `chart-analysis-page.runs.spec.ts`, including `retires an older source lookup so it cannot undo a newer saved script on either pane`. The stale source overwrote the current one.

Each default unit spec ran separately under `src/app/features/chart-analysis/`. Both app and spec type checks passed before each commit. Names without a directory are under `pages/chart-analysis-page/`.

- Sharing, **170/170** · `chart-linked-charts.spec.ts` 45, `chart-analysis-page.runs.spec.ts` 30, `workspace/chart-panels.spec.ts` 4, `chart-analysis-page.split.spec.ts` 10, `chart-analysis-page.live.spec.ts` 30, `chart-analysis-page.editor.spec.ts` 10, `chart-analysis-page.strategy.spec.ts` 5, `chart-analysis-page.route.spec.ts` 36.
- Saved source, **165/165** · `chart-analysis-page.runs.spec.ts` 35, `chart-linked-charts.spec.ts` 45, `scripts/script-changes.spec.ts` 4, `chart-analysis-page.editor.spec.ts` 10, `chart-analysis-page.strategy.spec.ts` 5, `chart-analysis-page.split.spec.ts` 10, `chart-analysis-page.route.spec.ts` 36 and `chart-analysis-page.compare.spec.ts` 20.

A result without reader information cannot replace a pane's own output. A mismatched run can require an independent pane computation when bars arrive. Combined checks should verify source change order, stable Pine hashes, absence of duplicate submissions on display changes and both flag states.
