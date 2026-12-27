# C25 and C39 · Editor source and buffer isolation

Review `90c131a349bce3c4c089394d5c800515d775f328` on `origin/wip/feat/chart-readability`. The chart changes use `chart-readability`. Flag defaults and live order paths are unchanged.

Reader changes reset the editor key, source cache, draft and assistant text. The dock creates a fresh editor for the new reader, including its undo history. Pending and landed chart runs carry their owner in memory. Late strategy source replies cannot populate the new cache.

At `18b1082f`, eight of 20 cases in `chart-analysis-page.editor.spec.ts` failed. Tests cover two organisations with strategy 7, old and new read failures, a round trip, a pending or active row before detachment and sign-out. The same-reader and flag-off controls keep the cached source.

## Checks

**678/678** targeted tests passed across 4 files. Each ran alone under the 23:58 rule with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Both app and spec `tsc --noEmit` checks passed before each commit.

- `src/app/features/chart-analysis/pages/chart-analysis-page/` · `chart-analysis-page.dock.spec.ts` 11, `chart-analysis-page.editor.spec.ts` 20, `chart-analysis-page.route.spec.ts` 446, `chart-analysis-page.runs.spec.ts` 201.

## Risk and handoff

The editor is remounted when the reader changes. Same-reader candle interruptions leave the buffer in place. Keep `18b1082f` before this change and verify the real dock, including editor undo, in the combined build.

The integrator owns the combined build, component, mocked browser, visual, accessibility and performance checks. See [turn 69 filters](REPORT.md#turn-69-checks).
