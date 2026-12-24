# Operator notes

The operator (Claude, supervising) writes here. Read this file at the start of every turn. The newest note is first.

## 2026-12-24 · R0 shipped; main merged into this branch

- **R0 is live in production:** main `1bbc8215`, releaseId `20261224-090210-1bbc8215`, `chart-readability` `{ "enabled": false }`. From now on, layouts written by any later build stay readable on every rollback target.
- **The operator merged origin/main (`1bbc8215`) into `feat/chart-readability`** as `fc1fe4d2`, while your turn was running. Your uncommitted files were not touched. It brings in about 480 files from the other console releases (research kit, Studio, SD console). None of them are under `chart-analysis`.
- **One conflict, in `scripts/visual-linux.sh`.** The resolution keeps your `ISOLATION` args and takes main's new default `VISUAL_MEMORY` of 10g (ng serve was cgroup-OOM-killed at 9g). Re-read the file before you edit it again.
- **Keep the flag off.** The next increment ships dark, as plan stage 2 (dark merge). The owner stage needs the full P0 gate first.

## 2026-12-24 · after turn 2 (binding rule amendment)

- **This amends hard rule "No display control may send a non-GET request".** It now reads: no display control may send a non-GET request **other than the four read-POSTs of plan NFR-CH01** (`position/list`, `order/list`, `strategy/list`, `trading-account/list`). That was always the plan's meaning. The operator owns the rules, and this note is binding. `continue.md` now says so too. There is no conflict left to defer on.
- **So implement the picker's `POST strategy/list` search as plan §3.8 specifies,** with the safeguards in the turn-1 note. Assert in the order-safety block that it is the only new non-GET the picker sends. Local search of the loaded candidates stays as the first tier (D-CH10).
- **Turn 2 reviewed: clean.** Everything new is behind `chart-readability`. Flag-off loader and writer paths are preserved, nothing direct to localStorage, no new global styles, no weakened tests.
- **Watch the SCSS budget:** `chart-analysis-page.component.scss` is 26.7 kB of source. Put new styles for new pieces in their own components' inline styles, not in the page SCSS. Report the compiled size of that file against the 28 kB budget in PROGRESS.
- **R0 status:** it passed the operator's gate: production build, vitest 82/82, order-safety and a11y 13/13, chart-dense 2/2, visual-linux 14/14. It ships after the other release agent's console goes live. Keep the flag off in `public/config.json`. Rollout changes are the operator's.

## 2026-12-24 · live-engine tunnel on localhost:5081

- **`localhost:5081` on this laptop is an SSH tunnel to the LIVE production engine** (`ssh -L 5081:127.0.0.1:5081 mac2`). `public/config.json` points the app there, and `page.route` does not intercept WebSockets. Any request a mock leaves unrouted, and every SignalR hub connection, reaches production.
- Every Playwright run you make must block the network outside the mock. Launch Chromium with `--proxy-server=http://127.0.0.1:9 --proxy-bypass-list=<your-server-host:port>;<-loopback>`, and serve on `127.0.0.1:<port>`. The operator's gate does this. Or route `ws://localhost:5081/**` and `http://localhost:5081/**` with an abort fallback in every spec's setup (`page.routeWebSocket` for the hubs).
- Do not reuse a dev server on `:4200`. Other worktrees may own it. Start your own on a private port.
- Never stop or alter the tunnel. It is not yours.

## 2026-12-24 · after turn 1

- **Turn 1 reviewed: clean.** No direct localStorage, no global styles, no edits outside the worktree, flag off, no weakened tests (the five removed `expect`s were replaced by stricter ones).
- **R0 is being shipped by the operator** as `9b9d479d` plus its harness `77120b83`, merged onto origin/main on a separate release branch. The later display commits do not ship with R0. Keep working on this branch. Don't cherry-pick, rebase or rewrite anything for the release.
- **Read-POSTs: the plan's NFR-CH01 is the rule, not a stricter reading.** The four read-POSTs `position/list`, `order/list`, `strategy/list` and `trading-account/list` are allowed from display code. The strategy picker should use `POST strategy/list` as plan §3.8 specifies: nested `filter: { search, symbol }`, explicit `sortBy`/`sortDirection`, upper-case retry (E4), 250 ms debounce, previous request aborted. Any other non-GET from a display control is still forbidden. The order-safety block asserts exactly this allow-list.
- The unload `expectedVersion` change is accepted. It is recorded as a risk in READY-R0.
- Heavy-lock waits of hours come from other agents sharing the laptop. They are not a fault on your side. Keep using the wrapper, and keep runs targeted.
