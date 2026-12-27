# C24 · First-bar replay limits for time windows and script jumps

Review `b62847283eaf46bbf6725adfdcf1fa646feafd60` on `origin/wip/feat/chart-readability` with `chart-readability` on. Flag defaults and live order paths are unchanged.

The existing chart port keeps an inclusive UTC limit during replay. It retains a closed bar's opening when available. Before the first close it uses the tick clock, with the earliest representable UTC date when the replay has no candles and no clock. The editor and Strategy Tester take a separate bar limit that excludes even the first opening until it closes. The Pine head remains empty. Exiting replay restores live rules.

Five of 335 cases failed in `chart-analysis-page.route.spec.ts` with the old callbacks extracted for testing. A sixth case covers empty history.

- `limits selections, results and overlays to the first tick clock (%s)` · With a pending, failed, empty or loaded recording the old port accepted a selection ending one millisecond beyond 10:40 UTC and displayed trial bands to 11:00. All four now refuse that selection. A selection ending at the clock succeeds, the crossing band ends at 10:40 and the later band and overlay window are absent. After exit both bands end at 11:00.
- `withholds editor error and Tester trade jumps until their first bar closes` · Both jump helpers formerly returned `ok` before the 11:00 close. Both now return `after-head` until that close.
- `keeps the port closed to future windows when the replay series is empty` · The limit is finite and the refusal can format the date.

## Evidence

**450/450** targeted tests passed in 8 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 rule. Both `tsc --noEmit` checks passed before the commit. Paths start at `src/app/features/chart-analysis/`.

- `lab/overlays/` · `overlay-geometry.spec.ts` 7.
- `lab/results/` · `results-model.spec.ts` 11.
- `lab/selection/` · `selection.spec.ts` 10.
- `pages/chart-analysis-page/` · `chart-analysis-page.route.spec.ts` 336, `chart-page-sections.spec.ts` 40.
- `replay/cut/` · `chart-projections.spec.ts` 8, `information-cut.spec.ts` 21.
- `scripts/diagnostics/` · `bar-jump.spec.ts` 17.

## Risk and handoff

The change is confined to the chart inputs and their tests. No lab feature or flag was added. The tests exercise the port and jump helpers directly. Confirm template bindings and rendered diagnostics at the combined gate. The integrator owns combined builds, components, mocked browser checks, visual comparisons, axe and performance.
