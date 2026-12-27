# C39 · Recover interrupted spreads and ratios

## Scope

Candidate `6318aebd3e75b428133d6f6f76f5b0183705dad8` is on `origin/wip/feat/chart-readability`. The operator controls `chart-readability`. No flag default, keyboard handler, order, alert, Pine, engine, style or baseline changes. The existing disabled calls and argument lists have unit coverage.

- Reconnects, session rollover and background updates now read the two instruments with a common selection and cancellation guard. A refusal on either recovery leg cancels the other. Missing overlap, a shorter leg or an obsolete scope leaves the held prices intact.
- Stored data uses a common end time and one preceding minute per leg when available. Each instrument folds on its own calendar. The existing as-of join then calculates the spread or ratio, including its bounds. Focus retains each leg's coverage and the periods the join omitted.
- Accepted closes replace only superseded leg prices. A newer push keeps its actual time and joins the corrected opposite close. A zero-crossing divisor removes the provisional ratio at that instant. Later pushes cannot recreate that invalid period.
- A pending calendar lookup can serve a panel and the main chart in either order. A refusal still stops the chart load. The panel keeps its optional lookup behavior. Explicitly mismatched symbols cannot seed guarded calendars or stored candles.

## Evidence

**362/362 targeted default unit tests passed** in 19 files, one at a time with `LASCODIA_HEAVY_HELD=1 npm test -- <one file>`. Counts exclude repeat and reverse runs. See [the integration report](REPORT.md#synthetic-recovery-checks) for exact paths, test names and failures before each change.

`chart-synthetic-recovery.spec.ts` 47, `chart-candle-recovery.spec.ts` 52, `chart-session-store.spec.ts` 9, `chart-analysis-page.live.spec.ts` 27, `chart-analysis-page.route.spec.ts` 26, `chart-analysis-page.quote-age.spec.ts` 4, `chart-analysis-page.history.spec.ts` 4, `chart-catch-up.spec.ts` 8, `synthetic.spec.ts` 7, `candle-feed.spec.ts` 49, `candle-reader.spec.ts` 15, `candle-recovery-pages.spec.ts` 16, `session-bars.spec.ts` 32, `session-calendar.spec.ts` 20, `aggregate.spec.ts` 10, `forming-bar.spec.ts` 15, `fx-golden.spec.ts` 7, `live-tick.spec.ts` 7, `live-tick.wick.spec.ts` 7.

- Eight ticks around rollover plus the timer made two session reads. M1 catch-up used the last real close of the idle leg and gave closes of 5, 6 and 2 at the three expected UTC minute opens. The M1 timer added zero reads.
- The first recovered H1 spread had open 6, high 18, low −1, close 4 and volume 0. The next partial hour remained open. A live price of 12 joined a recovered 4 to produce 8, with no stale high of 10. A genuine session high of 11 survived.
- Sharing a calendar took one request for that leg in either order. A denial produced zero stored reads. Account changes, replay, hidden charts, stale replies, Focus and disabled requests have targeted coverage.
- Scoped formatting, syntax parsing of eight TypeScript files and whitespace checks passed.

## Risks and remaining verification

An initial guarded stored-grid load above M1 can read one daily bar per unknown instrument for session metadata. That adds up to two background reads before the stored candles. Known calendars, routine updates and scrollback add no such reads. Recovery itself reads two instruments and long interruptions may require multiple pages per leg. No display control starts these reads.

The new isolated mock case checks three recovered hourly candles on both the page and plotted series, exactly two M1 reads and zero ticket activity. It awaits the integrator. Type checking, build, component, browser, request and exposure safety, accessibility, visuals and performance gates remain open. This handoff covers the main synthetic series. Compare and split panels need separate interruption checks.
