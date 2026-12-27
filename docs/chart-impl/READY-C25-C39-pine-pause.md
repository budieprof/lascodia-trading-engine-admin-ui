# C25 and C39 · Pause affected Pine scripts on grant loss

Review `962870138d0edde2f03a1f1c8cbd660ea64e0f02` on `origin/wip/feat/chart-readability`. The change uses `chart-readability`. Flag defaults and live order paths are unchanged.

Pine Logs and its digest stop exposing the inaccessible source. The pause strip identifies the missing permission. Only affected work is retired, including queued runs, linked reads, replay steps and warm sessions. Regrant resumes an attached script once for the same reader. Removed scripts and another reader’s runs stay stopped.

## Regression evidence

At `4ffb41e1`, `chart-analysis-page.runs.spec.ts` failed 5/218 with stale Logs, scheduling and a live request after revocation. Follow-up checks for linked retirement and a pending replay start failed 1/62 and 1/11 respectively. The final checks show no run for the revoked item on the next candle and one run on regrant. The independent item still schedules.

**872/872 passed** across 6 files. Each file ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Both app and spec `tsc --noEmit` checks passed before commit.

| Spec | Runner | Passed |
| --- | --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.editor.spec.ts` | Unit | 44 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | Unit | 446 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | Unit | 218 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-linked-charts.spec.ts` | Unit | 62 |
| `src/app/features/chart-analysis/replay/replay-script-sessions.spec.ts` | Unit | 11 |
| `src/app/features/chart-analysis/scripts/chart-script.service.spec.ts` | Unit | 91 |

## Risks and handoff

The last calculation can remain on the main chart while paused. The pause strip names the missing grant. Locally retired engine sessions may need to expire server-side. Verify the live template and the open Logs dock with the mocked engine.

The integrator owns the [combined checks](REPORT.md#turn-72-checks). The operator reviews and ships.
