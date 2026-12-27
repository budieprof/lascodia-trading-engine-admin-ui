# C24 · Read finer prices for the candles on screen

Review `d556c67443902c8f87fec62be460943d72ea8c85` on `origin/wip/feat/chart-readability` with `chart-readability` on. Flag defaults and live order paths are unchanged.

The replay controller now takes its intrabar symbol, tick symbol and tick source eligibility from the candles it is stepping through. The callbacks read the current held series at request time. The selected symbol still applies before any series is held and on the legacy path.

In `chart-analysis-page.route.spec.ts`, `reads %s for the held symbol while the replacement is %s` uses the page callbacks. With the original callbacks extracted at `e02422a6`, 4/359 failed. During a pending USDJPY load and after failure, both 1m and tick reads returned USDJPY prices on EURUSD bars. A source carrying only EURUSD was also dropped. All four now request EURUSD, the 1m close and first bid are 1.25 and stepping one millisecond advances to 1.26. The original closed candle remains unchanged.

## Evidence

**398/398** targeted tests passed in 7 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 rule. Both `tsc --noEmit` checks passed before the commit. Paths start at `src/app/features/chart-analysis/`.

- `pages/chart-analysis-page/` · `chart-analysis-page.route.spec.ts` 359, `chart-session-store.spec.ts` 9.
- `replay/` · `replay-controller.spec.ts` 8, `replay-cursor.spec.ts` 10, `replay-isolation.spec.ts` 1, `tick-replay.spec.ts` 8.
- `workspace/modes/` · `focus-session.spec.ts` 3.

## Risk and handoff

Keeping the held series available lets replay advance while the new symbol is pending. Confirm the selector, price rendering and the source shown on a failed load in the combined gate. The integrator owns combined builds, components, mocked browser checks, visual comparisons, axe and performance.
