# 67 · Important release notice

Review `d6a5f67d9fd2e25d7ba323ec993aa54935d7dfcd` in `ui-codex-console` on `fix/important-release-notice`, based on `a281f029`. The operator accepted 65 and 66. Local changes only. No chart feature flag or order editing flag changed.

## How the mark works

The explicit option is `--important="Reload for the one-click safety fix."`. Supply it on the **first release containing a fix**. The shipping script records the sentence in the bundle manifest. Both deploy paths forward an explicit option to publish, where it takes precedence over the manifest. An ordinary publish carries the active release’s previous threshold and sentence forward, so a tab that misses the first poll can see the fix later. Reusing the marked bundle consecutively with the same build SHA and message keeps its original threshold. A new explicit publish option can start a new threshold. No previous mark and no option means no important notice. Existing build gates, SHA and checksum checks, publish identity verification and atomic rollback stay in place.

Publishing stamps the same numeric `releaseNumber` into the index and `config.json`. It uses epoch milliseconds, at least one higher than the preceding active release. The HTML meta tag also identifies the page’s `releaseId`. This makes the running version independent of a config fetch that crosses a swap. The optional config field is `importantRelease: { firstRelease, message }`. The comparison is **running number < first fixed number ≤ served number**, with a different served release ID. Commit names never determine order. A fixed or newer page keeps ordinary footer behaviour, including when an older release is served. Dev builds with no release ID stay quiet.

The publisher and reader share validation. Numbers must be integer millisecond stamps. The sentence is a single line of at most 160 UTF-16 code units. Empty text, malformed values, controls, line separators and bidirectional overrides are rejected. Only Angular text interpolation displays the sentence. A failed read leaves the last observation in place. A delayed earlier request cannot supersede a newer successful answer.

## What changes in a tab

- The app root starts the single existing two-minute config check, including on public routes. On a qualifying update, Reload moves from the footer to a persistent notice beside the kill switch banner or above the page outside the console layout. The root live region stays mounted across navigation. Wrapping text and controls use normal flow. No dialog, focus move, dismissal or timer reload.
- Shared arming resets synchronously when the mark arrives. Direct arm calls and a pending arm confirmation are refused. Each ladder explains why. The existing final check after the order lock prevents a waiting one-click send. An order already sent stays in flight. A person can still confirm an open order, cancel, flatten, use the kill switch or change a stop or target. The ladder’s prices and rows are unchanged.
- The warning and refusal stay in memory until a real reload, including after a later unmarked answer, failed check, rollback or cancelled reload. Reload uses the same native reload as the footer, retaining the editor’s unload guard. A newly loaded tab starts disarmed and evaluates its own page and served release.

## Evidence

All **30 new cases** were run red first. The initial watcher run had 7 failures and 8 passing controls. The ladder cases failed 10/10, including an unconfirmed send after waiting for a lock. The trading cases failed 3/3 and the notice cases 4/4. The metadata tests first failed 5/5. A sixth case reproduced the first fixed number advancing on a forced repeat of the marked bundle. It now stays fixed. **No existing arming test, assertion or count was changed.**

| File | New cases | Passed |
| --- | ---: | ---: |
| `scripts/release-metadata.test.mjs` | 6 | 6 |
| `release-watch.service.spec.ts` | 7 | 15 |
| `runtime-config.spec.ts` | 0 | 8 |
| `important-release-banner.component.spec.ts` | 4 | 4 |
| `ladder-arming.service.spec.ts` | 0 | 4 |
| `ladder-panel.component.spec.ts` | 0 | 27 |
| `ladder-live-edit.component.spec.ts` | 10 | 177 |
| `chart-trading.component.spec.ts` | 3 | 15 |
| **Total** | **30** | **256** |

Node tested the pure metadata function and inspected option forwarding in source. Bash parsed the three scripts without executing them. The ordinary and component Vitest runners ran one file at a time with mocked config reads and order services. Navigation between public pages and the shell produced a single visible notice and no repeat live-region mutation. The reload test used the real editor guard and a simulated native unload. The ladder tests covered the existing safety switch both ways, a second panel, confirmation during a mark, an order awaiting a lock and a pair already in flight. App and spec type checks, scoped two-pass formatting, ESLint and Git whitespace checks passed.

## Risks and integration checks

Only tabs that have already loaded this reader can react. A tab running older JavaScript still needs a manual reload. A rollback restores the selected release’s own metadata. If that predates the fix, mark the release that restores the fix. Continue to use the existing deployment safeguards for repeated or out-of-order publishes.

No release entry point, build, browser, full suite or deployment ran. The operator’s machine rules leave real scrolling, clipping, screen-reader speech and dialog stacking unmeasured. In a mocked console, check 390 px and desktop in both themes with a long sentence, the kill switch banner and a dialog open. Tab through the dialog and order controls. Verify a single announcement, no focus theft and no overlap. Decline the dirty editor’s reload prompt, check that one-click is still refused, then save and reload. Check an unmarked update separately for the original footer button.
