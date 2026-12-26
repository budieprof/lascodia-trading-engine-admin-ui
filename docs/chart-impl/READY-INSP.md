# INSP · Trade inspector navigation · 26 December 2026

Integration item 3 on `feat/chart-readability`, based on `e7e84f39`.

**Flag** · The operator's `chart-readability` setting remains on. With it off the chart keeps the original focus and keyboard behaviour, creates no inspector or highlight, and refuses a programmatic reveal. No change to order editing, account exposure, external exposure or rollout configuration.

## What to review

- Focus the plot and use Alt+[ or Alt+] to step to a trade. Shift+Enter opens the full inspector for the exact record in the preview and screen reader announcement. Enter still opens the cluster. Tab to a member's Focus button and use Shift+Enter to inspect that specific fill. Close or Escape returns focus to the plot.
- In Execution, **Go to the first mismatched candle** centres the containing bar at the current zoom. On success the dock closes to expose the chart. A dashed band follows the projected UTC open behind price. The live region announces the open and how to clear it. Escape, pointer interaction or stepping to another mark clears the band.
- The programmatic move bypasses history paging, layout autosave and linked range broadcasts. The marker adds no price data, hit target or autoscale value. Pine and other existing jump controls keep their own navigation.

## Verification

| Local check | Evidence |
| --- | --- |
| Targeted Vitest | **81/81** across `candle-highlight.spec.ts` (3), `chart-display-layer.spec.ts` (6), `chart-keyboard.spec.ts` (12), `decision-reconstruction.spec.ts` (11), `execution-comparison.spec.ts` (8), `trade-inspector-links.spec.ts` (4), `trade-inspector-loader.spec.ts` (6), `trade-inspector-model.spec.ts` (12), `trade-inspector-reads.service.spec.ts` (8), `trade-inspector-subject.spec.ts` (5) and `exit-replay.logic.spec.ts` (6). |
| Angular components | **16/16** across `mark-inspector.component.spec.ts` (8) and `trade-inspector.component.spec.ts` (8). |
| Focused mocked Chromium | **2/2** in `chart-matrix.spec.ts` at 1440×900, DPR 2. The 14-entry preview opened 7001. The second row opened 7002, filled one minute into candle 376. Canvas paint matched that UTC open's x coordinate within one pixel of pane centre. Zoom and the entire plotted bar array were unchanged. |
| Accessibility and safety | Keyboard-only journey with focus return. Zero serious or critical axe findings across Trade, Execution and the highlighted chart. Both exposure counts remained visible. The oldest loaded candle was reachable and one millisecond earlier was refused. No forbidden requests or order UI, including the 2.3 s guard after the jump. With the flag off there was no shortcut, timeline lookup, dock, range change or announcement. |
| Static checks | Targeted ESLint and strict Angular compilation passed. |
| Mocked Chromium regression | **35/35** across `chart-matrix.spec.ts` (22 including the two focused cases), `chart-dense.spec.ts` (8), `order-safety.spec.ts` (4) and `a11y.spec.ts` (1). No geometry violations across 36 observations, no record or Pine differences across 60 cases and no missing extrema among 1,130 endpoints. |
| Timing | Dense pan p95 was 17 ms off and 18 ms on against 20 ms, 124 frames each. Local inspector p95 was 35 ms across 24 samples against 100 ms. The stale warning took 12,859.7 ms against 15,000 ms. |
| Production | Built in 61.730 s, 2.00 MB initial. Scoped chart page CSS measured 21,042 bytes in `chunk-C02UW0hq.js` against 28 kB. |
| Visual | **15/15** strict comparisons in `chart-dense.visual.spec.ts` on the pinned Linux image, three passes of all five frames, zero differences. Local flag-off SHA-256 matches the `f4635f24` reference at `ec82be564b1bace21d372bef712fbd17bcd71871f72d2a3f71be9d2299f05f47`. |

The local run used the checked-out `playwright.chart.config.ts` with compositor completion. The operator's `5ef6350f` raster change was pending merge. This run meets the zero-diff target on this revision. The earlier intermittent toolbar difference still warrants a check on the merged harness. No change to the visual config, screenshot spec, baselines or thresholds.

Local evidence is in `tmp/insp-{unit,comp,types,lint,browser,build,linux}.log` and `tmp/insp-browser/*/mismatch.png`. Heavy runs used `/tmp/lascodia-heavy.sh`. Browser checks used the isolated static server with the dense engine and socket mocks.

## Limits

- Only loaded, time-based candles are eligible. A gap, unavailable history, a price-based chart or a timestamp at or beyond the replay cut cannot be projected onto another candle. If the jump cannot resolve a candle, the inspector stays open. History retrieval would require a POST.
- Existing inspector permissions and engine evidence limits still apply. The navigation creates no new evidence for unrecorded conditions or competitors.
