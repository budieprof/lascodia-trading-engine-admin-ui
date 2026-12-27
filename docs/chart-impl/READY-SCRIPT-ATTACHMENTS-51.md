# Focus Return and refused replay candles · item 51

Commit `9b6c871f058140913393dae9f1df0d930973e296` is on `origin/wip/feat/chart-readability`. Include it with Step 5 in the attachment set. The `chart-readability` setting and default are unchanged.

## Change

On a refused Return the page clears the export reader and empties the candle session before replay resolves the anchor. This prevents an index from the temporary symbol or interval carrying into Reload. The successful Return order is unchanged. No replay record, Pine output, layout field or order path changed.

## Tests

The source before the fix matched `3e63a9de`. The six new route cases in `keeps bar/tick replay and Pine within the original close across Focus Return` failed four times and passed twice as controls. On the EURUSD hourly fixture, USDJPY 15-minute candles moved the index from 2 to 5. When permission was lost and restored, the subsequent Reload let Pine request through 13:00 UTC, three hours beyond the original 10:00 close. Both replay modes reproduced this with the temporary symbol reloaded and with another load still open. See `tmp/chart87-51-red.log`.

After the change **1,748/1,748** passed. Each file ran separately using `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`.

| Spec | Passed |
| --- | ---: |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` | 456 |
| `src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.runs.spec.ts` | 1,292 |

The four refusal cases showed zero candles beyond the original view and zero Pine requests beyond 10:00. The two accepted controls preserved the exact head, including the tick at 10:05. Formatting, ESLint, Git diff and both TypeScript checks passed. The two logs are `tmp/chart87-51-{route,runs}.log`.

## Risks

A refusal discards the recording. On Reload, replay can resume earlier than the last verified close. Exact restoration is checked only where the original candles remain authorised. The integrator still owns the combined browser, build and visual checks.
