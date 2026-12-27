# C39 · Preserve real instrument prints until history arrives

Review `cbd123a7fd777e0997ced410bc5823618113fd4a` on `origin/wip/feat/chart-readability` after `110ec0a7`. Uses `chart-readability` with no changes to defaults, live orders, storage or styles.

The main chart now keeps the current minute's first print, subsequent high and low, and last print across an interrupted load. The split and comparison path uses the same bounded helper. When the next session is unknown, the main chart waits for a reported opening. A closed candle stays closed. The buffer adds no feed requests.

## Evidence

**428/428** targeted unit cases passed across 13 files. Both TypeScript checks passed. Paths relative to `src/app/features/chart-analysis/`. The [handoff](REPORT.md) lists the failing cases before the fix.

- `pages/chart-analysis-page/` · `chart-candle-recovery.spec.ts` 67, `chart-secondary-recovery.spec.ts` 78, `chart-session-store.spec.ts` 9, `chart-analysis-page.route.spec.ts` 48, `chart-analysis-page.live.spec.ts` 30, `chart-synthetic-recovery.spec.ts` 93, `chart-analysis-page.compare.spec.ts` 20.
- `compare/split-panel-recovery.spec.ts` 24.
- `datafeed/` · `minute-prints.spec.ts` 3, `live-tick.spec.ts` 7, `live-tick.wick.spec.ts` 7, `session-bars.spec.ts` 32, `aggregate.spec.ts` 10.

A burst of 10,001 prints retained four. On 1m, 1h and 2h the newest candle kept high 1.41, low 0.82 and close 1.19. A first price during a pending session read survived either the current response or a later one. Stale, cancelled and closed-period prices did not override history.

## Risks

Only the newest minute is retained. Older minutes depend on the service. No pending single-instrument price is used to seed a spread or ratio. Synthetic charts retain their existing per-leg reconciliation. Combined browser evidence still belongs to the integrator.
