# C39 · Recover main history after a reconnect during the first page

Review `110ec0a704b4d05548d988879d2747e5ab5407bc` on `origin/wip/feat/chart-readability`. Uses the existing `chart-readability` flag. No flag, order, storage or style changes.

The current main request can remember that a catch-up happened while history was pending. Only an accepted response supplies a starting point. Multiple triggers during loading produce a single recovery, taking the place of the initial minute refresh where one already existed. Cancellation or a replacement clears the request.

## Evidence

**298/298** passed in nine targeted unit files. Both TypeScript configs passed. Paths relative to `src/app/features/chart-analysis/`.

- `pages/chart-analysis-page/` · `chart-analysis-page.route.spec.ts` 48, `chart-session-store.spec.ts` 9, `chart-candle-recovery.spec.ts` 52, `chart-synthetic-recovery.spec.ts` 93, `chart-analysis-page.live.spec.ts` 30, `chart-catch-up.spec.ts` 8.
- `datafeed/` · `session-bars.spec.ts` 32, `aggregate.spec.ts` 10, `candle-recovery-pages.spec.ts` 16.

On `62b0864a` two new page cases failed. Neither 1m nor 2h started the expected read. The 1h control passed. After the fix, a trading reconnect and a tab show before history landed resulted in one initial read and one follow-up on each interval. All three expected candles matched in each fixture. Cancellation, replay, replacement, denial, page exit and empty history produced no delayed read.

## Risks

This increment recovers history. Preserving a newer push needs the separate pending-price change. A failed first page supplies no cursor. The integrator still needs to verify the mocked subscriptions, visibility events and both flag states in the combined build.
