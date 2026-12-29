# 62 · Clearing the last asset class default

Review `6f82f3f4c49bda3dfa17877f44c2eabd92547bad` on `origin/wip/feat/chart-readability`. With `chart-readability` enabled, clearing the final default saves the JSON string `{}`. Flag off retains the original removal path. The flag default and `ChartPrefsService.removeItem` are unchanged.

## Tests

**104/104** passed, one file per run under `src/app/features/chart-analysis/workspace/`.

| Spec | Passed |
| --- | ---: |
| `asset-class-defaults.spec.ts` | 6 |
| `chart-prefs-recovery.spec.ts` | 30 |
| `chart-prefs.service.spec.ts` | 8 |
| `chart-save-reader.spec.ts` | 60 |

On `82124b84` the final clear made three attempts against the null-refusing stand-in and the old value returned on a clean reload. The two previous cases and controls for setting, clearing one of two and flag off passed. The corrected path makes one save, zero repeats across 45 seconds, and zero additional writes in 32 seconds after clearing the cache and rehydrating a new service. See `tmp/chart89-62-red-asset-class-defaults.log` and `tmp/chart89-62-final-*.log`. Scope formatting, ESLint, both type checks and Git whitespace checks passed.

## Risks

The refusal is modelled locally. The engine was not accessed. This change covers new edits to asset class defaults only. Other preference removals and previously queued null values retain their existing behaviour.
