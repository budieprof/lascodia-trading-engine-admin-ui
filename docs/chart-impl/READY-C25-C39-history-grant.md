# C25 and C39 · Retire saved Pine requests on permission loss

Review `10b175fe0cd276bc61884efb0eac8cba2c0e5529` on `origin/wip/feat/chart-readability`. The changes use `chart-readability`. Flag defaults and live order paths are unchanged.

The chart service checks the person, organisation, storage namespace and `strategies.read` before a saved script request starts and before the reply can update the library or send another request. Losing the grant invalidates history, default saves, the saved catalog and its fallback. Bundled examples remain available. A renewal with the same effective permission keeps outstanding work.

## Regression evidence

At `8be9761e`, `chart-script.service.spec.ts` failed 11 of 68 cases. History, version details, restoration, default inputs and queued requests survived revocation. The library also loaded or returned saved rows after access was lost. Four additional controls distinguish saved scripts and engine strategies from local editor text and examples.

**128/128** targeted cases passed in 4 files. Each unit file ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Both app and spec `tsc --noEmit` checks passed before each code commit.

- `src/app/features/chart-analysis/pages/chart-analysis-page/` · `chart-analysis-page.editor.spec.ts` 20.
- `src/app/features/chart-analysis/scripts/` · `chart-script.service.spec.ts` 72, `script-settings.spec.ts` 22.
- `src/app/features/chart-analysis/scripts/diagnostics/` · `revision-compare.spec.ts` 14.

The two component files requested in the 14:09 review passed individually at `83044ee0` in jsdom. The command was `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file> --config vitest.components.config.mts`.

- `src/app/features/chart-analysis/scripts/` · `script-editor-panel.component.spec.ts` 24.
- `src/app/features/scripting/shared/` · `script-choice-dialog.component.spec.ts` 6.

## Risks and handoff

This uses the chart’s existing `strategies.read` rule for revision comparisons. Ship the page guards and the shared permission check with this change. A request already sent can complete at the server.

The integrator owns the remaining combined checks listed in [REPORT.md](REPORT.md#turn-70-checks). The operator reviews and ships.
