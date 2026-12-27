# C25 and C39 · Preserve explicit strategy choices across the first replay close

Review `533cc4ee9486b212dd4a57f9b565eddf60367631` on `origin/wip/feat/chart-readability`. The change uses `chart-readability`. Flag defaults and live order paths are unchanged.

A calculation waiting for its first eligible candle now remembers whether the user explicitly added the script. At the first close, a later strategy retires the returning one on success and offers Undo. A failed choice leaves the earlier definition available.

## Regression evidence

At `7f8a1579`, `chart-analysis-page.runs.spec.ts` failed 3/960 cases. Both response orders and Undo lost the correct previous strategy because replay treated every waiting addition as a rerun.

Test names include `honours a later strategy through the returning chart’s first replay close`.

**1459/1459 passed** across 4 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Both app and spec `tsc --noEmit` checks passed before commit.

| Spec | Runner | Passed |
| --- | --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.editor.spec.ts` | Unit | 47 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | Unit | 447 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | Unit | 960 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.strategy.spec.ts` | Unit | 5 |

## Risks and handoff

Before the first closed bar, add another strategy and deliver both replies in either order. Check Undo, a failed replacement, a newer save, permission loss and replay exit. Each bounded request must end at the first bar close.

The integrator owns the [combined checks](REPORT.md#turn-79-checks). The operator reviews and ships.
