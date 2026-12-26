# PINE · C25 diagnostics · 26 December 2026

Integration item 7 for operator review on `feat/chart-readability`, starting from `72435440`.

**Flag** · The operator's `chart-readability` setting remains enabled. Disabling it restores plain Pine values, the original Logs tabs, passive repaint text and legacy bar navigation. No layout version change, new storage, rollout change or order edit.

## What to review

- Click a plotted line, shape, candle or horizontal level, or activate its legend value by keyboard. **Pine Logs → Diagnostics** selects that script and series. The source view highlights the compiler's line and reports the column. **Show series** returns to the output row. Inspection rings live in a separate chart view. The click sample uses the existing painters and their scales, order, visibility and gaps.
- **Script details** shows the console digest, saved revision when available, effective inputs from the landed run, calculation interval and output locations. The source viewer is read-only and never replaces the editor buffer.
- **Compare revisions** opens its own pane for saved scripts or strategies. A permitted GET reads the current saved metadata. History and details load on demand. Scope changes and closing the pane cancel outstanding reads.
- **Repaints** uses the detector's original bar time. Repaint, error, log and Tester jumps use temporary candle inspection at the current zoom. A missing loaded candle produces a warning. The jump does not page history or persist the view.
- The enhanced empty Logs viewport is a named region. A populated viewport retains list semantics. This resolves the initial serious axe finding for an empty list.

## Local verification

All heavy checks ran serially under `/tmp/lascodia-heavy.sh`. The browser used the isolated chart configuration, local static server and mocked HTTP and WebSocket traffic.

| Check | Result |
| --- | --- |
| Targeted Vitest | **134/134** in 10 files, covering the script engine, renderer, status, hover, repaint detection, source mapping, revision comparison, bar navigation and inspection geometry. |
| Angular components | **64/64** in 8 files covering the editor, Tester, chip, logs, legend, studies strip, identity and revision pane. Includes cancellation of outstanding history and detail reads. |
| Mocked Chromium | **30/30** across `chart-matrix.spec.ts` (19), `chart-dense.spec.ts` (6), `order-safety.spec.ts` (4) and `a11y.spec.ts` (1). The three PINE journeys cover both flag states, a canvas hit, keyboard selection in two panes, source, GET history, missing compiler locations, repaint UTC, draft retention and focus return. |
| Safety and accessibility | Zero forbidden requests, tickets or trading dialogs in the guarded interactions. Zero serious or critical axe findings in the four full-page scans of source, series, comparison and empty Logs. Both account and external counts remained present. |
| Geometry and fidelity | Zero geometry errors over 36 observations. All 120 legs accounted for. Zero record or Pine differences across 60 combinations. All 1,130 candle endpoints visible. Flag-off SHA-256 matches the `f4635f24` reference. |
| Timing | Pan p95 17 ms off and 18 ms on against 20 ms. Local inspector p95 34 ms over 24 samples against 100 ms. |
| Strict visuals | **15/15** in `chart-dense.visual.spec.ts` on Linux, three passes of all five frames. No baseline or threshold changes. |
| Production | Build passed in 68.412 s. Initial bundle 1.99 MB. Chart page CSS 21,470 bytes against 28 kB. Strict Angular compilation, scoped formatting, ESLint and whitespace checks passed. |

[PROGRESS.md](PROGRESS.md) lists individual spec counts. Local evidence includes `tmp/pine-{unit3,comp3,browser,linux,build,types3,lint-final}.log` and `tmp/pine-browser/*/compare.png`.

## Limits and risks

- The engine does not attest to a run's saved revision. A later save can differ from the run. The digest identifies the exact source present in the console. A strategy executed by ID has no local run source. Missing or uncertain compiler locations are identified in the panel.
- Stored history can supply text and inputs without a matching run. The pane explains unavailable output comparisons. It never starts a backtest. Current revision and history reads are withheld in replay.
- The click sample covers 7×7 CSS pixels. The last painted matching series wins a tie. The legend and output list provide explicit alternatives. Fills and backgrounds stay outside the pointer target set.
- The separate MODES watchlist accessibility gate remains open with P1-WL. The operator's chart raster change is pending merge. This handoff covers PINE only.
