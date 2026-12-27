# C24 and C25 · Release idle Pine sessions and rooms

Review `863e3d3c617e115a776c6a14493ce639310122b2` on `origin/wip/feat/chart-readability` with `chart-readability` enabled. Flag defaults and live order paths are unchanged.

A refusal or Focus Return detaches locally. The existing visible-page scheduler now drains retired ids at its next one-second tick after Return settles. Same-reader maintenance unsubscribes and ends the warm session and stops replay once. An id belonging to a different or unavailable reader never leaves the client. The hub forgets foreign rooms immediately even in a hidden tab. The last forgotten room invalidates pending connection attempts and callbacks.

At `8dbcbf72` all seven new idle-session tests failed. Two additional hub tests reproduced a pending ticket opening an idle connection and a new reader reusing that ticket. The mocked tests now see zero retained rooms, zero accepted late frames, zero unauthorized commands, and a separate ticket for a new reader.

## Checks

**654/654** targeted tests passed in 5 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 rule. Both `tsc --noEmit` checks passed before each commit.

- `src/app/core/realtime/` · `scripting-realtime.service.spec.ts` 9.
- `src/app/features/chart-analysis/pages/chart-analysis-page/` · `chart-analysis-page.route.spec.ts` 446, `chart-analysis-page.runs.spec.ts` 186, `chart-scheduler.spec.ts` 3.
- `src/app/features/chart-analysis/replay/` · `replay-script-sessions.spec.ts` 10.

## Risk and handoff

A hidden tab defers same-reader network maintenance until visible. Server sessions whose ids cannot be sent must expire on the server. Verify lifecycle cleanup separately from display actions with the existing network guard. This measures no heap change. The integrator owns the combined build, component, mocked browser, visual, accessibility and performance checks.
