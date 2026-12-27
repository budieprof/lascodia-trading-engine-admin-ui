# Script attachments · Step 5 · Focus and script results

Source `3e63a9dedcc3622162a8236045141a621171d1c1` is on `origin/wip/feat/chart-readability` for [operator review](OPERATOR.md#review-of-items-46-to-48-and-the-step-5-design-27-december-2026). Keep this increment with the [attachment set](SCRIPT-ATTACHMENTS.md) after `2d99c4f6`. The existing `chart-readability` gate and default stay unchanged. No order path, workspace format, style or display transformation changed.

## Changes

- Return uses the live numbered rows, the shared saved entry and the cached results from the original candles. It no longer has a second script list or a queue of closures for individual replacements. The series and history watchers recheck the current rows after render.
- An open or superseded save prevents a pending addition from publishing catalog text. A save with identical text preserves the effective revision. Two text changes ending at the original text require a new result.
- Rewinding within one closed candle reuses the result. Rewinding across a close hides the later result and calculates once through the earlier close. The chart’s replay visibility rules are unchanged.
- A short window reuses the result and lets the history watcher extend it once. Replacement Undo remembers a missed save or reconnect even when no saved detail was ever fetched.

## Tests

**2,138/2,138 passed** with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` serially. Only the three approved setup lines were removed from existing tests. A byte comparison against the original specs plus the added cases confirmed that every other existing line stayed intact.

| Spec | Passed |
| --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.editor.spec.ts` | 47 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | 450 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | 1292 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.strategy.spec.ts` | 5 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-linked-charts.spec.ts` | 74 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-secondary-recovery.spec.ts` | 86 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-undo-controller.spec.ts` | 9 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/saved-script-entries.spec.ts` | 21 |
| `src/app/features/chart-analysis/scripts/script-changes.spec.ts` | 4 |
| `src/app/features/chart-analysis/workspace/chart-panels.spec.ts` | 4 |
| `src/app/features/chart-analysis/workspace/workspace-sync.service.spec.ts` | 146 |

[REPORT](REPORT.md#step-5--focus-and-script-results) records the prior-source failures, including the corrected request boundary. Both TypeScript configurations, scoped two-pass formatting, ESLint and Git diff checks passed.

## Risks and remaining work

A save can arrive before paint, while an older request is running, or while a linked pane is detached. Keep the tests for these sequences, including exact read counts, in the combined gate. No browser, build, visual or sustained checks ran here. Items 49 and 50 are known Undo problems for the next commit after review. This note covers Step 5 only.
