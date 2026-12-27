# C25 and C39 · Recover a re-added main script after a new save

Review `a79f4992e70b2c52659bf33850d7f28a64110e3a` on `origin/wip/feat/chart-readability`. The change uses `chart-readability`. Flag defaults and live order paths are unchanged.

Removing the main script retires its queued recovery. A new push or reconnect after re-adding the script during the Return render creates a fresh snapshot for the new attachment and grant. Only that attachment may use the answer. A second removal or a later editor Update still wins.

## Regression evidence

At `0c6d0a34`, `chart-analysis-page.runs.spec.ts` failed 3/827 cases. A push or reconnect could leave the re-added script paused because it still carried the original removal. Reusing the same item object also reproduced the fault.

Test names include `distinguishes a new main attachment during the Return render`.

**1391/1391 passed** across 4 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Both app and spec `tsc --noEmit` checks passed before commit.

| Spec | Runner | Passed |
| --- | --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.editor.spec.ts` | Unit | 47 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | Unit | 447 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | Unit | 827 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-linked-charts.spec.ts` | Unit | 70 |

## Risks and handoff

Send an old reply without a new save and confirm no new run. With a separate notification, check one fresh read and one calculation with the new inputs. Repeat with a grant change, a second removal or an editor Update.

The integrator owns the [combined checks](REPORT.md#turn-78-checks). The operator reviews and ships.
