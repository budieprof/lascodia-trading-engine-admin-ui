# C39 · Retry failed 1m history after a tab return or reconnect

Review `a1a72db14c6dc61064d5bc8d74d325bfc2fb8456` on `origin/wip/feat/chart-readability`. This extends the same pending read used for Focus Return to real 1m charts after a tab is shown or a hub reconnects. It requires `chart-readability`. Flag defaults, flag-off calls, spreads, ratios, other intervals, trading hours and all order paths are unchanged.

After a transient failure or incomplete response, the next live minute poll starts from the confirmed opening plus 1 ms. Existing ticks continue to move the current bar. An account-list change for the same reader no longer abandons the outstanding 1m read. A successful answer, including an empty one, completes recovery. A replacement load, symbol, interval, reader or access loss retires it.

## Evidence

**860/860** targeted tests in 27 files passed. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 operator rule. Both `tsc --noEmit` checks passed with `tsconfig.app.json` and `tsconfig.spec.json` before the code commit. Paths start at `src/app/features/chart-analysis/`.

- `pages/chart-analysis-page/` · `chart-analysis-page.compare.spec.ts` 20, `chart-analysis-page.history.spec.ts` 4, `chart-analysis-page.live.spec.ts` 30, `chart-analysis-page.route.spec.ts` 240, `chart-candle-recovery.spec.ts` 132, `chart-catch-up.spec.ts` 9, `chart-scheduler.spec.ts` 3, `chart-secondary-recovery.spec.ts` 82, `chart-session-store.spec.ts` 9, `chart-synthetic-recovery.spec.ts` 95, `secondary-candle-reader.spec.ts` 3.
- `datafeed/` · `aggregate.spec.ts` 10, `candle-feed.spec.ts` 49, `candle-reader.spec.ts` 21, `candle-recovery-pages.spec.ts` 16, `feed-age.spec.ts` 10, `forming-bar.spec.ts` 15, `live-tick.spec.ts` 7, `live-tick.wick.spec.ts` 7, `minute-prints.spec.ts` 3, `session-bars.spec.ts` 32, `session-calendar.spec.ts` 20.
- `workspace/modes/` · `focus-session.spec.ts` 3.
- `datafeed/quality/` · `request-sequencer.spec.ts` 15.
- `compare/` · `synthetic.spec.ts` 7.
- `replay/` · `replay-controller.c23.spec.ts` 10, `replay-controller.spec.ts` 8.

Six of 240 cases in `chart-analysis-page.route.spec.ts` failed on `434a6396` before the change.

- `retries a failed %s catch-up after the original Focus gap was already filled` · showing the tab and reconnecting either hub each made two calls across both interruptions. The failed second call never retried. Now the third call recovers the two missed rows from the same cursor. The newer 1.27 close stays on screen. The next minute sends no fourth call.
- `keeps a reconnect read across an account update after the Focus gap was filled` · the account change unsubscribed the second call. It now finishes without a replacement.
- `retries an incomplete 1m catch-up that began %s initial history without Focus` · both timings stopped at one call. The second call now fills the two closed bars and ordinary polls then remain idle.

Quiet-market, permission refusal, refresh and changed-reader controls all passed before and after the change.

## Risks

A continuing outage can cause another history attempt at each visible live minute poll. A long gap can need several pages per attempt. Concurrent routine polls share the active read. There is no new timer. Verify request counts, exposure refresh and replay isolation with the combined mocked build.
