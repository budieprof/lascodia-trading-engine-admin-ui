# 59 · Spread and ratio after Focus

Tests only in `5326065b7e5989481d3fe978b53742f696a3fa48` on `origin/wip/feat/chart-readability`. The existing `chart-readability` switch and behaviour are unchanged. The [closing review](OPERATOR.md#closing-review-of-the-script-attachments-27-december-2026) requested confirmation on the accepted implementation.

`src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.route.spec.ts` passed **464/464** in isolation. The eight additions in `keeps only authorised … leg prices and clocks through Focus Return and Reload` passed on first run. See `tmp/chart88-59-route.log`.

For both spread and ratio, refusal discarded both prices and both clocks. Pushes before Reload drew nothing. First leg, second leg and both legs during Reload waited for the new candles. A single tick joined the new opposite price with no age for that seed. Two fresh prices set the age to 200 ms. The accepted controls recovered both prices and original UTC times, including the 10,400 ms age after ten seconds away.

The fixtures use mocked hourly candles. The combined browser check is still with the integrator. No builds, browser checks, order changes or engine changes.
