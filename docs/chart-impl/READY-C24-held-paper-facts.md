# C24 · Price paper trades on the held symbol

Review `3bc42ae2ca5f3d0d30d9509fadad170806a43c51` on `origin/wip/feat/chart-readability` with `chart-readability` enabled. Flag defaults and live order paths are unchanged.

During a pending or failed symbol switch, the page's replay controller uses the instrument of the candles on screen for precision, pip size and paper P&L. The lookup uses local catalogue and pair data with the held price and precision hints. A matching chart keeps the existing callbacks.

`prices a paper trade from the held candles during a symbol switch (%s)` in `chart-analysis-page.route.spec.ts` failed 2/367 tests at `27717b10` with both candle transports mocked. Selecting USDJPY while holding EURUSD changed the existing trade and priced a new buy at 1.262 with a 1.162 stop and 1.462 target. The existing trade now stays unchanged and the new buy enters at 1.25012, with stop 1.24912, target 1.25212 and initial P&L of −1.2 pips and −12 money units. Two chart loads only. The flag-off control retains the original 1.262 entry.

## Checks

**403/403** targeted tests passed in 4 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 rule. Both `tsc --noEmit` checks passed before the commit. Paths start at `src/app/features/chart-analysis/`.

- `datafeed/` · `instrument-facts.spec.ts` 16.
- `pages/chart-analysis-page/` · `chart-analysis-page.route.spec.ts` 367.
- `replay/` · `paper-broker.spec.ts` 12, `replay-controller.spec.ts` 8.

## Risk and handoff

This keeps paper trading available while waiting. The paper book still clears on a successful change of series. Verify the held symbol and paper figures during a failed switch. No changes to live quotes, tickets, ladder or order lines. The integrator owns combined builds, components, mocked browser checks, visuals, accessibility and performance.
