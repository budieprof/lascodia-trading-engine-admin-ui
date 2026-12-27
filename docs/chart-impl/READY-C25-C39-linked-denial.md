# C25 and C39 · Remove denied scripts from linked views immediately

Review `6d606f0ec67da4e9f64e6d01abfb888709f63a7f` on `origin/wip/feat/chart-readability`. The change uses `chart-readability`. Flag defaults and live order paths are unchanged.

The linked row shows the required permission without exposing the name, text, inputs or result. Layer selection checks permission before sharing a main result. The owner’s underlying definition is retained for recovery. Permitted examples stay visible.

## Regression evidence

At `e46a2dd4`, 5/69 checks failed in `chart-linked-charts.spec.ts`. Denied saved scripts, strategies and editor copies exposed private state. A shared main result could still be drawn after the linked request stopped.

**866/866 passed** across 4 files. Each file ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Component files also used `--config vitest.components.config.mts`. Both app and spec `tsc --noEmit` checks passed before commit.

| Spec | Runner | Passed |
| --- | --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | Unit | 446 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | Unit | 347 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-linked-charts.spec.ts` | Unit | 69 |
| `src/app/features/chart-analysis/workspace/chart-panels.spec.ts` | Unit | 4 |

## Risks and handoff

Check the first frame after revocation in a split layout. The later shared-result fix also keeps these rows paused while access is being verified.

The integrator owns the [combined checks](REPORT.md#turn-74-checks). The operator reviews and ships.
