# C13 · Keep confirmed drawings ahead of older lists

Review `156be3b93f419eecd27aa8ff5fcf135b3be92dbf` on `origin/wip/feat/chart-readability`. The change uses `chart-readability`. Flag defaults and live order paths are unchanged.

Each pending drawing list tracks the ids confirmed during its lifetime. On receipt, those rows and omissions leave the newer local copy, version or deletion intact. Other rows still merge. The list releases its temporary set on completion. The same guard applies to symbol aliases.

## Regression evidence

At `b1ba3bc3`, `chart-save-reader.spec.ts` failed 4/52. Deletion, edit, an omitted row and conflict resolution could all be overwritten by an earlier list. The next edit now uses the acknowledged `baseUpdatedAt`. An unrelated row still loads and a confirmed deletion produces zero follow-up upserts.

**113/113 passed** across 3 files. Each file ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Both app and spec `tsc --noEmit` checks passed before commit.

| Spec | Runner | Passed |
| --- | --- | ---: |
| `src/app/features/chart-analysis/drawings/drawing-infra.spec.ts` | Unit | 44 |
| `src/app/features/chart-analysis/drawings/drawing-panes.spec.ts` | Unit | 17 |
| `src/app/features/chart-analysis/workspace/chart-save-reader.spec.ts` | Unit | 52 |

## Risks and handoff

Verify overlapping list and batch responses with the mocked engine. A fresh list started after acknowledgement can still reflect an edit from another screen.

The integrator owns the [combined checks](REPORT.md#turn-72-checks). The operator reviews and ships.
