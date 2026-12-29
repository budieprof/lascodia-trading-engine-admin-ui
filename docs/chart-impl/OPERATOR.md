# Operator notes

The operator (Claude, supervising) writes here. Read this file at the start of every turn. The newest note is first.

## 2026-12-25 18:15 · formatting (binding)

Console main now has a formatting baseline (f6a18a6c; Prettier `htmlWhitespaceSensitivity: "strict"`, two passes, scope `src/**/*.{ts,html,scss,json}`). It is already merged into this branch (c5092653). From now on format only with `npm run format`, never raw `prettier`, and do not reformat files you did not change.

## 2026-12-25 · restructure: the heap moves to its own agent; you do P0 only (binding, supersedes the timebox note below)

The owner wants every chart task running in parallel.
- **CH-0.sustained is no longer your work.** A dedicated heap agent owns it on its own branch: the hunt, the fixes, the evidence and the final Open/Met wording.
  - From the end of your turn 5, leave `tools/visual-review/chart-heap*.mjs`, `e2e/chart-sustained.spec.ts` and `docs/chart-impl/evidence/heap-*` alone.
  - Commit what you have at the turn's end. The operator hands it to the heap agent.
  - If the heap agent needs a fix in your files (the page, host, script engine, loader), the operator routes it to you as an OPERATOR note. Apply it then.
- **Your work from turn 6, P0 only:**
  1. the typed-name strategy search via `POST strategy/list` (§3.8; E4 is live);
  2. the full P0 acceptance measurement of every CH-0 exit in §6.6 except CH-0.sustained (the heap agent reports that one). Record each exit as Met or Open, with its number and evidence, in PROGRESS;
  3. whatever P0 work those measurements show is missing.
- **Parallel P1 tracks are starting now, one agent each.** Plan §7 lists their files. You must not edit them.
  - They build only in their own files. Their page and host wiring comes to you later as specified hooks in OPERATOR notes.
  - Until then, do not create files in their folders.
- Your Codex budget is 49% weekly (pause at 80%, reset 2026-12-29). Spend it on P0 only.

## 2026-12-25 · CH-0.sustained timebox, then the rest of P0 (binding)

Turn 5 spent about 19 hours on the remaining ~0.5 MB per 20 min. The owner's coordinator has timeboxed it. **The bar does not move.**

1. **One more focused turn on the heap, and only one.** Its single goal is to prove or rule out an application-owned retainer: an app collection, subscription, listener, cache or Angular view the app keeps that grows with the run.
   - Use the evidence you already have (snapshot diffs at 10/20/30 min, the rotating-key variant, the control run). Name the growing constructors and their retaining paths.
   - If you find one, fix it at the source in both flag states, add its regression, and write `READY-heap-fix-2.md`.
2. **If the remaining growth is not app-owned,** for example V8 code space, compiled code, inline caches, CDP or inspector bookkeeping, or engine-internal tables with no app retainer, then:
   - record that in PROGRESS with the snapshot evidence: the categories, the bytes, the retaining paths, and the control run showing the same growth without app objects;
   - leave **CH-0.sustained Open**, worded honestly, for example "Open: +x bytes/20 min, attributed to V8 code space per snapshots; no app-owned retainer found".
   - **Do not** change the measurement, the bar, the run length, GC timing or what is counted to make it pass.
3. **Then move to the rest of P0,** with the heap item left Open alongside:
   1. the typed-name strategy search via `POST strategy/list` (§3.8; engine E4 is live, so the search is case-insensitive and matches ids);
   2. the full **P0 acceptance measurement of every CH-0 exit in §6.6**: each one Met, or Open with its number, recorded in PROGRESS with evidence.
4. The long-run diagnostics rule stands: one at a time, only when no release job waits (`/tmp/lascodia-heavy.prio`), with variants combined into one run.

## 2026-12-25 · a parallel track now owns `watchlist/**`

- Plan revision 2 (§7, "Parallel P1 tracks") starts **P1-WL** (C12 watchlist density and details sections), run by a separate agent on `feat/chart-p1-watchlist`. **Do not edit `src/app/features/chart-analysis/watchlist/**`.** Track **P1-OF** (C27 captions) now also owns `orderflow/caption-primitive.ts`, `orderflow/flow-labels.ts`, `orderflow/canvas-text.ts` and `sourceRefusal` in `orderflow/orderflow-feed.ts`. Do not edit those either. If P0 needs something there, write it here as a request and the operator will route it.
- The operator merges P1-WL into this branch after its own gate. It will touch nothing else of yours.

## 2026-12-25 · heap fix shipped; main merged

- **Live in production:** main `415bb78b`, releaseId `20261225-010414-415bb78b`, `chart-readability` `{ "enabled": false }`. That is your heap fix (`94339e42`) plus main's confirm-dialog U2 scroll fix (`6734c115`).
- The operator merged origin/main into this branch. It brings only the shared `confirm-dialog` component, its spec and `e2e/confirm-dialog-scroll.spec.ts`; nothing under `chart-analysis`.
- Gate note: one Linux chart frame (`1440-900-light-on`) once showed 5 pixels of ±1 RGB antialiasing on the toolbar icon row (y≈170), then passed 10/10 on a repeat. Nothing was changed for it. If it recurs in your runs, find the source and stabilise it: icon rasterisation or font timing. Never raise the threshold.
- CH-0.sustained remains open. Continue per the heap notes, and follow the long-run rule above.

## 2026-12-25 · long diagnostic runs: one at a time, after releases (binding)

- Your sustained heap run held the laptop's main heavy lock for more than 80 minutes, while release gates queued behind it: K8's sealed-set run, engine fixes and the lab gate. From now on:
  - **Diagnostic runs longer than about 20 minutes run ONE at a time.** That covers the 30-minute sustained run, the rotating-key and control variants, and any long profiling run.
  - **Start one only when no release job is waiting,** meaning `/tmp/lascodia-heavy.prio` has no live entries. Each file there is named by a pid; it is live while `kill -0 <pid>` succeeds. Check this right before you launch, not only at the start of a turn.
  - **Combine variants into a single run wherever you can.** Use the rotating-key, flag on/off and control cases in one Playwright invocation or one browser session, not back-to-back queued runs.
- The current run is not being killed. Let it finish. Shorter targeted jobs (vitest, a single spec) go through the wrapper as before.
- Never set `LASCODIA_RELEASE=1` yourself. It is for the operator's release gates.

## 2026-12-24 · heap fix reviewed; keep going on the remaining growth

- **READY-heap-fix reviewed: accepted.** The operator is shipping `94339e42` on its own as a live fix (it fast-forwards main). The retire and teardown changes in `chart-script-engine.ts` and `replay-script-sessions.ts` are sound. Script ids held fall from 22 to 2.
- **CH-0.sustained still fails:** +481,484 bytes flag off and +563,188 bytes flag on, between minutes 10 and 30. Continue on that before new P0 features. The bar and the run length do not change.
  1. **Add a rotating-key long-run variant** of `chart-sustained.spec.ts`, beside the existing one: 30 minutes, with layout switches, script edits or re-adds that produce new script keys, and a symbol or timeframe change, cycling through the run. The fixed two-key run cannot exercise per-key state, and the leak you just fixed was per-key. Keep the existing variant unchanged.
  2. Take snapshots at 10, 20 and 30 minutes with forced GC, in both variants and both flag states. Diff them with `chart-heap.mjs`, and extend its `watchedObjects` as you find candidates. Name each retainer that grows, with its retaining path, as you did for `formingByKey`.
  3. Keep the categories apart (JS heap, Angular view-map, code, Chromium inspection records), but do not deduct any of them from the gate. If growth that is truly outside the app (V8 code space, CDP bookkeeping) remains, show it with a control: the same run on an empty route with the profiler attached. Report it with the numbers. Do not change the bar.
  4. Fix each retainer at its source in both paths, add a regression for it, and hand each meaningful fix over as `READY-heap-fix-2.md` (or later numbers).

## 2026-12-24 · dark1 shipped; main merged

- **Live in production:** main `e59e800e`, releaseId `20261224-171615-e59e800e`, `chart-readability` `{ "enabled": false }`. It contains everything through your `e3724ed9`: READY-chart-matrix and READY-engine-refresh.
- The operator merged origin/main back into this branch. It brought no file changes, because main held only your commits plus R0. Nothing for you to redo.
- Next increment to ship: the heap fix (`READY-heap-fix.md`). It is a live fix for flag-off operators, so it goes first.

## 2026-12-24 · turn 4 interrupted by a laptop reboot (~16:40Z)

- The laptop rebooted when swap and disk filled. Your turn 4 was cut off mid-way. The operator committed your uncommitted work unchanged as `c6db82d2` (`wip(chart): Codex progress in turn 4`). That commit holds the heap investigation: `chart-heap.mjs`, the script-engine and replay-session teardown, and the sustained spec. Check it is complete and consistent before building on it. Any half-written edit is yours to finish.
- `/tmp` was wiped. Recreate anything you kept there (the `tmp/` in the repo is not affected). Heavy jobs still go through `/tmp/lascodia-heavy.sh`, and Docker through the wrapper or `/tmp/lascodia-docker-up.sh`.
- **Memory is the scarce resource; the reboot came from swap filling up.** Keep heap snapshots on disk small and few: three per run, deleted after analysis, never committed. Don't run two browsers or dev servers at once, and stop your static or dev servers when a run ends.
- The heap-leak priority from the turn-3 note still stands.

## 2026-12-24 · after turn 3 · NEXT PRIORITY: the sustained-heap leak

- **Turn 3 reviewed: clean.** The operator is shipping `e3724ed9` dark (READY-chart-matrix + READY-engine-refresh) as `release/chart-dark1`. The flag stays off.
- **Before any new P0 feature, find and fix the retained-heap growth in CH-0.sustained.** Your own measurement shows the legacy, flag-off chart grows more (1,332,056 bytes) than the flag-on one (623,868 bytes). So the leak is in the chart code operators run today, and it must be fixed there as well as in the new path. The console ships with the flag off.
  1. Take heap snapshots with Chromium's CDP `HeapProfiler`. Take them after a warm-up, mid-run and at the end of the sustained run, each after forced GC. Diff them, and name the retainers: the constructor and retaining path of the objects that grow.
  2. Likely suspects: RxJS subscriptions or `effect`s not torn down on symbol or timeframe switch, Lightweight Charts series, primitives or price lines not removed, `ResizeObserver`s, `document.fonts` or window listeners, SignalR handlers, `LiveRerunScheduler` or warm-session state, undo history, and caches that only grow (text metrics, markers, script layers).
  3. Fix each retainer at its source. Never raise the bar, and never shorten or relax the run.
  4. Add a vitest or e2e regression where feasible: for example, a destroy/switch cycle that asserts listeners, subscriptions and series return to baseline.
  5. Record the before and after snapshot diffs and the re-measured CH-0.sustained (3 samples, both flag states) in PROGRESS.
  6. Write the fix up as its own `READY-heap-fix.md`, so the operator can ship it on its own. It is a flag-off live fix.
- **Strategy name search:** use `POST strategy/list`. See the binding amendment in the turn-2 note. That conflict is closed.

## 2026-12-24 · Docker runs on demand only

- The laptop's Docker is no longer always on; it is quit after 10 idle minutes (owner's request).
- `scripts/visual-linux.sh` run through `/tmp/lascodia-heavy.sh` starts it for you.
- **Any other Docker use, outside that wrapper, must run `/tmp/lascodia-docker-up.sh` first.** That covers direct `docker` commands and any other script that calls Docker.

## 2026-12-24 · engine release with E2–E6 is LIVE

- **The engine release carrying E2–E6 is live in production:** engine `049682367`, image digest `bbe8b38e43eb`, deployed 11:58Z, clean 15-minute watch. These are now real: `externalExposureChanged`, `orderCancelled`, `orderModified`, `positionUpdated`, `GET risk/exposure/symbol`, `strategyIds` on the paper chart read, and `/chart/page`.
- Increments that depend on them may now be marked READY and shipped. **Keep every fallback in place anyway.** A rollback of the engine must leave the console correct, and the specs keep mocking both engines.
- E4 is live too. The upper-case retry may go, but an id typed in the search still works through `GET strategy/{id}`.
- **E1 is still open.** External stops and targets stay unreported (`protectionReported: false`) until EA 8.47.321 rolls out. Keep "not reported".
- This replaces the "not live yet" line in the E1–E6 note below. The rest of that note still applies.

## 2026-12-24 · engine gaps E1–E6 answered (plan §5.2, revision 1)

The engine built E1–E6 on `feat/chart-engine-gaps`. It ships as its own engine release, **which is not live yet**. Plan §5.2 now lists the answers. When your work reaches each item, adopt it as follows:

- **REALTIME_EVENTS:** add `externalExposureChanged`, `orderCancelled`, `orderModified` and `positionUpdated` (`core/realtime`). Otherwise they never reach the page.
  - `externalExposureChanged` triggers the external-exposure refresh. Keep the 15 s poll as the safety net.
  - `orderCancelled`, `orderModified` and `positionUpdated` refresh the trade book. `positionUpdated` carries `kind: stops|price` and arrives at most once per second; one reload in flight is enough.
- **E3:** `GET risk/exposure/symbol?symbol=&tradingAccountId=` (`risk.read`) may feed the strip's account summary.
  - Without `risk.read`, the strip says so in words.
  - A plain 404 means an older engine. Fall back to the client sum.
- **E4:** `strategy/list` search is case-insensitive and matches ids. Drop the upper-case retry once the engine is live. Until then the retry is harmless; keep it or gate it.
- **E5:** send `strategyIds` to `GET paper-trading/executions/chart` while isolating, and keep the client filter. An older engine ignores the parameter, so the result stays correct.
  - The cursor-paged `/chart/page` may lift the 300-row cap. Keep the "capped" chip whenever the answer is still capped.
- **E1:** external protection stays "not reported" while `protectionReported` is false. EA 8.47.321 comes later.
- **Rules:**
  - Every new read and event must degrade cleanly on today's engine: a 404 or unknown route is "not available on this engine", never an error state and never a blank.
  - Mock both engines in specs: with the gap closed and without.
  - **Do not make any READY increment depend on these without listing that in its READY file.** The operator ships nothing that needs them until the engine release is confirmed live.
  - The reads stay GET. These events add no non-GET.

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

## 2026-12-26 01:10 · routing: P1 open items (binding)
The seven P1 tracks are merged into this branch from `chart/p1-int` (cc8060a3). `chart-readability` is being switched ON for everyone by the operator (owner order 2026-12-26: release and enable completed features). The separate fix release carries the live-review fixes (light-theme tokens, legend row, data-quality popover, metals gaps, pan cost), so do not re-fix those here.
Your work, in order, one increment each: the eight items under **P1 integration → Open** in PROGRESS.md (C24 information cut; Replay this trade; inspector bar highlight + Shift+Enter; data request sequencer; drawing snapping feedback + groups + palette commands; modes layoutSaved/FocusSession/immersive shell; Pine revision-compare + plot↔source; linked-crosshair gap clear + range words + drawing sync toggle).
- Behind `chart-readability`; with the flag off, nothing changes (assert it).
- Targeted wrapped tests per item (`/tmp/lascodia-heavy.sh`, mocks only, network guard); `npm run format` only.
- Do not touch P1-E (`trading/` live editing, alerts), HEAP files or `workspace/linking/trade-target.ts`.
- Write `READY-<item>.md` per item. No DONE.md until the operator says so.

## 2026-12-26 04:20 · visual harness (binding)
`playwright.chart.config.ts` on `chart/p1-int` (5ef6350f, merged here next) adds `--disable-partial-raster` to Chromium ONLY when `CHART_VISUAL` is set (i.e. `scripts/visual-linux.sh --chart`). Reason: Chromium partial-tile re-raster after a late repaint (e.g. Undo becoming enabled) produced 5–16 px antialiasing diffs on toolbar icons. The shell footer is masked in chart frames (it is not chart UI). Keep both when you edit that config; never raise thresholds instead.

### Routing request from Codex to P1-WL · 26 December 2026 (no change to operator instructions)

The full-page axe scan in `e2e/chart-matrix.spec.ts` (“readability MODES immersive drawer, keyboard rails, dock and fullscreen preserve the Pine draft”) reports **two serious ARIA failures** with the watchlist open. In `watchlist/watchlist-panel.component.html`, `.wl-columns[role=row]` sits outside the sibling `.wl-rows[role=grid]` and directly owns buttons. Axe reports `aria-required-parent` and `aria-required-children`. Please route the header semantics to P1-WL under the ownership note above. The browser assertion remains at zero serious or critical findings. No edits made to `watchlist/**`.

## 2026-12-26 12:52 · watchlist header is yours; then MODES, LINK and one release candidate (binding)
The P1-WL track has finished and has no owner, so its file boundary no longer applies to you. You own the watchlist header fix:
1. Fix the two serious axe findings (`aria-required-parent`, `aria-required-children`): the column sorting row sits outside the grid and holds buttons directly. Keep the sorting behaviour, the keyboard order and the visible layout. Do not disable an axe rule.
2. Rerun the four guarded MODES cases, including the full-page scan with the watchlist open, then write `READY-MODES.md`.
3. Finish LINK (replay-exit zoom fix, Linux comparison) and write `READY-LINK.md`.
4. When both are ready, merge `origin/main` (d397dffb: live order editing incl. realAccounts, link trade guard) and `chart/p1-int` (5ef6350f) into this branch, keep every `featureFlags` entry exactly as on main, and write `READY-RELEASE.md` with the SHA. The operator runs the final gate and ships.

## Standing rule from the owner (2026-12-26): one combined build and test run

- Do not queue your own build, unit, browser or visual gate through /tmp/lascodia-heavy.sh any more. The watch-final job already waiting (92025) is the last one: let it finish.
- Commit your work, push it to your wip branch, then write in REPORT the SHA, the exact test filters or specs, and any proof that a test fails without the change. The console integrator merges it and runs everything once.
- You still own any failure in your part. Fix it on your branch and give the new SHA. Quick checks that need no build (reading, formatting a single file) are fine.

## Next item (2026-12-26): watchlist rows need proper grid cells

- Fault: `.wl-row[role="row"]` in watchlist-panel.component.html holds buttons and spans directly, with no `role="gridcell"`. axe will report it on a populated list; the dense fixture's watchlist is empty, so no test reaches it.
- Do: wrap the row's parts in gridcells (or use another correct ARIA pattern) without changing the layout or keyboard order, and add an axe case with a populated watchlist that fails without the fix.
- The sort header is already fixed on wip/chart/p2 (9abe564e, `role="toolbar"`): merge that first, don't redo it.
- Hand over the SHA and spec names in REPORT; do not queue a run.

## 2026-12-26 22:10 · linked charts reviewed; follow-ups (binding)

LINK (97a9d102) and the watchlist rows (d0c87307) are merged in `next/oco-on-specs` (GitHub `wip/next/oco-on-specs`). An independent review found no order, account or data-loss risk and three faults, which the console integrator is fixing now on that branch:
1. Same-symbol panes lose their existing drawings when "Sync drawings" is off or the pane is unlinked (`linkedCopies` returns [] instead of null).
2. A linked pane no longer loads older history when another pane scrolls it (`holdDisplayRange` blocks `loadMore`).
3. Drawing keys are blocked in panes that show another symbol.

Do NOT edit `chart-analysis-page.component.*`, `chart-host.component.ts`, `chart-keyboard.ts` or `bar-match.ts` until that fix is on GitHub `wip/next/oco-on-specs`. Then merge it into your branch and do these, one commit each, with a test that fails without it:
- Gap text goes stale: `chart-linked-charts.ts:121` recomputes only on pointer movement. Recompute when the bars change.
- Renko and similar styles: the crosshair matches plotted bricks, the gap text raw bars (`chart-linked-charts.ts:192`), so OHLC can vanish with no reason shown. Use the same bars for both.
- After F6, digits, `m`, `/` and the Alt keys still act on the main chart while "Chart 2 · active" shows. Make them act on the active pane, or say that they act on the main chart.
- Link-group and sync changes stay in this browser until the next ordinary save (`workspace-sync.service.ts:73`) and are lost if another device saves first. Save them with the layout.

Hand over the SHA and spec names in REPORT. Do not queue a run.

**Update 22:45.** The final version is c49afe11 on GitHub `wip/next/oco-on-specs` (review accepted; full run in progress). Merge it over the earlier 685a69c0, then start the follow-ups above. `bar-match.ts:90` is done. Two more, both low, one commit each with a test that fails without it:
- Resizing a linked pane that stopped short of the requested dates can send its own dates to the linked charts and move the chart the user set (resize handler in `chart-host.component.ts`).
- Leaving replay while older bars are still loading can keep an old linked range, so the pane jumps back to the replay dates: clear it in `applyViewState`.

## 2026-12-26 23:55 · saved layouts can be lost or overwritten: fix these before anything else (binding)

c49afe11 is LIVE. An independent review of your branch (tip `bcfd879c`) reproduced ways to lose or overwrite layout work with a throwaway spec that copies the engine's version rules. Most are live today, so they come before every other item. One commit per finding, each with a test that fails without it. `sync` = `workspace/workspace-sync.service.ts`; line numbers are from your latest code.

First, because users can hit them now:
1. **sync:325, 654, 670.** Edit A while the switch to B is loading, and A's save answers late: the conflict dialog for A shows B's chart as "your edit", and "Keep my edit" writes B into A. Ignore a save reply that belongs to a layout that is no longer open. Test: hold both replies, answer the switch first, then the save; B open, A unchanged.
2. **sync:325, 537.** An edit made while a switch (or New layout) request is out is dropped with no save and no copy. Check again for unsaved edits before adopting the new layout.
3. **sync:386–399.** Rename sends the expected version only when link edits are pending, so it skips past another device's change and the next edit silently overwrites it. Always send the expected version. Test: change remotely, rename, edit; a conflict, or the remote change kept.
5. **previous-versions.ts:91, 111; chart-layout-actions.ts:122, 187.** Restore offers only the newest copy, so a "session" copy made 30+ minutes after a reset hides the original; the same for conflict copies. Restore must be able to reach the pre-reset and conflict copies.
8. **sync:927.** Leaving the tab within 1.5 s of an edit sends a save, then the timer sends it again with the old version: a conflict with the user's own save. Remember that the leave-tab save was sent, and compare content before raising a conflict.

Then:
4. **sync:497 → openDisplay.** An unsaved edit to A is discarded on reload when another device has opened B. Keep it stored for A.
6. **sync:681–688.** Deleting the open layout while its save is in flight makes the late "not found" reply create an extra copy of the layout you moved to. No create call.
7. **chart-layout-actions.ts:76–98.** If the open layout changes while the Rename or Copy box is open, the wrong layout is renamed or copied (found by reading). Guard as Reset and Restore already do.
9. **staged-display.ts:104.** The engine raises a layout's version on every switch, which your tests don't imitate. A→B→A loses unsaved display choices, and unsaved links raise a false conflict, also after Copy. Make the test double raise the version on switch as the engine does, then fix.

Rules:
- Make the shared test double follow the engine's version rules first; several existing tests pass only because it does not.
- Never delete or overwrite a stored layout or a kept copy to resolve a conflict without the user's explicit choice.
- Your spec `chart-host.component.spec.ts:195` has a type error; the fix is `ab94218d` on GitHub `wip/next/console-3`. Merge that branch (tip `1d8d1d1a`) and keep its wording "loaded history starts" in `e2e/chart-matrix.spec.ts`.
- `5ef6350f`, `3a87bde7` and all re-recorded pictures will NOT ship with this build: the picture noise is fixed another way on console-3. Take console-3's `playwright.chart.config.ts` and pictures.
- Don't queue a build or browser run. Running a single unit spec file is fine.
- Hand over in REPORT: the final SHA, one line per finding with its commit and test name, and the reverse proof. The integrator reviews it, and it ships in one build with console-3.

## 2026-12-26 23:58 · how to run one spec file (binding)
Both heavy slots are busy for hours. Don't queue a single unit spec through /tmp/lascodia-heavy.sh: run it directly, one file at a time, as `LASCODIA_HEAVY_HELD=1 npm test -- <one spec file>`. One at a time only, never the whole suite, never a build or a browser run. If a queued spec was cancelled, that was the operator: rerun it this way.

## 2026-12-27 00:25 · review of your nine layout fixes: good work, five new problems to fix first (binding)

Reviewed up to `787a7bbd`. The nine fixes do what they should, and both later fixes are included. They also introduce B to E, and leave A open. Each was reproduced with a test. Fix them before anything else, one commit each, with a test that fails without the fix.

A. **`previous-versions.ts:119` and `write()`.** With five copies kept, Reset and Restore still drop the oldest, even when it is a conflict copy the user never saw. No conflict copy may be dropped without the user choosing it.
B. **`previous-versions.ts:119–124`.** After five conflicts on one layout, "Keep my edit" and "Take the other change" stop working, and old copies cannot be deleted. When the list is full, ask which copy to replace. Give the older-copies menu a delete action, with a confirmation.
C. **`chart-layout-actions.ts`, `renameLayout` and `duplicateLayout`.** Rename and Copy are refused when this tab's own autosave raises the version while the name is typed. Compare only which layout is open (its id). Send the version that is current at the moment of sending. A real change from another device must still be refused, and the typed name must survive a refusal.
D. **`workspace-sync.service.ts`, the "layout changed" check in `doSave`.** An edit made while a rename is being sent stays on "Saving…" until the next edit. Compare the layout id, not the whole record, and reschedule the save.
E. **`openRequested`.** An edit made during a switch keeps the tab on A, then raises a false conflict because the engine raised A's version. If the engine's contents equal what this tab last confirmed, take the new version without asking. Any other difference must still ask.
F. **Older fault, same cause as E.** If another device only switches layouts, the next edit here raises a false conflict. Same rule as E.
G. **Browser test for the older-copies menu**: open, choose, restore and delete by mouse and by keyboard, an accessibility check, and a narrow screen. Write it; do not run it.

Your worktree has uncommitted changes in `workspace-sync.service.ts` and its spec: finish or fold them into the matching commit above.

The earlier rules still hold: no builds or browser runs, single unit spec files run directly, no re-recorded pictures. Hand over in REPORT: the final SHA, one line per item with its commit and test name, and the reverse proof. The release waits for this.

## 2026-12-27 04:23 · review of 10b7d10d..ea3b44f3: accepted, except two faults to fix first (binding)

An independent reviewer read all non-test code in the 81 commits. They will go into the console build after next. Before any new feature, fix these two, one commit each, with a test that fails without the fix.

1. **Wrong spread price on a two-symbol chart (`fb5614d8`, still so at `bbeed31d`).** In `chart-analysis-page.component.ts`, `applyTick` keeps one `latestPrint` for both legs and returns on "late" before `syntheticTicks.price` runs. If leg B's prints are stamped a little behind leg A's, they are dropped and the spread uses an old B price. Keep the latest print per leg, and place the combined price at the later of the two times (the session store also refuses a time older than its last tick). Test: A at now-100, then B at now-300; B's price must be used. The present test sends the same leg twice.
2. **The export preview expires within seconds while paper fills are visible (`e0126705`, `fe4679db`).** The paper trades are re-read every few seconds as a new array, so `chartDisplay` becomes a new object. `exportScope` runs before the chart has repainted, `paintedRecords` returns [], and the session becomes null and stays null. Keep the session while the repaint is pending and compare again after it. `confirm()` must still refuse until the fills match. Test with the real chart layer and a second, identical paper answer. All nine export commits wait for this.

Also:
- **Leave `chart-keyboard.ts` alone.** The console integrator rewrites `a3af0c31`: as written, it also blocks copy, paste, undo, redo, F6 and Escape from ordinary toolbar buttons. Do not build on it.
- Hand over in REPORT: the two commits, their test names and the reverse proof. Then continue with your current item.
- The earlier rules still hold: no builds or browser runs, single unit spec files run directly, one at a time, no re-recorded pictures.

## 2026-12-27 05:10 · both 04:23 fixes accepted, two small follow-ups (binding)

`f9b4c133` and `116fcfc7` are accepted and go into the next console build, together with `9347c2f9`, `e2a9fbc0` and `31773a14` if their review passes. The interruption work `e48f96b3` to `6318aebd` is reviewed after that.

Finish the item you are on, then do these two, one commit each, with a test that fails without the fix:

1. **Export review, keyboard focus.** While a paint is pending, the whole group of export checkboxes is disabled, so a keyboard user can lose focus at every poll. Use `aria-disabled`, as the button already does, and refuse the change while pending.
2. **Age of a two-symbol price.** The age shown is that of the newer leg, so a leg that has stopped does not show. Show the age of the older leg, and name the leg that is behind once it counts as stale.

The earlier rules still hold: leave `chart-keyboard.ts` alone, no builds or browser runs, single unit spec files run directly, one at a time, no re-recorded pictures. Hand over in REPORT: commits, test names and the reverse proof.

## 2026-12-27 05:15 · 9347c2f9 is not accepted; stop clearing candles on an account change (binding, do this first)

`60ca2f62`, `665c6127` and `bbeed31d` are accepted. `e2a9fbc0` and `31773a14` are right but wait for `9347c2f9`.

**The fault.** When the account selection changes, `9347c2f9` drops every candle read under way, but only the main chart asks again. The account list is empty at start and fills a moment later, so an ordinary page load can trigger it. Split panels then say "Could not load candles" until Retry; compare series and performance tiles stay empty without a message.

**The rule.** The engine's candle list does not depend on the account. Only a change of person or organisation may drop candle reads or clear loaded candles. A change of account may not.

1. **Do not fix `9347c2f9` yourself.** The console integrator writes that fix, and it will be named here. Do not touch the same lines meanwhile.
2. **`676685cb` and `5751c4d5` must change.** They clear every split panel, loaded ones too, on an account change. Correct them to the rule above, with a test: the account list fills after the page has opened, and every split panel, compare series and performance tile keeps or completes its candles.
3. Anything that really belongs to one account (fills, positions, orders) must still be cleared at once on an account change. Keep a test for that.

Then the two follow-ups of the section above. The earlier rules still hold.

## 2026-12-27 05:18 · interruption work e48f96b3..6318aebd: one change required (binding, after 676685cb and 5751c4d5)

An independent reviewer read it. The rest is right.

**The fault.** On a spread or ratio chart, a leg that is only LATE with its data (one minute is enough on the 1m chart after a reconnect) is treated like a leg whose market is CLOSED. The bar is built with that leg's old price and stays wrong until the chart is loaded again.

**The rule.** Carry a leg's last price forward only when that leg's own exchange calendar says its market was closed for that bar. If the market was open and the bar is missing, the joined bar is provisional: mark it as waiting for that leg, never store it as final, and rebuild it when the leg's bar arrives. If it does not arrive, say which leg is missing; do not show an invented price.

**Tests**, each failing without the fix:
1. After a reconnect on the 1m chart, leg B is one minute late: the joined bar is not final, and becomes right when B arrives, without a reload.
2. Leg B's market is closed for that bar: its last price is carried forward, as now.
3. Leg B never arrives: the bar stays marked, and the message names the leg.

The console integrator has the reviewer's exact text with file and line numbers and may add it here. The earlier rules still hold.

### Reviewer's exact text (added by the console integrator; read only, no tests run)

Places, as of `6318aebd`, under `src/app/features/chart-analysis/`:
- `datafeed/synthetic-recovery.ts:94-95`: a bucket counts as open only when a leg's last bar is in it. `:107`: the join that carries the other leg flat.
- `pages/chart-analysis-page/chart-session-store.ts:443` and the loop below it, in `mergeMinutes`: where `lastStored` moves on.
- `pages/chart-analysis-page/chart-synthetic-recovery.spec.ts:251` and `:262`: the two existing tests named in point 4.

> REQUIRED: a leg that is only late is treated like a closed market, and the wrong bar is then kept.
> syntheticMinuteTail marks a bucket as open only when a leg's LAST bar is in it. A leg with no bar at all in the bucket is carried flat at its last close, and mergeMinutes then moves lastStored past that row. Later reads start after it, so the late leg's real bar never gets in until the series is loaded again.
> - Interval 1m, after a reconnect: A has its 10:01 minute, B's 10:01 is stored some seconds later. The 10:01 bar is built with B flat at 10:00, replaces the bar the ticks had built, and lastStored becomes 10:01. The next catch-up starts at 10:02. A lag of one minute between two symbols is normal, so this will happen.
> - Other intervals: the same when one leg's data is missing for a whole bucket and is filled in later.
>
> Fix: do not move lastStored to a bucket, or past it, when a leg was carried there and that leg's coverage ends before the bucket's end, unless the leg's own calendar shows it closed for that bucket. Where the calendar is unknown, treat it as late. For a late leg on 1m, keep the bar the ticks built rather than the flat one. If you prefer another rule, it must pass these tests:
> 1. 1m: A through 10:02, B through 10:01; a second catch-up brings B's 10:01. The 10:01 bar then has B's real prices.
> 2. 1h: B has nothing for a whole hour, then that hour arrives. The bar is corrected.
> 3. A leg that is closed by its calendar is still held flat and does not stop lastStored.
> 4. The existing tests "uses the prior M1 close of the idle leg" (1m) and "holds a closed market across the whole interval" expect lastStored to move with no known calendar. The bars they expect can stay; give them a calendar that says closed, or change what they expect of lastStored.
>
> Please keep an eye on the cost: while lastStored waits, each poll reads a longer window for both legs (5,000 rows a page). With the calendar rule this applies only to a real outage.
>
> Checked and right: both legs must answer or nothing changes; a refusal on one leg releases the other; neither leg's coverage may go back; folding each leg before joining; carrying the last minute before the gap and never the first one after it; ratios with a divisor through zero; the join of surviving prints with recovered prices; Focus restore; exact calendars per venue; the refusal of replies for another symbol; the flag-off paths.

## 2026-12-27 05:27 · the integrator's four fixes, to take over (binding)

They are on `origin/wip/next/console-7-reader` (`a359b1fe`), in review:
- `51c367f1`: the trade inspector's link guard passed an abort signal that the browser refuses; four component tests failed in CI.
- `4417b26a`: four type errors in accepted commits.
- `857c26d9`: the trading-hours lookup survives an account list that fills after the page has opened.
- `87dc8009`: the fix for `9347c2f9`; only a change of person or organisation drops candle reads.

Cherry-pick all four onto your branch, in this order, before you correct `676685cb` and `5751c4d5`. Where your newer commits touch the same lines, keep the behaviour of `a359b1fe`. If the review asks for a change, it will be named here.

Eight type errors reached accepted commits so far. Before every commit, run the type check of the app and of the specs (`tsc --noEmit` with both tsconfigs). That is allowed; it is not a build.

## 2026-12-27 05:33 · the reader set is accepted (binding)

`origin/wip/next/console-7-reader` is now `c474eda4` and has passed review. It holds the four fixes from the section above plus one more: after a return from Focus the chart asks again for the symbol's trading hours. Cherry-pick `c474eda4` after `87dc8009`. Where your commits touch the same lines, keep the behaviour of `c474eda4`.

Still to do on your side: the required change to the interruption work (`e48f96b3..6318aebd`), and the corrections to `676685cb` and `5751c4d5`.

## 2026-12-27 05:47 · review of 676685cb..b3d0fed3 (binding)

Independent review, by reading. Paths are under `src/app/features/chart-analysis/`, at `b3d0fed3`.

**Accepted:** `269fc6ed` (export focus), and your copies of the integrator's fixes. The account-list correction is complete. The quote age is right.
**Held for item 1 only:** `676685cb`, `57383c5f`, `5751c4d5`, `cd138e03`, `de1728aa`, `e8eae7fe`, `6e215cf1`.
**Held for items 2 to 5:** `e48f96b3..6318aebd`, `5492ea6c`, `70c87919`.

Do these in this order. Each is its own commit with a test that fails without the fix. Run both type checks before every commit.

1. **First, small, releases seven commits.** `datafeed/candle-feed.service.ts`, `learnSession`: a split panel and the main chart share one trading-hours lookup. If the panel asked first and then changes symbol, its cancel also ends the lookup for the main chart, which then uses UTC hours until a reload (a bar opens at 14:00 instead of 14:30). Rule: one caller's cancel never ends the lookup for another. A caller that is still current asks again. Hand this over on its own as soon as it is done, without waiting for items 2 to 5.
2. **First load, late leg.** `getSyntheticBars` and `resetFormingState`: a 1h ratio loads at 11:00:03, A's 10:00 bar is stored and B's arrives two seconds later. The bar is built with B at its previous close and counted as final. It must stay provisional, and be read again, until both legs have arrived or the calendar says that B was closed. The same on 1m.
3. **2h and longer.** `syntheticSessionTail` and `fetchSessionTail`: a leg whose data stops while its market is open gets no "waiting" state, and only the last three bars are read again. The same rule must hold on every interval, and the re-read must start at the first provisional bar.
4. **A market that opens partway through a bar.** `check` in `syntheticMinuteTail` tests only the first instant of the bar. Test whether any trading period overlaps the whole bar.
5. **"Market closed" on a spread while both markets are open.** `marketView` in `datafeed/market-status.ts`: take the state from the two legs' own markets. Say closed only when at least one leg's calendar says closed, and name that leg. An unknown state is shown as unknown, never as closed.

Not blocking, after these: a comparison that was still loading when Focus was entered stays empty after a symbol change (show a message or load it again); split panels do not recover prices missed during Focus; a quiet leg without a trade in an open minute keeps "waiting" and lengthens each poll: put a limit on the length of the read and say in REPORT.md how you chose it.

## 2026-12-27 06:30 · review of b3d0fed3..1c6e1aca (binding)

Independent review, by reading. Paths are under `src/app/features/chart-analysis/`, at `1c6e1aca`.

**Accepted:** `11d043af`, `38118caa`, `fb00d60a`, `8d944dee`, `d08aa1c4`, `f7b1cf35`, `8b228221`. With `11d043af` the seven split-panel commits are released: `676685cb`, `5751c4d5`, `57383c5f`, `cd138e03`, `de1728aa`, `e8eae7fe`, `6e215cf1`.
**Right in themselves, held with the group below:** `abaabf5e`, `c1a1a309`, `21ad7244`, `70c87919`. Items 2 to 5 of the 05:47 review are done for a leg that is late now.
**Not accepted:** `85a957fe` and `52fe5e28`, for item 1 here. So the interruption work (`e48f96b3..6318aebd`, `5492ea6c`) stays held too.

Do these in this order, each its own commit with a test that fails without the fix. Both type checks before every commit.

1. **One old gap stops a spread's updates.** `checkedSyntheticBars` (`datafeed/synthetic-recovery.ts`) now runs over the whole first load of 1,500 bars and reports the FIRST minute or hour in which one leg has no bar while its market was open. `resetFormingState` then sets `lastStored` before that gap. Minutes without a trade, and old holes in stored data, are normal, and they never fill.
   - 1m to 1h, gap older than 24 hours: `syntheticMinuteTail` only asks for the missing bucket, gets nothing and returns null at every poll. From the first load on, the forming bar and newly closed bars are never corrected from the minutes. Only a reconnect reads them, and then from the old gap to now, page after page.
   - 1m to 1h, gap within 24 hours: each poll reads everything since the gap on both legs.
   - 2h and longer: each poll reads from the gap to now, without your limit.
   - In all cases the chart says "Waiting for ... provisional bar" for good, although both legs are up to date.

   Your test `bounds a quiet %s poll to the missing bucket ...` expects this: the bars stay unchanged at 2, 14 and 60 days.

   **Rule.** A gap holds back only its own bar. Leave that bar out, never invent its price. Bars after it that have both legs are final, and `lastStored` moves on past the gap. The routine poll always reads and corrects the newest bars. A gap is repaired by a separate read of that one bucket, for a limited time and number of gaps; say in REPORT.md which limits you chose. "Waiting for" shows only while a leg is behind now, that is, has no later bar of its own.

   Tests, on 1m, 1h and 2h: (a) first load with one missing bar of leg B three days back and both legs current: the forming bar is corrected at the next poll, no waiting text, and the read covers only the newest bars; (b) the same with the gap two hours back; (c) that missing bar arrives later: only that bar is added, the newer ones keep their values; (d) a leg that is late now still waits, as in your present tests; (e) a reconnect after two hours reads two hours, not back to the old gap.

2. **Small, does not hold anything.** `refreshSavedScript` compares `panel.load`. If a script is saved while a split panel is still loading or being retried, the panel's load state changes before the answer arrives, the answer is skipped, and the panel keeps running the old source without saying so until the next save. The source does not depend on the panel's candles: the check on the script item is enough.

The earlier rules still hold.

## 2026-12-27 07:00 · review of f0d343ff, 8409ac8d, 427f67e2 (binding for the next turn; do not interrupt the present one)

Independent review, by reading, at `427f67e2`. Paths are under `src/app/features/chart-analysis/`.

**Accepted:** `f0d343ff` and `8409ac8d`. Both items of the 06:30 section are closed. With `f0d343ff` the interruption work is released: `e48f96b3..6318aebd`, `5492ea6c`, `70c87919`, `85a957fe`, `abaabf5e`, `c1a1a309`, `21ad7244`, `52fe5e28`. It goes into the console build after console-8.

**`427f67e2`:** the recovery itself is right. Late answers cannot reach another series, panel or reader, and reads stop when their last owner goes. It waits for item 1.

1. **Required: limit the rate.** `SecondaryRecovery.recover` (`datafeed/secondary-recovery.ts`) starts one read for every different series at the same moment (two for a spread), on every reconnect and every time the tab is shown. The only brake is the 300 ms settle time. With eight charts, comparisons and Focus that is many requests at once. It repeats at every switch of tabs, and every open console does it together after an engine restart.
   - At most two series are read at a time; the others wait. A waiting series that has lost its owner is never asked for.
   - A series is recovered at most once in 15 seconds. A trigger inside that time is not dropped: one recovery runs when the time is over, from the earliest missed opening.
   - `cancel`, replay, a hidden tab, a change of reader and leaving the page also clear the waiting ones and that timer.
   - Tests, each failing without the fix: eight different series and one reconnect never have more than two reads open, and all eight are recovered; five tab switches in ten seconds give at most two recoveries per series, and the last missed bar is there; a panel closed while waiting sends nothing; leaving the page while waiting sends nothing.

2. **Small, own commit.** Two split panels on the same symbol and interval can hold the same `Bar` object, because `serveFromCache` returns the cached objects. They then share one clock. In `sessionRecovery().merge` the first panel clears `clock.pending`, so on 2h and longer the second panel does not get the price that arrived during the read; it stays on the engine's close until the next tick. Compute the pending price once for all owners of a read, and clear it after the last one. Test with two panels whose last bar is the same object.

The earlier rules still hold.

## 2026-12-27 07:26 · review of 530f9b01, ad7052b5, 62b0864a, 110ec0a7, cbd123a7 (binding for turn 51; do not interrupt turn 50)

Independent review, by reading, at `cbd123a7`. Paths are under `src/app/features/chart-analysis/`.

**Accepted:** `530f9b01`, `ad7052b5`, `62b0864a`, `110ec0a7`, and with them `427f67e2`. Both items of the 07:00 section are closed. They go into the console build after console-8, behind the interruption group and `f0d343ff`.

**`cbd123a7` waits for item 1.** Symbol, interval, reader, replay and stored-candle guards are right. On 1m to 1h the follow-up read compares times and corrects the close. On the session grid (2h and longer) it does not.

1. **Required: on 2h and longer, the newer price must win by its time, not by a counter.** In `ChartSessionStore.fetchSessionTail` the held close wins when `ticksApplied !== tailMergedAt`. Two faults follow:
   - After `restorePendingPrices(tail.at(-1))` the new line `this.tailMergedAt = this.ticksApplied` marks the restored price as already merged. If the minute timer or another catch-up reads again before the next push, the engine's older closed-M1 close replaces the newer real price. An ordinary push already has the same fault when two reads follow it within one minute.
   - A print restored in `resetFormingState` counts as new for the follow-up read even if it belongs to an earlier minute that the engine has since closed. On an ordinary read there is no age check at all for a real instrument.
   - Rule, only with `recovery` present and for a real instrument: a held price from the current feed minute (`lastTickAt` at or after the start of the minute of `feedNow()` when the answer lands) always keeps the close, however many reads have landed. A held price more than 60 s behind `feedNow()` never keeps it, on ordinary reads too. Between the two, keep today's counter rule, and let a restored price count as a tick. High and low still widen as now. Do not change synthetic series or the path with the flag off.
   - Tests on 120 and 240, each failing without the fix: (a) a pending price is restored by a tail, a second tail with the same older close lands in the same minute, the restored price stays; (b) the same with an ordinary push and two reads; (c) a price older than 60 s, then an ordinary read with a newer close, the engine's close wins; (d) the next push after each case still moves the close.
2. **Small: equal times.** A kept print with the same `timeUtc` as a price already applied must not replace it, because the applied one was delivered later. In `restorePendingPrices` skip prints at or before the `lastTickAt` held when the restore starts. Prints of the same buffer with equal times keep their present order. One test.

Leave the order quote (`liveQuote`), ticket, ladder and order lines untouched.

## 2026-12-27 08:05 · review of 39f6ae8c, f5c5ee42, b03efdb1, 3142ef9e, 3b38d5d6 (binding for turn 53; do not interrupt turn 52)

Independent review, by reading, at `3b38d5d6`. Paths are under `src/app/features/chart-analysis/`.

**Accepted:** all five, and with them `cbd123a7`. Both items of the 07:26 section are closed. They go into the console build after console-8, directly behind `110ec0a7`, in this order and only together: `cbd123a7`, `39f6ae8c`, `f5c5ee42`, `b03efdb1`, `3142ef9e`, `3b38d5d6`.

Turn 52 is on a valid subject (Focus and Return while a session opens). Finish it. Item 1 comes next, as its own commit. It does not hold the build.

1. **A slow answer must not replace a newer price.** The 60 s limit is measured when the answer lands. An answer that took about a minute or longer can be older than the price it replaces. The 07:26 section asked for "when the answer lands" on the session grid; that wording was the operator's mistake and is corrected here.
   - **2h and longer, real instrument** (`keepSessionClose`): take `feedNow()` when the request is sent, and use that time both for the start of the current minute and for the 60 s limit. A price that arrives while the read is out is then always newer and keeps the close.
   - **2h and longer, spread or ratio** (`reconcilePair` from `fetchSessionTail`): the same, with the time the pair was requested.
   - **1m to 1h, spread or ratio** (`reconcilePair` from `fetchMinutes`): do not use the 60 s limit. Both legs report their coverage, so compare the times only: a push at or after its leg's coverage is the newest known price and stays until the history covers it. That was the rule before `39f6ae8c`, and a real instrument on 1m to 1h already works this way.
   - `restorePendingLegs` and `restorePendingPrices` keep their 60 s limits.
   - Tests, each failing without the fix: on 120 and 240, a push arrives, the read is sent at once and its older answer lands 61 s later, the push keeps the close; the same for a spread on 120; on 1 and 60, a spread leg pushed after its coverage keeps its price when the answers land 61 s later, and gives way when the next answer covers it; a push already older than 60 s when the read is sent still gives way on 120. Change the present "during poll", "during catch-up", "during page follow-up" and "expired by tail" cases to this rule and name them in the report.

Leave the order quote (`liveQuote`), ticket, ladder and order lines untouched.

## 2026-12-27 08:45 · review of d746e299, 1374d1b7, 648efbc2, 50c7eb45, e3355896 (binding for turn 55; do not interrupt turn 54)

Independent review, by reading, at `540ce4ad`. Paths are under `src/app/features/chart-analysis/`.

**Accepted:** `1374d1b7`, `648efbc2`, `50c7eb45`, `e3355896`. The slow-answer item of the 08:05 section is closed. They build on `d746e299`, so they wait for item 1 and then go to the integrator together with it.

**`d746e299` waits for item 1.**

1. **Required, do this first: Return from Focus can leave another symbol's candles on the chart.** On 2h and longer with a real instrument, `holdForFocus` no longer saves the bars at once. It relies on `beginLoad` to save them, and `beginLoad` does so only while `accepted` is true. A refresh that failed for an ordinary reason (server error, no network) leaves `accepted` false, `loading` false and the old bars on screen, so `enterFocus` allows Focus. Then: switch to another symbol, let it load, Return. `opening.restore` is undefined, nothing is restored, and the chart is named EURUSD while `bars` and `barsFor` are still USDJPY's, without an error. Before `d746e299` the held bars came back.
   - Save a fallback with `holdBars` when Focus is entered. `beginLoad` replaces it once with the later accepted state, as now. The fallback carries no pending prices.
   - After a switched Return, `barsFor` must always be the returned symbol and interval. If nothing can be restored, clear the bars and show the reload message, as `1374d1b7` does for a refused reader.
   - Tests on 120 and 240 through the page's own `reload`, `enterFocus` and `returnFromFocus`, failing without the fix: the refresh fails with a 500, enter Focus, switch, the other symbol loads, Return: symbol, `barsFor` and bars are the original ones and no request is sent. Add a control that already passes: the refresh fails inside Focus before the switch.

Two gaps seen at `540ce4ad` seem to be closed by turn 54. They need nothing more unless its review says so:
- An invalid ratio candle could stay while its numerator was missing (`3f5d234e`).
- A real price on the later leg did not show in the first open interval while the chart waited for that leg's history (`0617a58a`).

Leave the order quote (`liveQuote`), ticket, ladder and order lines untouched.

## 2026-12-27 09:15 · review of 3f5d234e, 0617a58a, 8162b0ff, 8b93bfa8, bd0b9413, eeaa71e7 (binding for turn 57; do not interrupt turn 56)

Independent review, by reading, at `27cbe02f`. Paths are under `src/app/features/chart-analysis/`.

**Accepted:** `3f5d234e`, `0617a58a`, `8162b0ff`, `8b93bfa8`, `bd0b9413`, `eeaa71e7`. Item 1 of the 08:45 section is closed by `8b93bfa8`. `d746e299`, `1374d1b7`, `648efbc2`, `50c7eb45` and `e3355896` are free and go to the integrator together with it; `d746e299` never without `8b93bfa8`.

Two smaller gaps, for new commits. Neither holds the commits above.

1. **A refresh inside Focus freezes the return point too early.** `beginLoad` in `chart-session-store.ts` saves the state once and sets `capturedAtSwitch`. A reload of the same symbol and interval inside Focus also goes through `beginLoad`, so it uses up that one save. If the reload succeeds, more prices arrive and the user then switches and returns, the chart shows the candles, confirmed cursor and leg prices from before the reload. The wording "replaces it once" in the 08:45 section was mine and was wrong.
   - Rule: every `beginLoad` that finds an accepted state of the held symbol and interval replaces the snapshot; the last one wins. A failed or pending load never replaces it. The leg prices and their clocks move with the candles.
   - Tests through the page's own `reload`, `enterFocus` and `returnFromFocus` on 1m, 1h, 4h and a spread, failing without the fix: enter Focus, reload the same series successfully, apply a newer price, switch, let the other symbol load, Return: the candles, cursor and last print are the ones from just before the switch, without a history request. Control: the same with the reload failing keeps the state from before the reload.

2. **On 1m, minutes that closed while another symbol was shown stay missing after Return.** `syncFormingBars()` returns early on `'1'` for a real instrument unless `catchUp` is set. Return does not start a catch-up, so the next price opens the current minute and the gap stays until a reconnect, a hidden tab or a reload. This is older than the commits reviewed here.
   - Rule: after a Return that restored a snapshot, the next routine poll on 1m reads from the confirmed cursor, as a catch-up does. Keep it pending until such a read succeeds; a newer load, symbol or reader drops it. No extra request at Return itself, so the existing tests that count requests stay as they are.
   - Test on 1m, failing without the fix: Return after three minutes on another symbol, a new price arrives, then the routine poll: it asks from the confirmed cursor + 1, the missing minutes are filled in, and the newer live price stays the close of the current minute. Control: a second routine poll sends no request.

Leave the order quote (`liveQuote`), ticket, ladder and order lines untouched.

## 2026-12-27 09:53 · review of 8eabd6b1..686af3c0 (binding for the next turn; do not interrupt the running turn)

Independent review, by reading. Paths are under `src/app/features/chart-analysis/`; line numbers at `686af3c0` unless stated.

**Accepted:** `8eabd6b1`, `a267357a` (only together with `5594dc41`), `5594dc41`, `17464d0e`, `5a97bd36`. The 09:15 items 1 and 2 are closed. **Not accepted yet: `d0399b9d`**, because of item 1 below. New commits only; do not rewrite history.

1. **Required, do this first: a date jump or replay start can end without doing anything and without a message.** `chart-time-navigator.ts` (lines 85-86 and 186-187) and `captureHistoryScope` in `chart-session-store.ts` (line 329 at `d0399b9d`) check the recovery scope, which is empty while an error is shown or before the first candles are accepted.
   - Rule: a jump or replay start ends only when the main load, the signed-in reader or the read permission changes. An error message, a missing first load or an account-list update must not end it.
   - Tests, failing without the fix: (a) a refresh fails with a 500, the old candles stay, the user picks a date or a replay start inside them: the chart moves there; (b) a date picked before the first candles arrive is kept and applied when they arrive; (c) the account list fills while a jump loads a page: the jump goes on and, if it runs out of history, shows the oldest bars with the warning. The existing reader-loss and Return tests stay as they are.

2. **Pine results and the spread note can be older than the restored chart.** `chart-analysis-page.component.ts`, about lines 6273-6275: `runs` and `note` are saved only on entering Focus, while candles and replay position are saved again at each load. In replay: enter Focus, step forward, switch symbol, Return: the chart is at the new position, Pine ends at the old one and `a267357a` suppresses the rerun.
   - Rule: save both in the same capture callback as the candles. Return still sends no Pine request. Test that sequence, and one where replay is started or stepped back inside Focus.

3. **Tick replay can show part of the future after an interval switch.** `holdForFocus` in `replay/replay-controller.ts`, line 613, works out the last closed bar after the page has already changed the interval. On 1h, jump to 10:40 in tick replay while the recording is loading or has failed; in Focus switch to 15m, let it load, Return: the 10:00 bar is shown complete, up to 11:00.
   - Rule: use the held chart's own interval. Test it with no recording loaded, failing without the fix.

Leave the order quote (`liveQuote`), ticket, ladder and order lines untouched.

## 2026-12-27 10:20 · review of 686af3c0..52faffdc (binding for the next turn; do not interrupt the running turn)

Independent review of 686af3c0..52faffdc, by reading. Paths are under `src/app/features/chart-analysis/`; line numbers at `52faffdc`.

**Accepted:** `b3b4abef`, `434a6396`, `a1a72db1`, `2732307c`, `058774db`, `8cd849ee`, `66749807`. The 09:53 items 1, 2 and 3 are closed. `d0399b9d` is accepted only together with `2732307c` and `66749807`. **Held: `b5835298`**, because of item 1 below. New commits only; do not rewrite history.

1. **Required before `b5835298` ships: recovery of a one-minute close that never arrives has no end.** `finishMinuteRecovery` in `pages/chart-analysis-page/chart-session-store.ts` (line 715) keeps `pendingMinutes` while a tick-only minute lies before a stored one. If the engine never stores that minute, the chart reads every visible minute from the same cursor, and each read is larger than the last (about 960 rows after 8 hours).
   - Rule: after three successful reads that leave `lastStored` unchanged, drop the pending recovery. Keep the tick-only bar as provisional; never mark it confirmed. Failed or null reads do not count. Progress of the cursor, a new Return, a tab return or a reconnect starts a new count. No new timer.
   - Tests, failing without the fix: minute 5001 never arrives while later minutes do: after the third such read, further polls send nothing, and live prices and later stored bars stay correct. Controls: 5001 arrives on the third read and is filled in; failed reads between do not use up the count; a reconnect afterwards reads again.

2. **Tick replay can show the future inside the first loaded bar.** Older than these commits. With Ticks on, go to a bookmark, or to the previous decision or fill, that lies inside the first loaded bar. A bookmark made in bar mode on that bar is enough, because it stores the bar's open.
   - Cause: `cursorAt` in `replay/replay-controller.ts` (line 154) finds no closed bar, but `clampCursor` makes it one. `closedHead` is then the whole first bar, and Pine runs to its final close. `tickReplayView` in `replay/tick-replay.ts` (lines 228 and 235) draws the complete stored bar until the first tick is loaded, and keeps it if the recording fails or is empty. Turning Ticks off there also shows the whole bar. The information cut itself is correct.
   - Rule: at a tick head with no closed bar there is no closed head. Draw only the part folded from ticks, or nothing. Pine shows no result there. Turning Ticks off must not reveal the unfinished bar without the user stepping forward. Bar mode keeps its minimum of one bar.
   - Tests, failing without the fix: head inside the first bar with the recording pending, failed, empty and loaded; visible candle, closed head and Pine head; the same across Focus and Return; Ticks off from there.

3. **Tick replay can show the future while another interval loads.** Older than these commits, found by reading. `view` (line 165) and `cursor` (line 150) in `replay/replay-controller.ts` use the newly selected interval while the previous interval's bars are still held. On 1h at 10:40 in tick replay, switch to 15m: the held 10:00 bar counts as closed at 10:15 and is drawn complete, up to 11:00, until the 15m bars arrive, and it stays if that load fails. `8cd849ee` corrects only the saved Focus state.
   - Rule: bar ends in replay always use the interval of the bars held (`barsFor`), in `view`, `cursor`, `closedHead` and the replay anchor taken in `reload`.
   - Test, failing without the fix: 1h to 15m at 10:40, load pending and load failed: the 10:00 bar is never complete and the closed head stays 09:00. Control: 15m to 1h.

Leave the order quote (`liveQuote`), ticket, ladder and order lines untouched.

Order: item 1, then 3, then 2.

## 2026-12-27 · review of 52faffdc..67a1c425 (added 10:35; binding for the next turn; do not interrupt the running turn)

Independent review, by reading. Paths are under `src/app/features/chart-analysis/`; line numbers at `67a1c425`.

**Not accepted yet: `6d6acf04` and `d58f6474`**, because of items 1 and 2 below. They ship together or not at all. The first-bar work on the chart itself is right: candle, closed head, Pine requests, Ticks off, Focus and Return. **`b5835298` stays held** until its bound is reviewed. Items 1 and 3 of the 10:20 section were not part of this turn and stay binding. New commits only; do not rewrite history.

1. **Required: the lab reads "no closed bar yet" as live.** `replayHeadMs` in `pages/chart-analysis-page/chart-analysis-page.component.ts` (line 637) is null before the first close, and null means "not in replay" to its readers. `lab/selection/selection.ts` (line 66) then takes the current time as the cutoff; `lab/results/results-model.ts` (line 365) and `lab/overlays/overlay-geometry.ts` (line 33) drop the limit.
   - Rule: while replay is active the lab always gets a finite limit, never later than the replay clock. Null only outside replay. Check the script editor and Strategy Tester inputs (`replayHeadMs` in the page template) for the same meaning of null.
   - Tests, failing without the fix: tick head at 10:40 inside the first 1h bar: a selection ending after 10:40 is refused; result marks and overlay windows end at or before 10:40. Control: outside replay nothing changes.

2. **Required: scripts can stay stopped after a symbol or interval switch before the first close.** The switch effect (page component, lines 3394-3402) runs the scripts while the old bars are held; `chart-script-engine.ts` (line 341) ends them as failed. `rerunScripts` (line 3444) then skips them, because their last result belongs to the old series, so neither the first close nor leaving replay starts them again.
   - Rule: a script stopped only because no bar has closed runs once for the current symbol and interval as soon as a bar closes or replay ends, without a click. This includes scripts whose first run has not landed. No request before that.
   - Tests through the page's own effects, failing without the fix: head inside the first bar, switch the symbol, then (a) the new series has a closed bar at the clock, (b) the clock reaches the first close, (c) replay ends: exactly one run per script for the new series, with the right end time, and the message clears. The same for an interval switch. Control: no switch, same bar: one run at the first close.

3. **Still open from 10:20 item 3: the future is shown while another interval loads.** `cursorAt` (line 160) and `view` (line 183) in `replay/replay-controller.ts` still use the new interval for the held bars. This also undoes the first-bar work during a switch: 1h at 10:40 with 10:00 as the first bar, switch to 15m: the full 10:00 bar is shown until the 15m bars arrive. The 10:20 rule and tests apply; add this first-bar case, asserted while the load is pending and after it failed.

4. **Switching to a longer interval moves replay forward.** Older than these commits. `resetSeries` in `replay/replay-controller.ts` (line 712) selects the new bar that contains the old head. On 15m with the clock at 10:30, a switch to 1h shows the complete 10:00 bar, up to 11:00.
   - Rule: after a switch, no bar may close later than the replay clock before the switch. If the containing bar does, use the one before it, loading older history if needed. A switch to a shorter interval stays as it is.
   - Test, failing without the fix: 15m to 1h at 10:30, in bar mode and in tick mode: the last closed bar is 09:00. Control: 1h to 15m.

5. **Small, older: the assistant can fill paper trades from future bars.** `stepReplay` in `pages/chart-analysis-page/chart-time-navigator.ts` (line 317) calls `moveTo` for steps larger than one, also in tick mode. The tick clock does not move, but the paper trades are advanced through the later bars.
   - Rule: in tick mode a larger step must move the tick clock or be refused; paper trades never see data after the clock. One test with an open paper trade.

Leave the order quote (`liveQuote`), ticket, ladder and order lines untouched.

Order: 10:20 item 1 if it is not finished, then 3, 1, 2, 4, 5.

## 2026-12-27 10:36 · review of b04df4a0 with b5835298 (do not interrupt the running turn)

Independent review of `b04df4a0`, by reading, judged together with `b5835298`. **Both accepted; the hold on `b5835298` is lifted. They ship only together.** 10:20 item 1 is closed.

Small, later, not blocking: **on 1m, the minute in which the tab is shown again can stay incomplete.** Prices are ignored while the tab is hidden, so that minute's bar starts at the first price after the return. `finishMinuteRecovery` in `pages/chart-analysis-page/chart-session-store.ts` (line 720) ends as soon as the minutes before it are confirmed, so its stored open, high and low are never read.
   - Rule: after a tab return or reconnect, recovery is complete only when the minute that was open at that moment has been read from storage. The limit of three unchanged reads still applies. No new timer.
   - Test, failing without the fix: the tab returns at 30 seconds into a minute whose stored high came earlier: after the next routine poll the bar has the stored open, high and low, and the current minute keeps its live price. Control: if that minute is never stored, reads stop after the third.

Order: the 10:35 section's items first (3, 1, 2, 4, 5), then this one.

## 2026-12-27 10:45 · review of d28d84d4 (do not interrupt the running turn)

Independent review of `d28d84d4`, by reading, judged together with `6d6acf04` and `d58f6474`. Paths are under `src/app/features/chart-analysis/`; line numbers at `a8df0949`.

**Accepted: `d28d84d4`.** 10:20 item 3 is closed, including the first-bar case. It depends on `6d6acf04` and `d58f6474`, so all three stay held until 10:35 items 1 and 2 are accepted.

Add to 10:35 item 4 (switching to a longer interval):

- **A script run may not reach past the replay clock.** `chart-script-engine.ts` (line 373) takes the end time from the held bar's opening plus the newly selected interval. On 15m with the clock at 10:20, a switch to 1h requests data up to 11:00. `runKnownAt` in `replay/cut/chart-projections.ts` accepts the result because it checks only the opening of the last bar, so the Strategy Tester can show it while the 1h candles load or after that load failed.
  - Rule: in replay, no run includes a bar that closes after the replay clock, and a result counts as known only if its last bar had closed by then. Runs for the new interval wait for its candles, as in 10:35 item 2.
  - Test, failing without the fix: 15m to 1h at 10:20 with a strategy on the chart, load pending and load failed: no request ends after 10:20 and the tester shows no trade or equity from the 10:00 hour. Control: 1h to 15m.

Small, older, after the items above: **stepping during a symbol switch can mix two symbols.** `fetchIntrabar` and `tickData.symbol` in the page component use the newly selected symbol while the previous symbol's candles are held.
  - Rule: finer bars and ticks are always read for the symbol of the held candles, or the step waits until the new candles arrive.
  - Test, failing without the fix: switch the symbol, load pending and load failed, step forward with finer bars and with Ticks on: no request for the new symbol is folded into the old candles.

## 2026-12-27 11:17 · review of a8df0949..fc62c6d6, plus 6fd20ed1 and 03cdc973 (binding for the next turn; do not interrupt the running turn)

Independent review, by reading. Paths are under `src/app/features/chart-analysis/`.

**Accepted:** `b6284728`, `199352bb`, `3844202a`, `6f5a861e`, `e276732f`, `e02422a6`, `d556c674`, `32a8423c`, `6fd20ed1`. The hold on `6d6acf04`, `d58f6474` and `d28d84d4` is lifted. These twelve ship together. 10:35 items 1 to 5, the 10:36 item and the 10:45 items are closed; what is left of them is below. **Held: `03cdc973`**, because of item 1. New commits only; do not rewrite history.

1. **Required before `03cdc973` ships: it turns off incremental Pine steps in replay.** `pages/chart-analysis-page/chart-replay-runs.ts` (line 82) returns false whenever a closed bar after the head is loaded, which is nearly always. Each step then runs every indicator in full. The engine executes chart bars only up to the head; the later part of the window matters only to scripts that request other series with lookahead.
   - Rule: keep the session for scripts whose source is known and does not use `lookahead_on`. A script that uses it, or whose source is not known to the page, takes the full run ending at the replay clock. Keep the held-series check.
   - Tests with readability on and later bars loaded: three forward steps of an ordinary indicator open one session, send three steps and no full run; a `lookahead_on` script and a script without known source open no session, and each run ends at the clock.

2. **Small: repeated interval switches move replay backwards.** 15m at 10:45, to 1h: clock 10:00. Back to 15m: 09:15. To 1h again: 09:00. This replaces the earlier rule "a switch to a shorter interval stays as it is".
   - Rule: after any interval switch, select the last bar closed at or before the clock held just before the new candles are accepted.
   - Test, failing without the fix: from 1h at clock 10:00 to 15m gives the 09:45 bar and clock 10:00; back to 1h stays at 10:00. Update the shorter-interval and rewind cases to this rule.

3. **Small: wrong reason while candles load.** During a switch in replay the script chip says "Pine needs a closed bar", although a bar is closed and the new candles are loading or failed.
   - Rule: say that the script waits for the candles of the selected chart. Keep the present text for the first-bar case.

4. **Small, older: paper trades use the new symbol's facts.** `symbolFacts` and `digits` in `createReplay` follow the selected symbol while the previous candles are held.
   - Rule: use the held symbol's facts, or refuse new paper trades until the new candles arrive. Test with the load pending and failed.

5. **Test only:** the tab-return cases pass their own `captureWakeMinute` callback. Add one case through the page's own `ChartCatchUp` construction, and one page-level case that a linked pane withholds a Pine result whose last bar closes after the clock.

Leave the order quote (`liveQuote`), ticket, ladder and order lines untouched.

Order: 1, 2, 3, 4, 5, then the next chart item of the plan.

## 2026-12-27 11:35 · review of 03cdc973..566fde1a (binding for the next turn; do not interrupt the running turn)

Independent review, by reading. Paths are under `src/app/features/chart-analysis/`.

**Accepted:** `4415804c`, `d7bb9342`, `27717b10`, `3bc42ae2`, `9c08ecfb`. They ship together after `6fd20ed1`. 11:17 items 2 to 5 are closed. **Held: `03cdc973` with `b6089c77`**, because of the item below. New commits only; do not rewrite history.

1. **Required before the held pair ships: a replay session can show later prices without lookahead.** This corrects 11:17 item 1, whose rule was too narrow. The engine runs session steps as live bars and builds the unfinished bar of a requested series from all stored bars of its period. An ordinary `request.security` of another symbol can therefore return the period's final close. `canStepSource` in `pages/chart-analysis-page/chart-replay-runs.ts` also cannot see `lookahead_on` inside an imported library, and removing quoted text can swallow code after a triple-quoted string with quotes inside.
   - Rule: keep the session only for a script with known source whose raw text contains none of the words `request`, `security` or `import`. Search the raw text; do not remove comments or strings first. A mention in a comment only costs a full run. Everything else takes the full run ending at the replay clock.
   - Tests with readability on and later bars loaded: no session, and each run ends at the clock, for (a) `request.security` of another symbol without lookahead, (b) `lookahead_on` through a variable, (c) an `import`, (d) a request placed after a triple-quoted string with quotes inside. (a), (c) and (d) must fail on `b6089c77`. Controls: an ordinary indicator keeps one session and three steps. Change the comment and quoted-text cases to this rule: `lookahead_on` alone no longer decides, and a comment containing `request` takes the full run.

Leave the order quote (`liveQuote`), ticket, ladder and order lines untouched.

Order: this item first, then the next chart item of the plan.

## 2026-12-27 11:50 · Pine preview replay can show later prices (do not interrupt the running turn)

The corrected step rule for the chart page (`85862a7e`) is in review. The same engine fault reaches two other places that open replay sessions directly: the Pine preview in the script editor, and the analysis monitors page. Ordinary bar steps there can show another symbol's later prices.

1. **Required, before the next chart item:** use one shared check, the same as `canStepSource` (raw text contains `request`, `security` or `import`, or the source is unknown). For such a script, both places refuse to start or step a replay, and to open a replay bookmark, with one short sentence: "Replay is off for scripts that load other data, because the steps could show later prices. Run the script in full instead." The full run stays available. No request for a replay session is sent.
   - Keep the check in one place with one switch, so that it can be removed when the engine fix (U185) is live.
   - Tests, failing without the change: `request.security` of another symbol, an `import`, unknown source, and a bookmark of such a script: no session request, and the sentence is shown. Control: an ordinary indicator replays as today.
2. One commit for this, separate from other work, so that it can ship alone.

## 2026-12-27 12:58 · review of turn 66 (binding for the next turn; do not interrupt the running turn)

Independent review, by reading. **Accepted:** `1628047d`, `ad882aef`, `37d05833`, `678d52a9`, `40c6ef1c`, `2dfd0d4f`. They ship together, in this order, after `fbae73a5`. New commits only; do not rewrite history. One commit per item.

1. **Check layout saving across a reader change.** After a change from reader A to B without a page reload, `workspaceScripts()` still returns A's definitions until B's layout is applied, and `workspace-sync.service.ts` seems to have no reader check. This would cover the whole layout. It has not been shown to happen.
   - First write a test that A's layout is never saved or cached under B. If it fails, stop the save at the reader change. If it passes without a change, keep the test and record that.

2. **Say that scripts are paused.** While plots are kept after an older-history refusal, mark the plots and their script rows "Paused; reload to update". When a reader change suspends scripts, say that they are paused until Reload.
   - Test both messages, and that they clear after a successful reload.

3. **Do not drop an explicit run silently.** Without a valid reader, adding a script, applying inputs or "Update on chart" returns `ACCESS_CHANGED` only through `done`, and most callers pass no `done`.
   - Show the reason and keep the added script or changed inputs as paused definitions. Do not send the run.

4. **Resume after an empty synthetic load.** `reload()` calls `resumePine()` only when `bars.length` is above zero.
   - When a waiting synthetic pair later gets its first accepted bars, resume once, for the same reader only. Test that a changed reader or a refusal in between does not resume.

5. **Release detached Pine sessions promptly:** after the refusal, Focus Return or reader change settles, not at the next full run or page disposal. A retired session still accepts no frames.
   - Do not record this as the memory-growth fix unless a measurement shows it.

Leave the order quote (`liveQuote`), ticket, ladder and order lines untouched.

Order: 1, 2, 3, 4, 5, then the next chart item of the plan.

## 2026-12-27 13:15 · review of turn 67 (binding for the next turn; do not interrupt the running turn)

Independent review, by reading. **Accepted:** `8d4f9586`, `69dfd71e`, `05f36fa1`, `897ef802`, `4e891cc1`. They ship together, in this order, after `2dfd0d4f`. Turn 67 closes none of the five items of the turn 66 review; those stay binding. New commits only; one commit per item.

1. **Extends item 1 (layout saving) to linked panes.** The test must also cover `panelStates()`: reader A's linked scripts, with source and inputs, are never saved or cached under reader B.

2. **Do not refresh another reader's saved script.** `recheckSavedScripts()` and the saved-script push handler collect ids from every pane, including paused rows, so under reader B they can request A's script id.
   - Rule: skip rows the current reader does not own. Test that no request is sent.

3. **Let the new reader add the same script.** `panelAdd()` does nothing when the pane already holds that key, even if the row is another reader's paused one.
   - Rule: replace the paused row, or say that it must be removed first. Never act silently.

4. **Extends item 5 (session cleanup) to the hub subscription.** A detached session keeps its subscription, so the engine may keep it for hours, and it counts towards the operator's session limit.
   - Rule: for the same reader, unsubscribe and end the session once the change settles. After a reader change, drop the old rooms and close the old connection promptly, without sending the old ids. Test that no old room stays subscribed while the chart is idle.

Leave the order quote (`liveQuote`), ticket, ladder and order lines untouched.

Order: the turn 66 items 1 to 5, each with its extension above, then 2 and 3 here, then the next chart item of the plan.

## 2026-12-27 13:46 · review of turn 68 (binding for the next turn; do not interrupt the running turn)

Independent review, by reading. **Accepted:** `2fb81610`, `a4726cf4`, `24645021`, `8dbcbf72`, `863e3d3c`, `83cde651`, `c95b9d18`, `15e2960c`, `b0dc74d7`, in this order after `4e891cc1`. Turn 66 items 2 to 5 and the turn 67 items are closed. New commits only; one commit per item.

1. **First, and alone in its commit: update the reader at an organisation switch.** `2fb81610` compares the storage identity, but `switchTenant()` in `auth.service.ts` changes the session without updating it.
   - Rule: update the storage identity as soon as the switch succeeds, before announcing it or leaving the page. A failed switch changes nothing.
   - Test with the real `AuthService`: a dirty layout whose timer fires between the switch and the reload sends no update and no create, and the draft is still there when the person returns to the first organisation. The test must fail without the change.
   - This commit ships early, together with `2fb81610`. It must apply on `fa4c8e6c` plus `2fb81610` without any later commit; say so in its READY file.

2. **Check the other chart saves for the same fault.** `drawing-store.service.ts` and `chart-prefs.service.ts` also save on timers and when the page closes.
   - First write tests that a pending drawing, deletion or preference is never sent or stored under a new reader. Fix only what fails; if nothing fails, keep the tests and record it.

3. **Restart a save that was blocked for a moment.** If the session is briefly unreadable when the save timer fires, `save()` returns without a new timer, while the status says "Saving…".
   - Rule: when the same reader is back, schedule the save again. Test that it is sent once.

Leave the order quote (`liveQuote`), ticket, ladder and order lines untouched.

Order: 1, 2, 3, then the next chart item of the plan.

## 2026-12-27 14:09 · review of turn 69 (binding for the next turn; do not interrupt the running turn)

Independent review, by reading. **Accepted:** `2a00dc90`, `11142b13`, `18b1082f`, `90c131a3`, `0724021f`, `abb6c6ee`, `3114c6ab`, `cadddc95`. `2a00dc90` and `3114c6ab` ship early with `2fb81610`; the others follow `b0dc74d7` in this order. Turn 66 item 1 and turn 68 items 1 to 3 are closed. New commits only; one commit per item.

1. **Keep the last typing in the first reader's draft.** When a draft is scheduled, `DraftAutosaver` also fixes its full storage key (`appStorage.physicalKey(key)`), and the flush writes to that key. The old-draft cleanup must not run in the new reader's storage.
   - Tests: a reader switch, a session gap and closing the editor each keep the last text in A's draft; B's draft stays byte-identical; nothing is sent.

2. **Resume drawings and preferences after a session gap, as `cadddc95` does for layouts.** In `3114c6ab` a timer that fires while nobody is signed in stops for good: drawings wait for the next edit, page hide or reload, and a preference whose retry fires in the gap is dropped and replaced by the server's older value.
   - Tests: the same reader returns and each is saved once; a different reader returns and nothing is sent.

3. **Give watchlists the same reader check.** `watchlist.service.ts` has a 600 ms save timer and a flush when its panel closes, with no check. A first edit to the unsaved default list can create that list in the second organisation.
   - Tests: as for drawings, with the timer and with the panel closing.

4. **A deleted drawing must not come back.** In `mergeFromEngine` (`drawing-store.service.ts`), skip any listed drawing that has a deletion waiting, as `migrateAlias` already does.
   - Tests: the list arrives before the deletion is confirmed, and the drawing stays off the chart and is not created again by the next load; the same while the deletion is refused and retried; a waiting edit still keeps the local copy; undoing the delete still brings the drawing back.

Also run the two component test files not run in turn 69 (`script-editor-panel`, `script-choice-dialog`) if a permitted run is available; otherwise say in the READY file that they have not been run.

Leave the order quote (`liveQuote`), ticket, ladder and order lines untouched.

Order: 4, 1, 2, 3, then the next chart item of the plan.

## 2026-12-27 14:35 · review of turn 70 (binding for the next turn; do not interrupt the running turn)

Independent review, by reading. **Accepted:** `10b175fe`, `28514715`, `b9e1179d`, `9f0cd20c`, `55f16f14`, `59bd6b4d`, `83044ee0`, in this order after `cadddc95`. All four items of the turn 69 review are closed. New commits only; one commit per item.

1. **Use the engine's own permissions for Pine.** "My scripts", their versions and the editor need `access.viewer`. Save, share, restore, delete and import need `access.operator`. Only engine strategies (their source, stored inputs and runs by id) need `strategies.read`. This must land before `10b175fe` ships.
   - Tests: a person with `access.viewer` but not `strategies.read` still sees their own scripts and drafts, but no strategy source; without `access.operator`, Save sends nothing and says why; losing each permission removes only what it covers.

2. **An old drawing list must not undo a newer save.** A list requested before a save or deletion was confirmed, but arriving after it, can put a deleted drawing back on screen or replace an edit with the older copy. In `drawing-store.service.ts`, ignore rows for drawings confirmed since that list was requested, or request the list again.
   - Tests: a delete and an edit, each confirmed while an older list is on its way; the next edit is not built on the old copy.

3. **Finish the session-gap recovery.**
   - A drawing list that arrives during the gap is dropped, but the symbol stays marked as loaded. Load it again when the same reader returns.
   - A watchlist save that fails during the gap is neither retried nor reported. Retry it once for the same reader; never send it for another.

4. **Finish the permission loss on the chart.**
   - The Pine Logs panel is still given the script's source after the permission is lost. Remove it.
   - A saved script or strategy on the chart then fails with "The script reader changed. Reload the chart.", and reloading does not help. Pause it and name the missing permission.
   - Tests: Pine Logs open when the permission is lost; the next candle sends no run; the permission returns and the script resumes once.

Leave the order quote (`liveQuote`), ticket, ladder and order lines untouched.

Order: 1, 2, 3, 4, then the next chart item of the plan.

## Review of turn 71 (27 December 2026, 14:47 WAT)

Turn 71's five code commits are accepted by reading. Nobody ran builds or tests for this review. `3bf678a7` and `ea07006d` do not ship before item 5 is fixed. `10b175fe` and everything after it on the release list wait for item 1.

The four items of the 14:35 review are still open and come first, in their order. Then:

5. **Keep the editor's saved script when its chart key changes.** This must land before `3bf678a7` ships. After Save, "Add to chart" gives the text a new `editor:` key and the editor loses its saved script (`scripts/script-editor-panel.component.ts:679-682`, `findBinding`), so the next Save creates a second one. Carry the saved script's id with the chart item explicitly; do not go back to matching by text.
   - Tests: Save, Add to chart, edit, Save gives the next version of the same script and no create; the same after Update on chart, Save, and a switch to the tester tab and back; the same after a page reload; a different script with identical text is still never linked.
   - Also: when a `mine:<id>` script opens before "My scripts" has loaded, link it once the list arrives, without replacing an edit.
6. **A restore already sent must report its result** (`8bff19d7`). Closing History or opening another version must not cancel it. If the same script is still open, show the restored text, but never replace an edit made meanwhile. If another script is open, show only a notice.
   - Tests: close History before the answer, for success and refusal; type before the answer; open another script before the answer.
7. **A save refused after another script was opened must say so** (`ea07006d`). Show a notice naming the first script, keep its local draft, and leave the open script unchanged.
   - Tests: a refusal and a conflict, each after switching script; no second request is sent. A change of person or organisation shows nothing.

Leave the order quote (`liveQuote`), ticket, ladder and order lines untouched. One commit per item, new commits only.

## Review of turn 72 (27 December 2026)

Independent review, by reading; no builds or tests were run for it. **Accepted for the next-release list:** `b1ba3bc3`, `156be3b9`, `4ffb41e1`, `96287013`, `e08575b5`, `c81f262a`, `6032a647`, `6146dff0`. Items 1, 2, 3, 4 and 6 are closed. Items 5 and 7 are partly fixed. `3bf678a7`, `ea07006d` and `e08575b5` do not ship before items 8, 9 and 10 below. `10b175fe` ships only together with `b1ba3bc3`, which needs those commits, so it waits too.

8. **Keep the saved script on every path that puts editor text on the chart.** `runDraftOnChart` (the assistant's `pine.run`) does not pass `editorSavedId`, so the editor loses its saved script and the next Save can create a second one. `landRun` also skips carrying the id when the run is an Update, so an id assigned by a Save during that run is lost. A first Save answered after the editor closed or changed script never reaches its chart copy, because `saved` is not emitted.
   - Tests: open a saved script, let the assistant write and run an edit, then Save: next version, no create. The same when the target is already an editor copy, followed by a tester round trip and a reload. First Save while Update on chart is on its way, and while the first Add to chart is on its way: the id survives. First Save, then the tester tab or another script before the answer: the first chart copy gets the id and the open script does not.
9. **An older chart copy must not replace a newer saved version without asking.** The editor shows the chart copy's text but takes the newest revision from the list. Example: Update on chart with A, edit to B, Save, tester tab and back: the editor shows A, and Save stores A over B without a question. Keep the revision the chart copy's text came from next to its saved id, in the layout too, and save against that revision so that the existing conflict comparison opens. When the revision is unknown and the text differs from the saved script, compare before saving. Do not change what the chart runs.
   - Tests: the example above opens the comparison and sends no silent overwrite; the same after a reload when another device saved a newer version; the same when the list arrives late; equal text saves without a question.
10. **Save must not create a second script while the known one is still loading.** With `waitingId` set, `save()` calls `create`. Read that script by its id first, then follow item 9. If it cannot be read, say so, keep the local draft and create nothing. If it was deleted, say so and offer to save a new script. Load "My scripts" again when the same reader returns after a session gap or a returned permission.
    - Tests: Save before the list arrives, after the list failed, after a session gap, after viewer access returns, and for a deleted script. No create in the first four.
11. **A saved script that resumes after a returned permission must run its newest saved source.** Changes pushed while access was missing are ignored, and a layout opened without access holds the layout's older text. Read the script again before the one resumed run.
    - Tests: the script changes while access is missing, and a layout is opened without access: one run after access returns, with the new source. Also cover the page effect itself, not only a direct call to `syncPinePermissions`.
12. **Two late answers still say nothing or say the wrong thing.** Switching script while a conflict's follow-up read is running (`resolveConflict`) shows no notice: name the first script and keep its draft. A restore that succeeded but whose answer arrives after `access.operator` was lost is reported as "Could not restore": report the real result while viewer access remains.
    - Tests: both cases, with no second request. A change of person or organisation still shows nothing.

Order: 8, 9, 10, 11, 12, then the next chart item of the plan. Leave the order quote (`liveQuote`), ticket, ladder and order lines untouched. One commit per item, new commits only.

## Review of turn 73 (27 December 2026)

Independent review, by reading; no builds or tests were run for it. **Accepted for the next-release list:** `5ea5c64c`, `29947306` (only together with `eae20607`), `eae20607`, `f73c9e8e`, `2c23ca54`, `5db54c32`, `41642f78`. Items 8 and 12 are closed. Items 9, 10 and 11 are partly fixed. `c64a50c5` and `72fcc499` do not ship before items 13 to 15 below, and `cc795f0b` and `41642f78` not before item 16. `3bf678a7`, `ea07006d`, `e08575b5`, and `10b175fe` with `b1ba3bc3`, wait for items 13 to 15 too.

Line numbers are at `ec8fc6f0`.

13. **Older text of a saved script can still replace a newer version without a question.** (`scripts/script-editor-panel.component.ts:806`, used at `:703`, `:821`, `:924`; `:1431`)
    - **How it goes wrong, 1:** `atCopyRevision` protects only `editor:` keys. If "My scripts" fails to load, a layout restores `mine:7` from its own older text. Save then reads the newest version, takes its revision and overwrites it with the older text. The same happens at `:703` when the list arrives late.
    - **How it goes wrong, 2:** `restoreLocalDraft` ignores the draft's `baseRevision`. A draft started on r1 and restored after another device saved r2 is saved over r2.
    - **What the fix must do:** a revision may be used only for text that was edited from it. For `mine:` keys, when the loaded text differs from the saved source, treat the revision as unknown and compare before saving. A restored draft saves against its own `baseRevision`; if that is missing and the text differs, compare. Equal text saves without a question.
    - Tests: list failed and list late, each with `mine:7` and a newer saved version; a restored draft with an older base, with no base, and with the current base. No silent overwrite in any of them.
14. **A save that succeeded is reported as failed when `access.operator` is lost before the answer.** (`scripts/chart-script.service.ts:668`)
    - **How it goes wrong:** item 12 corrected this for `restore` only. `saveScript` still checks the write right on the answer, so the reader sees "Changing My scripts needs access.operator." although the engine saved. The new id or revision is dropped. After a first save, the next Save can create a second script. The fault is older than this turn.
    - **What the fix must do:** as for `restore`, check the write right before sending and only the original viewer on the answer. Report the real result and keep the id and revision. Send nothing again.
    - Tests: first save and next version, success and refusal, each with the operator right lost while the request is out; then the right returns and Save gives the next version, no create. A change of person or organisation shows nothing.
15. **Two dead ends when Save first has to read the known script.** (`scripts/script-editor-panel.component.ts:898-917`)
    - **Switching:** if another script is opened while that read is running, Save stops at `:900` or `:916` without a word. Name the first script, say that it was not saved, and keep its draft.
    - **Another operator's shared script:** `:917` only says that the original cannot be updated. With the list loaded, the same Save makes the reader's own copy. Offer that here too, after a question.
    - Tests: switch before the answer, for success and refusal, with one notice and no write; a shared script offers a copy, and declining creates nothing.
16. **After one failed read, a paused script never resumes on Reload.** (`pages/chart-analysis-page/chart-analysis-page.component.ts:4904`, `:4917`)
    - **How it goes wrong:** when the read fails, `failed` leaves its entry in `permissionReads`. The page says "Reload to retry", but Reload reaches `resumeSavedScript`, finds the entry at `:4904` and returns. The same entry stays behind when the read fails during a candle outage, because `failed` returns at `:4918`. Then the page keeps saying "reading the saved script" and nothing is being read.
    - **What the fix must do:** remove the entry on every ending of the read. One Reload, or the return of candle access, starts exactly one new read. No automatic retry loop. Say it in words of its own when the script was deleted or is no longer shared.
    - Tests: failed read, then Reload with success: one more read and one run with the new source. Failure while candles are away, then candles return: the same. Deleted script: its own message, no run and no loop.

Order: 13, 14, 15, 16, then the next chart item of the plan. Leave the order quote (`liveQuote`), ticket, ladder and order lines untouched. One commit per item, new commits only.

## Review of turn 74 (27 December 2026)

Independent review, by reading; no builds or tests were run for it. Items 13, 14, 15 and 16 are closed. **Accepted for the next-release list:** `6d606f0e`, `c08f01ec`, `1eea0dc1`, `0135839a`. With them the hold ends on `c64a50c5`, `72fcc499`, `3bf678a7`, `ea07006d`, `e08575b5`, and `10b175fe` with `b1ba3bc3`.

**Held until turn 75 is reviewed:** `cc795f0b`, `41642f78`, `bd092b21`, `e46a2dd4`, `6282a5e8`, `ca14cb9e`. `resumeSavedScript` ends the pause (`chart-analysis-page.component.ts:4979`) before the new calculation has landed (`:4986`). If that calculation fails, the row keeps its old source and result, and later ticks calculate the old source again. A linked pane can then take that new result of old source for a fresh one (`chart-linked-charts.ts:640`). `54b16819`, `5e6f750d` and `da149c72` address this and are reviewed with turn 75.

Line numbers are at `f4f75db9`. Neither item below holds a commit.

17. **A newer saved version can be lost while the previous one is still calculating.** (`pages/chart-analysis-page/chart-analysis-page.component.ts:5677`, `:5723`, `:5735`)
    - **How it goes wrong:** the chart shows r1 and r2 is calculating. The row keeps the r1 item until r2 lands. Now r3 is saved: `refreshSavedScript` remembers the r1 item as `main` and reads r3. If r2 lands before that answer, the row holds the r2 item, `r.item !== main` is true and r3 is skipped. The chart stays on r2 without a word until the next save or reconnect. A linked pane has the same gap when its inputs change during the read, because `c.values === s.values` is then false.
    - **Since when:** the check came with `8b228221`. `da149c72` closes it only for a row that is recovering from a permission pause.
    - **What the fix must do:** an answer applies to the script that is still attached for the same reader, also when its item was replaced by this page's own saved-script refresh, and with its current inputs. A row that was removed, added again, or replaced by an editor Update is still skipped. An older answer never replaces a newer source.
    - Tests: r2 calculating, r3 pushed, r2 lands before the r3 answer: one run of r3. The same in the other order, on the main chart and in a linked pane. Inputs changed during the read: r3 with the new inputs. Removed and added again during the read: the old answer does nothing.
18. **Three more actions report a success as a failure when `access.operator` is lost before the answer.** (`scripts/chart-script.service.ts:750`, `:800`, `:828`)
    - **How it goes wrong:** sharing, "Save as default" and deleting still check the write right on the answer. The engine has done the work, but the reader sees "Changing My scripts needs access.operator." and the list keeps the old state: a deleted script stays listed, a shared one still shows as private. The fault is older than this turn.
    - **What the fix must do:** as for Save and Restore, check the write right before sending and only the original viewer on the answer. "Save as default" makes several requests: check the write right again before each write, including the retry after a conflict. Send nothing a second time.
    - Tests: each action, success and refusal, with the operator right lost while the write is out. "Save as default" with the right lost during its first read: no write. A change of person or organisation shows nothing.

Order: 17, 18, then the next chart item of the plan. Leave the order quote (`liveQuote`), ticket, ladder and order lines untouched. One commit per item, new commits only.

## Review of turn 75 (27 December 2026)

Independent review, by reading; no builds or tests were run for it. Items 17 and 18 are closed. **Accepted for the next-release list:** `54b16819`, `5e6f750d`, `da149c72`, `c4110b39`, `84ec9883`, `45f8184c`, `31f863cf`. The hold ends on `cc795f0b`, `41642f78`, `bd092b21`, `e46a2dd4`, `6282a5e8` and `ca14cb9e`. These six ship only together with the turn 75 commits, in branch order. No review hold remains up to `29891d98`.

Line numbers are at `29891d98`. The item below holds no commit.

19. **A new saved version is dropped when something else restarts the script before its calculation lands.** (`pages/chart-analysis-page/chart-analysis-page.component.ts:4221`, `:4265`, `:6284`; `scripts/script-settings.ts:233`; `pages/chart-analysis-page/chart-script-engine.ts:314`, `:717`, `:736`)
    - **How it goes wrong, 1:** the chart shows r1 and r2 is calculating. The row keeps the r1 item until r2 lands. If the reader now changes an input, the symbol, the interval or the candle style, the restart uses the row's r1 item and cancels r2. The chart stays on r1 without a word until the next save or reconnect.
    - **How it goes wrong, 2:** r2's calculation fails. The next quiet run calculates r1 again, and its success clears the failure on the chip. The chart shows r1 as if nothing had happened.
    - **How it goes wrong, 3:** a script is paused after a returned permission, while its saved text is read or calculated, or after that failed. An input change in Settings starts the old text at once, because explicit runs do not check the pause. When it lands, `finishSavedRecovery` ends the pause, and linked panes accept that result as fresh.
    - **Since when:** 1 and 2 are older than this turn. `31f863cf` covers a symbol or interval change only during permission recovery.
    - **What the fix must do:** once a newer saved text has been read, every later run of that script on the main chart uses it, with the current inputs, series and candle style. If its calculation failed, keep the failure visible and do not go back to the old text quietly. During a pause, an input change is kept and used by the recovery run; it never starts the old text, and only a result of the verified text ends the pause. An editor Update still replaces the text on purpose.
    - Tests: r2 calculating, then new inputs, another symbol, another interval and another candle style: one result, with r2's text and the new setting. r2 fails, then a tick: the failure stays and r1 does not run. Paused while reading, while calculating and after a failure, then new inputs: no run of the old text, and one run of the verified text with the new inputs. A linked pane never takes the old text's result.

Order: 19, then the next chart item of the plan. Leave the order quote (`liveQuote`), ticket, ladder and order lines untouched. One commit per item, new commits only.


## Review of turn 76 (27 December 2026)

Independent review, by reading; no builds or tests were run for it. Item 17 stays closed with the new mechanism, and item 18 is unchanged. The three faults described in item 19 are closed; finding 20 is a remaining path to the same result.

**Accepted for the list of the release after next:** `bd4f7f44`, `9c8a8241`, `24fd0fd8`, `3b521dd0`, `76913a6e`, `5fdc4f1c`, `47d86134`, in branch order. `24fd0fd8` and everything after it ship only together with the fixes for 20 and 21. The list for the combined release stays closed at `31f863cf`.

Line numbers are at `07bee0e1`, in `pages/chart-analysis-page/chart-analysis-page.component.ts`.

20. **A script brought back from memory returns with its old text, or stays paused with nothing running.** (`:7461`, `:7530`, `:7533`, `:4263`, `:5187`; Undo: `:6293`, `:6305`)
    - **How it goes wrong, 1:** the chart shows r1. The reader enters Focus and selects another symbol, and the script is saved as r2. r2 lands there, which ends the pause. Return puts back the rows held from before, with the r1 item and the r1 result. Nothing marks them as old, and the next quiet run calculates r1 again.
    - **How it goes wrong, 2:** the same, but r2 is still calculating at Return. `retireForFocus` cancels that run. The held r1 row is still paused, and its attempt belongs to the other symbol. The series effect skips its work while `returningFocus` is true, and `syncPinePermissions` skips a row that has an attempt. The row says "calculating the saved script" but nothing runs until Reload, a switch or another save.
    - **How it goes wrong, 3:** another strategy replaces a strategy whose r2 is calculating or has failed. Undo starts the r1 item kept in the notice. The pause and the verified text were already cleared with the row.
    - **Since when:** 1 and 3 are older than this turn. 2 existed for permission recovery; since `24fd0fd8` it also happens after an ordinary save.
    - **What the fix must do:** a row that comes back from Focus or Undo uses the newest saved text this page has verified for the same reader, with the row's own inputs, properties and display. If a save was announced while the row was away and its text was not read, read it first. If only the old result is available, do not present it as current. Return itself may stay free of Pine runs, but one recovery run must follow once it has finished. Linked panes held during Focus follow the same rule. A removed script, another reader or an editor Update is not affected.
    - Tests: Focus, another symbol, r2 saved; Return before the read answers, while r2 calculates, after it lands and after it fails: no r1 run, one r2 run on the original series, no row left paused without a run or a failure. The same with a linked pane. A strategy replaced while r2 calculates and after r2 failed, then Undo: r2 runs with the previous inputs and properties.

21. **An ordinary save empties the main chart, and a failed one leaves it empty.** (`:1124`, `:5059`, `:5069`, `:5212`; Strategy Tester: `:1196`)
    - **How it goes wrong:** an ordinary saved update now uses the same pause as a returned permission. `pineLayers` removes every paused row, so the plots disappear at each save until the new result lands. If r2 has an error, they stay away, and the row says "Reload to retry", although Reload cannot repair an error in the text. The Strategy Tester does not check the pause: it keeps showing r1's report without saying that it belongs to the older version.
    - **Since when:** `24fd0fd8`. Before it, the last plots stayed until the new result landed.
    - **What the fix must do:** separate the two reasons for a pause. After an ordinary save, with permission intact, keep the last result on the main chart and in the Strategy Tester, and say in both places that it is from the version before the last save. Keep the failure visible beside it. No quiet run of the old text, and no linked pane takes the old result. For an error in the script itself, tell the reader to correct and save the script; offer Reload only where it can help. During a permission pause the plots stay hidden, as now, and the Strategy Tester must not show the withheld report as current.
    - Tests: ordinary save while r2 calculates: r1's plots and report stay, both marked as the earlier version. r2 lands: only r2, no mark. r2 fails with a script error and with a connection error: r1 stays marked, the failure stays, the advice fits the cause, and a tick starts nothing. Permission removed and returned: no old plots, and no old report shown as current.

22. **A save is missed while a pair chart waits for its first price.** (`:5035`, `:5038`, `:5938`, `:5943`)
    - **How it goes wrong:** r2 has been read and is waiting for candles, so its attempt has `series: null`. This needs a pair whose first price has not arrived and a change of series, style or replay position during the wait. r3 is saved now. `refreshSavedScript` cannot start a read while `waitingPine` is set, and it does not remember the notification. When the candles arrive, the held r2 runs, and r3 is missing until the next save or reconnect. This is rare.
    - **Since when:** older than this turn.
    - **What the fix must do:** remember that a newer save was announced, and read the saved text again before the waiting calculation starts. Do not start a run before the candles are accepted.
    - Tests: r2 waiting for candles, r3 announced, candles arrive: one read and one run, with r3. The same on a first layout run. Reader changed or script removed meanwhile: nothing runs.

Order: 21, 20, 22, then the next chart item of the plan. Commits `aaa5e465`, `d5552fde` and `30180719` of turn 77 extend item 19 to candle outages; they are reviewed with turn 77. Leave the order quote (`liveQuote`), ticket, ladder and order lines untouched. One commit per item, new commits only.

## Review of turn 77 (27 December 2026)

Independent review, by reading; no builds or tests were run for it. Range `07bee0e1..9c5a3436`. Items 21 and 22 are closed. The three cases described in item 20 are closed, but the gaps below remain. Line numbers are at `9c5a3436`. "Page" is `chart-analysis-page.component.ts`; "linked charts" is `chart-linked-charts.ts`.

**Accepted for the list of the release after next**, in branch order, together with turn 76 from `24fd0fd8` on: `aaa5e465`, `d5552fde`, `30180719`, `23a77d0e`, `e439b584`, and `678af465`, `2cb32a2f`, `e7bb74f4` as one set. That whole set ships only with the fixes for 23 and 24; 25 may follow later. `e168685a` and `9c5a3436` are documents only.

23. **Replacing a saved script during Focus on another symbol loses both scripts at Return.** (page:7893-7903, `retained` in `resumeFocus`)
    - **How it goes wrong:** open Focus and select another symbol. Replace the saved script with another strategy, or use "Update on chart" in the editor. Then press Return. The original row is dropped because no active row has its key any more. The replacement is not among the held rows, so `scriptRuns.set(runs)` drops it too. The chart then has neither script, and a layout saved afterwards loses it as well.
    - **Since when:** `678af465`. Before it, the original came back.
    - **What the fix must do:** a script the user removed stays away. After a replacement, either the replacement stays with its text and inputs, or the original returns. The chart must never end up with neither. The saved layout must match the chart.
    - Tests: strategy replaced, editor "Update on chart", and script removed; each with a switched symbol and with the same series. Check the rows and the saved layout. The present editor test only checks that the old key is gone.

24. **A script that already has the newest text is recalculated at Return and labelled as old.** (page:7709-7757, `restoreFocusScripts`)
    - **How it goes wrong:** a save arrives during Focus and is calculated on the original series. Then the user selects another symbol and presses Return. The held row already has the new text, but the code never compares it with `snapshot.latest`. It withholds the correct result, shows "Showing the version before the last save." and calculates again. If that calculation fails, the correct result stays labelled as old.
    - **Since when:** `678af465`.
    - **What the fix must do:** if the held row was calculated from the newest verified text under the same grant, keep it as current, with no label and no new run. In every other case keep today's behaviour.
    - Tests: save calculated before the symbol switch, then Return: no label, no new run, linked panes may use the result. The same with a changed grant: one new read. The same with a newer save that has not been read: label and one run.

25. **A linked pane can stay paused after Return when the save changed nothing or could not be read.** (page:7733-7742; linked charts:578-597, 599-625 and 690-694)
    - **How it goes wrong:** Focus stays on the same series and a save is announced but not yet read. At Return, `current` is empty, so `deferSavedRefresh` withholds the main result although it may be correct. If the read then returns the same text, or fails, the main script does not run again. `recoverFromMain` finds the withheld result and returns `true`, so the pane does not run either. An indicator recovers at the next price. A strategy, a hidden script or a closed market stays paused until the main script gets a new result. Rare, low severity.
    - **Since when:** `678af465`.
    - **What the fix must do:** if the read confirms the main text, release that result for the pane. If the read fails, the pane shows the failure and offers a retry, or makes its own read. It must not wait for a run that will not come.
    - Tests: strategy in the main chart and a linked pane, same series, save announced during Focus. Read returns the same text: the pane shows the result without a new price. Read fails: the pane does not keep waiting silently.

Order: 23, 24, 25, then the next chart item of the plan. Leave the order quote (`liveQuote`), ticket, ladder and order lines untouched. One commit per item, new commits only.

## Review of turn 78 (27 December 2026)

Independent review, by reading; no builds or tests were run for it. Range `e7bb74f4..219ec1ae`. Items 23, 24 and 25 are closed for the cases they describe. Line numbers are at `219ec1ae`. "Page" is `chart-analysis-page.component.ts`.

**Accepted for the release after next**, as one set with turn 76 from `24fd0fd8` on and turn 77: `64b9b9bb`, `51e1e42c`, `a7b2d97e`, `3d25a0d8`, `1e028dfd`, `66d24f74`, `0c6d0a34`, `a79f4992`, `56e18cd0`. The set ships only with the fixes for 26 and 27, and with `872de315` once that is reviewed. 28 may follow later.

26. **A script removed and added again during Focus can stay paused after Return, and its save is missed.** (page:7958-7976, 8009-8016)
    - **How it goes wrong:** stay on the same series in Focus. Remove a saved script and add it again. A save is announced, and Return comes before its text has been read. `confirm` finds the new row by its key, pauses it, labels it "Showing the version before the last save." and retires its pending read. The follow-up then starts nothing, because `snapshot.removed` still belongs to the old attachment. If no other script changes the rows, for example with one script or a closed market, it stays like this until Reload or the next save.
    - **Since when:** `0c6d0a34`. Before it, the pending read updated the new row. `a79f4992` covers only a script added again after Return.
    - **What the fix must do:** the state of a removed attachment must not pause a new one or retire its read. The new row either keeps its own read or gets exactly one follow-up.
    - Tests: same series; remove, add again, save announced, Return before the answer: one read, the newest text, no label left. The same with a linked pane, with the same item object, and with a failed read.

27. **After Focus on another symbol, a script added again is lost, and a removed one can come back.** (page:8149-8170, 6581-6583)
    - **How it goes wrong, lost:** remove a saved script in Focus and add it again, before or after selecting another symbol. At Return, `held.removed` is checked before the active rows, so the script is dropped from the chart and the layout.
    - **How it goes wrong, back again:** replace strategy A with B while still on the original series, then select another symbol and remove B. B is in the captured rows but has no held entry, so `if (!held) return true` brings it back. The same happens to any script without a held entry, such as an unsaved editor script.
    - **Since when:** the loss since `678af465`; the return of a removed script is older.
    - **What the fix must do:** removal belongs to one attachment, not to the key. A script added again stays with its text and inputs. A script whose last action was removal stays away, whether it is saved or not. Other additions on the other symbol stay temporary, as today.
    - Tests: remove and add again, before and after the symbol switch. A replaced by B on the original series, then B removed on the other symbol. An unsaved editor script removed on the other symbol. Check the rows and the saved layout.

28. **A failed read at Return stops a main script that was running correctly.** (page:7958-7976, 5289-5305)
    - **How it goes wrong:** Focus stays on the same series and a save is announced, but its read fails before or after Return. The main row is now paused until Reload, even with no linked pane. Its plots stay visible with the label, but new prices no longer update it. Outside Focus, the same failed read leaves the script running. Low severity, because the pause is visible.
    - **Since when:** `0c6d0a34`.
    - **What the fix must do:** without a linked pane that needs the answer, leave the main script and its pending read alone. With such a pane, a failed read must show the failure in the pane and let the main script go on as it does outside Focus.
    - Tests: main script only, same series, read fails before and after Return: it still updates on the next price. The same with a linked pane: the pane shows the failure and a retry.

Order: 26, 27, 28, then the next chart item of the plan. Leave the order quote (`liveQuote`), ticket, ladder and order lines untouched. One commit per item, new commits only.

## Review of turn 79 (27 December 2026)

Independent review, by reading; no builds or tests were run for it. Items 26, 27 and 28 are closed. `872de315` is right. "Page" is `chart-analysis-page.component.ts` and "engine" is `chart-script-engine.ts`, both at `f19034b4`.

**Accepted for the release after next**, as one set in branch order: `bd4f7f44`, `9c8a8241`, all code commits from `24fd0fd8` to `aeec99df`, then `94a2cf31` and `f4c9311b`. No commit of the set ships alone. `94a2cf31` and `f4c9311b` were read only for 29 and 30; the review of turn 80 follows.

29. **A script waiting for its first result is lost through Focus.** (page:8257-8261, 8344-8346) Fixed in `94a2cf31`; nothing more to do.

30. **Focus records survive a replaced layout.** (page:3527-3533, 7964, 7970-7973, 6692-6695) Fixed in `f4c9311b`; nothing more to do.

31. **A failed Update of an editor copy leaves no result after an ordinary load.** (page:6494-6497, 6860-6869; engine:1043-1047) Small.
    - **How it goes wrong:** open a layout with an editor copy. Select Update before its first result lands. The Update stops the first run. If the new text fails, the accepted text is not run again. The layout still has the script, but the chart shows no result until the layout is loaded again.
    - **Since when:** older than turn 79. `c6636fd2` fixed it only for scripts returning from Focus or a candle outage.
    - **What the fix must do:** use the layout's accepted definition as the fallback for every script waiting for its first result, whatever put it there. The same definition must survive Focus with a symbol change while the Update is pending.
    - Tests: ordinary layout load, first run pending, same-key Update: rejected, connection failure, accepted, removed, changed reader, and Focus with a symbol change while the Update is pending. The rejected and connection cases must fail without the fix.

## Script attachments: one record per script (ordered 27 December 2026)

**Why.** About 18 separate records now describe the same script, and they find it in four different ways: by key, by item, by result and by layout entry. Each Focus fix adds a record, and the next fault is a record that was not cleared (item 30 is one). Finish and commit what you are working on now, then start no further single fix to the Focus rules, including those in the `READY-*` notes. List any known open case in the design note instead, so that the new design covers it.

**The rule.**
1. Each script on the chart has one record with its own number, which is never reused.
2. The record holds the definition (text, inputs, display, properties) and the last result with its symbol, interval, replay position and text version.
3. It has exactly one state: current, reading, calculating or failed.
4. "Removed" means the record is not in the list. "Replaced" means its place holds a new number.
5. "Paused" is never stored. It follows from access and candles.
6. Each saved script has one shared entry with its newest text and the single read in progress. The main chart and linked copies both use it.
7. Entering Focus, and leaving the original symbol, store the results only.
8. Return takes the list as the user left it. It reuses a stored result only if definition, symbol, interval, replay position and access still match; otherwise it calculates once.
9. A late answer counts only if the number and text version still match.
10. A new layout discards the whole list, and all records with it.

**Decided:** a script added on another symbol during Focus stays after Return. This replaces the older rule that such additions are temporary. Remove strategy A on the other symbol and add B there: B is on the original chart after Return.

**How to work.**
- First commit a short design note, `docs/chart-impl/SCRIPT-ATTACHMENTS.md`: which existing record goes away, what replaces it, the order of the commits, and the open cases it covers. It is reviewed independently. You need not wait for the review before the first step.
- Work in steps that each leave the chart working. Delete the old record in the same step that replaces it, so that two sources never exist side by side at the end of a step.
- The existing Focus, replay and saved-script tests are the safety net and stay. Only tests for temporary additions may change, each named in the note with the reason. Any other test that has to change is reported, not edited quietly.
- It ships as one set of its own, after the set accepted above, and never mixed with it.

Order: finish the current work, 31, the design note, then the steps. Leave the order quote (`liveQuote`), ticket, ladder and order lines untouched. One commit per item or step, new commits only.

## Review of the design note and three commits (27 December 2026)

Independent review, by reading; no builds or tests were run for it. Item 31 is closed by `2d99c4f6`.

**Accepted for the release after next:** `fda1f8c7`, `246e1c81` and `2d99c4f6` join the set. The set is now all 38 code commits after `31f863cf` up to `2d99c4f6`, in branch order, without the document commits. Nothing from the script-attachment steps joins it.

**`SCRIPT-ATTACHMENTS.md` (`a07598c1`): accepted for step 1.** Correct the note on the points below before step 2.

1. **Step 1, detached panes.** The retry record is one shared object today, so every copy of a pane row sees a change. Keep it that way: one private object carried by the row, or update `panels` and `heldPanels` together. Changing it must not start a calculation or a read by itself. The number and the retry record never reach a saved layout.
    - **Tests:** a retry that fails, succeeds or is replaced by a newer save while the pane is detached in a second Focus; a copied item that must not take over the retry; a saved layout without the new fields.
2. **Undo and stored results.** Undo may get a new number, but a stored result must be found by what it was calculated from: definition, inputs, properties, symbol, interval, chart basis, replay position and access. The number decides only whether a late answer may land. The `undo` and `Undo` cases that expect no new calculation stay unchanged.
3. **Name every record.** Add `heldPinePlots`, `pausedScriptReader`, `waitingPine`, `awaitingClose`, `scriptUpdates` and `scriptFailures`, each with "goes in step X" or "stays, because".
4. **Step 2 ends with one source.** At its end `restoringScripts`, `pendingScripts` and `scriptRuns` are read-only results of the list, and nothing else writes them. From then on, "removed" and "replaced" in `focusMain` also come from the list, or `focusMain` goes in step 2.
5. **Tests.** Tests that write `scriptRuns` directly need one shared helper that fills the list. That is a change of setup, not of expectation; name it in the note and keep every expectation. List each expectation that changes because of the two decisions below, with its reason, before editing it.

**Decided:**
- A script added on the other symbol that is still calculating at Return stays. It is calculated once on the original chart. A strategy still replaces the earlier one only when it succeeds; if it fails, the earlier one stays and the failure is shown.
- Inputs, display and strategy properties changed on the other symbol stay after Return. A result with other inputs or properties is not reused.

Order: step 1 with point 1, then the corrected note, then steps 2 to 5. No other single fixes to the Focus rules. Leave the order quote (`liveQuote`), ticket, ladder and order lines untouched. One commit per step, new commits only.

## Review of script attachments, step 1 (27 December 2026)

Independent review, by reading; no builds or tests were run for it. "Page" is `chart-analysis-page.component.ts` at `1ca20f67`.

**Accepted: `1ca20f67`.** It belongs to the script-attachment set, not to the set closed at `2d99c4f6`. The retry record belongs to the row and its number, a copied item cannot take it over, it starts nothing by itself, and neither field reaches a saved layout.

32. **A detached pane can keep an answer that a newer save has replaced.** (page:5074-5087, 5308-5319) Fix it in step 3, not as a single fix.
    - **How it goes wrong:** Return starts a read, and a second Focus begins before the answer. The answer arrives, then a newer version is saved, all during Focus. After Return the pane's inputs are changed while the main chart still calculates. The pane then runs the earlier answer and shows it as current.
    - **Since when:** older than step 1. The record is shared, but only visible panes are visited when it changes, and Focus has none.
    - **What step 3 must do:** visible and detached rows, main and linked, take text and read from the one shared entry per saved script. No row keeps its own copy of a read or an answer. A newer save replaces the requested version for all of them at once.
    - **Tests:** the case above, and the same with a failed main calculation instead of changed inputs. The pane must never run or show the earlier text. The changed-inputs case must fail before step 3.

**Tests to add, in a commit of their own before step 2:**
1. In the strict saved-layout test in `workspace-sync.service.spec.ts`, give the pane row a number and a retry record. The saved layout must stay exactly the same.
2. A failed retry stays with its row when the item is copied. Another row that reuses the same item does not get it.
3. Setting or clearing the retry record alone starts no read and no calculation.
4. Use numbers instead of `Symbol()` in the four test rows in `chart-analysis-page.runs.spec.ts` (lines 786, 1324, 1397, 4222). This is setup only; every expectation stays.

Order: these tests, the corrected note, then steps 2 to 5. Leave the order quote (`liveQuote`), ticket, ladder and order lines untouched. One commit per step, new commits only.

## Review of the corrected note and the tests before step 2 (27 December 2026)

Independent review, by reading; no builds or tests were run for it.

**Accepted: `e06012fa`.** It covers all four points and changes no existing expectation.

**`SCRIPT-ATTACHMENTS.md` (`bb996ae6`): accepted for step 2 with these corrections.** They apply to step 2 even if its work has already started.

1. **What Return does with unfinished work.**
    - An editor Update that has not succeeded at Return is dropped. The accepted definition stays, and the editor keeps its text. `edit accepted`, `edit rejected` and `Focus pending` keep their expectations.
    - An addition still calculating stays and is calculated once on the original series.
    - An addition that has already failed keeps its error until it is dismissed. Return does not run it again. `failure` with `switched=true` keeps its expectation of no calculation.
    - An accepted script whose last run failed on the other symbol is calculated once on the original series, as today.
2. **`pausedEdits` moves in step 2**, together with the editor proposal, not in step 4. An edit held during a candle outage is the same proposal, waiting.
3. **The saved layout holds accepted definitions only.** An addition enters it when it first succeeds, and an incumbent strategy stays in it until then. In `handles competing first runs`, the check of the saved layout directly after Return stays unchanged.
4. **`focusScripts` may stay until step 5, but not its own "removed" mark.** From step 2 on, whether a script was removed or added again comes from the list and its number.
5. **Corrections to the list of changed expectations**, all in `chart-analysis-page.route.spec.ts`:
    - `retires temporary Pine work locally on Return`, `warm landed` and `warm failed reload`: the result with the new inputs was already calculated on the original series. It is reused, and no calculation follows. Only the two comparisons with the saved array change.
    - `restores the Pine result at the held replay head` (line 4722) and `drops a temporary history extension on Focus Return` (line 5058) compare the array object itself. If the derived list cannot keep it, compare the same rows in the same order, each with the identical result object. Nothing else in these tests changes.
6. **Setup:** the shared helper also replaces fixtures that supply their own `scriptRuns`, `pendingScripts` or `restoringScripts` for the page. Fixtures of other classes may stay.

Order: correct the note with these points, then step 2. Leave the order quote (`liveQuote`), ticket, ladder and order lines untouched. One commit per step, new commits only.

## Review of script attachments, step 2 (27 December 2026)

Reviewed by reading: `7835d8d5`, `d98dae45`, `ad3919ef`. No tests were run for this review.

**Step 2 is right in its core and needs one correction commit before step 3.** One numbered list is the only source. Nothing else writes `scriptRuns`, `pendingScripts`, `restoringScripts` or `scriptUpdates`. `focusMain`, `pausedEdits` and the `removed` mark on `focusScripts` are gone. Result reuse compares content, and late answers are checked by number. All changed expectations are listed in the note. `d98dae45` contains the six points.

### Correct before step 3, in one commit

33. **A failed first calculation is not tried again on another symbol (normal use, new).** `watchScriptSeries` skips every pending row with `failedAddition` and no definition. The guard was meant for the pass that handles Return, but it runs on every symbol and interval change. Before step 2 the script was calculated for the new series. Now it keeps the old error.
    - Apply the skip only in the pass that handles Return's restarts. A later symbol or interval change calculates the script once.
    - Test without Focus: a first run fails with a script error and with a connection error, then the symbol changes, then the interval. Expect one calculation each and no old error after success. Keep `addition after failure`.

34. **A new script from the editor is lost on Return.** `onEditorAdd` and `runDraftOnChart` pass `{ replaces: null }` for a new script. Return skips every row with `pending.update`, so this addition is dropped.
    - Only an Update with a target is a proposal. Treat `replaces: null` as an addition: keep it and calculate it once on the original series.
    - Restart it with its `update`, so that the editor link and the rule for failed editor scripts stay as they are.
    - Test an indicator and a strategy, each with success and failure. Add this sentence to the note: an editor script without a target is an addition, not an Update.

35. **Return after refused candles empties the list (older than step 2).** Case: candles are refused during Focus, another symbol then loads, the reader is unchanged. `restoreReader()` returns false and Return calls `setRuns([])`. All calculated rows leave the chart and the next saved layout, and Reload has nothing to resume.
    - When the original candles cannot be resumed, keep the accepted definitions as waiting rows, in order and with their numbers, inputs, display and properties. Remove the results. Do not calculate before an accepted Reload.
    - A changed reader still gets no scripts of the previous reader.
    - Test: refusal, another symbol loads, Return, check list and layout, Reload, one calculation per script. Repeat with a discarded return point.

36. **An Update of a retired addition stays as a dead entry (normal use, rare).** Strategy A is still on its first run, the editor updates A, then strategy B is added and finishes first. `retireEarlierChoices` removes A but not its Update. The Update's answer is rejected because its target number is gone, but its row stays. A later symbol change runs it again and it can replace B.
    - Retire the Updates of an addition together with it. A run rejected because its target is gone must also remove its own pending row.
    - Test the order above, then change the symbol. B stays and no entry is left over.

37. **Place on the chart (normal use, small).** While any row still has a waiting definition, `setRuns` orders by the old keys. A replacement with a new key goes behind the waiting rows instead of taking the place of the script it replaces.
    - Let the new row take the place of the replaced row, for an editor Update and for a strategy.
    - Test with one finished and one still loading script.

`refresh`, `proposal`, `item` and `reader` of a waiting definition are changed in place by the page. This causes no fault now. Move these writes into the list in step 4.

### Step 3

The four groups of test changes in "Step 3 test impact" are approved, under these conditions:
- `both` set-up: one initial read. In the denied case exactly `prior + 1`. Both calculations stay.
- `keeps the independent Focus pane retryable when its shared detail fails`: 2, 3 and 4 reads. All value, error and no-loop checks stay.
- `shares one replacement read across independently recovering panes`: one read, two independent calculations, only one finished before the push.
- `retires the read after %s and waits for a reason to retry`: the zero check moves to the shared entry's active reads. The check that the request is no longer observed stays.

Item 32: the changed-inputs case is reproduced and must pass after step 3. In the failed-main case also check that the pane has the newest text, then change the pane inputs and expect one calculation with the newest text. The absence of the older text is not enough.

Order: the correction commit (33 to 37), then step 3. Leave the order quote (`liveQuote`), ticket, ladder and order lines untouched. One commit per step, new commits only.

## Review of the step 2 corrections and the further step 3 test changes (27 December 2026)

Reviewed by reading: `b2d3c1a1`, `254d3f0b` and the saved test logs. No tests were run for this review.

**Accepted: `b2d3c1a1`.** Items 33 to 37 are closed. The logs show the new cases failing before the fix, 10 of 1,127 and 2 of 450. The changed-reader case is a control. No existing expectation changed. `7835d8d5` and `b2d3c1a1` ship only together, in the attachment set. Step 3 can continue.

### Add to step 3

38. **A save still being read at a Return without candles.** `suspendPine` marks a script whose saved text is still being read, so that it is read again. The new branch for a Return without candles does not. The answer then finds no row, and Reload can calculate the older text.
    - With the shared entry, a waiting definition must use the entry's newest text, or wait for its read.
    - Test: save during Focus, the read is open, Return without candles. Let the answer arrive once before and once after Reload. Expect one calculation with the newest text and none with the older one.

39. **Chart Undo and the reader.** The chart Undo stages a script without a reader. If its calculation is still running at a Return without candles, `acceptedScripts(reader)` drops it.
    - Stage it with the current reader.
    - Test: Undo restores a script, its calculation is open, Return without candles, Reload. The script is still in the list and is calculated once.

### Further step 3 test changes: approved, with conditions

For all five groups: only the read counts change. The number of calculations, their text, inputs and separate results, and all refusal and cancellation checks stay. A new grant never reuses an earlier answer.

- `shares only a fresh main result after the saved-script grant returns`: `new inputs` one read. `removed` stays at two, and the first is cancelled before the second starts.
- `keeps matching panes in sync through a push during the first calculation`: `different series` two reads. No read starts when the pane moves. Calculations stay original, newest, newest. `new grant` stays at three.
- `waits for the matching first layout calculation after regrant`: `moved`, `inputs` and `removed` one read. Check that the pane's calculation starts before the main one answers. `push`, `retry` and `reconnect` stay at two.
- `keeps a saved notification with the surviving pane during a candle outage`: `changed pane` and `pane first` prior plus one. Add a case: the pane has its answer, another save arrives, then the main chart recovers. Expect one further read, and both charts end on the newest text.
- `shares only the matching live result on exit`: `removed`, `different inputs` and `hidden` one read. Check in these cases too that every calculation after exit has `toMs` null and that the result from replay is not shown.

### Item 35 in the earlier sets

It came with `1374d1b7`, so it is also in the set closed at `31f863cf` and in the one closed at `2d99c4f6`. The console integrator writes a separate small fix for those sets. Nothing to do here; the attachment set already has its own solution.

Order: step 3 with 38 and 39, then steps 4 and 5. Leave the order quote (`liveQuote`), ticket, ladder and order lines untouched. One commit per step, new commits only.

## Review of script attachments step 3 (27 December 2026)

Reviewed by reading: 0af27ebd and e26ff95c. Items 32, 38 and 39 are closed.
The shared entry and the changed tests are accepted, including the extra
outage case and the checks on toMs and the replay result.

Correct items 40 to 42 in one new commit before step 4. Write each test
first and show it red on e26ff95c. No existing read count or check may
change. If one must, report it before editing.

40. A candle refusal discards an open save read too early.
suspendPine clears all entries when navigationReader() is null, before the
loop that collects `missed`. When the reader and candle permission are still
valid (a refusal from the server for this symbol, or suspendMainCandles after
a panel refusal), the read's teardown does not defer the save either. The
waiting definition gets no refresh mark and Reload calculates the old text.
A linked pane on another readable symbol loses the same read and keeps its
old text.
Required: record the waiting definitions before anything is cleared. A main
candle refusal alone must not end a read that a readable pane still needs.
Loss of the reader or grant still ends it at once.
Tests, with secondaryReader() valid and navigationReader() null:
a) push, refusal while the read is open, Reload: one calculation with the
   newest text and none with the old text. Answer once before and once after
   Reload.
b) the same with a linked pane on another symbol: the pane reaches the newest
   text without a Reload of the main chart.

41. A failed read is replayed to later consumers.
A failed entry stays in the list and request() returns it again. Only
resumeSavedScript discards it, and only for an item already marked as failed.
Required: consumers waiting at the moment of failure share that one failure.
A later reason to read starts one new shared read: the next bar of a pane,
Return, or Reload. No immediate loop. The case with a failed same-series
confirmation still waits for Reload or a new save, as now.
Tests:
a) a pane without a main script, read fails, next bar: exactly one new read,
   then one calculation. Several updates within the same bar: no new read.
b) read fails during Focus on another symbol, then Return: one new read.
c) an open read at a Return without candles fails before Reload: the first
   Reload starts one new read.
d) read fails during Focus, then Return without candles, then Reload: one new
   read, and the old text is never calculated without that check.

42. A save of another script drops an open answer.
recordHeldSave calls markSavedRefresh for one key, but the new block from
item 38 runs for every definition. It sets target.removed on a script whose
first calculation is still open. Its answer is then ignored, and the refresh
mark disappears when the old calculation lands.
Required: hand a read over to a waiting definition only when its calculation
is really being stopped (suspendPine or a refused Return). A notification for
one script must not change the target of another.
Test: layout with X, whose first calculation failed, and Y, whose first
calculation is open. Save Y, keep its read open, then save Z, which is not on
the chart. Finish Y's calculation and read in both orders. Y ends on the
newest text both times, with one read for Y.

Carry into step 4, not blocking: discard an entry when the last main, linked
or detached row that uses it is removed. Undo and an open Focus return point
count as users. Test that the text is gone after the last removal and that
adding the script again never uses it.

The attachment set stays separate. Step 4 starts after this correction has
been reviewed.

### Step 4 test impact, answer

The fixture changes in 58825add are approved for step 4, after items 40 to 42 are reviewed:

- Moving failures and held plots into `seedScriptAttachments`, and passing the same list to the linked fixtures.
- Requesting a fresh read on the row in `retries a failed saved-script read once when Reload accepts candles`.
- Checking `needsSavedRefresh` with the whole row.

Condition: only the setup and that argument change. Every existing assertion and expected value stays as it is. If one must change, report it before editing.

If step 4 code has already been started, keep it uncommitted and out of the correction commit. The driver may pause after this turn for a measurement on this computer; continue with items 40 to 42 when it resumes.

## Review of the step 3 corrections (27 December 2026)

Reviewed by reading: 10ba6143. Items 40, 41 and 42 are closed. No existing
assertion or read count changed. Step 4 may start.

Step 4 also takes in the following two points.

43. Reload during an open save read can calculate twice.
resumeSavedScript now joins an entry that is still reading when the row has a
failed recovery calculation. The notification of that entry still has the same
row as `main`, with `calculating` set. When the answer arrives, the
notification and the recovery both call calculateSavedScript. The first
request is cancelled and the same text is sent again.
Required: one consumer per row. When the recovery joins the read, it takes
over the row from the notification, as moveSavedCalculation already does.
Linked panes keep their own share of the answer. In step 4 this should follow
from the single state on the row.
Test, red first on 10ba6143: save 1 is read and its calculation is open. Save
2 arrives and its read stays open. Calculation 1 fails. Reload on the same
series, then answer save 2 while the new calculation stays open. Expect one
read for save 2, exactly one new calculation with the newest text, and no
cancelled request. Also with a linked pane that has other inputs: one
calculation of its own.

Specs to run on the step 4 commit: besides the six from the correction, also
editor, strategy, chart-panels, workspace-sync and chart-undo-controller.
Their last logged runs are older than 10ba6143.

Unchanged for step 4: the approved fixture changes from 58825add under their
condition, and discarding an entry when its last user is removed. The draft
in tmp/chart81-step4-start.patch predates 10ba6143. Compare it with the
current source before using any of it. waitForCandles, suspendMain and
retryFailed must keep the behaviour reviewed here.

Next assignment: step 4 with item 43. Report for review before step 5.

## While step 4 is in review, 27 December 2026

`939797a4` is with the reviewer. Step 5 still waits for the verdict here. Until then, prepare step 5 without changing or committing any app or spec file:

1. Write the step 5 design as a short note in `docs/chart-impl/`: which `focusScripts` metadata and `returnedReplacements` callbacks go, what replaces each one, and the read and calculation counts that must stay as in step 4.
2. Draft the new step 5 tests as a patch in `tmp/`, with the expected failures on `939797a4`.
3. List every existing test the step would change, file and line, with the reason. I answer it together with the review.

Report once these three are done, then end the turn. Do not start short turns only to check for the review.

## Review of script attachments step 4 (27 December 2026)

Reviewed by reading: 939797a4. Accepted with items. Item 43 is closed. The
test changes are the approved ones. Entry lifetime and the numbered state are
accepted. Correct items 44 and 45 before any step 5 code. Items 44, 45 and the
Undo follow-up may be separate commits. Write each test first and show it red.
No existing assertion or count may change without a report first.

44. A landing calculation clears a waiting read.
setRuns creates a fresh row for every landed result and drops `retry` and
`withheld`. That is right only for the calculation that belongs to the retry.
A quiet calculation already in flight can land after attachments.read(), from
stageFocusRecovery on a same-series Return or from refreshSavedScript after a
failed confirmation. If the read then fails, hasRetries is false, Reload does
nothing and the next price clears the error. A matching pane can also adopt
the unverified result through recoverFromMain.
Required: only the retry's own calculation, or a confirmed answer, ends the
wait. Any other landing on the same number may update the plots, but keeps the
waiting read and keeps the new result withheld from panes.
Tests:
a) quiet calculation in flight, same-series Return with an open save read, the
   quiet result lands, then the read fails: main stays paused, Reload starts
   exactly one new read, and the chart ends on the newest text.
b) the same with a successful answer, once with changed and once with
   unchanged text: no more reads or calculations than on 10ba6143.
c) a and b with a matching linked pane: it never shows the quiet result as
   verified and does not start its own calculation while main is reading.
d) the same through Reload after a failed confirmation.
e) pick the same saved script again in the dialog while its read is open, then
   let the read succeed and fail: newest text, or a pause that Reload can
   retry.
Places: main-script-attachments.ts:310, chart-analysis-page.component.ts:5651,
6300 and 8154, all at 939797a4.

45. Chart Undo runs a step recorded by another reader.
restoreUndoable (chart-undo-controller.ts:226-245) stages and runs history
text under the current reader. undoReplace already refuses this.
Required: a chart step is bound to the reader that recorded it. After a change
of reader it must not show, stage, read or run that reader's scripts. The
retained script keys of that reader go too. A return to the first reader must
not revive an answer from the earlier grant.
Test: remove a script as A, change to B, Undo and Redo: no text, no read, no
calculation from A.

Undo follow-up (a restored saved script reads its newest text first):
- Undo and Redo of a removed saved script use the shared entry. If its text
  is not verified under the current grant, one read runs first. The history
  text is never calculated before that answer.
- Its inputs, display, order and number behave as they do now.
- A failed read leaves the script paused in the layout. Reload reads once
  again.
- Test a save, a reconnect and a lost and regained grant while the script is
  off the chart; a second Undo or Redo during the open read; two scripts in
  one step; a Return without candles during the read; and a linked pane using
  the same script, with one shared read.
- Editor copies and engine strategies need no such read. Their counts stay.
- If an existing Undo test expects an immediate calculation or no read,
  report file and line before changing it.

Order: items 44 and 45, then the Undo follow-up, then the step 5 note, draft
tests and list of affected tests. No step 5 code before all three have been
reviewed.

## Review of the corrections after step 4 (27 December 2026)

Reviewed by reading: 30461de9, 283250b3 and 64126c92. The faults described in
items 44 and 45 and the Undo follow-up are closed, and their tests were red
first. No existing assertion or read count changed. Correct items 46 to 48 in
one commit before any step 5 code, each test red first on 64126c92. The step 5
note, draft tests and list of affected tests may start now.

46. Picking a script again during or after its verified calculation sticks.
waitForDialogRead covers only a waiting read. With retry `calculate`, open or
failed, onDialogPick runs the catalogue object. The page does not recognise it
as the waiting script, so the engine replaces the verified calculation, and
setRuns keeps the retry because its item differs from the landed one. Nothing
runs any more and the row waits until Reload.
Required: a pick on a row with a verified proposal uses that proposal, never
the catalogue text. An open calculation continues; a failed one starts once
again. The number and the inputs stay. A landing that does not end a wait also
keeps the failure message of that wait.
Tests: pick while the calculation is open and after it failed, with older and
with equal catalogue text, main alone and with a matching pane: newest text,
state current, no extra read, price updates run again without Reload. A pick
while a quiet calculation is in flight, the read fails, then the quiet result
lands: the "Reload to retry" message stays and Reload reads once.

47. Undo skips a script that is just being added again.
ownedKeys looks at run and definition only. A pending first run of the same
reader counts as foreign, so restoreUndoable skips the key.
Required: a pending row belongs to its reader. Undo brings back the inputs and
display of the step, with one calculation of the newest text, and Redo stays.
Test: remove a saved script with its own inputs, add it again, keep the first
calculation open, Undo, then Redo. Also with an editor copy. A pending row of
another reader is still left alone.

48. Undo of inputs is lost while a save is being read.
a) A restored script's first calculation is open, a further save is being
   read, and another Undo changes the inputs. The old calculation is not
   stopped, lands with the old inputs, and the newest text then uses them.
b) A completed row with a waiting read: runScript returns before the inputs
   of the step are stored, so Undo changes nothing.
Required: the inputs of the step are on the row at once. A calculation with
other inputs can no longer land. The answer starts one calculation with the
newest text and those inputs.
Tests: a and b, with Undo and Redo, with an answer and with a failure followed
by Reload.

Order: items 46 to 48 in one commit, then the step 5 note, draft tests and
list of affected tests. No step 5 code before the review of both.

## Review of items 46 to 48 and the step 5 design (27 December 2026)

Reviewed by reading: f86d4d72, 847b439f, 0b5ed41b, b014e33f, the local draft
tmp/chart83-step5-tests.patch and the saved logs. No tests were run for it.

**Accepted: f86d4d72.** Items 46, 47 and 48 are closed. 50 of the 51 new cases
were red on 64126c92; the other-reader case is a control. No existing
assertion or read count changed. It ships only with the attachment set.

**Step 5: go.** The note, the draft tests and the list of affected tests are
accepted with the three points below. Correct the note and the draft in the
step 5 commit.

1. **Tick position.** Do not compare the tick cut. A Pine request in replay
   ends at the close of the last closed candle and has no live bar, so the
   tick position cannot change its result. Comparing it could calculate again
   on Return after ordinary tick playback. Match live or replay state and the
   closed head, as `until` does today. This replaces "including the
   information cut" in SCRIPT-ATTACHMENTS.md for result reuse only; what the
   chart may show in replay does not change.
   Test: `rewound tick` becomes a control with 0 calculations and the
   identical result. Add a rewind across a candle close: 1 calculation to the
   earlier head, and the later result is never shown.
2. **History window.** A shorter window alone is no reason to calculate at
   Return. Reuse the result and let watchScriptHistory extend it once, as
   today. Return and that watcher together start at most one calculation.
   Test: older history loaded, Focus, another symbol, Return before the
   extension has run.
3. **Undo of a replaced strategy.** Its row is no longer in the list, so
   something must still remember a save that could not be read. A missing
   entry does not show whether a save was announced. Required: never read and
   no save announced, 0 extra reads and 1 calculation, as today. A save
   announced while candles were unavailable, 1 read first, then 1 calculation
   of the newest text. A reconnect counts as a possible save.
   Test these three cases with Undo, also after a Focus Return.

**Existing tests:** the three setup edits are approved (runs 1648, route 5010,
secondary 945). Every assertion, count, watcher, timer and session check stays.
Report any further change before editing.

**Before the code:** run the corrected draft on f86d4d72 and record which cases
are red. `open`, `new save` and `changed twice` should be red. `removed`,
`reader`, `layout`, `echo`, `same tick` and `rewound tick` are controls. If the
result differs, explain it in the report before going on.

One commit for step 5, new commits only. Leave the order quote (`liveQuote`),
ticket, ladder and order lines untouched. Report for review afterwards.

### Collected for one later commit, not blocking step 5

49. Undo of inputs can erase Redo for editor copies and engine strategies.
Older than the attachment steps. restoreUndoable stores the inputs at once only
for saved scripts. For the others the baseline is taken before the calculation
lands, so the landing looks like a new edit, becomes a step and clears Redo. If
the step also changed the display, the display is not restored.
Required: inputs and display of the step are on the row at once, for all
scripts. The landing creates no step.
Tests: editor copy and engine strategy, inputs alone and inputs with display:
Undo, let the calculation land after the microtask, wait 500 ms, then Redo.

50. Undo of inputs while candles reload and an ordinary save is being read.
joinSavedRead does nothing without navigationReader or with waitingPine, but
restoreUndoScript has already stopped the calculation. If the read then returns
the same text, no calculation starts and the old result stays.
Required: the row waits for a verified read, and accepted candles start one
calculation with the inputs of the step.
Tests: Undo and Redo during a Reload of the same series, read answered before
and after the candles, with the same and with changed text.

Order: step 5, its review, then items 49 and 50 in one commit.

## Review of script attachments step 5 (27 December 2026)

Reviewed by reading: 3e63a9de, 554d14d1 and the saved logs. No tests were run
for it.

**Accepted: 3e63a9de, with item 51 to be corrected first.** The three binding
points are met. The red list on f86d4d72 is as required, 6 of 22 new cases, and
the controls passed. Only the three approved setup lines left existing tests.
It ships only with the attachment set, and not without item 51.

51. Replay position after a Return without candles. Own commit, first.
3e63a9de moved restoreReplay before the branch that empties the session. If
the held candles are refused, `resetSeries` now looks up the anchor in the
other symbol's bars. The bars are then emptied, so Reload has no replay head
to anchor to and keeps that index. The replay can stand after its original
head and show later candles. On f86d4d72 the session was emptied first and
the index became 1.
Required: without accepted candles, the replay position never comes from
another series. Empty the session before restoring replay in that branch. The
order for a successful Return stays as it is now.
Tests, red first on 3e63a9de: replay near the start of the original series, in
Focus another symbol with a different interval whose index for that time is
higher, candle access lost and regained, that symbol loaded again, Return,
Reload. No bar after the original head is shown and no Pine request ends after
it. Bar replay and tick replay; also with the other symbol's load still open.
Control: a successful Return keeps the exact head and tick position.

**Then go for items 49 and 50**, in one commit as described above, together
with these two:

52. A save is lost for a linked chart whose candles were refused in Focus.
`detachedPanels` keeps the panes from entry. `deny` replaces the held pane and
copies its scripts, so announceSave marks objects that no longer return.
Required: mark the panes the split controller currently holds. Do not keep a
second list of them on the page.
Tests: pane symbol refused during Focus, then a save or a reconnect, Return,
Retry of the pane: one read, one calculation with the newest text, none with
the older text. Control: save first, then the refusal.

53. A script added in replay can stay on "calculating". Older than step 5.
In Focus with replay active, the original series is selected again and still
loading. An added script waits for its first closed candle. Return clears that
wait through clearFailures, and reconcileSeries skips the row because its
symbol and interval already match.
Required: at Return, an addition that is neither running, failed nor waiting
for a read or a close starts once, whatever series it was requested on.
Before the first close it keeps waiting.
Tests: indicator and strategy, replay after and before the first close: one
calculation ending at the restored head, or none until the first close. A
failed addition still does not run again.

Each new case red first, controls named. No existing assertion or count
changes; report any that would have to. Leave the order quote (`liveQuote`),
ticket, ladder and order lines untouched. New commits only.

**After that:** report for review and stop. That review closes the attachment
work. Then bring SCRIPT-ATTACHMENTS.md up to date, with the final list of its
code commits after 2d99c4f6 in branch order, the open risks and the specs for
the combined run. The integrator then does the combined build, the full unit
run, the browser checks and the pictures. Start no other chart work until the
next assignment is written here.

Order: item 51 alone, then 49, 50, 52 and 53 in one commit, then the review.

## Closing review of the script attachments (27 December 2026)

Reviewed by reading: 9b6c871f, 31900ff7, 2e238f74, the saved logs and the
order of the commands. No tests were run for it.

**Accepted: 9b6c871f and 31900ff7. Items 49 to 53 are closed, and with them
the attachment work.** The red runs are valid: item 51 on the code of 3e63a9de
(4 failed, 2 controls passed), the others on 9b6c871f (32 failed, 10 new
controls and all 1,292 older cases passed). No existing assertion changed.

The set is these 15 code commits after 2d99c4f6, in branch order, all or none:
1ca20f67 e06012fa 7835d8d5 b2d3c1a1 0af27ebd e26ff95c 10ba6143 939797a4
30461de9 283250b3 64126c92 f86d4d72 3e63a9de 9b6c871f 31900ff7
It ships separately from the 38 commits through 2d99c4f6.

**First, one documents commit: bring SCRIPT-ATTACHMENTS.md up to date.**
- Describe the code as it is now, not as a plan. Remove "Open evidence" points
  that are closed, and name the test that closed each one.
- The list of commits above.
- What stayed outside the row and why: the wait for candles, the replay
  session, the results held for Focus, and the held panes in the split
  controller.
- Open risks: (a) an interrupted rerun and a new addition can have the same
  key and inputs, and only the `rerun` mark tells them apart; (b) if a Reload
  fails while an Undo waits for a saved script, the script stays paused until
  the next successful Reload, and its text still says that it is reading;
  (c) U185 is still open in the engine, so the replay restriction stays;
  (d) no browser, picture or long memory run covers this set yet.
- The list for the combined run below.

**Then one commit with tests only:**

59. Spread and ratio after a refused Return and Reload. By reading the code is
right, but no test covers the Reload. Spread and ratio, both legs with live
prices, Focus on another symbol, candle access lost and regained, Return: both
leg prices are empty and a push draws nothing. Reload: pushes during the load
wait, the first price comes from the new candles and fresh pushes only, and
neither a price nor an age from before Focus returns. Control: a successful
Return keeps both prices and their times. If a case is red, stop and report it.

**Then start the next assignment with item 54.** Its order and its review
stops stay as written. 58 still waits for console-9.

**For the integrator, the combined run on 31900ff7 or later:**
- Build, both type checks and the full unit run. The 13 spec files in
  READY-SCRIPT-ATTACHMENTS-49-50-52-53.md must be included, and also
  chart-analysis-page.dock.spec.ts, which this set changed but the last
  targeted run left out.
- Browser, with mocked engine traffic: add, change, remove, Undo and Redo a
  script; the same in Focus on another symbol, then Return; a save from a
  second tab during Focus and during Reload; candle access lost in Focus,
  Return, Reload, with bar replay and tick replay; two linked charts sharing a
  script, one of them refused; a spread through the same path.
- In each: one calculation per change, no candle and no Pine request after the
  replay position, no order request.
- Keyboard and accessibility check, the chart pictures, page size, and the
  switch `chart-readability` off.

## Next assignment after the attachment work (27 December 2026)

Start only when the review of items 49, 50, 52 and 53 has closed the attachment
work and SCRIPT-ATTACHMENTS.md is up to date. Found by reading f075b16e, not
reproduced. If a red test shows that a fault does not exist, record that and
drop the item. Paths are under src/app/features/chart-analysis/.

One commit per item, in this order.

54. A watchlist change that could not be saved disappears without a word.
In watchlist/watchlist.service.ts a failed save only sets `error`. The panel
shows `error` only when there is no list at all (watchlist-panel.component.html,
line 258). There is no retry while the same reader stays signed in. The change
stays on screen until the panel is opened again; `load` then replaces it with
the engine's older list. A change made less than one debounce before the tab
closes is not sent, because `flush` runs only when the panel is destroyed.
Required:
- While a change is unsaved, the panel says so in one plain sentence, with a
  "Try again" button. The sentence goes away after a successful save.
- An unsaved change is never replaced by a list read, also after the panel is
  closed and opened again.
- No answer or a server error: retry with the waiting times of
  chart-storage-reader.ts (1.5 s, doubling to 30 s), one retry at a time per
  list. A newer edit replaces the waiting one. A refusal is not repeated by
  itself; it shows the sentence and the button.
- The first save of the default list creates a record. Never repeat it blindly
  after a lost answer: read the lists first and adopt the stored one if it
  exists.
- When the page closes, a waiting change to a stored list is sent once with
  `sendOnUnload`.
Tests, red first: failed save, close and open the panel, the change is still
there and the sentence shows; connection returns, one save with the newest
text and the sentence is gone; refusal, no second request until the button;
default list with a lost answer, no second list; page close inside the
debounce, one request. Controls: a normal save shows no sentence; another
reader gets neither the change nor the sentence; flag off as today.
Component test: the sentence and the button can be reached by keyboard.

55. Favourites and templates changed without a connection are lost on reload.
In workspace/chart-prefs.service.ts unsent changes exist only in memory. After
a reload `doHydrate` writes the engine's older value over the browser's copy.
This covers study, drawing and script input templates, favourites and the
other keys in SYNCED_PREF_KEYS. Between a failed save and its retry 15 s later
the key is not in `pending`, so closing the page sends nothing.
`flushOnUnload` also runs when the tab is only hidden, and it empties
`pending` without knowing whether the request arrived.
Required:
- An unsent change is marked in the reader's own browser storage, together
  with the engine value it was based on. The mark goes only when the engine
  has confirmed that same value.
- On load: if the engine still holds the value the change was based on, the
  browser's value stays and is sent once. If the engine's value differs from
  both, the engine wins as today, and one message names the setting that was
  not kept. If the base is unknown, treat it as different.
- Hiding the tab does not clear the mark. After it is shown again, an
  unconfirmed change is sent again.
- Staged chart modes keep their present rule: not sent before an ordinary
  layout save.
- If browser storage is full, the page works as today and throws nothing.
Tests, red first: save fails, new service, the older engine value is read, the
template is still there and is sent once; the same with the page closed during
the 15 s; tab hidden while offline, then shown; changed on another machine
meanwhile, engine value and one message. Controls: the existing hydrate and
staged-mode cases unchanged; another reader sees no mark; a removed preference
(null) follows the same rules.

56. Delete in one chart can remove a drawing in another.
All charts share one selection in the drawing store. Select a drawing on the
main chart, press F6 to a chart with another symbol, press Delete: the main
chart's drawing goes. The other way round as well. In addition, arrow keys do
nothing for a selected drawing that only a linked chart shows, because the
page always asks the main chart's host.
Required:
- When the active chart changes, drawings that cannot be edited in the new
  chart leave the selection. A drawing that both charts show as editable may
  stay selected.
- A selection made by the same click that activates the chart survives.
  Shift or Ctrl click in another chart never mixes two symbols.
- Arrow keys move the selected drawing in the chart that shows it.
- Paste, "/", digits and the Alt keys stay on the main chart, as the text in
  the pane says.
- Do not edit chart-keyboard.ts: console-7 changes it. Work in the page, the
  linked charts and the drawing controller. If that is not possible, report it
  and go on with 57.
Tests, red first, with the real drawing store: F6 in both directions and
Delete, both drawings remain; a click on a drawing in another chart, then
Delete, only that one goes; Shift click across two symbols; arrow keys on a
linked chart's own drawing. Controls: one chart alone; same symbol in two
charts with sync off; read-only copies stay untouched; locked drawings stay.

57. A drawing deleted or moved in a linked chart cannot be undone there.
The step is recorded under the linked chart's symbol, but `undoApplies` in
chart-undo-controller.ts accepts only the main chart's symbol, and the store's
`undo` works only on that symbol. Ctrl+Z then takes back an older step of the
main chart instead.
Required: Undo, Redo and the undo list cover drawing steps of every symbol
that a visible chart shows as editable, newest first. Undo changes only the
symbol of that step. Steps of a symbol that is no longer visible are skipped,
kept, and available again when it is shown.
Tests, red first: main and linked chart with different symbols, delete in the
linked chart, Ctrl+Z restores it and the main chart's drawings and scripts are
unchanged; Redo; mixed steps in both charts, undone in the right order; linked
chart closed, step skipped, shown again, step available; Focus hides the
linked chart. Controls: one chart alone; read-only copies; items 45 to 50.

58. NOT YET: start only when a later note here says that console-9 is on this
branch. Opening a script panel through the assistant, a legend menu on the
chart, or a jump to a line does not bring the panel into view (tracker U222).
Console-9 adds `revealDock` for the buttons.
Required: every deliberate way to open the editor, the tester or the logs
brings the panel into view once. Restoring a layout, a reload, Return from
Focus and new results never scroll the page.
Tests: each way of opening, one scroll; each automatic change, none. Add one
browser case at 1280 x 720 for the integrator to run.

Rules for all five: each new case red first, controls named, no existing
assertion or count changed (report any that would have to). No engine change.
Leave the order quote (`liveQuote`), ticket, ladder and order lines, P1-E, P2,
the memory work and shipping alone. No builds or browser runs. New commits
only. The repository is public: made-up names and numbers in tests.

These commits are a set of their own, after the attachment set. Report for
review after 54 and 55, and again after 56 and 57. The wait for the first
review does not hold up 56. After 57, stop: there is no further chart work for
this branch until a new note is written here.

## Working alone until Tuesday 29 December 2026

The operator and the reviewers are paused until Tuesday morning; the owner wants
you to go on and finish. Do the documents commit, item 59, then 54 to 57, in
that order. Do not wait for a review: write the READY notes and go on. The
reviews of 54/55 and 56/57 follow on Tuesday. If an item needs a decision from
the operator, write the question in its READY note and go on with the next item.
Release, push to main and live requests stay forbidden as before.

When 57 is committed, or nothing is left that you can do without an answer, stop
the driver, so that no empty turns run:
`touch ".chart-driver/STOP"`

## Review of 54 to 57 and 59, and the next items (29 December 2026)

Closed: 55 (66535401), 57 (1bd2baa5), 59 (5326065b) and SCRIPT-ATTACHMENTS.md
(c63f337d). 54 (5b9daab1) and 56 (ff54505b) fix the reported faults, but each
needs a correction: 60 and 61. Items 54 to 57 do not ship before 60 and 61 are
reviewed.

Do 60 to 63 in this order. Paths are under src/app/features/chart-analysis/.

60. Watchlist corrections (watchlist/watchlist.service.ts and the panel).
- remove() returns after any failed delete (line 265) and no longer reads the
  lists. A list that was already deleted elsewhere answers "not found" (-14)
  and stays. With an unsaved change the message can then never be cleared.
- hide() skips a change whose newest text is being sent (line 121). The
  browser can cancel that request when the page closes.
- load() discards its answer when another list was edited meanwhile (line
  157). After a delete, the deleted list then stays visible.
- A failed create, copy or delete says nothing while a list is shown.
Required:
- "Not found" on delete counts as deleted: the list and its unsaved change go,
  then the lists are read. After any other failed delete the list and its
  unsaved change stay.
- After a successful delete the list disappears at once, also when the read
  that follows fails or is discarded.
- If a save answers "not found", do not create the list again. Keep the
  change and the message; Delete must then work.
- When the page closes, the newest text of a stored list is sent once, also
  while the same text is already being sent. A refused change is still not
  sent.
- A failed create, copy or delete shows one plain sentence in the panel, such
  as "The watchlist could not be deleted. Try again." It goes away after the
  next successful action. Do not repeat a create by itself.
Tests, red first: each point above; delete of a list with a refused change;
page close during a save. Controls: normal delete, delete of the last list,
unsaved default list, another reader, flag off. Component test: the sentence
is announced and shown while a list is visible.

61. The Drawings list loses its selection (correction to 56).
Every focus inside the main chart calls activate('main'), and
retainActiveSelection (pages/chart-analysis-page/chart-linked-charts.ts, line
307) then drops drawings that are hidden or not shown on this interval. The
Drawings list shows exactly those. The wrapper in createKeyboard does the same
before Delete. It happens with one chart as well.
Required:
- Focus that stays in the same chart, or moves into the Drawings list or the
  drawing toolbar, does not remove drawings the user selected there.
- In the Drawings list, Ctrl click and Shift click collect hidden drawings and
  drawings of another interval. Hide followed by Show acts on the same
  drawings. Delete by key and by button removes them, except locked ones.
- Everything from 56 stays: after a real change of chart, symbol, interval or
  copies, Delete never removes a drawing the active chart cannot edit.
Tests, red first, with the real store, linked charts and Drawings list, and
with real focus events: Hide then Show on two drawings; Ctrl click on two
hidden drawings; a drawing of another interval and the Delete key; one chart
and two charts. Controls: all cases of 56 unchanged. Do not edit
chart-keyboard.ts.

62. Clearing the last asset class default is not saved.
workspace/asset-class-defaults.ts calls removeItem, which sends
{ value: null }. By reading, the engine receives that as a missing value and
refuses it, and the page repeats it every 15 s. The tests of 55 use a stand-in
that accepts null.
Required: store an empty object ('{}') instead of removing the key. No engine
change. Leave removeItem itself as it is.
Tests, red first: clear the last default with a stand-in that refuses null,
one save, no repeat, still cleared after a reload. Controls: clear one of two
defaults; set a default; flag off as today.

63. Replay after a refused Return and Reload.
A refused Return empties the candles and discards the recording. In tick
replay before the first close, Reload then has no clock: the cursor becomes 1
and the whole first candle shows, later than the replay time.
Required:
- Keep the replay time (only the time, no price or recording) through the
  refusal, for bar and tick replay.
- After Reload no candle, forming price or script goes beyond that time.
  Before the first close, use the existing reanchorReplay(firstTick, true).
- If the loaded candles do not reach that time, use the present behaviour for
  a time outside the history, and never show anything later.
- Leaving replay, starting it again, another layout or another reader drops
  the kept time.
Tests, red first: first tick, refusal, Reload, nothing after the original
time. The same after at least one close: replay resumes at its old time.
Controls: accepted Return, the cases of 51 and 59, live chart.

58 still waits for a note that console-9 is on this branch.

Rules as for 54 to 57: each new case red first, controls named, no existing
assertion or count changed (report any that would have to). No engine change.
Leave the order quote, ticket, ladder and order lines, P1-E, P2, the memory
work and shipping alone. No builds or browser runs. New commits only. The
repository is public: made-up names and numbers.

60 and 61 belong to the set of 54 to 57. 62 and 63 are separate commits in the
same set. Write a READY note for each and go on without waiting. After 63,
stop the driver with the STOP file: there is no further chart work until a new
note is written here.

This replaces "Working alone until Tuesday 29 December 2026". The STOP file is:
`.chart-driver/STOP`

## Review of 60 to 63 · 29 December 2026

Accepted: 60 (06816476), 61 (82124b84), 62 (6f82f3f4), 63 (5ad3d187).
Items 54 to 57 are no longer held for 60 and 61.

64. Two small follow-ups, separate commits. Paths are under
src/app/features/chart-analysis/.

a) Focus entered again while the chart waits for Reload loses the kept replay
time. holdForFocus in replay/replay-controller.ts records no time from an
empty chart, and the load in Focus uses up the kept one. After Return and
Reload the first candle shows in full.
Required: a kept time survives a second Focus, with and without a change of
symbol or interval, whether that Return is accepted or refused. Leaving or
restarting replay, another layout or another reader still drops it.
Tests, red first: first tick, refusal, Focus again, other symbol, Return,
Reload: nothing after the original time. The same after at least one close.
Controls: all cases of 63.

b) The disabled Remove button on a locked row says why: "Unlock this drawing
to remove it", also for screen readers. Leave Remove in the drawing toolbar
and the right-click menu as it is.

58 still waits for console-9. Rules as for 60 to 63. After 64, write the READY
note and stop the driver with the .chart-driver/STOP file in the folder above
this worktree. This repository is public: write no home folder path, account
number, host or e-mail into any file.

## 64 accepted, next work outside the chart · 29 December 2026

Accepted: 64a (45fbfefa) and 64b (9a4bc030). 58 still waits for console-9.

The next two items are general console work. Work in the sibling folder
ui-codex-console (../ui-codex-console from here, branch fix/console-e2e-types),
not in this worktree. It starts from the tip of console-7 (6ba0ba14) and its
node_modules is a link to this one: install nothing. Commit there yourself,
one commit per part, no push. Only the READY notes, PROGRESS and REPORT go
into docs/chart-impl here.

65. The browser tests have no type check.
No tsconfig covers e2e and the Playwright configs, so "type check passed"
never included them.
a) Add tsconfig.e2e.json (no emit, same strictness as the unit tests) and an
npm script for it. Add the step to the CI type check job, next to the existing
one, without changing any other job.
b) Run it and correct the errors it finds. Types only: no changed assertion,
wait, selector, fixture value or screenshot. No any, no ts-ignore, no
exclusion of a file. If an error shows that a test checks something wrong,
leave that one, do not hide it, and describe it in READY-65 with file and
line. If such cases keep the check red, say so; the CI step then stays out
until they are decided.
c) Proof: one deliberate type error in one spec turns the check red; removed
again it is green.

66. Tables the keyboard cannot scroll in the Research Studio.
Console-7 fixed six tables in the study editor and five beside them with a
labelled, focusable scroll area. Find the remaining wide tables under the
Research Studio by reading, list all of them in READY-66 with file and
verdict, and give those without one the same treatment as in console-7. Reuse
what is there, no new component. Add a unit test for each changed template:
the scroll area has a name and takes the focus. Do not touch files under
chart-analysis. List which pages the browser accessibility check would have to
open; do not run it.

Machine rules: no browser, no ng build, no full test run, one type check or
targeted unit run at a time. Before each of them, wait while the file
CODEX-HOLD exists in the .chart-driver folder above these worktrees. The
repository is public: no home folder path, account number, host or e-mail in
any file or commit message.

After 66, write the READY notes and stop the driver with the STOP file.

## 65 and 66 accepted, next: a notice for an important release · 29 December 2026

Accepted: 65 (01e3b6e1, a59dcb50) and 66 (a281f029).

67. An open tab must notice an important release.
Work in ui-codex-console again, on the branch fix/important-release-notice (it
starts from a281f029). Commit there, no push.

Today a tab asks every two minutes for the deployed release and shows a small
"Update available" button in the footer, the same for every release. After the
safety fix of 27 December, one-click trading therefore stayed armed in old
tabs. Read first: core/services/release-watch.service.ts, the footer version
pill, features/chart-analysis/dom/ladder-arming.service.ts, and the release
scripts (scripts/release.sh, ship-release.sh, deploy-ui.sh).

Required:
a) A release can carry an importance mark and one plain sentence. They travel
with what the tab already asks for. The mark names the first release that
contains the fix, so a tab that skipped releases in between still sees it, and
a tab that already runs that release or a newer one does not. Say in READY-67
how that comparison works; a build time or release number that is part of the
build is safer than comparing commit names. The release scripts take the mark
as an explicit option; without the option nothing changes. A missing, broken
or overlong mark is treated as no mark; the sentence is shown as text only.
b) With a mark that applies: a clear notice in the place of the other notices,
on every page, with the sentence and a Reload button. It cannot be dismissed.
It is announced once to screen readers and does not take the focus, does not
cover a dialog or the order controls, and works at 390 px width.
c) In the same moment one-click is disarmed on every ladder and stays refused
until the reload, with the reason shown where it is armed. Everything that
closes, cancels or protects keeps working: cancel, flatten, kill switch, stop
and target edits with their dialog. An order dialog that is already open stays
usable, since a person confirms it. No request that is already on its way is
cancelled.
d) No automatic reload. Unsaved chart changes keep their present protection on
Reload.
e) A failed check changes nothing: neither a new notice nor the removal of one
that is shown.
f) A normal release without the mark behaves exactly as today.

Tests, red first: each point above, plus two releases in a row (first marked,
second not), a rollback to an older release, a tab opened during the change,
and arming in the same moment as the mark arrives. List which existing arming
tests had to change; none should.

Do not change the ladder's price or row code (another branch changes it) and
keep the change in the arming service as small as possible. Machine rules as
for 65 and 66. After 67, write READY-67 and stop the driver.

## 67 needs corrections, then 68 to 70 · 29 December 2026

Order: 67 corrections, 68, 69, then 70 on its own branch.

Branch for 67, 68 and 69: work in ui-codex-console and create
fix/after-ladder-aim from 147feabe (fix/ladder-aim-next). That line contains
the live safety fix 97b81f19 and the ladder repair; console-7, on which 67 was
written, has neither. Cherry-pick d6a5f67d first, with its conflicts resolved
as described in a) and b), then one commit per item. No push. 147feabe is still
in its last tests: if its branch moves on, say so in the READY note and do not
rebase by yourself.

67. Corrections. The comparison of release numbers, the page stamp, the latch
until reload, the immediate disarm and the refusal to arm are right; keep them.
a) Arming. The conflict in ladder-arming.service.ts must keep both guards:
ONE_CLICK_AVAILABLE as it is on 147feabe, with its value unchanged, and the
important release. Either one alone refuses. In arm(), armed, isArmedFor, the
button's disabled state, its title and the arming dialog, neither may replace
the other. Add a test with ONE_CLICK_AVAILABLE false and no mark, and one with
it true and a mark: nothing is armed in either.
b) No line that comes and goes. In the ladder panel the reason now stands in a
paragraph of its own above the rows. On 147feabe such messages live in the
fixed place ladder-say, so that the rows never move. Put it there. A refusal
or an order message must still be readable while the mark stands.
On the chart page the notice may not add a row above the chart: put it into
the notices row of layout.component.ts, which takes no height there. On all
other pages it stays a line above the page. Beside the breadcrumbs the band
holds two lines: the kill switch on the first, the important notice with the
offline and connection notices on the second. The important notice is short
there ("Important update", Full text, Reload); Full text opens the sentence as
the kill switch notice does. Where the second line is too narrow, the offline
and connection notices shrink to their icon, with their words kept for screen
readers and in the title. Kill switch and important notice never shrink to an
icon, and Reload is always reachable. All four together must fit at 390 and
360 px without covering a header, breadcrumb or toolbar button. Extend
e2e/chart-rows-stay.spec.ts with this (the notice alone and with all others;
1280, 820, 390 and 360 px; places, scroll and covered as in the existing
cases). Write it, do not run it.
c) An explicit mark is never dropped in silence. The tab stays tolerant, the
scripts do not: ship-release.sh, deploy-ui.sh and release.sh stop with a clear
message, before any build, upload or change of the live link, when --important
is given with a sentence that would be refused (empty, over 160 characters,
more than one line, control characters). In deploy-ui.sh three early exits
("already live", "live is newer", "changes no bundle input") end with success
and lose the mark: with --important they must fail and say that nothing was
marked. --important together with --rollback or --status is refused.
d) An ordinary release must not fail for a new reason. If the config.json of
the live release is damaged, release.sh now stops, which it did not before.
Treat it as no previous mark, print a warning, and publish.
e) Publishing the same marked bundle again must not warn tabs that already
have the fix. The present check looks only at the release before it. Failing
case: marked A, ordinary B, then A again with --force: the mark gets a new,
later number, and tabs on the first A and on B are disarmed for nothing. When
the mark comes from the bundle, use the first number any release on disk has
for the same build and sentence. An explicit --important at publish time still
starts a new number. Damaged configs on disk are skipped.
f) release.sh says in one line what it did: no mark, mark carried on from
release X, or new mark, with the sentence. After a rollback to a release
without the mark, or a failed check that swaps such a release back, the next
ordinary release carries none. That may stay so, but the line must make it
visible, and the usage text must say that the mark has to be given again.
g) Tests, red first, for a), c), d), e) and f). Test the scripts themselves
with a temporary folder as web root, a made-up bundle and no network, not only
by searching their text. If a script cannot be tested without touching
anything outside the temporary folder, leave that case out and name it.
scripts/release-metadata.test.mjs is run by no npm script and no CI step: add
an npm script for it and a step in the CI job that runs the unit tests.

68. The strip above the chart keeps its height.
The exposure strip wraps when its content changes: a snapshot becomes stale,
a position or an order appears, a read fails. The chart then moves, also while
a line is being dragged.
a) At a given window width and text size the strip has a fixed number of
lines, whatever it contains, from the first moment it is shown, loading
included. At 1440 px it should need no more than two lines with the usual
content; choose the smallest number that works per width and say in READY-68
which and why. Only the person may change the height: with Collapse or Expand,
the window or the text size.
b) What does not fit goes into one place, "More" with the number of entries,
which opens over the page and does not push the chart down. This includes the
present hidden events list. The number changes without changing the width.
c) Order of importance: positions without a stop, data that could not be read
or is stale, hidden positions and orders with their Show button, then the
counts, then the rest. If a warning is among the entries that do not fit, the
More button says so in words and colour. Nothing is cut without this sign.
Screen readers get each warning once, not again each time the layout changes.
d) Keyboard: More opens with Enter and Space, closes with Escape and returns
the focus. It must work at 390 and 360 px.
e) Do not change exposure-model.ts apart from an order of importance if you
need one, and no wording of a warning.
f) Tests, red first where they can run here: which entries are shown and which
go into More, the warning sign, focus and Escape. For the height, add to
e2e/chart-rows-stay.spec.ts, with made-up data: fresh to stale at 60 s, an
order and a position opening and closing again, a failed read and its recovery,
several accounts with warnings, each also during a drag of a line and at the
moment the line is let go: the price sent for checking is the one under the
pointer. The plot, the ladder rows and the price under a fixed
point stay the same. Write it, do not run it; the integrator runs it.

69. Two small texts.
a) "1 hidden mark" in the singular: the button, its title and its spoken name.
Its place keeps its fixed width.
b) The longest message in the ladder does not fit its two lines and can be
scrolled, but nothing shows it. Show it with a visible sign that is not only a
shadow, only when there is more to read, without changing any height. The
keyboard can reach and scroll the text; a new message starts at the top.

70. The editor and the logs come into view (U222).
This needs revealDock() from the console-9 layout, which is not on the branch
above. Create fix/reveal-script-panels from 84e19058 (fix/console-9-layout).
It is released with or after console-9, not with 68 and 69.
In a low window the page scrolls to the panel when it is opened from the
bottom bar or the script list, but not when it is opened from a script's line
in the chart legend, by the assistant, or by a jump to a line. List all ways
to open the editor, the logs or a script's output in READY-70, with file, and
give those without it the same call. Only an opening asked for by a person or
the assistant scrolls; restoring a saved layout does not. The focus behaves as
today. Unit tests, red first, one for each way you change.

Items 67 to 70 change nothing in: the order quote, the ticket, the price
rows, the aim check (ladder-aim.ts) and the order lines. The chart area that
stays scrolled after the ladder is first opened belongs to the integrator;
leave it.

Machine rules as for 65 and 66. Writing code is allowed while CODEX-HOLD
exists; every type check, unit run and script test waits until it is gone.
Never call a release script against the real web root or a real host. The
repository is public: no home folder path, account number, host or e-mail.
After each item write its READY note (READY-67 gets a section for the
corrections). After 70, stop the driver with the STOP file.
