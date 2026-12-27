# C39 · Duplicate fills and historical links · 27 December 2026

**Ready for combined verification** at `8380f62dbfe62d3858ef82ed6c9c3f66969efc59` on `origin/wip/feat/chart-readability`. Behavior is behind the existing `chart-readability` flag. Live order handlers, alerts, flag configuration, styles, engine and baselines are unchanged.

## What changed

- The chart resolves repeated paper executions and closed positions before creating entry and exit marks. Separate IDs at the same price and time survive. A corrected entry cannot inherit a withdrawn exit. The picker uses distinct trades while the cap uses the original response length. Show all keeps corrections to existing rows during a refresh.
- The chart and full inspector filter timeline fills and comparison pairs by the chart’s authorised accounts. An account, organisation or access change retires the old summary and markers immediately. Repeated numbers across different accounts, source classes or legs stay distinct. Unresolvable comparisons are labelled.
- The inspector checks returned record identities before following them. Historical dossier links require the recorded decision or entry time. A changed stop or linked order invalidates the dock even if plotted values agree. The chart checks selection, evidence, permission and destination again before following an anchor.

## Local evidence

**211/211 targeted default unit cases passed** in 18 separate runs, excluding repeats. Each file ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one file>` under the operator’s 23:58 rule.

| Spec under `src/app/features/chart-analysis/` | Passed |
| --- | ---: |
| `pages/chart-analysis-page/trade-layers-loader.spec.ts` | 33 |
| `pages/chart-analysis-page/chart-trade-timeline.spec.ts` | 7 |
| `display/inspector/chart-records.spec.ts` | 7 |
| `display/trade-inspector/trade-inspector-links.spec.ts` | 6 |
| `display/trade-inspector/inspector-link-guard.spec.ts` | 7 |
| `display/trade-inspector/trade-inspector-loader.spec.ts` | 14 |
| `display/trade-inspector/trade-inspector-selection.spec.ts` | 11 |
| `display/trade-inspector/trade-inspector-reads.service.spec.ts` | 11 |
| `display/trade-inspector/trade-inspector-subject.spec.ts` | 5 |
| `display/trade-inspector/trade-inspector-model.spec.ts` | 12 |
| `display/trade-inspector/execution-comparison.spec.ts` | 8 |
| `display/trade-inspector/decision-reconstruction.spec.ts` | 11 |
| `display/strategy-filter/strategy-filter.spec.ts` | 4 |
| `display/inspector/inspector-model.spec.ts` | 10 |
| `display/clusters.spec.ts` | 4 |
| `display/chart-display-layer.spec.ts` | 37 |
| `replay/cut/chart-projections.spec.ts` | 8 |
| `overlays/trade-layer.spec.ts` | 16 |

Four paper rows yielded two executions and three observable legs after a correction withdrew an exit. Both inspectors used the corrected 0.73 lots and the original entry time. A 300-row page with 299 distinct executions retained the cap notice. Two scoped accounts with the same position number retained all four legs. Five timeline fills spanning reused IDs kept all five marks. No obsolete activation reached the navigation listener in the unit event harness.

Seven starting implementations failed 28 cases against the final tests. The separate unguarded anchor harness failed six cases. See [REPORT.md](REPORT.md#c39-fill-and-link-checks) for commit-level evidence and gate filters. All 24 changed TypeScript files and both Angular templates parsed. Scoped formatting and whitespace checks passed.

## Decisions, risks and remaining checks

- The wire rows have no correction sequence. Within one scoped answer the final occurrence of an execution ID supplies the entire row. A later successful answer can replace it. The display never averages prices or moves fills to another time.
- Comparison endpoints carry only a fill ID. If that ID has multiple meanings, the chart omits affected pairs and the full inspector marks the timeline comparison unavailable. Recorded trade details and distinct marks remain visible.
- The integrator still needs to run the Angular component and mocked browser cases, including actual RouterLink capture, permission transitions, keyboard and pointer delivery, both flag states, request and ticket guards, accessibility, exact visuals, compiled budgets and performance. No build, deployment or browser run was made here.
