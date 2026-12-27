# C25 and C39 · Preserve Pine plots when older history is refused

Review `2dfd0d4fdc369f313c12095cca18d451846cdd42` on `origin/wip/feat/chart-readability` with `chart-readability` enabled. Flag defaults and live order paths are unchanged.

When an older candle page returns an entitlement refusal, the original reader can still see the last accepted Pine plots on the held chart. The page retires the calculations, warm sessions, retries and export access. Only the chart layers can use the saved plots. Existing series, replay and permission checks still apply. Reload, a layout replacement and script removal discard the corresponding saved plots.

At `40c6ef1c` with the existing layer computation extracted intact, `isolates main Pine work across a candle history read (%s)` in `chart-analysis-page.route.spec.ts` failed 4/438 cases. A refused page blanked the plotted result during an ordinary read, a busy retry, the extension timer and a layout change. This conflicts with the existing C39 browser assertion.

In all four cases the normalized output with close 2 and plot value 2 now retains its object identity and identical serialized bytes. There are zero active results. Another reader or a revoked permission sees zero layers. A general 403 leaves zero plots. A pending reload holds no saved plots. Two run-removal tests initially lacked the new signal in their page fixture. The fixture now supplies it with all assertions intact.

## Checks

**676/676** targeted tests passed in 7 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 rule. Both `tsc --noEmit` checks passed before each commit.

- `src/app/features/chart-analysis/pages/chart-analysis-page/` · `chart-analysis-page.history.spec.ts` 4, `chart-analysis-page.route.spec.ts` 438, `chart-analysis-page.runs.spec.ts` 133, `chart-linked-charts.spec.ts` 51.
- `src/app/features/chart-analysis/replay/cut/` · `chart-projections.spec.ts` 9.
- `src/app/features/chart-analysis/scripts/` · `script-renderer.spec.ts` 36, `script-status.spec.ts` 5.

## Risk and handoff

Review together with `ad882aef`. A held plot uses memory until discarded. Verify the full candle, price, Pine and exposure snapshot and blocked downloads in `e2e/chart-matrix.spec.ts` under `readability C39 a history refusal retires export without changing candles, Pine or exposure`. The integrator owns the combined build, component, mocked browser, visual, accessibility and performance checks.
