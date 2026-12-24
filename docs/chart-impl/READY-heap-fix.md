# Chart script cleanup ready for operator review

24 December 2026 · `feat/chart-readability` · application `c6db82d2` · diagnostic harness `82adc52e`

**Scope is the confirmed script lifecycle leak.** Keep `chart-readability.enabled` false. This cleanup applies to both chart paths, including the current flag-off chart. The separate **CH-0.sustained observation still fails**. This handoff does not clear P0 or authorise rollout.

## What changed

- A layout switch used to retain the forming-bar index for every previous script and could carry a stale repaint warning into another layout. The script engine now discards that per-layout history. Edits and strategy replacements retire the superseded script’s state.
- A warm-session frame GET now belongs to the session. Replacing or releasing it cancels the old read and frees the slot for the new session. A busy retry is cancelled when the page is destroyed, even between HTTP requests.
- Replay stops the previous layout’s sessions. A late open is released and a failed old step cannot close a replacement under the same script key.
- Existing script-session cleanup can now run sooner on retirement. No order path, Pine calculation, display command, chart preference or permission changed. No dependency on E1–E6.

## Measured fix

[Before and after CDP evidence](evidence/heap-script-keys.json) covers both flag settings. The test opens two scripts and switches layouts ten times, always using two different script IDs. Both cases failed against the pre-fix app. Both now pass. The retaining path was `ChartAnalysisPageComponent.engine → ChartScriptEngine.formingByKey → Map.table`.

| Metric at switches 0, 5, 10 | Before | After |
| --- | --- | --- |
| Script IDs held, either flag | 2 / 12 / 22 | 2 / 2 / 2 |
| Table shallow size, bytes | 76 / 244 / 468 | 76 / 76 / 76 |
| Script renderers | 2 / 2 / 2 | 2 / 2 / 2 |
| ResizeObservers | 9 / 9 / 9 | 9 / 9 / 9 |

## Checks

Targeted jobs ran serially with the shared wrapper. Browser checks used the isolated local mock for HTTP and WebSockets. Application tests and the Linux check ran before the reboot on the source recovered unchanged in `c6db82d2`. The two script-key regressions, full feed runs, production build, Angular compilation and combined browser checks ran after recovery.

| Check | Result |
| --- | --- |
| Vitest `chart-analysis-page.runs.spec.ts` | 28/28 |
| Vitest `chart-analysis-page.editor.spec.ts`, `.live.spec.ts`, `.strategy.spec.ts` | 10/10, 5/5, 5/5 |
| Vitest `replay-script-sessions.spec.ts`, `live-bar.spec.ts`, `warm-sessions.spec.ts` | 7/7, 27/27, 13/13 |
| Node `tools/visual-review/chart-heap.test.mjs` | 2/2 |
| Playwright `chart-sustained.spec.ts` distinct keys | 2/2 |
| Playwright `chart-dense.spec.ts`, `chart-matrix.spec.ts` | 8/8, 11/11 |
| Playwright `order-safety.spec.ts`, `a11y.spec.ts` chart cases | 2/2, 1/1 |
| Pinned Linux `chart-dense.visual.spec.ts` | 5/5, no baseline changes |
| Strict Angular compilation and production build | Passed. Scoped chart page CSS 20,716 bytes against 28 kB |
| Playwright `chart-sustained.spec.ts` 30 minutes | **0/2** without snapshots and **0/2** with snapshots |

The flag-off PNG still equals the full `f4635f24` reference. Pan p95 measured 18 ms both ways, inspector p95 36 ms. The production build retains the existing 36-byte analysis monitors warning.

## Remaining risk

The [30-minute runs](evidence/heap-feed-retainers.json) reuse the same two script IDs, so they cannot reproduce the rotating-key leak above. In standard Chromium without snapshots, retained heap after forced GC grew by **481,484 bytes off** and **563,188 bytes on** between minutes 10 and 30. Both runs returned subscriptions to baseline after every cycle and had zero failed polls. Code, Angular view-map storage and Chromium inspection records grew during profiling. These categories have different accounting and no bytes are deducted from the gate. See [progress](PROGRESS.md) for the separate measurements.

Review the timing of warm and replay session retirement, especially rapid layout changes and reuse of a script key. Only the operator ships this increment. No production or broker access was used.
