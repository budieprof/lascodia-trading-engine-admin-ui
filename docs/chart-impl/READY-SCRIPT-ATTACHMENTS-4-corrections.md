# Script attachments · Step 4 corrections and chart Undo

Review through `64126c92c71b890e114a8976da8b0c904f2a698d` on `origin/wip/feat/chart-readability`. The [step 4 review](OPERATOR.md#review-of-script-attachments-step-4-27-december-2026) closed item 43. Ship the [attachment work](SCRIPT-ATTACHMENTS.md) as one set after review. Step 5 is still a proposal.

## Changes and reverse checks

- **44 · `30461de9`** · A quiet landing on the same number keeps its open read and withholds the result from panes. An unchanged answer can release a matching calculation. A different answer calculates once. After failure a price cannot clear the pause and Reload issues one read. Dialog reselection joins the saved read. The 15 new runs cases failed against `939797a4` and all 1,165 prior cases passed. Failures included a linked layer before verification, no additional read on Reload and calculation of the catalog copy. See `tmp/chart83-44red15-runs.log`.
- **45 · `283250b3`** · Chart steps, pending edits, retained ids and toolbar history end with their reader. An earlier grant cannot supply a private answer when the reader returns. Drawing steps stay with their symbol. All seven new runs cases failed against `30461de9` and 1,180 prior cases passed. A foreign Undo staged and calculated the first reader’s script once. See `tmp/chart83-45allred-runs.log`.
- **Undo follow-up · `64126c92`** · Chart Undo and Redo stage the removed saved definition on a new number and use the current grant’s shared answer. A matching pane follows main. Different inputs calculate independently on the same read. A failed lookup leaves the layout retryable. An arriving saved revision alone no longer destroys Redo. On `283250b3`, 29 of the 32 new runs cases failed. All 1,187 prior cases and the three controls passed. See `tmp/chart83-undoallred-runs.log`.

The existing `chart-readability` flag and default are unchanged. No layout schema, style, order, price, time or Pine output changes. No existing assertion or count changed.

## Tests

Ran `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` serially. The final source passed **2,065/2,065**. The individual commit checks and diagnostic logs are in [REPORT](REPORT.md#step-4-corrections-and-chart-undo).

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

Both TypeScript projects, scoped ESLint, two Prettier passes and `git diff --check` passed. The combined build, browser, visual and sustained heap checks remain with the integrator.

## Risks to review

- A confirmation failure after an intervening calculation must keep the wait. The existing same-series case without that calculation still permits live main updates and gives the unconfirmed pane its own retry.
- Chart history is discarded across reader changes, including pending bursts. Test coverage includes immediate commands before effects run, returning to the first reader and fresh edits by the second reader.
- A history snapshot cannot establish the current private source. Check repeated Undo during a read or calculation, a Return without candles, out-of-order answers for two ids and an independent pane. Restoring a verified id adds zero reads. An unverified id requires one, and a failed read requires one more on Reload.
