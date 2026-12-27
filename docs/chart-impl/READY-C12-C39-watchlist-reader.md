# C12 and C39 · Guard watchlist timers and panel close

Review `59bd6b4dc60eb3aa07a2dcc3bf6c96da5deb6e9b` on `origin/wip/feat/chart-readability` for item 3 of the [14:09 review](OPERATOR.md). The changes use `chart-readability`. Flag defaults and live order paths are unchanged.

Watchlist saves use the reader captured by the root store. The 600 ms timer and panel close share one pending edit per list. Recovery preserves local changes, including edits made during creation of the seeded default. A changed reader blocks writes, follow-up activation, stale reads and old-symbol quote requests.

## Regression evidence

At `55f16f14`, the new `watchlist.service.spec.ts` failed 29 of 37 cases. Both saved lists and the default could be sent under another reader. With the first fix a further 1/39 failed when reopening the panel saw the assigned id before the create callback. The delayed callback now adopts the id and sends the second edit exactly once.

**132/132** targeted cases passed in 5 files. Each unit file ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Both app and spec `tsc --noEmit` checks passed before each code commit.

- `src/app/features/chart-analysis/watchlist/` · `watchlist-columns.spec.ts` 11, `watchlist-view-prefs.spec.ts` 18, `watchlist.model.spec.ts` 17, `watchlist.service.spec.ts` 39.
- `src/app/features/chart-analysis/workspace/` · `chart-save-reader.spec.ts` 47.

## Risks and handoff

The guard uses the shared session retry from `55f16f14`. The service still relies on full navigation to change readers. A request sent before the switch may finish at the server. Pending watchlist changes stay in memory.

The integrator owns the remaining combined checks listed in [REPORT.md](REPORT.md#turn-70-checks). The operator reviews and ships.
