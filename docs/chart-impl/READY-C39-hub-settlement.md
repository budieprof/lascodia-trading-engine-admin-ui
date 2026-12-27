# C39 · Keep real prices when the hubs reconnect

Review `3142ef9e9358eef05cce12323eb2e0674048c1d0` on `origin/wip/feat/chart-readability`. This follows the two 07:26 items and uses `chart-readability`. No flag defaults, order handlers, quote fields, storage or styles changed.

The main chart can receive pushes while it waits for history or for a session opening. A visible reconnect cancels obsolete reads while retaining that request's real prices. The scheduled recovery and the first page can arrive in either order. The chart waits for both before reading the tail. A replacement, cancellation, failed access check, replay or expired price still prevents restoration.

## Evidence

**533/533** targeted unit tests passed in 16 files. Ran `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` serially. Paths are relative to `src/app/features/chart-analysis/`. Both `tsc --noEmit` checks passed with `tsconfig.app.json` and `tsconfig.spec.json` before the commit.

- `pages/chart-analysis-page/` · `chart-candle-recovery.spec.ts` 105, `chart-session-store.spec.ts` 9, `chart-synthetic-recovery.spec.ts` 93, `chart-analysis-page.live.spec.ts` 30, `chart-analysis-page.route.spec.ts` 84, `chart-catch-up.spec.ts` 8, `chart-secondary-recovery.spec.ts` 78.
- `datafeed/` · `session-bars.spec.ts` 32, `minute-prints.spec.ts` 3, `aggregate.spec.ts` 10, `candle-recovery-pages.spec.ts` 16, `session-calendar.spec.ts` 20, `live-tick.spec.ts` 7, `live-tick.wick.spec.ts` 7, `feed-age.spec.ts` 10, `candle-reader.spec.ts` 21.

On `b03efdb1` nine of 98 tests failed. The real catch-up controller received both hub notifications around three pushes. On 1m, 1h, 2h and 4h, one ordering lost the close and the other lost the range. Both orderings now keep high 1.36, low 0.90 and close 1.29. In all eight cases one read started after the page and the timer were ready. The next push closed at 1.18. On a cancelled rollover the new response kept 1.34 and a late obsolete answer of 9 had no effect.

## Risks

Only the current minute of pending prices can be recovered locally. Additional history depends on the existing reads. The fixture drives the real scheduler with controlled visibility, clocks and responses. The integrator owns confirmation of subscription ordering in the mocked browser.
