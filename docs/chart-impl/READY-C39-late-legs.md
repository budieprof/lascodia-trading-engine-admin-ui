# C39 · Late spread and ratio bars

Candidate `70c8791956d0681b315b005a6d62e04ff99d8d0e` contains `5492ea6c` on `origin/wip/feat/chart-readability`. The change uses `chart-readability`. No flag defaults, trading paths or Pine results changed.

## Changes

A missing leg with open or unknown hours keeps its bucket provisional. The chart names the missing instrument and UTC minute. It keeps a tick-built bar when available and omits an unpriced bar. A later valid bucket can display without advancing the confirmed boundary past the gap. The next recovery can repair the gap without reloading the series. Only a closure on the missing leg's own calendar permits carrying its previous price.

## Evidence

**245/245 targeted unit tests passed** in 9 files on `70c87919`. Both app and spec type checks passed. [REPORT.md](REPORT.md#turn-45-checks) lists the single-file command, full paths and combined checks.

`synthetic.spec.ts` 7, `aggregate.spec.ts` 10, `candle-feed.spec.ts` 49, `candle-recovery-pages.spec.ts` 16, `forming-bar.spec.ts` 15, `session-bars.spec.ts` 32, `chart-candle-recovery.spec.ts` 52, `chart-session-store.spec.ts` 9, `chart-synthetic-recovery.spec.ts` 55.

Six cases failed before the fix and one more exposed a completely empty response. On retry the one-minute ratio had OHLC 3, 6, 2, 4 and the spread 4, 12, 0, 8. The two polls made four reads in total. The next one-minute timer made zero. A missing hour was filled ahead of the already visible next hour. A missing open-market leg remained named through Focus. A confirmed closure at 08:01 permitted a carry, followed by a wait at 08:02 when that market opened. See [late-leg tests](REPORT.md#late-prices-after-interruption).

## Risks and remaining gates

A guarded initial M1 load can request one daily calendar per unknown instrument, up to two requests. While a gap is unresolved the existing recovery timer can reread a growing window on both instruments, 5,000 rows per page. The operator should measure prolonged outages in the combined gate. Check live and replay labels, the hidden-tab and reconnect journeys, no unexpected requests and exact anchors in the isolated browser. No new timer or display-triggered request was added.
