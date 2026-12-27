# C39 · Historical gaps and saved scripts · 06:30 review

The two requested fixes are on `origin/wip/feat/chart-readability` through `8409ac8d22a5a86e5bf1ae1cb593af82563be194`. Both use the existing `chart-readability` flag. The default and the legacy paths are unchanged.

- `f0d343ff` omits an open-market gap from a spread or ratio while later complete pairs advance the live cursor. Only a leg with no later price can show “Waiting for”. Guarded synthetic M1 now corrects from the timer too. A reconnect reads forward from the live edge. The timer can request one missing bucket independently after refreshing the head. Returning from Focus restores the repair queue without a history request.
- `8409ac8d` keeps a new saved Pine source attached across completion of a split panel’s candle load or retry. Reader, script identity, inputs and superseded-request checks still apply.

## Evidence

**243/243** default unit cases in seven files, each run separately. The historical gap change passed `chart-synthetic-recovery.spec.ts` 93, `chart-session-store.spec.ts` 9, `chart-analysis-page.route.spec.ts` 36, `candle-recovery-pages.spec.ts` 16 and `synthetic.spec.ts` 7. The saved-source change passed `chart-analysis-page.runs.spec.ts` 37 and `chart-linked-charts.spec.ts` 45. Both TypeScript configurations passed before each commit. See [REPORT.md](REPORT.md) for filters and failure evidence.

## Risks and review

A permanently missing price remains absent. Automatic historical repair covers at most four recent openings within seven days with three attempts apiece. A later full reload can still include a correction outside those limits. A repair never fabricates the other leg or changes a newer candle. The extra work is limited to one pair of one-bucket reads per routine poll, cancelled on the next poll if still pending. Reconnects skip that work. The operator owns review and the combined gate, including Pine hashes, both flag states, visibility, request safety and timing.
