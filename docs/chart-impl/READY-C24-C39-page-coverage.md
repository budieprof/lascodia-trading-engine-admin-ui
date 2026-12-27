# C24 and C39 · Page wiring for tab return and linked Pine

Review `9c08ecfb716f22a6e99b0afecc87ee99a19d98da` on `origin/wip/feat/chart-readability` with `chart-readability` enabled. Flag defaults and live order paths are unchanged.

The 11:17 test-only request now exercises the page's own catch-up factory with a controlled visibility environment, and its own two linked projections with real panel layers. The production factory uses the existing browser environment. These extractions keep the same callbacks and release behaviour.

- `chart-analysis-page.route.spec.ts` · `captures the tab return in the page before the settle delay crosses a minute` verifies one capture at 59.900 s, before any recovery read. After the 300 ms settle interval the stored minute 5005 completes recovery in one read. Two subsequent minutes add zero reads. The existing tab and hub cases now also use the page's callbacks.
- `chart-analysis-page.runs.spec.ts` · `withholds a linked Pine result until its last bar closes at the replay clock` keeps both results in the controller. The visible layer count is 1 at 10:59:59.999 UTC, 2 at 11:00 and 1 after rewinding one millisecond. The accepted result is the original object. Zero Pine calls.

Both cases cover existing behaviour. There was no product failure to reverse for this test-only item.

## Checks

**530/530** targeted tests passed in 6 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 rule. Both `tsc --noEmit` checks passed before the commit. Paths start at `src/app/features/chart-analysis/`.

- `pages/chart-analysis-page/` · `chart-analysis-page.route.spec.ts` 368, `chart-analysis-page.runs.spec.ts` 75, `chart-catch-up.spec.ts` 9, `chart-linked-charts.spec.ts` 45.
- `replay/cut/` · `chart-projections.spec.ts` 9, `information-cut.spec.ts` 24.

## Risk and handoff

The tests use the real page methods with mocked dependencies. Actual browser visibility events and rendered layers still need the combined check. The integrator owns combined builds, components, mocked browser checks, visuals, accessibility and performance.
