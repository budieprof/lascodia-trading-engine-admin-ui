# C39 · Check candle access before restoring a Focus chart

Review `1374d1b7cff8d7c73f92f2a59d263d59347644ad` on `origin/wip/feat/chart-readability` with the other turn 52 commits in [REPORT](REPORT.md). The existing `chart-readability` flag gates this behavior. All defaults and order paths are unchanged.

After a switch in Focus, Return checks the reader that loaded the saved candles, changes to the selected person or organisation, current permission and any intervening refusal. The account selection alone does not invalidate the return point. If access changed, the chart restores the axes with empty bars, clears the saved run results and synthetic note, and shows the refusal or a reload message. A new authorised load is required to use those candles. The existing book refresh runs on both paths.

## Evidence

**460/460** targeted tests passed in 8 files. Ran `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` serially. Paths are relative to `src/app/features/chart-analysis/`. Both `tsc --noEmit` checks passed with `tsconfig.app.json` and `tsconfig.spec.json` before the commit.

- `pages/chart-analysis-page/` · `secondary-candle-reader.spec.ts` 3, `chart-analysis-page.route.spec.ts` 90, `chart-synthetic-recovery.spec.ts` 93, `chart-candle-recovery.spec.ts` 125, `chart-analysis-page.live.spec.ts` 30, `chart-secondary-recovery.spec.ts` 78, `chart-analysis-page.compare.spec.ts` 20.
- `datafeed/` · `candle-reader.spec.ts` 21.

On `d746e299`, five of 90 cases failed. The previous reader or bars returned after a direct identity change, a switch away and back, a loss of permission, a revocation followed by renewed permission or an entitlement refusal.

In all five cases the obsolete response was ignored and a catch-up read nothing. The active refusal text remained visible. Each explicit authorised reload made one fresh request and restored the current reader. Changing only the account list from 7 to 7,8 kept the original array and the pending 3.125 close. The checks counted two chosen history loads and zero new history, hours or tail reads on Return on the 4h grid.

## Risks

The unit harness controls identity, account and permission changes directly. Confirm the reload message, entitlement text and visibility of live and external exposure in the combined mocked gate. Stored intervals retain the existing guarded trading-hours lookup. Operator review is pending.
