# 66 · Keyboard access to Research Studio tables

Review `a281f029e66b3dfb7490b3ccc40460d64cf7f050` on the local `fix/console-e2e-types` branch in `ui-codex-console`. This follows [65](READY-65.md). It has no feature flag. No push, global styles, new component, chart change or data request.

## Changes and scope

Of **250 native tables in 106 templates**, 196 already had a named, focusable scroll region. **49 in 23 templates** needed work. Five short two-column tables were left alone. I inspected the templates and the styles that control overflow, including the Discovery, Intelligence and Laboratory pages. Counts refer to table declarations, so a table repeated for many records counts once.

- 31 tables gained their own `.rk-table-wrap`. This includes the recorded figures nested in a Related work result. A keyboard user can now scroll those figures independently of the outer results.
- 17 existing scrollers kept their local class and gained `.rk-table-wrap`, a name, `role="region"` and `tabindex="0"`. The source comparison already had a name, keyboard stop, overflow and focus ring. It gained the missing region role.
- Repeated regions identify the feed, feature, group, proposal, stream or result as appropriate. The existing kit supplies the overflow rules and visible focus ring. Tab reaches each region and native keyboard scrolling remains in charge.
- The audit treated existing scrollers, tables of three or more columns and the side-by-side expression catalogues with variable-length identifiers as potentially wide. The withheld parts list contains a part and a wrapping explanation. Admission and resource summaries are label/value pairs with wrapping trace text. The shortcut lists pair short keys with text. These five have no independent scroller and gained no extra tab stop.
- Two additional views use `app-data-table` with AG Grid keyboard navigation. `pages/studies-page/studies-page.component.ts` names its grid “Studies” and `components/data-sources/data-sources.component.ts` names its grid “Data sources”. Both retain that shared control. The freshness grid is a native table and is included below.

## Tests

**192/192 passed across 19 component specs**, run one file at a time with `LASCODIA_HEAVY_HELD=1 npm run test:components -- <file>`. All paths below are relative to `src/app/features/research-studio/`. After correcting the new fixtures to render the intended tables, all **23 new cases failed** on the original templates at `a59dcb50` and all 169 previous cases passed. No previous assertion or count changed.

The tests render Angular components in TestBed. `testing/table-focus.ts` opens enclosing disclosures, verifies the table’s immediate scroll container, accessible name, region role and tab index, calls `focus()` and checks `document.activeElement`. The conflict panel also renders the diff view. The data tab covers the run dataset and feed coverage. The qualification panel renders the qualification record. Run insights covers resources, the trial report and the champion comparison.

| Component spec | New failures before fix | Passed after |
| --- | ---: | ---: |
| `components/bar-inspector/bar-inspector.component.spec.ts` | 1 | 8 |
| `components/conflict-panel/conflict-panel.component.spec.ts` | 2 | 6 |
| `components/feature-diagnostics/feature-diagnostics.component.spec.ts` | 1 | 5 |
| `components/data-tab/data-tab.component.spec.ts` | 2 | 27 |
| `components/manifest-view/manifest-view.component.spec.ts` | 1 | 5 |
| `components/metric-population/metric-population.component.spec.ts` | 1 | 4 |
| `components/notebooks-card/notebooks-card.component.spec.ts` | 1 | 3 |
| `components/preflight-panel/preflight-panel.component.spec.ts` | 1 | 6 |
| `components/proposal-card/proposal-card.component.spec.ts` | 1 | 11 |
| `components/qualify-panel/qualify-panel.component.spec.ts` | 1 | 19 |
| `components/run-insights/run-insights.component.spec.ts` | 3 | 11 |
| `components/study-graph/study-graph.component.spec.ts` | 1 | 9 |
| `components/target-editor/target-editor.component.spec.ts` | 1 | 18 |
| `components/target-preview-view/target-preview-view.component.spec.ts` | 1 | 7 |
| `components/trial-examples/trial-examples.component.spec.ts` | 1 | 21 |
| `discovery/pages/sd-search/sd-search.component.spec.ts` | 1 | 7 |
| `discovery/pages/sd-start/sd-start.component.spec.ts` | 1 | 13 |
| `intelligence/components/ri-budget/ri-budget.component.spec.ts` | 1 | 3 |
| `intelligence/pages/ri-related/ri-related.component.spec.ts` | 1 | 9 |
| **Total** | **23** | **192** |

Both app and spec type checks, `npm run typecheck:e2e`, scoped two-pass formatting, ESLint and Git whitespace checks passed. A separate Angular template inspection found the same table count, headers, captions and column counts before and after. It found **245/245** potentially wide tables with a named region and a tab stop after the change.

## Browser checks for integration

These checks have **not run**. Use the mocked engine with populated data. Check each area at normal width and 720 px, including both themes. Tab and Shift+Tab should move through each named region with a visible ring. With wide content, the arrow keys should scroll that region and the page should stay within the viewport. Check the announced name, focus in dialogs and disclosures, and the accessibility scan for serious or critical findings.

| Page | Views to open |
| --- | --- |
| `/research-studio` | Notebook sessions on a permitted reader, plus the Studies grid |
| `/research-studio/:id` | Draft conflict and both diffs, bar inspector with the decision trace and price path, graph table, expression vocabulary and selected target preview, preflight, per-fold metric details |
| `/research-studio/:id` | Data & costs with data sources, stream keys and coverage, feature diagnostics including groups, stored inspections, run attempts, value and ranking reports, regression, champion comparison, trial examples |
| `/research-studio/:id` | Sharing and proposal budgets, notebook manifest, revision comparison, Deploy qualification preview and evidence |
| `/research-studio/bindings` | Qualification history, shadow comparison, affected strategies and restored revision |
| `/research-studio/discover` | Compute allowance with both limits populated |
| `/research-studio/campaigns/:id/search` | Campaign search progress |
| `/research-studio/intelligence/programmes/:id` | Mandate budget meters |
| `/research-studio/intelligence/related` | Earlier work with recorded figures in two expanded results, including the nested scroller |

**Risk** · The component tests establish focus and naming on rendered examples. Only the browser can measure actual overflow, clipping, paint and scrolling on narrow screens. Check long identifiers and focus order where several tables appear together.

## File inventory

The cells give the opening `<table>` line numbers at `a281f029`. “Already accessible” means the existing scroll area had the required name, role and tab stop in source. “Narrow” means no wide-table treatment was needed by inspection.

| Template | Changed | Already accessible | Narrow |
| --- | --- | --- | --- |
| `components/bar-inspector/bar-inspector.component.ts` | 102, 267, 319, 361 | — | — |
| `components/binding-detail/binding-detail.component.ts` | — | 552, 662, 709, 768, 832, 921 | — |
| `components/candidate-card/candidate-card.component.ts` | — | 118 | — |
| `components/change-impact/change-impact.component.ts` | — | 116, 169 | — |
| `components/compare-panel/compare-panel.component.ts` | — | 199 | — |
| `components/conflict-panel/conflict-panel.component.ts` | 103 | — | — |
| `components/cost-model/cost-model.component.ts` | — | 304 | — |
| `components/cost-scenarios/cost-scenarios.component.ts` | — | 224 | — |
| `components/custom-trainer/custom-trainer.component.ts` | — | 233, 280, 396, 455, 490 | — |
| `components/deploy-tab/deploy-tab.component.ts` | — | 142, 231, 378 | — |
| `components/diff-view/diff-view.component.ts` | 27 | — | — |
| `components/feature-diagnostics/feature-diagnostics.component.ts` | 158, 261, 295, 323, 356, 391, 444 | — | — |
| `components/feature-metadata/feature-metadata.component.ts` | — | 281 | — |
| `components/feed-coverage/feed-coverage.component.ts` | 26, 79, 115 | — | — |
| `components/fold-timeline/fold-timeline.component.ts` | — | 71 | — |
| `components/inspections-panel/inspections-panel.component.ts` | — | 93 | — |
| `components/manifest-view/manifest-view.component.ts` | 125, 157, 205 | — | — |
| `components/metric-population/metric-population.component.ts` | 77, 100 | — | — |
| `components/mined-features/mined-features.component.ts` | — | 104 | — |
| `components/models-tab/models-tab.component.html` | — | 109, 530, 622, 681 | — |
| `components/notebooks-card/notebooks-card.component.ts` | 135 | — | — |
| `components/notebooks-tab/notebooks-tab.component.ts` | — | 180, 324 | — |
| `components/predictions-table/predictions-table.component.ts` | — | 62 | — |
| `components/preflight-panel/preflight-panel.component.ts` | 160 | — | — |
| `components/preview-inputs/preview-inputs.component.ts` | — | 33, 76 | — |
| `components/proposal-card/proposal-card.component.ts` | 98 | — | — |
| `components/qualification-record/qualification-record.component.ts` | 91, 163, 302 | — | — |
| `components/quarantine-review/quarantine-review.component.ts` | — | 47 | — |
| `components/revision-diff/revision-diff.component.ts` | — | 83 | — |
| `components/run-comparison/run-comparison.component.ts` | — | 52 | — |
| `components/run-dataset/run-dataset.component.ts` | 234, 273, 326, 371, 417 | — | — |
| `components/run-decision/run-decision.component.ts` | — | 154, 226, 262 | — |
| `components/run-export/run-export.component.ts` | — | — | 149 |
| `components/run-insights/champion-panel.component.ts` | 108 | — | — |
| `components/run-insights/reproduction-panel.component.ts` | — | 282 | — |
| `components/run-insights/run-resources.component.ts` | 78 | — | 33, 48 |
| `components/run-insights/search-history.component.ts` | — | 89 | — |
| `components/run-insights/significance-panel.component.ts` | — | 100, 156 | — |
| `components/run-insights/trial-report.component.html` | 13, 42, 230, 257 | 75, 127, 164, 285, 326, 353, 378, 403, 448, 479, 531 | — |
| `components/run-pair/run-pair.component.ts` | — | 152, 235, 327 | — |
| `components/schedules-panel/schedules-panel.component.ts` | — | 234 | — |
| `components/sharing-tab/sharing-tab.component.ts` | — | 188 | — |
| `components/shortcuts-help/shortcuts-help.component.ts` | — | — | 29, 49 |
| `components/study-graph/study-graph.component.ts` | 350 | — | — |
| `components/target-chart/target-chart.component.ts` | — | 75 | — |
| `components/target-editor/target-editor.component.ts` | 330, 345, 360 | — | — |
| `components/target-preview-view/target-preview-view.component.ts` | 145, 187 | 63 | — |
| `components/trial-examples/trial-examples.component.ts` | 255 | — | — |
| `discovery/components/sd-trades/sd-trades.component.ts` | — | 80 | — |
| `discovery/pages/sd-builder/sd-builder.component.ts` | — | 337 | — |
| `discovery/pages/sd-campaigns/sd-campaigns.component.ts` | — | 127 | — |
| `discovery/pages/sd-families/sd-families.component.ts` | — | 118, 306 | — |
| `discovery/pages/sd-forecast/sd-forecast.component.ts` | — | 70 | — |
| `discovery/pages/sd-prepared/sd-prepared.component.ts` | — | 348 | — |
| `discovery/pages/sd-result/sd-result.component.ts` | — | 278, 457, 505 | — |
| `discovery/pages/sd-search/sd-search.component.ts` | 87 | 357 | — |
| `discovery/pages/sd-start/sd-start.component.ts` | 488 | 580, 651 | — |
| `intelligence/components/ri-budget/ri-budget.component.ts` | 14 | — | — |
| `intelligence/components/ri-investigation-inspector/ri-investigation-inspector.component.ts` | — | 257, 384 | — |
| `intelligence/components/ri-pass-view/ri-pass-view.component.ts` | — | 216 | — |
| `intelligence/components/ri-scorecard/ri-scorecard.component.ts` | — | 278 | — |
| `intelligence/components/ri-strategy-provenance/ri-strategy-provenance.component.ts` | — | 183 | — |
| `intelligence/pages/ri-admin/ri-admin.component.ts` | — | 279 | — |
| `intelligence/pages/ri-agent-run/ri-agent-run.component.ts` | — | 555 | — |
| `intelligence/pages/ri-agents/ri-agents.component.ts` | — | 269, 425, 530, 610 | — |
| `intelligence/pages/ri-benchmark-run/ri-benchmark-run.component.ts` | — | 304, 420 | — |
| `intelligence/pages/ri-benchmark/ri-benchmark.component.ts` | — | 309, 468, 728 | — |
| `intelligence/pages/ri-boundary-checks/ri-boundary-checks.component.ts` | — | 254 | — |
| `intelligence/pages/ri-briefing/ri-briefing.component.ts` | — | 406, 515 | — |
| `intelligence/pages/ri-critic-resolution/ri-critic-resolution.component.ts` | — | 230, 282 | — |
| `intelligence/pages/ri-decisions/ri-decisions.component.ts` | — | 421 | — |
| `intelligence/pages/ri-dependencies/ri-dependencies.component.ts` | — | 339, 436 | — |
| `intelligence/pages/ri-deployment/ri-deploy-wave-c.component.ts` | — | 334, 384, 489, 658, 767 | — |
| `intelligence/pages/ri-deployment/ri-deployment.component.ts` | — | 239 | — |
| `intelligence/pages/ri-descriptor-detail/ri-descriptor-detail.component.ts` | — | 318, 451, 492 | — |
| `intelligence/pages/ri-descriptors/ri-descriptors.component.ts` | — | 344 | — |
| `intelligence/pages/ri-design-detail/ri-design-detail.component.ts` | — | 188, 244, 285 | — |
| `intelligence/pages/ri-design/ri-design.component.ts` | — | 287, 410, 524 | — |
| `intelligence/pages/ri-finding-detail/ri-finding-detail.component.ts` | — | 453, 519, 580, 675, 763 | — |
| `intelligence/pages/ri-findings/ri-findings.component.ts` | — | 392, 523, 677 | — |
| `intelligence/pages/ri-freshness/ri-freshness.component.ts` | — | 473, 589, 664, 816 | — |
| `intelligence/pages/ri-imports/ri-imports.component.ts` | — | 302 | — |
| `intelligence/pages/ri-investigation/ri-investigation.component.ts` | — | 511, 661 | — |
| `intelligence/pages/ri-mandate-detail/ri-mandate-detail.component.ts` | — | 410, 505 | — |
| `intelligence/pages/ri-method-comparison/ri-method-comparison.component.ts` | — | 259, 329, 389, 471 | — |
| `intelligence/pages/ri-method-decision/ri-method-decision.component.ts` | — | 257, 370 | — |
| `intelligence/pages/ri-method-decisions/ri-method-decisions.component.ts` | — | 205 | — |
| `intelligence/pages/ri-method/ri-method.component.ts` | — | 301, 375 | — |
| `intelligence/pages/ri-performance/ri-performance.component.ts` | — | 275, 375, 441, 565 | — |
| `intelligence/pages/ri-programme-detail/ri-programme-detail.component.ts` | — | 339, 447, 545, 616, 688 | — |
| `intelligence/pages/ri-programmes/ri-programmes.component.ts` | — | 372, 553, 703, 806 | — |
| `intelligence/pages/ri-proposals/ri-proposals.component.ts` | — | 240 | — |
| `intelligence/pages/ri-question-detail/ri-question-detail.component.ts` | — | 335, 407, 479, 572 | — |
| `intelligence/pages/ri-related/ri-related.component.ts` | 545 | 390, 606, 646 | — |
| `intelligence/pages/ri-sealing/ri-sealing.component.ts` | — | 287 | — |
| `intelligence/pages/ri-stop/ri-stop.component.ts` | — | 383 | — |
| `intelligence/pages/ri-stops/ri-stops.component.ts` | — | 337, 604, 673 | — |
| `laboratory/pages/lab-calibration/lab-calibration.component.ts` | — | 122 | — |
| `laboratory/pages/lab-home/lab-home.component.ts` | — | 200, 426 | — |
| `laboratory/pages/lab-synthetic-sets/lab-synthetic-sets.component.ts` | — | 118 | — |
| `laboratory/pages/lab-trials/lab-trials.component.ts` | — | 98 | — |
| `pages/bindings-page/bindings-page.component.ts` | — | 549, 701 | — |
| `pages/governance-page/governance-page.component.ts` | — | 337, 572 | — |
| `pages/ops-page/ops-page.component.ts` | — | 335, 516 | — |
| `pages/study-editor-page/study-editor-page.component.html` | — | 736, 779, 1166, 1416, 1462, 1507, 1550, 1589, 1839, 1871, 1997, 2466, 2590, 2676, 3005, 3240, 3428 | — |
| `pages/usability-page/usability-page.component.ts` | — | 352, 469 | — |
| **Total** | **49** | **196** | **5** |
