# C24 · Reuse Pine sessions without lookahead

Review `b6089c77fd010a6bb8e7ad2ee590b406abe9e34b` on `origin/wip/feat/chart-readability` with `chart-readability` enabled. Flag defaults and live order paths are unchanged.

**Review together with [the held change](READY-C24-pine-session-window.md).** This corrects the performance regression in `03cdc973` under the 11:17 decision. Preloading bars for a session does not execute those bars. Only a script with known source and no `lookahead_on` can reuse the session in replay. The held symbol and interval guards still apply. A run by strategy ID uses the engine's source.

In `chart-analysis-page.runs.spec.ts`, `chooses the Pine replay path for three steps with later history (%s)` failed 3/72 cases at `4415804c`. An ordinary indicator and two with the token confined to a comment or quoted text each ran three times in full. With 20 bars available and 10 executed, all three now use one session, three one-bar steps and zero full runs. The lookahead, missing source, blank source and by-ID cases each use zero sessions and three full runs ending at 11:00, 12:00 and 13:00 UTC. All seven return exactly 11, 12 and 13 bars. The earlier window test now uses a real lookahead request for the bounded case.

## Checks

**146/146** targeted tests passed in 6 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 rule. Both `tsc --noEmit` checks passed before the commit. Paths start at `src/app/features/chart-analysis/`.

- `pages/chart-analysis-page/` · `chart-analysis-page.live.spec.ts` 30, `chart-analysis-page.runs.spec.ts` 72.
- `replay/cut/` · `chart-projections.spec.ts` 9.
- `replay/` · `replay-isolation.spec.ts` 1, `replay-script-sessions.spec.ts` 7.
- `scripts/` · `live-bar.spec.ts` 27.

## Risk and handoff

The source check ignores line comments and quoted text. A lookahead token anywhere else in the source selects the more expensive bounded path, even on an unused branch. Check latency and compare Pine outputs against the same closed heads. Keep `03cdc973` held pending operator review of this correction. The integrator owns combined builds, components, mocked browser checks, visuals, accessibility and performance.
