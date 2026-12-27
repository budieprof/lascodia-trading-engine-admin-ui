# Script attachments

The [operator decision](OPERATOR.md#script-attachments-one-record-per-script-ordered-27-december-2026) starts a separate release set after item 31 (`2d99c4f6`). Keep `chart-readability` as the gate. Persist only the existing workspace fields.

## Ownership

Each pane owns an ordered list. Each attachment has a process-wide, increasing number that never goes back into use. The key identifies a script in the library. The number identifies this occurrence of it, even across Settings and candle changes. Removal deletes the row. Replacement, re-addition and Undo allocate a new number. Switching layouts releases every row, subscription and Focus result, including work queued for the next render.

The row owns its accepted text and version, inputs, display, session properties, reader, last result and one of **current**, **reading**, **calculating** or **failed**. An editor proposal carries its target number and can replace the accepted definition only on success. The result records the exact definition version, effective inputs, properties, chart basis, symbol, interval, replay boundary and uninterrupted grant used for it. Derive a pause from access and candle availability. A previous result may be labelled as older only under the same grant and information cut.

One saved entry per reader, grant and saved id owns the newest verified text, revision and at most one read. A notification advances the requested version. Linked and main rows share that read, then calculate independently unless an exact result matches. Every callback checks the live number, requested text version and request generation before publishing. A changed reader or grant invalidates private answers immediately. A rewind also rejects results beyond the new head.

## Commit order

1. Replace linked `attachment` symbols with numbers. Move `returningPanes` from the item-keyed WeakMap into the pane row. A copied item cannot transfer retry ownership.
2. Give main rows the same identity. Fold `acceptedDefinition`, `pausedProperties` and `savedRefresh` into the waiting definition. Keep the number across the first result. Make `restoringScripts`, `pendingScripts` and `scriptRuns` projections of the list as each caller migrates.
3. Merge `savedScriptReads`, `permissionReads` and pane detail requests into the shared saved entry. Retire the pane's temporary confirmation source in this step. Keep only a version reference on each row and on Undo.
4. Replace `permissionPauses`, `failedPermissionReads`, `recoveryCalculations`, `earlierPlots`, `pausedEdits` and linked refresh sets with the row state, result provenance and derived access checks. Keep scheduler tickets and session handles as cancellation mechanisms only.
5. Remove `focusMain`, `focusScripts`, replacement tracking and `returnedReplacements`. Entering Focus and leaving the original series cache only results by number. Return keeps the current list. Reuse exact matches and queue one calculation per missing result after the view is restored. Do not restore a removed row or run Pine synchronously from Return.

Each step removes the old owner as its replacement takes over. Each commit must work independently in the branch. Ship the redesign together after review.

## Cases to retain and exercise

- Keep the Focus, replay, permissions, editor and saved-script regressions, including 26–31. Recheck two Focus sessions across a pending retry, a replay rewind before the first close, a changed grant or viewer, a reused item and a layout replacement. Verify exact request ends, no stale plots and no duplicate reads. The combined run still needs these cases.
- A script added successfully on the other symbol now stays. Removing A then adding B there returns B on the original series. An unfinished proposal still has to succeed before it can replace a definition.
- Only two temporary-addition expectations in `chart-analysis-page.runs.spec.ts` are scheduled to change in step 5. In `retains the chosen script and its layout after Focus (switched=true, unrelated addition)`, keep the added indicator and calculate it once. In `returns the surviving script attachments and layout after a Focus symbol switch (temporary)`, include the new indicator in the layout, rows and original-series requests. Both changes enforce the new decision. Report any other needed test change before editing it.
