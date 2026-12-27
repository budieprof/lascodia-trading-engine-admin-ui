# C24 · Explain why a Pine script is waiting

Review `27717b1055e8b02d91a7f430caa292ff58e10d2a` on `origin/wip/feat/chart-readability` with `chart-readability` enabled. Flag defaults and live order paths are unchanged.

The chip says “Pine is waiting for the selected chart’s candles.” when a bar has closed but the held symbol or interval still differs. The first-bar guidance remains while no bar has closed. A wait can change reasons without issuing a request or dropping the script's inputs.

At `d7bb9342`, 3/74 cases in `chart-analysis-page.runs.spec.ts` failed. `explains a pending %s switch on both script chips` reported the first-bar reason on both scripts during symbol and interval changes. `waits for the selected candles even when the previous series closes during loading` left that reason in place after the old bar closed. All three now show the right reason, keep zero requests while waiting and clear the chips after two resumed runs.

## Checks

**95/95** targeted tests passed in 4 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 rule. Both `tsc --noEmit` checks passed before the commit. Paths start at `src/app/features/chart-analysis/`.

- `pages/chart-analysis-page/` · `chart-analysis-page.editor.spec.ts` 10, `chart-analysis-page.runs.spec.ts` 74.
- `scripts/` · `script-run-state.spec.ts` 6, `script-status.spec.ts` 5.

## Risk and handoff

The message describes what Pine is waiting for. The existing chart load error still reports a failed read. Check the text on a narrow chip with a slow or failed switch. The integrator owns combined builds, components, mocked browser checks, visuals, accessibility and performance.
