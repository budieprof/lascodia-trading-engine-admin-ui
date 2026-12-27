# Step 5 proposal · Focus and script results

[Review order](OPERATOR.md#review-of-the-corrections-after-step-4-27-december-2026) · The corrected step 4 baseline is `f86d4d72`. This is a proposal for the existing `chart-readability` gate. No workspace fields change.

## Remove the second description of each script

| Retire from the page | Owner after the change |
| --- | --- |
| `focusScripts`, `captureFocusScripts`, `belongsToMain`, held `reader` and `attachment` | The ordered main list and the visible or detached split rows own membership and numbers. Keep the detached rows available for invalidation and pruning until their split session ends. Only the list can bring a script back. A new number never inherits a suspended read or error. |
| Held `access`, `confirm` and `withheld` | Check the current uninterrupted grant against the result. Use the row’s withheld grant, the shared recovery target and numbered pane confirmation. Preserve the same-series failure distinction and the protections for open reads and failed waits in items 44 and 46. An unrelated landing cannot clear a failure or publish a withheld result. |
| Held `version`, `readFailed`, `heldDetail`, `recordHeldSave` and `holdSavedScript` | One `SavedScriptEntry` per id and grant owns the cold lookup, answer, failure and request version. Notify eligible numbered rows together. A detached row can wait for its first eligible read. Use the row’s requested version, retry, definition refresh or pane execution state. Strategy replacement Undo uses the same id and grant with a requested version. Keep chart history scoped to its reader, including pending additions. Use the current inputs and display from the row when a read answers. Retire a superseded calculation without cancelling the read. |
| `snapshot.afterReturn`, the captured pane set and the restart closures in `stageFocusRecovery`, `restoreFocusScripts` and `stageFocusReplacement` | Reconcile the current rows and panes synchronously into waiting, failed or reusable states. A save between Return and paint supersedes the waiting version in place. Leave the UI restoration callback in place. |
| Pending-addition closures, the local `replacements` map and `returnedReplacements` signal | Extract the ordinary series reconciliation from `watchScriptSeries`. Invoke that same scheduler once after render through `engine.restoreSeries`, using the live rows. No queue of captured definitions. Skip matching active work, wait for newer text and dispatch once per missing result. A Return is not a later series switch for a failed addition. |

Keep a session-local cache of **results only** at entry and refresh it immediately before leaving the original candles. Restore the actual candle and replay position before matching. Match the landed text and effective revision, inputs, strategy properties, symbol, interval, window, basis, reader, grant, live or replay state, closed head and full information cut including ticks. A same-text echo leaves the effective revision unchanged. A verified A → B → A changes it. Apply current display settings over an exact result, including after Undo under another number. Publication also requires the live number, current version and ticket.

Drop unfinished editor Updates and preserve the accepted fallback. Keep targetless additions pending until success and preserve the incumbent strategy until replacement succeeds. End foreign work locally. Release all cached results on Return, layout replacement, reader or grant change and destruction. Pruning must still count surviving rows, detached panes, a live return point and both kinds of Undo.

## Counts to preserve

Reads include setup. Calculations below count the original series after Return unless stated otherwise. Every Return starts **zero** synchronous calculations.

| Case | Required behaviour |
| --- | --- |
| One announced save, including reading, calculating, landed and failed away | 2 reads. One main calculation, one total with a matching pane, two for EURUSD length 14 and GBPUSD length 8, or one for the pane alone. A changed pane input uses the same detail. |
| Latest result verified before departure | 2 reads and 0 further calculations for an exact match or echo. A newer save takes 3 reads total and 1 calculation. A different grant in this fixture takes 4 and 1. Exact Undo and display alone add 0 calculations. |
| Reload while save 2 is open and calculation 1 fails | 3 reads total. One newest main calculation and at most one independent pane calculation. Zero cancelled newest requests. A failed read gets one retry on the first eligible recovery. No immediate retry loop. |
| Quiet landing during confirmation | 2 reads, or 3 through an earlier failed confirmation and Reload. After the quiet run, 0 more calculations for an echo and 1 for changed text. Failure adds one read on Reload. No independent matching-pane calculation. |
| Replay, cancellation and removal | 0 before first close, 1 at the first eligible close. A rewind during a later request permits 2 including the superseded one and 0 later layers. Reader change, layout retirement or removal before dispatch permits 0 old requests. |
| History | Verified Undo adds 0 reads. An unverified id adds 1 shared read before any calculation. A failed read stays in the layout and Reload adds 1 read. Editor copies and engine strategies add 0 reads. |
| Dialog pick during verification | Preserve the verified item and number. The pick adds 0 reads, 0 calculations if open or 1 retry if failed. A late quiet result keeps the failed read paused. Reload adds 1 read. |
| Undo over a pending addition | Preserve the current reader’s number. Use the verified revision or join the open read, then calculate once. Redo removes it. A different reader gets 0 cancellations and 0 calculations. |
| Undo or Redo of inputs during a read | Change inputs and display immediately. Cancel the earlier calculation. In the restoration fixture, 3 reads including setup or 4 with Reload, 0 early calculations and 1 on the answer, even on an echo when inputs changed. |

## Draft tests and expected failures

`tmp/chart83-step5-tests.patch` adds nine cases to the runs spec only. Predictions on `939797a4` follow. Patch checks passed on `939797a4` and `f86d4d72`. TypeScript reported zero diagnostics for the patched spec in memory on `f86d4d72`. The patch remains outside the worktree files under test and the draft cases have not run.

- **Pending addition** · With the original or a superseding save still open, the queued callback at page lines 8419–8434 can dispatch catalog text before verification. Expect zero until the latest answer and one EURUSD calculation afterwards. Removal, another reader and another layout are controls for retirement.
- **Second Focus** · With two actual text changes ending at the original text, the comparison at lines 7962–7993 and the verification branch at 8378 can reuse the first revision. Expect one new result, then zero extra work on a second exact Return. The echo control expects zero both times.
- **Tick rewind** · The same closed candle can have two different tick cuts. The old comparison checks only the closed head. Expect one bounded replacement after rewind and zero when the cut is unchanged.

## Existing test impact for approval

All files are under `src/app/features/chart-analysis/pages/chart-analysis-page/`. These are the only three proposed setup edits. No assertion, expected count, watcher, fake timer, session check or array identity check changes.

| File | Lines on 939797a4 → f86d4d72 | Reason |
| --- | --- | --- |
| `chart-analysis-page.runs.spec.ts` | `focusWithScripts` 1082 / 1086 → 1644 / 1648 | Remove the obsolete queue signal from the shared helper. No caller needs a replacement signal. |
| `chart-analysis-page.route.spec.ts` | 4851 / 5010 → same | Remove the queue assignment in `retires temporary Pine work locally on Return (%s)`. Keep the real series watcher. |
| `chart-secondary-recovery.spec.ts` | 928 / 945 → same | Remove the queue property in `releases detached symbols and recovery when a layout replaces Focus (%s)`. Keep all cancellation checks. |

The runs helper reaches 44 existing test declarations on `f86d4d72`, up from 41 on `939797a4`. The table gives the starting line of each `it` or `it.each`, before parameter expansion. Only the helper setup at 1648 would change in this spec.

| Path to `focusWithScripts` | Declarations on `f86d4d72` |
| --- | --- |
| Direct only (36) | 913, 995, 1169, 1733, 1783, 1843, 2006, 2114, 2158, 2333, 2773, 2831, 2948, 2998, 3060, 3148, 3230, 3308, 3386, 3440, 3679, 3751, 3851, 3952, 3991, 4068, 4287, 4398, 4461, 4577, 4652, 4716, 4862, 4999, 5083, 5131 |
| Via `unavailableReturn` at 2431 (3) | 1444, 2682, 2715 |
| Direct and via `unavailableReturn` (1) | 2591 |
| Via `returnWithStrategy` at 3524 (4) | 3549, 4137, 4210, 4778 |

The last three strategy declarations were missing from the earlier list. They exercise a later strategy before the first result, Update of a returning strategy and the first replay close. Preserve all 31 cases, including their cancellation, layout and timing assertions. The route and secondary tests above start their `it.each` blocks at 4841 and 927 respectively. No spec directly seeds `focusScripts`. Report any further impact before editing.
