# Keep saved script reads through candle refusal and retry after failure

Review `10ba61437e5a9969c2b961b814982ca5265d271c` on `origin/wip/feat/chart-readability` with the other [attachment changes](SCRIPT-ATTACHMENTS.md).

The operator [accepted step 3 and closed items 32, 38 and 39](OPERATOR.md#review-of-script-attachments-step-3-27-december-2026). This correction keeps the existing `chart-readability` flag and its default. It makes no layout schema, order, price, UTC or Pine calculation changes.

| Item | Regression filters in `chart-analysis-page.runs.spec.ts` | Evidence |
| --- | --- | --- |
| 40 | `keeps a save through a main-only candle refusal` and `retires a shared save when the %s changes during a main-only refusal` | A refused EURUSD chart waits for candles. A readable GBPUSD pane can still take the answer before main Reload. One save read after setup covers both charts in either answer order. Each chart calculates the newest text once, with zero calculations of the old text. A changed reader or grant cancels the subscription and the late answer produces no layer. |
| 41 | `retries one failed pane read only when the next bar arrives`, `retries a failed Focus save once on the first eligible recovery` and `shares the next pane read with a later main Reload after a failed read` | Three updates on the same bar cause zero reads. The next bar, a switched Return, or the first accepted Reload opens one retry. Main can join an open retry or take the pane’s verified answer. A failed same-series confirmation still waits for Reload or a new save. |
| 42 | `does not retire an open layout save when an unrelated script is saved` | X keeps its failure. Y gets one save read and ends on the newest text whichever of the first calculation and detail answers first. Z has no row and makes no read. Only candle suspension and a Return without candles transfer the open save to a waiting definition. |

**Before the correction** · Production source matched `e26ff95c`. The new tests produced **14 failures in 1,153 runs** in `tmp/chart81-proof40extra-runs.log`. Six covered loss of the read on a main-only refusal, six covered missing retries, and two lost the new text when Z was saved. For item 42 the two cases retaining X’s pending chip already passed. Retiring X’s failed request with `engine.dropPending` while keeping its failure and waiting definition reproduced the fault in both orders. The additional `saved-script-entries.spec.ts` check first failed 1/21 on the missing retry method. It requires both subscribers to receive the same failure, one subscription for both retry consumers, and zero active reads after delivery. No existing assertions or counts changed.

**During correction** · A main-only permission lookup must stop with its row. Removing that subscriber preserves a shared notification or a pane’s subscription. A separate test caught three reads instead of two when the pane finished retrying before main Reload. Both timing orders now use two reads including the initial failure.

## Checks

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
