# C25 and C39 · Supersede saved-script reads during permission recovery

Review `bd092b2167ba42013c654b51e997df439630f59a` on `origin/wip/feat/chart-readability`. The change uses `chart-readability`. Flag defaults and live order paths are unchanged.

The main chart, the first pending layout run and linked panes now take the latest notification or reconnect read while access recovers. Attached panes share that replacement GET and keep their own inputs. A late answer cannot restore a removed row or run for a new reader.

## Regression evidence

At `ec8fc6f0`, 32/334 checks failed in `chart-analysis-page.runs.spec.ts`. Notifications during recovery missed pending rows or left the earlier detail read active. Additional cases cover one pane finishing first, refusal and reconnect, and removing just one pane.

**947/947 passed** across 4 files. Each file ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Component files also used `--config vitest.components.config.mts`. Both app and spec `tsc --noEmit` checks passed before commit.

| Spec | Runner | Passed |
| --- | --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | Unit | 446 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | Unit | 339 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-linked-charts.spec.ts` | Unit | 63 |
| `src/app/features/chart-analysis/scripts/chart-script.service.spec.ts` | Unit | 99 |

## Risks and handoff

The tests use mocked notifications. Check delayed detail responses, loss of viewer permission and removal of one pane during the combined journeys. Include the later recovery fixes in this turn in the release review.

The integrator owns the [combined checks](REPORT.md#turn-74-checks). The operator reviews and ships.
