# C12 and C13 · Recover interrupted drawing reads and watchlist saves

Review `4ffb41e12f2dfa57b730ec8f54694a8f9421663f` on `origin/wip/feat/chart-readability`. The change uses `chart-readability`. Flag defaults and live order paths are unchanged.

A drawing response or refusal during a session gap reopens the symbol or alias for one fresh read when the original reader returns. Watchlist auto-saves that fail in the gap retry once for that reader. A newer edit supersedes the retry. Reopening the panel keeps the local edit. A second failure is reported.

## Regression evidence

At `156be3b9`, `chart-save-reader.spec.ts` failed 4/60 and `watchlist.service.spec.ts` failed 6/49. Fake timers cover 4 seconds signed out and 65 seconds after the next identity appears. The original reader sees a second list or write attempt. A different reader gets zero follow-up requests. Tests cover both the default list and an existing id.

**161/161 passed** across 4 files. Each file ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Both app and spec `tsc --noEmit` checks passed before commit.

| Spec | Runner | Passed |
| --- | --- | ---: |
| `src/app/features/chart-analysis/drawings/drawing-infra.spec.ts` | Unit | 44 |
| `src/app/features/chart-analysis/watchlist/watchlist.service.spec.ts` | Unit | 49 |
| `src/app/features/chart-analysis/workspace/chart-prefs.service.spec.ts` | Unit | 8 |
| `src/app/features/chart-analysis/workspace/chart-save-reader.spec.ts` | Unit | 60 |

## Risks and handoff

The local recovery check relies on the browser storage identity. A transport failure cannot establish whether a remote create was accepted before its response was lost. The retry is bounded and does not run under another reader.

The integrator owns the [combined checks](REPORT.md#turn-72-checks). The operator reviews and ships.
