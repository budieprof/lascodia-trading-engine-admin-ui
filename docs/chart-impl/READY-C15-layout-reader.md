# C15 · Keep whole layouts with their reader

Review `2fb816106c649f6bbcfd8180a3dbb15fdae6aeb0` on `origin/wip/feat/chart-readability` with `chart-readability` enabled. Flag defaults and live order paths are unchanged.

At `8a4dfdbf`, five regression cases failed. A debounced save, route flush or unload could send A’s chart after a tenant change. The cache contained A’s script source, a late deletion could recreate the layout and simultaneous loads could share A’s reply.

The sync service now binds the open chart to the reader’s storage namespace, checks ownership before writes and when requests settle, and discards in-memory state on a fresh load by another reader. Tests cover the same id and version, background refresh, layout actions and a same-reader refresh. A’s cached draft stays intact.

## Checks

**134/134** targeted tests passed in 1 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 rule. Both `tsc --noEmit` checks passed before each commit.

- `src/app/features/chart-analysis/workspace/` · `workspace-sync.service.spec.ts` 134.

## Risk and handoff

Saves stay blocked until the layout belongs to the signed-in reader. Already submitted requests cannot be recalled. Late replies cannot populate a different reader’s workspace. The integrator owns the combined build, component, mocked browser, visual, accessibility and performance checks.
