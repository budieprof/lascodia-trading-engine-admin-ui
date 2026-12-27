# C24 · Refuse unsafe Pine preview replay

Review `fa4c8e6cbdec987fb7b2106e35a3af4c9737b5ed` on `origin/wip/feat/chart-readability` with `chart-readability` enabled. Flag defaults and live order paths are unchanged.

This is the separate [11:50 operator change](OPERATOR.md). A local three-way check with `git merge-tree` applied this commit alone to `85862a7e` without conflicts. Both previews use `PinePreviewComponent` and its `PineReplayComponent`. The chart and previews share `canStepSource` and a single U185 switch, `RESTRICT_REPLAY_SOURCES = true` in `src/app/shared/pine-chart/replay/replay-source.ts`. The chart keeps its readability gate. The preview guard applies independently of chart flags.

Requests, security calls and imports, including mentions in comments or strings, and missing, blank or ID-only sources refuse replay. The shared status replaces the buttons and bookmark field with the operator's wording.

> Replay is off for scripts that load other data, because the steps could show later prices. Run the script in full instead.

The session also checks direct starts and bookmark restores. A change to an unsafe source cancels play, clears the old frame and disarms the bar picker without a session request. Late results cannot bring the frame back. Cleanup waits for Stop, another permitted start or teardown and uses the API that issued the session ID.

At `905e551a`, `replay-session.spec.ts` failed 14/30 tests. Both `refuses to start, play or step with %s` and `refuses a replay bookmark with %s before opening a session` reached the API for all seven blocked inputs. The first guard also failed 1/34 with two providers issuing the same ID. After the fix, all 14 blocked cases have zero starts, steps and stops and the exact message. The ordinary indicator opens once and steps five bars. Source changes while starting, stepping and playing retire prior work. The service test confirms zero replay calls followed by a single explicit full run with the original source. The inline template parsed without errors.

## Checks

**148/148** targeted tests passed in 4 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 rule. Both `tsc --noEmit` checks passed before each commit.

- `src/app/features/chart-analysis/pages/chart-analysis-page/` · `chart-analysis-page.runs.spec.ts` 99.
- `src/app/features/chart-analysis/replay/` · `replay-script-sessions.spec.ts` 7.
- `src/app/shared/pine-chart/api/` · `scripting-run.service.spec.ts` 8.
- `src/app/shared/pine-chart/replay/` · `replay-session.spec.ts` 34.

## Risk and handoff

A previous permitted session may remain on the server until cleanup. The shared UI also blocks lab fixture replays without a known source. The integrator should run the three added cases in `src/app/shared/pine-chart/replay/pine-replay.component.spec.ts` and check the message, bookmark controls and full result in both hosts. Those rendered checks are outside the local single-file unit run. Keep the restriction until U185 is confirmed live. The integrator owns combined builds, components, mocked browser checks, visuals, accessibility and performance.
