# 60 · Watchlist actions and page close

Review `0681647658146f8ecfbd5622026ca353ebfa8d65` after [54](READY-54.md) on `origin/wip/feat/chart-readability`. The existing `chart-readability` flag and its default are unchanged. The operator holds 54–57 for review of 60 and 61.

A successful Delete, including empty response data or an envelope with code −14, drops the local row and pending edit before refreshing. A failed refresh or another list’s edit cannot retain the deleted row. Other refusals keep the list and edit. A missing list on save stays unsaved until the user acts. No create follows that refusal. Page close sends one keepalive for the newest stored edit even during a PUT. Refused changes stay unsent. Create, copy and delete failures now have a reader-specific status message that survives a list read and clears on success.

## Tests

**110/110** in three serial runs under `src/app/features/chart-analysis/watchlist/`.

| Spec | Passed |
| --- | ---: |
| `watchlist.service.spec.ts` | 88 |
| `watchlist-panel.c12.component.spec.ts` | 19 |
| `watchlist-panel.component.spec.ts` | 3 |

On `0e29bf2f` the service had 13 new failures, including an unanswered create and delete, and 75 passes. Normal and last-list deletes, a draft default, another reader, flag off and a newer edit during a PUT were controls. The announcement test failed with all three rows still present and no message. The fixture now uses a signal to check both appearance and removal. No existing assertion or count changed. Logs are `tmp/chart89-60-timeout-red-watchlist.service.log`, `tmp/chart89-60-red-watchlist-panel.c12.component.log` and `tmp/chart89-60-final-*.log`. Both tsconfigs, scoped formatting, ESLint and Git whitespace checks passed.

## Risks

The action timeout uses the existing 15-second save limit. A lost create or copy answer can mean the engine completed it. No automatic retry runs. The existing unload size limit and lack of a delivery receipt still apply. The integrator should check the notice in the mocked browser at narrow widths.
