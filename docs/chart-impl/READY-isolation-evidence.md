# Strategy isolation from the marker

26 December 2026 · `cb7dad99` on `feat/chart-readability`

**CH-0.isolation-two-actions is Met** on the local dense fixture. Keep `featureFlags["chart-readability"].enabled` **false**. This increment changes only the chart matrix test. No application release or engine change is required for the test.

## Measurement

The earlier count began with the cluster open. The new test counts the first press on the chart marker, then the press on **Only this strategy** in the #7001 row. It skips the optional Focus and Copy ID actions. The strip's **Restore previous filter** button returns the original view. A capture listener records pointer presses, keystrokes and wheel events. The test requires the buttons to be fully in view before each click.

| Starting view | Cluster size | Isolate #1208 | Restore | Loaded legs before → isolated → restored | In-view IDs restored |
| --- | ---: | ---: | ---: | ---: | ---: |
| All strategies | 14 | 2 presses | 1 press | 120 → 20 → 120 | 112/112 |
| #1208 and #1209, backtest filtering off | 6 | 2 presses | 1 press | 40 → 20 → 40 | 39/39 |

Both runs restored the exact loaded IDs, visible and hidden in-view IDs, scope and query parameters. All five exposure prices were present after restore. No extra key or wheel input, disallowed request or ticket appeared. The request guard stayed active through the 2.3 s post-action wait.

## Checks and limits

The targeted run used the isolated static build, mocked engine, fixed clock and 1440×900 viewport at DPR 2. The app, mock and fixture match [the previous measurement](evidence/p0-acceptance.json) on `87c85f90`. The shared wrapper ran the checks one at a time.

- `e2e/chart-matrix.spec.ts` passed 3/3, including the new pointer journey and the two current and legacy paper filtering cases.
- `e2e/chart-dense.spec.ts` passed 1/1 for keyboard isolation and restore.
- `e2e/order-safety.spec.ts` passed 1/1 for display controls, chip and cluster actions.
- Strict TypeScript, scoped ESLint and Git diff checks passed.

The browser run passed 5/5 with retries disabled in 48.1 s. Its local log is `tmp/p0-isolation.log`. The measured clicks cover the first cluster row on the reference desktop. Other rows may require scrolling. The new case should run again at the combined gate. The separate sustained check and operator review remain outstanding.
