# C24 · Refuse multi-bar assistant steps in tick mode

Review `e276732fc8d82d58c40b59b392e5e61b125f87d6` on `origin/wip/feat/chart-readability` with `chart-readability` on. Flag defaults and live order paths are unchanged.

With Ticks on, a request for more than one bar returns an explanation through the time navigator and chart command. The replay controller refuses the move before calculating any units for the browser paper broker. Single recorded steps still advance at the next tick. Bar-mode multi-step navigation and the flag-off path are unchanged.

- `pages/chart-analysis-page/chart-analysis-page.route.spec.ts` · `refuses multi-bar assistant steps without filling an open tick trade from a future bar` · 1/348 failed at `6f5a861e`. While the clock stayed at 10:40 UTC the previous code closed a browser paper trade on the 11:00 bar at 91. Both +2 and −2 now leave the paper trade open and the clock, cutoff, history count and intrabar count unchanged. The next single step closes the trade at the recorded tick two milliseconds later.
- `chart-commands.spec.ts` · `reports a refused tick step instead of claiming a successful bar move` · 1/61 failed. The command now returns a failure and the specific reason.

## Evidence

**478/478** targeted tests passed in 7 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 rule. Both `tsc --noEmit` checks passed before the commit. Paths start at `src/app/features/chart-analysis/`.

- `./` · `chart-commands.spec.ts` 61.
- `pages/chart-analysis-page/` · `chart-analysis-page.route.spec.ts` 348, `chart-page-sections.spec.ts` 40.
- `replay/` · `paper-broker.spec.ts` 12, `replay-controller.spec.ts` 8, `replay-isolation.spec.ts` 1, `tick-replay.spec.ts` 8.

## Risk and handoff

This chooses the operator's refusal option. Users can step one tick or return to bars for multi-bar moves. Verify the assistant response and paper state with mocked history in the combined checks. The integrator owns combined builds, components, mocked browser checks, visual comparisons, axe and performance.
