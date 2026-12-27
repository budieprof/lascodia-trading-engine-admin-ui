# C25 and C39 · Pine input recovery requests

Review `abb6c6ee6f1bed0d481c64aa11e561324bc238df` on `origin/wip/feat/chart-readability`. The chart changes use `chart-readability`. Flag defaults and live order paths are unchanged.

Run requests capture the reader before subscription. The service checks it on the initial request, on the run that learns defaults after a validation refusal and on the retry with compatible overrides.

At `0724021f`, four of 54 cases in `chart-script.service.spec.ts` failed. A cold subscription could issue all three requests for another reader. A refusal and a late defaults result triggered extra requests, and a late final result was accepted. Now zero additional requests cross the switch. The same reader still sends exactly the original overrides, defaults and compatible overrides in that order.

## Checks

**346/346** targeted tests passed across 4 files. Each ran alone under the 23:58 rule with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Both app and spec `tsc --noEmit` checks passed before each commit.

- `src/app/features/chart-analysis/pages/chart-analysis-page/` · `chart-analysis-page.live.spec.ts` 30, `chart-analysis-page.runs.spec.ts` 201, `chart-linked-charts.spec.ts` 61.
- `src/app/features/chart-analysis/scripts/` · `chart-script.service.spec.ts` 54.

## Risk and handoff

An in-flight run can finish on the server. The chart discards its stale reply. Keep the existing U185 replay-source guard in place.

The integrator owns the combined build, component, mocked browser, visual, accessibility and performance checks. See [turn 69 filters](REPORT.md#turn-69-checks).
