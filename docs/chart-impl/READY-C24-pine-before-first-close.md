# C24 · Pause Pine before the first replay close

Review `6d6acf04403e67ec24f45a1beded3459d01bbee7` on `origin/wip/feat/chart-readability`. The change uses `chart-readability`. Flag defaults and live order paths are unchanged.

When replay has no closed candle, the chart script engine settles the request locally. Explicit requests explain that Pine needs a closed bar. A background rerun leaves the existing run intact. The check runs again after a busy response. The page tracks this waiting state separately from live mode so reaching the first close or exiting replay can resume the normal updates.

## Evidence

**424/424** targeted tests passed in 10 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 rule. The app and spec type checks passed with `tsc --noEmit` before the commit. Paths start at `src/app/features/chart-analysis/`.

- `pages/chart-analysis-page/` · `chart-analysis-page.route.spec.ts` 281, `chart-analysis-page.runs.spec.ts` 41.
- `replay/cut/` · `chart-projections.spec.ts` 8.
- `replay/` · `replay-controller.c23.spec.ts` 10, `replay-controller.spec.ts` 8, `replay-isolation.spec.ts` 1, `replay-script-sessions.spec.ts` 7.
- `scripts/` · `live-bar.spec.ts` 27, `script-renderer.spec.ts` 36, `script-status.spec.ts` 5.

On `52faffdc`, 3/41 cases in `chart-analysis-page.runs.spec.ts` failed with the new tests before the fix. `never sends a live Pine run before the first replay close (%s)` saw one extra call for an explicit run, a quiet rerun and a retry 1,500 ms after a busy answer. Each now sends zero calls while no bar has closed. Each ticket settles once, with no running, waiting or in-flight entry. A subsequent run uses the first closed bar's exact end time and no live candle. `preserves the flag-off Pine request without a closed replay head` passed on both revisions.

## Risks and combined checks

Review with the first-bar tick replay change. The controller supplies the empty head and the existing C24 projection keeps later results suspended. A newly requested explicit script can need a retry after a bar closes. The unit fixtures exercise the engine with mock transports. The integrator should check the page effects on replay exit, compare rendered Pine hashes and count requests with both flag settings in the mocked browser.
