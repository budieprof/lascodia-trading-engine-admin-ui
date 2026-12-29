# 63 · Replay time after a refused Focus Return

Review `5ad3d18700fb71f5a5e1228732ad69ef35f5b976` on `origin/wip/feat/chart-readability`. The change uses the existing `chart-readability` flag. Its default is unchanged. This covers the first-tick risk from [the attachment handoff](SCRIPT-ATTACHMENTS.md).

A refused Return keeps the original time and, when available, the last closed candle’s opening time. The pending replay clock contains no prices, recording or candle data. The chart admits no observations while empty. Failed or empty loads preserve the clock for a later retry. The first accepted nonempty load restores it before Pine resumes. Before the first close the chart calls `reanchorReplay(firstTick, true)`. After a close it locates the latest eligible bar and can restore the exact tick clock without a tape. Outside the loaded interval the existing history search or latest eligible close applies.

Exit, restart, layout replacement and a change of reader invalidate the saved clock. This includes a reader switch and return while candle access is denied and the previous request ticket is gone.

## Tests

**1,989/1,989** passed, one file per run under `src/app/features/chart-analysis/`.

| Spec | Passed |
| --- | ---: |
| `pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | 491 |
| `pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | 1,334 |
| `pages/chart-analysis-page/chart-secondary-recovery.spec.ts` | 86 |
| `replay/replay-controller.spec.ts` | 8 |
| `replay/replay-controller.c23.spec.ts` | 10 |
| `replay/replay-cursor.spec.ts` | 10 |
| `replay/tick-replay.spec.ts` | 8 |
| `replay/replay-navigation.spec.ts` | 6 |
| `replay/replay-isolation.spec.ts` | 1 |
| `replay/replay-script-sessions.spec.ts` | 11 |
| `replay/cut/information-cut.spec.ts` | 24 |

On `6f82f3f4` the corrected route fixture produced 16 failures and 473 passes. A 10:40 UTC head revealed the full 10:00–11:00 candle and sent one Pine request through 11:00. With only the 12:00 candle loaded it reached 13:00. With earlier closed candles the default index lost the original clock. Controls included exit, restart, another layout, reader changes, live mode and the unchanged accepted Return and 51/59 cases. Two additional tests failed on the first fix when the reader changed with no request ticket. They distinguish a temporary 10:50 clock from the original 10:40.

The five first-tick cases now have zero closed candles, zero forming prices, zero Pine requests and no retained tape. For the 10:40 tick after a close, the clock is 10:40 while Pine ends at 10:00 with no live bar. With only later candles available, Pine makes zero requests. No existing assertion or count changed. See `tmp/chart89-63-red-final-chart-analysis-page.route.log`, `tmp/chart89-63-reader-red-chart-analysis-page.route.log` and `tmp/chart89-63-final-*.log`. Both tsconfigs, scoped formatting, ESLint and Git whitespace checks passed.

## Risks

The tests use a controlled feed and script transport. The integrator should check a real page with the mocked engine, including permission loss, empty history, a reader switch and a late previous request. A paused tick clock has no forming price until fresh ticks are available. U185 and the existing replay restrictions remain in place.
