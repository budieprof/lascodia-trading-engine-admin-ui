# Step 5 · Focus and script results

The [operator review](OPERATOR.md#review-of-items-46-to-48-and-the-step-5-design-27-december-2026) approved the design and three fixture edits on `f86d4d72`. The existing `chart-readability` gate and layout format stay unchanged.

## State on Return

| Removed | Where the state lives |
| --- | --- |
| `focusScripts`, `captureFocusScripts`, `belongsToMain` and held attachment numbers | The ordered main list and the actual visible or detached split rows own membership. The Focus cache holds results at entry and refreshes them just before leaving the original candles. It cannot bring a removed row back. |
| Held access, failure, confirmation and save details | The main row’s request, retry and withheld grant, the shared saved entry and numbered pane execution and confirmation decide which results are safe. A notification marks a detached pane for verification without scheduling any work. |
| `heldDetail`, `recordHeldSave` and `holdSavedScript` | The shared entry distinguishes the number of a request from the revision of its text. An echo preserves the revision, including after an interrupted request. A verified A → B → A changes it. The replacement Undo notice keeps its grant and whether a save or reconnect requires verification, even with no entry. |
| `snapshot.afterReturn`, `stageFocusRecovery`, `restoreFocusScripts`, `stageFocusReplacement`, the replacement map and `returnedReplacements` | Return stages accepted definitions and withholds unconfirmed results before paint. After render the live rows rejoin their reads. The restored series triggers the ordinary series and history watchers. The scheduler checks the current inputs, number, reader and work in flight. No callback holds a script to restart. |

Match the actual inputs, strategy properties, text revision, symbol, interval, chart basis, reader, uninterrupted grant, live or replay state and last closed candle. Apply the current display over an exact match. A replay request ends at the last closed candle’s close with no live bar. The chart still uses its full information cut for visibility. A shorter result can be reused while the history watcher extends it. A different grant may leave an inaccessible row awaiting verification. It cannot authorize reuse.

Unfinished editor Updates fall back to the accepted definition. Additions enter the layout on success. The incumbent strategy remains until a replacement succeeds. Foreign work retires locally. Return, layout replacement and destruction drop the cache. Entry pruning includes the return point, detached panes and both kinds of Undo.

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
| Tick playback and rewind | Same closed candle, including a tick rewind, reuses the identical result with 0 calculations. An earlier close hides the later result immediately and starts 1 bounded calculation. Replay before the first close cannot reuse a live result. |
| Older history loaded before departure | Reuse 1,500 bars. Return and the history watcher together start exactly 1 calculation for 2,100 bars. |
| Replacement Undo with no prior detail | No notification adds 0 reads and 1 calculation. A save during an outage or a reconnect adds 1 read first and then 1 calculation of the latest text. Same counts after Return. |

## Checks on the prior source

The corrected local draft `tmp/chart86-step5-tests.patch` added 17 runs cases. The three expected failures and the additional history failure are recorded in [REPORT](REPORT.md#step-5--focus-and-script-results). The six named controls, earlier-close rewind and six replacement Undo cases passed. The earlier nine-case proposal is superseded.

The complete additions in `tmp/chart86-step5-all-tests.patch` include five more cases. Two more failed on `f86d4d72`, covering initially unread text changing twice and a pending re-addition matching a cached result. The initial echo, superseded echo and replay before the first close are controls. Across the 22 additions, 6 failed and 16 passed on that source.

## Approved existing test impact

All files are under `src/app/features/chart-analysis/pages/chart-analysis-page/`. These are the only three existing setup edits. No assertion, expected count, watcher, fake timer, session check or array identity check changes.

| File | Lines on 939797a4 → f86d4d72 | Reason |
| --- | --- | --- |
| `chart-analysis-page.runs.spec.ts` | `focusWithScripts` 1082 / 1086 → 1644 / 1648 | Remove the obsolete queue signal from the shared helper. No caller needs a replacement signal. |
| `chart-analysis-page.route.spec.ts` | 4851 / 5010 → same | Remove the queue assignment in `retires temporary Pine work locally on Return (%s)`. Keep the real series watcher. |
| `chart-secondary-recovery.spec.ts` | 928 / 945 → same | Remove the queue property in `releases detached symbols and recovery when a layout replaces Focus (%s)`. Keep all cancellation checks. |

The runs helper reaches 44 existing test declarations on `f86d4d72`, up from 41 on `939797a4`. The table gives the starting line of each `it` or `it.each`, before parameter expansion. The only existing line changed in this spec was the helper setup at 1648.

| Path to `focusWithScripts` | Declarations on `f86d4d72` |
| --- | --- |
| Direct only (36) | 913, 995, 1169, 1733, 1783, 1843, 2006, 2114, 2158, 2333, 2773, 2831, 2948, 2998, 3060, 3148, 3230, 3308, 3386, 3440, 3679, 3751, 3851, 3952, 3991, 4068, 4287, 4398, 4461, 4577, 4652, 4716, 4862, 4999, 5083, 5131 |
| Via `unavailableReturn` at 2431 (3) | 1444, 2682, 2715 |
| Direct and via `unavailableReturn` (1) | 2591 |
| Via `returnWithStrategy` at 3524 (4) | 3549, 4137, 4210, 4778 |

The last three strategy declarations were missing from the earlier list. They exercise a later strategy before the first result, Update of a returning strategy and the first replay close. Preserve all 31 cases, including their cancellation, layout and timing assertions. The route and secondary tests above start their `it.each` blocks at 4841 and 927 respectively. No spec directly seeds `focusScripts`. Report any further impact before editing.
