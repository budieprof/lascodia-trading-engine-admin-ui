# C24 · Keep a replay step through a display change

Review `696423d59eb98c3548f4e6d51c3eec64e7396744` on `origin/wip/feat/chart-readability` with `chart-readability` enabled. Flag defaults and live order paths are unchanged.

A change to style or visibility replaces the layer wrapper but keeps the underlying calculation. A valid step now lands on the latest wrapper when the item, inputs, result, reader, series, chart type and previous head still match. The existing scheduler ticket check runs first.

At `566fde1a`, `keeps a replay step and the latest display settings without a full run (%s)` in `chart-analysis-page.runs.spec.ts` failed 2/78 tests. Hiding the indicator or changing its precision and scale labels during a step each caused one extra full run. Each now preserves the display changes with zero full runs, one two-bar step, no session stop, and the same 12 bars and Pine outputs as an untouched control. The flag-off control still takes the existing fallback.

## Checks

**143/143** targeted tests passed in 5 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 rule. Both `tsc --noEmit` checks passed before each commit. Paths start at `src/app/features/chart-analysis/`.

- `pages/chart-analysis-page/` · `chart-analysis-page.live.spec.ts` 30, `chart-analysis-page.runs.spec.ts` 78.
- `replay/` · `replay-script-sessions.spec.ts` 7.
- `scripts/` · `script-display.spec.ts` 14, `script-settings.spec.ts` 14.

## Risk and handoff

A failed step still uses the ordinary full-run fallback. Check the displayed values and request counts while changing visibility during replay. Apply the operator’s latest source eligibility decision alongside this change. The integrator owns combined builds, components, mocked browser checks, visuals, accessibility and performance.
