# C25 and C39 · Keep suspended Pine scripts with the original reader

Review `23a77d0ec56088736dd35cfd758dffe885896857` on `origin/wip/feat/chart-readability`. The change uses `chart-readability`. Flag defaults and live order paths are unchanged.

A suspension before the first candle selection now checks the reader on every completed and pending row. A later identity cannot take ownership. A mixed set stays paused because no single reader owns it. The same reader can resume an unambiguous set.

## Regression evidence

At `30180719`, `chart-analysis-page.runs.spec.ts` failed 4/609 cases. A person or organisation change before suspension could expose a script name and run the previous reader’s source. A further test covers mixed ownership.

Test names include `keeps the suspended definition with the reader that owns the Pine row`.

**1083/1083 passed** across 3 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Component specs also used `--config vitest.components.config.mts`. Both app and spec `tsc --noEmit` checks passed before commit.

| Spec | Runner | Passed |
| --- | --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | Unit | 447 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | Unit | 610 |
| `src/app/features/chart-analysis/workspace/workspace-state.spec.ts` | Unit | 26 |

## Risks and handoff

Check startup, sign-out and a round trip to the original reader. A mixed set must remain paused. No names or calculations are available to another reader.

The integrator owns the [combined checks](REPORT.md#turn-77-checks). The operator reviews and ships.
