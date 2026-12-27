# C25 and C39 · Show paused scripts until Reload

Review `a4726cf4ce6eb6e1317623980d30163ab8264f35` on `origin/wip/feat/chart-readability` with `chart-readability` enabled. Flag defaults and live order paths are unchanged.

An older-history entitlement refusal now labels the retained plot’s status line and its read-only studies row “Paused; reload to update”. After a reader switch the studies strip instead gives a single instruction to return to the original reader and select Reload. It shows no previous reader’s names. The rows clear on a successful same-reader reload or a successfully loaded replacement layout.

At `2fb81610` nine route cases failed, including four retained layers missing their note. The new checks retain the exact Pine result object, serialized output, visibility and absence of a live session.

## Checks

**480/480** targeted tests passed in 3 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 rule. Both `tsc --noEmit` checks passed before each commit.

- `src/app/features/chart-analysis/pages/chart-analysis-page/` · `chart-analysis-page.route.spec.ts` 439.
- `src/app/features/chart-analysis/scripts/` · `script-renderer.spec.ts` 36, `script-status.spec.ts` 5.

## Risk and handoff

The added DOM assertions in `chart-studies-strip.component.spec.ts` await the separate component run. No SCSS changed. The integrator owns the combined build, component, mocked browser, visual, accessibility and performance checks.
