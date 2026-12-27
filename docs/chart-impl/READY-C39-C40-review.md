# C39 and C40 · operator review of 04:23

**Ready for combined verification** at `116fcfc74a15286a1f6671dcba18aa8488cfa5c6` on `origin/wip/feat/chart-readability`. The operator controls `chart-readability`. No flag settings or order paths changed.

- `f9b4c133` keeps a separate time per synthetic leg and joins at the later time. Late prints on the same leg stay rejected. The old route keeps its original timing.
- `116fcfc7` distinguishes a pending marks paint from a painted chart with no fills. CSV, PNG and clipboard confirmation wait for matching visible records. Changes to scope or permission still retire the preview, even during a poll.

**Tests** · 242/242 passed, one default unit file at a time. `chart-analysis-page.live.spec.ts` 14, `chart-analysis-page.quote-age.spec.ts` 4, `synthetic.spec.ts` 7, `chart-candle-recovery.spec.ts` 52, `chart-display-layer.spec.ts` 41, `export-review.spec.ts` 34, `export-access.spec.ts` 14, `export-data.spec.ts` 18, `export-plots.spec.ts` 4, `chart-analysis-page.route.spec.ts` 24 and `chart-layout-actions.spec.ts` 30. [REPORT](REPORT.md#operator-regressions-and-reverse-proof) lists exact filters and the two live, three layer and five review failures before the fixes.

**Risks** · A chart that never paints cannot approve an export. The unit harness used the actual layer with a recording canvas. Browser scheduling, keyboard focus during a poll, downloads, the combined build, component checks and existing visual, safety and performance gates await the integrator. No pictures updated.
