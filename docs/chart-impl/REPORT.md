# Chart integration handoff · 29 December 2026

## Review of 67 · 29 December 2026

The [operator](OPERATOR.md#65-and-66-accepted-next-a-notice-for-an-important-release--29-december-2026) accepted 65–66. [67](READY-67.md) is ready for review on the local `fix/important-release-notice` branch in `ui-codex-console`, commit **`d6a5f67d9fd2e25d7ba323ec993aa54935d7dfcd`** from `a281f029`. No push. Only these handoff documents changed on the chart branch.

The index carries the running release number, even if config rolls forward during startup. `--important="Reload for the safety fix."` marks the first fixed release. Ordinary successors retain the threshold. The watcher compares numbers, keeps the notice through failed checks and rollback, and clears the lock only on reload. The shell and public pages share one announcement. All ladders refuse one-click synchronously. The ordinary footer, confirmed orders and protective controls remain available on their existing paths.

**30 red cases first, 256/256 passed** across seven Vitest files and one Node test file. No existing arming tests changed. In the lock race the original code sent one mocked order. The new code sent zero. The already submitted pair stayed in flight. The [evidence and risks](READY-67.md#evidence) cover the script checks, public and signed-in navigation, both ladder safety settings, retained editor guard, real browser checks still owed and the limitation for tabs that predate the reader. No build, browser, release or full suite ran. The driver is paused. Item 58 waits for console-9.

## Review of 65 and 66 · 29 December 2026

The [operator](OPERATOR.md#64-accepted-next-work-outside-the-chart--29-december-2026) accepted both parts of 64. The new work is local to `ui-codex-console`, branch `fix/console-e2e-types`, based on `6ba0ba14`. Review through **`a281f029e66b3dfb7490b3ccc40460d64cf7f050`**. No push or install. Only handoff documents changed on the chart branch.

- [65](READY-65.md) · `01e3b6e1` then `a59dcb50`. Six diagnostics corrected with declarations and the existing mock callback type. All **81/81** TypeScript entries covered. A temporary error at `e2e/chart-dense.spec.ts:3` produced TS2322 and exit 2. Removal restored exit 0. The portfolio spec transpiled identically. The branch has no dedicated type-check job, so the blocking step precedes the Angular production build in `build-test`. No other CI job changed.
- [66](READY-66.md#tests) · `a281f029`. **23 failed and 169 passed before, 192/192 passed after** in 19 serial component specs. For example, `gives the recorded figures their own keyboard stop for each result` found an ordinary div inside an already focusable outer table. Both nested results now have separate named scrollers. [All 250 tables](READY-66.md#file-inventory) are accounted for across 106 templates. 49 changed in 23 templates, 196 already had named keyboard stops and five short two-column tables stayed unchanged.

App and spec type checks passed before each console commit. The E2E type check passed again after 66. Scoped formatting, ESLint and Git whitespace checks passed. No browser, build or full suite ran. The [mocked browser checklist](READY-66.md#browser-checks-for-integration) covers the seven routes, nested regions, dialogs and reflow. The driver is paused. Item 58 still awaits the console-9 note.

## Review of 64 · 29 December 2026

The [operator](OPERATOR.md#review-of-60-to-63--29-december-2026) accepted 60–63 and lifted the hold on 54–57.

Both follow-ups are on `origin/wip/feat/chart-readability`. The [64 handoff](READY-64.md#tests) lists the exact files and controls. The `chart-readability` default stays unchanged.

- **64a** · `45fbfefa` · **2,015/2,015**. On `a6104767`, `keeps the original time across symbol with Return refused` showed the full 11:00 close and allowed Pine through 11:00 at a 10:40 first tick. Twelve switch cases and one reader case failed. The second Focus now returns the original clock, with zero candles or Pine calls before the first close. A reader change retires it even on the same chart.
- **64b** · `9a4bc030` · **104/104**. On `45fbfefa`, `explains the locked Remove action only in the Drawings list` failed with one and two charts. The object tree also lacked the reason in the accessible name. Both the title and accessible name now explain the lock. The old click test’s title selector would have clicked the unlocked row. The updated selector checks that the list control is disabled before clicking. All previous assertions and counts remain.

**Handoff** · **2,119/2,119** across 17 serial files. Both type checks, scoped formatting, ESLint and Git whitespace checks passed. The integrator owns the combined mocked checks, including the replay cutoff and native tooltip and screen-reader behaviour. The driver is paused after 64. Item 58 awaits confirmation that console-9 is on this branch.

## Review of 60 to 63 · 29 December 2026

[Operator review](OPERATOR.md#review-of-54-to-57-and-59-and-the-next-items-29-december-2026) closed 55, 57, 59 and the attachment document. Items 54–57 are held for review of 60 and 61. These four code commits are on `origin/wip/feat/chart-readability` in the order below. Each linked note includes exact spec filters, counts, controls, before-fix logs and risks.

| Item | Commit | Evidence before and after |
| --- | --- | --- |
| [60](READY-60.md#tests) | `06816476` | `keeps a failed edit until Delete confirms the list is gone` left a missing row pending. The page-close test sent no keepalive during a PUT. Now the missing row goes immediately, a refusal keeps the edit and the newest stored text gets one keepalive. The panel announces failed actions. **110/110** |
| [61](READY-61.md#tests) | `82124b84` | `keeps both drawings through Hide, focus on the toolbar and Show` lost both selections. The list could remove locked rows. One and two charts now preserve both selections and skip locks. All original 56/57 scope cases still pass. **698/698** |
| [62](READY-62.md#tests) | `6f82f3f4` | `persists a default against a server that refuses null (last)` made three attempts and the old setting returned. One accepted empty map now survives a clean reload. **104/104** |
| [63](READY-63.md#tests) | `5ad3d187` | `retains only the first tick clock after refusal and Reload` exposed 11:00 at a 10:40 head. The [earlier risk for 51](#review-of-54-and-55--27-december-2026) is reproduced and corrected. No visible price or Pine call before the first close. No clock survives a reader change without a current request. **1,989/1,989** |

**Checks** · Counting the latest result per spec, **2,437/2,437** passed in 26 files. Route ran for both 61 and 63. Only imports were replaced in existing specs. All previous assertions and counts remain. Both tsconfigs, scoped formatting, ESLint and Git whitespace checks passed. No build, browser, visual or sustained run here.

**Handoff** · The driver STOP marker is present after 63. Review the set before shipping. Include the watchlist notice, list and toolbar focus, last default on reload and both replay modes after refused Return in the combined mocked checks, with the flag off as a control. The driver remains paused for a new note. Item 58 still requires console-9 on this branch.

## Review of 56 and 57 · 27 December 2026

Review these in branch order on `origin/wip/feat/chart-readability` after [54 and 55](#review-of-54-and-55--27-december-2026). The READY notes give the exact filters, counts, controls and risks. The existing `chart-readability` default is unchanged. No edit to `chart-keyboard.ts`, orders or the engine.

- [56](READY-56.md#tests) · `ff54505b` · **615/615**. On `6aa375ef`, both directions in `F6 away from … cannot delete its drawing` lost the previous selection’s drawing and `nudges through the linked chart controller` failed. Nine scope failures and three cross-symbol pointer failures. Selecting before or after pane activation, one chart, sync off, locks and main shortcuts were controls. F6 followed by Delete now leaves both drawings intact.
- [57](READY-57.md#tests) · `1bd2baa5` · **2,091/2,091**. On `ff54505b`, `takes back the linked … before the main edit and never changes scripts` undid the wrong step. Eight history failures and one list order failure. One chart, copies and same-symbol controls passed. The added snapshot boundary test found 53 entries for 51 available steps in the first fix. Now 50 linked undos reach the oldest retained linked snapshot and the next Undo restores the main edit. Hidden steps return with their pane.

Across 59 and 54–57 the latest result per file totals **2,226/2,226 in 18 serial spec runs**. Scoped formatting, ESLint, both type checks and Git whitespace checks passed. No existing assertion or count changed. The [operator stop](OPERATOR.md#working-alone-until-tuesday-29-december-2026) is in place after 57. Review is scheduled for Tuesday 29 December. Include keyboard and pointer selection, linked history and the first-tick Reload risk below in the combined mocked browser checks. Item 58 awaits the console-9 note.

## Review of 54 and 55 · 27 December 2026

The [attachment closeout](SCRIPT-ATTACHMENTS.md) is `c63f337d`. The [operator](OPERATOR.md#working-alone-until-tuesday-29-december-2026) deferred review until Tuesday. All hashes below are on `origin/wip/feat/chart-readability`. The linked notes list the individual specs, prior failures, controls and remaining risks.

- [59](READY-59.md) · `5326065b` · tests only. All eight spread and ratio checks passed on first run, **464/464** in route.
- [54](READY-54.md) · `5b9daab1` · **90/90**. Reopening replaced an unsaved edit with Default. A failed create had no confirming read. Page close sent zero waiting edits. The panel now retains the edit, recovers by list and offers a keyboard retry.
- [55](READY-55.md) · `66535401` · **105/105**. Reload replaced all 11 unsent settings with the older engine value. The reader’s persisted base now protects unsent changes and detects conflicting edits.

**Integration risk for 51** · By reading only, the refused first-tick test ends at Return. Include a Reload while still before the first close in the combined check. The refusal discards the tape and `indexAt([])` returns 1. Confirm that an original 10:40 tick cannot expose the complete 10:00–11:00 candle or allow a Pine request to 11:00.

## Step 5 corrections for review

Review [item 51](READY-SCRIPT-ATTACHMENTS-51.md) at `9b6c871f058140913393dae9f1df0d930973e296` and then [49, 50, 52 and 53](READY-SCRIPT-ATTACHMENTS-49-50-52-53.md) at `31900ff7058e81ce4961b86d7688d9ef3bd1ad9c` on `origin/wip/feat/chart-readability`. Both belong to the attachment set. The two READY notes include the exact spec filters and counts.

**51** · `9b6c871f` empties the refused session before replay resolves the anchor. On the application at `3e63a9de`, four refusals in `keeps bar/tick replay and Pine within the original close across Focus Return` reached 13:00 UTC instead of the 10:00 maximum. The two accepted controls kept their head and tick position. The corrected route spec passed 456 cases and runs passed 1,292. See `tmp/chart87-51-{red,route,runs}.log`.

**Fixture impact before editing** · For 52 the `focusWithScripts` helper in `chart-analysis-page.runs.spec.ts` (1644 at `9b6c871f`) needed access to the split controller’s held panes. The denial cases use the real split controller. The test double exposes the same read-only view of its captured charts. No existing caller, assertion or count changed.

**53 and pending additions** · A local probe also found two consequences of admitting a still-pending re-addition from the result cache. With matching inputs, the captured strategy and its incumbent both appeared in the layout until the incumbent landed, then the latest selection was lost. A removed indicator’s precision reappeared on its new occurrence. These exercise the same rule that a pending addition must start once. The first probe used an unsorted expected key pair for its different-input control. The regression tests compare both sides in key order.

**Before the grouped fixes** · `tmp/chart87-group-final-tests.patch` reproduced 32 failures in 42 new runs cases against the application at `9b6c871f`. The ten controls and 1,292 prior cases passed in `tmp/chart87-group-final-red.log`. The final runs diff matches this patch. The real Reload fixture supplies the mock minute feed that was missing from the earlier draft.

| Item | New runs cases on `9b6c871f` | Result after correction |
| --- | --- | --- |
| 49 | `keeps Redo after a late … result lands` failed 4/4 for editor copies and engine strategies with inputs alone and with display. | The row has both values immediately. After the microtask, the result and 500 ms cause zero history revisions. Redo applies the edited values. |
| 50 | `joins a save on … during same-series …` failed 20/24. All 16 no-grant or waiting cases missed the handoff. Four replies before a refresh with a still-valid reader ran too soon. The four replies after that refresh were controls. | Real page Reload with and without a navigation grant and the synthetic first-bar wait all defer dispatch until candles and verified text are available. The single save read feeds one calculation with the step’s inputs, including a same-text reply. |
| 52 | `keeps a saved change on a refused pane across Focus` failed 2/3 for a save or reconnect after refusal. Save before refusal passed. | Retry reads once and calculates the newest text once. Zero calculations with the old text. The split controller owns the held panels. |
| 53 | `starts a waiting … after replay reselects the loading original series` failed 4/6. The failed indicator and strategy stayed failed as required. | Both additions run once through the restored close. Before the first close they wait, then run once. No live bar and no synchronous request from Return. |
| 53 | `retains only the incumbent` and `uses the new indicator display` failed 2/5 with matching inputs. Controls were two different-input cases and a completed addition. | An unfinished re-addition cannot publish the removed row. Only the incumbent remains accepted until replacement succeeds. The indicator uses its own display. An interrupted rerun can still use the matching result. |

**Final verification** · 2,215/2,215 in [13 individual specs](READY-SCRIPT-ATTACHMENTS-49-50-52-53.md#tests) at `31900ff7`. Two synchronous failure cases in runs caught a duplicate attempt in the first draft. Two busy reselection controls in route caught loss of an accepted result. The final code skips failed attempts and distinguishes interrupted reruns from pending additions. No existing assertion or count changed. See `tmp/chart87-review-*.log` including the two clean tsconfig logs. Formatting, ESLint and Git diff checks passed. Awaiting the attachment review before updating SCRIPT-ATTACHMENTS.md or starting the next set.

## Step 5 · Focus and script results

Review `3e63a9dedcc3622162a8236045141a621171d1c1` on `origin/wip/feat/chart-readability` as one step in the attachment set. [READY](READY-SCRIPT-ATTACHMENTS-5.md#tests) lists all eleven individual filters and counts. The [updated design](SCRIPT-ATTACHMENTS-5.md) covers the three review points and retained test expectations. [Items 46–48 are accepted](OPERATOR.md#review-of-items-46-to-48-and-the-step-5-design-27-december-2026).

**Final checks** · 2,138 passed, zero failed in `tmp/chart86-final-*.log`. Both tsconfigs passed in `tmp/chart86-main86-{app,spec}.log`. Formatting, ESLint and diff checks passed. Comparing the three complete spec files with the source at `f86d4d72` plus the 386 inserted lines showed only the approved deletions at runs 1648, route 5010 and secondary 945.

**Additional reverse check** · Five further runs cases found two more failures during implementation. The entire additions-only patch `tmp/chart86-step5-all-tests.patch` on `f86d4d72` produced **6 failed and 1,286 passed** in `tmp/chart86-all-red.log`. In addition to the four below, `matches an initially unread saved result across Focus notifications (changed twice)` reused the initial result, and `waits for a save before committing a pending re-addition matching a cached result` put the pending script into the layout before verification. The two initial echo cases and the replay-before-first-close case passed.

**Counts on the correction** · No synchronous calculation from Return. For a pending addition, zero before the newest reply and one afterwards. Repeated Focus on an exact match adds zero. A rewind inside the closed candle adds zero, crossing the close adds one and shows no later result. The 1,500-bar result extended to 2,100 with one calculation. Replacement Undo of an unread strategy adds zero reads without a notification or one after an outage save or reconnect, then one calculation with the correct text. All six combinations passed with and without Focus. Items 49 and 50 await review of this step.

**Before application changes** · Only the corrected draft `tmp/chart86-step5-tests.patch` was added to the runs spec on `f86d4d72`. The serial run recorded **4 failed and 1,283 passed** in `tmp/chart86-red.log`. All 1,270 prior cases passed. No fixture edit had been applied.

- `open` and `new save` sent the catalog text and added it to the layout before verification. The newest answer started a second calculation.
- `changed twice` reused revision 1 after the text changed back at revision 3. Zero new calculations ran instead of one.
- The additional history case reused the original result but made zero extensions after 600 ms. The history watcher cancels the debounce on departure, sees the restored window during Return and exits under `returningFocus`. Ending Return does not invalidate that watcher's target.
- All six named controls passed, along with the six replacement Undo cases and the earlier-close rewind. In the first draft run (`tmp/chart86-red1.log`) I compared the request end to the candle open. The corrected test checks the H1 close in `toMs`, the open in `until`, no live bar, one calculation and no later result during the wait.

## Dialog picks and chart history during saved reads

[Items 46–48](OPERATOR.md#review-of-the-corrections-after-step-4-27-december-2026) are one commit, `f86d4d7299a54b0aa6fe09cc9eeccd2cd2222c20` on `origin/wip/feat/chart-readability`. The operator closed 44, 45 and the earlier Undo follow-up. [READY](READY-SCRIPT-ATTACHMENTS-46-48.md) lists the eleven individual spec paths, counts, flag and risks.

With the additions to `chart-analysis-page.runs.spec.ts` alone on `64126c92`, **50 failed and 1,220 passed**. All 1,219 previous cases and the new other-reader control passed. See `tmp/chart84-red3-runs.log`. No existing test changed.

| Item and runs test | Failure on the prior source | Result at `f86d4d72` |
| --- | --- | --- |
| 46 · `keeps the verified calculation on a dialog pick` | 20 failed. The catalog displaced the verified object and an open run was started twice. | Older and equal catalog text, main, matching pane, layout and ordinary save notifications. Zero additional reads. One calculation when open or two including the failure and one retry. The next price adds one run without Reload. |
| 46 · `keeps the failed dialog read when the earlier quiet result lands` | 3 failed. The error disappeared and a third read started before Reload. | Two reads until Reload, three afterwards. The failure and linked pause survive the old result. |
| 47 · `restores the step over an unfinished addition of the same key` | 3 failed. The pending calculation remained active and the step was skipped. | One calculation with the restored settings. Two reads including setup for saved text or only setup for the editor copy. Redo removes the row. Zero cancellations and zero new runs for another reader. |
| 48 · `applies Undo inputs before a saved read answers` and `applies Redo inputs before a saved read answers` | 24 failed. Early calculations, length 31 instead of 14 or the reverse, and a missing Reload after failure. | First run, completed row, quiet refresh and restored access, each with changed text, echo and failure then Reload. The row immediately has length 14 and precision 3 for Undo or 31 and 5 for Redo. Zero early runs, one on the answer. Three reads including setup, four with Reload. |

The corrected source passed **2,116/2,116** serial targeted tests. Local logs are `tmp/chart84-final-*.log` including both tsconfigs. Formatting, lint and diff checks passed.

**For review together with the code** · [Step 5 proposal and existing test list](SCRIPT-ATTACHMENTS-5.md) includes the counts above. The local nine-case draft `tmp/chart83-step5-tests.patch` passes patch checks on `939797a4` and `f86d4d72`, with zero TypeScript diagnostics for the proposed runs spec in memory. The predicted failures remain untested. The three proposed fixture edits are still the only direct queue references in specs. No step 5 code or draft test was applied.

The [fixture list](SCRIPT-ATTACHMENTS-5.md#existing-test-impact-for-approval) now includes all 44 runs test declarations that use the shared setup on `f86d4d72`. The earlier list missed lines 4137, 4210 and 4778 through `returnWithStrategy` (31 parameterized cases). No extra fixture edits are proposed.

## Step 4 corrections and chart Undo

Review through `64126c92c71b890e114a8976da8b0c904f2a698d` on `origin/wip/feat/chart-readability`. [READY](READY-SCRIPT-ATTACHMENTS-4-corrections.md) has risks and the exact spec paths. The [operator](OPERATOR.md#review-of-script-attachments-step-4-27-december-2026) accepted step 4 with items and closed 43. All three corrections stay in the attachment set.

| Commit and added runs tests | Reverse proof with just the tests on the prior implementation | Passing targeted checks |
| --- | --- | --- |
| `30461de9782f12696933f5e707760755ae8faca4` · 44 · `keeps a quiet landing behind the saved read on same-series Return`, `picking a saved script again in the dialog respects its open read` | `939797a4` · 15 failed / 1,180. One unverified pane layer, a price requested a rerun, Reload left two reads instead of three and the picker dispatched catalog text. `tmp/chart83-44red15-runs.log` | 1,811 · runs 1,180, linked 74, route 450, secondary 86, entries 21 |
| `283250b3068f43de212e95b9be3cfb72f135f0a2` · 45 · `retires private chart history across a reader change`, `starts a new reader history without dropping the symbol drawing steps` | `30461de9` · 7 failed / 1,187. Old history retained a private id. One foreign step staged and calculated the private script. `tmp/chart83-45allred-runs.log` | 1,646 · runs 1,187, undo 9, route 450 |
| `64126c92c71b890e114a8976da8b0c904f2a698d` · `restores the saved revision retained by chart Undo across removal`, `verifies a removed saved script before chart Undo/Redo calculates it`, two scripts, editor and strategy controls, `keeps Redo after the verified Undo result lands` | `283250b3` · 29 failed / 1,219. History text ran immediately, even after a newer answer. Two independent ids received zero reads. Three new controls passed. `tmp/chart83-undoallred-runs.log` | 2,065 · eleven files listed below |

| Spec | Passed |
| --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.editor.spec.ts` | 47 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | 450 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | 1219 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.strategy.spec.ts` | 5 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-linked-charts.spec.ts` | 74 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-secondary-recovery.spec.ts` | 86 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-undo-controller.spec.ts` | 9 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/saved-script-entries.spec.ts` | 21 |
| `src/app/features/chart-analysis/scripts/script-changes.spec.ts` | 4 |
| `src/app/features/chart-analysis/workspace/chart-panels.spec.ts` | 4 |
| `src/app/features/chart-analysis/workspace/workspace-sync.service.spec.ts` | 146 |

All runs used `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`, serially. Green logs are in `tmp/chart83-44-*.log`, `tmp/chart83-45-*.log` and `tmp/chart83-undofinal-*.log`. Both tsconfigs passed before each commit. Scoped ESLint, two Prettier passes and diff checks passed.

**44** · One save plus setup took two reads. An earlier failed confirmation and Reload brought the total to three. While waiting, no matching pane calculated or published the quiet landing. An echo released the result with zero further calculations. Changed text calculated once. Failure kept the pause through the price check and Reload added one read. Both timings around Return and the two dialog timings passed.

**45** · A second reader had zero retained ids from the previous reader, zero old chart steps and zero staging, reading or calculation of that script. Returning to the first reader did not recover the prior answer. The second reader could still record and undo an edit with the drawing step intact.

**Undo follow-up** · With the same verified grant, Undo took zero new reads. Missing verification after a save, reconnect or lost grant took one. A failed read kept the layout and Reload added one read. A second Undo or Redo could preserve, change or remove the pending definition. Return without candles waited for Reload. Two ids answered in reverse order and kept their numbers and order. Matching main and pane used one calculation, different inputs used two, with a single read in both cases. Editor and engine strategy controls dispatched immediately without reading. During implementation the two linked cases each calculated twice, then the two late-answer checks caught lost Redo. See `tmp/chart83-undofirst-runs.log` and `tmp/chart83-undoredo-runs.log`. The earlier isolated exploration in `tmp/chart83-undo-in-progress.patch` is superseded.

No prior assertion or expected count changed. The immediate dispatch assertions in `chart-analysis-page.runs.spec.ts:2432` and `chart-undo-controller.spec.ts:94` on `283250b3` are intact. The new `chartHistory` fixture now supplies the same restore hook as the gated page.

## Step 5 preparation

[Design, counts, failure predictions and affected tests](SCRIPT-ATTACHMENTS-5.md) are ready for the operator. The only proposed existing edits remove three obsolete queue initializers. `tmp/chart83-step5-tests.patch` is a local draft with nine additional cases. It passed `git apply --check` on `64126c92` and an isolated index check on `939797a4`. A TypeScript program including the patch in memory returned zero syntactic or semantic diagnostics for the spec. No step 5 tests were applied or executed. No step 5 app code has been written. Await the three preparation reviews and the correction verdict before implementation.

## Step 4 and item 43

Review `939797a44c1cfaa1f23ee66c0085a67039c9612a` on `origin/wip/feat/chart-readability`. [READY](READY-SCRIPT-ATTACHMENTS-4.md) lists the 15 new cases and risks. The [operator](OPERATOR.md#review-of-the-step-3-corrections-27-december-2026) closed items 40–42 at `10ba6143`. Step 4 needs review before step 5. Keep the [attachment set](SCRIPT-ATTACHMENTS.md) together and separate from the accepted releases through `2d99c4f6`.

**Item 43** · With save 1 calculating and save 2 still reading, fail calculation 1 and Reload on the same series. The row now hands the pending version to recovery. The notification remains available to linked panes. In both cases there were three reads including setup, one for each save. The response produced one EURUSD calculation with `len=14` and, when present, one independent EURUSD pane calculation with `len=8`. Both used the newest text. Zero requests were cancelled after dispatch. The main row kept its number through failure, reading, calculation and success.

**Entry lifetime** · Main, linked and detached rows, an open Focus return point, strategy Undo and both sides of chart history count as users. Removing the final user retires the entry, clears its private answer and cancels an open detail read. A later addition waits for a fresh answer. Reusing an item on a different number carries over neither a failure nor a pending refresh.

**Reverse proof** · Before implementation, `git diff 10ba6143 -- src` showed just the two test files. In `tmp/chart82-red-runs.log`, 6/1,159 cases failed. Both item 43 cases sent two main calculations and cancelled the first. With a linked pane there were three calculations in total. Three last-removal cases kept the verified entry and one layout case kept a previous failure. In `tmp/chart82-red-linked.log`, 1/73 failed because a new pane number inherited a pending refresh from the old item.

**2,011/2,011 passed** in eleven targeted files, one file at a time with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Scoped two-pass formatting, `git diff --check` and both app and spec `tsc --noEmit` checks passed. The local logs are in `tmp/chart82-step4-*.log`.

| Spec | Passed |
| --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.editor.spec.ts` | 47 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | 450 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | 1165 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.strategy.spec.ts` | 5 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-linked-charts.spec.ts` | 74 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-secondary-recovery.spec.ts` | 86 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-undo-controller.spec.ts` | 9 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/saved-script-entries.spec.ts` | 21 |
| `src/app/features/chart-analysis/scripts/script-changes.spec.ts` | 4 |
| `src/app/features/chart-analysis/workspace/chart-panels.spec.ts` | 4 |
| `src/app/features/chart-analysis/workspace/workspace-sync.service.spec.ts` | 146 |

Targeted ESLint passed on all 15 files. The [approved setup edits and one whole-row argument](OPERATOR.md#step-4-test-impact-answer) are the only changes to existing tests. No existing expectation changed. The earlier checks caught regressions during development involving strategy Undo, replay cutoffs, a copied pane definition, a manual replacement and a later Focus save. All pass on this commit. The integrator owns the combined gate. No build or browser checks ran here.

## Step 3 corrections

Review `10ba61437e5a9969c2b961b814982ca5265d271c` on `origin/wip/feat/chart-readability`. [READY](READY-SCRIPT-ATTACHMENTS-3-corrections.md) contains the test filters, counts and timing cases. The operator accepted step 3 through `e26ff95c` in `ebfdbb9d` and approved the fixture changes below for step 4, after review.

- **40** · A main candle refusal now transfers the open save before detaching the main calculation. A pane on a readable symbol keeps its subscription. A change of reader or grant cancels delivery.
- **41** · A new bar, switched Return or accepted Reload can retry a failed shared read. A failed same-series confirmation still waits. The main chart can join an open pane retry or use the successful answer. No additional read starts in either order.
- **42** · A notification marks only the relevant waiting script. Y keeps its live target when Z is saved. The old calculation cannot overwrite the newest Y result.

**Reverse proof** · `git diff e26ff95c -- src` showed only the two test files before the new probes. `tmp/chart81-proof40extra-runs.log` recorded 14/1,153 failures, six for item 40, six for 41 and two for 42. Keeping X’s pending chip passed in both orders. Calling `engine.dropPending` for failed X left its waiting definition and reproduced the lost Y answer in both orders. `tmp/chart81-proof40all-entrySpec.log` shows 1/21 failed on the new API. `tmp/chart81-extra40-runs.log` caught one redundant read for an already answered pane retry during correction. No old assertion or count changed.

**1,786/1,786 passed** across six targeted files using the operator’s direct single-spec command `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. The scoped two-pass format, `git diff --check`, app and spec `tsc --noEmit` checks passed before commit. Logs are in `tmp/chart81-step3cor2-*.log`.

| Spec | Passed |
| --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | 450 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | 1153 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-linked-charts.spec.ts` | 72 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-secondary-recovery.spec.ts` | 86 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/saved-script-entries.spec.ts` | 21 |
| `src/app/features/chart-analysis/scripts/script-changes.spec.ts` | 4 |

**Risk and scope** · These tests cover mocked script and candle transitions. The integrator owns combined build, browser, visual and performance evidence. This correction travels with the attachment set after `2d99c4f6`. It requires operator review before step 4. The last-user cleanup for saved text belongs to step 4. The step 4 draft and probes were kept out of this commit.

## Step 4 test impact

[Fixture changes reported before editing](SCRIPT-ATTACHMENTS.md#step-4-test-impact) cover the runs, route, strategy, editor and linked specs. The linked refresh check takes the numbered row as its argument. Every expected value stays the same.

## Turn 81 · script attachments

[Items 33–37](OPERATOR.md#review-of-script-attachments-step-2-27-december-2026) are together in `b2d3c1a1fd1e43e96fe8c7c685a601927756e214`. All original expectations stayed intact. At `9424198b`, the added run cases failed 10/1,127 and the added route cases failed 2/450. The changed-reader control passed. One more case failed 1/1,128 during the correction when revisiting the same symbol that had produced the error.

| Item | Filter and result |
| --- | --- |
| 33 | `retries a failed first calculation once per new series without Focus` and `retries a failed addition only when the user revisits its Focus symbol` preserve the error on Return and retry once on an actual symbol or interval change. |
| 34 | `keeps a pending editor addition without an Update target on Return` covers indicator and strategy success and failure. The new run keeps the editor link and diagnostics. |
| 35 | `keeps only the same reader’s definitions for Reload when Focus cannot restore candles` uses a refused history request, discarded candles and a changed reader. Two definitions retained their numbers, order, inputs, display and strategy properties, with zero results or runs until Reload accepted bars. Reload dispatched once per script. A different reader retained zero rows. |
| 36 | `retires the Update of a first strategy before the next series` covers a later winning strategy and a lost target. Neither the first script nor its Update came back. |
| 37 | `keeps the replacement in its slot while another layout row loads` covers an editor Update and a strategy replacement before and after the later reply. |

[Step 2 corrections](READY-SCRIPT-ATTACHMENTS-2-corrections.md) passed 1,630/1,630 cases in four specs and both no-emit checks. Keep the attachment changes separate from the set through `2d99c4f6`.

### Step 3 results

[Step 3](READY-SCRIPT-ATTACHMENTS-3.md) is `0af27ebd007076045221ca6eb24d8a912ca862cf` under `chart-readability`. Flag defaults and live order controls are unchanged.

One page-scoped entry owns each saved id’s requested version, detail read and verified text for a reader and uninterrupted grant. The main chart, linked charts, Undo and Focus use the shared version. The separate notification and permission read maps, the pane’s confirmation source and the held copy of the latest answer are gone. Losing access, replacing the layout or receiving a newer notification invalidates the old answer. A fresh attachment reusing a prior item waits for any current read to finish before its own request starts.

**Item 32** · On `b2d3c1a1`, `never runs a superseded detached answer after the second Return` failed for changed inputs and a failed main calculation. The runs spec recorded 2 failures and 1,129 passes. Both paths sent `earlier` after `newest`. In the failure path the pane initially retained `first`. After step 3 each case uses three detail reads including initial recovery, no synchronous Pine call from Return and zero earlier results in the linked layer. Changing the length to 24 calculates `newest` exactly once for that pane. The main calculation can still be pending, failed or successful.

**Test changes** · The [operator review](OPERATOR.md#review-of-script-attachments-step-2-27-december-2026) covers the four original groups. The [additional report](REPORT.md#further-step-3-test-impact) in `254d3f0b` listed five more groups before editing. Their 13 redundant read expectations now require the single shared read. They still require independent calculations and results for differing series or inputs, a live boundary on replay exit, a fresh read on grant change and cancellation on removal. The new-number case still expects a fresh answer. Its four paths now check that only one subscription is active.

**1,966/1,966 passed** across ten targeted files using the operator’s direct single-spec command `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Scoped two-pass formatting, `git diff --check` and both app and spec `tsc --noEmit` checks passed before commit.

| Spec | Passed |
| --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.editor.spec.ts` | 47 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | 450 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | 1132 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.strategy.spec.ts` | 5 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-linked-charts.spec.ts` | 72 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-secondary-recovery.spec.ts` | 86 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/saved-script-entries.spec.ts` | 20 |
| `src/app/features/chart-analysis/scripts/script-changes.spec.ts` | 4 |
| `src/app/features/chart-analysis/workspace/chart-panels.spec.ts` | 4 |
| `src/app/features/chart-analysis/workspace/workspace-sync.service.spec.ts` | 146 |

The risk is incorrect reuse after changes to the reader, grant, script number, input values, layout or replay boundary. Verify the reported request-count changes with the integrator. The tests use mocked services. The combined build, browser, visual, heap and performance gates remain with the integrator. Keep the attachment changes separate from the release set through `2d99c4f6`.

### Step 3 additions

[Items 38 and 39](OPERATOR.md#add-to-step-3) are in `e26ff95c04348166a4e48efdc1cadae5f11b2283`. Review it with `0af27ebd`. The operator note `86c59993` landed during the step 3 commit, so the additions are a new commit and the original history is intact. The review also accepts items 33–37, requires `7835d8d5` and `b2d3c1a1` together and approves the five further read-count groups below with conditions. The integrator owns the earlier release sets’ separate item 35 fix.

- `carries the open save read through Return without candles` retains the shared read while waiting for bars. With the answer before or after Reload, only the newest text ran, once. The request count stayed at two including setup.
- `keeps an unfinished chart Undo through Return without candles until Reload` stages the item and its reader together. The number, inputs and display survived, with one calculation on accepted candles. A second case combines Undo and an open save.
- `uses only one further read when a new save follows a pane answer before main recovery` ends with both charts on the newest text and the same result. The first-layout tests assert that a separate pane starts before main answers. Removal cancels the original read before the next begins. All six separate replay-exit cases require explicit `toMs` null and exclude the replay result before and after live delivery.
- At `0af27ebd` the new checks failed 9/1,136 in `chart-analysis-page.runs.spec.ts`. Two ran old text, one lost the Undo row and six omitted the explicit live boundary. The service already treated an absent boundary as null. During correction two ordinary linked replay cases caught the broader change to their call shape. Only saved recovery now supplies explicit null. The combined Undo and save probe failed 1/1,137 until Undo staged the same item it sent for calculation.

**1,773/1,773 passed** across six targeted files for `e26ff95c`. Both no-emit checks, scoped formatting and the diff check passed.

| Spec | Passed |
| --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | 450 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | 1137 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-linked-charts.spec.ts` | 72 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-secondary-recovery.spec.ts` | 86 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-undo-controller.spec.ts` | 8 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/saved-script-entries.spec.ts` | 20 |

### Further step 3 test impact

The first four approved groups are in the draft. The stronger item 32 checks failed 2/1,131 in the runs file on `b2d3c1a1`. Changing inputs ran `earlier` after `newest`. A failed main run left `first` in the pane and its input change ran `earlier`. Success passed.

Reporting five more groups in `chart-analysis-page.runs.spec.ts` before changing them. All 13 remaining failures in `tmp/chart81-draft4-runs.log` expect redundant reads for one saved id within one grant. All other 1,118 cases passed, including all three item 32 cases. The proposed changes keep separate calculations, results, replay boundaries, refusal, cancellation and retry assertions.

| Test | Proposed read count and reason |
| --- | --- |
| `shares only a fresh main result after the saved-script grant returns` | New inputs join the outstanding request. Expect one instead of two. Removal still cancels a read with no observers and the pane then starts a new one. |
| `keeps matching panes in sync through a push during the first calculation` | Different series joins the pending push. Expect two cumulative reads instead of three. Keep the third request on a new grant. |
| `waits for the matching first layout calculation after regrant` | Moved, inputs and removed use the verified text. Expect one instead of two. Push, retry and reconnect still require two. |
| `keeps a saved notification with the surviving pane during a candle outage` | Changed pane and pane first share the detail after recovery. Expect prior plus one instead of prior plus two. |
| `shares only the matching live result on exit` | Removed, different inputs and hidden on shared and shared layout use verified text. Expect one instead of two. Independent calculations must still respect the live boundary. |

## Turn 80 · release set through `2d99c4f6` and attachment steps 1 and 2 through `7835d8d5`

**Done** · Seven code commits on `origin/wip/feat/chart-readability`. The first five address two Focus sessions, layout replacement, split and comparison cleanup, linked retries and editor Update fallback. The sixth and seventh start the separate [script attachment redesign](SCRIPT-ATTACHMENTS.md). All use `chart-readability`. Flag defaults, order paths, styles, workspace format, price, UTC and Pine calculation rules are unchanged.

**Release boundary** · The [operator review](OPERATOR.md#review-of-the-design-note-and-three-commits-27-december-2026) closed items 26–31 across the reviews and accepted all 38 code commits after `31f863cf` through `2d99c4f6` in branch order as one set for the release after next. The [step 1 review](OPERATOR.md#review-of-script-attachments-step-1-27-december-2026) accepted `1ca20f67` for the separate attachment set. Ship neither set piecemeal.

| Increment | Code SHA | Targeted checks |
| --- | --- | --- |
| [Keep a waiting strategy across two Focus sessions](READY-C25-C39-second-focus.md) | `94a2cf319ff93223c53f3054dfef5dde3f1fab5a` | 1522/1522 in 4 files |
| [Discard the old Focus work when applying a layout](READY-C25-C39-retire-focus-layout.md) | `f4c9311bd9f512b11bdc9327ba2a8f46916de26f` | 1680/1680 in 4 files |
| [Release detached symbols after a layout change](READY-C39-discard-held-panes.md) | `fda1f8c77a9615e047e7c99e0dcee7bfe0deb218` | 1567/1567 in 4 files |
| [Share a linked retry across two Focus sessions](READY-C25-C39-second-focus-retry.md) | `246e1c81cfecb57df2400686f38566b4bb576b06` | 1578/1578 in 3 files |
| [31 · Restore a loaded editor copy after a failed Update](READY-C25-loaded-editor-fallback.md) | `2d99c4f6b48dd2964b8c10a0b7a3e41b1a6c2bc6` | 1582/1582 in 4 files |
| [Number linked scripts and keep confirmations on their rows](READY-SCRIPT-ATTACHMENTS-1.md) | `1ca20f67ff1de57f5b59691ef4458ad2500a052c` | 1607/1607 in 4 files |
| [Give main scripts one ordered list](READY-SCRIPT-ATTACHMENTS-2.md) | `7835d8d53aa7466a410abf874717fe80ca0a041f` | 1956/1956 in 10 files |

`e06012fa574efe0718203186679591d6a4fdce3c` · Tests only. `keeps detached retry ownership on one numbered row without scheduling work` covers failure, success and a superseding save during a second Focus. Setting or clearing the confirmation or retry produced zero extra reads and zero calculations. Copying the item retained the retry, reusing it on another row did not. `keeps panelStates source and inputs with A across a %s switch` still asserts the exact layout with a number and retry supplied to the writer. Four fixture rows now use numbers. All existing expectations stayed intact.

The original design `a07598c1` and [correction](SCRIPT-ATTACHMENTS.md) `bb996ae60e7d22f456d001c70839cf93c0ed29f9` record the single-list migration, the changed Return expectations, result reuse by calculation inputs and the number check for late replies.

**Step 2** · The [review before step 2](OPERATOR.md#review-of-the-corrected-note-and-the-tests-before-step-2-27-december-2026) accepted `e06012fa`. The [updated design](SCRIPT-ATTACHMENTS.md) in `d98dae45f931719d84d8e5815e1c954f1df09d2d` includes those corrections. In `7835d8d53aa7466a410abf874717fe80ca0a041f`, one numbered main list supplies all three read-only projections. Return retains accepted definitions in order including changed inputs, display and session properties. A pending addition calculates once on the restored series. A failed one keeps its error. A pending Update leaves the accepted definition and the editor text intact. An earlier reply cannot replace a later choice. The saved layout still contains only accepted definitions. The [step 2 handoff](READY-SCRIPT-ATTACHMENTS-2.md) covers 1,956 passing cases in ten files.

### Turn 80 reverse proof

- `94a2cf31` · `preserves a returning strategy through a second Focus before its first result`. At `f19034b4`, `chart-analysis-page.runs.spec.ts` failed 9/1,023 cases. A strategy still calculating after the first Return could vanish on the next Return or stay in the layout without a running calculation.
- `f4c9311b` · `retires the Focus return point and old lookups when applying the next layout`. At `94a2cf31`, `chart-analysis-page.runs.spec.ts` failed 6/1,031 cases. In the page fixture, applying a layout could leave a previous pane, draft, render or detail request alive. A late answer could run the retired text on the new layout.
- `fda1f8c7` · `releases detached symbols and recovery when a layout replaces Focus`. At `f4c9311b`, `chart-secondary-recovery.spec.ts` failed 4/86 cases. GBPUSD stayed subscribed after the layout changed to USDJPY, the retired recovery request stayed live and an old callback could replace a newer pane.
- `246e1c81` · `checks one linked retry across a second Focus on the same series`. At `fda1f8c7`, `chart-analysis-page.runs.spec.ts` failed 10/1,061 cases. An early error could leave the main row paused and the linked row waiting. A different pane series could request a duplicate read and miss the answer to the original one.
- `2d99c4f6` · `copy as fallback until Update succeeds`. At `330f1c7c`, `chart-analysis-page.runs.spec.ts` failed 12/1,083 cases. The indicator and strategy fixtures each failed on rejection, a connection error, rejection of a second edit and three Focus switch cases.
- `1ca20f67` · `numbers each linked attachment once across key reuse`, `keeps a returning pane confirmation with its number across an item copy and a layout load`. At `a07598c1`, `chart-analysis-page.runs.spec.ts` failed 1/1,084 cases on a copied item and restored identity. With the prior linked implementation, `chart-linked-charts.spec.ts` failed 1/72 cases on numbered attachments. The new linked fixture was corrected to pass the reader in the dependency argument and rerun against the old implementation.
- `7835d8d5` · `keeps one main attachment number across a run`, `uses the surviving definition and matching original result on Return`, `matches the inputs and properties of the actual result when Focus leaves`, `keeps the indicator order and calculation owner through Return`, `handles competing first runs still pending at Focus Return`, `retires temporary Pine work locally on Return`. At `d98dae45`, the new and newly specified Return cases failed 19/1,095 in `chart-analysis-page.runs.spec.ts`. The old implementation lost additions, settings and error chips. During migration 3/1,113 failed on indicator order and 3/1,117 failed on changed properties and an unintended retry of a failed addition alongside another restart. The final suite includes these cases.

**In progress** · Steps 3–5 remain. [Item 32](OPERATOR.md#review-of-script-attachments-step-1-27-december-2026) reproduced at `7835d8d5`. The changed-inputs case ran `newest` on main followed by `earlier` in the pane and left that earlier text on the pane after main completed. The failed-main and successful-main controls passed. The local three-case probe produced 1 failure and 1,119 passes in the runs file. Keep it for step 3. No isolated fix or failing test was committed.

### Step 3 test impact

Reapply the local draft `tmp/chart80-step3-item32.patch` at `7835d8d5` or recreate `never runs a superseded detached answer after the second Return` in `chart-analysis-page.runs.spec.ts`. Use the shared pane at length 14. Start a save read, Return, detach again and resolve the read with `earlier`. Push a newer save, return `newest` and hold its main calculation. Return, change the pane to length 24 and require both calculations to use `newest` with three reads in total including setup. Repeat with main failing or succeeding instead of changing inputs. Never expose the earlier result. The local log is `tmp/chart80-item32-runs.log`.

The following existing tests in that file rely on two detail requests for the same saved id on one grant. This conflicts with the mandatory shared read in step 3. Reporting the affected checks here before editing any expectation.

- `restores the latest saved script on Return from Focus`, `takes the newest notification between Return and first render` and `checks one linked retry across a second Focus on the same series` currently supply two initial answers in the `both` setup. Supply one and assert one read. In the denied `both` case after permission returns, replace `prior + 2` reads with exactly `prior + 1` and keep both calculations.
- `keeps the independent Focus pane retryable when its shared detail fails` starts with two reads. Under one shared entry its cumulative read counts become 2 after failure, 3 on retry and 4 after another failure and retry. Preserve all symbol, value, error and no-loop assertions.
- `shares one replacement read across independently recovering panes` resolves one of two reads to make only main or only the pane finish. Hold the other calculation instead. Require one read, two independent calculations, only one finished result before the push, cancellation on replacement and the same final outcomes.
- `retires the read after %s and waits for a reason to retry` inspects `permissionReads.size` twice. Move both zero checks to the shared entry’s active read count. Retain every existing rejection, cancellation and request limit. Keep the detached retry and copy assertions even after replacing the pane’s local source.

Earlier exploratory probes were separate from the totals. Before step 2, 12 of 13 new number probes failed (12/1,097 in the file). The committed cases now inspect the list’s number directly. Three initial draft checks of detached confirmation state failed (3/1,087). The item 32 probe above measures the user-visible consequence.

### Turn 80 checks

**2,109/2,109 passed** across 13 distinct targeted files, counting the latest run of each file this turn. The per-commit totals overlap. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the operator’s 23:58 instruction. App and spec `tsc --noEmit` checks passed before each commit.

| Spec | Passed |
| --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.dock.spec.ts` | 11 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.editor.spec.ts` | 47 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | 447 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | 1117 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.strategy.spec.ts` | 5 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-candle-recovery.spec.ts` | 132 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-linked-charts.spec.ts` | 72 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-secondary-recovery.spec.ts` | 86 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-undo-controller.spec.ts` | 8 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/secondary-candle-reader.spec.ts` | 3 |
| `src/app/features/chart-analysis/scripts/script-settings.spec.ts` | 31 |
| `src/app/features/chart-analysis/workspace/chart-panels.spec.ts` | 4 |
| `src/app/features/chart-analysis/workspace/workspace-sync.service.spec.ts` | 146 |

**Measurements** · The covered Return paths made zero synchronous Pine calls. The layout switch released GBPUSD and kept USDJPY. Delayed replies could not restore the retired layout. A failed first Update resumed the original accepted text and settings on both indicator and strategy loads. Linked retry tests expected three reads through Reload, four with the superseding save, and zero duplicate calculations.

For the combined run include the [turn 79 filters](#turn-79-checks), replay information cut, linked recovery, editor, route, workspace sync, flag-off and mocked browser cases. Keep the U185 replay-source guard. The operator owns release and shipping.

**Blocked** · The integrator owns the combined checks. No build, browser or visual runs here. The chart page was last measured at 21,492 bytes before the recovery menu against 28 kB. HEAP last recorded +617,716 bytes over 20 minutes. The 30-minute check still needs no monotonic growth and subscription counts back at baseline. The [acceptance bars](../CHARTING_IMPLEMENTATION_PLAN.md#66-acceptance-targets-exits) still require zero future marks, disallowed non-GETs, exposure grabs, tickets, required overlaps, clipped selections, serious or critical axe findings and visual differences. History recovery and external counts must reach 100%, price, UTC and Pine hashes stay unchanged, and p95 frame, placement and inspector times stay within 20/3/100 ms.

## Turn 79 · current candidate `aeec99df`

**Done** · Nine code commits through `aeec99dfe158f27b6208be6a8e6f50126f393cf9` on `origin/wip/feat/chart-readability`. C24, C25 and C39 now keep a single strategy and its inputs through Focus Return, competing replies, editor Updates, Undo and the first replay close. After a symbol switch, Return discards an unfinished calculation from the temporary symbol. A successful replacement keeps the user’s chosen definition on the original series. Same-series failures leave a working main indicator live and give a waiting linked copy a retry. All changes use `chart-readability`. Flag defaults, live order paths, styles, layout schema, recorded prices, UTC and Pine calculation rules are unchanged.

**Operator review** · The [turn 78 review](OPERATOR.md#review-of-turn-78-27-december-2026) closed 23–25 for their reported cases. It accepted the nine turn 78 commits as a set with turn 76 from `24fd0fd8` onward and turn 77 for the release after next. That set requires 26 (`a9aea70f`), 27 (`40c92306`) and `872de315` once reviewed. Item 28 (`7f8a1579`) may follow later. Turn 79 awaits review. The combined release list remains closed at `31f863cf`.

| Increment | Code SHA | Targeted checks |
| --- | --- | --- |
| [Respect a later strategy while the first result is pending](READY-C25-C39-returning-strategy.md) | `872de315f4c51a2b29f2adc64cfb8cdb127ed1e5` | 1374/1374 in 5 files |
| [Keep the target and settings of an editor Update](READY-C25-C39-returning-update.md) | `3cf08555f7f6ec85e94a98a5b7e1e3f7b950febf` | 1384/1384 in 5 files |
| [Keep a successful editor copy through a same-key Update](READY-C25-C39-returning-editor-copy.md) | `c6636fd2f74a3fbd5eeecd56abe8287322058cd5` | 1399/1399 in 4 files |
| [26 · Keep a save with the new same-series attachment](READY-C25-C39-focus-same-series-reattach.md) | `a9aea70f097740df28d6b1fdb1d9297c18db8470` | 1414/1414 in 3 files |
| [27 · Keep only the surviving scripts after a symbol switch](READY-C25-C39-focus-switch-attachments.md) | `40c92306718e974ee32acbcb063d9902155eea11` | 1437/1437 in 5 files |
| [28 · Keep the main indicator live after a failed read](READY-C25-C39-focus-read-retry.md) | `7f8a157935e7a42bb32ea288b831ee10f468e603` | 1471/1471 in 4 files |
| [Preserve explicit strategy choices across the first replay close](READY-C25-C39-focus-first-close.md) | `533cc4ee9486b212dd4a57f9b565eddf60367631` | 1459/1459 in 4 files |
| [Keep the later successful strategy across competing first runs](READY-C25-C39-focus-pending-choice.md) | `1f7d1fc4b8190472cf224bcae208aa59be6f496f` | 1513/1513 in 5 files |
| [Keep saves with scripts added to the original series in Focus](READY-C25-C39-focus-captured-revision.md) | `aeec99dfe158f27b6208be6a8e6f50126f393cf9` | 1533/1533 in 4 files |

### Turn 79 reverse proof

- `872de315` · `keeps a later strategy when the returning replacement has no result yet`. At `219ec1ae`, `chart-analysis-page.runs.spec.ts` failed 7/849 cases. An older calculation could put the earlier strategy back, a failed strategy could remain in the layout or Undo could choose the wrong definition.
- `3cf08555` · `keeps exactly one definition through Update on a returning strategy`. At `872de315`, `chart-analysis-page.runs.spec.ts` failed 6/859 cases. The editor lost precision or inputs, or a late first Update overwrote the next edit or strategy.
- `c6636fd2` · `keeps the last successful editor copy until its next Update succeeds`. At `3cf08555`, `chart-analysis-page.runs.spec.ts` failed 8/879 cases. An early Update was lost or a rejected one left no result. Undo could restore an unaccepted proposal. The operator added the turn 78 review in `e1884e9f` during verification.
- `a9aea70f` · `follows only the new attachment saved inside same-series Focus`. At `c6636fd2`, `chart-analysis-page.runs.spec.ts` failed 14/897 cases. A save announced after reattachment could leave the main chart paused. A failed read could leave its linked pane waiting.
- `40c92306` · `returns the surviving script attachments and layout after a Focus symbol switch`. At `a9aea70f`, `chart-analysis-page.runs.spec.ts` failed 11/912 cases. A re-added script disappeared, a removed replacement or draft returned, or the old draft text won.
- `7f8a1579` · `keeps a live indicator running after an unread same-series Focus save`, `keeps the independent Focus pane retryable when its shared detail fails`, `checks only the newest same-series save across the Return render`. At `40c92306`, `chart-analysis-page.runs.spec.ts` failed 14/930 cases. Failed or empty reads stopped the main indicator. During development 7/937 cases exposed a missed retry or extra read on another series and 5/949 exposed a lost confirmation after another save or reconnect.
- `533cc4ee` · `honours a later strategy through the returning chart’s first replay close`. At `7f8a1579`, `chart-analysis-page.runs.spec.ts` failed 3/960 cases. Both response orders and Undo lost the correct previous strategy because replay treated every waiting addition as a rerun.
- `1f7d1fc4` · `handles competing first runs still pending at Focus Return`. At `533cc4ee`, `chart-analysis-page.runs.spec.ts` failed 5/988 cases. An earlier first run or busy retry could overwrite a successful strategy or editor Update, even after Undo. The fixture also checks the existing PC-05 error chip for a rejected first run and its explicit removal.
- `aeec99df` · `remembers the saved strategy that joined the original series during Focus`, `leaves a pre-switch reattachment independent of a retired save`. At `1f7d1fc4`, `chart-analysis-page.runs.spec.ts` failed 4/999 cases. A save during the symbol switch could leave a newly attached strategy with the previous text or the wrong calculation. In development 8/1,011 cases showed that a save before removal could still pause a re-added script captured on departure.

### Turn 79 checks

**1,606/1,606 passed** across 6 distinct unit files at their latest tested revisions. Counts by increment overlap. Each file ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 operator rule. App and spec `tsc --noEmit` passed before every code commit.

| Spec | Runner | Passed |
| --- | --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.editor.spec.ts` | Unit | 47 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | Unit | 447 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | Unit | 1011 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.strategy.spec.ts` | Unit | 5 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-linked-charts.spec.ts` | Unit | 70 |
| `src/app/features/chart-analysis/workspace/workspace-state.spec.ts` | Unit | 26 |

**Measurements** · The chart-run spec grew from 839 to 1,011 cases. In the targeted fixtures, Return started zero synchronous calculations. A later successful choice left one strategy in the chart and layout. Undo restored the previous inputs, precision and session properties. The editor round trip retained its submitted text, inputs and precision. A rejected first addition kept its PC-05 error chip until removal. An interrupted editor Update retained the original definition as fallback. No old viewer or foreign series installed a result in the tested cases.

For 26, a save after re-adding a script required one read. A prior attachment’s late answer caused zero main calculations. For 27, the chart and workspace retained the chosen definition before, across and after a symbol switch. The removed strategy or draft stayed absent. For 28, a failed read allowed the main indicator to run once on the next price. The linked pane retained its Reload message. Retry shared one read, with zero new calculations for matching confirmed text. A different series ran once with its own inputs. Replay issued zero calculations before the first close. The first eligible requests ended at the closed bar’s exact end time.

**Combined run** · Carry [turn 78 checks](#turn-78-checks), earlier filters and the U185 replay-source guard forward. Use the mocked engine and the display request guard in both flag states. Delay strategy and editor replies across Return on the same and a different series. Reverse the response order. Exercise a busy retry, a failed replacement, a second Update, Undo, removal, a lost grant, a changed reader, interrupted candles and layout save and reload. Check the chart, Strategy Tester, settings and editor against the saved definition.

For 26 and 27, remove and re-add the same script before, across and after a switch. Include the same item object, a replaced strategy, an unsaved editor copy, a linked pane and a late reply. For 28, fail or empty the detail read before and after Return. Check the next tick, a closed market, a different pane series, a second notification, a reconnect and a retry after the first retry fails. Verify one fresh lookup and no unverified linked result. In replay, add another strategy before the first close and verify the winning text, Undo and every request boundary. Confirm zero display writes and zero future results.

**Blocked** · The integrator owns the combined checks. No combined result or owner approval is recorded for this candidate. No build, browser or visual run was started here. The last reported chart page size was 21,492 bytes before the recovery menu against 28 kB. No SCSS changed this turn. HEAP’s previous +617,716 bytes over 20 minutes leaves the 30-minute run with no monotonic growth and subscriptions back at baseline outstanding. The [acceptance bars](../CHARTING_IMPLEMENTATION_PLAN.md#66-acceptance-targets-exits) still require zero future marks, disallowed non-GET requests, exposure grabs, tickets, required overlaps, clipped selections, serious or critical axe findings and visual differences. History recovery and external counts must be 100%, price, UTC and Pine hashes unchanged, and p95 frame, placement and inspector times ≤20/3/100 ms. The operator reviews and ships.

## Turn 78 · current candidate `56e18cd0`

**Done** · Nine code commits through `56e18cd0380856044bb285e6b3900d635198feaf` on `origin/wip/feat/chart-readability`. C25 and C39 now recover saved Pine scripts across Focus, Undo, permission changes, a second notification, independent pane inputs and interrupted calculations. C24 coverage includes a rewind while a newer save is pending. After a successful strategy replacement or editor Update, the user’s chosen definition and inputs stay in the chart layout. A confirmed result can return to a linked pane without a price tick. These changes use `chart-readability`. Flag defaults, live order paths, global styles, workspace format, prices, UTC and Pine calculation rules are unchanged.

**Operator review** · The [turn 77 review](OPERATOR.md#review-of-turn-77-27-december-2026) arrived during this turn. The operator closed 21 and 22 and accepted the eight turn 77 code commits as a set with turn 76 from `24fd0fd8` onward for the release after next. That set requires 23 (`1e028dfd`) and 24 (`66d24f74`). Item 25 (`0c6d0a34`) may follow separately. Turn 78 awaits review. The combined release list remains closed at `31f863cf`.

| Increment | Code SHA | Targeted checks |
| --- | --- | --- |
| [Recover the newest save after Focus Return](READY-C25-C39-focus-first-render.md) | `64b9b9bbe559cf893c824fd5246c575932494362` | 1223/1223 in 3 files |
| [Reuse only the current lookup on strategy Undo](READY-C25-C39-undo-current-read.md) | `51e1e42c4f122bdaee7b429969e75e9c7d626885` | 1247/1247 in 5 files |
| [Keep the saved revision when linked inputs diverge](READY-C25-C39-focus-independent-inputs.md) | `a7b2d97e768c09747c6b2f5d677a538db42e4633` | 1280/1280 in 4 files |
| [Use the pending save after a replay rewind or series change](READY-C25-C39-pending-save-replay.md) | `3d25a0d85b2240ee5ce83fd442e863f1962c32cd` | 1291/1291 in 3 files |
| [23 · Retain the replacement in the chart and layout](READY-C25-C39-focus-replacement.md) | `1e028dfde28d2577a58349e5a99bcc04d5dccdfd` | 1315/1315 in 5 files |
| [24 · Keep a result verified before the symbol switch](READY-C25-C39-focus-current-result.md) | `66d24f7462c67e83e659ff9af029d2511ec80041` | 1324/1324 in 4 files |
| [25 · Settle the linked pane without a tick](READY-C25-C39-focus-linked-confirmation.md) | `0c6d0a34916ee95f0994b70f8cdd77d11c8cfc39` | 1342/1342 in 4 files |
| [Recover a re-added main script after a new save](READY-C25-C39-focus-reattach.md) | `a79f4992e70b2c52659bf33850d7f28a64110e3a` | 1391/1391 in 4 files |
| [Use the current saved source for a returning replacement](READY-C25-C39-focus-replacement-save.md) | `56e18cd0380856044bb285e6b3900d635198feaf` | 1364/1364 in 5 files |

### Turn 78 reverse proof

- `64b9b9bb` · `takes the newest notification between Return and first render`. At `9c5a3436`, `chart-analysis-page.runs.spec.ts` failed 32/706 cases. The lookup could start during Return and a callback from the earlier recovery could supersede it or initiate a second request.
- `51e1e42c` · `keeps one current saved lookup for the strategy restored by Undo`. At `64b9b9bb`, `chart-analysis-page.runs.spec.ts` failed 6/717 cases. Undo could issue a second detail request or accept a late answer for a revision superseded while the strategy was off the chart.
- `a7b2d97e` · `uses the verified Focus revision if a matching pane changes inputs`, `does not hand a Focus read to a new attachment reusing the panel item`. At `51e1e42c`, `chart-analysis-page.runs.spec.ts` failed 6/728 cases. The pane requested the source again and its independent calculation waited. Four further failures out of 732 during development showed that reusing the item object after removal could transfer a lookup to the new attachment.
- `3d25a0d8` · `keeps saved revisions behind the restored replay head after Focus`, `reuses a later pending save when the`. At `a7b2d97e`, `chart-analysis-page.runs.spec.ts` failed 2/754 cases. Rewinding after Return ran the second revision twice before the third. Expanding to the main and layout paths reproduced 22/774 failures before the fix. The operator added `db7d696d` with review notes only during the checks.
- `1e028dfd` · `retains the chosen script and its layout after Focus`, `checks the held attachment and grant on Return`. At `3d25a0d8`, `chart-analysis-page.runs.spec.ts` failed 3/790 cases. A strategy replacement, an editor Update and two successive replacements all left the chart and its layout empty after switching symbols. The existing editor regression then caught a calculation started inside Return. Its assertion remains unchanged.
- `66d24f74` · `keeps the latest verified result captured before leaving the Focus series`. At `1e028dfd`, `chart-analysis-page.runs.spec.ts` failed 4/802 cases. Both a changed save and an echo on the original series were labelled as earlier versions and ran a second time. The tests drive the candle session’s capture callback before leaving that series.
- `0c6d0a34` · `settles a same-series Focus lookup in the linked`. At `66d24f74`, `chart-analysis-page.runs.spec.ts` failed 10/820 cases. A strategy or indicator could remain paused in the linked pane without a new price after identical text, an early reply, a failed or empty read, or an echo with a hidden main script.
- `a79f4992` · `distinguishes a new main attachment during the Return render`. At `0c6d0a34`, `chart-analysis-page.runs.spec.ts` failed 3/827 cases. A push or reconnect could leave the re-added script paused because it still carried the original removal. Reusing the same item object also reproduced the fault.
- `56e18cd0` · `uses one current detail for a saved strategy replacing another in Focus`. At `a79f4992`, `chart-analysis-page.runs.spec.ts` failed 4/838 cases. Return requested the same saved text twice for pending and early replies, missed a save just after rendering or issued an extra request after a second notification. During development, 1/839 failed when candle access returned without a fresh lookup. The refresh requirement now survives the interruption.

### Turn 78 checks

**1,465/1,465 passed** across 7 distinct unit files at their latest tested revisions. Increment counts overlap. Each file ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 operator rule. Both app and spec `tsc --noEmit` passed before each code commit.

| Spec | Runner | Passed |
| --- | --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.editor.spec.ts` | Unit | 47 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | Unit | 447 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | Unit | 839 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.strategy.spec.ts` | Unit | 5 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-linked-charts.spec.ts` | Unit | 70 |
| `src/app/features/chart-analysis/scripts/script-settings.spec.ts` | Unit | 31 |
| `src/app/features/chart-analysis/workspace/workspace-state.spec.ts` | Unit | 26 |

**Measurements** · The chart-run spec grew from 674 to 839 cases. In the mocked cases Return started zero synchronous calculations. A matching linked pane shared the main result. Diverging inputs used one source read and separate calculations. A replay rewind during a newer lookup started zero extra runs of the older revision. Undo and a returning replacement reused the current lookup under the same grant. Re-adding the same id produced zero runs from the previous attachment’s late answer. A new notification triggered one fresh read and one calculation with the new inputs.

For 23, same-series and switched-series replacements, editor Updates, explicit removals and Undo kept chart and layout definitions aligned. For 24, a verified result captured on the original series required zero new calculations and no earlier-version notice. A changed grant required one fresh read. For 25, an unchanged answer released the existing result with zero price ticks and zero new calculations. Failed and empty reads displayed a retry in the linked pane.

**Combined run** · Carry [turn 77 checks](#turn-77-checks), earlier filters and the U185 replay-source guard forward. Use the mocked engine with the display request guard and both flag states. Push a newer save or reconnect before the first Return render, during Undo, during a candle outage and after a replay rewind. Include a pane that changes inputs, removal and re-addition, a viewer change and a permission interruption. Check one read per surviving revision, the first eligible replay close and zero future results.

For 23, replace a strategy, use editor Update, Undo or remove it, and reload the saved layout after Return. Check both a symbol switch and the original series. Deliver the replacement’s save before, during and immediately after Return. Check for the chosen text, inputs and display on the original candles and zero foreign results. For 24, let the save finish on the original candles before switching away. Compare the plot and report with the same result on Return, then revoke access or announce another save. For 25, withhold ticks and answer with identical text, an empty detail or a failure. Check the linked strategy, a hidden script, the retry action and restored permission. Verify no display action sent a non-GET.

**Blocked** · The integrator owns the combined checks. No combined result or completion approval is recorded for this candidate. No build, browser or visual run was started here. The chart page last measured 21,492 bytes before the recovery menu against 28 kB. No SCSS changed this turn. HEAP’s previous +617,716 bytes over 20 minutes leaves the 30-minute test with no monotonic growth and subscriptions back at baseline outstanding. The [acceptance bars](../CHARTING_IMPLEMENTATION_PLAN.md#66-acceptance-targets-exits) still require zero future marks, disallowed non-GET requests, exposure grabs, tickets, required overlaps, clipped selections, serious or critical axe findings and visual differences. History recovery and external counts must be 100%, price, UTC and Pine hashes unchanged, and p95 frame, placement and inspector times ≤20/3/100 ms. The operator reviews and ships.

## Turn 77 · current candidate `e7bb74f4`

**Done** · Eight code commits through `e7bb74f409be2dcc2b7cc9c37e1af6656a9e0187` on `origin/wip/feat/chart-readability`. C25 and C39 now keep Pine changes with the right reader and attachment through candle outages, layout suspension, Focus, Undo and the first accepted pair price. Ordinary saves keep the earlier result labelled on the main chart and in the Strategy Tester. Failed calculations retain the error and distinguish script corrections from connection retries. Permission pauses withhold the earlier result. All changes use `chart-readability`. No flag default, live order path, component style, workspace schema, price, UTC or Pine calculation rule changed.

**Operator review** · The [turn 76 review](OPERATOR.md#review-of-turn-76-27-december-2026) arrived during this turn. The operator accepted turn 76 for the release after next. Keep `24fd0fd8` and later commits together with fixes 21 and 20. Those fixes are `e439b584` and `678af465`, followed by 22 in `2cb32a2f`. Turn 77 awaits review. The combined release list remains closed at `31f863cf`.

| Increment | Code SHA | Targeted checks |
| --- | --- | --- |
| [Remember missed saves during candle outages](READY-C25-C39-saved-outage.md) | `aaa5e465135c7a9c36a14924d61fdfa1402c6d7e` | 1049/1049 in 3 files |
| [Keep strategy properties for the suspended chart session](READY-C25-C39-strategy-outage.md) | `d5552fde5a9c1fa9bb523a8a99f52de8c990779c` | 1094/1094 in 4 files |
| [Refresh the surviving linked pane after candle access returns](READY-C25-C39-linked-outage.md) | `30180719f607f7db1ae464ff8a702455fc9ed0f7` | 1129/1129 in 5 files |
| [Keep suspended Pine scripts with the original reader](READY-C25-C39-suspended-reader.md) | `23a77d0ec56088736dd35cfd758dffe885896857` | 1083/1083 in 3 files |
| [21 · Label the version before the last save](READY-C25-C39-earlier-version.md) | `e439b584c6b931e08f793ba659c7f6a2e2b8c5ed` | 1167/1167 in 5 files |
| [20 · Recover saved scripts after Focus or Undo](READY-C25-C39-return-saved.md) | `678af465ee1575a5fd46a9ec57a72fb2ff3a65a7` | 1219/1219 in 5 files |
| [22 · Recheck a save after the pair’s first accepted candle](READY-C25-C39-waiting-pair-save.md) | `2cb32a2f558e05d678b0b1fd4ede9424cd8a2433` | 1183/1183 in 3 files |
| [Keep a save that arrives just before candle suspension](READY-C25-C39-pre-suspension-save.md) | `e7bb74f409be2dcc2b7cc9c37e1af6656a9e0187` | 1191/1191 in 3 files |

### Turn 77 reverse proof

- `aaa5e465` · `remembers saved changes across a candle outage`. At `07bee0e1`, `chart-analysis-page.runs.spec.ts` failed 7/576 cases. A push or reconnect during an outage, or an interrupted lookup, could run the layout’s stale text. During development 14/447 route tests caught an unnecessary scan of pending rows without an outstanding read.
- `d5552fde` · `keeps session-only strategy properties and inputs through a candle outage`. At `aaa5e465`, `chart-analysis-page.runs.spec.ts` failed 10/590 cases. After candle recovery the Strategy Tester lost both initial capital and pyramiding overrides.
- `30180719` · `keeps a saved notification with the surviving pane during a candle outage`. At `d5552fde`, `chart-analysis-page.runs.spec.ts` failed 7/602 cases. A pane could calculate the original source before or instead of the new revision. The passing set adds a pending lookup with no main row.
- `23a77d0e` · `keeps the suspended definition with the reader that owns the Pine row`. At `30180719`, `chart-analysis-page.runs.spec.ts` failed 4/609 cases. A person or organisation change before suspension could expose a script name and run the previous reader’s source. A further test covers mixed ownership.
- `e439b584` · `labels the previous save on the main plot and Strategy Tester only`, `keeps the earlier version notice beside the report until the new result lands`. At `23a77d0e`, `chart-analysis-page.runs.spec.ts` failed 11/621 cases and `strategy-tester-panel.component.spec.ts` failed 1/23. The ordinary save removed main layers and the report had no earlier-version notice.
- `678af465` · `restores the latest saved script on Return from Focus`, `checks the held attachment and grant on Return`, `keeps a withheld result hidden on Return during a verified permission recovery`, `restores verified strategy text and settings on Undo`. At `e439b584`, `chart-analysis-page.runs.spec.ts` failed 19/642 cases. Return could lose a save or leave a cancelled calculation paused. Undo ran an old strategy, even for a different reader. Further tests caught 3/649 attachment and sharing failures, then 1/650 withheld result. During development `chart-analysis-page.route.spec.ts` caught 30/447 changed snapshot identities. Unchanged returns now reuse the original array.
- `2cb32a2f` · `waits for accepted pair candles and checks the newest announced revision`. At `678af465`, `chart-analysis-page.runs.spec.ts` failed 8/666 cases. For an existing chart and a first layout run, a push, reconnect, repeated push or failed lookup could calculate the previous verified revision when the candles arrived.
- `e7bb74f4` · `keeps only the original attachments when a save beats candle suspension`. At `2cb32a2f`, `chart-analysis-page.runs.spec.ts` failed 5/674 cases. The push, reconnect, late reply, refusal and replacement-pane cases could resume an older source or transfer a lookup to a different attachment.

### Turn 77 checks

**1,338/1,338 passed** across 11 distinct files at their latest tested revisions. Counts by increment overlap. Each file ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 operator rule. The component spec also used `--config vitest.components.config.mts`. App and spec `tsc --noEmit` passed before every code commit.

| Spec | Runner | Passed |
| --- | --- | ---: |
| `src/app/features/chart-analysis/compare/split-panels.spec.ts` | Unit | 5 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.editor.spec.ts` | Unit | 47 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | Unit | 447 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | Unit | 674 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.strategy.spec.ts` | Unit | 5 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-linked-charts.spec.ts` | Unit | 70 |
| `src/app/features/chart-analysis/scripts/script-run-state.spec.ts` | Unit | 6 |
| `src/app/features/chart-analysis/scripts/script-settings.spec.ts` | Unit | 31 |
| `src/app/features/chart-analysis/scripts/strategy-tester-panel.component.spec.ts` | jsdom component | 23 |
| `src/app/features/chart-analysis/workspace/chart-panels.spec.ts` | Unit | 4 |
| `src/app/features/chart-analysis/workspace/workspace-state.spec.ts` | Unit | 26 |

**Measurements** · The mocked outage tests kept the suspended strategy’s inputs, initial capital and pyramiding without new layout fields. Repeated notifications caused one fresh detail read on recovery. A replacement pane kept its own source. An ordinary save retained the earlier main result and report with a version notice. After a script error, a tick started zero old runs. Permission loss withheld both results. Across the four save stages, Return started zero synchronous runs and the follow-up calculated the verified text once on the original main series. A matching pane shared it. Undo restored the strategy’s own settings. For both a completed script and a first layout calculation, a newer save while waiting for a pair caused zero runs before accepted candles and one read and one run afterward. Removal and reader changes caused zero restarts.

**Combined run** · Carry [turn 76 checks](#turn-76-checks), earlier filters and the U185 replay-source guard forward. Use the mocked engine with the display request guard and check both flag states. Refuse candles during a saved revision and again during recovery. Deliver pushes, a reconnect and a late detail on both sides of suspension. Edit inputs and properties, change a pane’s series, remove and replace a pane, switch readers and retry. Confirm the latest permitted source and the saved inputs on every surviving attachment.

For 21, inspect both earlier-version notices and the failure beside the report. Exercise compilation, runtime and connection errors, a tick, permission loss and regrant. For 20, switch symbols in Focus and Return before the read answers, during calculation, after success and after failure. Include a shared pane and a pane with different inputs. Check that Return itself sends no non-GET, the later recovery runs only once per distinct calculation and the replay boundary is intact. Replace and Undo a strategy during and after a failed save, then repeat after a new push. For 22, delay the pair’s first joined price and send two saves before it arrives. Cover a first layout run, superseded candles, reader change and removal.

**Blocked** · The integrator owns combined checks. No combined result or completion approval is recorded for this candidate. The last reported chart page size was 21,492 bytes before the recovery menu against 28 kB. No SCSS changed this turn. HEAP’s previous +617,716 bytes over 20 minutes does not establish the required 30 minutes with no monotonic growth and subscriptions back at baseline. The [acceptance bars](../CHARTING_IMPLEMENTATION_PLAN.md#66-acceptance-targets-exits) still require zero future marks, disallowed non-GET requests, exposure grabs, tickets, required overlaps, clipped selections, serious or critical axe findings and visual differences. History recovery and external counts must be 100%, price, UTC and Pine hashes unchanged, and p95 frame, placement and inspector times ≤20/3/100 ms. The operator reviews and ships.

## Turn 76 · current candidate `47d86134`

**Done** · Seven commits through `47d8613439e253f84bf9798c20c900c2a316d57d` on `origin/wip/feat/chart-readability`. Main and restored Pine scripts now follow the selected candle style and replay boundary during their first verified calculation. Input changes, strategy properties and quiet refreshes no longer bring back superseded text. Linked panes wait for a matching live result and keep the latest saved revision if they need their own calculation. The changes use `chart-readability`. Flag defaults, component styles, price and time data, Pine calculation rules and order paths are unchanged.

**Operator review** · The [turn 75 review](OPERATOR.md#review-of-turn-75-27-december-2026) arrived after the first two commits. Item 19 took priority before the remaining replay work. The operator closed 17 and 18 and accepted all seven turn 75 commits. Ship `cc795f0b`, `41642f78`, `bd092b21`, `e46a2dd4`, `6282a5e8` and `ca14cb9e` only with those turn 75 commits in branch order. No review hold remains through `29891d98`. Turn 76 awaits review.

| Increment | Code SHA | Targeted checks |
| --- | --- | --- |
| [Recalculate verified text on the selected candle style](READY-C25-C39-verified-basis.md) | `bd4f7f444b60ab527d92cfe21806286474a99d4f` | 984/984 in 3 files |
| [Respect the replay boundary during saved-script recovery](READY-C25-C39-verified-replay.md) | `9c8a824127b9e734c1ec2012e73d207f88b3204d` | 1006/1006 in 3 files |
| [19 · Keep the newest saved text through restarts](READY-C25-C39-verified-restarts.md) | `24fd0fd8e849e2d787ca0b4b2504dc0b8c70a337` | 1108/1108 in 5 files |
| [Recheck a saved calculation when the response arrives](READY-C25-C39-verified-responses.md) | `3b521dd0a9b95d7c1106ff29247861d107552783` | 1046/1046 in 3 files |
| [Share the first matching live calculation on replay exit](READY-C25-C39-verified-replay-exit.md) | `76913a6e69dc7f5af1b63ccbc54a6dd423298c32` | 1066/1066 in 4 files |
| [Carry strategy properties through saved-script recovery](READY-C25-C39-verified-strategy-properties.md) | `5fdc4f1cb5d688b9db28bf55b5392c697eefbaa7` | 1149/1149 in 5 files |
| [Keep the latest saved text when a linked pane stops sharing](READY-C25-C39-verified-independent-pane.md) | `47d8613439e253f84bf9798c20c900c2a316d57d` | 1082/1082 in 4 files |

### Turn 76 reverse proof

- `bd4f7f44` · At `29891d98`, `chart-analysis-page.runs.spec.ts` failed 8/467 cases. A standard-candle calculation stayed attached after a change to Heikin-Ashi. The displayed row could still describe the chart before the switch, and the pending layout had no completed row.
- `9c8a8241` · At `bd4f7f44`, `chart-analysis-page.runs.spec.ts` failed 18/487 cases. A live request could survive replay entry or a wait for matching candles, and a replay request could survive rewind or exit. Two additional forward-playback tests measure actual calculations with a simulated clock.
- `24fd0fd8` · At `9c8a8241`, `chart-analysis-page.runs.spec.ts` failed 15/508 cases. Settings, series and style changes could restart the old source. A quiet tick could clear the failure. Another 3/511 failed during development when a pane already shared the older result. The same spec then failed 2/513 because the warm session still resynced old text during and after a failed calculation.
- `3b521dd0` · At `24fd0fd8`, `chart-analysis-page.runs.spec.ts` failed 10/529 cases when the first reply beat the page effects. The obsolete result released the pause on both main and layout rows.
- `76913a6e` · At `3b521dd0`, `chart-analysis-page.runs.spec.ts` failed 4/545 cases. The pane made a second detail request when recovery landed during replay and the main chart was about to return to live.
- `5fdc4f1c` · At `76913a6e`, `chart-analysis-page.runs.spec.ts` failed 8/553 cases. Changing strategy properties detached the saved-source check and could restart older text. An additional 1/554 failed during development when the first read returned identical text and a later save arrived after the edited result.
- `47d86134` · At `5fdc4f1c`, `chart-analysis-page.runs.spec.ts` failed 7/561 cases. After a second or third save, a newly independent pane could calculate the first version.

### Turn 76 checks

**1,160/1,160 passed** across six distinct unit files at their latest tested revisions. Counts by increment overlap. Each file ran alone under the 23:58 operator rule with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. App and spec `tsc --noEmit` checks passed before each code commit.

| Spec | Runner | Passed |
| --- | --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.editor.spec.ts` | Unit | 47 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | Unit | 447 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | Unit | 561 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-linked-charts.spec.ts` | Unit | 70 |
| `src/app/features/chart-analysis/scripts/script-settings.spec.ts` | Unit | 31 |
| `src/app/features/chart-analysis/workspace/chart-panels.spec.ts` | Unit | 4 |

**Measurements** · In the mocked cases, switching style and returning used one source read. No run started before the first eligible replay close. Two forward steps during a slow request produced one catch-up to the latest close. Late incompatible replies released zero paused rows. Matching panes used one saved detail read across replay entry and exit. No quiet run of stale text or warm-session refresh followed a failed saved calculation. Strategy property edits retained the verified text and current inputs. After a second or third revision, all seven independent-pane cases used the latest applicable source.

**Combined run** · Carry [turn 75 checks](#turn-75-checks) and all earlier filters forward, including the U185 replay-source guard. Use the mocked engine and display request guard. Start the first verified run on both a main chart and a restored layout. Switch standard → Heikin-Ashi → standard. Enter replay before a close, step, rewind and exit with responses arriving on both sides of each change. Verify the last eligible close and absence of future results on every pane. For item 19, change inputs, strategy properties, symbol, interval and candle style during a save. Fail a calculation, tick and resync. Check the error, source, inputs, plots and logs before and after retry. Exercise a later save, removal, a new reader and a deliberate editor Update. Break sharing during calculation and confirm the independent pane uses the latest source. Include flag-off coverage.

**Outstanding** · The integrator owns the combined build, browser, request, accessibility, visual and performance checks. The operator reviews and ships. There is no completion approval yet.

## Turn 75 · current candidate `31f863cf`

**Done** · Seven code commits through `31f863cf876a4e7efa6a693ec828cf5b52af168d` on `origin/wip/feat/chart-readability`. Saved-script recovery now waits for a successful calculation before releasing paused plots and logs. Matching panes share the recovered result, including the first run of a restored layout. The [turn 74 operator review](OPERATOR.md#review-of-turn-74-27-december-2026) arrived during series-switch testing. Items 17 and 18 were implemented in order, then the series-switch work resumed. These changes use `chart-readability`. Flag defaults, styles, pricing, timestamps, Pine calculation rules and live order paths are unchanged.

**Review and release dependencies** · The operator closed items 13–16 and accepted `6d606f0e`, `c08f01ec`, `1eea0dc1` and `0135839a`. The hold ends on `c64a50c5`, `72fcc499`, `3bf678a7`, `ea07006d`, `e08575b5` and the pair `10b175fe` with `b1ba3bc3`. Keep `29947306` with `eae20607`. Hold `cc795f0b`, `41642f78`, `bd092b21`, `e46a2dd4`, `6282a5e8` and `ca14cb9e` for review of turn 75 recovery. Items 17 and 18 add no further release hold. All seven changes below await review.

| Increment | Code SHA | Targeted checks |
| --- | --- | --- |
| [Keep saved rows paused through calculation](READY-C25-C39-retry-calculation.md) | `54b16819d40a3e75b4461b5f61a6a64eede0b8b6` | 949/949 in 4 files |
| [Withhold unverified main plots and logs](READY-C25-C39-paused-plots.md) | `5e6f750d77b3311a4c524e9e1a2e3731fe144c01` | 956/956 in 4 files |
| [Follow the main calculation across a later saved revision](READY-C25-C39-shared-save-order.md) | `da149c720a351ae8112d043d75b5ce50ac05c16e` | 474/474 in 3 files |
| [Wait for the matching first layout result](READY-C25-C39-shared-pending-layout.md) | `c4110b395902a67c0910691818edade02d21bff5` | 930/930 in 4 files |
| [17 · Follow successive saved revisions without reviving removed rows](READY-C25-C39-successive-saves.md) | `84ec9883be61d0d2af5de4ca812f3c6b1c7616fa` | 574/574 in 5 files |
| [18 · Keep sharing, default input and deletion outcomes with the viewer](READY-C25-C39-write-outcomes.md) | `45f8184ce4f4bc1f201c1b0f692bd562e110e3d4` | 736/736 in 4 files |
| [Retarget a verified Pine calculation after a series switch](READY-C25-C39-verified-series.md) | `31f863cf876a4e7efa6a693ec828cf5b52af168d` | 966/966 in 3 files |

### Turn 75 reverse proof

- `54b16819` · At `f4f75db9`, `chart-analysis-page.runs.spec.ts` failed 16/385 cases. The first failed calculation lost the pause, allowed scheduling the old row and could ignore Reload or a return to the original saved text.
- `5e6f750d` · At `54b16819`, six of seven new cases failed in `chart-analysis-page.runs.spec.ts`. The chart could display an old result or logs after denial, regrant, read failure or reader change. A queued quiet run could execute stale text. The same run also identified the separate linked-pane race covered in the next increment.
- `da149c72` · At `5e6f750d`, `chart-analysis-page.runs.spec.ts` failed 2/400 cases. A push just before the first result landed repeated the old calculation. One just after landing duplicated the new calculation.
- `c4110b39` · At `da149c72`, `chart-analysis-page.runs.spec.ts` failed 9/409 cases. The matching pane started its own detail read before the layout had a result. That made two requests when the pair needed one.
- `84ec9883` · At `c4110b39`, `chart-analysis-page.runs.spec.ts` failed 6/427 cases with the original viewer retained across calculations. The lost third revision, repeated echo, missed revert, two input changes and re-addition are covered. Both orders of the responses now keep the newest applicable revision.
- `45f8184c` · At `84ec9883`, `chart-script.service.spec.ts` failed 15/134, `script-settings.spec.ts` failed 2/31 and `chart-analysis-page.runs.spec.ts` failed 4/433. Sent writes lost their true outcomes, Settings lost feedback and the page could apply a late deletion to a different viewer.
- `31f863cf` · At `c4110b39`, `chart-analysis-page.runs.spec.ts` failed 8/423 cases before the series change. The old request survived a switch on both main and layout rows. A further immediate-result check failed 1/425 during development because the older row ran again after synchronous success.

### Turn 75 checks

**1,346/1,346 passed** in nine distinct files at their latest tested revisions. Counts per increment overlap. Eight unit files passed 1,208 cases and the jsdom component file passed 138. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the operator’s 23:58 rule. The component file also used `--config vitest.components.config.mts`. Both app and spec `tsc --noEmit` checks passed before each code commit.

| Spec | Runner | Passed |
| --- | --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.editor.spec.ts` | Unit | 47 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | Unit | 447 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | Unit | 449 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-linked-charts.spec.ts` | Unit | 70 |
| `src/app/features/chart-analysis/scripts/chart-script.service.spec.ts` | Unit | 134 |
| `src/app/features/chart-analysis/scripts/script-editor-panel.component.spec.ts` | jsdom component | 138 |
| `src/app/features/chart-analysis/scripts/script-settings.spec.ts` | Unit | 31 |
| `src/app/features/chart-analysis/workspace/chart-panels.spec.ts` | Unit | 4 |
| `src/app/features/chart-analysis/workspace/workspace-state.spec.ts` | Unit | 26 |

**Measurements** · In mocked tests, a failed calculation allowed zero quiet runs of the old source. One accepted retry produced one fresh calculation. Matching main and linked layout rows used one detail read and one calculation. Changing the linked series or inputs allowed one independent run. Successive revisions ran the newest text once in both reply orders. Removed and re-added rows accepted zero late updates. Losing operator access during the default-input read sent zero writes. Losing it during the conflict read sent zero retries. The original viewer received the real success or refusal from each sent action. Symbol and interval switches reused the verified source without another detail read.

**Combined run** · Carry [turn 74 checks](#turn-74-checks) and prior filters forward, including the U185 replay-source guard. Use only the mocked engine with the display request guard. Fail the first calculation after a grant, then Reload and push a later saved version. Check plots, inputs, logs and linked rows before and after the result. Switch symbols and intervals during calculation and return to the first symbol. Exercise both orders of consecutive saves, changing inputs and removing and re-adding a script during a read. For sharing, defaults and deletion, revoke operator access before and after each write, between conflict attempts and while changing viewer or organisation. Verify the list, feedback, revisions and exact request counts. Include flag-off behavior.

**Outstanding** · The integrator owns combined build, browser, visual, accessibility and performance evidence. No new measurements of those gates here. The operator owns review and shipping.

## Turn 74 · current candidate `ca14cb9e`

**Done** · Eight changes through `ca14cb9eded7414219d754ae5526036d799e440e` on `origin/wip/feat/chart-readability`. The first three cover saved-script notifications during recovery, the first pending layout calculation and immediate removal of denied linked results. The next four address [operator items 13–16](OPERATOR.md#review-of-turn-73-27-december-2026) in order. The last change prevents a linked pane from displaying a pre-grant main result. All use `chart-readability`. No flag defaults, styles, price or time calculations, Pine calculations, order quotes, tickets, ladders or order lines changed.

**Release dependencies** · The operator closed items 8 and 12 and marked 9–11 partial. Keep `29947306` with `eae20607`. Hold `c64a50c5`, `72fcc499`, `3bf678a7`, `ea07006d`, `e08575b5` and the pair `10b175fe` with `b1ba3bc3` for review of items 13–15. Hold `cc795f0b` and `41642f78` for item 16. The eight changes below await operator review.

| Increment | Code SHA | Targeted checks |
| --- | --- | --- |
| [Supersede saved-script reads during permission recovery](READY-C25-C39-resume-push.md) | `bd092b2167ba42013c654b51e997df439630f59a` | 947/947 in 4 files |
| [Refresh the first saved layout calculation](READY-C25-C39-pending-source.md) | `e46a2dd4680e518df35ba6e0b1f55177388bbd72` | 856/856 in 3 files |
| [Remove denied scripts from linked views immediately](READY-C25-C39-linked-denial.md) | `6d606f0ec67da4e9f64e6d01abfb888709f63a7f` | 866/866 in 4 files |
| [13 · Preserve the revision behind the edited text](READY-C25-C39-draft-base.md) | `c08f01ec634335263d57b6b79206e00cf5d6c025` | 293/293 in 4 files |
| [14 · Preserve the outcome of a sent Save](READY-C25-C39-save-outcome.md) | `1eea0dc160e3ebe26f0d00be96ed0422bd5fdeef` | 635/635 in 4 files |
| [15 · Resolve interrupted Saves and offer a shared copy](READY-C25-C39-save-lookup.md) | `0135839a43c5a5553d0476a78acf234b3cc08e98` | 256/256 in 3 files |
| [16 · Retry failed reads after Reload or candle recovery](READY-C25-C39-retry-saved-read.md) | `6282a5e87ece81002b5d7bc8c6ec0ed57b6a26b0` | 989/989 in 4 files |
| [Share a linked result only after the new grant is verified](READY-C25-C39-linked-fresh-result.md) | `ca14cb9eded7414219d754ae5526036d799e440e` | 890/890 in 4 files |

### Turn 74 reverse proof

- `bd092b21` · At `ec8fc6f0`, 32/334 checks failed in `chart-analysis-page.runs.spec.ts`. Notifications during recovery missed pending rows or left the earlier detail read active. Additional cases cover one pane finishing first, refusal and reconnect, and removing just one pane.
- `e46a2dd4` · At `bd092b21`, 8/347 checks failed in `chart-analysis-page.runs.spec.ts`. A push or reconnect after the detail response and before the first layout result could leave the old calculation on the chart.
- `6d606f0e` · At `e46a2dd4`, 5/69 checks failed in `chart-linked-charts.spec.ts`. Denied saved scripts, strategies and editor copies exposed private state. A shared main result could still be drawn after the linked request stopped.
- `c08f01ec` · At `6d606f0e`, 8/120 checks failed in `script-editor-panel.component.spec.ts`, including a failed or late list and restored bases. A further visibility change case failed in the 121-case file. The two existing return-to-session cases still require the same single version update and now assert zero writes before explicit confirmation.
- `1eea0dc1` · At `c08f01ec`, `chart-script.service.spec.ts` failed 8/111, `script-editor-panel.component.spec.ts` failed 1/129 and `chart-analysis-page.runs.spec.ts` failed 1/348. Save lost the original response or started follow-up reads after operator access changed.
- `0135839a` · At `1eea0dc1`, 7/138 checks failed in `script-editor-panel.component.spec.ts`. The original Save was silent after a switch or had no way to copy a shared script. The cases cover successful, refused and missing lookups and the copy decision.
- `6282a5e8` · At `0135839a`, `chart-analysis-page.runs.spec.ts` failed 14/362 and `chart-analysis-page.route.spec.ts` failed 1/447. Reload accepted candles but made just one total detail read instead of two. A failed read while candles were unavailable also left a completed subscription in the active map.
- `ca14cb9e` · At `6282a5e8`, 7/369 checks failed in `chart-analysis-page.runs.spec.ts`. The linked view exposed pre-grant data and could recalculate the same script twice. A further test failed 1/70 in `chart-linked-charts.spec.ts` before isolating the two panes’ pauses.

### Turn 74 checks

**1,219/1,219 passed** across nine distinct files at their latest tested revisions. The increment counts overlap. Seven unit files passed 1,074 cases and two jsdom component files passed 145. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the operator’s 23:58 rule. The two component files also used `--config vitest.components.config.mts`. Both app and spec `tsc --noEmit` passed before each code commit.

| Spec | Runner | Passed |
| --- | --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.editor.spec.ts` | Unit | 47 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | Unit | 447 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | Unit | 369 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-linked-charts.spec.ts` | Unit | 70 |
| `src/app/features/chart-analysis/scripts/chart-script.service.spec.ts` | Unit | 111 |
| `src/app/features/chart-analysis/scripts/script-editor-panel.component.spec.ts` | jsdom component | 138 |
| `src/app/features/chart-analysis/workspace/chart-panels.spec.ts` | Unit | 4 |
| `src/app/features/chart-analysis/workspace/workspace-state.spec.ts` | Unit | 26 |
| `src/app/features/scripting/shared/script-choice-dialog.component.spec.ts` | jsdom component | 7 |

**Measurements** · In the mocked tests, interrupted Save lookups produced one notice and zero writes. Declining a copy produced zero creates. A successful first Save followed by operator regrant kept its id and revision for the next version. Restored drafts with a missing base and different text made zero writes before comparison. After one failed detail read, a successful Reload made one additional read and one calculation using the new source. Unrelated updates caused zero retries. Matching linked panes showed zero old layers and shared one fresh calculation. Different inputs produced two independent calculations.

**Combined run** · Retain [turn 73 checks](#turn-73-checks) and earlier filters, including the U185 replay-source guard. Use the mocked engine and strict display request guard. Check old inline text and draft bases with a late or failed list, switch scripts during Save and change viewer and operator grants independently. Verify the returned id, revision, draft, copy decision and notice count. Interrupt a saved-script read with a newer push or reconnect, a candle outage and a failed read followed by Reload. Include matching and different linked inputs, two panes from the same catalogue entry, removal, reader changes, replay and flag-off behavior. Check the pause message and the first frame after revocation and regrant.

**Outstanding** · The integrator owns the combined build, browser and visual checks and performance evidence. No new measurements for those gates in this turn. Keep the release holds above pending operator review.

## Turn 73 · current candidate `41642f78`

**Done** · Ten code commits through `41642f788db6fa771dc154e69d0363adae582ffa` on `origin/wip/feat/chart-readability`. The first three cover the held Update, series switches and automatic reruns from turn 72’s Next. The next five address [operator items 8–12](OPERATOR.md#review-of-turn-72-27-december-2026) in order. The last two cover replay and overlapping candle and viewer outages. All changes use `chart-readability`. No flag defaults, global or component styles, price or time calculations, Pine calculations, order quotes, tickets, ladders or order lines changed.

**Review and release dependencies** · The operator accepted turn 72 by reading and closed items 1–4 and 6. Items 5 and 7 were partial. Keep `3bf678a7`, `ea07006d` and `e08575b5` held for review of items 8–10. Keep `10b175fe` with `b1ba3bc3` under the same hold. Pair `29947306` with `eae20607` to preserve exact symbol matching with the flag off. The ten changes below await review.

| Increment | Code SHA | Targeted checks |
| --- | --- | --- |
| [Keep an Update through candle and Pine permission loss](READY-C25-C39-held-update.md) | `5ea5c64c286f7b9a4628f1c429f9340321ba2d2a` | 817/817 in 5 files |
| [Keep pending Pine updates on the selected series](READY-C25-C39-series-update.md) | `29947306ea97fec0b98b1790190e39144ea0af29` | 772/772 in 4 files |
| [Recheck Pine ownership on automatic reruns](READY-C25-C39-automatic-reruns.md) | `eae2060727cbf55d2fa9c33f6683cb98d807fbb9` | 819/819 in 4 files |
| [8 · Keep the saved id on assistant runs and delayed saves](READY-C25-C39-assistant-save.md) | `f73c9e8ef50eafc3e8873b21d983a0574eb10047` | 526/526 in 5 files |
| [9 · Compare older chart copies with the saved version](READY-C25-C39-copy-revision.md) | `c64a50c536d31fe20a72134ed68e8fbb9b0cf509` | 534/534 in 5 files |
| [10 · Resolve a known script before Save](READY-C25-C39-known-script-save.md) | `72fcc499cf5f1c346263a5007d21290eda87caba` | 522/522 in 4 files |
| [11 · Read the current saved source before resuming Pine](READY-C25-C39-resume-source.md) | `cc795f0bcefd443252352759066107b0d8b49508` | 934/934 in 5 files |
| [12 · Report late conflict and restore outcomes](READY-C25-C39-late-pine-answers.md) | `2c23ca54bc8defaabd527835fe32fc276888ff5a` | 215/215 in 3 files |
| [Protect deferred Pine runs at the first replay close](READY-C24-C25-C39-replay-reader.md) | `5db54c32bb40e46035e091c375bbe7879246de64` | 751/751 in 3 files |
| [Refresh saved scripts across candle and viewer outages](READY-C25-C39-overlapping-grants.md) | `41642f788db6fa771dc154e69d0363adae582ffa` | 774/774 in 3 files |

### Turn 73 reverse proof

- `5ea5c64c` · At `f1fbe5a9`, `chart-analysis-page.runs.spec.ts` failed 10/236. Missing grants dropped a held Update, an interrupted request resumed without its replacement target, and removing the original could leave its edit running. Two more cases cover removal by the edit key and a rejected copy whose original needs `strategies.read`. The first changes also failed 18/446 route cases, then 5/446. The engine now returns its pending rows at suspension, and ordinary restores retain their three-argument call. All existing route assertions pass unchanged.
- `29947306` · At `5ea5c64c`, `chart-analysis-page.runs.spec.ts` failed 9/251. The old path could run a different reader’s script, lose an edit’s replacement target, send a duplicate on regrant or leave an edit stalled. Four additional synthetic cases check the first accepted join, a different reader, a superseded read and refusal.
- `eae20607` · At `29947306`, `chart-analysis-page.runs.spec.ts` failed 4/260 on the history timer and 5/261 with the additional flag-off case. A reader or permission change 599 ms into the 600 ms delay could send the old source, produce an error or race recovery. The final cases also exercise style changes for the same and different readers, with the grant missing and with readability off.
- `f73c9e8e` · At `eae20607`, `chart-analysis-page.runs.spec.ts` failed 6/272 and `script-editor-panel.component.spec.ts` failed 3/89. A further case failed 1/90 when the original copy reopened before the reply. The passing cases preserve the saved id after typing, on the next version and after a reload.
- `c64a50c5` · At `f73c9e8e`, `script-editor-panel.component.spec.ts` failed 5/95, `workspace-state.spec.ts` failed 1/26, `chart-analysis-page.editor.spec.ts` failed 1/47 and `chart-analysis-page.runs.spec.ts` failed 1/273. Cases cover a late library, tester round trip, reload, newer saved text, explicit comparison and equal text.
- `72fcc499` · At `c64a50c5`, `script-editor-panel.component.spec.ts` failed 9/104, `chart-script.service.spec.ts` failed 1/94 and `chart-analysis-page.runs.spec.ts` failed 2/277. The first change exposed a deleted-script fixture in 1/104. The create assertion now runs after explicit confirmation. Waiting, failed list, session gap and viewer recovery cases create zero duplicates.
- `cc795f0b` · At `72fcc499`, `chart-analysis-page.runs.spec.ts` failed 7/284 before the page effect was extracted for the tests and `chart-linked-charts.spec.ts` failed 1/63. The passing effect cases cover an ignored push, opening a layout without access, a late reply after removal, another reader, another revocation and a failed read. There is one resumed run with the current saved source and zero detail lookups for editor copies.
- `2c23ca54` · At `cc795f0b`, `script-editor-panel.component.spec.ts` failed 3/109 and `chart-script.service.spec.ts` failed 4/99. One service failure was an invalid test identity, corrected to `u15`. The other three cases lost the actual result or reported the wrong reason. The passing tests show one Save and one already-started comparison read, no further request, and one restore with no extra history request after operator loss.
- `5db54c32` · At `2c23ca54`, `chart-analysis-page.runs.spec.ts` failed 8/294. At both the first close and exit the page could run across a person or organisation change, raise a permission error or run before a fresh saved source arrived. The passing cases include the original reader with and without a grant gap, ten seconds of simulated time and the exact replay cutoff.
- `41642f78` · At `5db54c32`, `chart-analysis-page.runs.spec.ts` failed 5/301. The chart used the older layout text after the viewer returned ahead of candles. A further case failed 1/302 when candles returned before a denied Update and the Update was rejected. The passing cases include a canceled read, each order of access loss, a different reader, retained settings and the editor draft.

### Turn 73 checks

**1,110/1,110 passed** across nine distinct files at their latest tested revisions. The increment totals overlap. Seven unit files passed 994 cases and two jsdom component files passed 116. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. The two component files used `--config vitest.components.config.mts`. App and spec `tsc --noEmit` passed before every code commit.

| Spec | Runner | Passed |
| --- | --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.editor.spec.ts` | Unit | 47 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | Unit | 446 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | Unit | 302 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-linked-charts.spec.ts` | Unit | 63 |
| `src/app/features/chart-analysis/replay/replay-script-sessions.spec.ts` | Unit | 11 |
| `src/app/features/chart-analysis/scripts/chart-script.service.spec.ts` | Unit | 99 |
| `src/app/features/chart-analysis/scripts/script-editor-panel.component.spec.ts` | jsdom component | 109 |
| `src/app/features/chart-analysis/workspace/workspace-state.spec.ts` | Unit | 26 |
| `src/app/features/scripting/shared/script-choice-dialog.component.spec.ts` | jsdom component | 7 |

**Measurements** · In the mocked tests, known-script Saves produced zero duplicate creates. A stale revision prompted comparison and an unknown base with different text required comparison before writing. A conflict lookup already in flight produced zero additional requests after switching. A sent restore returned its real result to the continuing viewer without another history read. The first eligible replay close or exit produced one run for the original reader and zero for another person or organisation. Access recovery used the latest saved source and the original inputs and display settings. Editor copies made zero recovery detail requests.

**In progress** · The console integrator owns the combined build, mocked browser journeys, request guard, keyboard and axe checks, Linux comparisons and performance measurements. This turn used only isolated tests and no-emit TypeScript checks under the operator’s 23:58 rule.

**Blocked** · No combined results for this candidate or operator completion approval yet. The last reported page size was 21,492 bytes before the recovery menu, against the 28 kB component budget. HEAP previously measured +617,716 bytes over 20 minutes. The required 30-minute run with subscriptions back at baseline and no monotonic growth remains unverified here. Keep all [acceptance targets](../CHARTING_IMPLEMENTATION_PLAN.md#66-acceptance-targets-exits), including zero future marks, disallowed non-GETs, exposure grabs, tickets, required overlaps, clipped selections, serious or critical axe findings and visual differences. Require 100% history recovery and external counts, unchanged price, UTC and Pine hashes, and p95 frame, placement and inspector times ≤20/3/100 ms.

**Combined run** · Keep [turn 72 checks](#turn-72-checks) and earlier filters, including the U185 replay-source guard. Exercise assistant edits, Save during Add and Update, switching scripts or opening Tester while Save is outstanding, and a hard reload. Delay or refuse the library and detail reads. Compare an older chart copy after a newer save on another device. Change the viewer and operator grants independently while a conflict, restore, replay close, candle reload or linked read is pending. Test removal and rapid symbol and interval changes. Check requests, saved ids and revisions, local drafts, Pine inputs, displayed source, replay cutoff, editor notices and flag-off behavior. Use the mocked engine and retain the strict display network guard.

## Turn 72 · current candidate `6146dff0`

**Done** · Eight commits through `6146dff05b32f78f3860a0e75a351f079b57a80e` on `origin/wip/feat/chart-readability`. The first seven address the [14:35 and 14:47 reviews](OPERATOR.md) in order. A follow-up covers a layout that first opens without the grant for a saved script, editor copy or strategy. Changes use `chart-readability`. No changes to flag defaults, styles, price or UTC calculations, Pine output calculations, live quotes or order paths.

**Release dependencies** · The operator accepted turns 70 and 71 by reading. Keep `b1ba3bc3` with `10b175fe` and subsequent release candidates. Include `e08575b5` before shipping `3bf678a7` or `ea07006d`. The new commits await review. The combined gate is still pending.

| Increment | Code SHA | Targeted checks |
| --- | --- | --- |
| [Separate Pine read and write permissions](READY-C25-C39-pine-permissions.md) | `b1ba3bc3b1d214b27cbc3bc12eb7182015c225a1` | 891/891 in 7 files |
| [Keep confirmed drawings ahead of older lists](READY-C13-confirmed-drawings.md) | `156be3b93f419eecd27aa8ff5fcf135b3be92dbf` | 113/113 in 3 files |
| [Recover interrupted drawing reads and watchlist saves](READY-C12-C13-session-recovery.md) | `4ffb41e12f2dfa57b730ec8f54694a8f9421663f` | 161/161 in 4 files |
| [Pause affected Pine scripts on grant loss](READY-C25-C39-pine-pause.md) | `962870138d0edde2f03a1f1c8cbd660ea64e0f02` | 872/872 in 6 files |
| [Carry the saved script id through chart updates and reload](READY-C25-C39-editor-saved-id.md) | `e08575b5498c5d5738c3764e9d971b58d542daae` | 627/627 in 7 files |
| [Report a confirmed Pine restore when History changes](READY-C25-C39-confirmed-restore.md) | `c81f262a563d571badee36b49f730744aee6223b` | 178/178 in 3 files |
| [Report a refused Save after switching Pine scripts](READY-C25-C39-save-refusal.md) | `6032a64747bc0f837e23bd86eda6f13139f28d8d` | 185/185 in 3 files |
| [Pause a layout script when its first run lacks permission](READY-C25-C39-layout-permission.md) | `6146dff05b32f78f3860a0e75a351f079b57a80e` | 743/743 in 4 files |

### Turn 72 reverse proof

- `b1ba3bc3` · At `5d8bb1b7` the revised permission fixtures and new checks failed 23/91 in `chart-script.service.spec.ts`, 3/212 in `chart-analysis-page.runs.spec.ts`, 1/44 in `chart-analysis-page.editor.spec.ts`, 1/29 in `script-settings.spec.ts` and 1/65 in `script-editor-panel.component.spec.ts`. A further test failed 1/66 when the strategy draft was offered to a personal scratch editor. The final viewer checks recorded zero write subscriptions, including delayed subscriptions and loss of the operator grant before a default update.
- `156be3b9` · At `b1ba3bc3`, `chart-save-reader.spec.ts` failed 4/52. Deletion, edit, an omitted row and conflict resolution could all be overwritten by an earlier list. The next edit now uses the acknowledged `baseUpdatedAt`. An unrelated row still loads and a confirmed deletion produces zero follow-up upserts.
- `4ffb41e1` · At `156be3b9`, `chart-save-reader.spec.ts` failed 4/60 and `watchlist.service.spec.ts` failed 6/49. Fake timers cover 4 seconds signed out and 65 seconds after the next identity appears. The original reader sees a second list or write attempt. A different reader gets zero follow-up requests. Tests cover both the default list and an existing id.
- `96287013` · At `4ffb41e1`, `chart-analysis-page.runs.spec.ts` failed 5/218 with stale Logs, scheduling and a live request after revocation. Follow-up checks for linked retirement and a pending replay start failed 1/62 and 1/11 respectively. The final checks show no run for the revoked item on the next candle and one run on regrant. The independent item still schedules.
- `e08575b5` · At `96287013`, `script-editor-panel.component.spec.ts` failed 6/71, `chart-analysis-page.editor.spec.ts` failed 2/46 and `workspace-state.spec.ts` failed 1/25. With the first fix `chart-analysis-page.runs.spec.ts` failed 1/219 when an in-flight run replaced a newly assigned id. Both Save calls now use the same id and the second uses the newer revision, with zero creates in the saved-script cases. A different explicit key with identical text stays unbound.
- `c81f262a` · At `e08575b5`, `script-editor-panel.component.spec.ts` failed 8/80. Closing History lost both success and refusal. Comparing or opening another version lost the result, typing and renaming could be overwritten, and a different script got no notice. The passing cases observe one restore request and no notice after a reader change.
- `6032a647` · At `c81f262a`, `script-editor-panel.component.spec.ts` failed 3/85. A refused version, a conflict and a refused create all lacked a notice. The passing cases keep the original draft and the new edit, with one Save, zero lookups and zero conflict prompts. `chart-script.service.spec.ts` also checks a change of person and a change of organisation during the write. Both invalidate the original editor’s notice.
- `6146dff0` · At `6032a647`, `chart-analysis-page.runs.spec.ts` failed 7/226. The chart displayed a transient error and never scheduled the script on regrant. The passing cases cover a saved script, an engine strategy, an editor copy, removal, a different reader, candle recovery before Pine access and a grant arriving before the first permission check. There are zero requests for the denied script, one on a valid regrant and zero after removal or a reader change.

### Turn 72 checks

**1,357/1,357 passed** in 17 distinct files at their latest tested revisions. The increment totals overlap. The 15 unit files passed 1,265 cases and the 2 jsdom component files passed 92. Each file ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Component files also used `--config vitest.components.config.mts`. Both app and spec `tsc --noEmit` checks passed before each code commit.

| Spec | Runner | Passed |
| --- | --- | ---: |
| `src/app/features/chart-analysis/dialog/indicators-dialog.delete.spec.ts` | Unit | 3 |
| `src/app/features/chart-analysis/drawings/drawing-infra.spec.ts` | Unit | 44 |
| `src/app/features/chart-analysis/drawings/drawing-panes.spec.ts` | Unit | 17 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.editor.spec.ts` | Unit | 46 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | Unit | 446 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | Unit | 226 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-linked-charts.spec.ts` | Unit | 62 |
| `src/app/features/chart-analysis/replay/replay-script-sessions.spec.ts` | Unit | 11 |
| `src/app/features/chart-analysis/scripts/chart-script.service.spec.ts` | Unit | 93 |
| `src/app/features/chart-analysis/scripts/script-editor-panel.component.spec.ts` | jsdom component | 85 |
| `src/app/features/chart-analysis/scripts/script-settings.spec.ts` | Unit | 29 |
| `src/app/features/chart-analysis/watchlist/watchlist.service.spec.ts` | Unit | 49 |
| `src/app/features/chart-analysis/workspace/chart-prefs.service.spec.ts` | Unit | 8 |
| `src/app/features/chart-analysis/workspace/chart-save-reader.spec.ts` | Unit | 60 |
| `src/app/features/chart-analysis/workspace/workspace-state.spec.ts` | Unit | 25 |
| `src/app/features/chart-analysis/workspace/workspace-sync.service.spec.ts` | Unit | 146 |
| `src/app/features/scripting/shared/script-choice-dialog.component.spec.ts` | jsdom component | 7 |

**Measurements** · The viewer tests saw zero unauthorized writes. A revoked script sent zero runs on the next candle and ran once after regrant to the same reader. A different reader or removal produced zero resumes. A confirmed deletion produced zero further upserts from the old list. An interrupted watchlist save retried once for its reader and zero times for a different reader. A stale Save conflict after a script switch sent zero follow-up requests. These are mocked unit and component observations.

**In progress and blocked** · The integrator owns the build, mocked browser journeys, network guard, keyboard checks, axe, Linux comparisons and performance measurements. No combined result for this candidate is recorded. Targets remain zero future data, disallowed non-GETs, exposure grabs, tickets, required overlaps, clipped selections, serious or critical axe findings and visual differences. Require 100% external counts and history recovery, matching price, UTC and Pine hashes, and frame, placement and inspector p95 ≤20/3/100 ms. The last page size before the recovery menu was 21,492 bytes against 28 kB. No new size measurement. HEAP retains its earlier +617,716 bytes over 20 minutes against no monotonic growth. Operator review and completion approval remain open.

**Combined run** · Retain [turn 71 checks](#turn-71-checks) and earlier filters. With the mocked engine, run each grant change separately with My scripts, History, Logs, Settings and linked panes open. Verify the pause reason, no source in Logs after revocation, one eligible resume, no old-reader request and the initial layout restore. Repeat Save → Add → Update → Save across the tester and a hard reload, including identical text with different ids and a delayed library. Close History, switch scripts, type or rename while replies are outstanding. Verify drafts, notices and the absence of follow-up writes. Deliver an old drawing list after a successful edit or deletion. Test a failed watchlist save during a session gap with both the original reader and a replacement. Retain the strict network guard, replay cut, held history, exposure, hidden hub, keyboard and preview checks.

## Turn 71 · current candidate `ea07006d`

**Done** · Five increments through `ea07006dcc939812ef19bf8f548fd9eb0619cf47` on `origin/wip/feat/chart-readability` cover Pine history, revision comparison, Settings point picks and editor actions across script changes within one signed-in session. They use `chart-readability`. No flag defaults, live order paths, styles, storage keys or Pine calculations changed.

**Release hold** · The [14:35 operator note](OPERATOR.md) arrived during this turn and applies to the next turn. It accepts turn 70 in order after `cadddc95` and closes all four items of the 14:09 review. It supersedes the earlier permission assumption. Correct the Pine grants before `10b175fe` ships. The five changes below await review.

| Increment | Code SHA | Targeted checks |
| --- | --- | --- |
| [Keep Pine history and restore choices with the original script](READY-C25-C39-history-owner.md) | `8bff19d72b79eef981cf749dfe208497158cc699` | 157/157 in 5 files |
| [Isolate revision lists and comparisons between script readers](READY-C25-C39-comparison-owner.md) | `9d4dd101b960ceca9c2860c6e3f1dc1767f33b73` | 51/51 in 3 files |
| [Keep a picked chart point with the original Settings dialog](READY-C25-C39-settings-pick.md) | `ce9582dbee6cb43332b55872154f82965fc04003` | 146/146 in 5 files |
| [Respect explicit Pine script keys when source text matches](READY-C25-C39-explicit-script-key.md) | `3bf678a76b1e0d21cf5dc09a4b8f01caefa410d1` | 187/187 in 5 files |
| [Retire pending editor actions when the Pine script changes](READY-C25-C39-editor-requests.md) | `ea07006dcc939812ef19bf8f548fd9eb0619cf47` | 205/205 in 5 files |

### Turn 71 reverse proof

- `8bff19d7` · At `19292ecf`, `script-editor-panel.component.spec.ts` failed 14 of 39 cases and `script-choice-dialog.component.spec.ts` failed 1 of 7 with an unhandled rejection. The first cancellation implementation passed its assertions but raised six RxJS EmptyErrors. Cancelled reads now complete cleanly. The final runs reported no unhandled errors.
- `9d4dd101` · At `8bff19d7`, `revision-compare-pane.component.spec.ts` failed 5 of 12 cases. A delayed list issued a lookup against the next reader. A refused list, cached source, delayed detail and refused detail survived until render. The passing checks cover the gap between setting the new input and running change detection.
- `ce9582db` · At `9d4dd101`, `chart-analysis-page.editor.spec.ts` failed 11 of 39 cases, `script-settings-dialog.component.spec.ts` failed 1 of 23 and `chart-host.component.spec.ts` failed 2 of 12. Three more page cases failed out of 42 with the first fix while the old bars remained visible during a symbol or interval change. The final 43 page cases also check a host displaying different candles.
- `3bf678a7` · At `ce9582db`, `script-editor-panel.component.spec.ts` failed 6 of 46 cases. Four explicit keys borrowed a saved script, an editor copy inherited another id and a pending strategy load kept the prior text. The final checks verify no extra history lookup and no inferred update target for those four keys.
- `ea07006d` · At `3bf678a7`, `script-editor-panel.component.spec.ts` failed 18 of 64 cases. These cover nine pending responses, seven decisions, a second save while the first completes and a pending compile. Passing cases preserve the new script’s text, draft and binding and prevent follow-up requests from a retired prompt.

### Turn 71 checks

**322/322** across 10 files, counting each at its latest tested revision. The increment counts overlap. The 5 unit files passed 204 cases and the 5 jsdom component files passed 118. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Component files also used `--config vitest.components.config.mts`. Both app and spec `tsc --noEmit` checks passed before every code commit.

| Spec | Runner | Passed |
| --- | --- | ---: |
| `src/app/features/chart-analysis/chart/chart-host.component.spec.ts` | jsdom component | 12 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.editor.spec.ts` | Unit | 43 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-page-sections.spec.ts` | Unit | 40 |
| `src/app/features/chart-analysis/scripts/chart-script.service.spec.ts` | Unit | 79 |
| `src/app/features/chart-analysis/scripts/diagnostics/revision-compare-pane.component.spec.ts` | jsdom component | 12 |
| `src/app/features/chart-analysis/scripts/diagnostics/revision-compare.spec.ts` | Unit | 14 |
| `src/app/features/chart-analysis/scripts/script-editor-panel.component.spec.ts` | jsdom component | 64 |
| `src/app/features/chart-analysis/scripts/script-settings-dialog.component.spec.ts` | jsdom component | 23 |
| `src/app/features/chart-analysis/scripts/script-settings.spec.ts` | Unit | 28 |
| `src/app/features/scripting/shared/script-choice-dialog.component.spec.ts` | jsdom component | 7 |

**Measurements** · Mocked cases observed zero restore requests from a retired prompt, zero detail lookups against the next reader from a late list and zero follow-up saves from an obsolete conflict choice. The next draft remained intact after late writes. A click or Escape never completed the replacement dialog. Exact price and UTC millisecond values reached the same input through a live rerun. Destroying an old picker left another tool’s active pick intact. These checks do not measure the browser network or rendered chart.

**In progress and blocked** · The integrator owns the combined build, mocked browser journeys, network guard, keyboard checks, Linux comparisons, axe and timing measurements. No combined result for this candidate is recorded. Targets remain zero future data, disallowed non-GETs, exposure grabs, tickets, required overlaps, clipped selections, serious or critical axe findings and visual differences. Require 100% external counts and history recovery, matching price, UTC and Pine hashes, and frame, placement and inspector p95 ≤20/3/100 ms. The last page size before the recovery menu was 21,492 bytes against 28 kB. No new size measurement. HEAP still has the earlier +617,716 bytes over 20 minutes against no monotonic growth. Operator review and completion authority remain open.

**Combined run** · Retain [turn 70 checks](#turn-70-checks) and earlier filters. With the mocked engine, switch between two scripts with identical text during list, detail, confirmation, save and conflict handling. Include a return to the first script and an unlisted saved id. Check keyboard focus, the actual Settings template, sequential time and price inputs, a series switch with old candles visible, Escape and another tool picking after Settings closes. An explicit write already sent for the first script may still complete remotely. No retired prompt may start another write or alter a different script. Keep the strict network guard, paused-strip, held history, exposure, hidden hub and preview checks.


## Turn 70 · current candidate `83044ee0`

**Done** · Seven increments through `83044ee0cf02bae1b625500f51195e38776f1b79` on `origin/wip/feat/chart-readability`. The first two cover C39 after `strategies.read` changes without a change of person. The [14:09 review](OPERATOR.md) then ran in the requested order of 4, 1, 2 and 3. The final change makes the page observe the chart service’s permission check while the Pine editor is closed. Everything is behind `chart-readability`. No flag defaults, order paths, price or timestamp calculations, Pine rendering, storage keys or styles changed.

**Review order** · The operator accepted turn 69. `2a00dc90` and `3114c6ab` go early with `2fb81610`. After `b0dc74d7` follow `11142b13`, `18b1082f`, `90c131a3`, `0724021f`, `abb6c6ee` and `cadddc95` in order. The operator closed turn 66 item 1 and turn 68 items 1–3. The seven increments below await review. Keep the Pine changes together and apply the shared retry helper before the watchlist change.

| Increment | Code SHA | Targeted unit checks |
| --- | --- | --- |
| [C25 and C39 · Retire saved Pine requests on permission loss](READY-C25-C39-history-grant.md) | `10b175fe0cd276bc61884efb0eac8cba2c0e5529` | 128/128 in 4 files |
| [C25 and C39 · Pine editor and Settings after a permission refresh](READY-C25-C39-script-access.md) | `2851471562653461ac7fb7cd28ae9555c9efa696` | 783/783 in 6 files |
| [C13 · Keep a pending drawing deletion off the chart](READY-C13-delete-merge.md) | `b9e1179d3fd5476930cc3e6bf492915e561244ab` | 86/86 in 3 files |
| [C25 and C39 · Preserve the last local edit during a switch](READY-C25-C39-draft-key.md) | `9f0cd20ce570c8f60786b224479e7e3a47c8848f` | 95/95 in 3 files |
| [C13 and C15 · Resume drawing and preference saves after a session gap](READY-C13-C15-save-gap.md) | `55f16f148d0db3bae7ebc0926050586347b71f6a` | 126/126 in 6 files |
| [C12 and C39 · Guard watchlist timers and panel close](READY-C12-C39-watchlist-reader.md) | `59bd6b4dc60eb3aa07a2dcc3bf6c96da5deb6e9b` | 132/132 in 5 files |
| [C25 and C39 · Share the saved script permission check with the page](READY-C25-C39-shared-grant.md) | `83044ee0cf02bae1b625500f51195e38776f1b79` | 790/790 in 5 files |

### Turn 70 reverse proof

- `10b175fe` · At `8be9761e`, `chart-script.service.spec.ts` failed 11 of 68 cases. History, version details, restoration, default inputs and queued requests survived revocation. The library also loaded or returned saved rows after access was lost. Four additional controls distinguish saved scripts and engine strategies from local editor text and examples.
- `28514715` · At `10b175fe`, `chart-analysis-page.editor.spec.ts` failed 3/25, `script-settings.spec.ts` failed 4/28 and `chart-analysis-page.runs.spec.ts` failed 5/209. Revocation left editable source, strategy defaults, menu rows or a saved script lookup active. The new tests include regrant, unrelated permission refresh, the flag-off path and bundled examples.
- `b9e1179d` · At `28514715`, `chart-save-reader.spec.ts` failed 2 of 25 cases. A delayed acknowledgement and a refused batch followed by retry both restored the deleted row and caused an upsert. After the fix the recorded operations were one delete or two delete attempts, with zero upserts.
- `9f0cd20c` · At `b9e1179d`, `chart-script.service.spec.ts` failed 5 of 79 cases. The timer, close, sign-out, session-first and storage-first transitions lost the last scheduled text. The final checks compare the other reader’s current and expired drafts byte for byte, verify cancellation and record zero script creates or updates.
- `55f16f14` · At `9f0cd20c`, `chart-save-reader.spec.ts` failed 10/45 cases. Timers, retries, late failures and acknowledgements were dropped or superseded by older values. Two further tests failed 2/47 with the first fix when a slow initial preference read finished after a successful save. Both now preserve the local value.
- `59bd6b4d` · At `55f16f14`, the new `watchlist.service.spec.ts` failed 29 of 37 cases. Both saved lists and the default could be sent under another reader. With the first fix a further 1/39 failed when reopening the panel saw the assigned id before the create callback. The delayed callback now adopts the id and sends the second edit exactly once.
- `83044ee0` · At `59bd6b4d`, `chart-analysis-page.runs.spec.ts` failed 2 of 212 cases with the real chart service and mocked transport. After revocation and restoration, a pending private history response was accepted and a cached fallback remained. Both are now rejected. The unchanged-grant case retains its cached row and receives its reply once.

**Measurements** · The page and real chart service rejected the stale history reply and dropped the old fallback after a permission loss and regrant. An unchanged grant kept the cached script and delivered one reply. The editor uses the existing Pine Logs permission because it can reopen private drafts and saved history. Losing market data alone does not remove editor access.

The mock recorded zero cross-reader drawing, preference or watchlist writes. A waiting drawing delete produced zero upserts after the next list. The first reader kept the final scheduled Pine edit with zero remote saves and the other reader’s two drafts stayed byte-identical. Checks covered drawing timers through a five-second interruption and preferences through a 17-second interruption. Each resumed once for the same reader. A delayed drawing acknowledgement did not send the batch again. An old preference list arriving after save preserved the newer local choice. The watchlist default was created once, with one follow-up update for a second edit to the assigned id.

**Limits** · Session recovery checks the local namespace after 1.5 seconds, then doubles the delay up to 30 seconds. A different signed-in reader ends the wait. The stores rely on full navigation to change people or organisations. A request already sent may still finish at the server. Unsaved watchlist edits remain in memory. Browser draft quota and size limits still apply.

### Turn 70 checks

**1226/1226** across 24 files, counting each file at its latest tested revision. The table counts overlap. **1196/1196** are unit cases in 22 files and **30/30** are component cases in 2 files. Each unit file ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Both app and spec `tsc --noEmit` checks passed before each code commit.

- `src/app/core/storage/` · `app-storage.spec.ts` 11.
- `src/app/features/chart-analysis/dialog/` · `indicators-dialog.delete.spec.ts` 3.
- `src/app/features/chart-analysis/drawings/` · `drawing-infra.spec.ts` 44, `drawing-panes.spec.ts` 17.
- `src/app/features/chart-analysis/pages/chart-analysis-page/` · `chart-analysis-page.dock.spec.ts` 11, `chart-analysis-page.editor.spec.ts` 25, `chart-analysis-page.route.spec.ts` 446, `chart-analysis-page.runs.spec.ts` 212.
- `src/app/features/chart-analysis/scripts/` · `chart-script.service.spec.ts` 79, `script-input-templates.spec.ts` 5, `script-settings.spec.ts` 28.
- `src/app/features/chart-analysis/scripts/diagnostics/` · `revision-compare.spec.ts` 14.
- `src/app/features/chart-analysis/watchlist/` · `watchlist-columns.spec.ts` 11, `watchlist-view-prefs.spec.ts` 18, `watchlist.model.spec.ts` 17, `watchlist.service.spec.ts` 39.
- `src/app/features/chart-analysis/workspace/` · `chart-prefs.service.spec.ts` 8, `chart-save-reader.spec.ts` 47, `tenant-switch.spec.ts` 3, `workspace-sync.service.spec.ts` 146.
- `src/app/features/chart-analysis/workspace/modes/` · `mode-store.service.spec.ts` 7.
- `src/app/features/scripting/shared/` · `draft-store.spec.ts` 5.

The two component files requested in the 14:09 review passed individually at `83044ee0` in jsdom. The command was `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file> --config vitest.components.config.mts`.

- `src/app/features/chart-analysis/scripts/` · `script-editor-panel.component.spec.ts` 24.
- `src/app/features/scripting/shared/` · `script-choice-dialog.component.spec.ts` 6.

At `83044ee0` the additional workspace sync, chart save, watchlist service, dock and input-template checks passed 248/248. Angular parsed all three edited templates with zero errors. No build or browser was run.

**Combined runner** · Preserve the [turn 69 checks](#turn-69-checks) and earlier filters, including `chart-studies-strip.component.spec.ts`, `watchlist-panel.component.spec.ts`, `watchlist-panel.c12.component.spec.ts`, `revision-compare-pane.component.spec.ts` and both editor dialog files above. On the mocked engine, revoke and restore strategy access with the same user and tenant, with the editor both open and closed. Check the dock notice, focus return, stale menu rows, default inputs and paused scripts. Cover reader change before draft flush, drawing delete before list merge, delayed acknowledgement, a preference retry during a session gap, panel close during the first edit to a default watchlist and a new organisation before the response. Retain the display-only request guard, held history, exposure, hidden hub, replay and preview filters. Keep the U185 source restriction.

**In progress and blocked** · The integrator has not recorded a combined result for this candidate. The combined build, mocked browser safety and keyboard journeys, Linux comparisons, axe, timing and sustained checks remain open. Require zero future data, disallowed non-GETs, exposure grabs, tickets, required overlaps, clipped selections, serious or critical axe findings and visual differences. Require 100% external counts and history recovery, identical price, UTC and Pine hashes, and frame, placement and inspector p95 ≤20/3/100 ms. The last compiled page size before the recovery menu was 21,492 bytes against 28 kB. No new size measurement. HEAP still has the earlier +617,716 bytes over 20 minutes against no monotonic growth. Operator review and completion authority remain open.

## Turn 69 · included through `cadddc95`

**Done** · Eight increments through `cadddc95a362f77b570dfb3135adff103bb47b57` on `origin/wip/feat/chart-readability`. Five isolate Pine inputs, draft timers, editor buffers, dialogs and recovery requests. After those five, the three items from the [13:46 operator review](OPERATOR.md) were completed in order. The shared storage identity now follows a successful BFF switch before announcement and navigation. The chart checks use `chart-readability`. No flag defaults, live quotes, tickets, order lines, ladder, storage keys or styles changed.

**Early release** · [`2a00dc90`](READY-C15-C39-tenant-switch.md) applies directly on `fa4c8e6c` plus `2fb81610`, without any later commit. A temporary Git index confirmed clean patch application. The auth and workspace services and the new spec matched the tested files byte for byte. The 166 tests for this increment ran on the working branch. The operator owns the release.

**Review order** · The operator accepted the turn 68 sequence `2fb81610`, `a4726cf4`, `24645021`, `8dbcbf72`, `863e3d3c`, `83cde651`, `c95b9d18`, `15e2960c`, `b0dc74d7` after `4e891cc1`. Preserve earlier review groups and holds, with the early pair above as directed. The new commits await review.

| Increment | Code SHA | Targeted checks |
| --- | --- | --- |
| [C25 and C39 · Pine Settings after a reader change](READY-C25-C39-settings-reader.md) | `11142b137c30ba212a0c45bb0a7382cfc1bcc4f6` | 233/233 in 4 files |
| [C25 and C39 · Editor draft autosave](READY-C25-C39-draft-owner.md) | `18b1082f5f4a61215747bc2ed1c30eda8f7cce4b` | 50/50 in 2 files |
| [C25 and C39 · Editor source and buffer isolation](READY-C25-C39-editor-owner.md) | `90c131a349bce3c4c089394d5c800515d775f328` | 678/678 in 4 files |
| [C25 and C39 · Retire Pine editor dialogs and replies](READY-C25-C39-editor-dialogs.md) | `0724021fe2f1d36eb5cbe825eb33c0b45d80fb9f` | 83/83 in 3 files |
| [C25 and C39 · Pine input recovery requests](READY-C25-C39-input-recovery.md) | `abb6c6ee6f1bed0d481c64aa11e561324bc238df` | 346/346 in 4 files |
| [C15 and C39 · Switch the storage reader before leaving](READY-C15-C39-tenant-switch.md) | `2a00dc904d38a10a62dedccdf962e1afa85f855e` | 166/166 in 4 files |
| [C13, C15 and C39 · Drawing and preference saves](READY-C13-C15-chart-save-reader.md) | `3114c6ab8d579b485206d08e9a04639104948c4c` | 99/99 in 6 files |
| [C15 · Resume a pending layout save after session recovery](READY-C15-session-save-recovery.md) | `cadddc95a362f77b570dfb3135adff103bb47b57` | 193/193 in 4 files |

The per-commit counts overlap. The totals below count each file once at its latest tested revision. Final verification at `cadddc95` passed 560/560 in app storage, drawing groups, Settings, the chart script service, editor and route specs.

### Turn 69 reverse proof

- `11142b13` · At `0dc36c38`, six of 22 cases in `script-settings.spec.ts` failed. The cases covered cached and pending inputs for strategy 7, late successes and failures, a failed second read, actions during detachment and save feedback. Tests now require an independent lookup for the new reader and no prior defaults or error messages. Same-reader and flag-off controls preserve reuse.
- `18b1082f` · At `11142b13`, five of 45 cases in `chart-script.service.spec.ts` failed. The timer, close, person change, storage-first transition and session-first transition replaced the other draft. The new checks preserve the other source and base revision in all five cases.
- `90c131a3` · At `18b1082f`, eight of 20 cases in `chart-analysis-page.editor.spec.ts` failed. Tests cover two organisations with strategy 7, old and new read failures, a round trip, a pending or active row before detachment and sign-out. The same-reader and flag-off controls keep the cached source.
- `0724021f` · At `90c131a3`, four of 49 cases in `chart-script.service.spec.ts` accepted a private result after the switch. The tests now require rejection of stale replies and late subscriptions for all four methods.
- `abb6c6ee` · At `0724021f`, four of 54 cases in `chart-script.service.spec.ts` failed. A cold subscription could issue all three requests for another reader. A refusal and a late defaults result triggered extra requests, and a late final result was accepted. Now zero additional requests cross the switch. The same reader still sends exactly the original overrides, defaults and compatible overrides in that order.
- `2a00dc90` · At `abb6c6ee`, two of three `tenant-switch.spec.ts` tests failed with real authentication and layout services and mocked HTTP. Announcement and navigation still saw tenant 3 after switching to 4. The timer sent one update for an existing chart and one create in the new-layout case. After the fix both cases sent zero updates, creates and unload saves. The original dirty draft was byte-identical on return. A 403 still permits one original-reader update.
- `3114c6ab` · At `2a00dc90`, `chart-save-reader.spec.ts` failed 18 of 20 cases. Both same-reader controls passed. After the fix the other reader’s stored values stay byte-identical, with zero stale writes or unload sends. Reopening as the first reader sends the original deletion and upsert together once.
- `cadddc95` · At `3114c6ab`, the first six recovery cases reported “Saving…” through a session gap. The existing layout, first create and longer gap received zero automatic saves. The first retry implementation exposed one unintended update in each v1, v2 and v4 display-only case. The extended checks now require zero across all four versions. They also cover a manual flush, a newer edit and a different returning reader.

**Measurements** · The real AuthService with mocked HTTP sent zero stale layout updates, creates or unload saves after a successful switch. Returning to the first organisation recovered the byte-identical dirty cache. A failed switch left the original save intact. Drawing and preference tests recorded zero stale sends or changes to the next reader’s cache. Reopening as the owner sent one batch containing the deletion and the new drawing. Session gaps of 1.6 and 35 seconds recovered once for the same reader. Display-only fit edits sent zero creates or updates across v1, v2, v3 and v4.

Same-id Pine tests kept source, saved inputs, drafts and late failures with their reader. A stale recovery started zero further requests. A same-reader validation retry preserved the three expected requests. The last 800 ms of local typing can be lost on a switch. Previously sent requests can still finish on the server. Full navigation is the reset for drawing and preference stores. The layout retry uses a local timer backed off to at most 30 seconds while the session is unavailable.

### Turn 69 checks

**1188/1188** targeted tests passed across 24 files. Each ran alone under the 23:58 rule with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Both app and spec `tsc --noEmit` checks passed before each commit.

- `src/app/core/auth/` · `auth.service.spec.ts` 15, `expected-tenant.interceptor.spec.ts` 12.
- `src/app/core/storage/` · `app-storage.spec.ts` 11.
- `src/app/features/chart-analysis/drawings/` · `drawing-infra.spec.ts` 44, `drawing-panes.spec.ts` 17.
- `src/app/features/chart-analysis/drawings/ui/` · `drawing-groups.spec.ts` 7.
- `src/app/features/chart-analysis/pages/chart-analysis-page/` · `chart-analysis-page.dock.spec.ts` 11, `chart-analysis-page.editor.spec.ts` 20, `chart-analysis-page.live.spec.ts` 30, `chart-analysis-page.route.spec.ts` 446, `chart-analysis-page.runs.spec.ts` 201, `chart-analysis-page.strategy.spec.ts` 5, `chart-linked-charts.spec.ts` 61.
- `src/app/features/chart-analysis/scripts/` · `chart-script.service.spec.ts` 54, `script-input-templates.spec.ts` 5, `script-settings.spec.ts` 22.
- `src/app/features/chart-analysis/scripts/diagnostics/` · `revision-compare.spec.ts` 14.
- `src/app/features/chart-analysis/workspace/` · `chart-prefs.service.spec.ts` 8, `chart-save-reader.spec.ts` 20, `tenant-switch.spec.ts` 3, `workspace-state.spec.ts` 24, `workspace-sync.service.spec.ts` 146.
- `src/app/features/chart-analysis/workspace/modes/` · `mode-store.service.spec.ts` 7.
- `src/app/features/scripting/shared/` · `draft-store.spec.ts` 5.

**Combined runner** · Add `src/app/features/chart-analysis/scripts/script-editor-panel.component.spec.ts` (discard on destroy, overwrite, rename, share, restore and import) and `src/app/features/scripting/shared/script-choice-dialog.component.spec.ts` (cancel just the detached editor’s prompt). Retain `chart-studies-strip.component.spec.ts`, the three previous Pine preview cases and the [turn 68 filters](#turn-68-checks). In the mocked chart verify the fresh editor, undo history, Settings and Tester defaults when two organisations use the same script id. Check a switch between debounce and navigation, with pagehide, late drawing replies and re-entry to the original reader. Retain strict request, exposure, replay and order-safety assertions.

**In progress and blocked** · No combined result for this candidate is recorded. The integrator owns the combined build, component runner, mocked browser safety, accessibility, Linux visual comparison and performance checks. The new component assertions were type-checked only. Require zero future data, disallowed requests from display actions, exposure grabs, tickets, required overlaps, clipped selections, serious or critical axe findings and visual differences. Require 100% history recovery and external counts, identical price, UTC and Pine hashes and p95 frame, placement and inspector ≤20/3/100 ms. The last compiled page size before the recovery menu was 21,492 bytes against 28 kB. No stylesheet changed. HEAP retains the prior +617,716 bytes over 20 minutes against no monotonic growth. Operator sign-off is open. No new combined measurement or completion marker.

## Turn 68 · included through `b0dc74d7`

**Done** · Nine increments through `b0dc74d7d2fc40e84e547ec93abaaadea1deda8d` on `origin/wip/feat/chart-readability` cover whole-layout ownership, paused and explicit Pine scripts, waiting pairs, idle session cleanup, linked-pane lookups and the shared catalog. The first five address the 12:58 review. The 13:15 hub extension is covered in `863e3d3c`. The next three cover linked layouts, saved-script notifications and the removal-first choice for a paused duplicate. Service tests then exposed an additional cross-reader catalog problem, fixed in the last commit. All use `chart-readability`. No flag defaults, global styles, order code or storage keys changed.

**Review status** · [The 13:15 review](OPERATOR.md) accepted turn 67. Keep `8d4f9586`, `69dfd71e`, `05f36fa1`, `897ef802` and `4e891cc1` together in that order after `2dfd0d4f`. Keep the turn 66 group `1628047d`, `ad882aef`, `37d05833`, `678d52a9`, `40c6ef1c` and `2dfd0d4f` in order after `fbae73a5`. Preserve the prior review groups and holds for `03cdc973`, `b6089c77`, `85862a7e`, `fa4c8e6c`, the 11:17 group, the five commits after `6fd20ed1`, and the `b04df4a0` and `b5835298` pairing.

| Increment | Code SHA | Targeted checks |
| --- | --- | --- |
| [C15 · Keep whole layouts with their reader](READY-C15-layout-reader.md) | `2fb816106c649f6bbcfd8180a3dbb15fdae6aeb0` | 134/134 in 1 file |
| [C25 and C39 · Show paused scripts until Reload](READY-C25-C39-pause-rows.md) | `a4726cf4ce6eb6e1317623980d30163ab8264f35` | 480/480 in 3 files |
| [C25 · Retain explicit Pine requests without candle access](READY-C25-explicit-pause.md) | `246450217d6eca3df7ee8d7d69ead81bc4eea494` | 647/647 in 5 files |
| [C25 and C26 · Resume Pine on the first accepted synthetic bars](READY-C25-C26-synthetic-resume.md) | `8dbcbf720f45850390bd9ab1821c3c845a5cf8e0` | 634/634 in 3 files |
| [C24 and C25 · Release idle Pine sessions and rooms](READY-C24-C25-idle-sessions.md) | `863e3d3c617e115a776c6a14493ce639310122b2` | 654/654 in 5 files |
| [C15 · Verify linked script ownership through layout capture](READY-C15-linked-layout-reader.md) | `83cde651fbc9e512adf2307e63a9a49eeba4ce45` | 175/175 in 4 files |
| [C25 and C39 · Limit saved-script refresh to the owning reader](READY-C25-C39-saved-script-lookup.md) | `c95b9d189da17e755e1af1015a57f742d5a74d7b` | 275/275 in 5 files |
| [C25 · Explain a blocked linked script addition](READY-C25-linked-script-add.md) | `15e2960c7df469178ee138322e30116d8e0dd6fa` | 278/278 in 4 files |
| [C25 · Keep the shared Pine catalog with its reader](READY-C25-script-catalog-reader.md) | `b0dc74d7d2fc40e84e547ec93abaaadea1deda8d` | 310/310 in 4 files |

### Turn 68 reverse proof

Runs, Route and Split refer to `chart-analysis-page.runs.spec.ts`, `chart-analysis-page.route.spec.ts` and `chart-analysis-page.split.spec.ts`. Failure counts below are from the named regression runs before the corresponding change.

| Commit | Spec and filter | Before the fix |
| --- | --- | --- |
| `2fb81610` | `workspace-sync.service.spec.ts` · `never caches or saves A’s chart`, `does not recreate a deleted layout under B`, `drops a late active layout` | At `8a4dfdbf`, 5/130 failed before changing the service. A’s source reached B’s cache. The debounce, flush and unload paths could send it. Late deletion and active-layout replies could recreate or reopen it. |
| `a4726cf4` | Route · `isolates main Pine work across a candle history read (%s)` | At `2fb81610`, 9/439 failed. No paused rows existed, and four retained plots lacked the status note. |
| `24645021` | Runs · `keeps an explicit Pine request paused without candle access (%s)` | At `a4726cf4`, 8/179 failed. No reason appeared and a new definition, inputs or editor change could be lost. The quiet control passed. |
| `8dbcbf72` | Route · `resumes paused Pine only on the first accepted synthetic bars (%s)` | At `24645021`, with the original live effect extracted unchanged and the mock clock set to the join, 7/446 failed. Four resumes were missed and all seven reached the ordinary rerun callback instead of consuming the pending join. |
| `863e3d3c` | Runs · `releases idle Pine sessions on the first settled maintenance tick (%s)` and `scripting-realtime.service.spec.ts` · `discards a pending hub ticket when the last guarded room is forgotten (%s)` | At `8dbcbf72`, 7/186 failed with a room still registered. The existing hub separately failed 2/9. A pending ticket could reopen the idle connection or serve another reader. |
| `83cde651` | `workspace-sync.service.spec.ts` · `keeps panelStates source and inputs with A across a %s switch` and Split · `tracks the reader of a restored linked script` | Both tenant and person cases passed unchanged against `2fb81610` after factoring out the original serialization. The split fixture now uses the production projection. |
| `c95b9d18` | Runs · `checks the owner before a saved script lookup on %s (%s)` | At `83cde651`, 7/198 failed. Reconnect and push could look up a foreign id or update both owners of a shared key. A permission loss still let the push refresh the picker. |
| `15e2960c` | `chart-linked-charts.spec.ts` · `explains how to add the same script over a paused linked row (%s)` and Runs · `does not offer a stale script catalog after a reader switch (%s)` | At `c95b9d18`, 2/61 linked cases failed. A duplicate under a new person or organisation silently did nothing. Additional tests check fresh and late picker results. |
| `b0dc74d7` | `chart-script.service.spec.ts` · `boundaries of the saved script catalog` | At `15e2960c`, 7/37 failed. A previous source could cross readers in a pending load, cached fallback or save. A migration could continue uploading, a defaults update could start, and a same-named draft could be deleted. A further 1/38 failed before guarding late subscribers after `shareReplay`. |

### Turn 68 checks

Each spec counts once at its latest tested revision. Per-commit totals overlap. Final verification at `b0dc74d7` passed 518/518 across Route, live, compare, warm sessions and catch-up. Keep [turn 67 checks](#turn-67-checks) and the earlier filters.

**1102/1102** targeted tests passed in 23 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 rule. Both `tsc --noEmit` checks passed before each commit.

- `src/app/core/realtime/` · `scripting-realtime.service.spec.ts` 9.
- `src/app/features/chart-analysis/pages/chart-analysis-page/` · `chart-analysis-page.compare.spec.ts` 20, `chart-analysis-page.editor.spec.ts` 10, `chart-analysis-page.live.spec.ts` 30, `chart-analysis-page.overlays-persist.spec.ts` 3, `chart-analysis-page.route.spec.ts` 446, `chart-analysis-page.runs.spec.ts` 201, `chart-analysis-page.split.spec.ts` 12, `chart-analysis-page.strategy.spec.ts` 5, `chart-catch-up.spec.ts` 9, `chart-linked-charts.spec.ts` 61, `chart-scheduler.spec.ts` 3, `chart-session-store.spec.ts` 9.
- `src/app/features/chart-analysis/replay/` · `replay-script-sessions.spec.ts` 10.
- `src/app/features/chart-analysis/scripts/` · `chart-script.service.spec.ts` 38, `script-changes.spec.ts` 4, `script-renderer.spec.ts` 36, `script-settings.spec.ts` 14, `script-status.spec.ts` 5, `warm-sessions.spec.ts` 13.
- `src/app/features/chart-analysis/workspace/` · `chart-panels.spec.ts` 4, `workspace-state.spec.ts` 24, `workspace-sync.service.spec.ts` 136.

**Measurements** · Under the mock, tenant and person switches left the other cache byte-identical. No stale create, update, unload save, previous-version copy or foreign-only script lookup occurred. A mixed script id produced one lookup and updated only the owned row. A shared list request still serves a same-reader refresh. No second legacy upload, old-reader input write or cross-reader draft deletion occurred after the switch.

Retained Pine results kept their object identity and serialized bytes. Paused status appeared on the retained layer and studies row and cleared on an accepted same-reader reload. Foreign names remained hidden. An explicit request without access sent zero runs and surfaced the error. Uncompiled updates wait in memory and a failed edit restores the original definition. The first accepted spread, ratio or session bars resumed once. Permission loss, reader change and a replacement request resumed zero times.

The seven idle cases accepted zero late frames and retained zero old hub rooms. While Focus Return was restoring the view there were zero session requests. At the first settled one-second visible-page maintenance tick the owning reader unsubscribed, ended the warm session and stopped replay exactly once. A different reader sent zero prior ids. A hidden foreign room closed locally. Same-reader network maintenance waits for visibility in a hidden tab. Sessions that cannot be released under the current credentials must expire server-side. Heap retention was not measured.

**Combined checks** · Keep the existing request guard and mocked engine in `e2e/chart-matrix.spec.ts`. Use both flag states where parameterized. Add `chart-studies-strip.component.spec.ts` to the integrator’s component filters for the paused row, absence of active controls and clearing the last row.

- `readability C39 a history refusal retires export without changing candles, Pine or exposure` · verify the paused text and exact held snapshot with zero downloads.
- `readability MODES Focus holds the layout and returns to the series, drawings, range, panes and scroll` · check no display writes, no late session output and no previous reader’s room on an idle chart. Same-reader lifecycle cleanup uses the existing end-session APIs. Keep the display allow-list unchanged.
- `readability C24 replay in linked panes and assistant context` and `readability PINE plot, source, history and repaint` · check the replay boundary, same-key replacement, saved sources, UTC and Pine output. Retain turn 67’s delayed and reconnect checks.

**In progress and blocked** · The integrator owns the combined build, component run including the new `chart-studies-strip.component.spec.ts` assertions and three previous preview cases, mocked browser checks, visual comparison, accessibility and performance. Operator review and sign-off remain open. Require zero future data, disallowed requests from display actions, exposure grabs, tickets, required overlaps, clipped selections, serious or critical axe findings and visual differences. Require 100% historical recovery and external counts, identical price, UTC and Pine hashes and p95 frame/placement/inspector ≤20/3/100 ms. The prior compiled chart page was 21,492 bytes before the recovery menu, against 28 kB. No stylesheet changed this turn. HEAP still owns the recorded +617,716 bytes over 20 minutes against no monotonic growth. No new combined measurements or completion marker.

## Turn 67 · included through `4e891cc1`

**Done** · Five fixes through `4e891cc17f3516c7f57b6512e9f916ce9b74a2fd` on `origin/wip/feat/chart-readability` cover live Pine frames, replay steps, session cleanup, reconnects and manual retries on linked charts. All use `chart-readability`. Flag defaults, order paths, storage and styles are unchanged.

**Review status** · [The 12:58 review](OPERATOR.md) accepted all of turn 66. Keep `1628047d`, `ad882aef`, `37d05833`, `678d52a9`, `40c6ef1c` and `2dfd0d4f` together in that order after `fbae73a5`. Review the five changes below together with the prior filters. Under the [11:35 and 11:50 instructions](OPERATOR.md), keep `03cdc973` and `b6089c77` on hold pending review of `85862a7e`. Review the independent preview guard `fa4c8e6c` separately. Keep the 11:17 group of twelve together, then `4415804c`, `d7bb9342`, `27717b10`, `3bc42ae2` and `9c08ecfb` together after `6fd20ed1`. Preserve the `b04df4a0` and `b5835298` pairing.

| Increment | Code SHA | Targeted checks |
| --- | --- | --- |
| [C25 and C39 · Check candle access on live Pine updates](READY-C25-C39-warm-reader.md) | `8d4f9586dd48b9efecc0274d7169859d0e20a40c` | 635/635 in 5 files |
| [C24 and C25 · Bind Pine replay steps and cleanup to their reader](READY-C24-C25-replay-session-reader.md) | `69dfd71e5c4180771c0e69f606fe4752a02d3559` | 641/641 in 5 files |
| [C25 and C39 · Retire live Pine sessions without crossing readers](READY-C25-C39-session-cleanup.md) | `05f36fa120b6c17d8365d28265108790ddf956e3` | 681/681 in 7 files |
| [C25 and C39 · Recheck the Pine reader on hub reconnect](READY-C25-C39-hub-rejoin.md) | `897ef80222bcec824714ae82724caa601439817a` | 638/638 in 5 files |
| [C24 and C25 · Keep linked Pine definitions with their reader](READY-C24-C25-linked-script-reader.md) | `4e891cc17f3516c7f57b6512e9f916ce9b74a2fd` | 311/311 in 7 files |

### Turn 67 reverse proof

Runs, Route and Split mean `chart-analysis-page.runs.spec.ts`, `chart-analysis-page.route.spec.ts` and `chart-analysis-page.split.spec.ts`. Each fraction is the failure count in that file before the fix.

| Commit | Spec and filter | Before the fix |
| --- | --- | --- |
| `8d4f9586` | Runs · `checks the warm Pine reader before the page can cancel the session (%s)` | At `b361bbc8`, 10/145 failed. A pushed update, join answer or late frame read could overwrite a plot, request a catch-up, end a session or schedule a retry under a different reader. |
| `69dfd71e` | Runs · `keeps a Pine replay session with its candle reader (%s)` and `replay-script-sessions.spec.ts` · `does not send a previous reader’s session id on reuse (%s)` | At `8d4f9586`, 10/157 and 2/10 failed. A new reader could step an open, receive a folded frame, retry a refusal in full, reuse a session or send the previous id in a stop call. The second replay fixture spans bars 0 through 11 before stepping to 12. |
| `05f36fa1` | Runs · `keeps warm session cleanup with the original reader (%s)` and Route · `isolates main Pine work across a candle history read (%s)` | At `69dfd71e`, 4/164 and 1/439 failed. A replacement layout loaded the correct script but cleanup of the prior session sent its id through both the hub and end-session API. |
| `897ef802` | `scripting-realtime.service.spec.ts` · `checks the reader of a scripting room at every join (%s)` and Runs · `keeps a scripting hub join tied to its warm calculation (%s)` | At `05f36fa1`, 4/7 and 5/170 failed. An old subscription survived pending connection, a queued reconnect or a fallback. The page supplied no check of session ownership. |
| `4e891cc1` | `chart-linked-charts.spec.ts` · `keeps a linked script with its reader through a manual candle retry (%s)` and Split · `tracks the reader of a restored linked script only with readability %s` | At `897ef802`, 4/57 and 1/12 failed. The pane refused an old error but a candle retry could then send the previous source and inputs, adopt a new saved source and draw a shared result. The restored row exposed the prior definition. |

### Turn 67 checks

Each file counts once at its latest tested revision. Per-commit totals overlap. Keep all [turn 66 checks](#turn-66-checks) and earlier filters.

**874/874** targeted tests passed in 17 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 rule. Both `tsc --noEmit` checks passed before each commit.

- `src/app/core/realtime/` · `scripting-realtime.service.spec.ts` 7.
- `src/app/features/chart-analysis/compare/` · `split-panel-recovery.spec.ts` 24.
- `src/app/features/chart-analysis/pages/chart-analysis-page/` · `chart-analysis-page.compare.spec.ts` 20, `chart-analysis-page.editor.spec.ts` 10, `chart-analysis-page.live.spec.ts` 30, `chart-analysis-page.route.spec.ts` 439, `chart-analysis-page.runs.spec.ts` 170, `chart-analysis-page.split.spec.ts` 12, `chart-catch-up.spec.ts` 9, `chart-linked-charts.spec.ts` 57.
- `src/app/features/chart-analysis/replay/cut/` · `chart-projections.spec.ts` 9.
- `src/app/features/chart-analysis/replay/` · `replay-script-sessions.spec.ts` 10.
- `src/app/features/chart-analysis/scripts/` · `live-bar.spec.ts` 27, `realtime-truth.spec.ts` 9, `warm-sessions.spec.ts` 13.
- `src/app/features/chart-analysis/workspace/` · `chart-panels.spec.ts` 4, `workspace-state.spec.ts` 24.

**Measurements** · Ten changes of warm-session access before the page effect left the plot intact with zero new reads, retries, ends or unsubscribes. Same-reader and flag-off controls reached sequence 4 and value 7. The mocked hub made zero stale joins, including a fallback after permission loss. The unaffected room rejoined once.

Ten replay cases kept the original result, released the scheduler ticket and sent zero unauthorized full runs or session stops. Late opens sent zero steps. Same-reader and flag-off controls reached bar 11 with value 7. A different reader stepped and stopped only the new session. The replacement layout waited for fresh candles and ran `plot(high)` with length 32. The prior warm id was forgotten once without an end call or hub unsubscribe.

Four linked retry cases kept the request count at one, with no shared plot or previous name, inputs, source or diagnostics on the new reader’s row. The owner retained `plot(low)` and length 27. Returning to that reader and the flag-off control each accepted the second request. These checks cover execution and on-screen projection. Whole-layout saves and local cache ownership still need a separate test.

**Combined checks** · Use the mocked engine and existing network guard in `e2e/chart-matrix.spec.ts`. Retain both flag states where parameterized.

- `readability C24 replay in linked panes and assistant context` · check linked plots and the replay close boundary while a step is pending.
- `readability C39 a history refusal retires export without changing candles, Pine or exposure` · compare the complete held-history snapshot and verify zero downloads.
- `readability MODES Focus holds the layout and returns to the series, drawings, range, panes and scroll` · verify that detached sessions cannot rejoin during Return.
- `readability PINE plot, source, history and repaint` · compare diagnostics, prices, times and plotted output across reconnects. Retain the delayed-minute and reader-change scenarios from turn 66.

**In progress and blocked** · The new 12:58 instructions are for the next turn. Session ids that cannot safely be released under current credentials are left to expire on the engine. Detached same-reader cleanup still waits for a later script operation or teardown. Prompt cleanup remains open under item 5. No heap improvement is claimed.

Operator review and combined evidence are outstanding. The integrator owns the build, component tests including the three preview host cases, mocked browser checks, accessibility, visual comparison and performance. Require zero future data, non-allowlisted requests from display actions, exposure grabs, tickets, required overlaps, clipped selections, serious or critical axe findings and visual differences. Require 100% historical recovery and external counts, identical price, UTC and Pine hashes and p95 frame/placement/inspector ≤20/3/100 ms. Last compiled page size before the recovery menu was 21,492 bytes against 28 kB. HEAP owns the recorded +617,716 bytes over 20 minutes against no monotonic growth. No new combined measurements or completion marker.

## Turn 66 · included through `2dfd0d4f`

**Done** · Six fixes through `2dfd0d4fdc369f313c12095cca18d451846cdd42` on `origin/wip/feat/chart-readability`. Review `ad882aef` with `2dfd0d4f` to preserve already displayed plots when older history is refused. These fixes use `chart-readability`. No flag defaults, order paths, storage or styles changed.

**Review status** · Under the [11:35 and 11:50 instructions](OPERATOR.md), keep `03cdc973` and `b6089c77` on hold pending review of `85862a7e`. Review the independent preview guard `fa4c8e6c` separately. Keep the 11:17 group of twelve together, then `4415804c`, `d7bb9342`, `27717b10`, `3bc42ae2` and `9c08ecfb` together after `6fd20ed1`. Preserve the `b04df4a0` and `b5835298` pairing.

| Increment | Code SHA | Targeted checks |
| --- | --- | --- |
| [C25 and C39 · Bind full Pine runs to the original reader](READY-C25-C39-pine-request-reader.md) | `1628047dd9d8f6da2a23ecab7b9666c1f9b63e9b` | 245/245 in 5 files |
| [C25 and C39 · Suspend main chart Pine work on lost candle access](READY-C25-C39-pine-candle-access.md) | `ad882aef38d010e12006f1e72139103c2612747f` | 644/644 in 7 files |
| [C25 and C39 · Share a candle refusal across matching charts](READY-C25-C39-linked-pine-refusal.md) | `37d058334815e88e7783af52f54fcf03681ca800` | 662/662 in 6 files |
| [C39 · Keep delayed minutes when the account list changes](READY-C39-wake-account-refresh.md) | `678d52a93278e84181fef30d84cca88b7e0205ec` | 487/487 in 6 files |
| [C39 · Require a fresh page after a reader round trip](READY-C39-wake-reader-return.md) | `40c6ef1c6f4cccc553dd955e40784895761ee980` | 625/625 in 7 files |
| [C25 and C39 · Preserve Pine plots when older history is refused](READY-C25-C39-held-pine-plots.md) | `2dfd0d4fdc369f313c12095cca18d451846cdd42` | 676/676 in 7 files |

### Turn 66 reverse proof

Runs and Route refer to `chart-analysis-page.runs.spec.ts` and `chart-analysis-page.route.spec.ts`. Each fraction below counts failures in that file before correction.

| Commit | Spec and filter | Before the fix |
| --- | --- | --- |
| `1628047d` | Runs · `keeps the original reader through a full Pine request and retry (%s)` | At `cd5d5820`, 8/133 failed. A late result, error or busy retry crossed a change of person, organisation or permission. Starting without a reader sent a request. |
| `ad882aef` | Route · `isolates main Pine work across a candle history read (%s)` | At `1628047d`, 7/430 failed. Warm reads, requests, results, retries or the 600 ms history extension survived access loss. The initial correction failed 1/431 when a replacement layout stayed paused after recovery. |
| `37d05833` | `chart-linked-charts.spec.ts` · `isolates linked Pine calculations on a candle refusal from %s` | At `ad882aef` with refusal callbacks extracted intact, 4/51 failed. A matching linked or main chart remained active, or Focus could restore the refused instrument. |
| `678d52a9` | Route · `recovers both delayed minutes across staggered wake events (%s)` | At `37d05833`, 2/433 failed. Account list changes during the reconnect delay lost minute 5006 or stopped before the required third read. |
| `40c6ef1c` | Route · `drops delayed recovery when access changes between visibility and reconnect (%s)` and `requires a fresh candle response for the new reader before reviewing the same series` | At `678d52a9`, 2/438 failed, then 3/438 including the export case. Returning to the original reader without new bars revived the old grant. |
| `2dfd0d4f` | Route · `isolates main Pine work across a candle history read (%s)` | At `40c6ef1c` with the layer computation extracted intact, 4/438 failed. The original reader lost the existing plot on a refusal limited to older history. The final checks compare a normalized plot by identity and serialized value. |

### Turn 66 checks

Count each file once at its latest tested revision. Per-commit totals overlap. Keep all [turn 65 checks](#turn-65-checks) and prior filters.

**848/848** targeted tests passed in 18 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 rule. Both `tsc --noEmit` checks passed before each commit.

- `src/app/features/chart-analysis/compare/` · `split-panel-recovery.spec.ts` 24.
- `src/app/features/chart-analysis/pages/chart-analysis-page/` · `chart-analysis-page.compare.spec.ts` 20, `chart-analysis-page.editor.spec.ts` 10, `chart-analysis-page.history.spec.ts` 4, `chart-analysis-page.live.spec.ts` 30, `chart-analysis-page.route.spec.ts` 438, `chart-analysis-page.runs.spec.ts` 133, `chart-catch-up.spec.ts` 9, `chart-linked-charts.spec.ts` 51, `chart-scheduler.spec.ts` 3, `chart-session-store.spec.ts` 9, `secondary-candle-reader.spec.ts` 3.
- `src/app/features/chart-analysis/replay/cut/` · `chart-projections.spec.ts` 9.
- `src/app/features/chart-analysis/scripts/` · `live-bar.spec.ts` 27, `script-renderer.spec.ts` 36, `script-status.spec.ts` 5, `warm-sessions.spec.ts` 13.
- `src/app/features/chart-analysis/workspace/` · `workspace-state.spec.ts` 24.

**Measurements** · In the refusal and reader-change cases no active main results or warm reads survive. Over ten simulated seconds the cancelled work adds zero retry, history, end-session or hub unsubscribe calls. A successful reload by the original reader restores length 14 and precision 3, or length 25 after selecting a replacement layout. A different reader makes zero runs from the old layout. Matching linked calculations stop while an unrelated USDJPY result still lands.

Four older-history entitlement cases preserve the original reader’s displayed Pine result byte for byte, with close 2 and plot value 2. A general 403, lost permission or another reader sees zero held plots. The snapshot is discarded on reload. The browser comparison of the complete candle, price, Pine and exposure snapshot remains with the integrator. Detached session cleanup may wait until a later full run or disposal.

With a three-minute delay, account changes around visibility and reconnect at 59.900 and 0.050 seconds recover both stored minutes 5006 and 5007. Minute 5008 keeps close 1.37. Four further minutes add zero reads. With a reader change, refusal or failed retry, the cursor stays at 5003 for four minutes with zero recovery reads. An accepted page establishes 5012. Export review requires fresh candles after A → B → A.

**Combined checks** · Run these filters in `e2e/chart-matrix.spec.ts` with the mocked engine and existing network guard. Keep both flag states where parameterized.

- `readability C39 a history refusal retires export without changing candles, Pine or exposure` · verify one requested history read, identical snapshot, zero downloads and all account and external counts.
- `readability C24 replay in linked panes and assistant context` · check the close-time boundary on the main chart and every linked pane.
- `readability MODES Focus holds the layout and returns to the series, drawings, range, panes and scroll` · check the retained layout and the original candle reader on Return.
- `readability PINE plot, source, history and repaint` · compare the script output, diagnostics and access after history loads.

**In progress and blocked** · Operator review and combined evidence are outstanding. The integrator owns the build, component tests including the three preview host cases, mocked browser checks, accessibility, visual comparison and performance. Require zero future data, non-allowlisted requests from display actions, exposure grabs, tickets, required overlaps, clipped selections, serious or critical axe findings and visual differences. Require 100% historical recovery and external counts, identical price, UTC and Pine hashes and p95 frame/placement/inspector ≤20/3/100 ms. Last compiled page size before the recovery menu was 21,492 bytes against 28 kB. HEAP owns the recorded +617,716 bytes over 20 minutes against no monotonic growth. No new combined measurements or completion marker.

## Turn 65 · included through `fbae73a5`

Seven code commits through `fbae73a56cc9add909ff3286ed613f00a8d529b4` are on `origin/wip/feat/chart-readability`. These fixes use `chart-readability`. Flag defaults, live order paths, storage and styles are unchanged.

**Review status** · Under the [11:35 and 11:50 instructions](OPERATOR.md), keep `03cdc973` and `b6089c77` on hold pending review of `85862a7e`. Review the independent preview guard `fa4c8e6c` separately. Keep the 11:17 group of twelve together, then `4415804c`, `d7bb9342`, `27717b10`, `3bc42ae2` and `9c08ecfb` together after `6fd20ed1`. Preserve the `b04df4a0` and `b5835298` pairing.

| Increment | Code SHA | Targeted checks |
| --- | --- | --- |
| [C24 and C25 · Cover history loaded during a Pine run](READY-C24-C25-pine-history.md) | `898fc21f78c600e4d5459e510fdb9ce6eb83307d` | 558/558 in 5 files |
| [C25 and C39 · Preserve newer Pine frames across reconnects](READY-C25-C39-warm-read.md) | `1f9377c0caf2d137e3cbd485da54b6f43b218594` | 175/175 in 5 files |
| [C39 · Recover both sides of the delayed minute boundary](READY-C39-staggered-wake.md) | `b44b0a4b8e0d3f442c92a49dc60b9187138b7fd8` | 450/450 in 5 files |
| [C24 and C25 · Extend available scripts independently](READY-C24-C25-independent-history.md) | `657948eb04cab6ce886b8bad94178953e2c52ed5` | 593/593 in 5 files |
| [C25 and C39 · Keep warm frames with their Pine calculation](READY-C25-C39-focus-reselection.md) | `6a0b3f95998def91f7fb99eaa118286238c4deb8` | 582/582 in 6 files |
| [C25 and C39 · Cancel pending Pine work when Return loses candle access](READY-C25-C39-focus-pine-access.md) | `cb32cec71370d28eec187d17cda8545667f6c8b5` | 621/621 in 7 files |
| [C25 and C39 · Keep Pine retries on the restored series](READY-C25-C39-focus-pine-retries.md) | `fbae73a56cc9add909ff3286ed613f00a8d529b4` | 627/627 in 7 files |

### Turn 65 reverse proof

Runs and Route refer to `chart-analysis-page.runs.spec.ts` and `chart-analysis-page.route.spec.ts`. Counts below are from the failing runs.

| Commit | Spec and filter | Before the fix |
| --- | --- | --- |
| `898fc21f` | Runs · `covers history prepended during a slow Pine run (%s)` and `extends once during continuous last-bar updates without extending on a display edit` | At `8307e8d1` with the existing effect extracted intact, 4/106 failed. A first run, a switch and a busy retry lost the prepend. Six price updates 100 ms apart postponed the extension. Route · `drops a temporary history extension on Focus Return (%s)` adds four controls. |
| `1f9377c0` | Runs · `reconciles a late warm read with a newer Pine push (%s)` | At `898fc21f`, 5/114 failed. A stale, duplicate or foreign frame replaced a newer plot. An empty reply or foreign reset ended the active session. |
| `b44b0a4b` | Route · `recovers both delayed minutes across staggered wake events (%s)` | At `1f9377c0`, 5/399 failed. With a three-minute delay the cursor skipped from 5005 to 5007 while 5006 was still missing. |
| `657948eb` | Runs · `extends a first script while a separate input run waits (%s)` and `extends a late first result even if another script refused the same history size` | At `b44b0a4b`, 6/122 failed. One script waiting on inputs blocked the other after symbol and interval changes. The first correction failed 1/123 when a late script needed the same window another script had failed to extend. |
| `6a0b3f95` | Route · `retires temporary Pine work locally on Return (%s)` | At `657948eb`, 4/403 failed. When a recalculation landed before the candles, a late reset after Return sent one full run, one end and one hub unsubscribe, with the candle load pending or failed. |
| `cb32cec7` | Route · `keeps only an authorised Pine request on Focus reselection (%s)` | At `6a0b3f95`, 8/415 failed. Pending responses and busy retries survived a reader change or licence refusal, even though the candles and saved results were discarded. |
| `fbae73a5` | Route · `keeps only an authorised Pine request on Focus reselection (%s)` | At `cb32cec7`, 6/421 failed. Return before the series effect kept an old request subscribed, retried the temporary series or left a first run pending with no plot. |

### Turn 65 checks

Count each file once at its latest tested revision. Per-commit totals overlap. Keep all [turn 64 checks](#turn-64-checks) and prior filters.

**671/671** targeted tests passed in 12 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 rule. Both `tsc --noEmit` checks passed before each commit.

- `src/app/features/chart-analysis/pages/chart-analysis-page/` · `chart-analysis-page.editor.spec.ts` 10, `chart-analysis-page.live.spec.ts` 30, `chart-analysis-page.route.spec.ts` 421, `chart-analysis-page.runs.spec.ts` 123, `chart-catch-up.spec.ts` 9, `chart-scheduler.spec.ts` 3, `chart-session-store.spec.ts` 9.
- `src/app/features/chart-analysis/scripts/` · `live-bar.spec.ts` 27, `realtime-truth.spec.ts` 9, `script-settings.spec.ts` 14, `warm-sessions.spec.ts` 13.
- `src/app/features/chart-analysis/workspace/modes/` · `focus-session.spec.ts` 3.

**Measurements** · A prepend during a slow run extended once to 2,300 bars through 11:00 UTC with length 14. Continuous ticks allowed the 1,800-bar extension at 600 ms. With two scripts, the first extended while the second still showed length 7. The second reached 1,702 bars with length 14 at the same close. After a refusal, an unrelated late result reached 2,100 bars. Across four Focus controls no temporary history extension fired in five seconds. The next deliberate prepend extended once.

Late warm replies preserved sequence 5, close 3 and plot value 3. A valid catch-up to sequence 7 produced close and plot value 9. At a three-minute delay, visibility and reconnects at 59.900 and 0.050 s shared one settled read. A reconnect after 450 ms replaced a pending read once. Stored minutes 5006 and 5007 both recovered with the newer 5008 close still 1.37. Three unchanged reads stopped recovery when the earlier minute never arrived.

After Return, four replacement warm sessions with pending or failed candle loads caused zero added candle reads, full runs, ends or hub unsubscribes over ten simulated seconds. Cleanup waits for a later full run or page disposal. Eight reader-change and licence-refusal cases left zero candles, results or pending requests. Six temporary-series cases preserved the saved results without retrying the old series. Four same-reader controls, including account list changes, retained the requested retry on the original series. Each case used three candle reads.

**In progress and blocked** · Operator review and combined evidence are outstanding. The integrator owns the build, component tests including the three preview host cases, mocked browser checks, accessibility, visual comparison and performance. Require zero future data, non-allowlisted requests from display actions, exposure grabs, tickets, required overlaps, clipped selections, serious or critical axe findings and visual differences. Require 100% historical recovery and external counts, identical price, UTC and Pine hashes and p95 frame/placement/inspector ≤20/3/100 ms. Last compiled page size before the recovery menu was 21,492 bytes against 28 kB. HEAP owns the recorded +617,716 bytes over 20 minutes against no monotonic growth. No new combined measurements or completion marker.

## Turn 64 · included through `fa4c8e6c`

Seven code commits on `origin/wip/feat/chart-readability`. The chart still uses `chart-readability`. Editor and monitor previews share the source guard independently of chart flags. No flag default, order, storage or style changes.

**Review status** · The [11:35 and 11:50 instructions](OPERATOR.md) supersede the earlier lookahead rule. **Keep `03cdc973` and `b6089c77` on hold** pending the operator’s review of `85862a7e`. The separate preview change `fa4c8e6c` applies cleanly to `85862a7e` in a local three-way merge check. Keep `4415804c`, `d7bb9342`, `27717b10`, `3bc42ae2` and `9c08ecfb` together after `6fd20ed1`. Its twelve-change group from 11:17 and the `b04df4a0` plus `b5835298` pairing still apply.

| Increment | Code SHA | Targeted checks |
| --- | --- | --- |
| [C24 · Keep a replay step through a display change](READY-C24-pine-step-display.md) | `696423d59eb98c3548f4e6d51c3eec64e7396744` | 143/143 in 5 files |
| [C24 · Bound Pine requests and imported scripts](READY-C24-pine-request-sources.md) | `85862a7eb87829342a6b36923c747aef67e99333` | 131/131 in 5 files |
| [C24 · Release a pending Pine step on replay exit](READY-C24-exit-pine-step.md) | `2e861589d4669c9af90c31fd04bbef69a27fe5aa` | 169/169 in 6 files |
| [C24 and C39 · Local Pine cleanup on Return](READY-C24-C39-focus-pine-return.md) | `bb94b07790ea4f35d868e1807440591bff20573b` | 539/539 in 7 files |
| [C39 · Delayed feeds on visibility and hub reconnects](READY-C39-delayed-hub-return.md) | `9d096a9f9a198e7c4174b5be404a2a3bcb041277` | 409/409 in 4 files |
| [C24 and C25 · Keep a single calculation across a replay plot](READY-C24-C25-replay-inputs.md) | `905e551affbefbda99fe316175ce414e24f93f47` | 159/159 in 5 files |
| [C24 · Refuse unsafe Pine preview replay](READY-C24-pine-preview-source.md) | `fa4c8e6cbdec987fb7b2106e35a3af4c9737b5ed` | 148/148 in 4 files |

### Turn 64 reverse proof

Runs and Route refer to `chart-analysis-page.runs.spec.ts` and `chart-analysis-page.route.spec.ts`. Preview refers to `replay-session.spec.ts`. Counts in this table are from the failing runs unless marked as controls.

| Commit | Spec and filter | Before the fix |
| --- | --- | --- |
| `696423d5` | Runs · `keeps a replay step and the latest display settings without a full run (%s)` | At `566fde1a`, 2/78 failed. Hiding or restyling the indicator during a valid step caused one extra full run. |
| `85862a7e` | Runs · `chooses the Pine replay path for three steps with later history (%s)` | 7/81 failed on an archive of `b6089c77` with only test changes. Verified the production file byte for byte. Another symbol without lookahead, an import, a request after triple quotes with embedded quotes, a standalone security call, a comment and a string all started sessions. A lookahead name alone forced three full runs. |
| `2e861589` | Runs · `releases the live script on exit without a late replay fallback (%s)` | At `85862a7e`, 5/93 failed. The visible script refreshed zero times before the old reply and up to twice afterward. The hidden script sent a run. Selected-trade playback also received a late request. |
| `bb94b077` | Route · `retires temporary Pine work locally on Return (%s)` | At `2e861589`, 12/380 failed on symbol and interval changes. Pending work could rerun or send cleanup requests. After the initial fix 2/382 failed on warm reselection because the temporary session was still attached. |
| `9d096a9f` | Route · `recovers the minute open on %s at %i ms with %i minutes of feed delay` | Six additional controls passed on the existing implementation. Both hubs separately at 30.000 and 59.900 s, together before and after visibility at 59.900 s. No production change. |
| `905e551a` | Runs · `keeps a single set of inputs across the replay plot after an input failure (%s)` | At `9d096a9f`, 3/99 failed. A failed length change yielded ten 1s and two 14s in one plot, resetting kept obsolete inputs and a second failure advanced the old plot. |
| `fa4c8e6c` | Preview · `refuses to start, play or step with %s` and `refuses a replay bookmark with %s before opening a session` | At `905e551a`, 14/30 failed. Each of seven cases sent start and step requests on both paths. The first guard also failed 1/34 in `releases a retired session only on the transport that opened it` when two providers issued the same ID. |

### Turn 64 checks

Each file counts once at its latest tested revision. The per-commit counts overlap. Keep all [turn 63 checks](#turn-63-checks) and prior filters.

**697/697** targeted tests passed in 19 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 rule. Both `tsc --noEmit` checks passed before each commit.

- `src/app/features/chart-analysis/pages/chart-analysis-page/` · `chart-analysis-page.editor.spec.ts` 10, `chart-analysis-page.live.spec.ts` 30, `chart-analysis-page.route.spec.ts` 388, `chart-analysis-page.runs.spec.ts` 99, `chart-catch-up.spec.ts` 9, `chart-scheduler.spec.ts` 3, `chart-session-store.spec.ts` 9.
- `src/app/features/chart-analysis/replay/cut/` · `chart-projections.spec.ts` 9.
- `src/app/features/chart-analysis/replay/` · `replay-controller.c23.spec.ts` 10, `replay-isolation.spec.ts` 1, `replay-script-sessions.spec.ts` 7.
- `src/app/features/chart-analysis/scripts/` · `live-bar.spec.ts` 27, `realtime-truth.spec.ts` 9, `script-display.spec.ts` 14, `script-settings.spec.ts` 14, `warm-sessions.spec.ts` 13.
- `src/app/shared/pine-chart/api/` · `scripting-run.service.spec.ts` 8.
- `src/app/shared/pine-chart/replay/` · `replay-session.spec.ts` 34.
- `src/app/features/chart-analysis/workspace/modes/` · `focus-session.spec.ts` 3.

**Measurements** · With 20 candles loaded, each of five ordinary Pine controls opened one session, took three steps and ran zero times in full. Each of eleven restricted cases opened zero sessions and ran in full through 11:00, 12:00 and 13:00 UTC with exactly 11, 12 and 13 bars. Display changes preserved the 12-bar result and added zero full runs. An input mismatch used one bounded calculation and zero steps. On exit the visible script refreshed once before the old reply and the hidden script stayed at zero. A late answer added zero runs through 30 simulated seconds.

Across 14 Focus returns, ten simulated seconds added zero candle reads, full runs, opens, steps, stops, session ends or hub unsubscribes. An idle session can remain on the server until the next permitted cleanup. On a three-minute delayed feed, visibility and both hubs shared one settled read at 300 ms. One subsequent poll recovered the missing high, retained the newer close of 1.37 and ended polling for the next three minutes.

The preview guard refused seven starts and seven bookmark opens with zero session calls and the specified message in state. An ordinary indicator stepped five bars. A separate mocked service check made one explicit full run. Both preview hosts now share the chart’s source test. `RESTRICT_REPLAY_SOURCES` stays true until U185. This also affects source-less chart lab fixtures.

**Combined run** · Run `Pine replay controls in editor and monitor previews` and the script preview component cases. Check the exact status text from [the preview handoff](READY-C24-pine-preview-source.md) in both hosts, including a playing preview replaced by a script that imports a library. Verify zero replay calls and a usable full run. Compare ordinary and cross-symbol results against two different later histories. Exercise exit and re-entry, delayed Focus callbacks, a warm hub reconnect and teardown.

**In progress and blocked** · The integrator owns the combined build, components, mocked browser runs, visual comparisons, accessibility and timing measurements. The three new cases in `src/app/shared/pine-chart/replay/pine-replay.component.spec.ts` are type-checked and pending that run. The inline template parsed with zero errors. Operator approval and combined evidence are outstanding. Require zero future data, non-allowlisted requests from display actions, exposure grabs, tickets, required overlaps, clipped selections, serious or critical axe findings and visual differences. Require 100% historical recovery and external counts, unchanged price, UTC and Pine hashes and p95 frame/placement/inspector ≤20/3/100 ms. The last compiled page measurement before the recovery menu was 21,492 bytes against 28 kB. HEAP owns the recorded +617,716 bytes over 20 minutes against no monotonic growth. No new combined measurements or completion marker.

## Turn 63 · included through `9c08ecfb`

Eight commits are on `origin/wip/feat/chart-readability` under `chart-readability`. No changes to flag defaults, order paths, storage or styles.

**Review status** · The [11:17 decision](OPERATOR.md) lifts the hold on `6d6acf04`, `d58f6474` and `d28d84d4`. These ship only with all eight turn 62 changes and `6fd20ed1`. Keep `b5835298` with `b04df4a0`. **Hold `03cdc973`** pending review of its correction `b6089c77`. The intermediate change treated ordinary Pine prefetch as execution and forced a full run per step. The correction restores incremental replay when the source is known and excludes `lookahead_on`. The linked pause and remaining 11:17 changes await review.

| Increment | Code SHA | Targeted checks |
| --- | --- | --- |
| [C24 · Linked candle close at the tick clock](READY-C24-linked-tick-close.md) | `6fd20ed199801009386fd00ff18cfc505236fc82` | 421/421 in 6 files |
| [C24 · Bound Pine session reads in replay (held)](READY-C24-pine-session-window.md) | `03cdc9738ce9cea8633377d512e16cdfec187a4c` | 155/155 in 9 files |
| [C24 · Pause linked live scripts in replay](READY-C24-linked-pine-pause.md) | `4415804c455c43a8f9bf64bcc32fc51bb6797e09` | 561/561 in 8 files |
| [C24 · Reuse Pine sessions without lookahead](READY-C24-pine-safe-steps.md) | `b6089c77fd010a6bb8e7ad2ee590b406abe9e34b` | 146/146 in 6 files |
| [C24 · Keep the latest close on an interval switch](READY-C24-repeat-interval.md) | `d7bb9342988fd13768840383cb2f06f33b2a8230` | 390/390 in 4 files |
| [C24 · Explain why a Pine script is waiting](READY-C24-pine-wait-message.md) | `27717b1055e8b02d91a7f430caa292ff58e10d2a` | 95/95 in 4 files |
| [C24 · Price paper trades on the held symbol](READY-C24-held-paper-facts.md) | `3bc42ae2ca5f3d0d30d9509fadad170806a43c51` | 403/403 in 4 files |
| [C24 and C39 · Page wiring for tab return and linked Pine](READY-C24-C39-page-coverage.md) | `9c08ecfb716f22a6e99b0afecc87ee99a19d98da` | 530/530 in 6 files |

### Turn 63 reverse proof

Route and runs refer to `pages/chart-analysis-page/chart-analysis-page.route.spec.ts` and `pages/chart-analysis-page/chart-analysis-page.runs.spec.ts`. All times are UTC.

| Commit | Spec and filter | Failure before the change |
| --- | --- | --- |
| `6fd20ed1` | `replay/cut/information-cut.spec.ts` · `waits until the tick clock reaches the %s close for a candle and its indicator` and `does not fold the last unfinished minute into a linked candle at the preceding tick` | At `fc62c6d6`, 3/24 failed. Normal and session candles and indicators appeared 1 ms early. Changing the next minute changed the current linked fold. |
| `03cdc973` | runs · `bounds the incremental Pine window at the replay close (%s)` | At `6fd20ed1`, 3/58 failed. A 12:00 head prefetched through 20:00 and two mismatches started sessions. The mismatches must stay blocked. Under the 11:17 decision only the lookahead or unknown-source window needs bounding. The advance case now uses a real lookahead request. |
| `4415804c` | runs · `defers a live linked script during replay (%s)`, `retires a live linked answer %s the replay effect runs`, `preserves the linked live run during flag-off replay` | At `03cdc973` with the original effect extracted, 6/65 failed. Four replay cases still sent live runs and answers on both sides of the effect still landed. The flag-off control already passed. |
| `b6089c77` | runs · `chooses the Pine replay path for three steps with later history (%s)` | At `4415804c`, 3/72 failed. Ordinary source, a quoted token and a comment each produced three full runs and zero session steps. Lookahead, absent, blank and by-ID sources still take the bounded path. |
| `d7bb9342` | route · `selects the latest closed quarter hour when switching to a shorter interval in %s`, `honours a rewind in %s while the replacement candles are loading`, `keeps the 10:00 close across repeated 1h and 15m switches` | At `b6089c77`, 5/364 failed. Both shorter-interval clocks fell to 09:15, both rewinds to 08:15, and a page beginning at 09:45 triggered an unnecessary history read. The revised expectations follow the 11:17 decision. |
| `27717b10` | runs · `explains a pending %s switch on both script chips`, `waits for the selected candles even when the previous series closes during loading` | At `d7bb9342`, 3/74 failed. Both chips reported a missing first close while waiting for a symbol or interval. The reason also stayed stale after a held candle closed. |
| `3bc42ae2` | route · `prices a paper trade from the held candles during a symbol switch (%s)` | At `27717b10`, 2/367 failed with both candle transports mocked. While pending and after failure the old trade changed and a new simulated buy entered at 1.262 with stop 1.162 and target 1.462. The flag-off control passed. |
| `9c08ecfb` | route · `captures the tab return in the page before the settle delay crosses a minute` and runs · `withholds a linked Pine result until its last bar closes at the replay clock` | Test-only request. The page supplies its own wake callback and linked projections. Both behaviours already existed, with no product failure claimed. |

### Turn 63 checks

29 additional tests. Each file counts once at its latest successful run across the eight commits. The READY notes give the tests for each SHA.

**747/747** targeted tests passed in 25 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 rule. Both `tsc --noEmit` checks passed before each code commit. Paths start at `src/app/features/chart-analysis/`.

- `compare/` · `split-panels.spec.ts` 5.
- `datafeed/` · `instrument-facts.spec.ts` 16.
- `pages/chart-analysis-page/` · `chart-analysis-page.editor.spec.ts` 10, `chart-analysis-page.live.spec.ts` 30, `chart-analysis-page.route.spec.ts` 368, `chart-analysis-page.runs.spec.ts` 75, `chart-analysis-page.strategy.spec.ts` 5, `chart-catch-up.spec.ts` 9, `chart-linked-charts.spec.ts` 45, `chart-page-sections.spec.ts` 40, `chart-trade-timeline.spec.ts` 7.
- `replay/cut/` · `chart-projections.spec.ts` 9, `information-cut.spec.ts` 24.
- `replay/` · `paper-broker.spec.ts` 12, `replay-controller.c23.spec.ts` 10, `replay-controller.spec.ts` 8, `replay-cursor.spec.ts` 10, `replay-isolation.spec.ts` 1, `replay-navigation.spec.ts` 6, `replay-script-sessions.spec.ts` 7, `tick-replay.spec.ts` 8.
- `scripts/` · `live-bar.spec.ts` 27, `script-run-state.spec.ts` 6, `script-status.spec.ts` 5.
- `workspace/` · `chart-panels.spec.ts` 4.

**Measurements** · A tick one millisecond before a close now shows the earlier minute at 1.1 with volume 10 whether the future close is 1.2 or 7.5. Linked layers went 1 → 2 → 1 through the exact close and rewind with zero new script requests. Two late live responses were discarded. Each ordinary three-step replay used one session, three one-bar steps and zero full runs. Four lookahead or unknown-source cases each used zero sessions and full runs ending at 11:00, 12:00 and 13:00 UTC, with exactly 11, 12 and 13 bars.

A 1h → 15m → 1h round trip held 10:00 UTC in three reads including the initial load. Rewinding during loading kept 09:00. Pending and failed USDJPY reads kept the EURUSD paper entry at 1.25012 and P&L at −1.2 pips. The flag-off control retained 1.262. A tab return at 59.900 s captured the feed minute once before the 300 ms settle delay. One read recovered minute 5005 and two further minutes added no reads.

**In progress and blocked** · Combined evidence and operator approval are outstanding. The integrator owns the build, components, mocked browsers, visuals, accessibility and timings. No new combined measurements. Require zero future marks, writes from display controls, exposure grabs, tickets, required overlaps, clipped selections, serious or critical axe findings and visual differences. Require 100% history recovery and external counts, unchanged price, UTC and Pine hashes and p95 frame/placement/inspector ≤20/3/100 ms. The last compiled page measurement before the recovery menu was 21,492 bytes against 28 kB. HEAP owns the last recorded +617,716 bytes over 20 minutes against no monotonic growth. No P0/P1 completion marker.

Retain all earlier combined filters. In the mocked linked layout verify the replay tooltip, live pause and late responses on both sides of replay entry. Compare script outputs and step latency at identical heads with later history loaded. Check the two switch directions, pending and failed symbol loads, first-bar and selected-chart messages, paper values and delayed feed minute on return. Preserve all request and exposure guards.

## Turn 62 · included through `32a8423c`

All eight commits are on `origin/wip/feat/chart-readability` under `chart-readability`. The 10:35 work followed item 3 in `d28d84d4` with items 1, 2, 4 (including the 10:45 Pine case) and 5. The 10:36 recovery and 10:45 symbol follow-ups came next. The final commit covers a successful load when replay changed during the request. No changes to flag defaults, order paths, storage, styles or lab implementation.

| Increment | Code SHA | Targeted checks |
| --- | --- | --- |
| [C24 first-close limits](READY-C24-first-clock-limits.md) | `b62847283eaf46bbf6725adfdcf1fa646feafd60` | 450/450 in 8 files |
| [C24 resume Pine](READY-C24-resume-pine.md) | `199352bbb5dbfe83b948b25505b0d8c57625c54b` | 482/482 in 11 files |
| [C24 interval switch](READY-C24-replay-switch-clock.md) | `3844202a843f57ddd874fc228d1b64e23e252754` | 403/403 in 9 files |
| [C24 Pine report cutoff](READY-C24-pine-close-boundary.md) | `6f5a861e20f89ec3d354364938ccb182caf977f1` | 478/478 in 8 files |
| [C24 assistant paper step](READY-C24-paper-step.md) | `e276732fc8d82d58c40b59b392e5e61b125f87d6` | 478/478 in 7 files |
| [C39 minute open at return](READY-C39-open-minute.md) | `e02422a67349129910573c2d65acc0bbfcf8b820` | 664/664 in 9 files |
| [C24 held symbol](READY-C24-held-symbol.md) | `d556c67443902c8f87fec62be460943d72ea8c85` | 398/398 in 7 files |
| [C24 replay during a load](READY-C24-replay-during-load.md) | `32a8423cf6df2cd4775a4263fe05bca3a90e128f` | 476/476 in 11 files |

### Turn 62 reverse proof

The route and runs filters are in `pages/chart-analysis-page/chart-analysis-page.route.spec.ts` and `pages/chart-analysis-page/chart-analysis-page.runs.spec.ts`. Where the page's callbacks had to be exposed to the test fixture, the failing run used the original callbacks extracted unchanged. All times are UTC.

| Commit | Spec and filter | Failure before the change |
| --- | --- | --- |
| `b6284728` | route · `limits selections, results and overlays to the first tick clock (%s)` and `withholds editor error and Tester trade jumps until their first bar closes` | At `a8df0949` 5/335 failed. Four recording states admitted a selection beyond 10:40 and trial bands through 11:00. Both jump helpers allowed the first unfinished hour. Added an empty-history control. |
| `199352bb` | runs · `resumes each stopped script once %s` and `resumes a first run without a switch and never restarts a removed script` | At `b6284728` 7/49 failed. Six symbol or interval changes sent zero of two expected requests. Without a switch the initial run stayed stopped. Three more controls check replacement, supersession and delayed responses. |
| `3844202a` | route · `selects a closed hour on a longer interval in %s` and `withholds the unfinished first hour until older bars arrive (%s)` | At `199352bb` 7/345 failed. Both 15m → 1h cases advanced 10:30 to 11:00. In five cases the first full hour appeared with no earlier read. The shorter-interval controls kept their opening. |
| `6f5a861e` | route · `keeps the %sm Tester cutoff while %sm candles load or fail` and `replay/cut/chart-projections.spec.ts` · `requires the last Pine candle to have closed at the tick clock, including session ends` | At `3844202a` 2/347 route cases showed the replacement report during loading and after failure. 1/9 projection cases admitted a late close. The request controls in runs · `sends no strategy requests for a %sm to %sm switch while older candles are held` already passed with `199352bb`. |
| `e276732f` | route · `refuses multi-bar assistant steps without filling an open tick trade from a future bar` and `chart-commands.spec.ts` · `reports a refused tick step instead of claiming a successful bar move` | At `6f5a861e` 1/348 route cases closed the paper trade at 91 in the 11:00 candle while the clock stayed at 10:40. 1/61 command cases reported success despite refusal. |
| `e02422a6` | route · `recovers the minute open on %s at %i ms with %i minutes of feed delay` and `bounds an unstored wake minute even with later closes (tick %s)` | At `e276732f` 7/355 failed. Recovery ended after two reads, omitting the third read needed to recover the stored minute. The boundary fixture sends the next live price 500 ms into minute 5007 even if the settle delay crossed the boundary. |
| `d556c674` | route · `reads %s for the held symbol while the replacement is %s` | At `e02422a6` 4/359 failed. USDJPY supplied the minute bars and tick tape for held EURUSD candles while pending and after failure. A stepped bid was 150.01 and the selected EURUSD source was missing. |
| `32a8423c` | route · `honours a rewind in %s while the replacement candles are loading` and `drops the %s recording when replay starts during a symbol load` | At `d556c674` 4/363 failed. The replacement used the pre-rewind 09:00 opening instead of 08:00. A loaded or outstanding EURUSD tape reached the new USDJPY view if replay started after dispatch. |

### Turn 62 checks

48 additional cases. The counts below use the most recent successful run for each file across the eight commits. The individual READY notes identify which files ran on each revision. Both app and spec type checks passed before each code commit.

**1024/1024** targeted tests passed in 33 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 rule. Both `tsc --noEmit` checks passed before the commit. Paths start at `src/app/features/chart-analysis/`.

- `./` · `chart-commands.spec.ts` 61.
- `datafeed/` · `candle-recovery-pages.spec.ts` 16, `forming-bar.spec.ts` 15.
- `lab/overlays/` · `overlay-geometry.spec.ts` 7.
- `lab/results/` · `results-model.spec.ts` 11.
- `lab/selection/` · `selection.spec.ts` 10.
- `pages/chart-analysis-page/` · `chart-analysis-page.editor.spec.ts` 10, `chart-analysis-page.history.spec.ts` 4, `chart-analysis-page.live.spec.ts` 30, `chart-analysis-page.route.spec.ts` 363, `chart-analysis-page.runs.spec.ts` 54, `chart-analysis-page.strategy.spec.ts` 5, `chart-candle-recovery.spec.ts` 132, `chart-catch-up.spec.ts` 9, `chart-page-sections.spec.ts` 40, `chart-scheduler.spec.ts` 3, `chart-session-store.spec.ts` 9, `chart-synthetic-recovery.spec.ts` 95.
- `replay/cut/` · `chart-projections.spec.ts` 9, `information-cut.spec.ts` 21.
- `replay/` · `paper-broker.spec.ts` 12, `replay-controller.c23.spec.ts` 10, `replay-controller.spec.ts` 8, `replay-cursor.spec.ts` 10, `replay-isolation.spec.ts` 1, `replay-navigation.spec.ts` 6, `replay-script-sessions.spec.ts` 7, `tick-replay.spec.ts` 8.
- `scripts/diagnostics/` · `bar-jump.spec.ts` 17.
- `scripts/` · `live-bar.spec.ts` 27, `script-run-state.spec.ts` 6, `script-status.spec.ts` 5.
- `workspace/modes/` · `focus-session.spec.ts` 3.

**Measurements** · At 10:40 UTC with zero closed bars, 4/4 recording states refused a later selection. The first editor and Tester bar jumps waited for 11:00. Six symbol and interval cases resumed exactly two scripts once each, with zero early requests. While switching from 15m to 1h at 10:20, zero replacement reports were eligible and zero strategy reads ran on held candles. At 10:30 the last closed hour opened at 09:00. The shorter-interval control kept the original opening. When history cannot provide a predecessor the chart pauses without a made-up close. In tick mode both directions of a two-bar assistant step were refused. The open paper trade filled only on the next recorded tick, 2 ms later.

At return, storage restored minute 5006 including its 1.05206 high and the 5007 live close stayed 1.37. Missing storage stopped after three unchanged successful reads. EURUSD replay advanced from 1.25 to 1.26 with zero USDJPY ticks or finer candles on held bars. No EURUSD recording crossed the successful USDJPY load, even when replay started during it. A rewind to 09:00 during a shorter-interval load preserved the 08:00 opening and ended at 08:15.

**In progress and blocked** · The operator accepted `d28d84d4` at 10:45. It remains held with `6d6acf04` and `d58f6474` until review of the first-close limits and script resumption. The 10:36 approval of `b5835298` with `b04df4a0` applies only to the pair. The new changes await review. No new combined measurements. The integrator owns the build, component tests, mocked browsers, Pine output hashes, axe, visuals and performance. The combined gates still require 100% recoverable history and external counts, visible exposure, unchanged prices, UTC and Pine output, zero future marks, unapproved requests, grabs or tickets, zero serious or critical axe findings, exact visuals and p95 frame/placement/inspector ≤20/3/100 ms. The last compiled page size before the recovery menu was 21,492 bytes against 28 kB. HEAP owns +617,716 bytes over 20 minutes against no monotonic growth. P0 and P1 combined evidence and approval remain open.

Retain the earlier combined filters. In the mocked browser run, check editor and Tester bar jumps before the first close, stopped script messages and request counts through both switch directions, an older page that never supplies a closed bar, assistant refusal with an open paper trade, and 1m return near a delayed quote boundary. Confirm that a symbol load cannot mix ticks or finer bars in either direction and that no display control sends a write.

## Turn 61 · included through `d28d84d4`

Two changes on `origin/wip/feat/chart-readability`, both behind `chart-readability`. The 10:20 items ran in order 1, 3, 2. The operator accepted the M1 pair at 10:36. The earlier first-bar pair remains held. Flag defaults and live order paths are unchanged.

| Increment | Code SHA | Targeted checks |
| --- | --- | --- |
| [C39 stalled one-minute recovery](READY-C39-stalled-minute.md) | `b04df4a002d58dfe75a34ba1b4d82f51901ae684` · only with `b5835298` | 818/818 in 17 files |
| [C24 held interval](READY-C24-held-interval.md) | `d28d84d41e5a0363b89125122412c3629268feac` · includes the 10:35 item 3 first-bar case | 516/516 in 19 files |
| [C24 first-bar](READY-C24-first-tick.md) and [Pine](READY-C24-pine-before-first-close.md) recheck | `6d6acf04` and `d58f6474` together with both changes above | 466/466 in 9 files at `d28d84d4` |

### Turn 61 reverse proof

All the new cases ran in `pages/chart-analysis-page/chart-analysis-page.route.spec.ts`. The M1 fixture uses the scheduled job and the candle reader. The replay tests use deferred responses and the session, replay and page methods.

| Commit | Test filter | Before the fix |
| --- | --- | --- |
| `b04df4a0` | `stops after three unchanged reads without confirming 5001, then recovers on reconnect` | On `67a1c425` a fifth read followed the initial progress and three stalls. |
| `b04df4a0` | `counts only successful reads when 5001 %s on the third` | A seventh read followed six attempts including one 500 and one null answer. The close arriving on the third success already passed. |
| `b04df4a0` | `allows three more unchanged reads after %s` | All five resets sent another read. Together 7/319 failed. |
| `d28d84d4` | `keeps the %sm replay head and reload anchor through pending and failed %sm loads` | On `b04df4a0` the 1h chart at 10:40 UTC showed the complete 10:00 bar while 15m was pending and after failure. Pine admitted that bar. The inverse lost the closed 10:00 bar. Both retry anchors were wrong. |
| `d28d84d4` | `uses the held %sm bar ends for bar mode and tick seeks during a %sm load` | The 10:00 end changed between 10:15 and 11:00 in both directions before any new bars arrived. |
| `d28d84d4` | `keeps the first hour provisional through a failed 15m switch with the recording %s` | All five recordings exposed the unfinished first candle. Together 9/328 failed. Two source controls for both flag states brought the final count to 330. |

### Turn 61 checks

**1085/1085** targeted tests passed in 36 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 rule. The app and spec type checks passed with `tsc --noEmit` before the commit. Paths start at `src/app/features/chart-analysis/`.

- `datafeed/` · `aggregate.spec.ts` 10, `candle-feed.spec.ts` 49, `candle-reader.spec.ts` 21, `candle-recovery-pages.spec.ts` 16, `forming-bar.spec.ts` 15, `live-tick.spec.ts` 7, `minute-prints.spec.ts` 3.
- `datafeed/quality/` · `request-sequencer.spec.ts` 15.
- `pages/chart-analysis-page/` · `chart-analysis-page.history.spec.ts` 4, `chart-analysis-page.live.spec.ts` 30, `chart-analysis-page.route.spec.ts` 330, `chart-analysis-page.runs.spec.ts` 41, `chart-candle-recovery.spec.ts` 132, `chart-catch-up.spec.ts` 9, `chart-page-sections.spec.ts` 40, `chart-scheduler.spec.ts` 3, `chart-secondary-recovery.spec.ts` 82, `chart-session-store.spec.ts` 9, `chart-synthetic-recovery.spec.ts` 95.
- `replay/cut/` · `chart-projections.spec.ts` 8, `information-cut.spec.ts` 21.
- `replay/` · `paper-broker.spec.ts` 12, `replay-bookmarks.spec.ts` 4, `replay-controller.c23.spec.ts` 10, `replay-controller.spec.ts` 8, `replay-cursor.spec.ts` 10, `replay-isolation.spec.ts` 1, `replay-navigation.spec.ts` 6, `replay-script-sessions.spec.ts` 7, `replay-selection.spec.ts` 4, `replay-status.spec.ts` 4, `tick-replay.spec.ts` 8.
- `scripts/` · `live-bar.spec.ts` 27, `script-renderer.spec.ts` 36, `script-status.spec.ts` 5.
- `workspace/modes/` · `focus-session.spec.ts` 3.

**First-bar recheck** · The [turn 60 reverse proof](#turn-60-reverse-proof) still applies. Reran the page route and runs specs, `replay-controller`, `tick-replay`, `chart-projections`, `live-bar`, `script-status`, `script-renderer` and `focus-session`. Before the first close the chart exposed no stored first candle or Pine result. Turning Ticks off waited for the user's step. Focus Return added no history reads. These checks cover the chart and Pine requests before the close. The lab cutoff and automatic script resumption are separate outstanding cases.

**Combined mocked checks** · Keep prior filters and the 19 new cases. Check the provisional minute, stored OHLC and live prices after a gap and reconnect. Check replay view, linked panes, Pine and status through pending and failed 1h ↔ 15m switches with both flag states. Capture request counts and rendered output. Builds, component tests, browsers, Linux images, axe and performance remain with the integrator.

**Review queue** · The 10:35 and 10:36 notes arrived during this turn. Item 3 is implemented here. Keep `6d6acf04` and `d58f6474` together and held for items 1 and 2. Next address finite replay limits for the lab and editor/tester, script resumption after a switch, forward movement on a successful longer-interval load, assistant multi-step paper fills, then recovery of the minute open at tab return or reconnect. Keep `b5835298` with `b04df4a0` and `d0399b9d` with `2732307c` and `66749807`.

## Turn 60 · included through `d58f6474`

Two C24 commits on `origin/wip/feat/chart-readability` cover the first-bar item from turn 59. Review them together behind `chart-readability`. Both preserve flag defaults and live order paths. The operator's 10:20 review arrived during this work and sets the next turn's order. `b5835298` remains held.

| Increment | Code SHA | Targeted checks |
| --- | --- | --- |
| [Pine before the first close](READY-C24-pine-before-first-close.md) | `6d6acf04403e67ec24f45a1beded3459d01bbee7` | 424/424 in 10 files |
| [Tick replay before the first close](READY-C24-first-tick.md) | `d58f6474c48d257f80beb742a10f5a56eb680ac0` | 511/511 in 19 files |

### Turn 60 reverse proof

All paths below are under `pages/chart-analysis-page/`. New cases were run against the parent code for each fix. The run spec gained four cases and the route spec gained 30.

| Fix | Test filter | Result before the fix |
| --- | --- | --- |
| `6d6acf04` | `chart-analysis-page.runs.spec.ts` · `never sends a live Pine run before the first replay close (%s)` | 3/41 failed on `52faffdc`. Explicit and quiet runs each sent a request without a cutoff. A busy answer retried without a cutoff 1,500 ms later. The flag-off control passed. |
| `d58f6474` | `chart-analysis-page.route.spec.ts` · `ignores the stored first bar and future ticks with the recording %s` | On `6d6acf04` all five states showed the complete stored candle or counted it as closed. |
| `d58f6474` | `requires a forward step to leave Ticks before the first close (%s)` | All five exposed the candle closing at 11:00 when Ticks was pressed at 10:40. |
| `d58f6474` | `a %s jump to the first opening cancels a pending switch to bars` | Three failures. Bookmark, decision and fill jumps lost the tick clock at the first open. |
| `d58f6474` | `restores the first tick clock without revealing the full bar or rereading history (%s)` | Ten failures. Switching symbols or intervals replaced the exact tick cutoff with a bar cutoff. See the READY note for the original filter wording. Together 23/307 failed before the fix. Four additional controls cover cancellation, delayed recording completion and the one-bar minimum. |

### Turn 60 checks

Counts use each file's latest passing run once. Both type checks ran before every commit. The initial filter `scripts/script-layers.spec.ts` matched no file. The existing layer assertions in `scripts/script-status.spec.ts` and `scripts/script-renderer.spec.ts` ran instead.

**579/579** targeted tests passed in 22 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 rule. The app and spec type checks passed with `tsc --noEmit` before the commit. Paths start at `src/app/features/chart-analysis/`.

- `pages/chart-analysis-page/` · `chart-analysis-page.history.spec.ts` 4, `chart-analysis-page.route.spec.ts` 311, `chart-analysis-page.runs.spec.ts` 41, `chart-page-sections.spec.ts` 40, `chart-session-store.spec.ts` 9.
- `replay/cut/` · `chart-projections.spec.ts` 8, `information-cut.spec.ts` 21.
- `replay/` · `paper-broker.spec.ts` 12, `replay-bookmarks.spec.ts` 4, `replay-controller.c23.spec.ts` 10, `replay-controller.spec.ts` 8, `replay-cursor.spec.ts` 10, `replay-isolation.spec.ts` 1, `replay-navigation.spec.ts` 6, `replay-script-sessions.spec.ts` 7, `replay-selection.spec.ts` 4, `replay-status.spec.ts` 4, `tick-replay.spec.ts` 8.
- `scripts/` · `live-bar.spec.ts` 27, `script-renderer.spec.ts` 36, `script-status.spec.ts` 5.
- `workspace/modes/` · `focus-session.spec.ts` 3.

**Combined mocked checks** · Retain previous filters. Compare the first bar at its opening, within it and exactly at its close with changed future prices. Check both flag states, no visible future candle, no Pine result or unbounded request before the first close, one explicit step to a whole bar and full recovery on replay exit. Check a tape that arrives after Return, cancellation, lost permission, linked panes and the keyboard journey. The new checks use page doubles and simulated recording transports. The integrator still owns rendered output, request capture and the combined gates.

**Next-turn review** · The operator accepted the other turn 58–59 changes and requires `d0399b9d` with `2732307c` and `66749807`. Apply the 10:20 list in order 1, 3, 2. Cap stalled one-minute recovery before releasing `b5835298`. Use the held interval while a new load is pending or failed. Then recheck the first-bar changes here against that fix.

## Turn 59 · included through `66749807`

Five C39 changes on `origin/wip/feat/chart-readability` for review. The first three answer the 09:53 note in order. Review `d0399b9d` with the navigation and UTC fixes. Keep `a267357a` together with `5594dc41`. These changes use `chart-readability` and leave flag defaults and all order paths unchanged.

| Increment | Code SHA | Targeted checks |
| --- | --- | --- |
| [Date and replay loads](READY-C39-date-replay-navigation.md) | `2732307ce253937ec25f65820dcda69209e6984e` | 693/693 in 15 files |
| [Focus results and spread note](READY-C39-focus-pine-note.md) | `058774db2500e79b64b952a7c0ff1dba0686abeb` | 443/443 in 9 files |
| [Tick replay interval](READY-C39-focus-tick-interval.md) | `8cd849ee8a37fd337467b098542e9126e6e2067d` | 399/399 in 13 files |
| [Delayed one-minute close](READY-C39-minute-delayed-close.md) | `b58352986e98d4a09df01d723bc4026cd3f76fd6` | 807/807 in 21 files |
| [Queued calendar date](READY-C39-queued-date-clock.md) | `667498076a644cc5bd1defe017a654d7b90112cb` | **460/460** in 16 files |

### Turn 59 reverse proof

Each failure was observed in `pages/chart-analysis-page/chart-analysis-page.route.spec.ts` with new tests on the parent revision before applying its fix. The file gained 41 cases.

| Fix | Failing test filter | What failed |
| --- | --- | --- |
| `2732307c` | `uses retained candles for %s after a 500 refresh` | On `c27e0741`, date and replay ignored the retained bars. |
| `2732307c` | `applies a queued %s once the first candles arrive`, `keeps the first date across %s` | No range applied after the first load or an account retry. |
| `2732307c` | `continues %s paging when the account list fills and warns at the oldest bar` | Both actions stopped instead of applying a range and one warning. In all, 8/253 failed before the fix. Five more controls were added after this run. |
| `058774db` | `restores the Pine result at the held replay head after %s inside Focus` | On `2732307c`, both series switches lost results on forward, back, start and reselect. The restored output could still end at 06:00 after stepping to 08:00 or back to 04:00. |
| `058774db` | `keeps the last accepted spread note with the candles after a failed Focus refresh` | The note lost one carried GBPUSD bar. Together 9/267 failed. |
| `8cd849ee` | `with the recording %s restores only closed bars from %sm after visiting %sm` | On `058774db`, 4/271 failed. At 10:40 a loading or failed recording exposed the hourly close at 11:00 or lost the 10:15 close in reverse. |
| `b5835298` | `recovers a missing tick-only minute after a later close arrived first (%s)` | On `8cd849ee`, 5/279 failed. The retry stopped a poll early after a later closed row, including across replay and reconnect. |
| `66749807` | `keeps the requested UTC instant when the chart clock changes before a queued %s` | On `b5835298`, 1/281 failed. Both range edges moved 14,400,000 ms early on a queued date. Replay kept the intended UTC. |

### Turn 59 checks

Counts use the latest successful run of each file once across the five commits. Both type checks ran before every commit.

**961/961** targeted tests passed in 33 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 rule. Both `tsc --noEmit` checks passed with `tsconfig.app.json` and `tsconfig.spec.json`. Paths start at `src/app/features/chart-analysis/`.

- `compare/` · `synthetic.spec.ts` 7.
- `datafeed/` · `aggregate.spec.ts` 10, `candle-feed.spec.ts` 49, `candle-reader.spec.ts` 21, `candle-recovery-pages.spec.ts` 16, `forming-bar.spec.ts` 15, `live-tick.spec.ts` 7, `live-tick.wick.spec.ts` 7, `minute-prints.spec.ts` 3.
- `datafeed/quality/` · `request-sequencer.spec.ts` 15.
- `pages/chart-analysis-page/` · `chart-analysis-page.history.spec.ts` 4, `chart-analysis-page.live.spec.ts` 30, `chart-analysis-page.route.spec.ts` 281, `chart-analysis-page.runs.spec.ts` 37, `chart-candle-recovery.spec.ts` 132, `chart-catch-up.spec.ts` 9, `chart-page-sections.spec.ts` 40, `chart-scheduler.spec.ts` 3, `chart-secondary-recovery.spec.ts` 82, `chart-session-store.spec.ts` 9, `chart-synthetic-recovery.spec.ts` 95, `secondary-candle-reader.spec.ts` 3.
- `replay/cut/` · `chart-projections.spec.ts` 8, `information-cut.spec.ts` 21.
- `replay/` · `replay-controller.c23.spec.ts` 10, `replay-controller.spec.ts` 8, `replay-cursor.spec.ts` 10, `replay-isolation.spec.ts` 1, `replay-navigation.spec.ts` 6, `replay-script-sessions.spec.ts` 7, `replay-status.spec.ts` 4, `tick-replay.spec.ts` 8.
- `workspace/modes/` · `focus-session.spec.ts` 3.

**Combined mocked checks** · Keep previous filters. Exercise both flag states. Choose a date and replay start on a slow first load, after a 500 and during account updates. Change the clock before the first bars arrive. Verify the UTC target and history warnings. In Focus, step replay both ways, switch and Return. Check exact Pine hashes, spread text and no new Pine, candle or recording requests from Return. Repeat 1h ↔ 15m with missing and loaded recordings. Withhold a real 1m close while showing its successor and then restore it. Verify the confirmed cursor, uninterrupted pricing, quiet polling and access loss. Keep the exposure, order, visual, accessibility and timing gates.

## Turn 58 · included through `a1a72db1`

Three C39 commits on `origin/wip/feat/chart-readability` for operator review, in order. All use `chart-readability`. The flag-off path and all trading controls remain unchanged.

1. [One scheduled read on wake](READY-C39-focus-wake.md) · `b3b4abef215a14d68041be81eb3d8ff90ee46c74` · 629/629 across 12 files.
2. [Access between minute pages](READY-C39-minute-page-access.md) · `434a63966b71237f6a073e933fe826e28c37f842` · 830/830 across 25 files.
3. [Retry after interruption](READY-C39-minute-reconnect-retry.md) · `a1a72db14c6dc61064d5bc8d74d325bfc2fb8456` · 860/860 across 27 files, including the preceding sets.

| Finding | Commit | Test name and result before the change |
| --- | --- | --- |
| Overdue poll and wake | `b3b4abef` | `waits for one settled read when the minute poll coincides with %s` · On `686af3c0`, 4/216 failed. A minute read had already started at 299 ms for tab show, show with both hubs, and each reconnect separately. |
| Main chart requesting another page | `434a6396` | `sends no second minute page if %s changes before the cancellation effect runs` · On `b3b4abef`, 6/230 failed. Changing reader, permission, destruction state, replay, symbol or interval produced four transport calls including both initial loads. Three were expected. |
| Shared chart requesting another page | `434a6396` | `chart-secondary-recovery.spec.ts` · `rechecks the split and comparison before paging again after a change of %s` · On `b3b4abef`, 3/82 failed. Two requests left after permission loss, reader change or removal of both owners. One was expected. A remaining comparison still completed. |
| A second interruption | `a1a72db1` | `retries a failed %s catch-up after the original Focus gap was already filled` · On `434a6396`, a 500 after tab show or either reconnect left the read count at two. The next minute now retries once at the original cursor. |
| Account list | `a1a72db1` | `keeps a reconnect read across an account update after the Focus gap was filled` · The update unsubscribed the minute transport even though its reader still held access. |
| First page without Focus | `a1a72db1` | `retries an incomplete 1m catch-up that began %s initial history without Focus` · The catch-up made one attempt whether it started before or after the main page. Both timings now retry on the next poll. Together 6/240 failed on `434a6396`. |

Unless named otherwise the cases are in `chart-analysis-page.route.spec.ts`. There are 32 additional tests, 28 in that file and four in `chart-secondary-recovery.spec.ts`. The READY notes list exact filters for each commit.

**860/860** targeted tests in 27 files passed. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 operator rule. Both `tsc --noEmit` checks passed with `tsconfig.app.json` and `tsconfig.spec.json` before the code commit. Paths start at `src/app/features/chart-analysis/`.

- `pages/chart-analysis-page/` · `chart-analysis-page.compare.spec.ts` 20, `chart-analysis-page.history.spec.ts` 4, `chart-analysis-page.live.spec.ts` 30, `chart-analysis-page.route.spec.ts` 240, `chart-candle-recovery.spec.ts` 132, `chart-catch-up.spec.ts` 9, `chart-scheduler.spec.ts` 3, `chart-secondary-recovery.spec.ts` 82, `chart-session-store.spec.ts` 9, `chart-synthetic-recovery.spec.ts` 95, `secondary-candle-reader.spec.ts` 3.
- `datafeed/` · `aggregate.spec.ts` 10, `candle-feed.spec.ts` 49, `candle-reader.spec.ts` 21, `candle-recovery-pages.spec.ts` 16, `feed-age.spec.ts` 10, `forming-bar.spec.ts` 15, `live-tick.spec.ts` 7, `live-tick.wick.spec.ts` 7, `minute-prints.spec.ts` 3, `session-bars.spec.ts` 32, `session-calendar.spec.ts` 20.
- `workspace/modes/` · `focus-session.spec.ts` 3.
- `datafeed/quality/` · `request-sequencer.spec.ts` 15.
- `compare/` · `synthetic.spec.ts` 7.
- `replay/` · `replay-controller.c23.spec.ts` 10, `replay-controller.spec.ts` 8.

**Combined mocked checks** · Retain earlier filters. With both flags, allow a tab to miss two minute deadlines, then show it as both hubs reconnect. Repeat around a minute boundary. With readability enabled verify zero candle reads from Return, one settled catch-up, uninterrupted live prices, no partial history and a retry on the next visible live poll after a 500. Change the signed-in reader or revoke access while the first full page is arriving. Check that no continuation starts. Separately change only the account list and close just one of two owners. Check exposure and trading hours independently. Retain the price, UTC, Pine, replay, order-safety, visual and timing checks.

## Turn 57 · included through `5a97bd36`

Both items in the operator’s 09:15 review are ready for review on `origin/wip/feat/chart-readability`. The earlier combined filters still apply.

1. [Refresh inside Focus](READY-C39-focus-refreshed-series.md) · `17464d0e04c23f5c76dea1f43d592e8ce70358a0` · 564/564 across 15 files.
2. [1m after Return](READY-C39-focus-minute-poll.md) · `5a97bd36a1cff69c9c59cb6aed7b06ba72783140` · 776/776 across 25 files, including the preceding set.

| Finding | Commit | Test name in `chart-analysis-page.route.spec.ts` and reverse proof |
| --- | --- | --- |
| 09:15 item 1 · Real candles | `17464d0e` | `restores the last accepted candles, cursor and print (refresh %s)`. On `371ba7db` the 1m, 1h and 4h accepted cases returned the older array. The failed and pending controls passed. |
| Spread legs | `17464d0e` | `restores both spread legs and their independent clocks (refresh %s)`. The accepted refresh returned the pre-refresh spread. Both controls passed. |
| Repeated refreshes | `17464d0e` | `holds the latest replay head and history boundary through repeated refreshes and a final 500`. A switch of symbol or interval returned a 06:00 UTC cutoff instead of 10:00. Together 6/197 failed on `371ba7db`. |
| 09:15 item 2 · Missed minutes | `5a97bd36` | `fills the three missed minutes from the confirmed cursor once and keeps the newer live close`. On `17464d0e` the first routine poll sent zero reads from 08:00:00.001. |
| Retry | `5a97bd36` | `retries failed and incomplete reads at the same cursor and shares overlapping polls`. The first two polls never reached the reader. |
| Account list | `5a97bd36` | `keeps the same reader’s minutes when the account list fills %s`. Neither the before nor during case read minutes. With the first fix, the before-effects case still left the cursor at 08:00 instead of 08:03, failing 1/212. |
| Repeated Return | `5a97bd36` | `ignores an interrupted poll even after a second Return to the same symbol`. The first read never started. Together 5/207 failed on `17464d0e`. |

**Checks** · 29 new page cases, including 14 for item 1 and 15 for item 2. Controls cover a changed reader, permission loss, page destruction, replay, reconnect, a quiet market, a new load and a changed symbol. The two READY notes list each commit’s exact filters.

**776/776** targeted tests in 25 files passed. Each ran separately with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Paths are relative to `src/app/features/chart-analysis/`. Both `tsc --noEmit` checks passed with `tsconfig.app.json` and `tsconfig.spec.json` before the commit.

- `pages/chart-analysis-page/` · `chart-analysis-page.route.spec.ts` 212, `chart-candle-recovery.spec.ts` 132, `chart-session-store.spec.ts` 9, `chart-synthetic-recovery.spec.ts` 95, `chart-analysis-page.live.spec.ts` 30, `chart-analysis-page.history.spec.ts` 4, `chart-catch-up.spec.ts` 9, `chart-secondary-recovery.spec.ts` 78, `secondary-candle-reader.spec.ts` 3, `chart-analysis-page.compare.spec.ts` 20.
- `datafeed/` · `aggregate.spec.ts` 10, `quality/request-sequencer.spec.ts` 15, `session-bars.spec.ts` 32, `minute-prints.spec.ts` 3, `candle-reader.spec.ts` 21, `candle-recovery-pages.spec.ts` 16, `forming-bar.spec.ts` 15, `live-tick.spec.ts` 7, `live-tick.wick.spec.ts` 7, `feed-age.spec.ts` 10, `session-calendar.spec.ts` 20.
- `workspace/` · `modes/focus-session.spec.ts` 3.
- `compare/` · `synthetic.spec.ts` 7.
- `replay/` · `replay-controller.spec.ts` 8, `replay-controller.c23.spec.ts` 10.

**Combined gate** · Refresh EURUSD inside Focus, let a newer price arrive, switch to USDJPY and Return. Repeat after failure, with a spread, and after two successful refreshes followed by a 500 in replay. Verify the latest accepted bars, leg clocks, history boundary, UTC cutoff, exposure, price and Pine hashes. On 1m, allow three minutes to pass while away. Push a fresh price on Return. Verify no new candle read on Return, one recovery at the next poll and none at the following poll. Include account loading, revoked access, interrupted transport and both flag states. Retain the independent trading-hours check.

## Turn 56 · included through `5594dc41`

Pushed in order to `origin/wip/feat/chart-readability`. Review the replay changes together. The last commit covers steps and play timers that were already running. The 09:15 operator note accepted the turn 55 group and schedules two independent fixes for turn 57.

1. `8eabd6b1be1c6369a11db47db4da62d8096c9fda` · 483/483 in 8 files.
2. `d0399b9d9f2f3b417e2e4e184d44f7a125947914` · 584/584 in 14 files.
3. `a267357abdb5a089f7f6c8c51b1bd2ab2acbf307` · 715/715 in 22 files.
4. `5594dc4104636cf2276651cab2025d2209212de1` · 318/318 in 14 files.

| Finding | Commit | Test name and reverse proof |
| --- | --- | --- |
| [Host acknowledgement](READY-C39-focus-scroll.md) | `8eabd6b1` | `chart-analysis-page.route.spec.ts` · `releases the host on Return during a temporary history page (%s reader)`. On `27cbe02f`, 4/153 failed. Zero callbacks for both reader states after both kinds of switch. Both late original-page controls passed. |
| [Jump paging](READY-C39-focus-navigation.md) | `d0399b9d` | `chart-analysis-page.route.spec.ts` · `abandons %s and its follow-up reads when Return cancels the temporary page`. On `8eabd6b1`, date, replay start and replay re-anchor each made a fourth candle read on both switches. |
| Same series after Return | `d0399b9d` | `chart-analysis-page.route.spec.ts` · `ignores a pending replay start after the same selection and reader come back`. Both late original responses started replay. |
| Reader loss | `d0399b9d` | `chart-analysis-page.route.spec.ts` · `abandons a date on reader loss even before the next load`. Both moved the viewport. Together 10/165 failed on `8eabd6b1`. Both valid two-page jumps already passed. |
| [Replay position](READY-C39-focus-replay.md) | `a267357a` | `chart-analysis-page.route.spec.ts` · `restores the completed history and replay cut by UTC after both charts prepend bars`. On `d0399b9d`, the 04:00 UTC bar moved to 10:00 after a symbol switch and 06:00 after an interval switch. |
| Partial replay | `a267357a` | `chart-analysis-page.route.spec.ts` · `restores the partial replay bar held at departure without a finer read`. Both lost the 06:01 cutoff. With the preceding cases, 4/169 failed on `d0399b9d`. |
| Recorded replay | `a267357a` | `replay/tick-replay.spec.ts` · `returns to the recorded tick and book without a history read after a Focus switch`. With only the bar and partial restores applied, 1/8 failed. The recorded tick became a whole bar. |
| [Delayed replay step](READY-C39-focus-step.md) | `5594dc41` | `chart-analysis-page.route.spec.ts` · `retires a step waiting for temporary minutes before it can advance the returned chart`. On `a267357a`, the old response advanced the cutoff from 06:00 to 08:00 after both switches. |
| New step | `5594dc41` | `chart-analysis-page.route.spec.ts` · `allows a fresh step before the cancelled Focus step finishes`. Both fresh steps were ignored until the stale request finished. |
| Matching opening | `5594dc41` | `chart-analysis-page.route.spec.ts` · `keeps a new minute request registered when the retired request has the same opening`. Both requests sharing the new opening lost their registration and a third read started. |
| Play timer | `5594dc41` | `chart-analysis-page.route.spec.ts` · `stops the temporary play timer before it can read minutes after Return`. Both requested minutes within one simulated second. Together 8/183 failed on `a267357a`. |

**Checks** · 37 new cases, 36 in the page and one in tick replay. The runs overlap. The latest run for each of 22 files gives **723/723** across the turn. The 14 files repeated on the final change passed 318/318. The READY notes give each commit’s exact filters. All paths below are relative to `src/app/features/chart-analysis/`. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Both `tsc --noEmit` checks passed with `tsconfig.app.json` and `tsconfig.spec.json` before each code commit.

- `pages/chart-analysis-page/` · `chart-analysis-page.route.spec.ts` 183, `chart-candle-recovery.spec.ts` 132, `chart-session-store.spec.ts` 9, `chart-synthetic-recovery.spec.ts` 95, `chart-analysis-page.history.spec.ts` 4, `chart-catch-up.spec.ts` 9, `chart-secondary-recovery.spec.ts` 78, `chart-page-sections.spec.ts` 40, `chart-analysis-page.runs.spec.ts` 37, `chart-analysis-page.live.spec.ts` 30.
- `datafeed/` · `quality/request-sequencer.spec.ts` 15.
- `workspace/` · `modes/focus-session.spec.ts` 3.
- `replay/` · `replay-controller.spec.ts` 8, `replay-controller.c23.spec.ts` 10, `replay-cursor.spec.ts` 10, `replay-navigation.spec.ts` 6, `replay-isolation.spec.ts` 1, `tick-replay.spec.ts` 8, `cut/information-cut.spec.ts` 21, `cut/chart-projections.spec.ts` 8, `paper-broker.spec.ts` 12, `replay-status.spec.ts` 4.

**Combined gate** · Retain the earlier filters. On a 120 chart, prepend a page and reach the empty history boundary. In Focus change the symbol or interval, prepend bars again and Return. Verify the original UTC cutoff, partial candle, visible overlays and Pine hashes with different data after the cutoff. Repeat with a pending date jump, reader change, a running replay and slow minutes. Count requests through the next frame and timer interval. Expect no new candle, recording or Pine requests from Return. Check that another drag works where the history boundary remains open. Verify exposure and the flag-off path.

## Turn 55 · included through `eeaa71e7`

Pushed in order to `origin/wip/feat/chart-readability`. The 08:45 item is isolated in the first commit for review with `d746e299`, `1374d1b7`, `648efbc2`, `50c7eb45` and `e3355896`. The next two commits address separate Focus failures. Earlier combined filters still apply.

1. `8b93bfa8bb8e0e12d651cb504110d9cb220c567b` · 573/573 across 14 files.
2. `bd0b94139b0a31e94dc2902ad28b8e56cbbae562` · 654/654 across 21 files.
3. `eeaa71e7a9e3aad8bdef7cf35e173388b37561fc` · 719/719 across 24 files.

| Finding | Commit | Test name and reverse proof |
| --- | --- | --- |
| 08:45 item 1 · [500 before Focus](READY-C39-focus-refresh.md) | `8b93bfa8` | `chart-analysis-page.route.spec.ts` · `returns to the original candles without reading again after a 500 %s Focus`. On `97747c76`, both **before** cases left USDJPY on EURUSD’s axes with the wrong interval. Both **inside** controls already passed. |
| 08:45 item 1 · Discarded snapshot | `8b93bfa8` | `chart-analysis-page.route.spec.ts` · `clears foreign candles and asks for a reload if the return point was discarded`. With the preceding cases, 4/135 failed on `97747c76`. Adding just the entry snapshot still failed 2/135. The missing snapshot now clears the other chart, blocks export and recovery, and asks for a reload. |
| [Prices during Focus](READY-C39-focus-minutes.md) | `bd0b9413` | `chart-analysis-page.route.spec.ts` · `keeps the last %sm candles, confirmed cursor and print received before leaving the Focus symbol`. On `8b93bfa8`, 3/138 failed. Only one bar came back on 1m, 15m and 1h. |
| Stale layout callback | `bd0b9413` | `chart-candle-recovery.spec.ts` · `keeps a replacement hourly layout when an obsolete Focus callback runs`. On `8b93bfa8`, 1/132 failed. The discarded callback replaced the new layout’s candles. |
| [Reselection before Return](READY-C39-focus-reselection.md) | `eeaa71e7` | `chart-analysis-page.route.spec.ts` · `checks the displayed series when the second load is %s`. On `bd0b9413`, both symbol and interval changes retained the wrong series for pending, failed and denied loads. Both successful loads already passed. |
| Late delivery with matching selection | `eeaa71e7` | `chart-analysis-page.route.spec.ts` · `keeps the reselected symbol’s hours lookup but drops its pending candles on Return`. With the preceding cases, 7/147 failed on `bd0b9413`. Checking the displayed series alone still failed 3/147. Two late successes replaced restored data and one late 500 set an error. |

**Checks** · 19 new tests in two files. The runs overlap. Each READY note lists the filters for its own commit. The last run includes the 147 page cases repeated after correcting a tuple type flagged by both compilers.

**719/719** targeted tests passed across 24 files. Each ran separately with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Paths are relative to `src/app/features/chart-analysis/`. Both `tsc --noEmit` checks passed with `tsconfig.app.json` and `tsconfig.spec.json` before the commit.

- `pages/chart-analysis-page/` · `chart-analysis-page.route.spec.ts` 147, `chart-candle-recovery.spec.ts` 132, `chart-session-store.spec.ts` 9, `chart-synthetic-recovery.spec.ts` 95, `chart-analysis-page.live.spec.ts` 30, `chart-analysis-page.history.spec.ts` 4, `chart-catch-up.spec.ts` 9, `chart-secondary-recovery.spec.ts` 78, `secondary-candle-reader.spec.ts` 3, `chart-analysis-page.compare.spec.ts` 20, `chart-analysis-page.runs.spec.ts` 37, `chart-analysis-page.quote-age.spec.ts` 4.
- `datafeed/` · `session-bars.spec.ts` 32, `minute-prints.spec.ts` 3, `candle-reader.spec.ts` 21, `aggregate.spec.ts` 10, `live-tick.spec.ts` 7, `live-tick.wick.spec.ts` 7, `feed-age.spec.ts` 10, `session-calendar.spec.ts` 20, `candle-recovery-pages.spec.ts` 16, `quality/request-sequencer.spec.ts` 15.
- `workspace/` · `modes/focus-session.spec.ts` 3.
- `compare/` · `synthetic.spec.ts` 7.

In the combined mocked gate, fail an EURUSD refresh on 120 and 240 before Focus and again inside Focus. Switch to USDJPY, let it load and Return. Verify the candles match the heading, any reload instruction is visible, and Return adds no history read. Repeat after reselecting EURUSD or the original interval with a slow response, 500 and 403. Include 1m, 15m and 1h live updates and a pending venue-hours lookup. Check exposure, quote isolation, both flag paths, visual and performance gates as before.

## Turn 54 · included candidate `8162b0ff`

Pushed in this order to `origin/wip/feat/chart-readability`. Earlier combined filters still apply. The 08:45 operator note assigns the remaining real-instrument Return issue to turn 55. It holds the group starting at `d746e299`.

1. `3f5d234e4aef1c4fbe0e39ce73f47cd34419fadb` · 334/334 across 6 files.
2. `0617a58a89fd2d7e2198f29cc8e5bed8edfee773` · 527/527 across 16 files.
3. `8162b0ff283cd48ed042415735cf78f707f1e98c` · 644/644 across 21 files.

| Finding | Commit | Test name and reverse proof |
| --- | --- | --- |
| [Missing numerator](READY-C39-missing-numerator.md) | `3f5d234e` | `chart-synthetic-recovery.spec.ts` · `removes a tick-only M1 with a zero divisor before the numerator catches up` and `withdraws a 2h ratio with a missing numerator as soon as the divisor reaches zero`. On `540ce4ad`, 2/95 failed. In `chart-analysis-page.route.spec.ts`, `withdraws an unbounded hourly ratio even while the numerator is late` failed 1/112. All three retained an invalid provisional candle. |
| [First price at rollover](READY-C39-first-interval.md) | `0617a58a` | `chart-analysis-page.route.spec.ts` · `opens a %sm spread with the late leg arriving %s` and `joins a late hourly ratio price at the other venue’s half-hour opening`. On `3f5d234e`, 7/120 failed. At 15m and 1h, the prior 6 or a provisional 7 survived instead of 11. At 10:30 UTC the ratio stayed at 2 instead of 3. The calendar-closed control already passed. |
| [Synthetic Focus and Return](READY-C39-focus-legs.md) | `8162b0ff` | `chart-analysis-page.route.spec.ts` · `returns to the latest %sm spread when the slower leg ticks %s`, `keeps the latest %sm ratio and both print clocks across Focus`, `rechecks the %s before resuming a spread after Focus`. On `0617a58a`, 7/128 failed. The reader control passed. Saving only candles still failed 6/128, including an old print admitted at 98 and a ratio restored to 5 instead of 3. |
| Preserve a failed spread refresh | `8162b0ff` | `chart-analysis-page.route.spec.ts` · `keeps the displayed spread on Return if its refresh had already failed`. Deferring every synthetic snapshot in the intermediate fix failed 1/129, leaving USDJPY 240 instead of the spread on 60. An unaccepted pair retains its entry snapshot. |

**Checks** · 20 new cases across two files. The runs overlap. Each READY note lists the filters for its own commit.

**644/644** targeted tests passed across 21 files. Each ran separately with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Paths are relative to `src/app/features/chart-analysis/`. Both `tsc --noEmit` checks passed with `tsconfig.app.json` and `tsconfig.spec.json` before the commit.

- `pages/chart-analysis-page/` · `chart-analysis-page.route.spec.ts` 129, `chart-analysis-page.live.spec.ts` 30, `chart-synthetic-recovery.spec.ts` 95, `chart-candle-recovery.spec.ts` 131, `chart-session-store.spec.ts` 9, `chart-catch-up.spec.ts` 9, `chart-secondary-recovery.spec.ts` 78, `chart-analysis-page.history.spec.ts` 4, `secondary-candle-reader.spec.ts` 3, `chart-analysis-page.compare.spec.ts` 20.
- `datafeed/` · `session-bars.spec.ts` 32, `aggregate.spec.ts` 10, `minute-prints.spec.ts` 3, `candle-recovery-pages.spec.ts` 16, `live-tick.spec.ts` 7, `live-tick.wick.spec.ts` 7, `feed-age.spec.ts` 10, `session-calendar.spec.ts` 20, `candle-reader.spec.ts` 21.
- `workspace/` · `modes/focus-session.spec.ts` 3.
- `compare/` · `synthetic.spec.ts` 7.

In the combined mocked check, stagger the markets across an interval change and a venue opening. Switch symbols in Focus before the slower market supplies history. Verify the prior close, missing-market label, first live price, cancellation, reader and account guards, and zero additional candle requests from Return. Confirm that no history answer writes a quote. Keep both flags at the operator’s defaults and retain the order-safety, visual, hash and performance gates.

## Turn 53 · included candidate `e3355896`

Pushed in order to `origin/wip/feat/chart-readability`. The first commit implements the 08:05 instruction and supersedes the 07:26 answer-time policy. The second fixes a separate conflict between the displayed candle and a valid leg price. Earlier gate filters still apply.

1. `50c7eb4516897f7c6c731d7820d386f150da0089` · 509/509 in 16 files.
2. `e3355896382c7d1fc08985865e96e282cc166a3c` · 624/624 in 21 files.

| Item | Commit | Test name and reverse proof |
| --- | --- | --- |
| 08:05 item 1 · [Real session timing](READY-C39-slow-responses.md) | `50c7eb45` | `chart-candle-recovery.spec.ts` · `keeps the price current at send when 61 seconds elapse %s` now covers **during poll**, **during catch-up** and **during page follow-up**. `uses the minute at send even when a repeat read crosses the boundary`, `keeps a push delivered after send even when the answer trails it by 61 seconds` and `uses the new price’s delay if the first delayed print lands during a slow read` cover the other races. On `5f7d20d7`, 12/131 failed on 120 and 240. The old answer replaced 1.283741 with 1.169347. |
| 08:05 item 1 · Expired before send | `50c7eb45` | `chart-candle-recovery.spec.ts` · `takes the engine close if the print expired before the poll was sent` retains the former **before poll** control. Removing the expiry condition alone failed 3/131, including both 60,001 ms controls. `still expires an unapplied rollover price while waiting for its opening` protects the pending buffer. |
| 08:05 item 1 · Session pairs | `50c7eb45` | `chart-analysis-page.route.spec.ts` · `ages each 120 leg at send across a slow %s poll`. On `5f7d20d7` the spread and ratio lost the newer leg to an answer 61 s later. These two and the five stored cases below failed 7/104 together. |
| 08:05 item 1 · Stored pairs | `50c7eb45` | `chart-analysis-page.route.spec.ts` · The former **expired by tail** case in `discards an unusable pending price (%s)` is now `keeps the seeded ratio leg until covered even if the tail takes 61 seconds`. **Expired by seed** remains a rejection. `keeps the uncovered %s spread leg through a slow read until the next minute covers it` and `holds a %s print at exclusive coverage even when it predates the request by 61 seconds` exercise 1 and 60. On `5f7d20d7`, the ratio fell to 2.5 instead of 22.5 and both intervals lost prices still outside confirmed history. |
| [Open hour with unequal coverage](READY-C39-unequal-coverage.md) | `e3355896` | `chart-analysis-page.route.spec.ts` · `keeps the open %s hour in sync when %s has one fewer closed minute`, `accepts the first uncovered print after an uneven hourly merge (covered opposite push = %s)`. On `50c7eb45`, 6/111 failed. The candle kept a spread of 6 or a ratio of 2.5 despite the newer price on the slower market. Preserving the superseded opposite timestamp still rejected one valid delivery. |

**Final checks** · 19 additional cases across the two changed files. The runs overlap. See the READY notes for the filters per commit.

**624/624** targeted tests passed in 21 files. Ran `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` serially. Paths are relative to `src/app/features/chart-analysis/`. Both `tsc --noEmit` checks passed with `tsconfig.app.json` and `tsconfig.spec.json` before the commit.

- `pages/chart-analysis-page/` · `chart-candle-recovery.spec.ts` 131, `chart-analysis-page.route.spec.ts` 111, `chart-analysis-page.live.spec.ts` 30, `chart-synthetic-recovery.spec.ts` 93, `chart-session-store.spec.ts` 9, `chart-catch-up.spec.ts` 9, `chart-secondary-recovery.spec.ts` 78, `chart-analysis-page.history.spec.ts` 4, `secondary-candle-reader.spec.ts` 3, `chart-analysis-page.compare.spec.ts` 20.
- `datafeed/` · `session-bars.spec.ts` 32, `aggregate.spec.ts` 10, `minute-prints.spec.ts` 3, `candle-recovery-pages.spec.ts` 16, `live-tick.spec.ts` 7, `live-tick.wick.spec.ts` 7, `feed-age.spec.ts` 10, `session-calendar.spec.ts` 20, `candle-reader.spec.ts` 21.
- `workspace/` · `modes/focus-session.spec.ts` 3.
- `compare/` · `synthetic.spec.ts` 7.

In the combined mocked gate, interrupt a 120 and 240 read for 61 seconds, including the first delayed price and a hub reconnect. Check the next read and push. On 1 and 60, advance each market’s closed minutes separately and together. Confirm the chart agrees with the leg prices, late answers respect access and replay, and history never writes an order quote. Include both flag states. No new requests, order paths, Pine changes, storage or styles.

## Turn 52 · included candidate `648efbc2`

Pushed to `origin/wip/feat/chart-readability` in order. Review together behind `chart-readability`. The 08:05 note accepted the turn 50 and 51 group and assigned the slow-response correction to turn 53. These three commits cover the main chart when a real session opens in Focus.

1. `d746e299c1d0725428e24d62f0bff4efe2318288` · 346/346 in 6 files.
2. `1374d1b7cff8d7c73f92f2a59d263d59347644ad` · 460/460 in 8 files.
3. `648efbc2afcf148d4ee270d5365b9b4fbd831c16` · 598/598 in 20 files.

| Item | Commit | Test name and reverse proof |
| --- | --- | --- |
| [Session opening](READY-C39-focus-opening.md) | `d746e299` | `chart-candle-recovery.spec.ts` · `keeps prices from %s Focus until the first matching poll after Return`, `returns to the live opening completed before switching away`. On `7bf628dd`, 6/121 failed on 120 and 240. The chart lost the completed opening or closed at 1.11 instead of 1.26. Four more cases cover a superseding layout and Return without switching. |
| [Reader changes](READY-C39-focus-reader.md) | `1374d1b7` | `chart-analysis-page.route.spec.ts` · `does not restore a different or revoked reader’s candles after %s`. On `d746e299`, 5/90 failed. The old reader or candles survived a direct or round-trip identity change, permission loss, revocation or entitlement refusal. An account-only switch retained the opening. |
| [Delayed feed](READY-C39-focus-delay.md) | `648efbc2` | `chart-analysis-page.route.spec.ts` · `keeps the price on the feed clock across Return (already open = %s)`, `ignores an older delivery with a different delay while the opening is still pending`. With production changes removed on `1374d1b7`, 6/98 failed. Both intervals lost 3.125 to 2. A single delay shared by all pending prices still failed 2/98 when an earlier print arrived. |

**Final checks** · 30 new cases. The totals above overlap. The linked READY notes list the filters per commit. Keep the earlier combined checks.

**598/598** targeted tests passed in 20 files. Ran `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` serially. Paths are relative to `src/app/features/chart-analysis/`. Both `tsc --noEmit` checks passed with `tsconfig.app.json` and `tsconfig.spec.json` before the commit.

- `pages/chart-analysis-page/` · `chart-analysis-page.route.spec.ts` 98, `chart-candle-recovery.spec.ts` 125, `chart-session-store.spec.ts` 9, `chart-synthetic-recovery.spec.ts` 93, `chart-analysis-page.live.spec.ts` 30, `chart-catch-up.spec.ts` 9, `chart-secondary-recovery.spec.ts` 78, `chart-analysis-page.compare.spec.ts` 20, `chart-analysis-page.history.spec.ts` 4, `secondary-candle-reader.spec.ts` 3.
- `datafeed/` · `session-bars.spec.ts` 32, `minute-prints.spec.ts` 3, `aggregate.spec.ts` 10, `candle-recovery-pages.spec.ts` 16, `session-calendar.spec.ts` 20, `live-tick.spec.ts` 7, `live-tick.wick.spec.ts` 7, `feed-age.spec.ts` 10, `candle-reader.spec.ts` 21.
- `workspace/` · `modes/focus-session.spec.ts` 3.

In the combined mocked gate, switch symbols in Focus on a delayed 2h or 4h chart. Return with the rollover pending, then deliver the retired response on either side of the next normal poll. Check zero new candle requests from Return, the prior price range and the next live close. Repeat with an account-only change and with access revoked. Verify the refusal, explicit reload, uninterrupted book and external exposure, quote isolation and both flag states. The existing guarded trading-hours lookup for stored intervals is unchanged. No flag defaults, endpoints, styles, storage, Pine or order code changed.

## Turn 51 · included candidate `3b38d5d6`

Pushed to `origin/wip/feat/chart-readability` in order. The first two commits address the 07:26 review of `cbd123a7`. The next two cover related lost prices around reconnect and visibility. Keep the prior filters.

1. `f5c5ee42af971026f70cc4fe5d385b3f8f1707a5` · 372/372 in 10 files.
2. `b03efdb1d7f93a17c4c40aaa64090e44db59fe1b` · 418/418 in 14 files.
3. `3142ef9e9358eef05cce12323eb2e0674048c1d0` · 533/533 in 16 files.
4. `3b38d5d66611299a3a13820aafa4a9587c67aa7d` · 565/565 in 19 files.

| Item | Commit | Test name in `chart-candle-recovery.spec.ts` and reverse proof |
| --- | --- | --- |
| 07:26 item 1 · [Real session close](READY-C39-session-close.md) | `f5c5ee42` | `keeps the current feed minute through repeated reads after %s`, `takes the engine close when a print expires %s`, `counts a tail restore once when the next answer is exactly 60 seconds later`. On `66652d72`, 16/87 failed across 120 and 240. A second answer erased the current 1.283741 with 1.169347. The expired price survived instead of the response, including when it expired during the read. A restored price lost its one read of priority at 60 s. |
| 07:26 item 2 · [Equal times](READY-C39-equal-times.md) | `b03efdb1` | `keeps the later delivery when the rollover buffer and an applied push have equal UTC times`. On `f5c5ee42`, 1/89 failed. Hours became known during a read. The chart replayed earlier pushes over the later 1.26, closing at 0.75 with high 1.44. The separate equal-time buffer control kept the intended order. |
| C39 · [Hub reconnects](READY-C39-hub-settlement.md) | `3142ef9e` | `keeps the real price when the page lands %s the hubs settle`, `keeps a fresh rollover price when a reconnect retires its first session read`. On `b03efdb1`, 9/98 failed. The page lost the close before settlement or lost the high and low afterwards on 1m, 1h, 2h and 4h. The replacement session read lost 1.34. |
| C39 · [Tab return](READY-C39-tab-settlement.md) | `3b38d5d6` | `keeps only post-show prices when the %s page beats visibility recovery`. On `3142ef9e`, 4/109 failed. Without a hub reconnect, both stored intervals stayed a bar behind. Both session intervals lost the fresh close of 1.25. |

**Final checks** · 43 new cases. The counts above overlap. Each linked READY file lists the filters for that commit. The final set below covers all four changes. All five changed TypeScript files parsed. Both TypeScript checks passed before each code commit.

**565/565** targeted unit tests passed in 19 files. Ran `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` serially. Paths are relative to `src/app/features/chart-analysis/`. Both `tsc --noEmit` checks passed with `tsconfig.app.json` and `tsconfig.spec.json` before the commit.

- `pages/chart-analysis-page/` · `chart-candle-recovery.spec.ts` 109, `chart-session-store.spec.ts` 9, `chart-synthetic-recovery.spec.ts` 93, `chart-analysis-page.live.spec.ts` 30, `chart-analysis-page.route.spec.ts` 84, `chart-catch-up.spec.ts` 9, `chart-secondary-recovery.spec.ts` 78, `chart-analysis-page.compare.spec.ts` 20, `chart-analysis-page.history.spec.ts` 4, `secondary-candle-reader.spec.ts` 3.
- `datafeed/` · `session-bars.spec.ts` 32, `minute-prints.spec.ts` 3, `aggregate.spec.ts` 10, `candle-recovery-pages.spec.ts` 16, `session-calendar.spec.ts` 20, `live-tick.spec.ts` 7, `live-tick.wick.spec.ts` 7, `feed-age.spec.ts` 10, `candle-reader.spec.ts` 21.

For the combined mocked gate exercise repeated 120 and 240 session reads, a delayed venue, equal UTC pushes while hours arrive, both hub reconnects, a tab return without reconnecting, replay, access loss and both flag states. Verify one follow-up after both page acceptance and the 300 ms settle period, with no price from the hidden period. No new endpoint, timer or order action. This candidate awaits independent review.

## Turn 50 · included candidate `39f6ae8c`

Pushed `39f6ae8cf35f509cda3f60b770693ad81e3c067e` to `origin/wip/feat/chart-readability`. Review [C39 pending legs](READY-C39-pending-legs.md) behind `chart-readability`. Retain the prior filters. The 07:26 review accepted the rate limit, shared session and main history changes. It holds `cbd123a7` for the real-instrument session fix assigned to turn 51.

| Item | Commit | Route test and reverse proof |
| --- | --- | --- |
| Pending pair | `39f6ae8c` | `recovers independent %s prints on %s when both arrive before the first page` and `keeps the first leg across the %s seed until the other leg ticks`. All nine failed on `80fa7563`. M1 stopped one minute early. The 1h and 2h spreads closed at 6 instead of 9 and the ratios at 2.5 instead of 4. A push after the seed produced 10/3 instead of 4. |
| Previous pair | `39f6ae8c` | `does not join a pending leg with the previous pair or publish a quote from history`. The previous ratio wrote 2.4 into the quote on `80fa7563`. This was the tenth failure in 58 tests. |
| Hub timing and freshness | `39f6ae8c` | `holds both legs if the page beats reconnect settlement on 2h: %s` and `discards an unusable pending price (%s)`. The first draft closed at 6 or 7 instead of 9 around the settle delay. A leg older than 60 seconds when the reads landed produced 22.5 instead of 2.5. |
| Per-leg cutoffs | `39f6ae8c` | `refuses a repeated closed-minute price on either side of the M1 seed` and `keeps an explicitly delayed fresh leg at its actual UTC minute`. Before the cutoff and delay fixes a repeated price published 10 and the delayed spread lost the push, closing at 6 instead of 8. |
| Quiet responses | `39f6ae8c` | `keeps two fresh pushes on %s when neither market returns new closed minutes`. Both cases stayed at 8 instead of 9 before applying two current pushes after page acceptance (2/82 failed). |
| M1 range | `39f6ae8c` | `replaces an M1 opening made with a covered pending leg when the opposite leg ticks during recovery` left an open of 12 instead of 3. The single-price correction still failed both cases of `recomputes the whole tick-only M1 range when %s survives the first join` (2/84). The final fixture gives OHLC 4/5/2/(10÷3) with either side moving. |

**499/499** targeted tests passed in 16 files, including 36 new route cases. Ran `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` serially. Paths are relative to `src/app/features/chart-analysis/`. All six changed TypeScript files parsed. Both `tsc --noEmit` checks passed for `tsconfig.app.json` and `tsconfig.spec.json` before the code commit.

- `pages/chart-analysis-page/` · `chart-analysis-page.route.spec.ts` 84, `chart-analysis-page.live.spec.ts` 30, `chart-session-store.spec.ts` 9, `chart-candle-recovery.spec.ts` 67, `chart-synthetic-recovery.spec.ts` 93, `chart-secondary-recovery.spec.ts` 78, `chart-catch-up.spec.ts` 8, `chart-analysis-page.compare.spec.ts` 20.
- `compare/` · `synthetic.spec.ts` 7.
- `datafeed/` · `feed-age.spec.ts` 10, `live-tick.spec.ts` 7, `live-tick.wick.spec.ts` 7, `session-bars.spec.ts` 32, `aggregate.spec.ts` 10, `candle-reader.spec.ts` 21, `candle-recovery-pages.spec.ts` 16.

At the combined gate verify actual subscription and reconnect timing on both sides of the 300 ms delay, hidden and replay cancellation, reader changes and 403s, quiet markets, delayed venues, M1 wick corrections, and flag off with the mocked engine. A pending price never goes through order quote updates. There are no new feed endpoints or timers. The chart keeps only the last price and UTC stamp of each selected leg, plus one minute of OHLC per leg on M1. A session opening still needs a known period. Older rows depend on history.

## Turn 49 · included candidate `cbd123a7`

Pushed `110ec0a704b4d05548d988879d2747e5ab5407bc` and `cbd123a7fd777e0997ced410bc5823618113fd4a` to `origin/wip/feat/chart-readability` after both 07:00 fixes below. Retain those checks and the prior filters. **455/455 distinct tests in 16 files**, including 49 new cases across all four commits. Nine changed TypeScript files parsed. Both `tsc --noEmit` configs passed before each code commit.

| Item | Commit | Test and reverse proof |
| --- | --- | --- |
| C39 · Main catch-up during initial history | `110ec0a7` | `chart-analysis-page.route.spec.ts` · `recovers the missed %s bars once when a reconnect beats the main page`. On `62b0864a` 1m and 2h issued no follow-up read (2/47 failed). The 1h control worked. The final test drives the page's reconnect and visibility paths. |
| C39 · Main price while history is pending | `cbd123a7` | `chart-candle-recovery.spec.ts` · `keeps the current minute on %s when the first response is behind the push` and `keeps a newer print when the first session is still unknown during the follow-up`. All four failed on `110ec0a7` (4/62). The 1m and 1h cases ended one hour back in the sparse fixture. The 2h cases kept the service close. Two further cases failed in the first implementation when the first push arrived during the session request (2/67). |

**Main history** · 298/298 in nine files via `LASCODIA_HEAVY_HELD=1 npm test -- <one file>`. Paths below are relative to `src/app/features/chart-analysis/`.

- `pages/chart-analysis-page/` · `chart-analysis-page.route.spec.ts` 48, `chart-session-store.spec.ts` 9, `chart-candle-recovery.spec.ts` 52, `chart-synthetic-recovery.spec.ts` 93, `chart-analysis-page.live.spec.ts` 30, `chart-catch-up.spec.ts` 8.
- `datafeed/` · `session-bars.spec.ts` 32, `aggregate.spec.ts` 10, `candle-recovery-pages.spec.ts` 16.

**Pending prices** · 428/428 in 13 files via the same command.

- `pages/chart-analysis-page/` · `chart-candle-recovery.spec.ts` 67, `chart-secondary-recovery.spec.ts` 78, `chart-session-store.spec.ts` 9, `chart-analysis-page.route.spec.ts` 48, `chart-analysis-page.live.spec.ts` 30, `chart-synthetic-recovery.spec.ts` 93, `chart-analysis-page.compare.spec.ts` 20.
- `compare/split-panel-recovery.spec.ts` 24.
- `datafeed/` · `minute-prints.spec.ts` 3, `live-tick.spec.ts` 7, `live-tick.wick.spec.ts` 7, `session-bars.spec.ts` 32, `aggregate.spec.ts` 10.

The initial page must pass its original ticket, reader and access checks. The store records one catch-up for that load. It uses the existing initial minute refresh where applicable. On an interrupted load the first, high, low and last prints of the newest minute are sufficient for the price and wick assertions. A new period never takes the prior opening tick's range. Verify real subscription ordering, long session gaps, replay entry, cancellation and flag off with the mocked engine at the combined gate. Synthetic prices still depend on both real legs and are excluded from this single-instrument buffer.

## Turn 49 · 07:00 review · `62b0864a`

Pushed `ad7052b5cb0a0e424bb2c8ce9906433b5395ea83` then `62b0864a48b3eadca324faf711b34b131ed643c9` to `origin/wip/feat/chart-readability`. Review with `427f67e2` and `530f9b01`. Retain the turn 46–48 filters and [turn 45 checks](#turn-45-checks).

| Item | Commit | Test and reverse proof in `chart-secondary-recovery.spec.ts` |
| --- | --- | --- |
| 1 · Secondary rate | `ad7052b5` | `recovers eight series on one reconnect with at most two reads open`, `coalesces five tab switches in ten seconds per series and recovers the last missed minute`, `sends nothing for a panel closed while waiting for a slot`, `sends nothing for waiting series after leaving the page`. All four failed on `07f6597b` (4/63). Eight opened together. Two series started twelve reads in ten seconds. A closed pane was requested and all eight had already started on exit. |
| 2 · Pending session price | `62b0864a` | `publishes the pending price to both panels sharing the same cached bar in the %s response`. Both current and following responses failed on `ad7052b5` (2/78). The second pane kept 19/19/19 for high, low and close instead of 27/13/21. |

The scheduler charges both legs of a synthetic against the two slots. A symbol and resolution share a 15-second start interval across interruptions, even when the read was aborted. One timer wakes queued series. Each dispatch rechecks the current reader and the remaining owners. A wider shared read preserves each pane's own confirmed history. Intermediate tests caught a confirmed 31 replaced by 11 and a false warning for a pane with no missing minutes. The existing failed-gap and quiet-minute tests now also check that the retry has not started at 14,999 ms before checking the same cancellation, price and history assertions at 15,000 ms.

**Item 1** · 362/362 in 13 files. Used `LASCODIA_HEAVY_HELD=1 npm test -- <one file>` individually throughout. Paths relative to `src/app/features/chart-analysis/`.

- `pages/chart-analysis-page/` · `chart-secondary-recovery.spec.ts` 76, `chart-catch-up.spec.ts` 8, `chart-analysis-page.compare.spec.ts` 20, `secondary-candle-reader.spec.ts` 3, `chart-analysis-page.live.spec.ts` 30, `chart-synthetic-recovery.spec.ts` 93, `chart-analysis-page.route.spec.ts` 36.
- `compare/split-panel-recovery.spec.ts` 24.
- `datafeed/` · `live-tick.spec.ts` 7, `live-tick.wick.spec.ts` 7, `session-bars.spec.ts` 32, `aggregate.spec.ts` 10, `candle-recovery-pages.spec.ts` 16.

**Item 2** · 261/261 in seven files. Across both commits 364 distinct tests passed including 19 new cases.

- `pages/chart-analysis-page/` · `chart-secondary-recovery.spec.ts` 78, `chart-analysis-page.compare.spec.ts` 20, `chart-synthetic-recovery.spec.ts` 93.
- `compare/split-panel-recovery.spec.ts` 24.
- `datafeed/` · `live-tick.spec.ts` 7, `live-tick.wick.spec.ts` 7, `session-bars.spec.ts` 32.

Both type checks passed before each code commit. No build, component, browser, visual or performance jobs. In the combined mocked gate check the actual subscriptions and request counts on visibility changes, delayed first pages, replay, cancellation and reader replacement. Verify two split panels using the same cached 2h candle, independent comparison prices, account isolation, both flags and display request safety.

## Turn 48 · included candidate `530f9b01`

Pushed `530f9b01fc1dfe4ae530f3ff1c550524e4c13272` to `origin/wip/feat/chart-readability`. Include the turn 46 and 47 filters and [turn 45 checks](#turn-45-checks) below. The 07:00 review accepted `f0d343ff` and `8409ac8d` and released the interruption group. Keep secondary recovery under review with `427f67e2` pending the required scheduling change.

| Item | Commit | Test and reverse proof |
| --- | --- | --- |
| C39 · Trading reconnect or tab show before first history arrives | `530f9b01` | `chart-secondary-recovery.spec.ts` · `recovers the %s after the first answer lands behind the push`, `shares a live read across first-page timing with %s`, `keeps a delivered push while another comparison still holds the first group open`, `preserves a print while the engine supplies the missing session boundaries`. All seven new cases failed on `4939eb0b` (7/36). A pending series made zero recovery reads or kept just two of five bars when its peer recovered. |

In intermediate runs 4/55 failed on replay, same-id replacement (success and refusal) and a closed M1 price. Another 3/59 failed on intervening venue trades, session extrema and stale pushes. The final 59 include all 30 added cases. While the first request is pending, keep at most four actual prints from the newest minute per load. First, high, low and latest preserve the opening wick rule and the venue's last trade. The candle service supplies older minutes. The comparison group publishes together. Matching symbol, interval and starting instant share a read while it is active.

**355/355 passed** in 15 default unit files via `LASCODIA_HEAVY_HELD=1 npm test -- <one file>`, one at a time. Paths are relative to `src/app/features/chart-analysis/`.

- `pages/chart-analysis-page/` · `chart-secondary-recovery.spec.ts` 59, `chart-analysis-page.compare.spec.ts` 20, `secondary-candle-reader.spec.ts` 3, `chart-analysis-page.live.spec.ts` 30, `chart-catch-up.spec.ts` 8, `chart-analysis-page.route.spec.ts` 36, `chart-analysis-page.runs.spec.ts` 37, `chart-linked-charts.spec.ts` 45.
- `compare/split-panel-recovery.spec.ts` 24.
- `datafeed/` · `live-tick.spec.ts` 7, `live-tick.wick.spec.ts` 7, `session-bars.spec.ts` 32, `aggregate.spec.ts` 10, `candle-reader.spec.ts` 21, `candle-recovery-pages.spec.ts` 16.

Seven TS files parsed. App and spec type checks passed. Feed-level assertions only. For the combined gate, delay initial history on the mocked engine, reconnect with a newer push, then release the first response. Verify UTC opens, newest price, room ownership, flag off and the display request allowlist. No build, component, browser, visual or performance job ran here. The 07:00 review assigns the two-series concurrency limit, 15-second per-series recovery interval and separate shared-clock fix to the next turn.

## Turn 47 · included candidate `427f67e2`

Pushed through `427f67e26f658c02bed35c8048ec213661ffae43` to `origin/wip/feat/chart-readability`. Includes both 06:30 fixes below. Keep the turn 46 and earlier filters in the combined gate.

| Item | Commit | Test and reverse proof |
| --- | --- | --- |
| C39 · Prices missed while a pane is detached | `427f67e2` | `chart-secondary-recovery.spec.ts` · `restores the whole gap and newer wick on Return %s`, `uses M1 history on tab show and protects confirmed minutes from a late push`, and `takes session opens from the engine and reconciles a push while the new period was unknown`. Five of the original six failed on `1c6e1aca` with no secondary requests. A second recovery also exposed a one-millisecond error at the provisional hourly open and an empty successful M1 response raised a spurious warning in intermediate runs. |

**222/222 passed** for this commit in 12 default unit files via `LASCODIA_HEAVY_HELD=1 npm test -- <one file>`. Paths are relative to `src/app/features/chart-analysis/`.

- `pages/chart-analysis-page/` · `chart-secondary-recovery.spec.ts` 29, `chart-analysis-page.compare.spec.ts` 20, `secondary-candle-reader.spec.ts` 3, `chart-analysis-page.live.spec.ts` 30, `chart-catch-up.spec.ts` 8, `chart-analysis-page.route.spec.ts` 36.
- `compare/split-panel-recovery.spec.ts` 24.
- `datafeed/` · `live-tick.spec.ts` 7, `live-tick.wick.spec.ts` 7, `session-bars.spec.ts` 32, `aggregate.spec.ts` 10, `candle-recovery-pages.spec.ts` 16.

**Turn total** · 413/413 distinct tests across 17 specs, counting the repeated route and candle paging files once. All 13 changed TS files parsed. Both TypeScript configs passed before each commit. No Angular build, component, browser, visual or performance job run here. Check the real subscriptions with mocked reconnects, both flags and the display request allowlist. The reconnect unit fixture counts candle requests at the feed boundary.

## Turn 47 · 06:30 review · `8409ac8d`

Both corrections are on `origin/wip/feat/chart-readability` through `8409ac8d22a5a86e5bf1ae1cb593af82563be194`. Preserve the turn 46 and [turn 45 checks](#turn-45-checks). Earlier history, calendar, market status and poll changes remain subject to operator review.

| Item | Commit | Test and reverse proof |
| --- | --- | --- |
| 1 · Historical gaps | `f0d343ff` | `chart-synthetic-recovery.spec.ts` · `keeps <resolution> current with an internal gap %i hours ago, then repairs only that opening` and `starts a two-hour <resolution> reconnect at the current edge and skips the historical repair`. All 9 new cases failed on `1c6e1aca` (9/89). They cover 1m, 1h and 2h with gaps 2 and 72 hours old. |
| 2 · Saved source during candle loading | `8409ac8d` | `chart-analysis-page.runs.spec.ts` · `applies the saved script when a panel finishes its %s before the source arrives`. Both initial loading and retry kept the old source on `f0d343ff` (2/37 failed). |

**Bounds** · A week allows an opening three days back and a weekend. Keep four of the newest gaps, rotate among them, and retry each at most three times to allow delayed ingestion without polling permanent holes indefinitely. Each timer can probe one bucket on two instruments, after the head read. That costs at most 12 pairs for four unchanged holes. Each leg asks for 1 session row or at most 6 M1 rows for a minute and 124 for an hour including duplicate headroom. The head never waits for an unfinished repair. The next poll cancels it. A reconnect does no repairs. Guarded synthetic M1 now polls the current edge, including after a repair. The old assertions expecting permanent waiting, an old-only probe or no M1 correction were replaced under the 06:30 ruling with exact head, gap, request count and value checks. When a leg is still behind after a day, the stored timer requests the latest buckets, and the session timer uses the larger of one day and two nominal periods.

**243/243 passed** via `LASCODIA_HEAVY_HELD=1 npm test -- <one file>`. Paths below are relative to `src/app/features/chart-analysis/`. Both app and spec `tsc --noEmit` passed before each commit.

- `pages/chart-analysis-page/` · `chart-synthetic-recovery.spec.ts` 93, `chart-session-store.spec.ts` 9, `chart-analysis-page.route.spec.ts` 36, `chart-analysis-page.runs.spec.ts` 37, `chart-linked-charts.spec.ts` 45.
- `datafeed/candle-recovery-pages.spec.ts` 16 and `compare/synthetic.spec.ts` 7.

## Turn 46 · included candidate `8b228221`

Pushed through `8b2282219d1509b98b28ab8ea94711687f74076a` to `origin/wip/feat/chart-readability`. The five requested changes are separate commits in order. See the two sections below for the shared-lookup handoff, the original linked-run changes and the detailed reverse proofs. The operator reviewed the preceding account, export and age changes. These candidates await review and the combined gate.

| 05:47 item | Commit | Test and reverse proof |
| --- | --- | --- |
| Shared calendar | `11d043af` | `candle-reader.spec.ts` · `retries the main chart’s shared trading hours after panel %s and keeps the 14:30 open` · 3/21 failed on `38118caa`. |
| First load | `85a957fe` | `chart-synthetic-recovery.spec.ts` · `keeps the first %s load provisional until the open leg arrives on the timer` · 3/59 failed on `fdcdbf84`. |
| Session periods | `abaabf5e` | `chart-synthetic-recovery.spec.ts` · `returns to the first open gap on %s after later pairs arrive` · 12/71 failed on `85a957fe`. |
| Mid-bar trading | `c1a1a309` | `chart-synthetic-recovery.spec.ts` · `waits for %s trading entirely inside the other hour on first load and resync` · 3/76 failed on `abaabf5e`. |
| Market status | `21ad7244` | `market-status.spec.ts` · `identifies the closed leg independently of fresh activity on the other one` · 5/11 failed on `c1a1a309`. |
| Interrupted comparison | `fb00d60a` | `chart-analysis-page.compare.spec.ts` · `names the interrupted comparisons on Return after a symbol switch without starting a display read` · 1/20 failed on `0a8e5d91`. |
| Detached split prices | `8d944dee` | `split-panel-recovery.spec.ts` · `keeps both held charts live through a Focus switch without reading candles on Return` · 1/23 failed on `fb00d60a`. |
| Quiet-leg poll | `52fe5e28` | `chart-synthetic-recovery.spec.ts` · `bounds a quiet %s poll to the missing bucket and still completes a late repair` · 3/79 failed on `8d944dee`. |
| Retired ranges | `d08aa1c4` | `chart-linked-charts.spec.ts` · `rejects a retired host and a reused host still on the old symbol without moving the main chart` · 2/38 failed on `52fe5e28`. |
| Sharing a Pine result | `f7b1cf35` | `chart-linked-charts.spec.ts` · `refuses a same-key main result from another %s` and the inputs case failed 7/45, plus `chart-analysis-page.runs.spec.ts` reader case 1/30 on `d08aa1c4`. |
| Replaced saved script | `8b228221` | `chart-analysis-page.runs.spec.ts` · `retires an older source lookup so it cannot undo a newer saved script on either pane` · 4/35 failed on `f7b1cf35`. |

**Why 24 hours** · A full day covers every intraday interval. At two rows per minute to allow duplicates, plus two minutes of headroom, that is at most 2,884 rows of a 5,000-row page. Each routine retry while waiting is limited to one page per leg. For longer gaps first check only the missing bucket. The two checks together requested 12 rows on M1 or 248 on H1 at 2, 14 and 60 days. Previously a two-day M1 wait requested 10,000 rows. A truncated check never lands. Only a resolved bucket triggers the full paired repair on a timer. Actual reconnect reads still cover the full interval and can span multiple pages. A quiet minute may remain provisional indefinitely.

**Turn 46 checks** · 597/597 distinct cases in 29 default unit specs. Totals count the latest pass per file across the increments. Each ran via `LASCODIA_HEAVY_HELD=1 npm test -- <one file>`. Both app and spec type checks passed before every commit. TypeScript parsed 19 changed files and Angular parsed the one changed page template. Exact filters relative to `src/app/features/chart-analysis/` follow.

- `pages/chart-analysis-page/` · `chart-linked-charts.spec.ts` 45, `chart-analysis-page.split.spec.ts` 10, `secondary-candle-reader.spec.ts` 3, `chart-analysis-page.route.spec.ts` 36, `chart-analysis-page.compare.spec.ts` 20, `chart-synthetic-recovery.spec.ts` 80, `chart-analysis-page.live.spec.ts` 30, `chart-candle-recovery.spec.ts` 52, `chart-session-store.spec.ts` 9, `chart-analysis-page.quote-age.spec.ts` 4, `chart-analysis-page.runs.spec.ts` 35, `chart-analysis-page.editor.spec.ts` 10, `chart-analysis-page.strategy.spec.ts` 5.
- `compare/` · `split-panel-recovery.spec.ts` 24, `synthetic.spec.ts` 7, `split-panels.spec.ts` 5.
- `workspace/` · `chart-panels.spec.ts` 4.
- `datafeed/` · `candle-reader.spec.ts` 21, `candle-feed.spec.ts` 49, `session-bars.spec.ts` 32, `session-calendar.spec.ts` 20, `aggregate.spec.ts` 10, `market-status.spec.ts` 12, `feed-age.spec.ts` 10, `live-tick.spec.ts` 7, `live-tick.wick.spec.ts` 7, `candle-recovery-pages.spec.ts` 16.
- `datafeed/quality/` · `data-quality.spec.ts` 30.
- `scripts/` · `script-changes.spec.ts` 4.

Retain the earlier combined checks. See [Focus](READY-C39-focus-prices.md), [quiet retries](READY-C39-quiet-polls.md), [range ownership](READY-C39-linked-ranges.md) and [script sharing](READY-C39-linked-source.md). Please include interrupted Focus return, real frame ordering, both market states, no extra display submissions and the prior long outage mock in the combined browser gate.

## 05:47 items 2–5 · included candidate `21ad7244`

Review through `21ad724438c7ac80cde645000190d887800938ed` on `origin/wip/feat/chart-readability`. Item 1 was handed over separately at `11d043af`. Items 2–5 use the existing `chart-readability` guard. No flag defaults, orders, styles or thresholds changed.

2. `85a957fe` · Keep the first missing leg provisional even with no pair yet. On `fdcdbf84`, 3/59 failed in `chart-synthetic-recovery.spec.ts` including `keeps the first %s load provisional until the open leg arrives on the timer` for M1 and H1. At 11:00:03 the 10:00 ratio stays absent. At 11:00:05 it closes at 4 with the late leg. **259/259** passed in eight files.
3. `abaabf5e` · Start each session read at the earliest provisional UTC instant. On `85a957fe`, 12/71 failed in the same file including `returns to the first open gap on %s after later pairs arrive` on all ten session intervals and two first-load cases. An additional check caught a lost forming row at equal end times. Fixtures carrying a closed venue now state its actual break, with the original price assertions unchanged. **244/244** passed in six files.
4. `c1a1a309` · Check actual trading time through the next bar or venue close. On `abaabf5e`, 3/76 failed in the same file including `waits for %s trading entirely inside the other hour on first load and resync` for 09:30–09:45 and 09:59–10:00 plus the 2h opening. The exact right boundary and an entirely closed period still permit a carry. **195/195** passed in six files.
5. `21ad7244` · Watch and release both real instruments. On `c1a1a309`, 5/11 failed in `datafeed/market-status.spec.ts` including `identifies the closed leg independently of fresh activity on the other one`. A missing or expired calendar now says unknown. The page tests cover both synthetic kinds, ordinary symbols and flag off. **198/198** passed in seven files.

**398/398 distinct targeted cases** across items 2–5 using the latest run of each file during the four changes. Each ran separately with `LASCODIA_HEAVY_HELD=1 npm test -- <file>`. Both app and spec `tsc --noEmit` checks passed before each commit. Paths under `src/app/features/chart-analysis/` follow.

- `pages/chart-analysis-page/` · `chart-synthetic-recovery.spec.ts` 76, `chart-analysis-page.route.spec.ts` 36, `chart-analysis-page.live.spec.ts` 30, `chart-analysis-page.quote-age.spec.ts` 4, `chart-candle-recovery.spec.ts` 52, `chart-session-store.spec.ts` 9.
- `datafeed/` · `candle-feed.spec.ts` 49, `candle-reader.spec.ts` 21, `session-bars.spec.ts` 32, `session-calendar.spec.ts` 20, `aggregate.spec.ts` 10, `market-status.spec.ts` 12, `quality/data-quality.spec.ts` 30, `feed-age.spec.ts` 10.
- `compare/synthetic.spec.ts` 7.

Risks at this revision include longer reads for a quiet open leg, legitimate gaps while a price is unavailable and two real session-state GET watchers per synthetic. The integrator should verify both flag states, no new display writes, the late 10:00 price, venue boundaries and the unknown and closed labels in the combined mocked browser gate.

### Linked pane script requests · separate review

Pushed `38118caa0ce4493edba6007583cd995a2b2adf21` on `origin/wip/feat/chart-readability`. Under `chart-readability`, cancel a linked pane’s script subscription with its pane, reader or script. Ignore a retired reply, keep matching work across ticks, prevent a denied or unready pane from drawing even a shared layer and restore completed work through Focus. No flag defaults, Pine calculations or order paths changed.

On `f0fa9df3`, 10/35 failed in `chart-linked-charts.spec.ts` including `releases the old %s request even if the same pane and key come straight back` (symbol, interval, remove and add, retry), `cancels the previous source and clears its result on a saved script change` and `cancels both sides of Focus, preserves the completed layer and never starts a run on Return`.

**123/123** passed in single-file default unit runs under `src/app/features/chart-analysis/`. In `pages/chart-analysis-page/`, `chart-linked-charts.spec.ts` 35, `chart-analysis-page.split.spec.ts` 10, `secondary-candle-reader.spec.ts` 3, `chart-analysis-page.route.spec.ts` 31 and `chart-analysis-page.compare.spec.ts` 18. Also `compare/split-panel-recovery.spec.ts` 22 and `workspace/chart-panels.spec.ts` 4. Both app and spec type checks passed.

This covers the linked request lifecycle. Matching a completed main-chart result to the exact pane script and rejecting delayed ranges from a retired host remain separate checks. The integrator should verify display-only Focus and Return produce zero new script submissions and unchanged plot values in the combined gate.

## 05:47 item 1 · shared calendar · included candidate `11d043af`

Pushed `11d043aff5324f57259227a3327c15555dfa0e3b` to `origin/wip/feat/chart-readability`. Take `11d043af` on its own for the seven secondary chart changes. The preceding `38118caa` concerns linked Pine runs and can be reviewed separately.

Item 1 only of the 05:47 review. Guarded `learnSession` callers can share the same trading-hours request. When the first caller aborts or changes series before its answer lands, the remaining current callers share one replacement lookup. A cancelled waiter ignores the answer. A new reader causes no retry under the old reader. An actual access refusal still reaches the guarded chart.

**178/178 targeted unit tests passed** under `src/app/features/chart-analysis/`, each via `LASCODIA_HEAVY_HELD=1 npm test -- <one file>`. `datafeed/candle-reader.spec.ts` 21, `datafeed/candle-feed.spec.ts` 49, `pages/chart-analysis-page/chart-synthetic-recovery.spec.ts` 55, `pages/chart-analysis-page/chart-analysis-page.route.spec.ts` 31 and `compare/split-panel-recovery.spec.ts` 22. Both app and spec `tsc --noEmit` checks passed.

Reverse proof on `38118caa` · 3/21 failed in `datafeed/candle-reader.spec.ts`. `retries the main chart’s shared trading hours after panel %s and keeps the 14:30 open` failed for abort and selection change. `drops just the cancelled waiter, and sends no retry after a reader change` also failed. With the fix, one first read plus one retry serves two surviving callers and the 14:46 UTC print belongs to 14:30. The 05:47 items 2–5 remain separate.

## C39 and C40 · included candidate `70c87919`

Pushed `70c8791956d0681b315b005a6d62e04ff99d8d0e` to `origin/wip/feat/chart-readability`. Includes the 05:10, 05:15 and 05:18 fixes and the 05:27 and 05:33 reader set. **The account startup failure in the earlier 05:15 report is resolved.** No changes to flag defaults. Please review the panel changes together with `de1728aa` and `3f1c4f03`.

### Accepted reader changes

The account correction `de1728aa` and the interruption fix `5492ea6c` were already on the WIP branch when the 05:27 note arrived. I kept history intact and applied the integrator's fixes in order. Both the original regressions and the incoming tests now pass together.

- `71ccfb65` ← `51c367f1` · `display/trade-inspector/inspector-link-guard.spec.ts` · `allows a current link through an identical poll and retires its URL on teardown`. Direct listener removal. Recheck the four original component failures in the combined gate.
- `0434d1c5` ← `4417b26a` · The session store keeps the newer two-leg path with the integrator's optional cancellation tuple. `e8eae7fe` applies those types to split and comparison calls and the exact toolbar injection change from `f8cd4279`. Both app and spec checks initially reported the same 15 errors (4 main or history, 5 secondary, 6 toolbar). Both now exit zero.
- `cb2ac514` ← `857c26d9` · `chart-analysis-page.route.spec.ts` · `asks again for the main symbol’s pending session, and keeps the loaded candles`. The merged `followCandleScope` and session lookup match the integrator's version including reader selection.
- `3f1c4f03` ← `87dc8009` · `datafeed/candle-reader.spec.ts` · `keeps an unguarded load, a session tail and a synthetic on an account-only change`, `drops the same reads on a change of organisation`. `secondary-candle-reader.spec.ts` went from 1/3 before `de1728aa`, to 2/3 with the controller fix alone, to **3/3 with the shared fix**. Both variants of `keeps every loaded and pending chart when the account list fills after startup (%s)` now pass. Three panels end ready at 11, 12 and 13, comparisons at 14 and 15, all six performance tiles at +20%, six total reads. A further switch during Focus retains those results. See the earlier 05:15 record for the private account guard tests.
- `e6e14a63` ← `c474eda4` · `chart-analysis-page.route.spec.ts` · `%s after a symbol switch inside Focus and the return`, pending and known sessions. Both failed on the missing split mock in this branch (2/31). `6e215cf1` supplies the split callback and asserts a single restore. All 31 pass, with a third calendar request only for the still-pending lookup.

### Secondary charts and account startup

- `676685cb` · `compare/split-panel-recovery.spec.ts` · `rejects the first A %s after A → B → A`, `a superseded page cannot prepend bars or finish a newer scroll`, `does not complete a replacement host at the same index`. Before on `c95c51b2`, 9/11 failed. Requests and history completion now belong to their originating panel and host.
- `5751c4d5` · same file · `keeps confirmed panels on Return and releases an interrupted history host exactly once`, `offers Retry on Return if the first load was interrupted instead of staying on Loading`, `does not reinstate refused prices when returning from Focus`. Before on `676685cb` with the previous restore callback extracted, 5/19 failed. Focus keeps confirmed bars and offers a manual retry for interrupted first reads.
- `57383c5f` · `pages/chart-analysis-page/chart-analysis-page.compare.spec.ts` · `checks %s again before publishing the entire group`, `withdraws only the refused comparison on scroll, preserving the other chart`, `extends the first comparison again when the target moves during the second read`. Before on `5751c4d5`, 10/15 failed. One intermediate failure in 17 exposed a moving left edge during the second read.
- `cd138e03` · `compare/split-panel-recovery.spec.ts` · `keeps an early closing venue still while the other panel trades through the same hour`. Before on `57383c5f`, 2/22 failed. In `chart-analysis-page.compare.spec.ts`, `rejects stale and out-of-order comparison ticks including their wicks across scrollback` failed (1/18). In `chart-analysis-page.split.spec.ts`, `does not reuse an early close for another venue with the same trading hours` and `shows a venue hour in replay only at its own early close, independent of later prices` failed (2/10).

### Late prices after interruption

- `5492ea6c` · `pages/chart-analysis-page/chart-synthetic-recovery.spec.ts` · `keeps the tick for a late M1 leg on %s and confirms real prices on the next poll` for both spread and ratio. On `9e3c4224`, 6/53 failed across the new scenarios. With the fix, the tick survives until the second leg arrives. At T + 1 minute the ratio has OHLC 3, 6, 2, 4 and the spread 4, 12, 0, 8. Four reads across catch-up and retry, zero on the next M1 timer.
- `5492ea6c` · same file · `keeps a wholly missing H1 bucket provisional across a newer bar until the other leg arrives` and `names a missing leg on an %s calendar without inventing a price, including after Focus`. Neither an unknown calendar nor an open one confirms a missing leg. A later good bar can display without moving the stored boundary past the gap. `retries when the missing leg returned no M1 rows at all` exposed one additional failure in 55 during implementation.
- `5492ea6c` · same file · `carries only the minutes the exchange marks as closed, then waits for its first open minute`. At 08:01 the last price is valid for a leg opening at 08:02. The 08:02 price waits for that leg. The two earlier idle-leg assertions now supply explicit closure calendars per review. Guarded M1 loads can request one calendar per unknown leg. A prolonged outage can make the existing timer reread a growing range on each leg in pages of 5,000 rows.

### Export focus and two-symbol age

- `269fc6ed` · `chart/export/export-review.spec.ts` · `keeps the six export choices focusable during a paint and guards their native clicks` and `cancels a pending checkbox activation without losing focus, then accepts it after the same fills repaint`. Both failed on `5492ea6c` (2/36). The fieldset now uses `aria-disabled`. A native activation during paint is cancelled. Focus and the checked state survive three polls, with zero clipboard or download writes. The separate privacy condition for notes remains.
- `70c87919` · `pages/chart-analysis-page/chart-analysis-page.live.spec.ts` · `ages the spread by the slower leg while the faster leg keeps moving its price`, `never dates a cached seed from the other leg’s first or subsequent push`. Before on `269fc6ed`, 6/29 failed including recovery and Focus. The earlier two assertions about the newer instant now check the joined price's UTC timestamp directly. Quote age uses the older UTC print. `never dates a leg from a recovery cutoff or an undated price` covers missing times and a rejected older push.
- `70c87919` · `datafeed/quality/data-quality.spec.ts` · `names the slower leg at the same thresholds on the axis, in details and on the chip` failed on `269fc6ed` (1/30). With A at now−100 ms and B at now−300 ms, the price is 2 at now−100 ms, age 300 ms. The lagging symbol appears at amber (3 s) and red (15 s), and can switch as the other leg catches up. Tied timestamps have no lagging symbol. The axis says which leg is waiting before both prices have timestamps. Closed and replay policies and flag-off placement are unchanged.

### Turn 45 checks

**704/704 in 35 targeted default unit files**, one file per invocation with `LASCODIA_HEAVY_HELD=1 npm test -- <path>`. Paths below are relative to `src/app/features/chart-analysis/`. Each count is from the rerun on `70c87919`. Both `tsc --noEmit -p tsconfig.app.json` and `tsc --noEmit -p tsconfig.spec.json` passed. Incremental state is local to `tmp/`. Scoped two-pass formatting, parsing 27 TypeScript files and four templates and `git diff --check` passed.

- Panels, reader and integration · `compare/compare-series.spec.ts` 6, `compare/split-panel-recovery.spec.ts` 22, `datafeed/candle-reader.spec.ts` 18, `datafeed/live-tick.spec.ts` 7, `datafeed/live-tick.wick.spec.ts` 7, `datafeed/session-calendar.spec.ts` 20, `display/trade-inspector/inspector-link-guard.spec.ts` 7, `panels/panels.spec.ts` 31, `pages/chart-analysis-page/chart-analysis-page.compare.spec.ts` 18, `pages/chart-analysis-page/chart-analysis-page.history.spec.ts` 4, `pages/chart-analysis-page/chart-analysis-page.route.spec.ts` 31, `pages/chart-analysis-page/chart-analysis-page.split.spec.ts` 10, `pages/chart-analysis-page/chart-linked-charts.spec.ts` 23, `pages/chart-analysis-page/chart-toolbar-focus.directive.spec.ts` 9, `pages/chart-analysis-page/secondary-candle-reader.spec.ts` 3, `pages/chart-analysis-page/trade-layers-loader.spec.ts` 33, `replay/cut/information-cut.spec.ts` 21.
- Late-leg recovery · `compare/synthetic.spec.ts` 7, `datafeed/aggregate.spec.ts` 10, `datafeed/candle-feed.spec.ts` 49, `datafeed/candle-recovery-pages.spec.ts` 16, `datafeed/forming-bar.spec.ts` 15, `datafeed/session-bars.spec.ts` 32, `pages/chart-analysis-page/chart-candle-recovery.spec.ts` 52, `pages/chart-analysis-page/chart-session-store.spec.ts` 9, `pages/chart-analysis-page/chart-synthetic-recovery.spec.ts` 55.
- Export and age · `chart/export/export-access.spec.ts` 14, `chart/export/export-data.spec.ts` 18, `chart/export/export-review.spec.ts` 36, `display/chart-display-layer.spec.ts` 41, `datafeed/feed-age.spec.ts` 10, `datafeed/market-status.spec.ts` 6, `datafeed/quality/data-quality.spec.ts` 30, `pages/chart-analysis-page/chart-analysis-page.live.spec.ts` 30, `pages/chart-analysis-page/chart-analysis-page.quote-age.spec.ts` 4.

For the combined run include the previous [synthetic recovery](#synthetic-recovery-checks), [long interruption](#long-interruption-checks), [export](#c40-export-checks) and [04:23](#operator-regressions-and-reverse-proof) filters. Include the four original inspector component failures, Focus with pending and known calendars, account hydration with split panels and comparisons, keyboard Space during export repaint, the older symbol on both the axis and quality panel, a delayed M1 leg, an absent H1 leg, and a confirmed holiday. Check long names at narrow widths in both themes. Browser, component, build, visual, axe and performance gates remain with the integrator.

## 05:15 account list · included candidate `de1728aa`

Pushed `de1728aaa27d9d52fce59d13a34298c7af4fd89d` to `origin/wip/feat/chart-readability`. This corrects the account dependency in `676685cb`, `5751c4d5` and `57383c5f`. **Requires the integrator's fix to `9347c2f9`.** The shared feed and its selection logic are untouched here.

- `de1728aa` · `pages/chart-analysis-page/secondary-candle-reader.spec.ts` · `keeps every loaded and pending chart when the account list fills after startup (%s)`. Before, 2/3 failed on `cd138e03` with the page selector extracted unchanged. With the panel fix alone, the controller case passes for three panels (one already open), two comparisons, all six performance values (+20% each), six reads total, and the subsequent switch during Focus. Person, organisation and permission coverage also passes. **2/3 pass on this branch alone.** The shared-feed case calls the page's real `selectCandleReader()` on each account change. The first panel survives but both unfinished ones fail, comparison prices disappear and all six tile values are null. Rerun after the shared fix.
- Private account rows · `pages/chart-analysis-page/trade-layers-loader.spec.ts` 33/33 including `withdraws the previous book on a %s change before the reload effect runs` and `cancels and clears on account, symbol, tenant and replay changes, including scheduled paper reads`. The old position, order and paper fill arrays empty immediately. Late replies cannot restore them.
- Also passed `compare/split-panel-recovery.spec.ts` 22, `pages/chart-analysis-page/chart-analysis-page.compare.spec.ts` 18, `panels/panels.spec.ts` 31. Paths under `src/app/features/chart-analysis/`. Each ran separately with the 23:58 command.

## C39 synthetic recovery · included candidate `6318aebd`

Pushed `6318aebd3e75b428133d6f6f76f5b0183705dad8` to `origin/wip/feat/chart-readability`. Includes the [04:23 fixes](#operator-regressions-and-reverse-proof) and [long interruption work](#long-interruption-checks). [READY-C39-synthetic-recovery.md](READY-C39-synthetic-recovery.md) records the measurements and request costs. The operator controls `chart-readability`. No flag, keyboard, order, alert, HEAP, P2, engine, style or picture edits.

### Synthetic recovery checks

The unit regressions use the real `CandleFeedService` and `ChartSessionStore` with local service doubles. Live-price tests also exercise the page handler. Each failure count uses the cases present at that step.

| Commit | Spec and test | Reverse proof |
| --- | --- | --- |
| `e48f96b3` | `chart-synthetic-recovery.spec.ts` · `rebuilds a gap from the individual session tails with their own UTC boundaries`, `reports a current refusal of %s and cancels the unfinished sibling` | On `670ce365`, 11/13 failed. Session recovery requested the composite symbol. The replay and disabled paths passed. |
| `d21c5af9` | Same spec · `folds each leg before taking the bounds and advances only the confirmed hour`, `uses the prior M1 close of the idle leg, never the future one, and never polls M1 on a timer` | On `e48f96b3`, 14/28 failed. The single minute request could neither recover the spread bounds nor hold the idle market's preceding close. |
| `675e3526` | Same spec · `learns both session grids once for a guarded stored load, never on a timer or scroll back`, `keeps two equally sized holiday lists separate when the trading hours match` | On `d21c5af9`, 4/33 failed. The initial load skipped the calendars. Two venues could also reuse the same grid despite different closure dates. |
| `edbb9f2d` | Same spec · `rejects a shorter B minute answer even while A advances (Focus %s)`, `rejects a shorter B session even when the join still ends at the same UTC instant` | On `675e3526`, 4/38 failed. A newer joined time masked a shorter leg, and a different symbol could supply session data. |
| `49e63347` | `chart-analysis-page.live.spec.ts` · `uses the other leg’s recovered close on the first %s tick`, `rejoins a push during %s recovery without leaving an old-price wick`, `retires a pre-minute leg on a regular session poll without accepting an older replayed push` | On `edbb9f2d`, 5/25 failed. A price of 12 still used the old 2, giving 10 instead of 8. A further 2/27 failed before preserving a genuine high and expiring stale prints on routine polls. |
| `3ca15c54` | `chart-synthetic-recovery.spec.ts` · `withdraws only the hour whose divisor crossed zero even when a newer valid hour exists`, `keeps the latest of two unbounded hours closed to pushes until a valid successor arrives` | On `49e63347`, 3/41 failed. Provisional bars remained after the history join omitted them. A further 1/42 failed for two successive omissions. |
| `f9466f1c` | `e2e/chart-matrix.spec.ts` · `readability C39 a ratio recovers a gap from two real instruments without a trading action` | New isolated mock case for the combined gate. Syntax checked only. No browser result or browser reverse proof claimed. |
| `6318aebd` | `chart-synthetic-recovery.spec.ts` · `keeps refusal handling local to each caller when the %s requests the calendar first`, `refuses a shared calendar for a different instrument before learning facts or reading bars`, `rejects a different instrument anywhere in the initial stored leg before caching it` | On `f9466f1c`, 4/47 failed. Request order determined whether both callers swallowed the refusal or both rejected it. A mismatched calendar or stored row could seed the wrong symbol. The disabled case passed. |

**362/362 targeted default unit cases passed** across 19 files on the final source. Each ran separately with `LASCODIA_HEAVY_HELD=1 npm test -- <one file>`. Scoped formatting, syntax parsing of eight TypeScript files and whitespace checks passed. No type, component, browser or build job ran here.

| Spec under `src/app/features/chart-analysis/` | Passed |
| --- | ---: |
| `pages/chart-analysis-page/chart-synthetic-recovery.spec.ts` | 47 |
| `pages/chart-analysis-page/chart-candle-recovery.spec.ts` | 52 |
| `pages/chart-analysis-page/chart-session-store.spec.ts` | 9 |
| `pages/chart-analysis-page/chart-analysis-page.live.spec.ts` | 27 |
| `pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | 26 |
| `pages/chart-analysis-page/chart-analysis-page.quote-age.spec.ts` | 4 |
| `pages/chart-analysis-page/chart-analysis-page.history.spec.ts` | 4 |
| `pages/chart-analysis-page/chart-catch-up.spec.ts` | 8 |
| `compare/synthetic.spec.ts` | 7 |
| `datafeed/candle-feed.spec.ts` | 49 |
| `datafeed/candle-reader.spec.ts` | 15 |
| `datafeed/candle-recovery-pages.spec.ts` | 16 |
| `datafeed/session-bars.spec.ts` | 32 |
| `datafeed/session-calendar.spec.ts` | 20 |
| `datafeed/aggregate.spec.ts` | 10 |
| `datafeed/forming-bar.spec.ts` | 15 |
| `datafeed/fx-golden.spec.ts` | 7 |
| `datafeed/live-tick.spec.ts` | 7 |
| `datafeed/live-tick.wick.spec.ts` | 7 |

**Combined gate** · Use the isolated mock in `playwright.chart.config.ts` for `e2e/chart-matrix.spec.ts -g 'readability C39 a ratio recovers a gap'`. Expect three recovered H1 bars at the fixture UTC opens with prices 5, 4 and 3 on the chart and plotted series, volume 0, exactly two recovery reads (EURUSD/M1 and GBPUSD/M1), no composite request and no ticket. Check first-load calendar costs separately. Retain `e2e/chart-matrix.spec.ts -g 'readability C39|readability C40|readability C24|readability MODES'`, `e2e/order-safety.spec.ts -g 'chart readability order safety'`, `pages/chart-analysis-page/chart-analysis-page.routing.component.spec.ts`, `chart/chart-host.component.spec.ts` and earlier filters. Keep both flag states, complete history recovery, unchanged price and UTC anchors and Pine hashes under display changes, visible account and external exposure, zero unapproved requests or tickets, zero serious or critical axe findings, exact visuals and performance limits.

## C39 long interruptions and candle readers · included candidate `31773a14`

Pushed `31773a14f3d28b2c65a2f2f5f920c39ad836083e` to `origin/wip/feat/chart-readability`. Includes **both 04:23 fixes** `f9b4c133` and `116fcfc7` with [their test names and reverse proof](#operator-regressions-and-reverse-proof). See [READY-C39-long-gaps.md](READY-C39-long-gaps.md). The operator controls `chart-readability`. No change to flags, the keyboard handler, live orders, alerts, HEAP, P2, the engine, styles or baselines.

### Long interruption checks

| Commit | Test | Evidence before the fix |
| --- | --- | --- |
| `60ca2f62` | `recovers exactly %i closed minutes, newest page first`, `uses one page across a long weekend without synthesising a closed-market minute` | On `ea3b44f3`, 13/15 failed. Recovery stopped at 4,998 elapsed minutes. A further run failed 1/16 before rejecting a total smaller than the page. |
| `665c6127` | `moves the next resync to the last complete H1 bucket and folds the open one from its start` | On `60ca2f62`, 5/49 failed. The reader kept starting from the original bar after confirmed H1, M30, early-close and M1 folds. |
| `bbeed31d` | `restores the open H1 bar as forming and preserves its last recovered minute without a read` | With the old Focus resume extracted on `665c6127`, 3/52 failed. The open bar became stored, print precedence was lost and the wrong series could resume. |
| `9347c2f9` | `does not satisfy a refused leg from another reader’s cache`, `drops both pending legs even on A → B → A`, `selects the actual candle reader before any request, retires it on refusal and leaves the flag-off path alone` | With a selector that recorded the change but left cache and in-flight reads intact on `bbeed31d`, 11/12 initial reader cases failed. Before page wiring 1/25 route cases failed. The final matrix separates account and organisation changes. |
| `e2a9fbc0` | `waits for both fresh spread legs across a change of %s`, `restores the live spread and both UTC clocks after Focus even if older history replaced the cached build` | On `9347c2f9` with the existing Focus callback extracted, 5/19 failed. Cached live prices survived a switch or refusal. Focus could restore unrelated closes. |
| `31773a14` | `keeps the accepted leg prices with their bars when another build finishes before delivery`, `seeds the first live ratio from the accepted answer even after a different history join` | On `e2a9fbc0`, 1/15 reader and 1/26 route cases failed. The shared last build had already changed. The first tick gave 1.5 instead of 3. |

**377/377 targeted default unit cases passed** across 20 files in this turn, including the review fixes below. Each used `LASCODIA_HEAVY_HELD=1 npm test -- <one file>` separately. Counts use the final passing version of each file once. Scoped formatting, syntax parsing of 15 changed TypeScript files and two Angular templates and whitespace checks passed. Type checking remains with the integrator.

| Spec under `src/app/features/chart-analysis/` | Passed |
| --- | ---: |
| `chart/export/export-access.spec.ts` | 14 |
| `chart/export/export-data.spec.ts` | 18 |
| `chart/export/export-plots.spec.ts` | 4 |
| `chart/export/export-review.spec.ts` | 34 |
| `compare/synthetic.spec.ts` | 7 |
| `datafeed/aggregate.spec.ts` | 10 |
| `datafeed/bar-cache.spec.ts` | 3 |
| `datafeed/candle-feed.spec.ts` | 49 |
| `datafeed/candle-reader.spec.ts` | 15 |
| `datafeed/candle-recovery-pages.spec.ts` | 16 |
| `datafeed/forming-bar.spec.ts` | 15 |
| `datafeed/fx-golden.spec.ts` | 7 |
| `display/chart-display-layer.spec.ts` | 41 |
| `pages/chart-analysis-page/chart-analysis-page.history.spec.ts` | 4 |
| `pages/chart-analysis-page/chart-analysis-page.live.spec.ts` | 19 |
| `pages/chart-analysis-page/chart-analysis-page.quote-age.spec.ts` | 4 |
| `pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | 26 |
| `pages/chart-analysis-page/chart-candle-recovery.spec.ts` | 52 |
| `pages/chart-analysis-page/chart-layout-actions.spec.ts` | 30 |
| `pages/chart-analysis-page/chart-session-store.spec.ts` | 9 |

**Combined gate** · Retain [the operator review filters](#operator-regressions-and-reverse-proof) and [earlier C39 checks](#c39-candle-recovery-checks). Include `e2e/chart-matrix.spec.ts -g 'readability MODES'` under the isolated mock configuration. Check a hidden tab across a weekend, reader and account changes on cached ratio legs, held candles on Focus return and permission loss. Only normal recovery may page M1. Display controls must cause zero unapproved requests and zero tickets. Preserve all price and UTC anchors and Pine hashes under display changes, account and external exposure, 100% history recovery, zero serious or critical axe findings, exact visuals, both flag states, style and performance limits. The single-symbol M1 page tests establish no result for background reconstruction of a synthetic chart across different trading calendars.

## Operator review 04:23 · included candidate `116fcfc7`

Pushed `116fcfc74a15286a1f6671dcba18aa8488cfa5c6` to `origin/wip/feat/chart-readability`. Both required fixes use `chart-readability`. See [READY-C39-C40-review.md](READY-C39-C40-review.md). The console integrator owns the keyboard rewrite. This branch has no new changes to `chart-keyboard.ts`.

### Operator regressions and reverse proof

| Commit | Test | Before the fix |
| --- | --- | --- |
| `f9b4c133` | `uses B at now-300 after A at now-100 and places the spread at the later print` | On `bbeed31d`, 2/14 live cases failed. The real spread used stale B and produced 3 instead of 2. An unseeded ratio failed to update. Both now use the later UTC instant and still reject an older print from the same leg. |
| `116fcfc7` | `keeps a reviewed CSV across an identical paper poll and waits for the real marks paint before download`, `blocks %s writes while paint is pending, even with no previous fills` | On `f9b4c133` with the new layer method forwarding to the old painted records, 3/41 layer and 5/34 review cases failed. The second paper answer lost the document before draw. Empty records could authorise a write. Repaint now retains the same reviewed bytes on 14 identical fills and expires changed or absent fills. |

242/242 default unit cases passed, each run separately with `LASCODIA_HEAVY_HELD=1 npm test -- <one file>`. Exact filters under `src/app/features/chart-analysis/` follow.

| Spec | Passed |
| --- | ---: |
| `pages/chart-analysis-page/chart-analysis-page.live.spec.ts` | 14 |
| `pages/chart-analysis-page/chart-analysis-page.quote-age.spec.ts` | 4 |
| `compare/synthetic.spec.ts` | 7 |
| `pages/chart-analysis-page/chart-candle-recovery.spec.ts` | 52 |
| `display/chart-display-layer.spec.ts` | 41 |
| `chart/export/export-review.spec.ts` | 34 |
| `chart/export/export-access.spec.ts` | 14 |
| `chart/export/export-data.spec.ts` | 18 |
| `chart/export/export-plots.spec.ts` | 4 |
| `pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | 24 |
| `pages/chart-analysis-page/chart-layout-actions.spec.ts` | 30 |

**Combined gate only** · Keep the earlier checks below. Include `chart/chart-host.component.spec.ts` and `pages/chart-analysis-page/chart-analysis-page.routing.component.spec.ts` under the same root. In the isolated mocked `playwright.chart.config.ts` run use `e2e/chart-matrix.spec.ts -g 'readability C39|readability C40|readability C24'` and `e2e/order-safety.spec.ts -g 'chart readability order safety'`. Check paper preview across poll and repaint, byte equality, permission changes, no unapproved requests or tickets, both flags, anchors and Pine hashes, accessibility, exact visuals and performance. Build, components and browser evidence remain with the integrator.

## C39 candle recovery · included candidate `9dd1f480`

Pushed `9dd1f480d67f126e9bf6dd7d0041c9713a28ed3c` to `origin/wip/feat/chart-readability` after `fd41ebcf`. See [READY-C39-candles.md](READY-C39-candles.md). The operator controls `chart-readability`. No flag edits, live order handler, alert, HEAP, P2, engine, style or picture changes.

### C39 candle recovery checks

| Commit | Finding and regression | Evidence before the fix |
| --- | --- | --- |
| `e124de9f` | History ownership · `leaves the next main load busy even on a refresh of the same series`, `drops a page after a change of %s before effects flush` | On `fd41ebcf`, 9 failed and 1 passed in the initial recovery harness. The old page could release the new load, prepend to another account or shift replay after a switch. One failure covered the missing cancellation method. |
| `63b71178` | Hidden tab and reconnect · `supersedes a pre-gap session poll and shares the fresh read with the minute timer`, `invalidates pending reads before the settle interval on hide and reconnect` | On `e124de9f`, 17/28 recovery, 2/34 feed and 1/8 catch-up cases failed. A reconnect reused the first session read, a superseded M1 subscription stayed active and the calendar could change after cancellation. |
| `3606216a` | Access · `blocks review after a current %s denial through retry until fresh bars arrive`, `keeps a stored refusal for the active history page and M1 poll %j` | On `63b71178`, 4/38 feed and 5/22 route cases failed. Three route cases reached a stale reader or an unhandled refusal. Two covered missing revoke and Focus callbacks. Authentication and permission checks on delivery and retry also pass. |
| `fb5614d8` | Late ticks · `rejects an older push before a clock fallback can promote it to now, preserving the order quote boundary`, `does not widen an expired session during rollover` | On `3606216a`, 6/36 recovery and 3/11 live cases failed. An older tick could change the latest wick, a synthetic leg or the age and source. The tests pin the existing order quote and flag-off behavior. |
| `b48482f0` | Minute rows · `counts each closed M1 instant once and keeps recorded volume and spread on recovery`, `replaces closed tick-built minutes exactly and rejects subsequent prints from those minutes` | On `fb5614d8`, 6/44 feed and 3/40 recovery cases failed. Duplicates inflated volume, conflicting rows were accepted and an old print could win over a closed minute. |
| `b1516ce4` | Mocked journey · `readability C39 a history refusal retires export without changing candles, Pine or exposure` | Written for the combined gate. The earlier access reversals cover the model. No browser run here. |
| `0569315b` | Shared cache · `checks current selection before %s cache writes even before the abort effect runs`, `does not cache a resolved historical page for a different selection` | On `b1516ce4`, 4/49 feed cases failed. The old metadata, tail and history answers reached the feed before cancellation. The new cases keep the signal unaborted while changing the selection. |
| `9dd1f480` | Session close · `replaces a pre-gap session close on wake and keeps a print arriving during recovery` | On `0569315b`, 1/42 recovery cases failed. A five-minute-old print beat the returned close. The new check also keeps a 53-second-old print and a tick arriving during recovery. |

**303/303 targeted default unit cases passed** across 19 files. Each run used `LASCODIA_HEAVY_HELD=1 npm test -- <one file>` separately. Totals exclude repeats and runs before the fixes. Scoped two-pass `npm run format`, parsing 13 changed TypeScript files and `git diff --check` passed. Parsing does not establish type correctness.

| Spec under `src/app/features/chart-analysis/` | Passed |
| --- | ---: |
| `pages/chart-analysis-page/chart-candle-recovery.spec.ts` | 42 |
| `pages/chart-analysis-page/chart-analysis-page.history.spec.ts` | 4 |
| `pages/chart-analysis-page/chart-session-store.spec.ts` | 9 |
| `pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | 24 |
| `pages/chart-analysis-page/chart-analysis-page.live.spec.ts` | 11 |
| `pages/chart-analysis-page/chart-analysis-page.quote-age.spec.ts` | 4 |
| `pages/chart-analysis-page/chart-catch-up.spec.ts` | 8 |
| `datafeed/candle-feed.spec.ts` | 49 |
| `datafeed/aggregate.spec.ts` | 10 |
| `datafeed/forming-bar.spec.ts` | 15 |
| `datafeed/fx-golden.spec.ts` | 7 |
| `datafeed/session-bars.spec.ts` | 32 |
| `datafeed/live-tick.spec.ts` | 7 |
| `datafeed/live-tick.wick.spec.ts` | 7 |
| `datafeed/feed-age.spec.ts` | 9 |
| `datafeed/quality/request-sequencer.spec.ts` | 15 |
| `compare/synthetic.spec.ts` | 7 |
| `chart/export/export-access.spec.ts` | 14 |
| `chart/export/export-review.spec.ts` | 29 |

**Combined gate** · Include the 19 default files above, `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.routing.component.spec.ts`, `src/app/features/chart-analysis/chart/chart-host.component.spec.ts` and the [C40 export checks](#c40-export-checks) with the earlier filters.

- With the isolated mocked `playwright.chart.config.ts` include `e2e/chart-matrix.spec.ts -g 'readability C39|readability C40|readability C24'` and `e2e/order-safety.spec.ts -g 'chart readability order safety'`. The new test permits exactly one deliberate older H1 request ending 1 ms before the first bar, verifies the entitlement reason, and compares bars, plotted prices, Pine results and overlays before and after. No ticket, file or other unapproved request may occur. Preserve the network guard, exposure strip and both flag states.
- Retain 100% history recovery, unchanged price and time anchors and Pine hashes for display changes, zero critical or serious axe findings, the 28 kB compiled style limit, exact visuals and performance checks. No new pictures. Long gaps beyond one 5,000-row M1 page remain outside this evidence.

## C39 and C40 chart exports · included candidate `f774d3ff`

Pushed `f774d3ffaf02297b0afdfc539a92b0c0dc26b468` to `origin/wip/feat/chart-readability` after `f0f487cf`. See [READY-C40-exports.md](READY-C40-exports.md). The operator controls `chart-readability`. This change adds no network client, storage, live order path, configuration, global styles or baselines.

### C40 export checks

| Commit | Finding and regression | Reverse evidence |
| --- | --- | --- |
| `f04e7bcd` | Direct writes bypassed review. Layout actions · `%s opens review before touching the legacy host or any write surface` and `reports a refused snapshot to the assistant and never falls back to a screenshot` | On `f0f487cf`, 4 failed and 26 passed. All three actions reached the legacy host. The flag-off control kept its original calls. |
| `c3590cb9` | Private records and spreadsheet fields. Export data · `neutralises a spreadsheet formula in the source and exit note %j without changing negative numbers` | With the original RFC 4180 writer alone, 6 failed and 12 passed. The text guard covers whitespace, control characters, full-width signs and quoted values. Raw negative plot and money values stay numeric. |
| `e0126705` | Stale document and clipboard authority. Export review · `discards a prepared document on %s change and never revives it`, `rechecks the clipboard after creating the PNG item` and `revokes an unused URL after access changed during file preparation` | Removing the scope and confirmation guards gave 18 failures and 8 passes in the initial 26-case harness. With checks in place, stale file and clipboard actions produced zero writes. |
| `1134e04c` | A record map includes unpainted legs. Display layer · `exports only the painted cluster and retires it before a new filter, cut or scope paints` | Returning all records gave 1 failure and 37 passes. The painted subset contains 14 entries out of 28 legs. The pending or suppressed frame supplies none. |
| `30c6ad81` | A hidden Pine plot can retain its data-window flag. Export plots · `excludes hidden Pine plots and markers even if the data window still lists them, without changing Pine` | Filtering on data-window visibility alone gave 1 failure and 3 passes. The corrected view checks both flags on both panes and leaves the source model byte-identical. |
| `fe4679db` | Chart access and candle ownership. Export access · `refuses the frame before capture for %j` | Without the access checks, 12 failed and 2 passed. Reader, session, entitlement, loading, selected series and replay inconsistencies now prevent capture. The enabled page attaches the preview dialog inside the fullscreen chart. |
| `2b12a5a9` | A run can be replaced under the same key. Export review · `retires an old Pine column when the same layer key gets a new result (included %s)` | On `fe4679db`, 2 failed and 27 passed. Both an included column and one available for later selection survived the replacement. Both now expire. |
| `17b2f5e5` | Four mocked journeys · `readability C40` | Written for the combined gate. The reversals above cover the underlying model and guards. No browser result here. |
| `f774d3ff` | Candle reader in the page harness · `requires a fresh candle response for the new reader before reviewing the same series` | The existing A → B → A case failed on `17b2f5e5` with 14 passes because the prototype fixture lacked the two reader signals. Supplied them, retained the event-load assertion and added reader and error assertions. The new three-organisation test also passes. |

**297/297 targeted default unit cases passed**. Each ran separately using `LASCODIA_HEAVY_HELD=1 npm test -- <one file>`. Counts exclude repeat runs.

| Spec under `src/app/features/chart-analysis/` | Passed |
| --- | ---: |
| `pages/chart-analysis-page/chart-layout-actions.spec.ts` | 30 |
| `chart/export/export-access.spec.ts` | 14 |
| `chart/export/export-data.spec.ts` | 18 |
| `chart/export/export-plots.spec.ts` | 4 |
| `chart/export/export-review.spec.ts` | 29 |
| `display/chart-display-layer.spec.ts` | 38 |
| `chart/snapshot.spec.ts` | 6 |
| `chart/plotted-bars.spec.ts` | 10 |
| `pages/chart-analysis-page/chart-session-store.spec.ts` | 9 |
| `pages/chart-analysis-page/chart-keyboard.spec.ts` | 42 |
| `chart-commands.spec.ts` | 60 |
| `replay/cut/information-cut.spec.ts` | 21 |
| `pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | 16 |

Scoped two-pass formatting, syntax parsing of 18 TypeScript files and three Angular templates, and `git diff --check` passed. The preview style initializer is 2,258 source bytes. No local compilation, component suite, browser or visual execution.

**Integrator filters**

- Include the 13 files above, `src/app/features/chart-analysis/chart/chart-host.component.spec.ts`, `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.routing.component.spec.ts` and the [C39 fill and link checks](#c39-fill-and-link-checks).
- Under the isolated mocked `playwright.chart.config.ts`, include `e2e/chart-matrix.spec.ts -g 'readability C40|readability C39|readability C24'` and `e2e/order-safety.spec.ts -g 'chart readability order safety'`. Preserve the earlier filters and the network block. C40 adds exact CSV and PNG file and stub clipboard comparisons, opt-in and redaction checks, Alt+S, focus return, full-page axe, revocation at 390 px, 347 known UTC bars at replay and a flag-off six-column CSV and direct PNG.
- Keep the 28 kB compiled component limit, 100% history recovery, zero changed anchors or Pine hashes, zero tickets or disallowed requests, zero serious or critical findings, exact visuals and performance bars. Verify the new image composition, opt-in numbered Pine columns and CSV row types described in READY. No baseline updates.

## C39 duplicate fills and historical links · included candidate `8380f62d`

Pushed `8380f62dbfe62d3858ef82ed6c9c3f66969efc59` to `origin/wip/feat/chart-readability` after `f22c2d26`. See [READY-C39-fills.md](READY-C39-fills.md). Behavior uses the existing `chart-readability` flag. No live order handler, alert, HEAP, configuration, engine, style or baseline changes.

### C39 fill and link checks

| Commit | Finding and regression | Reverse evidence |
| --- | --- | --- |
| `8fb6b42f` | Picker, markers and paper details disagreed. Trade layers · `uses one complete paper correction per ID and keeps distinct fills (isolated %s)` and `uses the raw received count for the cap on an overlapping paper page` | On `f22c2d26`, 3 failed and 28 passed. Both pages counted four rows for two executions. The cap fixture showed 300 executions for 299 IDs. The legacy response identity control passes. |
| `3b19b1d2` | Show all restored stale data. Trade layers · `keeps an isolated correction on restore without adding older fills to the original page` | On `8fb6b42f`, 1 failed and 32 passed. Restore showed the original 0.01 lots before the new GET completed. The correction now survives a 503 without adding an older isolated trade. |
| `a6bf0123` | Orphan exits and shared position numbers. Chart records · `replaces both closed legs together while retaining distinct partial fills on the same candle` and `keeps equal position numbers on two scoped accounts distinct through both inspectors` | On `3b19b1d2`, 2 failed and 5 passed. A withdrawn exit remained and the second account displaced the first, giving two legs instead of four. |
| `73b55f2a` | Unrelated detail responses. Inspector loader · `does not follow a position answer outside the selected trade %j` and `rejects mismatched order and investigation answers without following their signal` | On `a6bf0123`, 4 failed and 6 passed. Another account, position ID or symbol appeared as a successful position. The mismatched order also reached evidence. |
| `0963e1d7` | Undated dossier and refused links. Inspector links · `uses the recorded entry when the decision time is unavailable and never links to the current dossier` and `honours explicit read refusals even with route access and drops links at a replay cut` | On `73b55f2a`, 2 failed and 4 passed. Paper links had no asOf and the denied chain still had a URL. |
| `5e82d149` | Stale anchor activation. Link guard · `stops the rendered link before a router or native action after %s changes`, `rechecks the route permission at activation without waiting for another paint` and `rejects a changed as-of instant, a hidden dossier and a different selection with identical IDs` | Without the capture guard, six event harness cases failed. With it, stale click, auxiliary click, context menu, drag and Enter events never reached the listener. The seventh case allows an unchanged selection. Real RouterLink integration awaits the component gate. |
| `2c86a28c` | Cross-scope timeline. Chart timeline · `shares distinct scoped fills across the picker, chart, summary and linked trade` and `retires loaded and pending timeline evidence immediately on %s changes` | On `5e82d149`, 5 failed and 1 passed. The picker reported seven fills instead of three. Previous data survived four scope changes. The flag-off control passed. |
| `297f587b` | Separate comparison GET. Inspector loader · `keeps a separate inspector timeline read in the same scope and counts each partial fill once` and `rejects a mismatched trade timeline %j` | On `2c86a28c`, 3 failed and 10 passed. Excluded and repeated fills survived in the comparison. Another strategy and another symbol were accepted. |
| `fa524cec` | The dock kept unplotted corrections. Inspector selection · `expires the dock on a %s correction outside the marker fields` | On `297f587b`, 3 failed and 8 passed. Changing a paper stop, closed position’s opening order or timeline order kept the prior subject. |
| `79e8fc51` | Mocked journey · `readability C39 reconciles repeated fills and intercepts a withdrawn historical link before repaint` | Written for the combined gate. It uses the paper, selection and activation regressions above. No local browser result. |
| `93623774` | Expired-session navigation. Inspector reads · `withdraws the historical position link on an expired session %j` | On `79e8fc51`, 3 failed and 8 passed. Envelope codes 401 and -401 and HTTP 401 left a position URL available. |
| `8380f62d` | Ambiguous timeline IDs. Chart timeline · `keeps a reused fill number distinct across classes, legs and accounts without guessing pairs`. Inspector loader · `does not guess a historical comparison when the same fill ID belongs to multiple sources` | On `93623774`, timeline 1 failed and 6 passed, inspector loader 1 failed and 13 passed. A map keyed by raw fill ID alone lost distinct rows and the comparison still reported success. The fixture now retains five marks and blocks the ambiguous comparison. |

**211/211 targeted default unit cases passed**, excluding repeats. Each file ran separately under the 23:58 instruction with `LASCODIA_HEAVY_HELD=1 npm test -- <one file>`.

| Spec under `src/app/features/chart-analysis/` | Passed |
| --- | ---: |
| `pages/chart-analysis-page/trade-layers-loader.spec.ts` | 33 |
| `pages/chart-analysis-page/chart-trade-timeline.spec.ts` | 7 |
| `display/inspector/chart-records.spec.ts` | 7 |
| `display/trade-inspector/trade-inspector-links.spec.ts` | 6 |
| `display/trade-inspector/inspector-link-guard.spec.ts` | 7 |
| `display/trade-inspector/trade-inspector-loader.spec.ts` | 14 |
| `display/trade-inspector/trade-inspector-selection.spec.ts` | 11 |
| `display/trade-inspector/trade-inspector-reads.service.spec.ts` | 11 |
| `display/trade-inspector/trade-inspector-subject.spec.ts` | 5 |
| `display/trade-inspector/trade-inspector-model.spec.ts` | 12 |
| `display/trade-inspector/execution-comparison.spec.ts` | 8 |
| `display/trade-inspector/decision-reconstruction.spec.ts` | 11 |
| `display/strategy-filter/strategy-filter.spec.ts` | 4 |
| `display/inspector/inspector-model.spec.ts` | 10 |
| `display/clusters.spec.ts` | 4 |
| `display/chart-display-layer.spec.ts` | 37 |
| `replay/cut/chart-projections.spec.ts` | 8 |
| `overlays/trade-layer.spec.ts` | 16 |

Pointing each final spec’s implementation import alone at its `f22c2d26` version produced **28 assertion failures**. Failed / passed counts were trade layers 4/29, chart timeline 6/1, chart records 2/5, inspector links 2/4, inspector loader 8/6, selection 3/8 and reads 3/8. The new event harness is separate. No temporary source copies remain. All 24 TypeScript files and both Angular templates parsed. Scoped formatting and `git diff --check` passed. No local build, component test, browser or visual gate ran.

**Integrator filters**

- Include the files above and `src/app/features/chart-analysis/display/trade-inspector/trade-inspector.component.spec.ts` (9 cases, including `blocks a stale RouterLink before the next render and preserves allowed navigation`). Keep the page and host component checks.
- With isolated mocks in `playwright.chart.config.ts`, include `e2e/chart-matrix.spec.ts -g 'readability C39|readability INSP|readability C24|readability recovers every suppressed leg'`. C39 now has four cases. The new test expects 62 rows → 60 paper executions, 10 for strategy 1208, 14 cluster members, 0.73 lots for #7001 in both inspectors, the original asOf and zero forwarded clicks after a stop correction. Keep the account and external strip and both safety guards active.
- Keep `e2e/order-safety.spec.ts -g 'chart readability order safety'`, [C39 exposure](#c39-exposure-checks), [C39 inspector](#c39-inspector-checks) and previous combined filters. Recheck both flag states, 100% historical recovery, unchanged price, time and Pine hashes, zero unapproved requests or tickets, zero serious or critical axe findings, compiled budgets, exact visuals and performance without re-recording.

## C39 exposure refresh · included candidate `50f35c54`

Pushed `50f35c5468c78d6ccbb97d2ed779e05cc318a242` to `origin/wip/feat/chart-readability` after `ce5b8b55`. See [READY-C39-exposure.md](READY-C39-exposure.md). The existing `chart-readability` flag gates the changes. There are no flag configuration, live order handler, alert, style, engine or baseline edits.

### C39 exposure checks

Model, feed, loader and live below refer to the first four files in the results table. Reverse results are from before each fix.

| Commit | Finding and regression | Reverse evidence |
| --- | --- | --- |
| `84312bb1` | Duplicate tickets. Model · `counts each external account and ticket once across the strip, entry lines and details` and `keeps distinct long ticket strings and flags conflicting repeats without inventing a fill` | On `ce5b8b55`, 2 failed and 6 passed. Four tickets on EURUSD and four elsewhere appeared instead of two each, and the hidden count was five instead of three. A conflicting repeat produced a third row. |
| `69bde247` | Reused private snapshots. Feed · `requires a fresh answer on return from %s even when the scope key repeats` and `drops last known rows on denial %s` | On `84312bb1`, 6 failed and 2 passed. Permission restoration, replay exit and return from an empty scope showed the old answer. Codes -14, 403 and 401 retained rows. The A to B to A cancellation and -403 controls already passed. |
| `55a9ac4c` | Late broker data. Feed · `rejects an older snapshot per account while another advances and keeps one price through details`, `uses the newest duplicate account page row in either order and ignores unselected accounts` and `keeps the last known line visibly stale through failure and a late poll but never across a missing account` | On `69bde247`, 3 failed and 8 passed. Older empty rows erased reported entries, page order decided the winner and a failed poll left a fresh-looking line. |
| `664109a1` | Reconnect gap. Live · `catches up external exposure and the full book once after a trading reconnect with layers hidden` and `leaves tab visibility to the external poller and reconnects to the legacy path with readability off`. Feed · `supersedes a pending poll on reconnect and keeps the visibility and permission gates` | On `55a9ac4c`, live 2 failed and 5 passed, feed 1 failed and 11 passed. No immediate external refresh, two paper reads and no feed refresh method. |
| `87d289be` | Previous book before reload. Loader · `withdraws the previous book on a %s change before the reload effect runs` | On `664109a1`, 5 failed and 16 passed. The old account still answered ready after account, symbol, identity, permission and replay changes. |
| `2a6640d9` | Delayed working-order refusal. Loader · `withdraws working orders on one denied status without waiting for pending siblings` | On `87d289be`, 1 failed and 21 passed. A -403 response left order 1 visible while two other statuses were pending. |
| `c9819108` | Denied book and paper pages. Loader · `removes denied positions, orders and both paper pages without fallback on %s` | On `2a6640d9`, 5 failed and 22 passed. -14, -401, 401, 403 and HTTP 401 left the previous position in the unavailable feed. After the fix both paper pages clear and the same three paper calls suffice. |
| `5a7ce946` | Mocked browser coverage · `readability C39 keeps the external strip, line and pin on the newest scoped snapshot` | Written for the combined run. No local browser result. The unit reversals in `84312bb1` and `55a9ac4c` cover duplicate and delayed input. |
| `6daf06ec` | False zero. Model · `never reports an empty stale or undated snapshot as flat (%j)` | On `5a7ce946`, 4 failed and 8 passed. A 61-second age, a stale flag, timestamp zero and a future timestamp each returned zero. The fresh control still returns zero. |
| `50f35c54` | Strategies permission cleared an authorised book. Loader · `keeps authorised exposure through a paper permission change and a failed refresh` | On `6daf06ec`, 1 failed and 27 passed. The position feed went to loading when only strategies.read changed. The account rows now survive a 500 and a 503 while revoked paper rows stay absent. |

**144/144 targeted unit cases passed** on `50f35c54`. Each file ran separately with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the operator’s 23:58 rule.

| Spec under `src/app/features/chart-analysis/` | Passed |
| --- | ---: |
| `display/exposure/exposure-model.spec.ts` | 12 |
| `display/exposure/external-exposure.service.spec.ts` | 12 |
| `pages/chart-analysis-page/trade-layers-loader.spec.ts` | 28 |
| `pages/chart-analysis-page/chart-analysis-page.live.spec.ts` | 7 |
| `pages/chart-analysis-page/chart-catch-up.spec.ts` | 7 |
| `overlays/trade-layer.spec.ts` | 16 |
| `display/inspector/inspector-model.spec.ts` | 10 |
| `display/chart-display-layer.spec.ts` | 37 |
| `datafeed/quality/request-sequencer.spec.ts` | 15 |

Pointing each final spec’s implementation import alone at its `ce5b8b55` source gave model 6 failed / 6 passed, feed 10 failed / 2 passed and loader 12 failed / 16 passed. Two feed cases reached a missing field or method first. The delayed page had removed the row and the original feed lacked refresh. All other reverse failures were assertion mismatches. No temporary copies remain in source. All 11 changed TypeScript files parsed, scoped formatting and `git diff --check` passed. No build, component, browser or visual job ran locally.

**Integrator filters**

- Include `src/app/features/chart-analysis/display/exposure/exposure-strip.component.spec.ts` (5 cases), page and chart-host component checks, and the nine files above.
- With isolated mocks in `playwright.chart.config.ts`, run `e2e/chart-matrix.spec.ts -g 'readability C39|readability refreshes scoped exposure|readability preserves the strip'`. C39 now includes three cases. In the new case pin external ticket 9002 and check 0.15 → 0.07 → 0.07 stale → 0.15 lots, unchanged 1.14849, the reported age, one external line, one other-symbol ticket and the account book throughout. Keep the request and transient ticket guards.
- Include `e2e/chart-dense.spec.ts -g 'readability .*external|readability discards the previous symbol'` and `e2e/order-safety.spec.ts -g 'chart readability order safety'`. Recheck stale within 15,000 ms, no grabs or tickets and no forbidden requests. Include the [inspector filters](#c39-inspector-checks) and earlier combined checks for both flag states, zero serious or critical axe findings, budgets, exact visuals and performance. Do not re-record.

## C39 inspector refresh · included candidate `2975c555`

Pushed `2975c555155b3936613ed9ea865ebc3941677f74` to `origin/wip/feat/chart-readability` after `b69982c8`. See [READY-C39-inspector.md](READY-C39-inspector.md). All production changes use the existing `chart-readability` gate. The live order flag, trading handlers, alert code, styles and snapshots are unchanged.

### C39 inspector checks

Unless specified, the tests below are in `display/chart-display-layer.spec.ts`. Paths are relative to `src/app/features/chart-analysis/`.

| Commit | Finding and regression | Reverse evidence |
| --- | --- | --- |
| `9a72b967` | Stale pin and live region. `refreshes a pinned cluster and its announcement from corrected fills without moving focus` and `clears the whole pin and live region when a cluster member vanishes or reaches the cut` | On `b69982c8`, 2 failed and 19 passed. The row retained 0.01 lots after correction to 0.73 and the withdrawn cluster still announced 14 marks. |
| `9b83ffa7` | Old keyboard, hover and touch targets. `requires a fresh keyboard choice when the previous cluster is hidden during repaint`, `does not start a delayed hover on pixels waiting for a new history paint` and `consumes a cluster touch begun %s refresh without opening reused IDs` | On `9a72b967`, 4 failed and 21 passed. Shift+Enter still resolved a hidden fill. A delayed hover and both touches reopened the cluster. |
| `97323529` | Withdrawn pixels reached editable listeners. `keeps capture through a permission loss and ignores withdrawn pixels until repaint` and `protects the old external grab band and fit chip while switching to replay` | On `9b83ffa7`, 2 failed and 25 passed. The listeners received two release and click events in the first case and three pointer downs in the second. Both counts are now zero until repaint. |
| `cb4d3bc2` | Stale Tester report. `drops a Tester pin on source change %j even when the report and trade numbers match`, `withdraws a Tester pin on a corrected report row even within one run`, `withdraws Tester detail at the exclusive exit boundary even on an entry hit` and `reformats a surviving Tester pin without changing Pine and clears it on permission loss` | On `97323529`, 6 failed and 27 passed. A different script key, symbol or strategy id kept the pin. A correction from 73 to 42 USD and a cut exactly at exit left old details visible. The display zone and precision stayed stale. |
| `6b3671a6` | Row actions survived a page change. `limits row actions to the current pin and keeps explicit Focus restoration separate`, `rejects detail actions as soon as the cut moves, before the next display update` and `rejects the old page between a same-ID correction and the next DOM paint` | On `cb4d3bc2`, 3 failed and 33 passed in the first run. A non-member and an expired Tester record were returned. The page guard was absent. Component event and clipboard cases await the integrator. |
| `48c108eb` | Added `readability C39 refreshes a pinned fill and withdraws it on a mocked permission change` and `readability C39 requires a new Pine hit when a run reuses the same trade number` to `e2e/chart-matrix.spec.ts`. | The prior browser cases used fixed permissions and a single run. No browser execution here. The first case also exercises the full dock in `f2ac5c98`. |
| `f2ac5c98` | The dock retained a withdrawn subject and hidden Tester details could return. `display/trade-inspector/trade-inspector-selection.spec.ts` covers `clears both detail views on %j without reopening on return`, `keeps the same dock across an identical poll but drops a correction with the same mark ID`, `never restores a withdrawn record on a late return` and `invalidates both Tester details on a suspended or replaced run %j`. | 8 failed with the two plain selection signals in isolation and 8 passed with linked signals. This isolates selection state. The original page also had a reset effect for symbol, account and replay changes. Page integration awaits the mocked run. |
| `2975c555` | Reused Pine hit regions. `scripts/script-renderer.spec.ts` · `invalidates both panes of a replaced run before repaint only with readability enabled (%s)` and `rejects a queued Pine hit when the host has received a replacement before the display effect` in the display layer. | On `f2ac5c98`, renderer 1 failed and 35 passed, display layer 1 failed and 36 passed. The old tooltip returned trade #7 and the queued hit opened it. The flag-off control passed before and after. |

**115/115 targeted unit cases passed** across nine separate default Vitest invocations, excluding repeats. The 23:58 rule applies to each `LASCODIA_HEAVY_HELD=1 npm test -- <one file>` run.

| Spec | Passed |
| --- | ---: |
| `display/chart-display-layer.spec.ts` | 37 |
| `display/inspector/inspector-model.spec.ts` | 10 |
| `display/inspector/tester-records.spec.ts` | 2 |
| `display/trade-inspector/trade-inspector-selection.spec.ts` | 8 |
| `display/trade-inspector/trade-inspector-subject.spec.ts` | 5 |
| `display/trade-inspector/trade-inspector-loader.spec.ts` | 6 |
| `overlays/overlay-hits.spec.ts` | 3 |
| `replay/cut/chart-projections.spec.ts` | 8 |
| `scripts/script-renderer.spec.ts` | 36 |

With just the implementation import of the final display-layer spec pointed at the `b69982c8` version, 18 failed and 19 passed. Sixteen failures were assertion mismatches. Two cases hit the missing `currentPage` method first. All 14 changed TypeScript files and both inline Angular templates parsed without syntax errors. Scoped formatting and `git diff --check` passed. No local compilation or browser gate ran.

**Integrator filters**

- Include `src/app/features/chart-analysis/display/inspector/mark-inspector.component.spec.ts` (13 cases). The new cases are `refuses keyboard, clipboard and button actions after the rendered page has expired` and `never announces a previous page’s clipboard result after the pin changes`. Include `src/app/features/chart-analysis/chart/chart-host.component.spec.ts` and the page component checks in the combined run.
- Use the isolated mocked `playwright.chart.config.ts` with `e2e/chart-matrix.spec.ts -g 'readability C39'` (2). Confirm focus stays on #7001 through the 0.73 lot correction, both detail surfaces close on revoked access, the account and external strip remains visible, and a replacement Tester run requires a fresh hit. Keep the request and transient ticket guards active.
- Keep `e2e/chart-matrix.spec.ts -g 'readability (opens Tester details|INSP|C23|C24|C37 touch inspection|MODES Focus|geometry and history matrix|recovers every suppressed leg)'` and `e2e/order-safety.spec.ts -g 'chart readability order safety'` alongside the [earlier filters](#c37-touch-checks). Verify both flag states, zero serious or critical axe findings, compiled budgets, exact visuals and performance. No re-recording.

## Touch inspection and exposure refresh · included candidate `0982bd02`

Pushed `0982bd024bef2a8517c3399081995323dab15463` to `origin/wip/feat/chart-readability` after `4748ab76`. See [READY-C37-touch.md](READY-C37-touch.md). All changes to interaction and rendering are in the existing `chart-readability` display layer and mark inspector. The separate live order flag, trading and alert code are unchanged.

### C37 touch checks

Paths below are relative to `src/app/features/chart-analysis/`. The four gesture and refresh rows refer to `display/chart-display-layer.spec.ts`.

| Commit | Finding and regression | Before the fix |
| --- | --- | --- |
| `ffc4425b` | A drag returning to its starting point activated the mark or fit chip. `never pins a touch drag that returns to the external line, but still inspects a hold` and `does not fit orders on a cancelled or returning edge drag, then accepts one tap` | On `4748ab76`, 2 failed and 7 passed. The drag pinned #9002 and the chip requested fit once. Both activations are now zero. |
| `8d058701` | A second finger could reach an editable listener or replace the first mark. `owns the whole two-finger gesture on a read-only line when %s lifts first`, `keeps a surface pinch native when the second finger lands on an edge or a line` and `never swaps a held mark for the second finger or forwards a second drawing point` | On `ffc4425b`, 5 failed and 9 passed. A second pointerdown, move, up and a touchmove reached the container. Surface pinches lost native touch events. |
| `f3810aa3` | The largest rectangle could leave too little space for controls. `display/inspector/inspector-model.spec.ts` · `keeps room for the header and a scrollable row instead of a larger $name` | On `8d058701`, 2 failed and 7 passed. The solver returned 156×225 and 312×82. It now finds 248×110 and 160×144 clear of the wick and tag. |
| `b2e46013` | The details list leaked parts of the gesture. `display/inspector/mark-inspector.component.spec.ts` · `offers only local actions and stops pointer, click and double-click events at the chart boundary` | Comparing the 13 event names with the host bindings on `f3810aa3` found three missing, pointercancel, touchmove and touchcancel. All 13 are present now. This is a source check. The component test awaits the integrator. |
| `e9356171` | Added four mocked cases under `readability C37 touch inspection` in `e2e/chart-matrix.spec.ts` with `e2e/support/chart-touch.ts`. | The earlier external-line case used a mouse drag and one stationary touch hold at desktop width. No local browser run. |
| `025e42c6` | Held and pinned exposure could survive a refresh with old values. `resolves a held external tag against the newest account snapshot even before repaint`, `refreshes a pinned line without taking focus and clears its announcement when removed` and `keeps a removed exposure inert through release, stale paint and a later return` | On `e9356171`, 3 failed and 14 passed before adding the keyboard removal case. The old inspector showed 0.15 lots after a change to 0.07 and 1.14752 after a change to 1.125. A withdrawn line reopened. |
| `0982bd02` | `refuses a repriced or removed fit chip during keyboard preview and touch` | On `025e42c6`, 1 failed and 18 passed before adding the Escape assertion. The old 1.54752 TP prompt survived repricing. Its announcement now clears and the stale chip calls fit zero times. |

**50/50 default unit cases passed** · Each file ran separately under the 23:58 rule with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. `display/chart-display-layer.spec.ts` 19, `display/inspector/inspector-model.spec.ts` 10, `display/placement/placement.spec.ts` 7, `display/display-frame.spec.ts` 6, `display/edge-indicators-primitive.spec.ts` 5 and `overlays/overlay-hits.spec.ts` 3. The final display-layer spec with only its implementation import pointed at `4748ab76` failed all 12 new cases and passed the original 7.

**For the integrator** · Include `src/app/features/chart-analysis/display/inspector/mark-inspector.component.spec.ts` in the component run (11 cases, three new and one extended). Use the isolated mocked `playwright.chart.config.ts` with these filters.

- `e2e/chart-matrix.spec.ts -g 'readability C37 touch inspection'` selects four cases. At 390×700 and 768×1024 check the external tag, 800 ms hold, 14-member cluster, native scrolling, focus on #7014, Close, Escape, exposure, mark recovery, geometry, price and Pine identity and zero serious or critical axe findings. The two surface cases check native zoom, pan and hold at 768 px in both flag states. Each zoom and pan returns to the original viewport under the request and transient ticket guard.
- `e2e/order-safety.spec.ts -g 'chart readability order safety'` retains all four existing cases, including the external-line drag, long press, double click and fit chip.
- `e2e/chart-matrix.spec.ts -g 'readability (geometry and history matrix|keyboard selection remains reachable|preserves the strip and exposure|isolates from the cluster marker)'` checks the earlier desktop matrix, resize, phone and isolation journeys. Keep the [responsive toolbar](#c11-responsive-checks) and earlier combined filters. Build, browser, accessibility, strict visual and current performance results remain pending.

## Responsive toolbar and overlay focus · included candidate `6e4f8573`

Pushed `6e4f8573b895eef5b1b72efb0a9513fc36364824` to `origin/wip/feat/chart-readability`. This follows the [toolbar controls](#c11-toolbar-checks) and uses the same `chart-readability` flag. See [READY-C11-responsive.md](READY-C11-responsive.md).

### C11 responsive checks

All eight unit files are under `src/app/features/chart-analysis/pages/chart-analysis-page/`. Each ran separately with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`.

| Commit | Finding and regression | Before the fix |
| --- | --- | --- |
| `5a7c88a3` | Folded buttons lost focus and a hidden More could keep Escape. `chart-toolbar-focus.directive.spec.ts` · `follows a folded action in both directions, early blur %s` and `closes a hidden More menu and focuses the wide equivalent without activating it` | Without the resize handler, 6 failed and 1 passed. On `b452b0f4`, `pairs every wide action with its More item only on the readable toolbar` failed and 7 template cases passed. |
| `d321744b` | Phone pickers were positioned from their own buttons. `chart-toolbar-focus.directive.spec.ts` · `fits pickers below the wrapped toolbar and releases their insets when it unfolds` | Without wrapped positioning, 1 failed and 8 passed. On `5a7c88a3`, `anchors all four mixed pickers to the wrapped toolbar with the existing dismissal boundary` failed and 8 template cases passed. |
| `5057f13f` | A resize during a dialog could hide its return button. `chart-toolbar-return.directive.spec.ts` · `returns from history to More when the wide trigger was folded away` and `returns to %s after More has disappeared` | Without recovery, 3 failed and 3 passed before adding Compare. On `d321744b`, `provides a visible return target for dialogs launched from a folding toolbar action` failed and 9 template cases passed. |
| `84c725c5` | The separate Chart overlays component also opened from its button. `chart-overlays-menu.template.spec.ts` · `uses the wrapped toolbar insets for Chart overlays and keeps its dismissal boundary` | On `5057f13f`, 1 failed and 2 passed. The component had no binding to the toolbar insets. |
| `6e4f8573` | Focus could fall below the scrollable menu. `chart-overlay-menu-focus.directive.spec.ts` · `reveals the nested search and its return button without scrolling the page` and `keeps the density select in view on shrink and leaves it in place on growth` | Without the handler, 3 failed and 1 passed. On `84c725c5`, `tracks focus inside the scrollable menu only with the readable strategy picker` failed and 3 template cases passed. |

**86/86 targeted units** · `chart-toolbar-focus.directive.spec.ts` 9, `chart-toolbar-return.directive.spec.ts` 7, `chart-overlay-menu-focus.directive.spec.ts` 4, `chart-toolbar.template.spec.ts` 10, `chart-overlays-menu.template.spec.ts` 4, `chart-keyboard.spec.ts` 42, `chart-interval-shortcuts.directive.spec.ts` 2 and `chart-undo-controller.spec.ts` 8. With only the template directory redirected to both HTML files from `b452b0f4`, the final toolbar template spec failed all 3 new cases and passed the other 7. Both current templates parsed with zero errors.

**For the integrator** · Include `src/app/features/chart-analysis/pages/chart-analysis-page/chart-overlays-menu.component.spec.ts` in the component run (6 cases, including `releases the phone insets when the toolbar unfolds with Chart overlays open`). Use the isolated mocked `playwright.chart.config.ts` with `e2e/chart-matrix.spec.ts -g 'readability (C11 toolbar|C11 keyboard shortcuts|C13 tool search)'` (6 cases). Keep the [earlier component and browser filters](#c11-shortcut-checks) and [layout and safety checks](#first-layout-checks).

The extended cases cross 910/909 px with focus in the toolbar, More, history and palette. The new 390 px case checks all five pickers, nested strategy search and density focus at heights 844 and 700, Escape, hit testing, clipping, exposure, zero serious or critical axe findings, no ticket or unapproved requests, and identical bar and Pine output. The operator’s combined run still owns these results, the production budget and strict visual comparison. No pictures changed.

## Toolbar controls and interval shortcuts · included candidate `24a6959e`

Pushed `24a6959ed36d033a9b21098e38f30c5e8a91bc5a` to `origin/wip/feat/chart-readability`. The new work follows `fc6b7ab3`, uses `chart-readability` and leaves rollout settings to the operator. See [READY-C11-toolbar.md](READY-C11-toolbar.md).

### C11 toolbar checks

Paths below are relative to `src/app/features/chart-analysis/pages/chart-analysis-page/`. The operator’s 23:58 command was run separately for each file, `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`.

| Commit | Test | Evidence before the change |
| --- | --- | --- |
| `a3af0c31` | `chart-keyboard.spec.ts` · `leaves toolbar activation, editing and Escape to the focused control and its popup` and `keeps the chart palette available from a toolbar trigger but out of its popup` | On `d5deaae5`, 2 failed and 40 passed. Enter on the symbol button finished a drawing. Cmd+Shift+K opened the palette inside a picker. |
| `6586f51d` | `chart-toolbar.template.spec.ts` · `gives folded actions a stable name independent of their text span or count badge` and `distinguishes every chart arrangement, including the two pairs` | All four initial template cases failed on `a3af0c31`. Selected and expanded states were missing. The horizontal and vertical pairs both read “2 chart(s)”. |
| `52a7f3f9` | `chart-toolbar.template.spec.ts` · `keeps all starred intervals in the picker when the shortcut row runs out of room` and `chart-interval-shortcuts.directive.spec.ts` · `returns focus only when the focused shortcut is about to disappear` | On `6586f51d`, 1 failed and 4 passed. Eighteen non-shrinking buttons consumed at least 612 px. There was no fallback group for favourites. |
| `98446f37` | `chart-toolbar.template.spec.ts` · `groups the primary and workspace commands without changing their tab order` | On `52a7f3f9`, 1 failed and 5 passed. Zero of five named groups existed. Both paths now render the same action templates in the original order. |
| `24a6959e` | `chart-toolbar.template.spec.ts` · `marks the current favourite without relying on colour in the row or picker` | On `98446f37`, 1 failed and 6 passed. Active blue on dark measured 3.91:1 and orange on white 1.94:1 from the source colours. Active favourites now have an underline and use the chart text colour. |

**61/61 targeted units** · `chart-keyboard.spec.ts` 42, `chart-toolbar.template.spec.ts` 7, `chart-interval-shortcuts.directive.spec.ts` 2, `chart-overlays-menu.template.spec.ts` 2 and `chart-analysis-page.split.spec.ts` 8. Reverse check on the final template spec with only its template directory pointed at the two HTML files from `d5deaae5` gave **7 failures out of 7**. Each template parsed without errors on the new revision.

**For the integrator** · Use `e2e/chart-matrix.spec.ts -g 'readability (C11 toolbar|C11 keyboard shortcuts|C13 tool search)'` under the isolated mocked `playwright.chart.config.ts`. The two new cases cover both flag states. The enabled case seeds all 18 favourites in memory and checks toolbar content widths 1540, 1180, 1179, 910, 909 and 768 px, keyboard focus, menu roles, exposure, the request and ticket guard, unchanged bars and Pine results, and zero serious or critical axe findings. The interval panel is checked in both themes. Keep the 390 px shortcut case, both C13 cases, the [earlier component and combined checks](#c11-shortcut-checks) and the [layout filters](#first-layout-checks). Browser, compiled budget and zero-difference visual results await the combined gate. No baselines changed.

## Chart shortcut help and text entry · included candidate `fc6b7ab3`

Pushed `fc6b7ab3c4377b25794d2d6029d0e0135a364bf2` to `origin/wip/feat/chart-readability`. The C11 commits follow the [first layout fixes](#first-layout-checks) and can be reviewed separately. All three use `chart-readability`. See [READY-C11-shortcuts.md](READY-C11-shortcuts.md).

### C11 shortcut checks

| Commit | Test | Evidence before the change |
| --- | --- | --- |
| `c6cebc9f` | `chart-shortcuts.spec.ts` · `matches every physical Alt binding to the tool or scale it controls`. Browser · `readability C11 keyboard shortcuts stay inside the chart palette at 390 px` | Inspection at `36be1a63` found only the arrow, Enter and Esc hint in the palette footer. The Keyboard shortcuts button, search and reference were absent. The three model tests failed with an empty reference during development. Browser proof awaits the combined run. |
| `e4cab3c4` | `chart-keyboard.spec.ts` · `keeps %s+Shift+K inside text fields without opening either palette` and `respects a handled, composing or held chart palette key before opening on a fresh press` | On `c6cebc9f` the keyboard cases failed 3 and passed 36 before the fix. The document listener received four events per modifier and a handled event opened the palette. Now zero reach the document for either modifier. Plain Ctrl/Cmd+K still reaches it. |
| `fc6b7ab3` | `chart-keyboard.spec.ts` · `leaves button and dialog keys to display controls while a drawing is selected` | On `e4cab3c4` the extended test failed with 38 passing. Delete on More reached the selected drawing. The menu now protects keyboard input and offers Chart commands and Undo history. The phone journey checks both paths and focus return. |

**Reverse proof** · The final keyboard spec against a temporary copy of `chart-keyboard.ts` from `36be1a63` reproduced 4 failures and 36 passes. Only the import changed.

**107/107 unit cases passed**. Paths are relative to `src/app/features/chart-analysis/`. Each file ran separately under `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`.

- `palette/chart-shortcuts.spec.ts` 3/3
- `palette/chart-palette.spec.ts` 4/4
- `pages/chart-analysis-page/chart-keyboard.spec.ts` 40/40
- `chart-commands.spec.ts` 60/60

**For the integrator** · Include `palette/chart-palette.component.spec.ts` (5 cases, 3 new) in the Angular component run. The mocked browser filter is `e2e/chart-matrix.spec.ts -g 'readability (C11 keyboard shortcuts|C13 tool search)'` under `playwright.chart.config.ts`. This selects the new 390 px journey and both existing C13 flag cases. Check the More menu, search, selection, Escape and focus return, zero serious or critical axe findings, no ticket, no global entity search and no unapproved non-GET. Keep the [layout and safety checks](#first-layout-checks). No component, build, browser or visual result is claimed here.

## Drafts before a layout has an ID · included candidate `e2bd7e28`

Pushed `e2bd7e28dd4df85292fbc4836ffcfa5c8a7791ff` to `origin/wip/feat/chart-readability`. The two commits below follow `10b7d10d`. They change only `workspace/workspace-sync.service.ts` and its spec under `src/app/features/chart-analysis/`. Both use `chart-readability`. See [READY-first-layout.md](READY-first-layout.md).

### First layout checks

| Commit | Workspace test | Failure before the change |
| --- | --- | --- |
| `89221607` | `reopens an offline Pine draft without assigning it to the active saved chart, enabled %s` and `recognises a lost first-save reply only for the same shared content and name (%s)` | 3 failed, 120 passed. An active chart replaced an unsaved editor buffer, a different name was accepted and the matching layout lost its browser width. The flag-off case kept its original behaviour. |
| `e2bd7e28` | `resumes the first save on a fast route return with %s` | 2 failed, 123 passed. A return with no active layout sent two creates. A return with a different chart detached the pending save. Both now send one create, then one versioned update to the new ID for typing during the wait. |

**Final unit checks** · `src/app/features/chart-analysis/workspace/workspace-sync.service.spec.ts` passed 125/125. `src/app/features/chart-analysis/workspace/layout-safety.spec.ts` from the local integration commit `49453109` passed 43/43 in a temporary copy. Only the two storage cleanups used `appStorage.clear()` with its import added. The earlier version at `94f72c82` passed 18/18 and is superseded in the count. Each ran separately with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`.

**Reverse proof** · The final workspace spec against the service at `10b7d10d` reproduced **5 failures, 120 passes**. Temporary copies redirected the service import and used `appStorage` for the existing storage calls. No assertion changed. The two-commit sequence reproduced the failures above directly on this branch.

**Combined run** · Include the two spec paths above and the [recovery, browser and safety filters](#checks-for-the-current-candidate). Check a first edit made offline, return during its first save, and a reload with another chart active. A display change on the recovered draft produced zero creates and zero updates over six seconds. The explicit link save created a separate layout with the draft and left the other chart’s contents intact. Production compilation, browser and visual checks remain with the integrator.

## Recovery copies and concurrent edits · included candidate `10b7d10d`

Pushed `10b7d10dfb578633cda61881f4dd9e5334f64ee1` to `origin/wip/feat/chart-readability` for console-3. This includes `787a7bbd` and addresses the 00:25 review. All changes use the existing `chart-readability` flag. [READY-layout-recovery.md](READY-layout-recovery.md) covers the risks.

### Checks for the current candidate

**197/197 passed** in four default Vitest files. Each ran separately under the 23:58 rule with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Paths are relative to `src/app/features/chart-analysis/`. W is `workspace/workspace-sync.service.spec.ts` (119), A is `pages/chart-analysis-page/chart-layout-actions.spec.ts` (25), V is `workspace/layout-versions/previous-versions.spec.ts` (13). Also include `pages/chart-analysis-page/chart-page-sections.spec.ts` (40).

**Reverse proof** · The final W spec against a temporary copy of the service from `787a7bbd`, with just the import redirected, had **20 failures and 99 passes**. The table also includes the per-commit red runs for V and A, and the Copy check introduced in C that reproduced F on `94aefa41`. Each row names at least one regression test.

| Item | Commit | Test | Behaviour before the fix |
| --- | --- | --- | --- |
| Confirmed deletion | `1e800c68` | W · `never uploads a deliberately deleted draft after an offline reopen` | Five failures. A retry created a layout containing the deleted Pine draft. A stalled read remained on Loading and fresh typing could be lost. Now zero creates or updates on offline reopen. |
| A | `71605728` | V · `protects conflict copies at both limits during %s` | 2 failed, 11 passed. Reset and Restore both silently displaced a copy. Both now respect the count and serialised size limits. |
| B | `6d36e829` | W · `asks which full-history copy to replace for %s`, A · `asks before replacing one of five copies during %s` and `confirms deletion of just the chosen copy even with equal timestamps` | Two W failures and three A failures. Neither conflict choice asked, Reset and Restore lacked the selection step and there was no delete action. Cancellation and stale selections preserve the copies. |
| C | `515c2671` | A · `%s survives an autosave and remembers a refused name only on its source`, W · `refuses to copy a source changed on another device` | Two A failures and one W failure. Both prompts rejected the tab’s own save and Copy accepted a competing change. Rename uses the post-flush version. Copy checks the source by GET because its endpoint only accepts a name. |
| D | `13c0ba15` | W · `reschedules the in-flight edit after rename wins a %s` | Four failures. A stale save or network failure left two calls instead of the third write on the new version. A conflict arriving first also prevented the rename from completing. The newest edit now reaches revision 5 in all four cases. |
| E | `94aefa41` | W · `saves typing during %s on A without a false activation conflict` | Three failures. Switch, New and Copy left the original draft at revision 3 instead of 4. The existing competing-edit cases now supply a real remote edit and check both buffers. |
| F | `de17a514` | W · `uses the last confirmed content after another device switches layouts during %s` and `advances only the revision on a focus refresh with unchanged content` | Five failures on `94aefa41` across autosave, links, Rename, Copy and tab return. Focus also reapplied unchanged state on `787a7bbd`. A real change to the name, Pine or a newer field still requires review. Keep both and link-conflict fixtures now supply changed links or a changed name. |
| G | `10b7d10d` | `e2e/chart-matrix.spec.ts` · `readability MODES older copies restore and delete by mouse` and `… by keyboard` | Two cases written, **not run** by instruction. On `787a7bbd` the recovery delete button is absent. The integrator owns browser proof. |

**Combined run** · Include the [layout safety filters](#layout-safety-filters) and [earlier combined filters](#earlier-combined-filters). The existing `readability MODES` filter includes both new cases. Run with `playwright.chart.config.ts` on the isolated mocked engine. For focused review use `e2e/chart-matrix.spec.ts -g 'readability MODES (older copies|a confirmed layout reset)'`. Check mouse at 1440×900 and keyboard at 390×844, full-page axe, rejection and confirmation, safe focus, reload, display request and ticket guards, external exposure and the five-copy conflict chooser. Verify the production component style budget and unchanged zero-difference baselines. No local build or browser run.

## Layout saves across navigation · included candidate `787a7bbd`

Pushed code `787a7bbd0d318a385238dd034068b5229ea608e9` to `origin/wip/feat/chart-readability`. This includes the nine fixes at `801a9978` and console-3 at `1d8d1d1a`. The only new source changes are in the workspace sync service and its spec, behind `chart-readability`.

**Reverse proof** · I ran the final workspace spec against a temporary copy of the service from `801a9978`, changing only the service import. Five cases failed and 87 passed. All 92 passed with the fixes. The sixth new case checks that a competing save still requires review and that taking the other change retains the local draft.

| Finding | Commit | Regression test in `workspace-sync.service.spec.ts` | Observed on `801a9978` |
| --- | --- | --- | --- |
| A pending save on A blocks B | `4f4c7771` | `saves B’s %s while A is still waiting for a save reply` | Only A issued a write. B missed both its ordinary editor autosave and, in a separate case, its explicit link save. Finishing A cannot release B’s pending request. |
| Returning to the chart during a save | `787a7bbd` | `resumes the route-leave save on returning to the same layout, %s` and `saves the next edit when the reload sees confirmation before the original save replies` | Read first left revision 3 after confirmation of 4. Save first repeated the same write. When the read already included the save, a subsequent edit never reached the engine double. |

### Filters for this revision

Default Vitest paths are relative to `src/app/features/chart-analysis/`. Local checks ran one file at a time with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 operator note. **150/150 passed** across `workspace/workspace-sync.service.spec.ts` (92), `pages/chart-analysis-page/chart-keyboard.spec.ts` (35) and `pages/chart-analysis-page/chart-linked-charts.spec.ts` (23). The keyboard and linked chart files are unchanged since these checks. This total overlaps the earlier run.

Include the [layout safety filters](#layout-safety-filters) and [LINK and MODES filters](#earlier-combined-filters) in the integrator’s single console-3 run. No local build or browser checks. [READY-layout-navigation.md](READY-layout-navigation.md) covers risks and review.

## Saved layout safety · included candidate `801a9978`

Pushed `801a9978140753133c8215003abc80ade9db3780` to `origin/wip/feat/chart-readability`. Merge `37328f91` includes console-3 at `1d8d1d1a` and the resize test cast from `ab94218d`. The visual config, unmasked dense visual spec and all five PNGs match console-3 byte for byte. Both relevant matrix assertions say “loaded history starts”. The earlier LINK follow-ups are included.

**Local result** · 150/150 targeted unit cases passed. The 23:58 operator instruction authorised `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`, one file at a time. The first queued attempt was cancelled before Vitest started. No local build, browser or visual job ran.

**Reverse proof** · `4c563b04` introduced the shared engine double before the fixes. It advances revisions on activation and deactivation and rejects stale expected versions. I ran the final workspace and layout-action specs against temporary copies of the four pre-fix modules from `4c563b04`, changing import paths only. Workspace had **20 failures and 66 passes**. Layout actions had **6 failures and 14 passes**. The same cases passed **86/86 and 20/20** with the fixes. Three of the failures were existing cases that had previously used fixed activation versions. W denotes `workspace-sync.service.spec.ts` and A denotes `chart-layout-actions.spec.ts`.

| Finding | Commit | Regression test | Observed on the earlier code |
| --- | --- | --- | --- |
| 1 | `34237bad` | W · `ignores a late %s for A after B opens` | A late conflict opened over B, success reselected A and network failure marked B offline. |
| 2 | `8167f8d7` | W · `protects an editor change during the %s request` | Switch, New and Duplicate all returned true after typing began. The fix keeps an unsent edit open and requires a recovery copy before leaving a save in flight. |
| 3 | `3ad6907d` | W · `checks the revision on rename even without staged links` | Rename succeeded past a competing edit. With readability enabled every rename now includes the expected version. |
| 4 | `35be283a` | W · `keeps the unsaved Pine edit with A when another device opens B before reload` | Only A’s session snapshot remained. Even when the draft exceeded the recovery limit the cache switched to B. |
| 5 | `708bb206` | A · `can select the %s copy after a later session and undo the restore` and `never evicts a recovery copy to make space for a session snapshot` | No older-copy selector existed for reset or either conflict choice. A large session write also succeeded at the expense of a reset copy. |
| 6 | `a4e3d3fc` | W · `does not recreate a deleted layout while its replacement is loading` and `ignores a deleted save after the replacement has opened` | Each late missing-layout reply made one extra create call. Both now make zero. |
| 7 | `556369ee` | A · `%s checks the source again when the name dialog closes` | Rename and Copy each ran against a changed selection. The tests also cover a changed revision of the same layout. |
| 8 | `a5f03579` | W · `reconciles the %s leave-tab save before retrying` and `recognises its own leave-tab content on a late conflict reply` | Duplicate leave events sent twice and the tab reported its own save as a conflict. Coverage includes accepted, lost and competing saves. |
| 9 | `801a9978` | W · `retains display and links through activation revisions and saves against the current version` and `rebases staged links on the confirmed display without reviving a stale editor` | Activation raised a false conflict. Three existing copy, link and mode tests also failed with realistic revisions. A real competing group still requires a choice after reload. |

### Layout safety filters

Use the paths below relative to `src/app/features/chart-analysis/`. The first six are the local unit results. The remaining checks belong to the integrator.

| Default Vitest file | Passed |
| --- | ---: |
| `workspace/workspace-sync.service.spec.ts` | 86 |
| `pages/chart-analysis-page/chart-layout-actions.spec.ts` | 20 |
| `workspace/layout-versions/previous-versions.spec.ts` | 11 |
| `workspace/layout-versions/layout-conflict.spec.ts` | 6 |
| `workspace/layout-versions/layout-reset.spec.ts` | 3 |
| `workspace/workspace-state.spec.ts` | 24 |

Include the [LINK and MODES filters](#earlier-combined-filters) in the combined console-3 run. Check the older-copy buttons with keyboard, axe and narrow layouts. Retain the non-GET guard, exposure and order checks, zero-difference visuals and production budgets. See [READY-layout-safety.md](READY-layout-safety.md) for recovery limits.

## LINK and unconfirmed layout edits · included candidate `4b3191ef`

Pushed code SHA `4b3191ef0eb19d737b1378850495ccf2b3a3f1c8` to `origin/wip/feat/chart-readability`. It includes `32c561a9` and the reviewed base `c49afe11`. These three fixes use `chart-readability`. No changes to flags, order paths, styles, visual baselines or thresholds since `32c561a9`.

**Combined gate requested.** The 58 new cases since `c49afe11` comprise 48 default Vitest, 6 Angular and 4 mocked Chromium cases. This revision adds 13 of those cases. Counts are from the source. Scoped two-pass `npm run format` and `git diff --check` passed. No independent runtime checks were queued or run.

### Earlier combined filters

Paths for both Vitest configurations are relative to `src/app/features/chart-analysis/`.

- Default Vitest with `pages/chart-analysis-page/chart-keyboard.spec.ts pages/chart-analysis-page/chart-linked-charts.spec.ts workspace/workspace-sync.service.spec.ts workspace/layout-versions/layout-conflict.spec.ts workspace/layout-versions/previous-versions.spec.ts pages/chart-analysis-page/chart-layout-actions.spec.ts` (3, 3, 35, 1, 2 and 4 new cases). Include `workspace/linking/bar-match.spec.ts workspace/linking/pane-chrome.spec.ts workspace/linking/linked-drawings.spec.ts workspace/workspace-state.spec.ts workspace/layout-versions/layout-reset.spec.ts` for dependencies.
- Angular `vitest.components.config.mts` with `chart/chart-host.component.spec.ts workspace/layout-versions/layout-conflict.component.spec.ts` (4 and 2 new cases, 16 total).
- Mocked Chromium with `playwright.chart.config.ts` and `e2e/chart-matrix.spec.ts -g 'readability LINK|readability MODES|readability watchlist grid|readability C23 replay a selected trade via list|readability INSP|readability DATA'` (18 cases). Keep the isolated static server, proxy block, request and ticket checks, axe, order safety and visual comparisons below. Only the explicit history scroll opens the paging window. The display guard covers the debounce before the explicit link save and after cancelling a reset.

### Regression evidence by inspection of `32c561a9`

| Commit | Earlier behaviour and required checks |
| --- | --- |
| `d1e1c043` | A newer revision bypassed the unconfirmed workspace cache. The staged link settings could be recovered, but the local Pine buffer was lost. Six `workspace-sync.service.spec.ts` cases cover the three conflict choices after a failed save, an already accepted keepalive with reordered keys and different device sizes, and layout ID isolation in both flag states. Expect the old base revision and local text to survive until a choice, no retry or unload write during review and no device width in shared data. |
| `abfb80dd` | The page applied the other layout on selection, then the late script list unconditionally reapplied the initial state. The new `readability LINK a late script list` case in `e2e/chart-matrix.spec.ts` stages group 2, advances the mock to group 3 and chooses the other version before releasing the script response. It requires safe initial focus, group 3 after render, the acknowledged revision, visible external exposure and zero layout writes from reload through inspection. |
| `4b3191ef` | The layout menu checked for a conflict after flushing but could proceed after refusal or while newer changes remained unsent. Six `workspace-sync.service.spec.ts` cases cover switch, create, copy and rename refusals with retry, an edit during the save and the original flag-off switch path. The rejected command must leave the current draft and its revision intact. |

**Review points.** Recovery compares an unconfirmed edit only with the same layout ID. It requires the browser cache to be available. Commands stopped by a failed save must be retried after the save succeeds. Link-only display gestures still stage locally. Check that selecting a different layout during startup uses the selected layout once the saved scripts are available.

## LINK and layout recovery · included candidate `32c561a9`

Pushed code SHA `32c561a952388d84597e71e8d50f567dd7bed9f6` to `origin/wip/feat/chart-readability`. It includes `1a6201b5` and the reviewed base `c49afe11`. These four fixes use `chart-readability`. No changes to flags, order paths, styles, visual baselines or thresholds since `1a6201b5`.

The [current filters](#filters-for-this-revision) include all 45 new cases at this revision since `c49afe11` across default Vitest (36), Angular (6) and mocked Chromium (3). Counts are from the source. Scoped two-pass `npm run format` and `git diff --check` passed. No independent runtime checks were queued or run.

### Regression evidence by inspection of `1a6201b5`

| Commit | Earlier behaviour and required checks |
| --- | --- |
| `e721fe06` | “No link” omits the group key. When the previous capture also omitted it, “Keep my edit” carried over a group added elsewhere. Two workspace cases require the main chart and pane to stay unlinked after a competing save or reopening a draft. The v4 case also checks unknown fields survive and the recovery copy retains the other groups. |
| `8c6e3bad` | A copy that exceeded the limit only after adding metadata could erase history. A dropped write could report success. Both replacement choices ignored failure. Two previous-version cases check existing history and write verification. Two workspace cases require the conflict, cache and drafts to survive quota failure, with no retry on flush or unload and Keep both still available. One Angular case checks the alert inside the dialog. |
| `8b07e699` | Reset and restore could act on a different layout or revision after confirmation. Restore could discard a large editor buffer. Four layout action cases check those paths, a switch during the second reset prompt and accurate feedback when an unsaved layout has no recovery copy. |
| `32c561a9` | The page used `rebase` after both commands, accepting the changed chart as already saved. Without a later edit, the server could still hold the previous style and group. The new MODES case cancels first, then checks one revision-checked layout PUT per confirmed edit, the next active-layout GET, the style, link, time sync and external exposure after each reload. |

**Review points.** When the browser cannot store the displaced version, a conflict still offers Keep both, restore stops and reset requires a second confirmation. Confirmed layout commands use the ordinary edit handler. Display-only changes retain their existing staging rules. Verify both directions of the reload journey against the mock.

## LINK keyboard and conflict handling · included candidate `1a6201b5`

Pushed code SHA `1a6201b550421ca4e12a0e7cec8fa93df834f3b0` to `origin/wip/feat/chart-readability`. It includes `b5929ac4` and the reviewed base `c49afe11`. Both fixes use `chart-readability`. No changes to flags, order paths, styles, visual baselines or thresholds since `b5929ac4`.

The [current filters](#filters-for-this-revision) include the 33 new cases at this revision since `c49afe11` across default Vitest (26), Angular (5) and mocked Chromium (2). These counts come from the source. Scoped two-pass `npm run format` and `git diff --check` passed. No independent runtime checks were queued or run.

### Regression evidence by inspection of `b5929ac4`

| Commit | Earlier behaviour and required checks |
| --- | --- |
| `14889237` | Delete and arrow keys bubbled to the page from the linked details and the sync menu. An unlocked selection reached `removeSelectedUnlocked` or `nudgeSelectedDrawing` when a pane showed its own drawings. Three keyboard cases cover display controls, F6 and Shift+F6 in the pane, and the flag-off path. The enabled LINK journey now presses ArrowRight and Delete with a selected trend line, checks its coordinates, rendering and selection, steps back to the main chart, then checks Delete on Sync time range. |
| `1a6201b5` | A second Keep both could create another layout. The first reply could clear the original draft and activate its copy after Escape and a switch. The four workspace cases check repeat and competing choices, retry after refusal, both drafts after a switch, and later link or symbol edits. Only the symbol edit should autosave. The Angular case requires a saving announcement, retained focus, all three choices unavailable and Escape still working. |

**Review point.** Escape leaves a create request already sent to the server in progress. The dialog explains this. A late success refreshes the list without adopting the copy in the current tab. The integrator still needs to verify the request counts, keyboard focus and save behaviour.

## LINK layout copies and renames · included candidate `b5929ac4`

Pushed code SHA `b5929ac47349bbd59becb12a43b4f59720ac6ee4` to `origin/wip/feat/chart-readability`. It includes `0066d05d` and the operator's `c49afe11`. Only the workspace sync service and its spec changed since the last handoff. Both fixes apply when `chart-readability` is on and links are pending.

The [current filters](#filters-for-this-revision) include the full default Vitest file `src/app/features/chart-analysis/workspace/workspace-sync.service.spec.ts`. Five new cases there. In total, 25 cases added since `c49afe11` across workspace sync (15), linked charts (3), layout conflict (1), Angular chart host (4) and mocked chart matrix (2). The Angular file now contains 10 cases. The matrix filter at this revision selected 11 cases by source count. No local runtime jobs queued or executed.

| Commit | Regression evidence by inspection of `0066d05d` |
| --- | --- |
| `b5b675ea` | Rename sent only a name. A successful response could advance the revision past another device's edit and let the next link save overwrite it. Two cases require a name-only change with the expected revision, a visible conflict on a competing save, and an explicit link save against the acknowledged revision after success. A refused rename leaves the old name in place. Retry it after resolving the conflict. |
| `b5929ac4` | Make a copy called the server's duplicate endpoint with just the source ID and name. The saved copy could never contain a pending link edit. Three cases require an explicit create from the current layout, future fields preserved, sizes stripped, no source write, later link edits still pending and a late reply unable to take over a different active layout. The original keeps its local draft. |

Both legacy request shapes have additional assertions. Display gestures still cannot trigger either layout command. Scoped two-pass formatting and Git whitespace checks passed. No new runtime measurements or READY sign-off.

## LINK and layout conflicts · included candidate `0066d05d`

Pushed code SHA `0066d05d9d5a1d99471b4b1f813f2a94c0ca9dab` to `origin/wip/feat/chart-readability`. It includes `c49afe11` and all six fixes through `1f17861e`. The further four changes below came from reviewing those paths while the combined gate was pending. The feature flag remains `chart-readability`. No changes to configuration, order paths, SCSS, screenshot baselines or test thresholds.

The [current filters](#filters-for-this-revision) include the files changed in this candidate. Five new cases bring the total added since `c49afe11` to 20. These are source counts. No local runtime checks were run under the operator's single-gate rule.

| Commit | Spec and regression evidence from inspection of `1f17861e` |
| --- | --- |
| `1df918d6` | `workspace/workspace-sync.service.spec.ts` adds 2 cases for a v4 layout arriving on refresh or save. “Keep my edit” previously sent the v3 capture against the new revision. The assertions require the v4 schema, opaque root, sync and panel fields, local group choices, the updated cache and the other device's copy. |
| `3b32a0f2` | The same spec adds 1 late-response case and strengthens the existing conflict case. The old response retained the outgoing group 2 after a local change to 3. Both flush and pagehide could retry while awaiting a choice. Expect group 3 in the dialog and recovery copy, one attempted update, no keepalive and no activation. |
| `95fdf8d9` | `e2e/chart-matrix.spec.ts -g 'readability LINK'` extends the enabled save and disabled menu checks. The old layout menu had no focus directive or expanded state. Check Enter, first focus, Tab, Escape and focus return, then reopen and save once. The display request and ticket guard stays on through dismissal and reopening. |
| `0066d05d` | `pages/chart-analysis-page/chart-linked-charts.spec.ts` and `chart/chart-host.component.spec.ts` add 1 case each. Previously turning time sync off or resetting the link context discarded only the caption map. The host could reapply the former dates on a prepend. Require the follower to release its request, accept the history without repositioning and follow the next linked range. |

Review the two conflict entry paths, the real chart's deferred range callbacks and focus restoration on the mocked browser. Scoped formatting and `git diff --check` passed. Results on the integrator's earlier SHA cannot establish the new assertions.

## LINK follow-ups · included candidate `1f17861e`

Pushed code SHA `1f17861e95a5e79f98dd5516d4aa1c1c1e42de91` to `origin/wip/feat/chart-readability`. Merge `989a2f8f` includes the operator's reviewed `c49afe11` over the earlier `685a69c0`, including the three-page bound and “loaded history” wording. Keep the reviewed version when integrating. Git confirms the configuration matches `8bf0fcf6` and `c49afe11`. The trading, DOM, alert and trade-target paths match `c49afe11`. The chart visual harness and PNGs match the earlier WIP `24227edb`.

**Awaiting the integrator's combined gate.** No separate run queued. The following counts describe authored coverage. There are 15 new cases plus extensions to existing checks. Scoped `npm run format` and Git whitespace checks passed. No new runtime results or release sign-off.

### Why the new assertions fail on the previous code

Source inspection against `c49afe11` supports these failure predictions. No red or green run is claimed.

| Commit | Required observation and previous behaviour |
| --- | --- |
| `06621a01` | With a stationary 10:15 cursor, adding the 10:00 bar must clear the gap and restore OHLC. The previous map was written only on pointer movement and the host discarded the unmatched instant. |
| `e1139e57` | A raw 12:00 candle at an unchanged price makes no Renko brick. The previous caption matched that candle while the host cleared the legend. The new unit case checks both directions and an empty plot. The browser checks the first raw candle and first actual brick. |
| `d7fcef75` | The previous comparison name ended with the F6 instructions and the active chip had no shortcut target. The component and browser require the main chart target for digits, M, / and Alt, including reverse focus and flag off. |
| `0d9e9d1c` | The prior service reported Saved, provided no explicit link save and discarded a staged draft on a newer version. Tests require zero writes from link controls, unload or flush, one versioned layout PUT on “Save layout with links”, and conflict choices on competing saves. Cases cover switching, reopening, undo, in-flight changes, identical remote choices, mismatched panels and flag off. |
| `db32266e` | After three pages fall short, changing width from 800 to 510 must change the visible range without a fourth page or a range echo. The old resize callback let the resulting range event clear the follower's pending span. A subsequent operator pan must still be reported once. |
| `1f17861e` | A pending history response must not call `setVisibleRange` for replay dates after restoring the live view. The previous `applyViewState` left the linked request in place until a later range event. The case delivers history before that event and checks live dates and spacing. |

**Review points.** `chart-readability` controls these behaviours. Shortcut routing stays on the main chart. The new save is explicit layout management. Link changes also accompany ordinary workspace edits. On reopening an older draft only compatible link settings are offered for review against the newer layout. No stale scripts or display preferences are restored from that draft. Check the real chart library's frame ordering in the two new range tests.

## Earlier handoff · historical results only

**WIP** · `origin/wip/feat/chart-readability` at `cba05d46bf9ff990d9a27f7e618937c30ed2772e`. Includes LINK `97a9d102`, the requested merge of `9abe564e` in `e02da8d5` and the populated watchlist fix in `d0c87307`. The sort toolbar is unchanged from `9abe564e`. The operator’s main `8bf0fcf6` and chart harness `5ef6350f` are both ancestors. The entire configuration matches main `8bf0fcf6`, including its live-edit, ladder and trade-target flags. The operator owns those settings.

## Filters for the combined run

- Mocked Chromium with `playwright.chart.config.ts`, the isolated static server and its proxy guard. The watchlist case in `e2e/chart-matrix.spec.ts` is **readability watchlist grid with symbols retains the sort buttons and row tab order**. Include all nine targeted cases with `-g 'readability MODES|readability watchlist grid|readability LINK|readability C23 replay a selected trade via list'`.
- The expanded regression selection used `e2e/chart-matrix.spec.ts e2e/chart-dense.spec.ts e2e/a11y.spec.ts e2e/order-safety.spec.ts` with `-g 'readability LINK|readability record and Pine|readability C24|readability MODES linked|readability MODES Focus|readability C13 grouping|readability geometry|readability candle fit|chart readability|dense chart baseline|readability stale external|readability local inspector|readability replay rewind|readability keyboard opens|R0 opens|readability preserves the strip|readability C23'`. Include the watchlist and immersive cases above as well as the operator’s separate main order editing, ladder and link trade guard checks.
- Components with `vitest.components.config.mts` and filters `watchlist-panel.c12.component.spec.ts watchlist-panel.component.spec.ts chart-analysis-page.routing.component.spec.ts`.
- Vitest default config with `watchlist-columns.spec.ts watchlist.model.spec.ts watchlist-view-prefs.spec.ts chart-page-sections.spec.ts chart-linked-charts.spec.ts chart-keyboard.spec.ts bar-match.spec.ts linked-drawings.spec.ts pane-chrome.spec.ts drawing-panes.spec.ts drawing-infra.spec.ts workspace-state.spec.ts workspace-sync.service.spec.ts` under `src/app/features/chart-analysis/`.
- Linux chart check with `e2e/chart-dense.visual.spec.ts` and all five frames three times. Retain the operator's footer mask, visual-only partial raster switch and zero thresholds.

## Regression evidence

- In `9abe564e:src/app/features/chart-analysis/watchlist/watchlist-panel.component.html`, a symbol row directly owns buttons and spans. It has **zero** grid cells. The new mock supplies EURUSD and GBPUSD in a named section with Last and Change % columns. It runs full-page axe before checking five direct and accessible cells per row, a spanning section, the 26 px toolbar, 30 px rows and tab order through the second symbol. The component test also expects four cells with one data column. This is structural evidence against that revision. There was no additional browser run on unpatched `9abe564e`.
- The earlier empty-list full-page scan reported two serious violations, `aria-required-parent` and `aria-required-children`. The first populated scan caught `.wl-d-status` at 3.56:1 against 4.5:1. The enhanced open-market status now uses the research kit token `--rk-tone-ok` (6.18:1 on white). No axe exclusions.
- Before LINK's correction, replay via list came back at spacing 6.38235 and offset 0 in place of 8 and 5. The strengthened case checks both recorded viewports. The 390 px H1/M15 test caught an absent matched legend time and overlapping gap text. Both passed on rerun.
- Earlier LINK checks passed 226/226 Vitest, 30/30 mocked Chromium and 15/15 Linux comparisons. Watchlist units passed 46/46. Before the toolbar merge, components passed 23/23 and the first browser selection passed 8/9 including all four MODES cases, with only the status contrast failure. The previously queued `watch-final` passed 23/23 components, the development build (93.549 s) and 9/9 guarded Chromium at `d0c87307`. Zero serious or critical axe findings. The console integrator runs the combined gate on [the candidate](READY-RELEASE.md). See [PROGRESS.md](PROGRESS.md) for measurements.
