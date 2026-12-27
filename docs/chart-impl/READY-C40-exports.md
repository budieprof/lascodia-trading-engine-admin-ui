# C39 and C40 · Chart export review · 27 December 2026

**Ready for combined verification** at `f774d3ffaf02297b0afdfc539a92b0c0dc26b468` on `origin/wip/feat/chart-readability`. The existing `chart-readability` flag enables review. With it off, the toolbar, chart shortcut, context menu and assistant keep their existing direct image, clipboard and CSV paths. No configuration, engine, live trading, alert, global style, HEAP or visual baseline changes.

## What changed

- A local dialog previews the exact CSV or PNG before a download or image copy. The assistant reports that review opened. Cancel and Escape discard the preview. Choices reset each time.
- The chart checks the reader and organisation that loaded the candles, selected accounts, permissions, chart series, source, layout, visibility, painted records and replay cut. A change expires the document. The final write checks again after preparing the clipboard item or file URL. Replacement Pine results invalidate a CSV with those columns.
- Exports state symbol, interval, chart style, source, chart time zone, UTC and live or exclusive replay cutoff. A live chart has no historical cutoff. Images use the visible plotted bars. CSV retains original UTC opens, OHLCV and visible study numbers across the loaded, observable series.
- Fills are opt-in. The allowlist covers painted closed, paper or replay legs and preserves exact times and prices. Account IDs, sizes and money amounts have separate controls. Recorded exit notes require all three because free text can repeat them. Entries never disclose a later outcome. No record IDs, strategy names, account scope keys, on-screen exposure lines, orders, timelines or drawing text are copied. The exposure strip and chart remain unchanged.
- The CSV option for visible numeric Pine plots requires viewer and strategy read access. It keeps the raw values and uses numbered columns. It excludes hidden outputs, unaligned or suspended runs, custom titles and formatted text. Text fields that could run as spreadsheet formulae receive a leading apostrophe.

## Evidence

**297/297 default unit cases passed** in 13 separate invocations of `LASCODIA_HEAVY_HELD=1 npm test -- <one file>`. Repeated and reverse runs are excluded.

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

The dense unit fixture admitted 14 of 14 painted entries and zero stale hits after a filter or cut change. Bar, intrabar and tick fixtures produced identical CSV after later data changed. The clipboard stub received the reviewed PNG bytes once. Stale tests reached zero downloads or clipboard writes. The route harness rejected the second organisation’s late candles and waited for the third reader’s successful response. See [REPORT](REPORT.md#c40-export-checks) for individual reversals.

## Risks and remaining gate

- A screenshot of arbitrary chart primitives cannot be selectively redacted. Enabled images therefore draw a fresh candle view of the plotted prices with UTC times, without custom panes, tables or studies. Images list at most the latest 12 eligible fills and give the denominator. CSV includes all eligible painted legs when selected. This changes the enabled image composition and adds CSV columns and optional fill rows. Existing importers should check the row type.
- Raw Pine numbers can contain private values. They require an explicit selection. An unknown source is labelled. The review freezes current prices. A changed fill, chart scope or included run can require a fresh preview. Clipboard availability depends on the browser.
- The integrator owns the build, component tests and four new mocked cases in `e2e/chart-matrix.spec.ts -g 'readability C40'`, plus existing safety, accessibility, fidelity, performance and visual gates. Browser byte equality, narrow layout, focus, both flags and compiled budgets await that run. No browser or release action was taken here.
