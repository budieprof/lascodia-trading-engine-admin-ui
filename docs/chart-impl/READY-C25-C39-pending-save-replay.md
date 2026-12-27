# C25 and C39 · Use the pending save after a replay rewind or series change

Review `3d25a0d85b2240ee5ce83fd442e863f1962c32cd` on `origin/wip/feat/chart-readability`. The change uses `chart-readability`. Flag defaults and live order paths are unchanged.

When a new source is being read, moving the chart cancels the obsolete calculation. The new series, style or replay head uses that same lookup. An unreadable script stays paused with a retry message. A later save replaces the pending read.

## Regression evidence

At `a7b2d97e`, `chart-analysis-page.runs.spec.ts` failed 2/754 cases. Rewinding after Return ran the second revision twice before the third. Expanding to the main and layout paths reproduced 22/774 failures before the fix. The operator added `db7d696d` with review notes only during the checks.

Test names include `keeps saved revisions behind the restored replay head after Focus`, `reuses a later pending save when the`.

**1291/1291 passed** across 3 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Both app and spec `tsc --noEmit` checks passed before commit.

| Spec | Runner | Passed |
| --- | --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | Unit | 447 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | Unit | 774 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-linked-charts.spec.ts` | Unit | 70 |

## Risks and handoff

Verify the first eligible replay close, replay exit and a late reply after a rewind. Preserve the U185 replay-source guard. Check a refused detail, removal and the active viewer grant.

The integrator owns the [combined checks](REPORT.md#turn-78-checks). The operator reviews and ships.
