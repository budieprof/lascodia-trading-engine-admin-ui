# C24 · Pause linked live scripts in replay

Review `4415804c455c43a8f9bf64bcc32fc51bb6797e09` on `origin/wip/feat/chart-readability` with `chart-readability` enabled. Flag defaults and live order paths are unchanged.

The page retires independent live panel runs on replay entry. The request and response guards also cover direct saved-source refreshes and an answer arriving before Angular processes the replay change. On exit the page checks the current panel, reader, source and last bar again. The chip tooltip explains the pause. Results still pass the chart's existing replay cutoff.

With the original page effect extracted at `03cdc973`, 6/65 tests failed in `chart-analysis-page.runs.spec.ts`.

- `defers a live linked script during replay (%s)` · Live runs started on loaded panels and changed sources during replay. No new live request now starts during replay. One request runs on exit for an attached, authorised script through the latest candle, including a new source. Removal or loss of reader leaves zero requests.
- `retires a live linked answer %s the replay effect runs` · Both late answers used to land. Before and after the effect, neither can update the result or its bar. The old subscription ends and one fresh request runs on exit.
- `preserves the linked live run during flag-off replay` · The control still runs once.

## Checks

**561/561** targeted tests passed in 8 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 rule. Both `tsc --noEmit` checks passed before the commit. Paths start at `src/app/features/chart-analysis/`.

- `compare/` · `split-panels.spec.ts` 5.
- `pages/chart-analysis-page/` · `chart-analysis-page.live.spec.ts` 30, `chart-analysis-page.route.spec.ts` 363, `chart-analysis-page.runs.spec.ts` 65, `chart-linked-charts.spec.ts` 45, `chart-page-sections.spec.ts` 40.
- `replay/cut/` · `chart-projections.spec.ts` 9.
- `workspace/` · `chart-panels.spec.ts` 4.

## Risk and handoff

Panel-only Pine scripts run live, so a new or changed script can wait for replay exit. Existing eligible layers remain available. Verify the tooltip, switch timing and guarded request count in the mocked linked layout. The integrator owns combined builds, components, mocked browser checks, visuals, accessibility and performance.
