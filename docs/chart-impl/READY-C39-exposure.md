# C39 · Exposure refresh and access changes · 27 December 2026

**Ready for combined verification** at `50f35c5468c78d6ccbb97d2ed779e05cc318a242` on `origin/wip/feat/chart-readability`. The behavior uses the existing `chart-readability` flag. Configuration, order editing, alerts, styles, snapshots and the engine are unchanged.

## Changes

- The strip, mandatory external lines and inspector share one row per reliable account and ticket pair. Text and numeric forms of the same ticket match. Two accounts may use the same ticket. The development log reports only the skipped count.
- Each account advances independently. A delayed older snapshot leaves the newer row, entry price and observation time intact. The strip explains the ignored observation and marks the retained data stale. The line and pin carry the same warning. Zero requires a complete, current answer.
- Scope changes and access refusals withdraw private rows. A denial on one working status cancels the other pending status reads. Transient failures retain only authorised data. Losing paper permission leaves the authorised account book visible.
- The trading reconnect refreshes the external feed and book once. A simultaneous tab wake already refreshes the feed. Replay and legacy catch-up stay on their existing paths.

## Evidence

**144/144** default unit cases passed in nine separate runs with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Repeats and reverse runs are excluded.

| Spec under `src/app/features/chart-analysis/` | Passed |
| --- | ---: |
| `display/exposure/exposure-model.spec.ts` | 12 |
| `display/exposure/external-exposure.service.spec.ts` | 12 |
| `pages/chart-analysis-page/trade-layers-loader.spec.ts` | 28 |
| `pages/chart-analysis-page/chart-analysis-page.live.spec.ts` | 7 |
| `pages/chart-analysis-page/chart-catch-up.spec.ts` | 7 |
| `overlays/trade-layer.spec.ts` | 16 |
| `display/inspector/inspector-model.spec.ts` | 10 |
| `display/chart-display-layer.spec.ts` | 37 |
| `datafeed/quality/request-sequencer.spec.ts` | 15 |

Two accounts with repeated tickets produced two on-symbol and two other-symbol entries, with four skips. A delayed 74-second-old empty page left ticket 9002 at its reported 1.14849 and its original five-second age in the unit fixture. A later complete, fresh empty page cleared it. All four stale or invalid empty cases avoided a false zero. The fixture observed no account requests over 45 seconds hidden, then one on visibility return.

See [REPORT.md](REPORT.md#c39-exposure-checks) for each commit, reverse results and filters. All 11 changed TypeScript files parsed. Scoped formatting and whitespace checks passed.

## Risks and pending checks

An untrustworthy ticket cannot safely identify duplicates. Such rows stay visible. When repeated valid tickets disagree, the strip warns and the chart favours an actual on-symbol entry with a usable price. A missing account or null snapshot means unreported. No previous account data is reused for it.

The integrator owns compilation, component tests, mocked browser runs, visual and performance checks. The new pinned-ticket case is written and unrun. Check the 15-second stale limit, the warning layout on narrow screens, the pin during repaint, both flag states and zero ticket openings or unapproved requests. No release or overall acceptance claim is made here.
