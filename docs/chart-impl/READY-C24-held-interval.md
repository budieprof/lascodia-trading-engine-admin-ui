# C24 · Replay during an interval change

Review `d28d84d41e5a0363b89125122412c3629268feac` on `origin/wip/feat/chart-readability` for item 3 of the 10:20 review. This includes the first-bar case requested at 10:35. The operator still holds `6d6acf04` and `d58f6474` together.

With `chart-readability` on, ReplayController reads the interval from the session's `barsFor` while the old candles remain on screen. The view, cursor, last closed bar, Pine head, status, bar cutoff, tick seek, intrabar source, Focus snapshot and reload anchor share that interval. The selected interval supplies the fallback before there are held bars and stays in use with the flag off. No flag default or order path changed.

## Evidence

**516/516** targeted tests passed in 19 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 rule. The app and spec type checks passed with `tsc --noEmit` before the commit. Paths start at `src/app/features/chart-analysis/`.

- `pages/chart-analysis-page/` · `chart-analysis-page.history.spec.ts` 4, `chart-analysis-page.route.spec.ts` 330, `chart-page-sections.spec.ts` 40, `chart-session-store.spec.ts` 9.
- `replay/cut/` · `chart-projections.spec.ts` 8, `information-cut.spec.ts` 21.
- `replay/` · `paper-broker.spec.ts` 12, `replay-bookmarks.spec.ts` 4, `replay-controller.c23.spec.ts` 10, `replay-controller.spec.ts` 8, `replay-cursor.spec.ts` 10, `replay-isolation.spec.ts` 1, `replay-navigation.spec.ts` 6, `replay-script-sessions.spec.ts` 7, `replay-selection.spec.ts` 4, `replay-status.spec.ts` 4, `tick-replay.spec.ts` 8.
- `scripts/` · `live-bar.spec.ts` 27.
- `workspace/modes/` · `focus-session.spec.ts` 3.

Nine cases failed on production code at `b04df4a0` in `chart-analysis-page.route.spec.ts` (9/328). Two more controls brought the total to 330. The fixture uses a page with the session and replay controllers, deferred candle responses and simulated recording history.

- `keeps the %sm replay head and reload anchor through pending and failed %sm loads` · At 10:40 UTC the held 1h chart formerly displayed the full candle ending 11:00 and admitted its Pine result. Both during the 15m load and after HTTP 500, two bars now show and 09:00 remains the last closed opening. On the held 15m chart the 10:00 candle had already closed at 10:15 and remains visible. Status and Pine agree. The exclusive cutoff stays 10:40:00.001. The retry receives the correct 09:00 or 10:00 opening. No extra recording or intrabar reads.
- `uses the held %sm bar ends for bar mode and tick seeks during a %sm load` · Both directions previously used the requested interval for the bar cutoff and tick clock. The 10:00 candle now ends at 11:00 on 1h and 10:15 on 15m.
- `keeps the first hour provisional through a failed 15m switch with the recording %s` · All five states had exposed the first bar. Pending, failed, empty and future-only recordings now show no candle at 10:40. A tick at the head shows OHLC 1.23 with volume 1. Pine has no closed head. Ticks off waits for the forward step, which reaches 11:00 on the held interval. A delayed answer can supply only the revealed ticks.
- `chooses the intrabar source during a switch with readability %s` · With 1m candles held during a 1h switch, a forward step advances one minute and sends zero intrabar requests. The flag-off control retains its previous source.

## Risk and handoff

This covers the old bars during loading, failure and the anchor captured before replacement. A successful change to a longer interval can still select a bar ending after the old clock. The 10:35 review tracks that separately as item 4. The lab cutoff, script resumption and assistant paper steps also remain open. The integrator owns the combined mocked browser, visual, accessibility and performance checks.
