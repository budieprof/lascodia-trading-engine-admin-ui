# Lascodia Admin UI — Development Guide

## What this is

The operator console for the Lascodia Trading Engine. Angular 22 (standalone components,
signals, `@ngrx/signals` stores), Tailwind v4 + SCSS tokens, ag-grid + echarts, ~466 TS files
across 65 feature folders under `src/app/features/`.

It is a **live trading console**, not an internal dashboard: it places orders, trips kill
switches, flattens positions and edits engine config against real money. Treat a broken page
here the way you'd treat a broken page in the engine.

Backend: `../lascodia-trading-engine` (.NET 10, Clean Architecture + CQRS). Engine schema
changes can break this UI silently — see **Talking to the engine** below.

## Deployment — read this before "just refreshing the page"

**The live console is a compiled release served off disk. It is NOT `ng serve`.**

Editing source changes nothing that an operator sees until you publish. That decoupling is the
whole point, and it is new as of **2026-09-19** — before that Caddy proxied the dev server, so
every save hot-reloaded the console someone was trading from.

```bash
./scripts/release.sh publish      # build → stamp → stage → atomic swap → verify
./scripts/release.sh status       # what is live vs what is checked out
./scripts/release.sh list         # releases on disk, live one marked
./scripts/release.sh rollback     # previous release (or name one explicitly)
```

`npm run release`, `release:status`, `release:list`, `release:rollback` are the same thing.

**Production (mac2) never builds the bundle (since 2026-11-17).** `ng build` there peaks at ~3.6 GB of node and mac2
kernel-panics under memory pressure. The dev laptop builds and ships, mac2 only publishes — the engine's
`ship-image.sh` / `deploy-engine.sh` pattern:

```bash
scripts/ship-release.sh                  # laptop: clean worktree of origin/main → npm ci → ng build --configuration production
                                         # (heavy lock) → lascodia-admin-<sha8>.tar.gz + .sha256 → mac2:~/lascodia-prod/state/ui-bundles
scripts/ship-release.sh HEAD --unpushed  # build BEFORE pushing; the deploy then publishes at once
```

Push to `main` → mac2's runner runs `scripts/deploy-ui.sh <sha>` (copied out of that commit): skips commits that change
no bundle input since the live one, waits ≤ 30 min for the bundle (none → exit 1, live untouched), checks the commit out
(feature flags come from its `public/config.json`) and runs `release.sh publish --bundle <file> --expect-sha <sha>`
(checksum + manifest sha checked; stamp → swap → verify → auto-restore exactly as before). Rollback is unchanged
(`release.sh rollback`, or workflow_dispatch action `rollback`). Fallback, OFF by default: workflow_dispatch
`build_on_host`, or repository variable `UI_BUILD_ON_HOST=true` (builds on mac2 the old way).

### Topology

```
public internet
  └─ https://app.codiapay.com
       └─ cloudflared  (LaunchDaemon, RunAtLoad)
            └─ Caddy :8080   /opt/homebrew/etc/Caddyfile   (root LaunchDaemon, RunAtLoad)
                 ├─ /api/*    → engine :5081   (also the SignalR hub /api/hubs/trading)
                 ├─ /health*  → engine :5081
                 └─ /         → static files from
                                /opt/homebrew/var/www/lascodia-admin/current
```

```
/opt/homebrew/var/www/lascodia-admin/
  releases/20260919-114149-092a9ca/   ← one per publish, never mutated
  current -> releases/20260919-114149-092a9ca
```

`publish` swaps `current` with `rename(2)`, so a request sees either the whole old release or
the whole new one, and going live needs **no Caddy reload**. Rollback is the same swap in
reverse; the last 5 releases stay on disk.

No Node process is in the serving path, so the console survives a reboot on its own. Previously
it hung off one hand-started `npm start` — orphaned since 9 Sep 2026 and gone after any reboot.

`Caddyfile` in the repo root is the **reference copy** of the `:8080` site. The file Caddy runs
is `/opt/homebrew/etc/Caddyfile`, which also carries an `app.codiapay.com:443` LAN fast path used
only by EA instances on other machines. Keep them in sync by hand; `caddy reload --config
/opt/homebrew/etc/Caddyfile` applies changes with no downtime.

### Invariants

These are not preferences; violating them breaks something real.

- **`ng build --configuration production` is the deploy gate.** It is the only check that catches
  bundle budgets and prod-only AOT errors — `ng serve`, `npm test` and `test:components` all pass
  while it is red, which is how it stayed red for three days in Sep 2026. `release.sh publish`
  runs it first and aborts on failure. Never publish around it.
- **Verify a deploy by an identity unique to the DEPLOY, not the commit.** Each release stamps a
  unique `releaseId` into its own `config.json`; after the swap the script re-reads `config.json`
  _over HTTP_ and refuses to report success unless the origin serves that exact release. An
  earlier version compared the git SHA — two publishes of one commit share a SHA, so it passed for
  exactly the three deploys that never went live.
- **Never swap a symlink-to-a-directory with `mv -f` on macOS.** BSD `mv` follows it and moves the
  new link _inside_ the old target (`releases/<old>/.current.NNN`). Use `rename(2)`
  (node `fs.renameSync`); it never follows the final path component. macOS `mv` has no GNU `-T`.
- **`/health*` must keep its own Caddy block.** With a static SPA catch-all, losing it means
  `try_files` answers `/health` with `index.html` and HTTP 200 — so every EA reads a dead engine
  as healthy and the dead-man switch never fires. That is strictly worse than the 404s this block
  was originally added to fix.
- **Releases bake `apiBaseUrl: ""`** (same-origin). A browser arriving through the tunnel cannot
  reach `localhost:5081`. Override per publish with `API_BASE_URL=... npm run release`.
- **A green build proves nothing about whether a page renders.** Drive it in a browser
  (see **Verifying in a browser**).

### Content-Security-Policy and HSTS

The CSP is ENFORCED at the edge (installed Caddyfile, verified on every sidebar route 2026-09-19). Since the gaps program
security review (2026-11-01) the production build emits **no inline script** (`angular.json` production
`optimization.styles.inlineCritical: false` — the critical-CSS inliner's one-line `<script>` that flipped
`media="print"` stylesheets was the only one), so `script-src` can drop `'unsafe-inline'`: the engine repo's
`deploy/caddy/Caddyfile.security.diff` does that and raises HSTS to one year + includeSubDomains. Order matters: publish
this release FIRST, then apply the Caddy diff — a bundle with the inline script under the new policy keeps its
stylesheets on `media="print"` (an unstyled console). Residue: `style-src 'unsafe-inline'` (Angular component styles).
Never add an inline `<script>` or `on*=` handler to `src/index.html`. `docker/security-headers.conf` carries the same
policy for the container image and is included in every nginx location (nginx drops inherited `add_header`s in a block
that sets its own).

The `Dockerfile` + `docker/nginx.conf` path (nginx-unprivileged, uid 101, **port 8080**) still works and is kept
current, but it is not how this deployment runs.

## Development

```bash
npm start        # ng serve on :4200 — yours to break, reaches nothing live
npm run build    # production build → dist/lascodia-admin/browser/
npm test         # vitest, one-shot
npm run lint     # eslint
npm run format   # prettier --write src/**/*.{ts,html,scss,json}  (format:check = the CI gate)
```

**Formatting has ONE scope: `src/**/*.{ts,html,scss,json}`** — `npm run format`, `format:check` (a blocking CI step) and
the pre-commit hook (lint-staged: `eslint --fix` on staged `*.{ts,html}`, `prettier --write` on staged files in that
scope) all use it with `.prettierrc`. Two rules keep it safe: **`htmlWhitespaceSensitivity: "strict"`** — in the default
`css` mode Prettier adds or drops whitespace at the edges of block / inline-block elements (`>Save</button>` →
`> Save </button>`), and Angular keeps that whitespace in the DOM (`textContent`, specs); strict never does. And **two
passes** (`npm run format` and the hook both run Prettier twice): one pass is not idempotent on some inline templates.
Where even strict mode would add a space before a control-flow block (`{{ x }}@if (…) {`), the node carries
`<!-- prettier-ignore -->` (Angular drops template comments) — keep those. The tree was formatted once on 2026-12-25 (U30; the commit is listed in
`.git-blame-ignore-revs` — `git config blame.ignoreRevsFile .git-blame-ignore-revs`). Before that, about 900 `src` files had
never been formatted and the hook also ran Prettier on Markdown, so it rewrote unrelated lines of whatever shared file
was staged and agents committed with `--no-verify`. Don't: the hook now only changes what you wrote. A branch cut before
the format commit merges main with `scripts/merge-format-baseline.sh` (skips the format commit's hunks by re-running
`npm run format` on the merged tree) instead of resolving formatting conflicts by hand.

**A `<select>` shows its value with `[appSelectValue]`** (`shared/directives/select-value.directive.ts`), never `[value]`, when
its options come from `@for` / `@if` or have a bound `[value]`: the browser drops a value set before the options exist and
shows the first option, while the component uses another. `select-value.guard.spec.ts` fails on it.

**Visual baselines are Linux renders — check and refresh them in Docker, not on macOS.**
`e2e/__screenshots__/v2-pages.visual.spec.ts/` (14 pages) diff against macOS font antialiasing, so
`npx playwright test e2e/v2-pages.visual.spec.ts` fails natively on the laptop. With no hosted CI:

```bash
scripts/visual-linux.sh            # check against the committed baselines (exit 1 on any diff)
scripts/visual-linux.sh update     # regenerate them (--update-snapshots), then review before committing
```

It runs the spec in `mcr.microsoft.com/playwright:v<lockfile version>-noble` (Ubuntu 24.04, as the
CI jobs) with `CI=1`, under `/tmp/lascodia-heavy.sh`; `node_modules` and `.angular/cache` are Docker
volumes per checkout, so the Mac's own `node_modules` is never touched. Needs ≥ 9 GiB for Docker (`ng serve` was OOM-killed at 6).
On a diff, `test-results/` holds expected / actual / diff PNGs — look at each one side by side before
an `update`: a redesign is a reason to refresh, a broken page is not. Text renders in the image's
fallback font (WenQuanYi Zen Hei, no bold face — `e2e/support/console-session.ts` blocks Google Fonts
on purpose so runs are identical), so the shots catch layout, not weight. Baselines refreshed
2026-12-23 on linux/arm64 (Apple silicon); a hosted x86_64 runner may differ slightly — if one comes
back, check there first and refresh from it if needed (`VISUAL_PLATFORM=linux/amd64` emulates it).

`ng serve` reads `public/config.json`, which points at `http://localhost:5081` for local dev.
That file is the source of truth for **feature flags**; `release.sh` copies them into each
release verbatim, so a flag change ships on the next publish.

## Runtime configuration

The bundle is environment-agnostic. At boot the app fetches `config.json` _before_ bootstrapping
and provides it via the `RUNTIME_CONFIG` injection token
([src/app/core/config/runtime-config.ts](src/app/core/config/runtime-config.ts)).

`loadRuntimeConfig()` copies only **known keys** — a new config field is invisible to the app until
it is added both to the `RuntimeConfig` interface and to that copy. It falls back to
`environment.apiBaseUrl` on any fetch/parse failure, so a malformed `config.json` degrades to
localhost rather than a blank page.

## Talking to the engine

- Base: `/api/v1/lascodia-trading-engine/...` (same-origin in a release; `localhost:5081` in dev).
- Responses are wrapped in the engine's `ResponseData<T>` envelope — unwrapping lives in
  `src/app/core/api/`. Don't hand-roll it per feature.
- **Paged endpoints take criteria in a NESTED `filter` object.** Sent flat they used to be
  discarded in silence — HTTP 200, well-formed rows, page 1 of the _entire unfiltered table_. The
  engine now rejects a flat _filter field_ with `responseCode -12` naming the offending members,
  but an unknown member that isn't a filter field is still ignored. Also pass `sortBy` /
  `sortDirection` explicitly: the default sort is ascending, which is why "no filter" once looked
  like "the data stops in 2025".
- SignalR: one shared connection to `/api/hubs/trading`
  ([src/app/core/realtime/realtime.service.ts](src/app/core/realtime/realtime.service.ts)).
  Events are dispatched by method name — a server event not in `REALTIME_EVENTS` never reaches the
  UI, which is the usual reason "the page doesn't update live". Warm chart sessions' `scriptFrame` comes on
  a SECOND hub, `/api/hubs/scripting` (`core/realtime/scripting-realtime.service.ts`, connected only while a
  session is subscribed): the engine may serve `scripting/*` from another process (SS-I4).
- When an engine change crosses the wire, re-run the engine repo's
  `integration-tests/contract-test`.

## Sign-in, organisations and permissions (multi-tenancy W3)

- **Two sign-in modes, one flag.** `config.json` → `featureFlags.bffAuth` (only `true` or
  `{ "enabled": true }` turns it on; `core/auth/auth-mode.ts`). Off (default): today's Admin /
  Operator forms, JWT in `sessionStorage`, bearer header. On: one "Sign in" button to the engine's
  BFF (`/bff/login` → Keycloak), the session from `GET /bff/session` in an app initializer, cookie-only
  calls with `X-CSRF-Token` on unsafe methods (`csrf.interceptor.ts`; a `-403-csrf` re-reads the
  session and retries once), SignalR on a single-use `?ticket=` (WebSockets, negotiation skipped —
  `realtime/hub-auth.ts`), sign-out via `POST /bff/logout` → Keycloak, idle sign-out ON from the
  session's `idleTimeoutSeconds` (judged across tabs). `AuthService` is the one surface for both.
- **Gate by permission key, never by role.** `core/auth/route-access.ts` is the ONE table the route
  guards (`canAccessPath('orders')`) and the sidebar read — a new page gets an entry there (its read
  endpoint's key, from the engine's endpoint map), a sub-page adds to its parent. In templates use
  `*lscCan="'iam.grants.manage'"`; in code `auth.hasPermission(Permission.X)`. A session without
  permissions sees nothing privileged — there is no "roleless = full access" fallback any more, so a
  component spec that shows privileged controls must provide them (`core/testing/auth-test-double.ts`).
- **Permission keys are generated.** `docs/permission-catalog.json` is a copy of the engine's;
  `npm run permissions:generate` writes `core/auth/permissions.generated.ts` (`permissions:check`
  fails when stale). A key the console uses that leaves the catalog breaks the typecheck — on purpose.
- **Catalog v2: tiers are deprecated, specific keys gate.** The engine moved its sensitive endpoints
  off `access.*` onto specific keys (`EndpointPermissionMoveTests.Moves` in the engine; engine-wide
  writes are `platform.*`, honoured only in House and for staff). Gate a page on its read's key and an
  action on its write's key (e.g. Kill Switches page `engine.killswitch`, Disengage
  `engine.killswitch.release`). Put `<app-mfa-hint [permission]>` beside an action whose key is
  `stepUp`; role editors show the flags with `<app-permission-flags>`. A page whose save can answer
  `-202-approval` must not report it as a failure. `core/auth/legacy-role-permissions.ts` mirrors the
  engine's `DefaultRoles` (trading-account sessions only) — update it with them.
- **Never touch `localStorage` directly.** Use `appStorage` (`core/storage/app-storage.ts`): every
  `lascodia.*` / `tradingChart.*` key is stored per person and organisation
  (`lascodia.u<id>.t<tenant>.…`). A static spec fails on direct use. Global on purpose: the theme and
  the idle stamp.
- **Switching organisation reloads the console** (`AuthService.switchTenant`): nothing of the previous
  organisation may survive in memory. **The same holds for a change of PERSON (security review 2026-12-22):** every
  sign-out (legacy `logout`, BFF `sessionEnded`) leaves with a FULL navigation (`BrowserLocation.assign`, never the
  router); a re-read of `/bff/session` that finds another user (or another impersonating actor) behind the shared cookie
  reloads the tab (`personChanged` → `SessionSyncService.identityChanged`); a load as another person announces
  `identity-changed` (global `lascodia.session.lastUser`) and every tab still showing the previous person reloads at once.
  The refusal page drops the router's `ɵrouterUrl` from its history entry (`forgetRestoredRefusal`), so a reload or
  Back/Forward re-checks the page in the address bar — before, a refusal outlived a grant. E2E:
  `e2e/session-identity.spec.ts`. Step-up (`-401-stepup`) sends the person to
  `/bff/login?acr=mfa` and offers to finish the refused action on return (one click, never automatic);
  a two-person action answers 202 `-202-approval` and is announced as sent for approval.
- **New screens:** `/iam/*` (members, invitations, roles, grants + "why can they?", teams, account
  groups, security policy, SSO + SCIM tokens, approvals, access review), `/account/sessions`,
  `/account/tokens`, `/platform/*` (organisations, elevated access, impersonation + banner),
  `/invite/:token`. Engine DTOs are mapped in `features/iam/iam-adapters.ts` only.
- **Plans and quotas (multi-tenancy Phase 7; engine `docs/api/plans-api.md`).** A creation an
  organisation's plan does not allow answers HTTP 403 `responseCode: "-403-quota"` with
  `{quota, feature, limit, used, plan}`; `core/plans/quota-refusal.ts` turns it into one sentence, and the
  error interceptor and `iam.logic` `errorText` use it — a page that shows its own errors should go
  through `errorText` (or `quotaRefusalMessage`) rather than printing "permission denied". Screens:
  `/iam/plan` (Plan & usage, `tenant.usage.read`), `/platform/plans` (`platform.plans.manage`),
  `/platform/fleet` (every organisation's EA terminals, `platform.fleet.read`; each view is audited),
  and on `/platform/organisations` a plan column, "Plan & usage" per organisation (move to a plan shows
  what would be over the new limits first) and the monthly usage export (`platform.usage.read`). DTOs in
  `features/platform/plans.types.ts`, decisions in `plans.logic.ts`. LLM month-to-date usage is shown only
  when the engine says `llm.available` — never a guessed figure.
- **Organisation console (multi-tenancy Phase 7, c7-tenant; `features/organisation/`, route
  `/organisation/*`, sidebar "Organisation").** What an organisation administers of its own, each page on
  its read's key and every action on its write's key; the APIs act in the active organisation with either
  sign-in (legacy sessions act in House), so none is BFF-only. `terminals` (enrollment tokens shown once
  with EA `InpEnrollmentToken` / supervisor `enrollment_token` steps, machine credentials per account with
  last use, revoke/rotate — `accounts.read`/`accounts.connect`), `settings` (`/config/effective` +
  `/config/overrides` for the organisation or one account: value, source layer, inherited value, every
  layer; change/remove in `components/config-change-dialog`, which checks tighten-only keys and shows the
  governed path for a risk-loosening change — `engine.config`), `risk` (organisation + account kill
  switches, typed-confirmation emergency flatten, `TenantRisk:*` limits), `strategies` (the organisation's
  subscriptions, platform vs private strategies, per-strategy editor over its accounts — `access.operator`),
  `alerts` (`/alerts/channels`: e-mail, Telegram, signed webhook; secrets write-only, signing secret shown
  once with the receiver samples — `alerts.manage`), `llm` (r6-llm `/llm/usage` + `/llm/tenant-key`; the
  page checks the engine itself and says "not available yet" on a plain 404 — `llm.usage.read` /
  `llm.keys.manage`). DTOs in `organisation.types.ts`, calls in
  `organisation-api.service.ts`, decisions in `*.logic.ts` with specs; a write the engine parks for a
  second person (`-202-approval`) or a step-up (401) is never reported as a failure (`failureMessage`).
  Dialogs that take state (`config-change-dialog`) are opened through a method (`open(request)`), not
  signal inputs, so the pure vitest runner can drive them.
- **An organisation's life cycle (Phase 7, c7-lifecycle; engine `docs/api/tenant-lifecycle.md`).**
  `features/organisation/lifecycle/`: `/organisation/branding` (`tenant.branding.*`),
  `/organisation/data-export` and `/organisation/close` (Owner keys `tenant.data.export` / `tenant.close`,
  step-up; closing with two Owners answers 202 `-202-approval` — shown as pending, not failed; a finished
  close signs the person out), `/platform/closures` (reopen, dry-run plan, confirm deletion with the typed
  handle — `platform.tenants.purge`). `features/onboarding/`: public `/signup` (rendered only while the
  engine answers `GET onboarding/signup` — 404 = off, and the login page's "Create an organisation" link
  follows the same answer), `/onboarding` (the new organisation's checklist; `OnboardingLandingService`
  lands there once after sign-in from `/` or `/dashboard` while the engine says `landOnSignIn`),
  `/platform/signups` (approval queue). **Branding is applied by `core/branding/TenantBrandingService`**
  (started by the layout): header/sidebar name, browser title, `--accent` / `--accent-hover` /
  `--accent-contrast`, `meta[name=theme-color]`, favicon and the sidebar logo (images fetched with the
  session's credentials as object URLs) — all restored on sign-out. The sign-in page stays Lascodia. The
  export download navigates to the engine's single-use link (`LifecycleApiService.absolute`), never a
  cached URL.

- **Market-data entitlements (engine market-data program C6; engine `docs/api/marketdata-entitlements.md`).**
  Which organisation may read which feed (`broker-ticks`, `broker-dom`, `cme-l2`, `cme-trades`, `venue:{id}`) for
  display / non-display. A read the organisation is not entitled to answers HTTP 403 `responseCode:
"-403-entitlement"` with the reason in `message` — `core/market-data/entitlement-refusal.ts` reads it, and the error
  interceptor, `iam.logic` `errorText`, the chart's order-flow notes and the DOM panel show it as "not entitled", never as
  "permission denied". `MarketDataEntitlementsService` (`core/market-data`) caches `GET md/entitlements/me` for layers
  that want to grey out a feed before asking (the live hub answers `denied` + `deniedReasons` on Subscribe and pushes
  `mdRevoked` when a licence ends — call `refresh()` then). Staff pages: `/market-data/entitlements` (grants per
  organisation + feed + validity, `platform.data.manage`) and `/market-data/usage` (monthly exchange usage report, CSV per
  organisation or per user, `platform.usage.read`), both in the sidebar's Platform group; plans carry `marketDataFeeds`.
  **Exchange licensing (multi-asset WS8, engine "Exchange licensing" section of that doc):** grants carry `delayed`
  (delayed-only licence; the grant form offers it for feeds whose catalog entry `hasDelayedData`); the hub answers
  `delayed {"source:kind": n}` and frames carry `delayedMinutes` — `MdWatchStatus.delayedCaption` ("Delayed 15 min",
  shown on the DOM ladder) — and `md/history` answers `delayed {sourceId: n}` plus a "Delayed n min" note. A person's
  real-time display of CME/ICE/Eurex/US equities needs a subscriber declaration: `/market-data/declarations`
  (`marketdata.read`, self-service questionnaire + typed-name signature, yearly renewal) and staff review
  `/market-data/declarations-review` (`platform.data.manage`). Usage report "Per exchange and subscriber type" + CSV
  `detail=exchanges`; price books carry `exchangeFees` (billing form "Exchange fees per subscriber").
- **Market-data integrity (engine 2026-12-14; runbook `docs/runbooks/live-price-fallback-and-stream-reconciliation.md`,
  "Console contract").** `/market-data/integrity` (`features/market-data/integrity/`, sidebar Platform → "Data
  integrity"; page `platform.marketdata.integrity.read`, every change `.manage` — platform keys the engine honours only in
  House, so the route gates on the key, not `staffOnly`). Tabs (`?tab=`): Live fallback (the leader's
  `live-price-fallback/state` polled 5 s + `liveFallbackChanged`; `isLeader: false` is a notice, not an error; pause one
  symbol / all, pin an `mt5-*` source, clear — bounded by `MaxOverrideMinutes`), Episodes, Reconciliation (overview,
  "run now" ≤ 24 h → `{jobId}` polled on `GET reconciliation/runs/{id}` until Completed/Failed, history, run checks),
  Violations (acknowledge / resolve), Settings (every `MarketData:LivePriceFallback:*` / `MarketData:Reconciliation:*`
  key + per-symbol overrides). Every change goes through `MdReasonDialogComponent` (reason 5-500, confirm disabled until
  valid, the engine's refusal shown in place). `md-integrity.logic.ts` MIRRORS the engine's validators
  (`MarketDataIntegritySettingsCatalog` ranges + cross-field rules) — keep it in step. A settings save that is partly
  applied answers HTTP 400 WITH per-key outcomes in `data` (`envelopeOf`); `QueuedForCoolingOff` comes with
  `applied: true` — show it as queued. Guard keys (`riskSensitive` + `tightness` from the GET, and every per-symbol
  bound — capped by `DivergenceCapPips` ≤ 25) follow the engine's risk flow: a loosening needs `risk.loosen` (the editor
  refuses to send one without it), waits out the cooling-off unless `immediate` (break-glass checkbox in the review), and
  is sent LAST — the engine writes key by key and a 403 / `-401-stepup` / `-202-approval` on one stops the batch there
  (`saveInterruption`: worded in place, approval shown as pending, settings reloaded). `/market-data/accepted-gaps` (`platform.data.gaps.manage`, which also gates the
  list): verified broker holes validation treats as known closures; the per-timeframe limits
  (`Backtest|WalkForward:MaxGapMultiplier:{TF}`, `WalkForward:MaxCandlesPerRun:{TF}`) are seeded rows on Engine Config
  (deep links `?search=`). Feed health marks `onFallback` symbols.
- **Multibook (engine market-data program, multibook).** The hub's computed source `consolidated` (or
  `consolidated:a,b`) is the engine's consolidated book of every source the organisation may see: spot prices, sizes in
  BASE-CURRENCY units, each level's per-source shares in the frame's `consolidated` view. `MarketDataStreamCore` never
  folds a consolidated id into "all sources" (it subscribes `["*", "consolidated"]`). Chart: rail "Multibook" panel
  (`features/chart-analysis/multibook/`: per-source colour ladder with client-side source toggles, dispersion strip,
  source health + last hour from `GET md/dispersion`) and the Order-flow source "Consolidated" with per-source checkboxes
  (heatmap/depth follow it; tick replay ignores it — no tick tape).

- **CME futures on the spot chart (market-data program cme-tier2).** CME sources (`cme-*`, C7 `kind: CmeFutures`, per-symbol
  `symbols[]` with `priceTransform` / contract size) are stored as CME published them (futures prices, contracts). The console
  draws them in SPOT terms: `md/history` is always called with `spot: true` (the engine inverts 6J/6C/6S with sides swapped
  and subtracts the basis of each minute), and live hub frames of `cme-*` sources go through `CmeSpotService.mapFrame`
  (`core/realtime/cme-spot.ts`: the same transform with the live `GET md/basis`) before the stream core applies them — a
  frame arriving before `md/sources` answered is dropped (its book repairs from history). Legends say "CME 6E 6EZ6
  (futures, basis-adjusted)" or "not basis-adjusted". The Order-flow menu's **CME order flow** toggle draws markers from
  `POST md/orderflow` (research-routed; `orderflow/cme-flow.ts` + `cme-flow-primitive.ts`): ◆ large lots, ↗ sweeps, ICE
  iceberg-like levels (MBP-10 cannot prove a hidden order — say so), ABS absorption; with a CME source picked the CVD pane
  and the footprint show the REAL aggressor delta instead of the tick rule. Refusals (`-403-entitlement`) show as "not entitled".

- **Public status page (engine resilience program, ADR-0034).** `/status` — no sign-in, outside the console
  (`features/status/`): renders the engine's `GET /health/status` (server root, forwarded by Caddy's `/health*` block)
  through an interceptor-free `HttpClient` (no session, no sign-in redirect, no error toasts), worst component first,
  refreshed every 30 s, the last answer kept and marked stale when the engine does not answer. It shows only the engine's
  fixed words — never add counts, ids or host names to it.
- **Enterprise onboarding (engine `docs/api/onboarding-api.md`).** `/organisation/terminals/connect` is the guided
  terminal connection (`features/organisation/connect/`): `GET onboarding/terminal-setup`, one enrollment token (shown
  once) + a browser-built MT5 preset (`InpEngineBaseUrl` + `InpEnrollmentToken` — never sent anywhere), the MT5 steps
  (WebRequest allow-list = the engine ORIGIN), then `GET machine/enrollments/{id}/progress` polled (`nextPollMs`) until
  `connected`, with the engine's hints (4060, expired/refused token, clock skew, old EA); `?token=<id>` follows an
  earlier token (the terminals page's **Follow**). `/market-data/sources` (staff, `platform.data.manage`) edits the
  registry (`admin/md/sources`; MT5 rows read-only). `/demo` is PUBLIC (outside the layout, plain `HttpClient` with
  `SKIP_SESSION_HANDLING`): recorded data replayed on a loop — the "RECORDED DATA, REPLAYED" banner and the engine's
  `label` stay on screen, no order entry; `ShowcaseBannerComponent` marks the console while acting in a `Demo`-kind
  organisation. `/docs` is the documentation portal: guides are `public/docs-content/*.md` rendered by
  `features/docs/markdown.ts` (escape first, fixed subset — never raw HTML), listed in `docs-catalog.ts` (a spec checks
  every file and internal link); `/docs/api` reads `public/docs-content/api-reference.json`, the engine's generated
  reference — refresh it with `npm run docs:api` (`ENGINE_DIR`, default `../lascodia-trading-engine`) whenever the
  engine's `docs/api/api-reference.json` changes. Assets live in `docs-content/`, not `docs/`, so the static server's
  `try_files` never mistakes the `/docs` route for a directory. Platform → Organisations has **Invite first Owner**
  (`POST platform/tenants/{id}/owner-invitation`).

- **Dealing desk (enterprise program wave 2, broker module).** `/dealing` (`features/dealing/`, `dealing.read`; feed
  changes `dealing.manage`): Clients (risk table → `/dealing/clients/:feedId/:login`), Markouts (curves + 95 % band),
  A/B suggestions (ADVISORY ONLY — the disclaimer stays on screen and in the CSV), Alerts (computed on read), Liquidity
  (LP stats of one symbol ≤ 24 h, on request), Trade feeds. Window + filters live in `DealingFiltersStore` (provided by the
  routes); a `-403-quota` with feature `brokerModule` sets `moduleMissing` and the page shows the upgrade notice instead of
  errors (`isModuleNotInPlan`). Markouts are pips, POSITIVE = the price moved in the client's favour. The engine serves
  `dealing/*` from the research process (Caddy `@scripting`). Plans carry `allowsBrokerModule` (plans page checkbox).
- **Fund module and four-eyes approvals (enterprise program fund-module; engine `docs/api/fund-module-api.md`,
  `docs/api/four-eyes-approvals.md`).** `features/fund/` (sidebar group "Fund"): `/fund/performance` (statement per account
  or account group, cash-flow ledger, PDF/CSV), `/fund/best-execution`, `/fund/compliance` (download shows the
  `X-Content-SHA256` / signature headers; register + "check a copy"). Plan feature `fundModule`: a `-403-quota` answer is
  shown as the upgrade notice (`isUpgradeNotice`), never an error. Downloads go through `FundApiService.download` (blob +
  `blobError` turns a failed body back into the envelope). `/organisation/approval-policies` edits four-eyes policies
  (`approval-policies.ts` mirrors the engine's loosening rule; a parked change is `-202-approval`, not a failure);
  `/iam/approvals` shows "k of n approvals" and who approved. The Investor role sees only `/fund/performance`.
- **Security controls (enterprise program security-controls; engine `docs/api/security-controls-api.md`).**
  `features/security/`: the quarterly access review (`AccessReviewCampaignsComponent`, embedded at the top of
  `/iam/access-review`: snapshot counts, findings, people / terminal credentials / API tokens, CSV/JSON export, and the
  reviewer's sign-off form — `iam.access_review.signoff`, step-up, bound to the snapshot SHA-256 it shows; a signed-off
  quarter is frozen), `/releases` (release notes, `releases.read`), `/platform/security-evidence` (the evidence bundle,
  `platform.security.evidence`, download headers shown). The evidence page says it is NOT a certification — keep that.
  The UI `Dockerfile` (GHCR `:staging`) still runs nginx as root on :80 — triaged in the engine's
  `docs/security/scan-triage.md` (T-2); production serves the release bundle.

- **Usage & billing (enterprise program billing-metering; engine `docs/api/billing-api.md`).** `features/billing/`:
  `/organisation/billing` (`tenant.billing.read`: metered days, month tiles, the ESTIMATE — never called an invoice —,
  finalised invoices with PDF/CSV) and `/platform/billing` (staff; reads `platform.usage.read`, every change
  `platform.billing.manage` behind `app-confirm-dialog`): Invoices (draft a finished month, review lines + notes,
  finalise with a note, void with a reason, collect / payment status), Price books (draft → publish versions; feed
  prices one per line `feed, monthly, per display user, margin %`), Usage (any organisation's month; audited). The page
  always shows the payment-provider notice: no real provider exists (`none` or the `local-test` double). Shared views:
  `components/usage-month-view`, `components/invoice-detail`; decisions in `billing.logic.ts` (spec).
  **Self-serve plans (Stripe Checkout):** "Your plan" at the top of `/organisation/billing`
  (`components/your-plan`, `GET tenant/billing/subscription`): Upgrade → `POST tenant/billing/checkout`, Switch /
  Manage billing → `POST tenant/billing/portal` (both `tenant.billing.manage` AND the engine's `canManage`; a live
  subscription switches in the portal), then `BrowserLocation.assign` to the returned link (https / same-origin /
  local http only). `?checkout=success` polls every 2 s for up to 30 s; the query is stripped. Self-serve off:
  current plan + the sales address. The landing page reads `GET billing/plans/public` (`PublicPlansApiService`,
  anonymous) and `mergePlanOffers` prices only cards the engine sent a PAID offer for — no paid offer, no change.
  Decisions in `plan-offers.logic.ts` / `plan-price.ts` (spec).

- **Ladder moves and cancels (`ladder-live-edit-safety`).** With the switch on, dragging a ladder chip follows the chart's
  live-edit gate (`trading/live-order-edit.ts`, the `accounts` / `realAccounts` lists of `chart-live-order-editing`, the
  chart's quote, a confirmation even while one-click is armed). A cancel is NEVER refused for the account lists or the
  quote: it lowers risk. `dom/ladder-live-edit.service.ts` follows both until the EA answers and holds a move of unknown
  outcome until two completed re-reads. New orders pass the order ticket's `resolveTradeTarget` guard and are sent only for
  the account, symbol and digits of the click (a change drops them); ONE-CLICK also needs the account on those lists, a
  confirmed order does not. No answer in 20 s = unknown, never "not sent"; a repeat (pair, or same
  side; a pair and a single order hold each other; per account, symbol and mode) is held for 2 min, then until two re-reads;
  only the engine's own answer ends it sooner, never a dropped connection or a 5xx. While the pair list cannot be read, a
  pair ends only after 10 min and two reads without a possible leg. These new-order holds survive a reload and reach the
  browser's other tabs (`dom/new-order-holds.ts`: one `appStorage` entry per order, so per person and organisation, taken
  under a browser lock before the request leaves). Without storage or the lock ONLY new orders are refused: moves, cancels,
  closes and flatten never ask it. After waiting for the lock the ladder judges the order again, including that a
  limit or stop is still on its side of the price. No hold outlives an hour, and after the two minutes a person may clear it
  by hand (two steps; the record says so), in every tab, but the sending tab keeps its hold if its request was still open. An answer that arrives after another person or organisation signed in is not
  shown; a refusal still removes the hold. A failed pair may leave one order working (`oco-failure.ts`): the ladder says so
  and lists the working orders, never that one was withdrawn. Known limits: another tab may see a hold slightly late, and
  the order ticket does not share these holds. A
  missing or malformed rule means ON: only an explicit `false` gives the old ladder.

- **A flatten queues, it does not close.** Every flatten caller (organisation risk page, EA control panel, fleet bar,
  assistant cards) words its answer through `shared/utils/flatten-outcome.ts`: success = "close requests sent, check MT5",
  never "closed"; every answer stays on screen until dismissed (`NotificationService.sticky`), a success as a WARNING, never green. Emergency-flatten `-206`
  (it ran, something was not queued), a lost answer, and a success whose kill switch was not engaged are errors.

- **Venue trading console (multi-asset WS7 7.5–7.10; engine `ma/console-api`, CLAUDE.md "Multi-asset console APIs").**
  `features/venues/` + chart pieces. ONE rule decides everything: `venueInstrumentFor(symbol)` (`venues.logic.ts`) is
  non-null only for a catalogue instrument with `future` / `crypto` / `equity` detail — every MT5 symbol (FX, index /
  metal / crypto CFDs) gets null and keeps today's ticket, ladder and rail (golden specs over the 26 live pairs:
  `venues.logic.spec.ts`, `trading/chart-trading-venue.component.spec.ts`). Exchange-traded symbols get
  `app-venue-order-ticket` (quantity in the instrument's unit on its step, price on its tick grid, TIF, post-only /
  reduce-only, leverage + margin mode for crypto derivatives, bracket in ticks; the engine's dry run
  `execution-console/ticket/preview` shows margin / liquidation / risk / fees). **Send** (ticket-send) posts
  `trade-signal/venue-ticket` (`access.trader`; body = the preview request + required `executionAccountId`) only after a
  confirm step (order as sent + four-eyes notice); the picker offers the venue (non-`mt5-ea`) execution accounts of the
  chosen trading account; the button is disabled with the engine's own sentence while `Execution:Router/Entries`
  (from `execution-console/health`) or `Risk:MultiAsset` (the preview's `multiAssetRiskEnabled`) is off, and while the
  shown preview is not the dry run of the CURRENT ticket (`previewKey`). Decisions in `trading/venue-ticket-send.ts`;
  a `-202-approval` answer is pending, not failed; a placed ticket toasts a link to `/trade-signals/{id}`
  (`NotificationService.success(msg, { label, route })`). The engine still makes the placement (manual signal → Tier 1 →
  venue entry path); the ticket never talks to a venue. The DOM ladder on the instrument's tick whose clicks open that ticket prefilled
  (`VenueTicketBus`; no one-click / OCO there) and the rail's **Fundamentals** panel (term structure, funding / OI /
  basis, dividends). Pages: `/connections` (execution accounts; credentials WRITE-ONLY — the form is dropped as it is
  sent, only the fingerprint is shown, the withdrawal-rights refusal in the engine's words; `accounts.read` / `.manage`
  / `.connect`), `/connections/drift`, `/reference/fee-schedules` (`marketdata.read`), `/reference/margin-requirements`
  (`risk.read`) — writes `platform.data.manage` behind `app-confirm-dialog` for deletes —, `/market-data/instrument-candles`.
  Prop program editor: presets FX (default, unchanged) / futures (contracts) / crypto (coins) in `prop/prop-presets.ts`.
  Exec-gateway DTO enums arrive as numbers: read them through `orderTypeName` / `tifName` / `driftKindName`.
  Write-blocked check on a stubbed local build: `node tools/visual-review/venue-console-check.js` (nothing leaves the
  browser; every non-GET except two read-POSTs is aborted); the Send path: `node tools/visual-review/venue-ticket-send-check.js`
  (the Send click is asserted from the intercepted, ABORTED `POST trade-signal/venue-ticket` — exits 1 unless it passes).

- **Research Studio (engine `docs/claude/research-studio.md`).** `features/research-studio/` (`/research-studio`,
  `studio.read`; edits `studio.edit`, runs `studio.run`): studies list, and per study a Pine feature editor (diagnostics
  from `POST research-studio/studies/{id}/validate`, debounced), the study document (JSON, schema v1) with the fold plan
  and what an edit invalidates, a bounded preview chart of features + target outcomes, Freeze & run (draft edit token —
  a stale save is refused, never overwritten), live run progress (polled), paired comparisons, calibration, and a
  threshold replay over stored predictions (zero fits). Decisions in `research-studio.logic.ts` (spec). Research only:
  nothing here touches a model, live score or account.
  **Console W7 (`model/`, `components/`, `services/`).** ONE study representation: the document TEXT is the truth;
  `model/json-source.ts` parses it losslessly (comments, trailing commas, spans) and every visual edit is a
  byte-preserving span edit (`model/study-edits.ts`), so comments, spelling and any node the forms cannot show
  survive — those are SOURCE-ONLY nodes (`model/study-model.ts`, stable node ids via `IdRegistry`; normalized plan =
  defaults resolved, keys sorted; T02 round trips in `study-model.spec.ts`). Never re-serialise the whole document from
  the visual editor. Undo/redo is one history for visual/source/Pine (`editor-history.ts`; CodeMirror keeps its own
  inside the Pine editor); local recovery `lascodia.researchStudio.draft.<id>` via `appStorage` (content only, never
  previews); a stale save (`-11`, data = current version) opens the conflict panel: both sides kept as copies, a
  three-way line merge when clean, the choice saved against the version just compared; other tabs via
  `BroadcastChannel` (`tab-sync.ts`). Previews send `draftVersion` + `sequence` and the previous request is aborted
  (`preview-sequencer.ts`). Bar inspector (`bar-inspector.ts`) mirrors `BarrierTargetBuilder` and
  `FoldPlanner.Assign` on the preview bars — the engine outcome is authoritative, a disagreeing reconstruction is
  flagged, a boundary outside the preview is "indeterminate", never guessed. Metric populations recompute from the
  FULL prediction set only. Freeze & run = note → `POST …/revisions/{rev}/preflight` → submit with `planDigest`.
  History: `researchStudioActivity` (REALTIME_EVENTS) only tickles a cursor read of `studies/{id}/events`; polling when
  the hub is down, catch-up on reconnect. Entry links (`components/entry-link`, `research-studio.entry.ts`) from ML
  Models, Training Queue and Symbolic Features open a PREFILLED "New study" (nothing is created until Create).
  E2E: `e2e/research-studio.spec.ts` (mocked engine).
  **Console W11 — engine waves W3–W10 (engine `docs/claude/research-studio.md`, merged head 0551bcd2).** DTOs in
  `types/{data,models,deploy,governance,ops}.types.ts` (W7's `research-studio.types.ts` gained only optional fields);
  calls in `services/studio-{data,models,deploy,governance,ops}-api.service.ts` (+ `studio-http.service.ts` for the two
  non-envelope cases: run submission with `Retry-After`, and file downloads with `X-Content-SHA256` /
  `X-Manifest-SHA256` — a JSON body on a download is the engine's refusal, never saved). Every panel reads through
  `model/panel-state.ts` + `app-rs-panel-state`: loading / empty / error / forbidden / not-found (`-14` = missing OR
  not visible, same words) / DISABLED (an operator switched the capability off: HTTP 503 `-503`) are distinct —
  never "empty" on failure. Audited writes go through `app-rs-reason-dialog` (copy of the market-data one) or
  `app-confirm-dialog`; `-202-approval` / step-up are never failures. New editor tabs AFTER W7's eight (so Alt+1…8 are
  unchanged): **Data & costs** (W3: `data-sources` incl. External dependencies, `runs/{id}/dataset` identity +
  coverage per feed AND session — closed / missing / stale / present-while-closed — and correction notices; side inputs,
  context series, `dataset.source`, cost model, cost scenarios + `POST runs/{id}/cost-scenarios`), **Feature studio** (W4:
  diagnostics report, metadata, ablation, mined features copy-as-draft; the target editor over `target-catalog` /
  `target-preview` / `PUT draft/target` is its own tab, Build › Target, since 2026-12-23), **Models** (W5: adapter catalogue vs the live worker pool, expanding
  validation, preprocessing, halving/tpe search, stacking, robustness, plan estimates), **Deploy** (W6 candidates →
  bindings), **Sharing & experiments** (W8 visibility, shares, proposals as approval cards, schedules, manager
  actions), **Notebooks** (W9 quota, manifests, model imports, custom trainers — research only). In Runs & results each
  run has `app-rs-run-export` (parts + withheld reasons, HTML/PDF report) and `app-rs-run-insights` (W5 trial report,
  significance now vs at run time, searches, reproduce + first divergence, champion). Pages: `/research-studio/bindings`
  (W6: revisions with Paper/Live effective intervals, qualification records, replicas, inspector, decision records with
  score QUALITY FLAGS, alias preflight), `/research-studio/governance` (W8 data-use policy — withdrawing consent needs
  the typed word —, dataset rules, quarantine review incl. W10 `DatasetSnapshot` rows), `/research-studio/ops` (W10,
  `platform.research.manage`: admissions/batch kill switch, capabilities, notebook isolation + revoke, snapshot
  quarantine — `studio.manage` —, Grafana link only when `config.json` → `researchStudioDashboardUrl` is set),
  `/research-studio/usability` (T16 moderator marks; no list endpoint: session ids kept via `appStorage`).
  Rules that bite: ALL document edits from the new tabs are byte-preserving span edits emitted as `VisualEdit` (one
  history, recovery, undo) — never re-serialise; actions that change the SERVER draft (target-only save, mined-feature
  copy, accepted proposal) are offered only while nothing is unsaved and end in `onDraftReplaced` (adopts the server
  draft). A read-only share recipient (`access.canWrite === false`) and a quarantined study get no write/run controls
  (`writable()` in the page). Run submission goes through `StudioOpsApiService.submitRun` → `model/admission.ts`: `-429`
  (HTTP 200 envelope, `data` = durable request id, `Retry-After`) is DEFERRED, not failed — retry only with the SAME
  idempotency key. A qualification refusal carries its record in `data` (show the failed gates). Release-score states
  are inferred and labelled so until `GET releases/{id}/scores` sends `qualityFlags`; binding decisions use the engine's
  flags only. The bar inspector shows the engine's `target-preview` trace for the selected bar; ATR, resolve index and
  per-input availability are not in the preview DTO and stay "reconstructed" (flagged). `lascodia.ml.*` help lives in
  `scripting/pine/pine-lexicon.ts` (confidence definition copied from the engine verbatim).
  **W11c (engine API completion, c74e6d9c).** No console fallbacks remain: the bar inspector shows the engine trace's ATR,
  resolution bar and per-input availability (`target-preview` rows `atr`, `resolveIndex`, `inputs[]`) — without a trace it
  says "unavailable", it never reconstructs; release scores read the engine's `qualityFlags` only; mined-feature copies
  adopt the engine's text-preserving `draftStudyJson` (`insertions[]` replayed and checked); lists read `run.listSummary`
  (never one `GET runs/{id}` per run; W11a `state` / `attemptCount` / `attemptsLost` / `usageAttempt` — `resourceUsage` is the
  FINAL attempt's and absent on expired runs); share recipients come from `GET studies/{id}/share-candidates`; accepting a
  proposal reads `ProposalAcceptanceDto.outcome` / `.runId`; proposal and schedule forms enforce `capabilities.experimentLimits`;
  usability sessions are listed by the engine (nothing remembered in the browser); diagnostics / target previews are read back
  through `studies/{id}/inspections` + `inspections/{id}` (feature studio "Past inspections"). Binding switches and replica
  reports arrive as `researchStudioBindingRevision` / `researchStudioReplicaReport` (REALTIME_EVENTS): a tickle followed by a
  catch-up `GET bindings/{id}` (`services/binding-watch.service.ts`, W7's safety cadence) — no 5 s polling.
  The Study tab has an editable **study graph** (`components/study-graph`, layout in `model/study-graph.ts`): the one typed
  model as a pipeline (data → feature sets → target → learners → ensembles → validation → evaluation, source-only nodes
  dashed), keyboard-navigable with a table view; its edits go through `study-edits.ts` like every other editor. In Runs &
  results a selected model links to its split plan, evaluation, training examples and predictions/errors.
  **Training examples (W11d)** (`components/trial-examples`, decisions in `model/trial-examples.ts`): `GET
trials/{id}/examples` — the engine REBUILDS a fold's fit / calibration / test rows from the run's frozen revision and
  serves them only when proven (the verification badge lists every check). Fold / partition pickers, excluded rows with
  their reason, ≤ 200 rows a page, columns from `columns[]` (withheld licensed columns named with their rule, never
  blank), each row → its prediction (test) or bar (fit / calibration) by `rowId` = `decisionIndex`. Every refusal has its
  own state (`examples.unverified`, `holdout.sealed`, `run.quarantined`, `data.corrected`, data rights, rights `-403`,
  `-14`, `-503`); ensembles are per member. Each page is a data-access event; a cold rebuild can take a while (the
  previous request is aborted on every change).
  **Run decisions (usability review 2026-12-16).** "Inspect bar" on a prediction and a training-example row open
  `components/run-decision` (decisions in `model/run-decision.ts`) in Runs & results: `GET trials/{id}/decisions/{decisionIndex}`
  — the run's own bars, the feature values the MODEL saw, the engine trace, fold roles and the stored prediction, for
  development AND final-evaluation runs, under the training examples' access/rights/holdout seal. It never re-previews the
  draft; refusals show inside it and a new decision clears them. The draft bar inspector (Features tab) passes the preview's
  `historyFromUtc` / `dataFromUtc` to `target-preview`, so the trace's feature values equal the chart's.
  **Re-review (2026-12-16).** A runtime change since a run (a deploy) no longer refuses training examples / run decisions:
  `verification.runtimeChanged` + `runRuntime` / `currentRuntime` → "Served on a newer engine runtime — proven identical"
  with both strings (not an error); a failed content proof refuses as `examples.unverified: <proof>: <detail>` and the
  state names the proof (`UNVERIFIED_PROOFS`, `PROOF_LABELS`). Final evaluation decides from `GET studies/{id}/holdouts`
  (the FAMILY's reservations on this market) + the source run's frozen revision window (`model/final-evaluation.ts`,
  mirrors `FoldPlanner.FinalWindow` + the reserve overlap check): an overlapping reservation of any status is shown
  (spent / in progress, its study + revision, final run link) with NO evaluate action; unreadable reservations offer nothing.
  Starting a notebook (header "Open in notebook…" and the studies-page card) confirms only after
  `app-rs-notebook-quota-gate` read `GET notebooks/quota` (`sessions[]` whose — yours / a name / another member —, `full`
  with `fullReason`, earliest expiry); `app-confirm-dialog` has `confirmDisabled` and `cancelLabel`. Data-source list rows
  carry their own `coverage` (null/null per timeframe = nothing stored; "none stored" only then) in the engine's order.
  `:id` is a route MATCHER (positive integer only); anything else under `/research-studio` is the Studio not-found page
  (no engine call). `rs-ops.scss` rows let items shrink (a select with a long option made a 939 px row at 720 px).
  **Console redesign 2026-12-22 (research kit, `feat/ux-studio-other`).** Bindings, governance, ops, usability and the
  not-found page use `rk-page-shell` (one as-of per KPI strip, UTC everywhere, `app-refresh-button`). Bindings: a row
  opens the detail BESIDE a narrowed list at ≥ 1180 px and as the whole page below (`?binding=` kept); the detail leads
  with the Paper / Live phase cards (`rs-binding-phase-<phase>`, rollback on the card), then one merged history
  (`rk-timeline`; the per-phase tables `rs-binding-revisions-<phase>` behind the **Table** toggle
  `rs-binding-history-table`), model health, contract, replicas, decision records (row → `rs-score-record`). View
  helpers in `model/binding-view.ts`. Typed words: roll back LIVE `ROLLBACK`, confirm a quarantine `CONFIRM`, pause
  admissions / batch `PAUSE`, revoke all notebooks `REVOKE` (all via `app-rs-reason-dialog`'s opt-in `word`, focus on
  Cancel via `initialFocus="cancel"`); End session confirms. The qualify dialog is `width="wide"` and previews the
  evidence on its own. Governance and Usability are in the sidebar; strategy detail lists its bindings
  (`components/strategy-bindings-link`).
  **Engine gap closure 2026-12-23 (`gaps/studio`; engine `docs/claude/research-studio.md` "Console UX gap closure").**
  As-ofs are the engine's `computedAtUtc` (ops, preview, validate, notebook quota), never this console's clock; a mark's
  echo is the report's `marks[].recordedAtUtc` for the id the POST returned. Governance's "Studies quarantined" KPI reads
  `GET quarantines/summary` (every page, not the studies page). Ops lists `GET ops/snapshots` to pick from
  (`rs-ops-snap-*`), shows each switch's own last change (`state.switches`, `rs-ops-sw-changed-*`,
  `rs-ops-cap-changed-*`) and links a quarantine's runs / releases to their study and its binding revisions to their
  binding. Binding revisions and decisions link `studyId` / `runId`; the qualify dialog offers
  `GET bindings/{id}/candidates` (`rs-qualify-candidate-<release>`). `bindings?strategyId=` includes the organisation's
  bindings: `readByStrategy` / `isOrganisationScope` say which apply (strategy-detail line, `rs-binding-overridden-*`).

- **Research Studio roadmap S1 (engine feat/ri incl. feat/studio deba1d30f; `docs/claude/research-studio.md` "Roadmap
  S1–S3").** History tab "What this change affects" (`components/change-impact`, `GET studies/{id}/impact`, studio.read): a
  revision against another revision or the current draft — changed document paths and program lines, the §5 invalidation,
  every stored trial's effect (unchanged / rescore / may refit / refit / removed, with its reason), the releases built from
  them and every binding ALWAYS shown untouched (`model/change-impact.ts`). The preview's `inputs` render as "Data
  readings" (`components/preview-inputs`, `model/preview-inputs.ts`): the missing feed named with its longest gaps by date,
  context alignment, coverage — where a missing feed is diagnosed. Draft recovery drops a preview the engine flags `stale`
  (or whose `currentDraftVersion` is newer) in `PreviewSequencer.judge`, with a "discarded" note. The activity feed shows the
  DraftSaved `details.impact` (changed stages, revision compared, bindings touched 0); `savedDraftVersion` reads only the
  parenthesised "(version N)" now that the summary ends with `: <impact>`. A holdout refusal is shown as returned
  (`holdoutAnswer`; a shared window ends "Another study's claim on this window committed first."). E2E: the 10/10 journey in
  `e2e/research-studio.spec.ts` ("the 10/10 Studio journey").
- **Strategy discovery (engine module SD; plan `docs/strategy-discovery-implementation-plan.md` §5.15/§5.17/§5.19, vision
  `docs/automated-strategy-discovery.md` §3; contract = the API as built on engine `integrate/sd` 503a31351:
  `StrategyDiscoveryController` / `StrategyDiscoveryCampaignController`, DTOs `Sd*Dto` in `Application/StrategyDiscovery/Api`).**
  `features/research-studio/discovery/` — `/research-studio/discover` (module state, the starting points + commission form —
  `PortfolioNeed` is refused on `POST campaigns` and points to Portfolio Intelligence —, compute allowance, history budget per
  instrument from RI `freshness` (needs `intel.read`; instruments added by hand: list rows carry no market), the switches:
  organisation / platform / EFFECTIVE per switch, `PUT settings` sends only the changed switches + a required `reason`),
  `/research-studio/campaigns(/:id)` (tabs Brief · Search · Families · Result · Forecast) and
  `/research-studio/builder/:designId(/compare/:otherId?from&to)`. Routes `sd.read` ONLY (standalone rules, as RI); writes
  `sd.build` (revisions, isolated evaluations on a chosen development window — each a counted trial —, replay package),
  `sd.campaign` (commission, pause, resume, cancel (typed CANCEL), replay (request key; ended campaigns only), fork (sd-space/1
  document via `spaceDocument`)), `sd.admin` (switches, typed CHANGE). Until the `config.json` flag
  `discovery-regime-labels-live` is on, the start page and the commission dialog warn that market-condition labels cover only
  about 30 days and that a campaign uses up its question, and Commission waits for a tick; a missing flag = the warning shows. Module off = HTTP 503 `-503`. No human route for Confirm
  or hand off. Stored-JSON DTO fields keep their WRITER's casing (PascalCase + numeric enums for `lockFingerprints`,
  `sourceOnlyNodes`, `refusal`, shortlist `constraints`): pages read only view types — `model/sd-wire.ts` maps the `*Wire` DTOs
  in `SdApiService`. The served design is CANONICAL (locks array, holes `allowed`) and is mapped to the record shape a revision
  POSTs; block highlight = the source's own `// @sd-block` / `// @sd-end` markers; lock verdicts come back on the build
  response (or a refused revision's stored refusal); combinations are derived from the catalogue ranges; the manifest digest is
  the replay package's `X-Manifest-SHA256` (no manifest route). Compare and evaluate REQUIRE `fromUtc`/`toUtc`. Still assumed:
  the report's `portfolio` and `forecast` shapes (null today; read through `portfolioOf` / `forecastOf`). Decisions in
  `model/sd-logic.ts` (spec); realtime `strategyDiscoveryActivity` → `SdActivityService` (shell); fixtures
  `testing/sd-fixtures.ts` (wire shapes), testbed `testing/sd-testbed.ts`; E2E `e2e/strategy-discovery.spec.ts` (mock
  `e2e/support/sd-engine.ts`).
- **Alpha Research Laboratory (engine module AL, phase 1; plan `docs/strategy-discovery/alpha-research-laboratory-implementation-plan.md`
  §5.9/§5.11/§5.12, workstream LW-G; contract = LW-F's `AlphaLabController` DTOs, engine `wip/lab/p1-api-persistence`
  b46e43d2a).** `features/research-studio/laboratory/` — `/research-studio/lab` (sidebar ML & Optimization → "Alpha Research
  Laboratory"; investigations: question, closest prior result, outcome, trials, cost, remaining budget; filters kind / outcome /
  status in the URL, last filter via `appStorage`; the switches), `/research-studio/lab/investigations/:id` (tabs Decision ·
  Attribution · Trials), `/research-studio/lab/calibrations/:id`, `/research-studio/lab/synthetic-sets` (`?set=`). Route
  `lab.read` ONLY (standalone rule); cancel = `lab.investigate` (reason + typed CANCEL, sends `expectedVersion`), switches =
  `lab.admin` (reason + typed CHANGE, only changed switches, each with its projected EFFECTIVE value); pause / resume is its own
  action (typed PAUSE / RESUME, only `paused` sent). Settings that cannot be read are an UNKNOWN module state (warn + Retry,
  `lab-shell-unknown`), never silence. Null false-admission chips show the Wilson 95 % upper bound and are green only when
  the bound is under the bar (a missing bar reads "bar not sent"); a trial's value comes from its coalition (`trialId`) —
  the trial DTO carries none. ZERO-TOUCH: no route opens an investigation or records an outcome
  by hand. THREE distinct states: a plain 404 with no envelope = NOT AVAILABLE YET (re-probed every 60 s), effective master off =
  MODULE OFF (records stay readable), `-14` = "hidden from you or does not exist"; an attribution section served
  `{ hidden: true }` (`hiddenSections`) is labelled hidden, never empty. A REFUSED evaluation records nothing, so it is never a
  trial row: a refused investigation reads "refused before any trial: nothing recorded" (with its `statusReason`); a FAILED
  evaluation is still a trial (`failure`). `model/lab-wire.ts` is the ONLY reader of the DTOs (records keyed `id`; JSON
  columns as objects or text, either casing; coalitions `{ attributionId, coalitions }`; the set list is paged (20) summaries
  with `caseCount`, a set's `specs` is `lab-synthetic-set/1` `{ schema, cases }` with digests keyed by case id; `budgetState`
  Available / Exhausted / MandateInactive / Unknown and `closestPriorState` None / Fresh / Duplicate are the engine's words — an
  exhausted mandate is never "available"; `lab-outcome/1` nests its facts under `facts`; counter-evidence `{ claim, against,
  details }`; the duplicate check `{ fresh, duplicateOf, considered }`; the reopen trigger has no text field, so it is shown as
  labelled facts (`docFactsOf`); curve cells carry `cellStrengthPips`; before completion the grid is at `grid.grid`). Answer-like spec fields are dropped even if sent (`SEALED_FIELD`). Realtime: `alphaLabActivity`
  (REALTIME_EVENTS, `{ tenantId, dedupeKey, eventId, kind, subjectType, subjectId, summary, atUtc }`, kinds `lab.*`) is a
  TICKLE — `LabActivityService` (area shell) drops redeliveries by `dedupeKey`, maps kind → views (`labViewsOf`), skips a push
  about another record of the same type (`concerns`), polls 15 s ONLY while the hub is down (visible tab) and catches every
  view up on reconnect; the shell shows the feed state. Decisions `model/lab.logic.ts`, charts `model/lab-charts.ts` (one
  recovery chart per k, ≤ 3 series), fixtures `testing/lab-fixtures.ts` (LW-F shapes), testbed `testing/lab-testbed.ts`
  (`FakeLabActivity`); E2E `e2e/alpha-lab.spec.ts` (mock `e2e/support/alpha-lab-engine.ts`, which also aborts every
  non-local request).
- **Research Intelligence (engine module RI; plan `docs/research-intelligence-implementation-plan.md` §8/§10, area doc
  `docs/claude/research-intelligence.md`; contracts FINAL at engine `feat/ri` 404f9067b — A1, A2, A3, B1, C).**
  `features/research-studio/intelligence/` (`/research-studio/intelligence/*`, sidebar "Research Intelligence"; route
  `intel.read` ONLY — a `standalone` route rule, so `studio.read` is not also required (the engine's key; the
  `research-studio` route guards by URL: `canAccessUrl` + `canAccessUrlChild`), Admin `intel.admin`; writes gated in the pages: `intel.review` optional finding /
  import / question overrides, `intel.mandate` policy, mandates, programmes, stop a run, deployment overrides, `intel.admin`
  kill switches and tools). ZERO-TOUCH: the research flow never waits for a person — every view is for an optional observer
  and every action is an optional override or a kill switch; say so, never present one as required. DTOs (exact engine
  shapes, enum NAMES as strings) in `types/ri.types.ts` + `types/ri-deploy.types.ts` (wave C); calls in
  `services/ri-api.service.ts` (`RiGovernanceApiService` A3, `RiExposureApiService` A1, `RiMemoryApiService` A2 incl.
  `dependents`, `RiAgentsApiService` B1 incl. `proposals/list?source=agent` and `director/forecast-history`) and
  `services/ri-deploy-api.service.ts` (wave C incl. `handoffs?strategyId=`); decisions in `model/ri-logic.ts` (+
  `ri-briefing` / `ri-mandates` / `ri-agents` / `ri-memory` / `ri-programme-watch`) with specs — `policyProblems`,
  `narrowProblems`, `extendProblems`, `policyDiff` MIRROR the engine's `ResearchMandateLifecycle` and
  `UpdateResearchPolicyCommandValidator`; keep them in step. Realtime: `researchIntelligenceActivity` and
  `researchFreshnessChanged` (REALTIME_EVENTS) are tickles — `RiActivityService` (provided by the area shell) maps an event
  kind to the views it concerns (`viewsOf`), drops redeliveries by id, polls 10 s while the hub is down (60 s safety poll
  live, none while hidden) and catches every view up on reconnect. Every read goes through `panel-state` (a 404 / `-14` is
  not-found like anywhere else — every route is served; there is no "not available yet" path any more). Untrusted text:
  anything fenced `<<<UNTRUSTED:nonce>>>` and every piece of agent output (decisions, narratives, goals, briefing
  narrative, agent proposal reasons, extracted import records) renders through `app-ri-transcript` (boxed, labelled, text
  only). Consequential writes: reason dialog (`app-rs-reason-dialog`) and, for revoke / policy change / pause / invalidate /
  issue / narrow / extend / halt / retire, a typed word (`app-typed-confirm`, shared with PI); `-409` reloads, `-202-approval` is
  pending; wave C overrides take a reason of 10–1000. Programmes carry event watches (`ri-watches-editor`; edit sends them
  only when changed — null = unchanged). Dependencies = `GET dependents?kind&id&maxDepth` (transitive, access-filtered).
  Entry points: `app-ri-entry` (identity-key search + links) on the study editor's Activity tab (`study:{id}`), backtest
  detail (`backtest:{id}`), and `app-ri-strategy-provenance` on a strategy whose `generationSource` is
  `ResearchIntelligence` (or 10): its handoff (`GET handoffs?strategyId=`, `-14` = research did not create it) with
  accountability, plus `strategy:{id}` and evidence-backtest research. Shared RI components used OUTSIDE the area must use
  inline styles (host specs do not resolve `styleUrls`). E2E: `e2e/research-intelligence.spec.ts` (mocked engine; fixtures
  `intelligence/testing/ri-fixtures*.ts`).
  **Kit migration (feat/ux-ri, 22 Dec 2026, research-ui-kit §13).** Every RI page is an `rk-page-shell` (level 2). ONE
  state vocabulary: `model/ri-states.ts` (`riState(kind, value)` → kit tone + readable label; never show a raw enum). ONE
  link resolver: `model/ri-links.ts` (`riRef('finding:12')`, `riRoute`, `crumb` + `riTrail` for the related-records trail,
  `related()` rows for `app-ri-rail`); engine reference keys render through `app-ri-ref`. Area blocks in
  `components/ri-kit` (inline styles): `app-ri-rail` (Related → What this means ≤ 3 → Provenance), `app-ri-stale` (a quiet
  refresh that fails keeps the rows and says so), `app-ri-doc-facts` (engine JSON documents as labelled facts + "As
  recorded"), `app-ri-pager`. Filters and the page live in the URL (`model/ri-url.ts`). The stop reopen event and the
  method registration take a reason (5–1000, `writeReasonProblem`) AND the typed REOPEN / REGISTER (engine gaps/ri stores it).
  **Engine gap closure (gaps/ri, 2026-12-23).** KPIs read the engine's `totals` (`types/ri-totals.types.ts`, `RiPage<T,
  TTotals>`: counted over the whole filtered, visible set, `computedAtUtc` = the strip's as-of) — never count the rows shown,
  never use the browser's clock as an as-of; a missing `totals` (older engine) reads "not counted by the engine". View key
  `proposals` (`proposal.*`). By-id reads `proposals/{id}` / `imports/{id}` for `?proposal=` / `?candidate=` not on the page;
  `llm-invocations/{id}` on the agent run; `run-state` drives the shell's halt row. Link states: boundary checks
  (`confirmationLink` …), design `precedentLink`, critic pass `resolutionId`/`resolutionLink`; severity labels
  (`severityLabel`, register `severityScale`); scorecard `previous`/`next`; findings `flagReason`; stops
  `awaitingAuthority`; benchmark runs `?suite=`.
- **Portfolio Intelligence (engine module PI; plan `docs/portfolio-intelligence-implementation-plan.md` §7/§9, area docs
  `docs/claude/portfolio-intelligence.md` (PI-1, feat/ri d9b92af83) and `docs/claude/portfolio-intelligence-compare.md`
  (PI-2, final on feat/ri 7e32901e7)).** `features/portfolio-intelligence/` (`/portfolio-intelligence/*`, sidebar Analysis →
  "Portfolio Intelligence"; route `portfolio.read`, Admin `portfolio.admin`; `portfolio.manage` gates the optional
  objective edit and queueing a comparison in the pages). ZERO-TOUCH: objectives are derived, timelines /
  reconciliations / comparisons are built by workers — every view is for an optional observer; say so. Account views
  (`accounts/:accountId/{timeline|objective|opportunities|cost-model|reconciliation|comparisons}`, context in
  `PiAccountContext`), `statistics/:id`, `comparisons/:id?view=alternatives|divergence|attribution`, `admin` (status + the
  kill switch: `POST admin/pause|resume` `{ scope: tenant|global, reason }`, reason AND the typed word `PAUSE` / `RESUME`,
  platform-wide only while acting in House; engine feat/ri 18c6f1aa8 — an older engine without the switch stays "not
  available yet" (no `paused` in `GET admin/status`, or a write answers a plain 404); `admin.paused` / `admin.resumed`
  re-read it). `paused` / `paused*` are the organisation's OWN switch; work is stopped when `paused` OR `globalPaused` —
  the page leads with the EFFECTIVE state (`pauseSwitch` / `pauseHeadline`, from the engine's `pause {paused, scope}` when
  sent), and the platform-wide state is shown to every organisation (operated from House). `-409` (the switch changed at
  the same time) closes the dialog and re-reads; `-403` for global outside House stays in the dialog. DTOs (exact engine shapes, enum NAMES) in `types/pi.types.ts` (PI-1) and
  `types/pi-compare.types.ts` (PI-2 DTOs carry JSON STRINGS — `model/pi-compare.ts` parses them defensively: unparsable =
  unavailable, never guessed); calls in `services/pi-api.service.ts` (`PiApiService`, `PiCompareApiService`), decisions in
  `model/pi-logic.ts` — `objectiveProblems`, `costMismatchLabel`, `canCompareStatistics` MIRROR the engine's
  `AccountObjectiveService.Validate`, `AccountCostModelService.Label` and `StatisticProvenance.CanCompare`; keep them in
  step. The timeline is drawn on ONE declared clock (named over every chart); a missing balance / equity is a gap, never
  zero. **PI-2 availability:** a plain 404 with no envelope = the engine does not serve the route yet → `unavailable`
  ("not available yet", re-probed every 60 s, becomes the real view on its own; `model/pi-availability.ts`), distinct
  from `-14` not-found. "What did this strategy add?" = `app-pi-what-added` (inline styles; rendered only for
  `portfolio.read`) on strategy detail (Research tab), account detail and portfolio backtest detail; host specs swap it for
  `testing/pi-what-added.stub.ts`. Queueing (`POST comparisons`) is confirmed first (it charges a look at history to the
  trial family) and carries an idempotency key. Realtime: `portfolioIntelligenceActivity` (REALTIME_EVENTS; PI-1 history kinds incl. `stream.captureStarted` and PI-2 `comparison.<status>` share it) is a tickle
  (`PiActivityService`, provided by the area shell; `viewsOf` maps kinds → views). The objective edit needs a reason AND
  the typed word `CHANGE` (`app-typed-confirm`); `-409` reloads, `-202-approval` is pending. Specs:
  `testing/pi-testbed.ts` (`setupPiAsync` stubs charts); E2E `e2e/portfolio-intelligence.spec.ts` (mocked engine
  `e2e/support/pi-engine.ts`, fixtures `testing/pi-fixtures.ts`).
  **PI-3 Author (engine `PortfolioAuthorController`, feat/ri 112c19860; area doc §"PI-3 · Author").** Shell tabs
  **Policies** (`policies`, `policies/new` — route `portfolio.manage` —, `policies/:id?version=`) and **Stress lab**
  (`stress-runs`, `stress-runs/:id`); account views `dependencies` and `capacity`. DTOs `types/pi-author.types.ts`
  (exact shapes; `JsonElement` payloads read defensively), calls `services/pi-author-api.service.ts`, decisions
  `model/pi-author.ts` (`stressProblems` MIRRORS `StressLaboratory.Validate`; `MEMBER_KEY` / `IDENTIFIER_KEY` mirror
  `PolicySchema`). Policy workspace: the source TEXT is the truth (textarea, Studio document format); the visual pane
  (`components/pi-policy-visual`) is built only from the engine's `visual` model and emits `set|unset|add|remove|rename`
  to `POST policies/visual` (registry sent back as received); the answer is adopted only when `proveRoundTrip` holds
  (splices replay to the engine's text, undo gives the sent text, `sourceOnlyPreserved`) — never re-serialise. Source-only
  nodes are read-only with a jump to their span. `POST policies/validate` (debounced, previous cancelled,
  `againstPolicyId` → "what this change invalidates") feeds diagnostics (code, path, line, column → caret) and the
  unsafe-rule banner (`unsafeRule`: `policy.forbidden.*`, `policy.input.*`, `policy.window.future`, `policy.bounds.*`).
  Saves (`expectedVersion`) classify through `saveOutcome`: `-409` opens the conflict panel (both texts, three-way merge
  via the Studio's `mergeThreeWay`, the choice only changes the editor — never re-sent), `-202-approval` pending; local
  recovery `lascodia.portfolioIntelligence.policyDraft.<id|new>` via `appStorage`. Every page says saving never changes
  the live account. Freeze / Retire need a reason and the typed word `FREEZE` / `RETIRE`; Frozen/Retired fork; "Run a
  comparison from vN" queues `ExplicitAlternatives` with `policyId`/`policyVersion` (idempotency key). Comparisons gain
  `app-pi-comparison-author` (policy provenance, stale reason, DiagnoseFirst + playbook findings, reproduce →
  digests). Stress runs read ONLY the engine's records (feat/ri 5727b9b3d, area doc "Stress runs and capacity detail —
  console contract"): `instruments[]`, `exposureKeys[]`, `freshness` (every look + buckets, policy mode, `refusedBy`),
  `exposure` (ledger entries with `ledgerState` Recorded / Pending / NotStaged), `bindingConstraints[]` (or
  `result.scenarios[].binding`: typed key, counts with denominators, `firstEvent`, the engine's `why`) — refusals
  verbatim; a record an older run lacks reads `NOT_RECORDED` ("not recorded for this run"), never a derived value.
  Capacity shows all five reasons, the stored `analysis` header and `unclassified[]` with why (truncation flagged, a set
  without a header = not recorded), and the engine's not-a-score sentence — never add a total or grade.
  Realtime kinds `policy.saved|statusChanged`, `comparison.invalidated`, `groups.updated`, `capacity.updated`,
  `stress.queued|completed` map to views `policies|stress|groups|capacity` in `viewsOf`. E2E
  `e2e/portfolio-intelligence-author.spec.ts` (mock `e2e/support/pi-author-engine.ts`, fixtures
  `testing/pi-author-fixtures.ts` — a deterministic stand-in for the engine's visual model / splices).
  **PI-4 Investigate (engine `PortfolioCommissionController`, feat/pi4 2be6cf64b; area doc §"PI-4 · Investigate").** Shell
  tabs **Observations** (computed weaknesses with numbers, evidence refs, rivals, first check, FINGERPRINT; "Commission
  now" is an optional `portfolio.manage` override, confirmed — the engine decides the outcome), **Commissions**
  (`commissions(/:id)`: outcome kind via `outcomeOfAction` / `outcomeOfCommission` — replay, answer from memory, duplicate
  / loop refused, commissioned, reopened — the bounded question's rivals, alternatives incl. Keep and the reduce-only
  control, cheapest test, stopping rule, return path, Director's forecast; the decision fixed in advance is the
  commission's own `preRegistration` (engine 87d57c2fd, list AND detail, under portfolio.read: `available` / `none` /
  `unavailable` — shown as such, never fetched from RI another way); links to the RI investigation / finding and the
  returned comparison with its verdict and `applied: false`; the engine's "RI-10 pending" note), **Proposals**
  (`proposals(/:id)`: a Held proposal lists the blocking objection-register entries; every status says nothing is
  applied) and **Benchmark** (`benchmark(/runs/:id)`: suite counts with denominators, RI-10 cases blocked, per-family
  "passed/scored", and per-case results `benchmark/runs/{id}/results` (`app-pi-benchmark-results`: failed cases first,
  filters passed / family / variant; expectation and failures may be absent for a service viewer — "not shown"; inputs and
  the model's reason only when `inputsVisible`); the 90 % bar is labelled a PLAN DEFAULT; a new run is `portfolio.admin` + typed `RUN`, and a real-model
  run names the mandate it spends). DTOs `types/pi-investigate.types.ts`, calls `services/pi-investigate-api.service.ts`,
  decisions `model/pi-investigate.ts`; a plain 404 is "not available yet". Kinds `commission.*`, `proposal.*`,
  `benchmark.*` map to views `commissions|observations`, `proposals|commissions`, `benchmark`. E2E
  `e2e/portfolio-intelligence-investigate.spec.ts` (mock `e2e/support/pi-investigate-engine.ts`).
- **PI-5 Observe / PI-6 Govern (engine `PortfolioObserveController` / `PortfolioGovernController`, final on feat/ri
  2da30212e).** Org tabs Decisions (`decisions`, `:id`: frozen state, every alternative with the constraint that ruled it
  out, prediction, disposition, follow-ups with the live account's ACTUAL (recorded) result apart from the HYPOTHETICAL
  shadow paths, score at the horizon — retrieval / numbers / interpretation / action separately and "would doing nothing
  have been better"; halt = portfolio.manage, typed HALT — it also revokes a queued application / queues the revert of an
  applied one), Scorecard (population incl. unresolved, every measure with its denominator, by objective and by market
  environment; also per account), Authority (P2 verdict, criteria with bars, demotion, the evaluation history; tighten-only
  org level `PUT admin/level` = portfolio.admin, typed TIGHTEN), Applications (`:id`: multipliers from → target, never
  above 1.0 — outside [0, 1] flagged, never clamped —, every recheck at apply time with its FR-P22 response, attempts; a
  refusal in the engine's words, incl. "comparison not Completed / verdict not ShadowCandidate"; revoke = portfolio.manage,
  typed REVOKE) and Failure behaviours. Account tabs Allocation (live; revert = portfolio.admin, typed REVERT) and Authority
  (P3: 60 trading days / 20 episodes progress, scorecard comparisons, demotion reasons, evaluations). Everything that
  affects a live account says so. DTOs `types/pi-observe.types.ts` / `pi-govern.types.ts`, calls
  `services/pi-observe-api.service.ts`, logic `model/pi-observe.ts` / `pi-govern.ts`, E2E
  `e2e/portfolio-intelligence-observe.spec.ts` / `-govern.spec.ts`.
- **PI roadmap P2 + stress re-simulation (final on feat/ri 2da30212e).** Comparison view "Frozen start & account bridge"
  (`components/pi-p2-evidence`): frozen terms (a path not run from them blocks the decision), the account bridge per
  alternative (Keep + gain + funding cost + displacement + residual = result, re-added in cents by `bridgeCheck`; a non-zero
  residual is flagged), the joint-removal interaction (never adding singles) and evidence sufficiency; `InsufficientEvidence`
  is its own verdict and a Deferred comparison names the smallest next observation. Fills read Recorded vs Hypothetical
  everywhere (alternatives, divergence inspector and table, the divergence CSV export `divergenceCsv`, decision shadow
  paths). Stress runs: each scenario's mode — re-simulated / stored-stream fallback / no bar source (`scenarioModeLabel`,
  the last from the engine's reason) — and which capacity bound (`Capacity:MaxOpenRisk`, `Capacity:Margin`,
  `capacityBound`). E2E `e2e/portfolio-intelligence-p2.spec.ts`.
- **Contract gaps closed (engine feat/ri 16180fd31).**
  - PI-6: propose-time refusals come from `GET applications/refusals` (`pi-proposal-refusals`, on applications, decision and
    allocation); no text heuristics. The tighten-only level is checked against `GET admin/level` → `ceiling.inForce` (every
    part's source and key shown); unreadable → nothing can be tightened.
  - P3 bars use the engine's numbers (`current` / `required` / `comparator` / `unit` / `parts`); on demotion rows `met` =
    TRIGGERED. Shadow-path fills use `recordedFillCount` / `hypotheticalFillCount` (null → "not recorded"). Stress
    `NoBarSource` is its own mode.
  - Comparison export: the engine's `GET comparisons/{id}/export` (all pages, origin per fill, `notes` shown;
    `comparisonExportCsv`); the page-only CSV is gone.
  - RI-12: `boundary-checks/list?questionId|investigationId|boundary`; the inspector filters server-side.
  - SX-4: `rehabilitations/list?retirementId|candidateStrategyId` (deep links from the dossier and each review); enums
    always arrive as names. SX-5: a routable divergence with a null `routeId` / `route` reads hidden (`routeAbsence`).
  - I3 visibility: a withheld record (`-14`) or a null research link reads "hidden from you or does not exist" — PI-4
    commissions / proposals and their links (`hiddenOrMissing`, pi-availability), RI-7 confirmations / handoffs /
    accountability and RI-12 checks (`hiddenOrMissing`, ri-logic), SX-4 records (`withHidden`).
- **Studio editor write gate and list states (release fixes 2026-12-22).** Every write in the study editor goes through
  `model/write-gate.ts`: `blockReason(gate, study, has)` → shared read-only, quarantined, archived (fork exempt), then the
  missing permission; the page uses `gate()` / `refusal()` / `readOnlyReason()` and never tests a key alone. A refusal names
  the real block (`blockText`); tabs get `[readOnly]` + `[readOnlyReason]`. Runs, run detail, ledger, holdouts, releases and
  release scores are `PanelState` signals with `app-rs-panel-state` + Retry — "empty" only after a successful empty read, a
  failed refresh keeps the rows shown. Engine gaps the console covers: POST notebooks (archived, read-only share), share and
  visibility (archived; visibility also quarantine), schedules and model import (archived).
- **Studio editor follow-ups (2026-12-23, `followups/studio`; view logic in `model/editor-followups.ts`).** The selected
  model in Runs & results is `rk-tab-list` sub-tabs (`?trialView=` evaluation | replay | examples | predictions | insights;
  tabs keep the old `rs-model-*` ids; a tab mounts on first visit — each examples page is a data-access event — and stays
  mounted while hidden; the run-decision inspector sits below the panel). Compare tab: **two finished runs**
  (`components/run-pair`, `?runA=&runB=`; "Compare with another run" on a run). Gaps round 2: the comparison is the
  ENGINE's — `GET studies/{id}/runs/compare?a=&b=` (candidates aligned by trial key, per-row loss on the rows BOTH runs
  scored, B − A with the seeded block bootstrap, Holm, Bonferroni intervals): its figures, intervals and units in
  `rs-rp-candidates` (verdict only where Holm keeps it; "Paired compare" → the trial comparison), the data both read in
  `rs-rp-data`, the method in `rs-rp-method`; a `-11` refusal (different data: `data.data` names each input) is said in
  words in `rs-rp-refused` (`runCompareRefusal`, `model/editor-followups.ts`). `GET runs/{id}` per side stays for context
  only (facts, `rs-rp-table` = what each read and how it ran — no pooled skill differenced, no client data-hash check). Notebooks tab: "Start a session…" asks the PAGE (the header's confirm +
  quota gate, `sessionsTick` re-reads), "Stop…" confirms (`stopNotebookConfirm`, focus on Keep it running, busy until the
  engine answers). Deploy tab: "Candidates of this study" (the page's releases) → `GET candidates/{releaseId}` → the card
  with each digest in full and the bounds table. History revisions and the Activity feed are `rk-timeline` (draft on top,
  each revision's runs linked; activity entries link the record they name); the old table / raw-JSON list stays behind a
  **Table** toggle (`rs-rev-view`, `rs-act-view`); the timeline's revision actions act on the revision picked below it
  (`rs-rev-actions`, `rs-fork-revision`). Data sources are the shared server-paged `app-data-table` (compact, column
  chooser, the grid's search box). Gaps round 2: the ENGINE sorts the whole searched list — Symbol, Timeframes stored,
  Stored span and Last candle are the sortable columns (`sortBy` = symbol | timeframes | coverage | lastUpdate,
  `sortDirection`, `sortTimeframe` from the "Span and last candle on" select; the grid shows the engine's order, no client
  re-sort); the sort is kept in `?dsSort=&dsDir=&dsTf=` while the Data tab is open (`app-data-table [initialSort]` seeds
  it). Deploy's candidate bounds table shows the engine's `observedBoundUnits` (definition, catalogue, else "unknown").
  **Build › Target (owner decision 2026-12-23): ONE target editor.** `app-rs-target-editor` (catalogue, preview, target-only
  save) is its own tab `target`, shown in Build after Study but APPENDED LAST to `TABS` (15th) so Alt+1…8 and Alt+G 1–14
  keep their tabs. It carries what the Study tab's form had (`model/target-fields.ts`): explicit / inherited per member with
  reset to default, the schema's range checks (block Apply and Save), the engine's `$.target.*` diagnostics at their member,
  source-only members (locked, "edit it in the source" → the Study tab's source on that line, never overwritten:
  `writeTarget(text, t, keep)`; Save target only is refused while one exists) and entry / both barriers / expiry read-only.
  The Study tab's Target section is a read-only summary (`rs-ve-target-summary`, `rs-ve-target-edit` → the tab); the graph's
  target node opens the tab. Feature studio has no Target section (default Diagnostics); `?tab=featureStudio&section=target`
  is redirected to `tab=target` (`targetRedirect`); the mined-copy links open `section=diagnostics`; "stored as inspection
  #N" from the Target tab opens Feature studio › Past inspections (`focusInspection`). `?revision={id}` (release/gaps deep
  link) opens History on the Table view with that revision chosen in the timeline's action row (`revisionLinkOf`).
- **RI release fixes (2026-12-22).** Programme / mandate pause and revoke need a reason AND the typed word (PAUSE / REVOKE);
  revoke opens on Cancel (`focusCancel`) and shows its typed-word line only once something wrong is typed (`blocked`); every
  RI reason is ≥ 5 characters (Stop run included). "Brief me now" confirms first (it spends LLM budget). Times read UTC with
  the zone written; a missing rate / coverage reads missing, never 0 % (`rateText`, `pct`). The stops reopen event and the
  method comparison registration collect a reason the engine stores (gaps/ri closed the gap).
- **SMX release fixes (2026-12-22).** An unknown count reads unknown, never 0: dossier `evidenceTrades` / lineage trials
  (`countText`; the engine's `evidenceTradesReason` / `lineageTrialCountReason` since 2026-12-23), feature equivalents
  (`equivalentsText` reads the engine's `equivalentsState` / `equivalentsKnown` — "not scanned" vs "none found").
  **SMX UX gaps closed (2026-12-23):** list KPIs and chips come from the engine's `totals` (over the filtered set, never the
  page) on discovery admissions / outcomes, SX-5 divergences / routes, SX-3 evaluations and SX-6 investigations; names come
  from the DTOs (`strategyName` / `strategySymbol` / `*NameState`), never a lookup; venue filters are sent to the engine;
  `routes/{id}` opens a route not on the page; backlog ages are the engine's seconds to its `atUtc`. RI investigation and PI
  comparison rails mount `ci-backlink` (smx.read only). Studio's editor honours `?revision=` (History tab, row marked).
  SX-5's headline comes from the same rows as the table (`materialityVerdict`); "Run the pass" is disabled while the module
  is off. Investigation timelines keep `?asOf` (`ci-timeline [asOf]`). Queuing a feature evaluation sends an idempotency
  key and offers nothing for a Diagnostic feature (`evaluationIntent`). Discovery "Regenerate" has its own month field and
  a confirmation naming that month.
- **PI release fixes (2026-12-22).** Timeline bars start at zero; a line point with no neighbour carries its own marker
  (`lineData`); allocation lots / refusals are a GAP when the day's opportunities are unknown (`dayAllocation`), Rejected and
  Blocked sit side by side. A missing payload number reads "not recorded" (`recorded`), never 0. Money carries the
  currency the DTO sends (comparison `startStateJson`, reconciliation `currency`, decision `stateContext` / `state` —
  `decisionCurrency`, `amount`); decision rows, scorecard, authority, objective and rules now send theirs (see "PI gap
  closure" below). Live
  state is `app-pi-live-banner` (worded, full width, undo inside); the decisions list has a "Live account" column
  (`decisionLiveState`). Every PI reason dialog opens on Cancel and shows its typed-word line only after a wrong entry
  (`typedWordProblems` / `typedBlocked`). Revoke, revert, level and benchmark run now carry an idempotency key and the
  version read (see "PI gap closure" below).
- **Link states (engine 5381633de, release candidate feat/research-portfolio-closure).** Beside each id that can point at
  research hidden from the viewer, the engine sends `linked | withheld | none`: RI-10 `summary.reopenedInvestigationLink` and
  `events[].wokenInvestigationLink`, PI-4 `observations[].commissionLink`, commission `relatedCommissionLink` /
  `duplicateOfInvestigationLink`, PI-5 decision `commissionLink` / `proposalLink`, and SX-5 divergence `routeState`
  (`routed | withheld | none`). `withheld` reads "hidden from you" (`WITHHELD`), `none` reads "none" — never an empty link
  (`linkStateOf` in pi-availability, `linkOf` in ri-stopping, `routeAbsence` in execution-logic). An older engine without
  the field keeps the "hidden from you or does not exist" wording. `e2e/intelligence-engine.spec.ts` (adopted from
  feat/research-portfolio-closure) runs the policy editor against an isolated ASP.NET only when `STUDIO_BROWSER_EXCHANGE` is set.
- **SMX SX-1 discovery queues (engine `StrategyIntelligenceController`, feat/sx1 83b3a22ae; engine `docs/claude/smx.md`
  "Discovery queues").** `features/strategy-intelligence/discovery/` (`/strategy-intelligence/discovery/*`, sidebar
  Analysis → "Discovery queues"; route `smx.read`, report regeneration `smx.admin`; `smx.*` keys in the catalog copy and
  in `legacy-role-permissions.ts` — Analyst `smx.read`, Admin every key). Tabs: Status & budgets (switches, mode, policy
  version, shares, monthly budget; per queue allotted / charged / open reserved / headroom — the engine's numbers; budget
  rows by month × queue × policy version with `asOf`), Admissions (+ detail `admissions/{id}?asOf` — the engine rewinds the
  reservation and echoes `asOfUtc`: classification reason, Revisit bases each verified / failed with evidence, refusal,
  reservation), Charges (+ detail `charges/{id}?asOf`: ledger source key, attribution, report-only flags),
  Outcomes (negative / inconclusive kept), Reopens, Revisit check (`revisits/check`, a dry run), Monthly reports
  (`reports/list?month&latestOnly&asOf` — the engine filters, the console never groups; month to date — "NOT stored" —,
  `reports/month/:month`; ZERO admissions is presented as a
  valid outcome; regenerate = confirmed POST `reports/generate`). Realtime: `smxDiscoveryActivity` (REALTIME_EVENTS; audience: members
  holding smx.read at push time) carries every `discovery.*` kind, incl. `discovery.policy.changed` (subjectType `policy`,
  engine b7b089312: the split or a total changed → only the status view re-reads); RI's `researchIntelligenceActivity` is
  not read — `DiscoveryActivityService` (area shell) tickles the pages, polls while the hub is down. The split is edited on the RI programmes page by `app-ri-discovery-shares` (`PUT research-intelligence/policy`,
  `intel.mandate`): the three shares together, summing to 1 (`sharesProblem` MIRRORS `DiscoveryQueueRules.SharesRefusal`),
  monthly totals (0 = derived), reason + typed `CHANGE POLICY`, `-409` re-reads. E2E `e2e/discovery-queues.spec.ts`
  (mock `e2e/support/discovery-engine.ts`, fixtures `discovery/testing/discovery-fixtures.ts`).
- **SMX SX-3 feature catalogue (engine `FeatureCatalogueController`, feat/sx3 48805af81; `docs/claude/smx.md` "Feature
  catalogue").** `features/strategy-intelligence/features/` (`/strategy-intelligence/features/*`, route `smx.read`; Declare
  `smx.manage`). Tabs: Status & coverage (per-kind enumerated vs catalogued with the missing keys; no build = unknown, never
  complete), Catalogue (kind / timing / symbol / timeframe / text / every version / `asOf`), entry detail (meaning,
  falsifier, lineage, timing class with every reason, search accounting — unknown trials are "unknown", never 0 —,
  versions, equivalents REPORTED never merged, evaluations, operational history), Equivalences, Evaluations (every window,
  Brier without / with, NaN as "—", the decision comparison, "forecast only" as its own outcome). Writes: declare
  (`smx.manage`; the timing preview mirrors `FeatureTimingClassifier` timing-v1, the engine states the class it decided),
  queue an evaluation (`smx.manage`; the revision is PICKED from `GET features/revisions` — frozen revisions with a feature
  manifest, ≤ 200 a page, searchable; a typed refusal is `status:false`, `-11`, data = the stored Refused evaluation id,
  message `features.diagnosticCandidate: …` — shown as a REFUSAL linking that evaluation, `evaluationOutcome`), rebuild (`smx.admin`, typed REBUILD). A private study's features read `-14` and are in no
  count. Realtime `smxFeatureActivity` (neutral `features.changed`, smx.read holders). E2E `e2e/feature-catalogue.spec.ts`.
- **SMX SX-4 strategy dossier (engine `StrategyDossierController`, feat/ri 548e89e6d; `docs/claude/smx.md` "SX-4").**
  `features/strategy-intelligence/dossier/` (`/strategy-intelligence/dossier/*`, route `smx.read`; propose `smx.manage`;
  linked from the strategy detail page for smx.read). Status, the per-strategy dossier (`dossier/{id}?asOf`), admission
  records (versions, hypothesis as stated, behaviour envelope, evidence gaps), retirement reviews (mandatory response first;
  five situations or insufficient evidence; checks in contract order, claims, negative knowledge, `ri-reopen/1` triggers
  linked to RI-10 stops; SX-5 divergence and route linked) and rehabilitations with every eligibility check. Proposing
  (`POST rehabilitations`, typed PROPOSE) creates a NEW Draft + Paused candidate and never reactivates; a `-11` refusal
  carries its checks. Realtime `smxStrategyActivity` (`strategy.*`). E2E `e2e/strategy-dossier.spec.ts`.
- **SMX SX-6 cross-capability investigations (engine `StrategyInvestigationController`, feat/ri 9326a5566;
  `docs/claude/smx.md` "SX-6").** `features/strategy-intelligence/investigations/` (`/strategy-intelligence/investigations/*`,
  route `smx.read`; Ask `smx.manage`). List (strategy / cause / state / as-of) and detail: the cause (SX-4's situation, never
  the question), the required evidence present / missing (incomplete = no action), the actions with their outcome within
  authority and the keyed effects, the Director's ranked next budget, the justification of a changed conclusion, the
  Critic's check and the recommendation. The stitched timeline (`components/ci-timeline`, per investigation and per
  strategy) lists every area with its count and the engine's `withheld` as "hidden from you or does not exist". Ask =
  `POST investigations` (strategy + question only, typed INVESTIGATE). Realtime `smxStrategyActivity`
  (`strategy.investigation*`, `strategy.rehabilitationDrafted`). Linked from the dossier. E2E `e2e/cross-investigations.spec.ts`.
- **SMX SX-5 Execution Intelligence (engine `ExecutionIntelligenceController`, feat/sx5 51ada99af; `docs/claude/smx.md`
  "SX-5").** `features/strategy-intelligence/execution/` (`/strategy-intelligence/execution/*`, route `smx.read`; "Run the
  pass now" `POST admin/analyse` is `smx.admin`, typed ANALYSE, `-11` while off). Chains per order (six stages, each with
  its clock; an unknown stage or delay is "unknown", never 0), the strategy decomposition (`strategies/{id}/decomposition`;
  spread + delay + slippage + commission re-added EXACTLY in BigInt decimals beside the engine's `exactlyReconciled`),
  rejection / partial-fill rates apart and labelled hypothetical, divergences with materiality (excess, comparable fills,
  sessions against the bars THAT analysis used — `thresholds` / the live analysis's `bars`, `{name, value, source, key}`,
  `barsOf`; the status page shows the bars in effect with their source; a row before the field says "not recorded", the
  defaults are never assumed), every piece of evidence linked (`chainOrderIds` → `chains/:orderId`, `evidence.chainIds` →
  `chains/by-id/:chainId?asOf=` as the analysis read them), the paper / live filter (`chains/list?venue=`), routes → RI
  question, the health input and the cost replay (a dry run that writes nothing). Realtime `smxExecutionActivity`
  (`execution.*`). Final contract: feat/ri f70d554c1. E2E `e2e/execution-intelligence.spec.ts`.
- **SMX SX-2 Market Intelligence (engine `MarketIntelligenceController`; `docs/claude/smx.md` "SX-2"; plan §6 "Regime
  history").** `features/strategy-intelligence/market/` (`/strategy-intelligence/market/*`, sidebar Analysis → "Market
  intelligence"; route `smx.read`, `comparisons/new` `smx.manage`; an Operator view on a record is `smx.manage`, gated in
  the page). Tabs Overview (switches — platform / capture / buffer are THIS API process's —, totals, outbox, the 13
  consumers with 0 kept, classifier in use), Regime history (`records`, filters in the URL, label bands for one symbol +
  TF from the page's rows), one record (`records/:id?asOf`: the original and every later view SIDE BY SIDE, dimensions
  with captured / rebuilt-as-of source, inputs), Classifier versions (+ `classifiers/errors?version=` — a query param, versions hold
  `/` and `#`), Declines (+ `:id`), Comparisons (+ `:id`, `new`). **SX-2 ships OFF in production** (every read `00` with
  empty lists): every page LEADS with the module-off state from the shell's one status read (`MarketStatusStore`).
  Traps: `inputsJson` / `dimensionsJson` / `detailsJson` are STRINGS (parsed tolerantly, `model/market-logic.ts`);
  `conditions` / `evidence` / `policy` / `result` are objects. Engine gaps G1–G7 closed 2026-12-23: switched off on
  `POST regime-comparisons` is HTTP 503 `-503` (`queueFailure` → disabled), `-403` / HTTP 403 a refusal; every read takes
  `asOf` (declines and comparisons too — a comparison not finished then reads Queued / Running); records filter by
  `classificationKey` / account / signal / regime and detector errors by key / predicted / realised / what an account,
  signal or strategy used (the "used by" link is exact); strategy names come on the DTOs (`strategyName`,
  `strategyNameState` named | withheld | notFound — `strategyLabel()`, never a lookup), comparisons carry
  `portfolioBacktestRunId`, `currency` and named `members`; the decline KPIs are `GET decline-flags/totals` (never the page
  shown). Realtime `smxMarketActivity` (`services/market-activity.service.ts`, provided by the shell) tickles each page;
  comparisons also poll 10 s while Queued / Running (`services/market-poll.ts`). Error rates always with counts ("6 of 50
  scorable"), no console-computed interval; the comparison difference is only the engine's `result.difference`. Both
  POSTs send an `idempotencyKey` (`newIdempotencyKey`): one per form / draft, renewed when the body changes. Fixtures
  `testing/market-fixtures.ts`, E2E
  `e2e/market-intelligence.spec.ts` (mock `e2e/support/market-intelligence-engine.ts`, `enabled: false` = production).
- **Research Intelligence RI-8 (engine `ResearchIntelligenceJudgmentController`, feat/ri 0e5820bac; area doc §"Decision
  benchmark and experiment understanding").** Tabs Descriptors, Related work, Benchmark, Sealing (`intel.admin`, route
  `research-studio/intelligence/sealing`). DTOs `types/ri-judgment.types.ts`, calls `services/ri-judgment-api.service.ts`,
  decisions `model/ri-judgment.ts` (`DESCRIPTOR_SCHEMA` MIRRORS `ExperimentDescriptorDocument.Schema`; the related /
  start-run / seal validators mirror the engine's — keep them in step). Descriptor detail: every fact of the seven
  dimensions with its source (deterministic / derived / extracted, quotes as untrusted text) or explicitly UNKNOWN — a fact
  the document omits is shown unknown, never dropped; Ambiguous is flagged. Related work: channels ranked separately,
  classification, matches / differs / reusable, executed vs proposed; "No relevant precedent" is its own state. Benchmark:
  suites, runs with every denominator (`ratioText`: 0/0 is "no cases", never 0 %), scored cases — question / expectation /
  detail are sealed material shown only to intel.admin. SEALING (FR-26): the engine removes sealed and private records
  before retrieval for everyone without intel.admin, so the console never derives a total, count, id or link from
  anything but the rows it was sent and never says how many it held back; as defence in depth a sealed row that reaches a
  viewer without intel.admin is dropped (`visibleToViewer`, `resultForViewer`) and a sealed detail reads exactly like
  `-14`. The `evaluation.sealingChanged` push is neutral (no id, no text) and re-reads EVERY RI view; `benchmark.*`
  concerns the `judgment` and `design` views. Also wired for route coverage: `POST registrations` / `POST exposure`
  (`components/ri-ledger-writes`, on Freshness, `intel.register`; `?registration=` deep-links Freshness), `POST questions`
  (`components/ri-question-form`, on Findings, `intel.review`), `GET evals/cases` (Benchmark). E2E mock engine
  `e2e/support/ri-engine.ts` answers as the engine does for intel.admin (`admin: true`, default) or scrubbed (`false`).
- **Research Intelligence RI-9 design & Critic (engine `ResearchIntelligenceDesignController`, feat/ri 40d239e87; I3
  follow-ups, engine `docs/security/ri-pi-api-recheck.md` §7).** Tab "Design & critique" (`/design`: design records,
  Critic passes, critique resolutions, design / critic suites, `?investigationId=`), details `designs/:id`,
  `critic-passes/:id`, `critic-resolutions/:id`; all `intel.read` (the engine hides a sealed / private investigation's
  records — a hidden detail is `-14`). Queuing a design / critic benchmark run (`POST design-benchmark/runs`) is
  `intel.admin`, confirmed with the typed word RUN (real-model runs name a mandate). The BLIND pass 1 (reconstruction
  without the recommendation) is always shown BEFORE the pass-2 challenge (`passPairs`; a challenge's page reads its
  iteration's blind pass). A resolution shows its deterministic checks first, then the objections. The investigation page
  embeds `components/ri-investigation-inspector` (roadmap R1): next decision, unresolved objections, alternatives
  (competing explanations, latest design rivals and outcome → action), spend (Director forecast vs actual, design
  estimate) and the Critic passes. The OBJECTION REGISTER is the engine's (`GET investigations/{id}/objections`,
  b7b089312; `registerRow` / `registerVerdict`): critiques, resolutions, design plans with their `referenceState`
  (Pending / Quarantined) and a failed lookup (`source: lookup`) shown as explicitly unresolved and blocking. The engine
  drops what the viewer may not see before computing blocking / unresolved, so the panel reads "objections visible to
  you" and never says the action is unblocked; `-14` = hidden or missing. DTOs `types/ri-design.types.ts`, calls
  `services/ri-design-api.service.ts`, decisions `model/ri-design.ts`, fixtures `testing/ri-fixtures-design.ts`, view
  `design` (`design.*` / `critic.*` kinds). E2E `e2e/research-intelligence-design.spec.ts`.
- **Research Intelligence RI-10 stopping and the timeline (engine `ResearchIntelligenceStoppingController`, feat/ri
  b7b089312; area doc §"Scoped stopping, reopening and the investigation timeline").** Tabs "Stops & reopening" (`/stops`:
  stops with filters, the seven-row stop table, the `stop-reopen` exit suite, the T14 readiness; `POST stops/events` for
  intel.admin with a reason + typed REOPEN, `-11` while stopping is off) and "Decisions" (`/decisions`, `/decisions/:subject`
  — every version of a subject's decision summary, current by default, "what would change this decision"); detail
  `stops/:id`. The SCIENTIFIC conclusion is always shown apart from the OPERATIONAL reason (`conclusionView`: an operational
  stop reads "not assessed", never a rejection), with the narrowest conclusion, the machine-readable `ri-reopen/1`
  trigger and its progress, the evidence version, the last event, the event log and the reopen history. The investigation
  page embeds `components/ri-timeline` (engine order — amendment before execution, objection before resolution — and each
  finding's corrections BESIDE it, `timelineRows`). The briefing's Decisions items split off "What would change this
  decision" (`decisionItem`); `decision:{subjectKey}` links open `/decisions/:subject`. All reads intel.read; view
  `stopping` (`stop.*`, `decision.*`). DTOs `types/ri-stopping.types.ts`, calls `services/ri-stopping-api.service.ts`,
  decisions `model/ri-stopping.ts`, fixtures `testing/ri-fixtures-stopping.ts`, E2E `e2e/research-intelligence-stopping.spec.ts`.
- **Research Intelligence RI-11 method learning and RI-12 decision boundary (engine feat/ri 548e89e6d; area doc RI-11 /
  RI-12).** Tab "Method learning" (`/method`): the protocol with its digest, switches and EXTERNAL exit status ("starts with
  the first House run", never backdated), the three-forecast scorecard (`components/ri-scorecard`: Brier vs prequential base
  rate with skill, coverage with denominators, Wilson calibration bands, Missing reasons never 0, by family / market /
  method), Director comparisons (`method/comparisons/:id`: digest verification, arms, assignments with logged probabilities
  and draw, shadow cycles, evaluations), the policy with its reversions, published scorecards, and the intel.admin
  registration (reason + typed REGISTER, `-11` while off). `method/decisions` and `method/decisions/:id`: the L1 population
  (digest validity, scores, follow-ups with Missing apart, pending reason). Tab "Decision boundary" (`/boundary-checks`,
  `:id`): Crossed / Stopped / Replayed with the six rechecks in order (`boundaryRows`: the failed premise flagged, the rest
  "not reached"), linked from the investigation inspector. Views `method` (`methodLearning.*`) and `boundary`
  (`boundary.*`). DTOs `types/ri-method.types.ts`, calls `services/ri-method-api.service.ts`, logic `model/ri-method.ts`,
  E2E `e2e/research-intelligence-method.spec.ts`.
- **Realtime audiences (engine F-3).** RI pushes reach the organisation's `intel.read` holders (loop / memory events:
  their question's audience — sealed dropped, private study → its readers); PI pushes reach `portfolio.read` holders.
  The engine never emits `descriptor.*`, `exposure.*`, PI `costModel.changed` or `comparison.running`: no case for them
  (an unknown kind re-reads every view).
- **PI on the research kit (UX redesign 2026-12-22, feat/ux-pi).** Every PI page follows `docs/design/research-ui-kit.md`:
  organisation pages are `rk-page-shell` level 2 (the area shell owns the h1), account tabs start with an `rk-section`.
  Shared PI pieces: `components/pi-state` (THE state path: skeleton / "not available yet" with the page's own testid and
  `unavailableText` / hidden-or-missing / `rk-state`), `components/pi-account-picker` (account filter as a picker over
  `trading-account/list`, the id box as its fallback — a component spec that renders it must answer that read),
  `model/pi-routes.ts` (one route per related record: PI, trading, RI; `strategyIdOfKey`), `model/pi-url.ts` (list
  filters read from / written to the query string, `replaceUrl`), `components/pi-statistics-list` (the engine's
  `GET statistics/list`; `model/pi-recent.ts` is gone), `PiAccountContext.currency` (money on a DTO without a currency —
  an older engine only). `pi.scss` makes plain anchors look like links. Live-account effects: `app-pi-live-banner` (full
  width) or `.live-chip` in a cell. Shots: `tools/visual-review/ux-shots/pi.ux-shots.spec.ts` (every PI route + dialog).
- **PI gap closure (gaps/pi, engine contract `pi-gaps-contract.md`, 23 Dec 2026).** Every field is optional in the types
  (an older engine omits it and the page falls back as before — never a guess). Shell: `app-pi-pause-banner` (`GET
  pause-status`, portfolio.read; `rk-notice` + `rk-chip`, "Paused for this organisation / platform-wide since …" in UTC,
  the engine's `note` and `readAtUtc`; re-read on `admin.paused|resumed`; a plain 404 shows nothing; portfolio.admin gets
  a link to Admin, never a control; `pauseBanner` in pi-logic). Lists are `PortfolioListPage` (`totals`, `model/pi-totals.ts`
  `totalOf` / `totalIn` / `filteredCaption`): decisions, applications, policies, commissions, proposals, comparisons (home
  and `app-pi-what-added`) take their KPIs from `totals` ("of N in the filtered list"; no totals = "—", never a page count).
  Home reads `GET accounts/summary` (portfolio.read; objective version, reconciliation, comparisons / decisions open,
  allocation managed, authority) and the newest statistics; statistics lists per account (What did it add?), per comparison
  (rail, lazy) and the statistic page's "compare with" picker. As-of = the engine's `computedAtUtc` on scorecard, observations
  and authority (read time only without it). Currency: `Measured.currency` / `report.currency` / `currencyMixed` ("mixed
  currencies"), authority criteria / parts / page `currency` (`barText(b, currency)`), objective / rules `currency`,
  decision rows `currency` (`decisionCurrency`), application `capacity` + `claimUnit`. Observations: `numberUnits` /
  `numberNotes` (`observationNumber`). Filters: decisions `comparisonId` (URL; linked from the comparison), applications
  `failureKind` (one or a comma list), comparisons status comma list ("In progress" = `Queued,Running`). Revisions show
  `authorDisplayName` (`revisionAuthorText`, raw `author` in the title). Guarded writes (`model/pi-guard.ts`): revoke /
  revert / level / benchmark run send an `idempotencyKey` made once per dialog opening (reused on retry) and
  `expectedVersion` / `expectedOwnCeiling` as read; a `-409` stays in the dialog as "Changed since you read it — reload."
  Timeline `allocation.state` decides gaps (`dayAllocation`, `allocationGapText`; `unknown` = the old derivation). Proposal
  `commissionLink` / `investigationLink`: withheld = "withheld (hidden from you)", none = "none".
- **PI account rule set editor** (`components/pi-rules-editor`, on the objective page, `portfolio.manage`):
  `PUT accounts/{id}/rules`, validation MIRRORS `AccountObjectiveService.ValidateRules` (`model/pi-rules.ts`), diff,
  reason ≤ 500 + typed word RULES, `expectedVersion` = the version read (0 for a derived-only set); `-409` reloads,
  `-202-approval` pending. An empty field is "not declared", never "no limit".
- **400 field errors.** `loadErrorMessage` keeps a `ValidationProblemDetails`'s `errors` (`field: message; …`, `$.`
  dropped; `validationErrors` for the list), so model-binding failures (engine O-1) show what was wrong, not "HTTP 400".
- **One build, two panes (roadmap I1/I3).** RI and PI ship together: `core/auth/intelligence-integration.spec.ts` (both
  permission sets, both event streams, both route trees) and `e2e/intelligence-integrated.spec.ts` (both mocked engines at
  once: permission sets, hub-down polling per area, deep links across panes). Run the Studio, RI, PI and integrated
  suites in ONE Playwright invocation.
- **Engine release E console (2026-12-22).** Risk profiles: daily / total drawdown and risk per trade of 100 or more
  mean "No limit" (engine `RiskProfileLimits`; flags `…NoLimit`, `limitProblems`) — `features/risk-profiles/risk-profile-limits.ts`;
  the editor's "No limit" toggle sends exactly 100; an invalid profile (Tier 2 refuses every account, alert
  `risk-profile-invalid:{id}`) is bannered and badged. Feed health: `staleSkipped` rows (`MarketData:StaleSymbolSkipDays`)
  are their own neutral state "Stale, skipped" (status stays `idle`; the summary subtracts them from idle), live symbols
  list `staleSeries`. Candle source (`PUT admin/ea/candle-source`, `platform.data.manage`): the engine's pre-flight refusal
  stays inside the confirmation, "Force" needs a reason of 10–500 characters (`candle-source.logic.ts`), and the panel lists
  designation changes from `GET config/history?prefix=MarketData:CandleStreamInstanceId`. `/trading-accounts/swap-policy`
  (`features/trading-accounts/swap-policy/`, `accounts.read`; Detect / Edit / Confirm / Dismiss `accounts.manage`):
  Standard / SwapFree / Custom per account, detection evidence, suggestions (never applied without a confirm);
  `swap-policy.logic.ts` mirrors `AccountSwapPolicies.Validate`. EA sub-stages `Retry.*` / `GiveUp.*` (EA 8.47.318+)
  carry a "Retrying n/m" / "Gave up" chip on the rejection views (`features/signal-rejections/sub-stage.ts`).
- **EA instances on `ea.read` (gaps round 2, engine de9288c8e).** Every EA instance READ route takes `ea.read`
  (Operator + RiskManager; `access.operator` implies it), so the route rule is `ea-instances: rule(EaRead, AccessOperator)`
  and the sidebar entry follows it. The writes did not move: every control that calls one (`EAAdminService` commands,
  config / profiles / fill mode / spread pad / breakeven / daily target, `EaOpsService` terminal actions, deploy,
  auto-heal, prune, host-log requests, trading window, pending-signal re-validation, the spread-pad master, the
  positions / orders chart's close / cancel / SL-TP drag, the fleet bar) is shown only when
  `injectEaCanOperate()` (`features/ea-instances/ea-write-access.ts`) holds; a stricter key keeps its own check too
  (candle source: `platform.data.manage` AND `access.operator`). A read-only viewer gets the values
  (`app-ea-read-only-facts`, never empty inputs) and ONE `app-ea-read-only-note` per panel ("Read only: changing … needs
  `access.operator`", `data-testid="ea-readonly-<panel>"`) — never a silent disable. Specs render each component for
  `EA_READ_ONLY` and `EA_OPERATOR` (`features/ea-instances/testing/ea-access.testing.ts`); e2e `e2e/ea-read-only.spec.ts`.
- **Area follow-ups (followups/areas, 2026-12-23).**
  - **RI.** The standing-policy edit (`ri-programmes-policy-drawer`) and mandate narrow / extend (`ri-mandate-edit-drawer`)
    are `rk-split-view` side drawers; closing one discards the draft, but not while the review dialog is open or a write is
    in flight. The issue form (`app-ri-mandate-form [linkable]`) sends `spec.programmeId` / `spec.questionId` from pickers
    over `programmes/list?search=` and `questions/list?search=&programmeId=` (gaps round 2: the engine searches — text,
    case-insensitive, or `#id` — and pages `RI_MAX_PAGE_SIZE` = 200; "Show more" (`-programme-more` / `-question-more`)
    appends the next page; choosing a programme re-reads ITS questions; an unscoped question label names its
    `programmeId`, and a question of another programme is an issue problem before sending — the engine refuses it with
    -11 too); narrow and extend show them as "kept as issued" (the engine's `Apply` ignores both on edit). The programmes
    list takes `?search=` (`ri-programmes-search`); the programme detail lists its own questions
    (`ri-programme-questions`, `questions/list?programmeId=`, 25, "All of them in memory" → findings `?qprogramme=`);
    the findings page's questions filter by programme (`ri-findings-qprogramme`) and show a Programme column. Scorecard calibration is a reliability chart
    (`ri-sc-reliability-<kind>`, `model/ri-calibration.ts`); the band table `ri-sc-bands-<kind>` sits behind its Table
    toggle, rows `ri-sc-band-<kind>-<i>` — a spec clicks Table first.
  - **SMX id pickers.** `features/strategy-intelligence/components/smx-id-picker` (`app-smx-id-picker`) is a THIN wrapper
    over the kit's `rk-combobox` (kit v4): it only builds the `source` per kind (`smx-id-picker.logic.ts` maps rows to
    options), `permitted` from the read's key and `reloadKey` = the strategy a backtest list is read for. It replaces typed strategy / backtest / portfolio-backtest / account id boxes on sd-propose, mi-queue, ei-replay and
    ci-ask. The value stays the id AS TEXT and the page's `data-testid` sits on the text box, so bodies, validation and
    `fill('42')` are unchanged. Lists are read LAZILY (focus / ArrowDown / a search): `strategy/list` (engine search on
    name / symbol / id, case-insensitive on every provider — no console lowercasing), `backtest/list` (`filter.search`:
    symbol / strategy name / error / id, gaps round 2; within `[strategyId]`), `GET portfolio-backtest/list?search=`
    (paged, gaps round 2 — not the newest-50 `GET portfolio-backtest?limit=50`) — all `strategies.read`, engine-searched
    with the kit's 250 ms debounce —, `trading-account/list` — `accounts.read`, filtered in the browser. No key → the note names it and no read is made; a refusal or failure
    shows the engine's words + Retry, never an empty list. A spec that focuses one must answer its read.
  - **Rehabilitation overrides.** sd-propose sends `candidate.scriptSource` / `scriptInputsJson` / `regimeGateJson` /
    `sessionFilterJson` (`RehabilitationCandidateConfig`): Inherited = null (the engine inherits), Remove = `{}` (no
    gate), never `""`. `regimeGateProblems` / `sessionFilterProblems` in `dossier-logic.ts` MIRROR `RegimeGateRules` /
    `SessionFilterRules` (the propose command itself does not validate them — engine gap); the typed editors are the
    strategy form's `app-sub-config-editor`.
  - **Links into SX-2.** `market/model/market-links.ts` builds every cross-area link into the market pages from the
    filters they read (records: strategyId / modelId / tradingAccountId / tradeSignalId / classificationKey / symbol /
    timeframe / from / to / asOf; declines: strategyId / asOf; comparisons: tradingAccountId / strategyId / asOf); a
    filter the source does not carry is left off, never guessed. `app-mi-related-links` (inline styles) renders them only
    for `canSeePath('/strategy-intelligence/market')`. Used on strategy detail, ML model detail, the PI account shell, the
    SX-4 dossier rail and the SX-5 strategy / divergence rails. The divergence rail is EXACT since gaps round 2
    (`divergenceMarketLinks`): the DTO's `tradingAccountId` / `tradeSignalId` / `classificationKey` (set only when every
    chain shares one; lists `…Ids` / `classificationKeys` always) → the record by its key, filtered by account and signal,
    and comparisons by account. Without a single key it falls back to the strategy's labels over the window (or the one
    signal's labels) and the `<testId>-note` says why ("its chains span 2 classifications", "the engine sent no …").
  - **PI reconciliation months chart** (`pi-rec-months-chart`, `reconciliationMonthsChart` / `reconciliationMonthsTable`
    in `model/pi-charts.ts`): actual vs expected change as paired bars and the difference as a line on ONE money axis,
    from the report the tab already loaded (no extra read); an unavailable balance is a gap, a month outside the
    tolerance has a larger ringed dot; Table toggle `pi-rec-months-chart-table` (rows `pi-rec-months-chart-row-<i>`). The
    full months table `pi-rec-months-table` stays below it. Specs use `setupPiAsync(…, [RkMiniChartComponent])`.

## Verifying in a browser

A green `ng build` only proves it typechecks. `.claude/skills/browser-verify` drives the app with
Playwright + Chromium, screenshots it, and reports console/network errors.

**Signing in.** The login form's passwordless **Developer** tab is gone (both auth modes), and the
engine's dev-token endpoint (`POST /auth/token`) now answers 404 unless explicitly opted in from a
loopback caller (engine f1245cae) — on 2026-10-19 it was found minting a ~1-year Admin JWT for
anyone reaching the public tunnel. Caddy also refuses that path. With `bffAuth` OFF, for automation
mint a JWT from the engine's `JWT_SECRET_KEY` (`.env`) carrying the five identity claims (`passportId`,
`firstName`, `lastName`, `email`, `mobileNo`), `adminUserId: "1"`, `is_superadmin: "true"` and the MS
role claim `["SuperAdmin","Admin","Operator"]`, inject it into `sessionStorage['lascodia.auth.token']`,
and seed `lascodia.auth.perms` with `data.permissions` from `GET /admin/auth/me` (a restored admin
token without cached permissions now loads them before the first route, but seeding saves the round
trip). `tools/visual-review/README.md` has the details. With `bffAuth` ON there is no token to inject:
the session is the HttpOnly `__Host-lascodia-session` cookie from a real Keycloak sign-in at
`/bff/login` — drive the sign-in, or crawl a `serve-dist.js` build whose `config.json` keeps the flag off.

**Never let a driver write to the live engine.** Both :8080 and a local build talk to the LIVE
engine. Every script in `tools/visual-review/` aborts non-GET engine calls except the read-POSTs in
`read-posts.js`; copy that `context.route` block into any new driver before its first click — an
unblocked crawl once sent real Telegram test alerts by clicking a "Send test" button it took for a tab.

**Full review tooling** (`tools/visual-review/`): `crawl.js` (every route + tab, both themes, any
width), `interact.js` (clicks every safe button, records dialogs that ignore Escape, one-click
writes, dead buttons), `modals.js`, `login-shot.js`, and `serve-dist.js` (serves a production build
on :4300 with the Caddy routing, so a fix can be crawled before it is published).

`require('playwright')` resolves from the **script's** location, not the cwd — keep the driver
inside the repo. Verify against `http://localhost:8080` to test a published release, or `:4300`
(`serve-dist.js`) for work in progress. A 401 on `/auth/whoami` before sign-in is the normal
cold-session probe, not a regression.

## Directory map

```
src/app/
  core/       api (envelope, optimistic updates), auth (sign-in, BFF session, permissions,
              route table, step-up), storage (per-person localStorage), config, realtime, polling,
              stores, feature-flags, scope (account scoping), assistant, keyboard, theme, observability
  shared/     DataTable, ChartCard, StatusBadge, trading-chart, form-field, command palette
  features/   one folder per feature (69) — orders, positions, ea-instances, market-data,
              martingale, spot-sweep, llm-backtest, analysis-monitors, …; iam (organisation
              administration), organisation (organisation console: terminals, settings, risk,
              subscriptions, alert channels, LLM), platform (platform console), invite (/invite/:token)
  layout/     sidebar, header, breadcrumbs, shell
public/       config.json (runtime config + feature flags), icons, manifest
scripts/      release.sh (deploy), generate-icons.mjs, bundle-stats.mjs, generate-permissions.mjs
docs/         TUNNEL.md (tunnel/proxy runbook), permission-catalog.json (copy of the engine's), specs
```

Path aliases: `@core/*`, `@shared/*`, `@features/*`, `@env/*` — set in `tsconfig.json` and mirrored
in `vitest.config.mts`. Adding one means editing both.

### Pine scripts (engine ADR-0027)

Script strategies are authored, backtested and watched live in `features/scripting/`: the CodeMirror 6
Pine mode and its catalog-driven autocomplete, hover and signature help (`pine/`, `components/pine-editor`),
the inputs form, the Strategy report, script backtests, live status, alerts, the screener and the libraries
page. `shared/pine-chart` draws every plot, drawing and table a script outputs. The wire contract is the
engine's `docs/api/scripting-api.md`; the language catalog comes from `GET scripting/catalog` (ETag-cached),
so a new built-in needs no console change.

- **Units vs lots.** Pine quantities are TradingView units (`qty = 100000` = one EURUSD lot). The report,
  replay and live emulator speak units; broker positions and backtest lot columns speak lots. Label which
  one a number is — the live tab shows both.
- **Script backtests send no `initialBalance`.** The engine takes the script's `initial_capital` (or its
  default), and the form shows that capital read-only with its source.
- **Submit for approval is a background job.** `POST strategy/{id}/submit-for-approval` returns a job id
  at once; poll `GET …/submit-for-approval/{jobId}`. A synchronous call died at the ~100 s tunnel cut-off.
- **Paper-only stage.** A Paused Draft script gets "Start paper trading" on its detail page
  (`PUT strategy/{id}/start-paper-trading`, Draft → PaperTrading: paper executions, no gates, nothing sent to
  an account); "Stop paper trading" moves it back. A PaperTrading script is submitted for approval like a
  Draft, and an activation refusal points it there too (`util/activation.ts`).
- **Lifecycle actions answer HTTP 200 with `status: false` when refused** — read the envelope, not just the
  transport. Delete is refused for a script strategy that still holds positions (engine D131).
- `/pine-chart-lab` is a development page: always on under `ng serve`, and in a release only where the
  `pine-chart-lab` flag admits (Admin only, off in `config.json`).
- **Scripts on the chart-analysis chart** (`features/chart-analysis/scripts`). Each script keeps one
  renderer by its key (`ScriptLayers`): its pane keeps its height and place, a new result or display setting
  never rebuilds it, and ticks reach it only as an anchor `update()` — never a re-render. Every run goes
  through `LiveRerunScheduler` (one in flight per script, spaced by its round trip, held while the tab is
  hidden); a `-429` busy refusal backs off quietly and is never shown as a script error (contract C5). Runs
  are computed on the bars the chart draws (`chartType: 'heikinashi'` under Heikin-Ashi; price-based styles
  say "not available"), and in Bar Replay every run ends at the head (`toUtc` = the head bar's close) — a
  run that reaches past the head is not drawn, nor read by a status line, table or the Strategy Tester (no
  look-ahead). Style/Visibility apply on the client (`styleRenderModel`, saved in the layout's
  `WorkspaceScript.display`). The dock holds the Pine Editor, the Strategy Tester (the shared report, a
  virtualised List of trades the chart's fill arrows select in, deep backtest for engine strategies) and Pine
  Logs / trace / profiler — the last session-only. Named input templates are a synced chart pref
  (`lascodia.chart.scriptInputTemplates.v1`).
- **Bar Replay** (CC-I4, `features/chart-analysis/replay`): a view over the loaded bars (`ReplayController`) —
  start at a clicked bar or a date (history loaded back to it), step / play / Shift+→ ← ↓, intrabar steps from
  1m (1h above a day) loaded in chunks; scripts run to the last CLOSED bar, indicators step through the engine's
  replay sessions (`replay-script-sessions.ts`, only when the engine window lines up; else full runs). Paper
  trades are browser-only (`paper-broker.ts`: Bid bars, buys at bid + the bar's recorded `spreadPoints`) —
  replay never calls an order path.
- **Layout state v2** (CC-I5, `workspace/workspace-state.ts`): the main chart's v1 fields at the top level,
  the other charts in `charts[]` (own studies, Pine indicators, link group), `link` / `sync`. Every state is
  read through `migrateWorkspaceState` (v1 split panels → `charts`, nothing dropped). Other charts' scripts
  reuse the main chart's identical run (`chart-panels.ts sharedRun`) and re-run per new bar, not per tick.
  One undo history (`undo-history.ts`) covers drawings (store markers), studies, scripts and settings; the
  page asks in `ScriptDialogService` dialogs (`dialog/chart-dialogs.ts`), never `prompt()` / `confirm()`.
- **Live scripts are warm, and say what is not final** (PC-I1, PC-I9). An indicator on the live standard
  chart is run with `keepWarm`; the engine then executes only new candles and quotes and pushes `scriptFrame`
  (≤1/s), which `warm-sessions.ts` folds into the run on the chart (`mergeOutputs`, the replay merge) — no run
  per tick while the scripting hub is connected; a gap resyncs (`GET scripting/sessions/{id}/frame`), a
  reset runs it again. `realtime-truth.ts` fades whatever sits on the forming bar, marks drawings made there
  provisional (tooltip), and flags a plot that changed on an already-closed bar ("Repaints" on the chip).
- **Alerts on chart scripts** (SS-I1): the chip's bell opens `app-chart-script-alert-form` (a saved "My
  scripts" script only — the engine snapshots it); the alert manager's "Script alerts" tab lists, re-arms,
  pauses and logs them; their `alertFired` (`source: 'chart-script'`) pops up only after
  `GET scripting/alerts/{id}` confirms the owner.

## Gotchas that have cost real time

- **Account-scoped effects need both `accountIdsKey` and `untracked`.** Either half alone leaves a
  30-second refetch storm:

  ```ts
  effect(() => {
    this.accountScope.accountIdsKey(); // a string — stable across refreshes
    untracked(() => {
      this.reloadTable();
      this.loadSummary();
    }); // body must not track
  });
  ```

- **Component SCSS has a hard 28 kB error budget** (`anyComponentStyle` in `angular.json`, raised
  from 24 kB). Three components already exceed the 16 kB warning; `market-data-page` is the worst
  at ~26 kB and the honest fix is splitting the page, not raising the budget again.
- **Every dialog, drawer and menu uses `appModalA11y`** (`shared/directives/modal-a11y.directive.ts`):
  focus moves in, Escape closes the topmost one, Tab is trapped (`[appModalA11yTrap]="false"` for
  menus), focus returns to the trigger. Element-level `(keydown.escape)` never fired — focus stayed on
  the trigger — and `autofocus` does nothing on inserted nodes. A confirmation of a consequential
  action puts `data-autofocus` on the SAFE button. The 2026-10-19 review found Escape closed 1 of 7.
- **A consequential write never fires from one click.** Engine-config toggles, modes, pins,
  resolve/discard, activate: confirm first (`app-confirm-dialog`). Read the envelope, not the
  transport: `PUT /config` answers HTTP 200 for applied, `QueuedForCoolingOff` and refused alike —
  use `ConfigUpsertResponse.outcome` / `isQueuedForCoolingOff()`.
- **An assistant approval card keeps the page's typed word** (assistant-modules, 2026-12-25; engine
  `AssistantTypedConfirmation`). A card the engine stamps `args.confirmation = {word, why}` (pausing Research Studio
  admissions → `PAUSE`, revoking every notebook kernel grant → `REVOKE`) renders `app-typed-confirm` under its safety
  strip, and "Confirm & run" stays disabled until the word matches (`approveBlockedByWord`, the same `typedMatches`
  rule); the resolve sends `typedConfirmation`, and the engine refuses without it (`-28`, card stays Pending — the
  field is cleared and the refusal shown on the card). Such a card is left out of batch approve (`batchableCards`):
  a batch carries no word. Helpers and spec: `analysis-chat/card-safety.ts`, `card-typed-word.spec.ts`.
  **D13 (2026-12-25):** a reviewed research card (`confirmation.reasonRequired`, e.g. an SD campaign commission or
  cancel, a laboratory investigation, a PI comparison) also asks the operator's reason on the card (at least
  `reasonMin`, default 5; sent as the resolve's `reason`; `-28` without it) and stays out of batch approve. A card whose
  execution the access layer answered reads `actionStatusLabel`: `SentForApproval` → "Sent for approval",
  `NeedsStepUp` → "Needs step-up — finish on the page" — never Failed.
- **Component styles stay scoped.** Two ea-instances components leaked `.btn`, `.actions` and `code`
  rules to every page after a visit. No `ViewEncapsulation.None` / global selectors from a feature.
- **Refresh buttons give feedback:** `app-refresh-button` bound to the resource's in-flight flag;
  `resource.loading()` is only the first paint. Refetch-on-input effects use `refetchOnChange`
  (`core/polling`) — a plain effect fires on start-up and cancels the page's first request.
- **"Real" in the account scope means not engine-paper**, not a broker Real account — four of the five
  live accounts are broker Demo. Label by `accountType` (see the header pill).
- **Backtest metric units:** `TotalReturn` and `MaxDrawdownPct` are already percentages,
  `WinRate` is a fraction. Don't rescale client-side.
- `eslint` must keep ignoring `storybook-static/` and `.tmp-workflows/` — they are build output and
  produced 21 phantom errors before `eslint.config.mjs` was told to skip them.
