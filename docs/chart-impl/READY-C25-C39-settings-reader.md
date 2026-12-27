# C25 and C39 · Pine Settings after a reader change

Review `11142b137c30ba212a0c45bb0a7382cfc1bcc4f6` on `origin/wip/feat/chart-readability`. The chart changes use `chart-readability`. Flag defaults and live order paths are unchanged.

Settings now keeps strategy defaults, pending lookups and save feedback with their reader. The dialog, tester and template actions reject a run that belongs to someone else, even before the page detaches it.

At `0dc36c38`, six of 22 cases in `script-settings.spec.ts` failed. The cases covered cached and pending inputs for strategy 7, late successes and failures, a failed second read, actions during detachment and save feedback. Tests now require an independent lookup for the new reader and no prior defaults or error messages. Same-reader and flag-off controls preserve reuse.

## Checks

**233/233** targeted tests passed across 4 files. Each ran alone under the 23:58 rule with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Both app and spec `tsc --noEmit` checks passed before each commit.

- `src/app/features/chart-analysis/pages/chart-analysis-page/` · `chart-analysis-page.runs.spec.ts` 201, `chart-analysis-page.strategy.spec.ts` 5.
- `src/app/features/chart-analysis/scripts/` · `script-input-templates.spec.ts` 5, `script-settings.spec.ts` 22.

## Risk and handoff

A failed current read still uses the source defaults. The integrator should verify the Settings and Strategy Tester inputs together on a switch.

The integrator owns the combined build, component, mocked browser, visual, accessibility and performance checks. See [turn 69 filters](REPORT.md#turn-69-checks).
