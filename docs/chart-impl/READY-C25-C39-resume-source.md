# C25 and C39 · 11 · Read the current saved source before resuming Pine

Review `cc795f0bcefd443252352759066107b0d8b49508` on `origin/wip/feat/chart-readability`. The change uses `chart-readability`. Flag defaults and live order paths are unchanged.

The page permission effect and linked panes read saved scripts again after access returns. A saved row waits through the detail request. The reply must still match the script, permission, reader and attachment. The main chart reports an unreadable script as paused. Editor copies continue using their submitted text.

## Regression evidence

At `72fcc499`, `chart-analysis-page.runs.spec.ts` failed 7/284 before the page effect was extracted for the tests and `chart-linked-charts.spec.ts` failed 1/63. The passing effect cases cover an ignored push, opening a layout without access, a late reply after removal, another reader, another revocation and a failed read. There is one resumed run with the current saved source and zero detail lookups for editor copies.

**934/934 passed** across 5 files. Each file ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Component files also used `--config vitest.components.config.mts`. Both app and spec `tsc --noEmit` checks passed before commit.

| Spec | Runner | Passed |
| --- | --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.editor.spec.ts` | Unit | 47 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | Unit | 446 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | Unit | 284 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-linked-charts.spec.ts` | Unit | 63 |
| `src/app/features/chart-analysis/scripts/chart-script.service.spec.ts` | Unit | 94 |

## Risks and handoff

Include the replay and candle recovery follow-ups. Verify slow and refused detail reads with linked panes open. A failed read needs a reload or another permission recovery.

The integrator owns the [combined checks](REPORT.md#turn-73-checks). The operator reviews and ships.
