# 55 · Offline preferences

Review `665354012e77ac76a2588f5e0d5343705776bc5e` on `origin/wip/feat/chart-readability`. The existing `chart-readability` flag gates recovery. Its default stays unchanged.

Each synced key keeps its unsent value and last known engine value in reader-scoped `appStorage`. A confirmed value clears the mark. An unchanged base permits a single resend. A conflict or unknown base takes the engine value and gives one warning naming the affected settings. Removal uses null. An older confirmation cannot erase a newer edit. Unload includes changes waiting for retry. Hiding the tab preserves the mark and returning resends unconfirmed changes. Modes require an ordinary layout save before release.

## Tests

**105/105** passed, one file per run under `src/app/features/chart-analysis/workspace/`.

| Spec | Passed |
| --- | ---: |
| `chart-prefs-recovery.spec.ts` | 30 |
| `chart-prefs.service.spec.ts` | 8 |
| `chart-save-reader.spec.ts` | 60 |
| `modes/mode-store.service.spec.ts` | 7 |

On `5b9daab1`, 23 of 29 additions failed. Confirmed text and null, unreleased modes, another reader, quota and flag off were controls. The extra two-tab case then exposed a stale retry after a newer tab confirmed its change. All 11 synced keys now resend exactly once in the offline-reload fixture. One warning for a differing or unknown base, zero writes in that conflict. See `tmp/chart88-55-red.log`, `tmp/chart88-55-old-tab-red.log` and `tmp/chart88-55-final-*.log`. Existing specs unchanged. Scoped formatting, lint, both type checks and whitespace checks passed.

## Risks

If browser storage is full, retries continue in memory and reload recovery cannot be guaranteed. A keepalive has no receipt. The next read reconciles against the engine. The combined browser run should include two tabs and a reload during the 15-second retry wait.
