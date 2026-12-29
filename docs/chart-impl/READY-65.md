# 65 · Type checking the browser tests

Review the local branch `fix/console-e2e-types` in `ui-codex-console`, based on `6ba0ba14`. This is a development and CI check. There is no runtime flag. Nothing was installed or pushed.

| Part | Commit | Change |
| --- | --- | --- |
| 65b | `01e3b6e1e7f79d681b3539e41cfd2aa0feef6275` | Declare the two exports of the existing chart measurement helper. Use the shared engine callback type in the portfolio screenshot spec and remove two casts to `never`. |
| 65a | `a59dcb50509876b8c9582d9a77177db2eaa0fe3e` | Add `tsconfig.e2e.json`, `npm run typecheck:e2e` and a blocking step in `.github/workflows/ci.yml`. |

The check was written and run first. The fixes were committed first so the CI step is green at the commit that adds it. This checkout has no standalone type-check job or explicit TypeScript step. The existing Angular production build in `build-test` checks application types, so the new step runs immediately before that build. No other job changed.

## Evidence

- **Coverage** · TypeScript resolved all **81/81** tracked TypeScript entries in scope. These are 51 specs and 24 other files in `e2e/`, both root Playwright configs, and the screenshot config, two specs and support file in `tools/visual-review/ux-shots/`. The config inherits the same strict options from `tsconfig.json` as the unit tests, includes the shared declarations and enables `noEmit`. It uses Node types and Playwright’s own imports. No exclusions or suppressions were added.
- **First run** · Six diagnostics. TS7016 at `e2e/chart-dense.spec.ts:2`, `e2e/chart-live-order-editing.spec.ts:2` and `e2e/support/chart-readability.ts:3` came from the untyped CommonJS measurement helper. In `tools/visual-review/ux-shots/pi.ux-shots.spec.ts`, the local callback returned an unknown value at line 269 (TS2322) and omitted the request body from its input at lines 273 and 278 (TS2345). The mock already supplies the body. No incorrect assertion was found.
- **65c** · After correcting the types, the check returned 0. A temporary assignment of a string to a number in `e2e/chart-dense.spec.ts:3` produced exactly one TS2322 at column 7 and exit 2. Removing it returned the check to exit 0. No change to that spec remains. The exact CI command also passed on `a281f029` after 66.
- **Behaviour** · A comparison of the screenshot spec transpiled in memory to ES2022 before and after gave identical JavaScript. Git showed zero changes under `e2e/`. No wait, selector, fixture value, assertion or screenshot changed. App and spec `tsc --noEmit`, scoped ESLint and Git whitespace checks passed.

## Risks

The declaration in `tools/visual-review/chart-dense-measure.d.ts` must follow the JavaScript exports if their signatures change. This check covers TypeScript and cannot verify browser behaviour or the implementation of JavaScript helpers. No browser, build or full suite ran.
