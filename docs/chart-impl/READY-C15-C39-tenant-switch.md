# C15 and C39 · Switch the storage reader before leaving

Review `2a00dc904d38a10a62dedccdf962e1afa85f855e` on `origin/wip/feat/chart-readability`. This change follows `bffAuth` on a successful BFF switch. It synchronises the shared storage reader independently of the chart flag. The paired workspace guard uses `chart-readability`. Flag defaults and live order paths are unchanged.

The real `AuthService.switchTenant()` synchronises the browser storage identity immediately after the BFF accepts the switch, before stopping idle handling, announcing the switch or navigating. A refusal retains the original identity.

At `abb6c6ee`, two of three `tenant-switch.spec.ts` tests failed with real authentication and layout services and mocked HTTP. Announcement and navigation still saw tenant 3 after switching to 4. The timer sent one update for an existing chart and one create in the new-layout case. After the fix both cases sent zero updates, creates and unload saves. The original dirty draft was byte-identical on return. A 403 still permits one original-reader update.

## Checks

**166/166** targeted tests passed across 4 files. Each ran alone under the 23:58 rule with `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. Both app and spec `tsc --noEmit` checks passed before each commit.

- `src/app/core/auth/` · `auth.service.spec.ts` 15, `expected-tenant.interceptor.spec.ts` 12.
- `src/app/features/chart-analysis/workspace/` · `tenant-switch.spec.ts` 3, `workspace-sync.service.spec.ts` 136.

## Risk and handoff

**Early release** · `2a00dc90` applies on `fa4c8e6c` plus `2fb81610` without any later commit. A temporary Git index loaded the base and applied the `2fb81610` diff. `git apply --cached --check` and application of `2a00dc90` succeeded. The resulting auth service, layout service and new spec matched the tested files byte for byte. Tests ran on this branch. The operator owns the combined gate for the early pair. The storage identity is shared by other per-person features, so verify the reload interval in the mocked BFF setup.

The integrator owns the combined build, component, mocked browser, visual, accessibility and performance checks. See [turn 69 filters](REPORT.md#turn-69-checks).
