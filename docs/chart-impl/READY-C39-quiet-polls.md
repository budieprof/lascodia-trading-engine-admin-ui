# C39 · Quiet-leg polling

`52fe5e28f07b5fab45a1ea67b21d817212927c85` on `origin/wip/feat/chart-readability`. Only guarded synthetic timer retries change. No flag, price formula, Pine, style or order changes.

A day of minutes, with two rows per minute for duplicates and two minutes of headroom, needs at most 2,884 rows per leg. That fits the 5,000-row page. During the first day a waiting retry reads at most one page per leg. Beyond that window it checks only the missing bucket on both legs, again one page each. The check cannot publish a price or advance coverage. A resolved bucket starts the full paired read. Real reconnects still request the complete gap. A very late repair or reconnect can therefore cost multiple pages. A persistently absent price keeps the provisional warning and a truncated answer cannot clear it.

**293/293** targeted tests passed, one spec at a time under `src/app/features/chart-analysis/`. Both type checks passed.

- `pages/chart-analysis-page/` · `chart-synthetic-recovery.spec.ts` 80, `chart-candle-recovery.spec.ts` 52, `chart-analysis-page.live.spec.ts` 30, `chart-session-store.spec.ts` 9 and `chart-analysis-page.route.spec.ts` 36.
- `datafeed/` · `candle-recovery-pages.spec.ts` 16, `candle-feed.spec.ts` 49 and `candle-reader.spec.ts` 21.

On `8d944dee`, 3/79 failed in `chart-synthetic-recovery.spec.ts`, including `bounds a quiet %s poll to the missing bucket and still completes a late repair` and the denial case. The latter requested 5,000 rows on each leg. At 2, 14 and 60 days the new timer requested 6 M1 or 124 H1 rows per leg. A late price produced two checks followed by two full reads, with the repaired closes 4 and 3. Integrator to verify browser request counts and long-gap recovery.
