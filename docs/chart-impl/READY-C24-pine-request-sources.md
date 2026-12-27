# C24 · Bound Pine requests and imported scripts

Review `85862a7eb87829342a6b36923c747aef67e99333` on `origin/wip/feat/chart-readability` with `chart-readability` enabled. Flag defaults and live order paths are unchanged.

**Review with the held pair `03cdc973` and `b6089c77`.** The 11:35 rule replaces the earlier lookahead test. Scan raw source for the whole words `request`, `security` or `import`, including comments and strings. Sessions can include a requested period's final price even without explicit lookahead. Runs by ID and missing or blank source also take the full run ending at the closed head.

In a local `git archive` of `b6089c77` with only the new test changes, `chooses the Pine replay path for three steps with later history (%s)` in `chart-analysis-page.runs.spec.ts` failed 7/81 cases. The production file matched the commit byte for byte. Another symbol without lookahead, an import, a request after a triple-quoted string with embedded quotes, a standalone security call, a comment containing request and a quoted security token all started sessions. A lookahead name alone needlessly ran three times in full.

With 20 bars loaded and 10 executed, each of the eleven bounded cases now sends zero session requests and three full runs ending at 11:00, 12:00 and 13:00 UTC. These include both direct and variable lookahead requests. Each of five eligible indicators opens one session, sends three one-bar steps and zero full runs. All 16 cases check the three returned bar counts and heads.

## Checks

**131/131** targeted tests passed in 5 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 rule. Both `tsc --noEmit` checks passed before each commit. Paths start at `src/app/features/chart-analysis/`.

- `pages/chart-analysis-page/` · `chart-analysis-page.runs.spec.ts` 87.
- `replay/cut/` · `chart-projections.spec.ts` 9.
- `replay/` · `replay-isolation.spec.ts` 1, `replay-script-sessions.spec.ts` 7.
- `scripts/` · `live-bar.spec.ts` 27.

## Risk and handoff

The conservative scan can make incidental mentions in comments and strings cost a full run. Verify cross-symbol outputs at the same head with different later data and measure step latency on ordinary indicators. The held pair still needs operator clearance. The integrator owns combined builds, components, mocked browser checks, visuals, accessibility and performance.
