# C25 · Retain explicit Pine requests without candle access

Review `246450217d6eca3df7ee8d7d69ead81bc4eea494` on `origin/wip/feat/chart-readability` with `chart-readability` enabled. Flag defaults and live order paths are unchanged.

With no valid candle grant the engine now reports the access error even without a callback. Add and input changes are retained in the paused layout. An editor update waits as a draft alongside the original definition. When the same reader reloads, a successful edit replaces the original and a rejected edit can restore it. Quiet requests remain silent. No Pine run is sent while paused.

Eight of nine new cases failed on `a4726cf4` in `chart-analysis-page.runs.spec.ts`. Checks include Add, editor Add, actual settings application, edit before or after suspension, compiler rejection, layout replacement, quiet retry and identity change.

## Checks

**647/647** targeted tests passed in 5 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 rule. Both `tsc --noEmit` checks passed before each commit.

- `src/app/features/chart-analysis/pages/chart-analysis-page/` · `chart-analysis-page.editor.spec.ts` 10, `chart-analysis-page.route.spec.ts` 439, `chart-analysis-page.runs.spec.ts` 179, `chart-analysis-page.strategy.spec.ts` 5.
- `src/app/features/chart-analysis/scripts/` · `script-settings.spec.ts` 14.

## Risk and handoff

An uncompiled editor update is held in memory for this page. Replacing the layout drops it. An edit cannot migrate across readers. The integrator owns the combined build, component, mocked browser, visual, accessibility and performance checks.
