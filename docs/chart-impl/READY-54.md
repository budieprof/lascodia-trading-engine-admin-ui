# 54 · Watchlist save recovery

Review `5b9daab1489e156e1abb890f991c8a570031f93a` on `origin/wip/feat/chart-readability`. Behind the existing `chart-readability` flag. The default is unchanged.

The reader’s service retains a failed edit when the panel reopens. It serializes saves for each list, lets newer text replace waiting text, and shows a sentence with a keyboard-accessible **Try again** button until the last failed list is saved. After a missing create answer the service reads lists before creating again. A waiting stored edit uses the existing keepalive PUT once on page close. A refusal waits for an explicit retry or a new edit.

## Tests

**90/90** passed, one file per run under `src/app/features/chart-analysis/watchlist/`.

| Spec | Passed |
| --- | ---: |
| `watchlist.service.spec.ts` | 69 |
| `watchlist-panel.c12.component.spec.ts` | 18 |
| `watchlist-panel.component.spec.ts` | 3 |

On `5326065b` the service additions produced 12 failures and six passing controls. Normal saves, a different reader, the legacy path and unload exclusions for a seed, switched reader and flag off passed. The keyboard case failed on the missing sentence. During development two more cases failed for a refusal during a session gap and clearing the notice before a newer edit to the adopted list landed. Logs are `tmp/chart88-54-{red-all,red-component,adopt-red,final,c12-final,panel-final}.log`. No existing expectation or count changed. Scoped formatting, lint, both type checks and whitespace checks passed.

## Risks

No-answer timeout is 15 seconds. The retries waited 1.5, 3, 6, 12, 24, 30 and 30 seconds. An ambiguous stored name blocks another create. The service cannot guarantee delivery of a keepalive request or exceed its 60,000-byte cap. Only stored lists use it. Check the panel in the combined browser run, including narrow widths and keyboard focus.
