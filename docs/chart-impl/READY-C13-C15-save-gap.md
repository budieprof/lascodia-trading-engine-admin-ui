# C13 and C15 · Resume drawing and preference saves after a session gap

Review `55f16f148d0db3bae7ebc0926050586347b71f6a` on `origin/wip/feat/chart-readability` for item 2 of the [14:09 review](OPERATOR.md). The changes use `chart-readability`. Flag defaults and live order paths are unchanged.

Drawing batches, acknowledgements and preferences wait locally while the session is unreadable. The first check is after 1.5 seconds and the delay doubles up to 30 seconds. A different reader ends the wait. The preference store tracks local edits across retry and the initial server read, including removals and staged chart modes.

## Regression evidence

At `9f0cd20c`, `chart-save-reader.spec.ts` failed 10/45 cases. Timers, retries, late failures and acknowledgements were dropped or superseded by older values. Two further tests failed 2/47 with the first fix when a slow initial preference read finished after a successful save. Both now preserve the local value.

**126/126** targeted cases passed in 6 files. Each unit file ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Both app and spec `tsc --noEmit` checks passed before each code commit.

- `src/app/features/chart-analysis/drawings/` · `drawing-infra.spec.ts` 44, `drawing-panes.spec.ts` 17.
- `src/app/features/chart-analysis/workspace/` · `chart-prefs.service.spec.ts` 8, `chart-save-reader.spec.ts` 47, `tenant-switch.spec.ts` 3.
- `src/app/features/chart-analysis/workspace/modes/` · `mode-store.service.spec.ts` 7.

## Risks and handoff

The retry checks only local session state. Timers cannot outlive full navigation. The existing drawing outbox persists, while preferences still use the browser cache. A display-only mode selection stays staged until an ordinary layout save releases it.

The integrator owns the remaining combined checks listed in [REPORT.md](REPORT.md#turn-70-checks). The operator reviews and ships.
