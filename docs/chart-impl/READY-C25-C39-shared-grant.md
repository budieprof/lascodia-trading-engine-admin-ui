# C25 and C39 · Share the saved script permission check with the page

Review `83044ee0cf02bae1b625500f51195e38776f1b79` on `origin/wip/feat/chart-readability`. The changes use `chart-readability`. Flag defaults and live order paths are unchanged.

The page and Pine Logs use the same computed access signal as the chart script service. When the page observes a revoked grant, it retires the old request owner even if the saved library and editor are closed. A normal token refresh keeps the active owner.

## Regression evidence

At `59bd6b4d`, `chart-analysis-page.runs.spec.ts` failed 2 of 212 cases with the real chart service and mocked transport. After revocation and restoration, a pending private history response was accepted and a cached fallback remained. Both are now rejected. The unchanged-grant case retains its cached row and receives its reply once.

**790/790** targeted cases passed in 5 files. Each unit file ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Both app and spec `tsc --noEmit` checks passed before each code commit.

- `src/app/features/chart-analysis/pages/chart-analysis-page/` · `chart-analysis-page.editor.spec.ts` 25, `chart-analysis-page.route.spec.ts` 446, `chart-analysis-page.runs.spec.ts` 212.
- `src/app/features/chart-analysis/scripts/` · `chart-script.service.spec.ts` 79, `script-settings.spec.ts` 28.

The two component files requested in the 14:09 review passed individually at `83044ee0` in jsdom. The command was `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file> --config vitest.components.config.mts`.

- `src/app/features/chart-analysis/scripts/` · `script-editor-panel.component.spec.ts` 24.
- `src/app/features/scripting/shared/` · `script-choice-dialog.component.spec.ts` 6.

## Risks and handoff

The page must observe the permission change. These tests model delivered session updates. The combined runner should also check the live component bindings and editor focus with the mocked engine.

The integrator owns the remaining combined checks listed in [REPORT.md](REPORT.md#turn-70-checks). The operator reviews and ships.
