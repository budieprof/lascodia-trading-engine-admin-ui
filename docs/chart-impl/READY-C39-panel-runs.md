# C39 · Linked panel script requests

Pushed `38118caa0ce4493edba6007583cd995a2b2adf21` on `origin/wip/feat/chart-readability`. Under `chart-readability`, cancel a linked pane’s script subscription with its pane, reader or script. Ignore a retired reply, keep matching work across ticks, prevent a denied or unready pane from drawing even a shared layer and restore completed work through Focus. No flag defaults, Pine calculations or order paths changed.

On `f0fa9df3`, 10/35 failed in `chart-linked-charts.spec.ts` including `releases the old %s request even if the same pane and key come straight back` (symbol, interval, remove and add, retry), `cancels the previous source and clears its result on a saved script change` and `cancels both sides of Focus, preserves the completed layer and never starts a run on Return`.

**123/123** passed in single-file default unit runs under `src/app/features/chart-analysis/`. In `pages/chart-analysis-page/`, `chart-linked-charts.spec.ts` 35, `chart-analysis-page.split.spec.ts` 10, `secondary-candle-reader.spec.ts` 3, `chart-analysis-page.route.spec.ts` 31 and `chart-analysis-page.compare.spec.ts` 18. Also `compare/split-panel-recovery.spec.ts` 22 and `workspace/chart-panels.spec.ts` 4. Both app and spec type checks passed.

This covers the linked request lifecycle. Matching a completed main-chart result to the exact pane script and rejecting delayed ranges from a retired host remain separate checks. The integrator should verify display-only Focus and Return produce zero new script submissions and unchanged plot values in the combined gate.
