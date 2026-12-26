# Chart release candidate · 26 December 2026

**Candidate** · `cba05d46bf9ff990d9a27f7e618937c30ed2772e` on `origin/wip/feat/chart-readability` for the console integrator. The combined gate and shipping are with the operator. [REPORT.md](REPORT.md) has the exact filters and failure evidence.

## Contents and flags

- [LINK](READY-LINK.md) adds gap feedback, pane focus and opt-in compatible drawing sync. Replay exit now restores both recorded viewports. [MODES](READY-MODES.md) covers Focus and Return, layout recovery, previews, fullscreen and the immersive workspace. [Watchlist](READY-WATCHLIST-GRID.md) adds accessible cells, section names, status contrast and populated coverage. These changes use `chart-readability`.
- Main `8bf0fcf6` merged in `09c8afc4`. The complete `public/config.json` matches main byte for byte. Main already enables `chart-readability`, `chart-link-trade-guard`, `ladder-live-edit-safety` and `chart-live-order-editing` for accounts 17, 24 and 26 with `realAccounts` set to [27]. Both lab flags are off. All trading code and the trade-target guard match main.
- `chart/p1-int` at `5ef6350f` merged in `cba05d46`. The five Linux frames and visual spec match that branch exactly. Only the shell footer is masked. Partial raster is disabled only for chart visual runs. The proxy guard remains intact. Pixel count, ratio and threshold are all zero.

## Verification boundary

- On `d0c87307`, the final allowed job passed **23/23** Angular component tests, the development build in **93.549 s**, and **9/9** mocked Chromium cases. These cover four MODES cases, three LINK cases, populated watchlist axe and C23 via list. No serious or critical findings, forbidden requests or transient tickets. The candidate's `src`, `e2e/chart-matrix.spec.ts` and `e2e/support` match that revision.
- Earlier targeted runs passed **226/226** LINK Vitest, **30/30** LINK regression browser checks, **46/46** watchlist units, **283/283** MODES units and **30/30** MODES component checks. Before the merges, LINK's production build passed with 21,492 bytes of chart page CSS against 28 kB. All **15/15** strict Linux comparisons passed with the earlier harness.
- The final merge passed Git ancestry, whitespace, source, guard, flag and visual fixture comparisons. The combined production build, merged Linux comparisons and execution safety gate await the integrator under the one-run rule.

## Risks

The guarded browser runs use a mocked engine. They cannot certify a live account. Real account editing comes from the operator's main configuration and requires the separate safety gate. The disabled readability path retains the original watchlist data rows. Local presentation choices can be lost if browser storage is cleared before the next ordinary save. CH-0.sustained evidence is with HEAP. There is no overall P0/P1 sign-off here.
