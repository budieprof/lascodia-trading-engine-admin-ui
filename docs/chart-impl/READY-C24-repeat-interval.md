# C24 · Keep the latest close on an interval switch

Review `d7bb9342988fd13768840383cb2f06f33b2a8230` on `origin/wip/feat/chart-readability` with `chart-readability` enabled. Flag defaults and live order paths are unchanged.

The 11:17 rule replaces the earlier shorter-interval rule. A reload with a replay clock now searches from the clock captured just before acceptance. It uses the latest eligible close, even if the new page starts after the old opening.

Five of 364 tests in `chart-analysis-page.route.spec.ts` failed at `b6089c77`.

- `selects the latest closed quarter hour when switching to a shorter interval in %s` · Both a 10:00 UTC bar clock and a 10:30 tick clock fell to 09:15. The new openings are 09:45 and 10:15.
- `honours a rewind in %s while the replacement candles are loading` · The previous 08:15 cutoff after rewinding to 09:00 is now 09:00 in both modes, with four quarters visible.
- `keeps the 10:00 close across repeated 1h and 15m switches` · A page starting at 09:45 issued an unnecessary history read and entered tick mode. Now the round trip takes just the initial read and two switches, with the same 10:00 cutoff.

## Checks

**390/390** targeted tests passed in 4 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 rule. Both `tsc --noEmit` checks passed before the commit. Paths start at `src/app/features/chart-analysis/`.

- `pages/chart-analysis-page/` · `chart-analysis-page.route.spec.ts` 364.
- `replay/` · `replay-controller.c23.spec.ts` 10, `replay-cursor.spec.ts` 10, `replay-navigation.spec.ts` 6.

## Risk and handoff

A longer interval can still put the clock earlier when its containing bar has not closed. The existing no-close, first-tick and older-history safeguards stay in place. Check switch and rewind behaviour alongside the Pine changes. The integrator owns combined builds, components, mocked browser checks, visuals, accessibility and performance.
