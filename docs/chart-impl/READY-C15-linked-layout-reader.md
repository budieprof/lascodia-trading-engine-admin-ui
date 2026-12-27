# C15 · Verify linked script ownership through layout capture

Review `83cde651fbc9e512adf2307e63a9a49eeba4ce45` on `origin/wip/feat/chart-readability` with `chart-readability` enabled. Flag defaults and live order paths are unchanged.

The split fixture and production page now use the same extracted `panelStates()` projection. The test captures the main definition and a linked script with `plot(low)` and length 27. Both a tenant switch and a person switch preserve each reader’s cache byte for byte and send zero updates, creates and unload saves. No reader metadata is persisted.

Both new cases passed with the sync guard from `2fb81610` unchanged. The serializer was moved intact.

## Checks

**175/175** targeted tests passed in 4 files. Each ran alone with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>` under the 23:58 rule. Both `tsc --noEmit` checks passed before each commit.

- `src/app/features/chart-analysis/pages/chart-analysis-page/` · `chart-analysis-page.overlays-persist.spec.ts` 3, `chart-analysis-page.split.spec.ts` 12.
- `src/app/features/chart-analysis/workspace/` · `workspace-state.spec.ts` 24, `workspace-sync.service.spec.ts` 136.

## Risk and handoff

No extra save or storage change was needed. Preserve the workspace sync guard when integrating this test. The integrator owns the combined build, component, mocked browser, visual, accessibility and performance checks.
