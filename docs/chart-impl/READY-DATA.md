# DATA · C26 request sequencing and feed quality · 26 December 2026

Integration item 4 on `feat/chart-readability`, based on `236eddf1`.

**Flag** · The operator's `chart-readability` setting remains on. Off keeps the original candle call signature, trade loader, quote-age label and replay behaviour. No change to live editing, account scope settings or rollout configuration.

## What changed

- The main chart checks the latest request for the symbol, interval, accounts and signed-in identity before accepting candles, reporting errors or clearing loading. Superseded requests release their HTTP subscriptions. The stored and session grids and synthetic results check cancellation before writing the shared caches.
- An account switch during loading replaces the in-flight request. Once the chart has loaded, an account change refreshes the account data without fetching the candles again.
- The enabled trade loader sequences positions, the complete working-order group, closed trades, paper, signals and martingale rungs separately. Scope changes cancel the previous selection. A timeframe change keeps confirmed account exposure visible during refresh. The old `loads.positions`, `loads.orders`, `loads.closed` and `loads.paper` checks are on the disabled path.
- The quality details use the accepted tick's source and any reported delay, the matching active tick subscription or history, a candle entitlement refusal and the displayed CME mapping where available. The candles keep their own source when the order-flow layer uses futures. These details start no watch or request.
- The axis and quote row use the same clock rules. Amber starts at three seconds and red at fifteen. A confirmed closure is neutral. Replay suppresses the live age and live source. Other quality warnings cannot turn a fresh quote red.
- Axe identified 14 low-contrast labels and descriptions in the details at 4.22:1 against 4.5:1. The scoped text now uses the console's secondary text token. The operator's popover placement and global theme were left intact.

## Verification

| Local check | Evidence |
| --- | --- |
| Targeted Vitest | **169/169** in `request-sequencer.spec.ts` (15), `data-quality.spec.ts` (29), `missing-intervals.spec.ts` (14), `candle-feed.spec.ts` (32), `live-tick.spec.ts` (7), `feed-age.spec.ts` (9), `orderflow-feed.spec.ts` (16), `stream-heatmap.spec.ts` (12), `chart-analysis-page.route.spec.ts` (15), `chart-analysis-page.live.spec.ts` (5) and `trade-layers-loader.spec.ts` (15). |
| Angular components | **16/16** in `data-quality-chip.component.spec.ts`. Targeted strict Angular compilation and ESLint passed. |
| Mocked Chromium DATA cases | **3/3** in `chart-matrix.spec.ts` at 1440×900, DPR 2. A delayed EURUSD quote remained scoped to EURUSD after a GBPUSD tick. The indicator recovered from red through amber to fresh. Replay hid live details and age when enabled. Off kept its age and had no quality chip. Zero serious or critical findings on the full page with the details open. |
| Account race | With 400 H1 candles, a scope switch replaced the one pending request. The previous account's refusal could neither clear loading nor set an error. The second answer completed the chart. Restoring account 71 showed both account and external exposure and made no third H1 request. |
| Wider mocked regression | **38/38** across `chart-matrix.spec.ts` (25), `chart-dense.spec.ts` (8), `order-safety.spec.ts` (4) and `a11y.spec.ts` (1) before the final duplicate refresh fix. No trading UI or non-GET outside the four permitted list reads during guarded interactions. |
| Geometry and fidelity | Zero errors in 36 observations, zero record or Pine differences across 60 cases and zero clipped highs or lows across 1,130 endpoints. Local flag-off SHA-256 matched the `f4635f24` reference at `ec82be564b1bace21d372bef712fbd17bcd71871f72d2a3f71be9d2299f05f47`. |
| Timing | Pan p95 measured 17 ms off and 18 ms on over 124 frames each against 20 ms. Inspector p95 was 34 ms over 24 samples against 100 ms. The stale warning took 12,871.4 ms against 15,000 ms. |
| Final mocked regression | **15/15** across `chart-matrix.spec.ts` (11) and `order-safety.spec.ts` (4) after isolating the account effect's dependencies. The new H1 to M15 assertion caught four position reads before the fix. It now verifies exactly two position reads (open and closed) and three working-order reads in total. Includes all three DATA cases and C23/C24 replay coverage. |
| Strict Linux visual | Final **15/15** in `chart-dense.visual.spec.ts`, five frames repeated three times with zero differences. The earlier three passes also matched. No change to the harness, masks, thresholds or baselines. |
| Final production build | Passed in 62.299 s, 2.00 MB initial. Scoped chart page CSS was 21,042 bytes in `chunk-Bef6spcc.js` against 28 kB. |

## Limits and review notes

- Delays come from explicit tick metadata or the corresponding active tick subscription or history. A quiet feed by itself cannot establish a licence delay. A CME label needs an active mapped layer. Missing backfill provenance remains unreported by the engine.
- This checkout still uses the compositor completion option. Recheck after the operator merges the separate `5ef6350f` raster change. The numerical visual target passed on this revision.
- All checks ran locally. Heavy jobs used `/tmp/lascodia-heavy.sh`. Browser tests used the isolated static server and mocked HTTP and WebSocket endpoints. Local evidence includes `tmp/data-unit.log`, `tmp/data-comp.log`, `tmp/data-browser.log`, `tmp/data-count-before.log`, `tmp/data-browser-final.log`, `tmp/data-linux-final.log`, `tmp/data-build-final.log` and `tmp/data-browser-final/*/data-quality.png`.
