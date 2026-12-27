# Step 4 · Script state, result ownership and Reload

Review `939797a44c1cfaa1f23ee66c0085a67039c9612a` on `origin/wip/feat/chart-readability`. The [operator](OPERATOR.md#review-of-the-step-3-corrections-27-december-2026) closed items 40–42 at `10ba6143`. Step 4 needs review before step 5. Keep the [attachment set](SCRIPT-ATTACHMENTS.md) together and separate from the accepted releases through `2d99c4f6`.

## Changes

- Main attachments now own the current, reading, calculating or failed state, the accepted result, the version requested by a notification, the recovery proposal, the first-close wait and the error. Failures and held plots are read-only views of the list. All waiting-definition changes go through the list. The chart-wide candle and permission request remains in `waitingPine`.
- The main result records the saved version at dispatch alongside the reader, inputs, strategy properties, symbol, interval, basis and replay boundary. A late notification requires the requested version on the surviving row. A recovery takes that version away from the notification without losing pane subscribers.
- The pane row carries its refresh or sharing decision, calculation state and last result context. A pane's own live result is withheld when the number, reader, symbol, interval or inputs differ. A copied Focus confirmation cannot authorize a different attachment.
- The existing `chart-readability` flag and default are unchanged. No new workspace fields, global styles, order editing, release or deployment changes.

## Evidence

**Item 43** · With save 1 calculating and save 2 still reading, fail calculation 1 and Reload on the same series. The row now hands the pending version to recovery. The notification remains available to linked panes. In both cases there were three reads including setup, one for each save. The response produced one EURUSD calculation with `len=14` and, when present, one independent EURUSD pane calculation with `len=8`. Both used the newest text. Zero requests were cancelled after dispatch. The main row kept its number through failure, reading, calculation and success.

**Entry lifetime** · Main, linked and detached rows, an open Focus return point, strategy Undo and both sides of chart history count as users. Removing the final user retires the entry, clears its private answer and cancels an open detail read. A later addition waits for a fresh answer. Reusing an item on a different number carries over neither a failure nor a pending refresh.

**Reverse proof** · Before implementation, `git diff 10ba6143 -- src` showed just the two test files. In `tmp/chart82-red-runs.log`, 6/1,159 cases failed. Both item 43 cases sent two main calculations and cancelled the first. With a linked pane there were three calculations in total. Three last-removal cases kept the verified entry and one layout case kept a previous failure. In `tmp/chart82-red-linked.log`, 1/73 failed because a new pane number inherited a pending refresh from the old item.

| Spec | New cases |
| --- | --- |
| `chart-analysis-page.runs.spec.ts` | `gives Reload sole ownership of the main calculation when save two is still being read` (2), `drops the failure with the numbered row even when the next layout uses the identical item` (1), `forgets verified text when its last attachment leaves and reads anew on re-addition` (3), `cancels the open detail and ignores delivery after the last row leaves` (3), `keeps the entry for an open Focus return point until its final user leaves` (2), `releases the previous strategy revision when the last Undo notice is dismissed` (1) |
| `chart-linked-charts.spec.ts` | `does not transfer a pending refresh to a new pane row reusing the item` and `keeps the calculation state and live result context on its numbered pane row` |
| `chart-undo-controller.spec.ts` | `keeps saved scripts through a pending removal, Undo and Redo until history is rebased` |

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

Targeted ESLint passed for all 15 changed files. The committed source diff matches the one tested. The only changes to existing tests were the [approved setup and argument changes](OPERATOR.md#step-4-test-impact-answer). All earlier assertions and expected counts remain in force.

## Risks and review boundary

The main risk is transferring a pending version across an attachment or grant change, especially when a second save overlaps a calculation. The tests cover a manual replacement under the same key, different pane inputs, refusal and Reload, late delivery, replay before the first close, strategy Undo, and a change of reader or permission. Step 5 still owns the Focus metadata and restart callbacks. The integrator owns the combined build, browser, performance and visual checks. No such checks ran here.
