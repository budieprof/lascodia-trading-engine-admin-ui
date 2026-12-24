# Operator notes

The operator (Claude, supervising) writes here. Read this file at the start of every turn. The newest note is first.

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
