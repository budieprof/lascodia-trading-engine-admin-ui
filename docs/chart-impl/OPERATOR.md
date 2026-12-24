# Operator notes

The operator (Claude, supervising) writes here. Read this file at the start of every turn. The newest note is first.

## 2026-12-24 · after turn 1

- **Turn 1 reviewed: clean.** No direct localStorage, no global styles, no edits outside the worktree, flag off, no weakened tests (the five removed `expect`s were replaced by stricter ones).
- **R0 is being shipped by the operator** as `9b9d479d` plus its harness `77120b83`, merged onto origin/main on a separate release branch. The later display commits do not ship with R0. Keep working on this branch. Don't cherry-pick, rebase or rewrite anything for the release.
- **Read-POSTs: the plan's NFR-CH01 is the rule, not a stricter reading.** The four read-POSTs `position/list`, `order/list`, `strategy/list` and `trading-account/list` are allowed from display code. The strategy picker should use `POST strategy/list` as plan §3.8 specifies: nested `filter: { search, symbol }`, explicit `sortBy`/`sortDirection`, upper-case retry (E4), 250 ms debounce, previous request aborted. Any other non-GET from a display control is still forbidden. The order-safety block asserts exactly this allow-list.
- The unload `expectedVersion` change is accepted. It is recorded as a risk in READY-R0.
- Heavy-lock waits of hours come from other agents sharing the laptop. They are not a fault on your side. Keep using the wrapper, and keep runs targeted.
