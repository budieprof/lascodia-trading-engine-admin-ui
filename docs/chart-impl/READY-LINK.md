# LINK · C14 linked charts · 26 December 2026

Integration item 8 for operator review on `feat/chart-readability` from `c684f5c6`, implemented in `97a9d102`.

**Flag** · `chart-readability` governs the new display controls. Drawing sync defaults off. The disabled flag restores the legacy four switches, shared symbol rendering, crosshair snap and keyboard path. This increment leaves trade targeting and live editing to the operator’s separate main-branch changes.

## What to review

- In **Select layout**, assign two charts to the same link group. Each chart names its group and shows the active chart in words. F6 and Shift+F6 move focus in either direction inside the chart grid. Price scales remain independent.
- Matching uses the target’s UTC opens and bar duration. The target shows its own close and displayed time. A missing bar clears the cursor and OHLC. The chart explains the gap in the chosen time zone. A partial or missing range has separate text for each group.
- **Sync drawings** shows eligible main-chart records on linked charts of the same instrument. The original anchors stay intact. Copies have no handles or edit targets and disappear on unlink, disabling sync or crossing a future anchor in replay. Each skipped tool type has a reason. Other instruments keep their own drawings.
- Link changes stage locally for this layout revision. The next ordinary layout save includes them. Reopening keeps the staged choices. Returning from replay restores each surviving series’ previous viewport while suppressing automatic range updates.

## Verification before the operator’s merges

- **226/226 Vitest** · `chart-linked-charts.spec.ts` 19, `chart-keyboard.spec.ts` 12, `chart-page-sections.spec.ts` 40, `bar-match.spec.ts` 18, `linked-drawings.spec.ts` 10, `pane-chrome.spec.ts` 9, `drawing-panes.spec.ts` 17, `drawing-infra.spec.ts` 44, `workspace-state.spec.ts` 24 and `workspace-sync.service.spec.ts` 33.
- **30/30 mocked Chromium** · `chart-matrix.spec.ts` 19 including 3 LINK, `chart-dense.spec.ts` 6, `order-safety.spec.ts` 4 and `a11y.spec.ts` 1. Both LINK axe scans found zero serious or critical issues. No forbidden request or ticket during the guarded actions. Account and external exposure stayed visible. The H1/M15 test caught a stale synthetic legend and covered status row at 390×844. The C23 list test caught a range echo that changed spacing from 8 to 6.38235 and the offset from 5 to 0. After correction, both the main and the comparison chart returned to their recorded state.
- **Measurements** · Pan p95 18 ms off and on (126 and 124 frames, limit 20 ms). Inspector p95 35 ms over 24 samples (limit 100 ms). Zero errors in 36 geometry observations, 120 legs accounted for, matched record and Pine hashes across 60 combinations, zero missing highs or lows in 1,130 checks. Flag-off light SHA-256 `ec82be564b1bace21d372bef712fbd17bcd71871f72d2a3f71be9d2299f05f47` matched `f4635f24`.
- **15/15 strict Linux frames** · All five `chart-dense.visual.spec.ts` frames passed three times before the harness merge, with existing thresholds. Production passed in 98.723 s. Initial bundle 1.99 MB and chart page CSS 21,492 bytes against 28 kB. Scoped format, ESLint, Angular compilation and whitespace checks passed.
- Local evidence includes `tmp/link-nav.log`, `tmp/link-recheck.log`, `tmp/link-recheck/*/linked*.png`, `tmp/link-linux.log` and `tmp/link-build.log`.

## Risks

A narrow chart uses a two-line status row and scrolls longer details horizontally. Desktop reserves 26 px, mobile 44 px. Local preferences can be lost if the browser cache is cleared before an ordinary save. The order guard and live editing require the operator’s release gate after integration. All browser traffic stayed within the local mocked harness.
