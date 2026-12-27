# C39 and C40 · Two-symbol quote age and export keyboard focus

Candidate `70c8791956d0681b315b005a6d62e04ff99d8d0e` is on `origin/wip/feat/chart-readability`. These changes use the existing `chart-readability` path. No flag default, order, keyboard shortcut or export destination changed.

## Changes

- `269fc6ed` keeps the six export choices focusable through a pending paint. The group uses `aria-disabled`. A rejected native click rolls the checkbox back, including a Space activation. The notes privacy condition and the final write guard still apply.
- `70c87919` keeps the candle and live quote timestamp at the later UTC print and ages the displayed price from the older one. The scale and quality details name the lagging leg at the existing 3 s amber and 15 s red thresholds. Tied times have no lagging symbol. A cached seed, an undated price or a recovery boundary cannot supply a live timestamp. Replay and closed-market rules are unchanged.

## Evidence

**189/189 targeted unit tests passed** in 9 files on `70c87919`. Both app and spec type checks passed. [REPORT.md](REPORT.md#turn-45-checks) lists the single-file command, full paths and combined checks.

`export-access.spec.ts` 14, `export-data.spec.ts` 18, `export-review.spec.ts` 36, `chart-display-layer.spec.ts` 41, `feed-age.spec.ts` 10, `market-status.spec.ts` 6, `data-quality.spec.ts` 30, `chart-analysis-page.live.spec.ts` 30, `chart-analysis-page.quote-age.spec.ts` 4.

Two export cases, six live cases and one quality case failed before their fixes. Three pending polls kept focus and the original checked state with zero clipboard or download writes. A at now−100 ms and B at now−300 ms produce the spread 2 at now−100 ms with a 300 ms age. The tests also switch which symbol is behind, retain its real timestamp through Focus and reject an earlier push after recovery. See [the reverse checks](REPORT.md#export-focus-and-two-symbol-age).

## Risks and remaining gates

The native activation test uses a DOM checkbox and the review model. The integrator still needs to verify keyboard Space, the focus ring and the accessibility tree in the mounted dialog across real paints. Check long symbols at narrow widths on the scale and in the quality popover. Build, component, browser, visual and performance evidence remains with the integrator.
