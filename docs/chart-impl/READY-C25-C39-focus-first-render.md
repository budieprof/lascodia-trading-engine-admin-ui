# C25 and C39 · Recover the newest save after Focus Return

Review `64b9b9bbe559cf893c824fd5246c575932494362` on `origin/wip/feat/chart-readability`. The change uses `chart-readability`. Flag defaults and live order paths are unchanged.

A save or reconnect arriving between Return and the first render now replaces any earlier work queued for that saved id. The page checks the viewer and surviving row again after rendering. Repeated pushes require one lookup and a matching pane can share the result.

## Regression evidence

At `9c5a3436`, `chart-analysis-page.runs.spec.ts` failed 32/706 cases. The lookup could start during Return and a callback from the earlier recovery could supersede it or initiate a second request.

Test names include `takes the newest notification between Return and first render`.

**1223/1223 passed** across 3 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Both app and spec `tsc --noEmit` checks passed before commit.

| Spec | Runner | Passed |
| --- | --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | Unit | 447 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | Unit | 706 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-linked-charts.spec.ts` | Unit | 70 |

## Risks and handoff

Exercise the main chart, a matching pane, a different series and a pane without a main script. Revoke access or remove the row before paint. Verify that Return sends no display write and the latest source wins.

The integrator owns the [combined checks](REPORT.md#turn-78-checks). The operator reviews and ships.
