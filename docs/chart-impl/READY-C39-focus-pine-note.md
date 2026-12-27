# C39 · Restore Pine results and the spread note with the candles

Review `058774db2500e79b64b952a7c0ff1dba0686abeb` on `origin/wip/feat/chart-readability`. The change uses `chart-readability`. Flag defaults and all order paths are unchanged.

The page takes the current Pine runs and spread note whenever it saves accepted Focus candles and the replay head. Return restores those same objects after validating the reader, including when the original selection was reselected but its load failed. The existing guard against scheduling Pine on Return stays in place.

## Evidence

**443/443** targeted tests passed in 9 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 rule. Both `tsc --noEmit` checks passed with `tsconfig.app.json` and `tsconfig.spec.json`. Paths start at `src/app/features/chart-analysis/`.

- `compare/` · `synthetic.spec.ts` 7.
- `pages/chart-analysis-page/` · `chart-analysis-page.route.spec.ts` 267, `chart-analysis-page.runs.spec.ts` 37, `chart-session-store.spec.ts` 9, `chart-synthetic-recovery.spec.ts` 95.
- `replay/` · `replay-controller.c23.spec.ts` 10, `replay-controller.spec.ts` 8, `replay-script-sessions.spec.ts` 7.
- `workspace/modes/` · `focus-session.spec.ts` 3.

Nine of 267 tests in `chart-analysis-page.route.spec.ts` failed on `2732307c` before the fix.

- `restores the Pine result at the held replay head after %s inside Focus` exercises forward, back, replay start and reselection on both symbol and interval switches. A step forward from 06:00 to 08:00 UTC returned the 06:00 result. A step back to 04:00 returned the 06:00 result too. Starting replay returned a live result. Reselection retained the temporary series' result. All eight now restore the exact array with the matching cutoff and no additional candle or intrabar calls. The page doubles recorded zero direct scheduler or Pine calls.
- `keeps the last accepted spread note with the candles after a failed Focus refresh` lost the new GBPUSD carry count after a second refresh failed. The held array and note now match after four loads and no fifth load on Return.

## Risks and combined checks

Only results already landed at capture are held. An outstanding run may still be behind the replay head. The unit fixture supplies the landed Pine results and does not instantiate the page's effect graph. The integrator should verify zero Pine requests during Return and compare real rendered output hashes in the mocked console. Retain `a267357a` together with `5594dc41`.
