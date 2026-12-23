# Research UI kit — the design language of Studio, RI, PI and SMX

Status: **v3** — the owner approved the direction on 22 Dec 2026; the area agents migrate their pages with §13.
v3 (23 Dec) adds what the six area agents asked for (§14), v4 what the follow-up agents asked for (§15). Every change
is additive: existing bindings keep working. Every later agent that touches
a page under `features/research-studio` (Studio, `intelligence/` = RI), `features/portfolio-intelligence` (PI) or
`features/strategy-intelligence/{discovery,dossier,execution,features,investigations}` (SMX) follows this document.
The owner's bar: _every page comprehensive, dense, intuitive and very beautiful_.

Components: `src/app/shared/components/research-kit/` (import from the barrel `@shared/components/research-kit`).
Tokens: `src/styles/_tokens.scss` (the `--rk-*` block). Global pieces: `src/styles/_research-kit.scss` (`.rk-table`
only). Screenshot driver: `tools/visual-review/ux-shots/`. Audit: `docs/design/research-ui-audit-2026-12-22.md`.

---

## 1. Principles

1. **Lead with the answer.** The first screen says what the record is, what state it is in, and what (if anything) the
   reader can do. Detail follows in the order a person investigates it.
2. **Dense, not cramped.** 30 px rows, 12–13 px text, tabular figures, hairline separators instead of boxes inside
   boxes. Whitespace separates _groups_, never items.
3. **Every number has a unit, a denominator or the word "unknown".** And the strip it sits in has one as-of.
4. **State is never colour alone.** Glyph + word + tint; the same meaning has the same tone in every area.
5. **Related records are one click away.** A trail of related records above the title, links in every cell that names
   a record, a "Related records" rail.
6. **Failure ≠ empty ≠ hidden ≠ refused.** Each has its own words, and a refusal names the permission.
7. **Zero-touch stays visible.** RI and PI run on their own: say so in the lede; never present an override as required.
8. **One brand.** The kit extends `_tokens.scss`; it never forks colours, type or radii.

## 2. Layout grid

- Content max width: `--content-max-width` (1440 px), as today. The page body is a 12-column fluid grid with 12 px
  gutters (`--rk-gap`); the kit expresses it as two named tracks rather than column counts:
  - **body** `minmax(0, 1fr)` and **rail** `minmax(280px, 340px)` (`--rk-rail-w`) from **1200 px**; below, the rail
    stacks under the body.
  - Inside the body, card grids use `repeat(auto-fill, minmax(min(100%, N px), 1fr))` — 360 px for charts, 420 px for
    paired sections, 138 px for KPI tiles. `min(100%, …)` is mandatory: it is what keeps 200 % zoom (720 px) free of
    sideways scroll.
- Vertical rhythm: 12 px between sections, 8 px between tiles, 4 px between a label and its value.
- **No sideways page scroll at 720 px.** A wide table scrolls inside its own `.rk-table-wrap` (focusable, labelled
  region); nothing else may overflow. Every flex row sets `min-width: 0` on its items.

## 3. Page anatomy (`rk-page-shell`)

```
Related › Programme #3 › Question #41 › Investigation #21            ← trail of RELATED records (not the URL)
INVESTIGATION #21 · DEVELOPMENT TRACK · ITERATION 1                   ← eyebrow
Compression vs momentum  [◆ Analysing] [▲ Outcome: open]       [Refresh] [Secondary] [Primary]
The loop decides … Read only — research never waits for an observer.  ← lede (one or two sentences)
┌ key facts (fact grid, ≤ 9, sunken surface) ─────────────────────────────────────────────────┐
┌ KPI strip (4–8 tiles) ────────────────────────────────────────────────────────────────────────┐
as of 22 Dec 2026, 14:05 UTC · engine record v3 · updated …          ← ONE as-of / source line
notices (zero-touch, warnings, live-account banners)
┌ body sections ─────────────────────────────┐ ┌ rail ───────────────┐
│ where it is → what is tested → evidence →  │ │ Related records     │
│ objections → history                       │ │ What this means     │
└────────────────────────────────────────────┘ │ Provenance          │
                                               └─────────────────────┘
```

- `level` 1 on a top-level page (it owns the `h1`), 2 inside an area shell (RI, PI, SMX shells own the `h1`).
- **Actions:** at most one primary (`btn-primary`), up to three secondary (`btn`), the rest in the section that owns
  them. Every button is a real `.btn` (the 16 Dec review found unstyled buttons) at `btn-sm` in headers and toolbars.
- **Eyebrow** = area · record kind · the two facts that identify it. **Title** = the record's own name, never the id
  alone.
- **Rail** order: Related records → What this means (derived hints) → Provenance (chips) → secondary lists. The rail is
  **standard on a detail record that has related links** and is **omitted on a simple record** (a record with no related
  links, a list, a form). "What this means" holds **at most three** hints, most consequential first, each saying only
  what the record on screen shows.
- **Facts:** one to three facts ride **inline in the header** (`rk-page-shell` does this on its own); a full-width
  panel is for four or more. Never a full-width panel for a single fact.
- **Area navigation** (`rk-tab-nav`): one compact row of links (34 px); what does not fit goes into a **More** menu;
  the active tab is always in the row. Links keep their routes, `aria-current="page"`, names and test ids (a tab in
  the menu is the same link, hidden until More opens). Record views inside an area (PI account views) may keep a
  wrapping segmented row when every view must stay one keystroke away.
- **The assistant launcher** is the **Ask** button in the console header (⌘/ too). Nothing floats over page content;
  sticky bottom bars need no clearance (`--assistant-fab-clearance` is 0).
- Record pages inside an account/area shell (PI account tabs) put the shell's header once; tabs are a segmented
  control (`nav` + links with `aria-current="page"`), and the tab's page starts with an `rk-section`.

## 4. Density, type and colour roles

### Density scale

| Token              | Value      | Use                                                  |
| ------------------ | ---------- | ---------------------------------------------------- |
| `--rk-row-h`       | 30 px      | table rows (`.rk-table`, `app-data-table` compact)   |
| `--rk-row-h-comfy` | 36 px      | a table a person edits in                            |
| header row         | 30 / 32 px | static / ag-grid header                              |
| control height     | 28–30 px   | inputs, `btn-sm`, segmented controls in toolbars     |
| section padding    | 10–14 px   | `rk-section` header 10/14, body 12/14                |
| KPI tile           | 8/10/12 px | `app-metric-card [compact]`                          |

### Type ramp (system sans, `--font-family`)

| Role                   | Size / weight         | Notes                                            |
| ---------------------- | --------------------- | ------------------------------------------------ |
| Page title             | 20 / 650, −0.015em    | `rk-page-shell`                                  |
| Section title          | 13.5 / 650            | sentence case                                    |
| Body, cells            | 13 / 400 (cells 12.5) | line-height 1.45                                 |
| Labels (facts, KPIs)   | 10.5 / 600 UPPERCASE  | tracking 0.05em, `--text-secondary`              |
| KPI figure             | 18 / 600 tabular      | unit at 0.6em, secondary ink                     |
| Captions, provenance   | 11–12 / 400           | `--text-secondary`                               |
| Mono (ids, keys, sha)  | 11.5–12 `--font-mono` | never for prose                                  |

**Numbers:** `font-variant-numeric: tabular-nums` in every column, strip and axis; right-aligned in tables (`.num`,
`rkNumberCol`); a true minus (−) and an explicit sign on deltas (`signed()`); thousands grouped (`num()`).

### Colour roles (extend, never fork)

Surfaces: page `--bg-primary`; card `--rk-surface` (white / #141416); sunken (fact grid, table header, chips)
`--rk-surface-sunken`; hover `--rk-surface-hover`; hairlines `--rk-hairline` / `--rk-hairline-strong`. Ink stays
`--text-primary/secondary/tertiary` (all AA on every surface). Accent stays `--accent` (links, focus, the one primary
action, selected tab). P&L stays `--profit` / `--loss` — used for money signs only, never for states.

## 5. State colours (`rk-states.ts`, `rk-chip`)

Eight tones, each = glyph + word + 11 % tint (16 % in dark) of the brand's AA `--tone-*` ink. **Warning is a true
amber brand-wide** (owner 2026-12-22): `--warning` / `--tone-amber` light `#8f5300` (6.2:1 on white, 5.7:1 on
`--bg-secondary`, 5.1:1 on `--bg-tertiary`, white text on it 6.2:1), dark `#ff9f0a` (8.3:1 on `--bg-secondary`,
6.8:1 on `--bg-tertiary`). The old `#b52a00` read as red beside `--loss`.

| Tone       | Glyph | Token              | Means                                                         |
| ---------- | ----- | ------------------ | ------------------------------------------------------------- |
| `ok`       | ●     | `--rk-tone-ok`     | met, healthy, supported, completed, observed                  |
| `warn`     | ▲     | `--rk-tone-warn`   | open, stale, pending, inconclusive, needs a look              |
| `bad`      | ■     | `--rk-tone-bad`    | failed, invalidated, blocking, refused, feed unavailable      |
| `info`     | ◆     | `--rk-tone-info`   | in progress, running, routed/linked, a rejection AS A RESULT  |
| `neutral`  | ○     | `--rk-tone-neutral`| none, closed, archived, superseded, not assessed              |
| `external` | ◇     | `--rk-tone-external`| depends on something outside the engine (a real user, a vendor) |
| `hidden`   | ⊘     | `--rk-tone-hidden` | withheld — dashed outline, no tint                            |
| `accent`   | ◆     | `--rk-tone-accent` | a highlighted figure (combined N)                             |

Resolvers — use them; do not invent per-page maps:

- **Verdicts** `verdictState()`: Supported / ShadowCandidate / Passed → ok; Rejected (in scope) / Keep → **info** (a
  rejection is information, not an error); Inconclusive / InsufficientEvidence / Deferred / Exploratory → warn;
  Invalidated / Failed → bad; Superseded / Withdrawn → neutral.
- **Requirements** `requirementState()`: met → ok, open → warn, external → external, triggered (demotion) → bad.
- **Freshness / health** `healthState()`: healthy / observed → ok; stale / degraded / partial → warn; failed /
  feed unavailable → bad; running / queued → info.
- **Visibility link states** `linkState()` for the engine's `withheld` / `none` / `routed`: routed → info "Linked"
  (render the link), none → neutral "None" ("there is no related record"), withheld → hidden "Hidden from you or does
  not exist" (the engine answers the same for missing and withheld, on purpose — never guess which, never count them).
- **Progress** `progressState()`: runs, loop stages, jobs.

Screen readers hear the label, then the tone word in brackets ("Stale (attention)") — the visible text stays first
(label-in-name).

## 6. Components (all standalone, OnPush, inline styles so host specs render them)

| #  | Component / helper                | What it is                                                                                     |
| -- | --------------------------------- | ---------------------------------------------------------------------------------------------- |
| 1  | `rk-page-shell`                   | trail of related records, eyebrow, title + status slot, actions, lede, facts, KPI strip with one as-of, notices, body + rail |
| 2  | `rk-kpi-strip`                    | 4–8 compact `app-metric-card` tiles (extended: `compact`, `unit`, `deltaText`, `deltaTone`) + one as-of/source line |
| 3  | `rk-fact-grid`                    | `<dl>` of labelled facts: units, asides, links, state chips, mono, "not sent" for a missing value |
| 4  | `rk-chip`                         | state / fact (provenance: source, version, sha, as-of) / count chip; link when `route` is set |
| 5  | `rk-section`                      | the card: title, count, hint, inline `[rkToolbar]`, tone rule, `flush` body for tables         |
| 6  | dense table preset                | `app-data-table` gains `density="compact"`, `[columnChooser]`, `maxHeight` (sticky header), `gridLabel`; `rkNumberCol` / `rkDateCol` / `rkTextCol`; static `.rk-table` |
| 7  | `rk-split-view`                   | master-detail: side panel ≥ 1180 px, modal drawer below; `appModalA11y`, Escape, focus return |
| 8  | `rk-timeline`                     | vertical rail, tone dot, UTC time, kind + title + chip, detail, link — engine order            |
| 9  | `rk-mini-chart` + `rk-chart.ts`   | compact chart card on `app-chart-card` with unit, clock note, empty sentence, **Table** toggle; `rkStyleChart()` palette/chrome |
| 10 | `rk-state`                        | loading / empty / hidden / notFound / noPermission (names the key and why) / disabled / error; accepts a Studio `PanelState`, keeps the `rs-panel-*` test ids |
| 11 | `rk-skeleton`                     | first paint in the shape of what comes: `kpis`, `facts`, `table`, `chart`                      |
| 12 | `rk-confirm-action`               | consequential action: `app-confirm-dialog` + what changes / what does not / undo + optional `app-typed-confirm` word |
| 13 | `rk-tab-nav`                      | compact area tab row: one line, overflow into More, active tab always in the row; same links and test ids; v3: `group`, `queryParams` tabs |
| 14 | `rk-tab-list`                     | v3: in-page ARIA tabs (switch a view, no routing), arrows/Home/End, groups, counts |
| 15 | `rk-segmented`                    | v3: one choice of 2–6 short options (window, view, filter) — `aria-pressed` group |
| 16 | `rk-switch`                       | v3: on/off (`role="switch"`); `controlled` = the caller flips it after its write |
| 17 | `rk-pager`                        | v3: engine-paged lists: "26–50 of 88 studies", previous / next, page of pages, optional size |
| 18 | `rk-notice`                       | v3: tinted band with tone rule, title, message, actions; status unless `urgent` |
| 19 | `rk-stacked-bar`                  | v3: part-to-whole ≤ 6 parts on one line, legend with value + unit + share; negatives listed, not drawn |
| 20 | `rk-consequences`                 | v3: the one "what changes / what does not / undo" list (used by `rk-confirm-action`) |
| 21 | `RkLinkCellComponent`             | v3: ag-grid router-link cell (route, queryParams, text, per-link test id); `app-data-table [rowId]` puts `row-id` on rows |
|    | `rk-format.ts`                    | `num`, `count`, `ofTotal`, `ratioPct` (0/0 = "—"), `money`, `signed`, `utcStamp`, `asOfText`, `age`, `duration`, `shortSha` |

Reused, not duplicated: `app-data-table`, `app-metric-card`, `app-chart-card`, `ui-skeleton`, `app-confirm-dialog`,
`app-typed-confirm`, `app-refresh-button`, `appModalA11y`. `app-page-header` stays for non-research pages;
`app-status-badge` stays for trading entities (orders, positions) — research states use `rk-chip`.

### Tables

- **No clipped data, anywhere.** A cell either wraps or — in a grid — truncates with its full text in a tooltip AND
  in the DOM (screen readers read the whole value). Headers never wrap mid-word (`word-break: keep-all`, compact grid
  columns are never narrower than their header). Chips, KPI labels and captions wrap rather than ellipsise. A table
  wider than its card scrolls inside its own labelled region; the page never scrolls sideways. The compact
  `app-data-table` sizes columns to their content (headers included), fills spare width, caps a column at 440 px and
  adds the tooltip on its own. When the columns are a little too wide it squeezes them to fit (never below a
  header); far wider, the grid scrolls inside the card. The record's NAME column (and any free-text column such as
  a quarantine reason) wraps instead (`wrapText` + `autoHeight` + `cellClass: 'rk-wrap'`). A landing list may hide
  secondary columns by default (`hide: true`) to fit 1440 px; the column chooser brings them back.
- Static lists (≤ 200 rows the engine sent at once): `<table class="rk-table">` inside
  `<div class="rk-table-wrap" tabindex="0" role="region" aria-label="… table">`; `<caption>` (visually hidden when the
  section title says it); `th scope`; `.num` on numeric cells AND their header; units in the header ("Valid (UTC)",
  "Lot ×"); a record cell is a link.
- Server-paged lists: `app-data-table density="compact" [columnChooser]="true"`; keep the engine's sort keys; default
  hidden columns for secondary fields (created, question) rather than dropping them.
- Row → detail: a row that has more than its cells opens `rk-split-view` (click and Enter); a row that IS a record
  link navigates.

## 7. Copy rules

- Plain words, sentence case, no internal jargon in labels ("Days with missing data", not "gapDays"). Engine keys are
  shown verbatim in `code` when they are the identity (reason keys, permission keys).
- **Every number is labelled** with its unit (USD, %, trials, lots, signals) and, when it is a part, its denominator
  ("3 of 8", "fill rate 67 %"). A ratio with a zero denominator is "—", never 0 %. Unknown is "unknown" / "not sent" /
  "not recorded" — never 0, never blank.
- **Every strip has an as-of**: `as of 22 Dec 2026, 14:05 UTC · <source>`. Instants are UTC and say so; trading days
  name their clock.
- Derived figures say what they are derived from ("over the 12 shown", "from the days the engine sent"). Never derive
  a count of something the engine withholds (sealed / private research — FR-26).
- Hints ("What this means") read only the record on screen and never claim more than it says (e.g. never "unblocked":
  the objection register is the authority).
- Live-account effects are stated where the action is ("Only the Allocation tab acts on the live account").

## 8. Charts (from the dataviz method)

- Form first: a single figure is a KPI tile, not a chart; trends are lines; counts per day are bars; part-to-whole
  ≤ 6 parts is a bar list with shares (as the refusal reasons). **Never two y-axes.**
- Palette (categorical, fixed order — colour follows the entity via `rkAssignSlots`, never its rank):
  light `#257de0 #f47230 #00b894 #f2a600 #ee7fac #008a17 #6a4ce2 #ec4647`,
  dark `#338ced #e76624 #00a888 #d28e05 #e24d8b #0aac23 #9887ef #eb6263`. Validated with the dataviz validator on the
  console's surfaces (light `#ffffff`: all hard gates pass, adjacent CVD ΔE ≥ 11.8, normal ΔE ≥ 20.5, slots 2–5 under
  3:1 → **relief rule: every chart has its Table toggle or direct labels**; dark `#1c1c1e`: all checks pass). A 9th
  series folds into "Other". Status colours are reserved for state.
- Sequential: one blue ramp (`RK_SEQUENTIAL`); diverging: blue ↔ red with a grey midpoint (`rkDiverging`).
- Marks: 2 px lines, markers on hover (8 px), bars ≤ 14 px with 3 px rounded data ends, a 1 px surface gap between
  stacked segments, hairline grid, no axis ticks, 10.5 px secondary-ink labels, legend top-left with rounded swatches.
  `rkStyleChart(option, dark)` applies all of this to an area's existing builder without touching its data.
- Every chart: title, **unit**, the clock/window note, an empty sentence instead of a bare axis, the values as text for
  screen readers (from `app-chart-card`) and a Table view with the same numbers.

## 9. Motion and states

- Motion: 150–300 ms (`--dur-*`), `--ease-out-soft` for fades, `--ease-press` for the drawer; nothing moves on data
  refresh (in-place updates); everything honours `prefers-reduced-motion`.
- **Loading:** first paint = `rk-skeleton` in the shape of the content (one polite status); a refresh keeps the data
  and spins the `app-refresh-button`.
- **Empty:** dashed card, says who fills it and when ("The timeline worker builds a day after its 17:00 close").
- **Hidden / not found:** dashed, ⊘, "Hidden from you or does not exist" — identical for both.
- **No permission:** names the key (`<code>portfolio.manage</code>`), why it is needed, and who can grant it. A page the
  person cannot open shows the refusal page; it never redirects silently.
- **Disabled:** "Switched off by an operator", with Retry.
- **Error:** the engine's own words + Retry; never "empty" on failure; stale rows stay with a "could not refresh" bar.

## 10. Consequential actions

One click never writes. `rk-confirm-action` (or `app-rs-reason-dialog` when the engine wants an audit reason) states
what changes, what does not, and whether it can be undone; typed words (`REVOKE`, `PAUSE`, …) where the engine requires
them; focus starts on Cancel. `-202-approval` is "sent for approval", step-up is "confirm it's you", a `-409` re-reads —
none is a failure. First clicks must land: no control may move or re-render under the pointer between hover and click
(16 Dec finding "lost first clicks").

## 11. Accessibility (WCAG 2.1 AA)

- Contrast: text tokens are AA on every kit surface in both themes; tones are the brand's AA `--tone-*` inks on an
  11–16 % tint.
- Label-in-name: every control's accessible name starts with its visible text (chips append the tone word; icon-only
  buttons carry the visible word).
- Visible focus: 2 px `--rk-focus` ring, offset 2 px, on links, buttons, rows, scroll regions and chips.
- Structure: one `h1` per page; sections are labelled regions (`aria-labelledby` their title); tables have captions and
  scoped headers; the trail is `nav[aria-label="Related records"]` with `aria-current="page"`.
- Reflow: no sideways scroll at 720 px (the 200 % proxy) — checked by the screenshot driver (`[overflow]` lines).
- Dialogs/drawers: `appModalA11y`; Escape closes the topmost; focus returns to the trigger.

## 12. Shared styles first (done in v2)

Every research page already improved at once, because the area stylesheets carry the kit: `rs-ops.scss` (`.panel` is
the kit card with a hairline header row, a nested `.panel` is a sunken well, `.tbl` is the dense table with uppercase
headers that never break a word, `.notice` is a tinted band with a tone rule, inputs are 28 px), `ri.scss` / `pi.scss`
(`.pill` is the tinted state chip, `.tile` the compact KPI tile), `app-rs-panel-state` (the `rk-state` family look),
the ag-grid status-pill renderer (theme tone tokens), the brand amber, the compact area tab rows and the header Ask
launcher. A page migration (§13) now restructures; it does not restyle.

## 13. How to migrate a page (checklist for the area agents)

1. **Shoot before:** add the page to `tools/visual-review/ux-shots/ux-shots.spec.ts` (mocked engine; light + dark at
   1440 px, light at 720 px) and capture through `/tmp/lascodia-ux.sh`. Dev server outside the locks.
2. **Header:** replace the page's head with `rk-page-shell` (`level` 2 inside an area shell). Title = the record's name;
   eyebrow = kind + identifying facts; state chips from `rk-states.ts` resolvers; ≤ 1 primary and ≤ 3 secondary actions;
   one-sentence lede (zero-touch areas say nothing waits for the reader).
3. **Trail:** related records the DTO names (programme › question › …); a withheld one is a dashed chip, never a guess.
4. **Facts:** ≤ 3 → inline (automatic); ≥ 4 → the fact grid. Units in `unit`, owners/versions in `aside`.
5. **KPI strip:** 4–8 figures, each with a unit or a denominator and a caption saying what it is derived from; ONE
   as-of (the read time) and source. Derive only from rows the engine sent; never count what it withholds.
6. **Body in reading order:** where it is → what is tested → what holds it → evidence → history. Pair short sections
   side by side (`repeat(auto-fit, minmax(min(100%, 380px), 1fr))`). Long agent output and per-item detail collapse
   into `<details>` with a one-line summary (kind, state chip, time, counts) — untrusted text stays in `app-ri-transcript`
   and never in a summary line.
7. **Tables:** `.tbl` / `.rk-table` with `.num` on numeric cells and their headers, units in headers, records as links;
   grids use `density="compact"` + `[columnChooser]`. Re-check §6.4 "No clipped data".
8. **States:** `rk-state [panel]` (or keep `app-rs-panel-state`; both share the look and the `rs-panel-*` test ids);
   first paint `rk-skeleton`; no-permission names its key; a route the engine does not serve yet is `unavailable`,
   an answered refusal `refused`; no Retry where nothing can change (v3).
9a. **Links:** pass `queryParams` wherever the target needs the page's `?asOf` / filter / `?version=` (v3, §14);
   records in grids use `RkLinkCellComponent`, rows get `[rowId]`.
9c. **Pickers and states (v4):** an id box with a list behind it is `rk-combobox` (the page's list read as its
   `source`); a panel state's not-found goes through `rkWithHidden` / `rkStatusOf` — no area-local alias.
9b. **Controls:** use the kit's `rk-tab-list`, `rk-segmented`, `rk-switch`, `rk-pager`, `rk-notice`,
   `rk-stacked-bar` — never a page-local copy.
9. **Rail:** only on a detail record with related links — Related records, What this means (≤ 3), Provenance.
10. **Charts:** keep the area's builder, wrap in `rk-mini-chart` with unit + clock note + Table toggle, style with
    `rkStyleChart`.
11. **Writes:** `rk-confirm-action` (v3: `reason`, projected fields, `keepOpen` + `busy` + `error`, `openDialog()`)
    or `app-rs-reason-dialog`; nothing consequential on one click; list consequences with `rk-consequences`.
12. **Keep** every route, permission, API call, `data-testid` and accessible name. Update the unit/component specs and
    e2e selectors your change breaks (write them; the combined gate runs them).
13. **Shoot after** (same three views); the page must be no longer than before at 1440 px unless it now shows more
    data, and must not scroll sideways at 720 px (the driver logs `[overflow]`).
14. Remove any page-level `::ng-deep` bridge you added; restyle embedded components in their own files.

## 14. Kit v3 (23 Dec 2026) — what the area agents asked for

**Links keep their query.** Every kit link takes `queryParams` beside `route`: `rk-chip`, `RkFact`, `RkCrumb`,
`RkTimelineItem` (and its new `links[]`), `RkKpi` (a KPI tile with a `route` is a link to the records it counts),
`rk-tab-nav` tabs and `RkLinkCellComponent`. A link that loses `?asOf`, a filter or `?version=` is a bug.

**Test ids.** `rk-chip [testId]`, `rk-kpi-strip [testId]` (the strip; tiles keep `RkKpi.testId` on the figure),
`RkFact.testId`, `rk-state [testId]`, `rk-section [anchor]` (a stable `id` for fragments), `app-confirm-dialog
[confirmTestId]` and `rk-confirm-action` (`<testId>-confirm`, `-reason`, `-error`), `rk-mini-chart` table
(`<testId>-table`, rows `<rowTestIdPrefix>-<i>`), `app-data-table [rowId]` (`row-id` attribute on each row).

**States.** `rk-state` adds `unavailable` ("Not available yet" — the engine does not serve the route; the page
re-probes) and `refused` (the engine answered with a refusal, in its words). `notFound` now reads "Hidden from you or
does not exist" like `hidden`. Retry shows only where it can help (error, disabled); `[showRetry]` overrides. Chips add
the `off` tone ("Switched off", ⏻, hatched) via `switchState()` — an operator's choice, never a failure — and
`[customLabel]` to word a state chip differently without losing its tone. `RkFact.asideTone` colours an aside; a fact
with a `state` AND a `route` is a linked chip.

**Confirmations.** `rk-confirm-action` keeps its v2 behaviour by default and adds: `reason` (an audit-reason field,
5–1000 by default, `confirmedWith` carries it), projected form fields (with `confirmDisabled` while invalid), `openDialog()`
from code (`showButton: false` for a trigger elsewhere), `beforeOpen` (a refusal sentence shown beside the button),
`keepOpen` (the dialog stays while `busy`, shows `error` and closes by itself when `busy` settles with no error),
`describedBy` (why the trigger is disabled) and `dismissed`. `app-rs-reason-dialog` remains for the Studio's own flows.

**Navigation and controls.** `rk-tab-nav` tabs take `group` (a divider in the row, a heading in More) and `queryParams`
(an in-page view kept in the URL; active when its query matches). `rk-tab-list` switches a view without routing (ARIA
tabs). `rk-segmented` for a short choice, `rk-switch` for on/off, `rk-pager` for engine-paged lists, `rk-notice` for a
standing fact or a warning. `rk-page-shell [moreActions]` puts `[rkMore]` content behind "More actions".

**Charts.** `rk-mini-chart [startOnTable]` opens on the table (the numbers first); `rkStyleChart(option, dark,
{ legend: 'bottom' | 'none' })`; `rkIntervalSeries()` draws interval whiskers (low–high with caps, a dot at the
estimate; a missing end is not drawn — never zero); `rk-stacked-bar` for part-to-whole.

**Layout.** `rk-split-view [width]="'wide' | 'xwide'"` (560 / 720 px beside the list) and `[narrowMode]="'page'"`
(below 1180 px the detail replaces the list with "‹ Back to the list" — no drawer, not modal).

**Buttons.** A disabled `.btn` has a dashed border AND a faint sunken fill, so it never reads as a ghost button (which
is borderless and transparent).

**Not in the kit (engine-gated or area-owned):** run-state rows (RI deployment halt, PI pause banner) — compose them from
`rk-notice` + `rk-chip` + `rk-confirm-action` once the engine sends the state.

## 15. Kit v4 (23 Dec 2026) — follow-up requests and policies

**`rk-combobox`** (lifted from SMX's `app-smx-id-picker`, same inputs and behaviour): a searchable picker over a list the
PAGE reads (`source: RkComboSource` — `load(query)` returns `{status:'ready', options}` or `{status:'forbidden'|'error',
message}`; `serverSearch` sends the typed text, debounced; `permission` + `why` name the key). It is a form control
(`ngModel` / reactive forms) whose value is the id AS TEXT (`''` = none); typing an id sets it directly (`parseValue`,
default a positive whole id), so a page's draft, validation and request body do not change. Read lazily (first focus,
ArrowDown, a search); a refusal or failure is said in the note (with Retry), never as an empty list; `permitted: false`
names the permission; `reloadKey` marks the list stale (e.g. the strategy a backtest list is read for). Escape closes only
the list. Test ids: the box carries the page's `testId`, options `<testId>-option-<id>`, the note `<testId>-note`.
A feature picker (SMX's) becomes a thin wrapper that builds its `source` from its own list read.

**`rk-timeline`** entries take `actions[]` (buttons — `(action)` reports `{item, action}`; never a write on one click)
and `selected` (the entry shown in a drawer beside the timeline: `aria-current="true"`, an accent rule).

**`app-data-table`**: `[rowClass]` (class(es) from the record; the kit styles `rk-row-active` and `rk-row-muted`),
`[pageSizes]` (default now 10 / 25 / 50 / 100 / 200 — 200 is the engine's paged-list ceiling), `[searchPlaceholder]`
(say what it searches: "Symbol or id") and `[searchHint]` (one line read with the box).

**Policies (adopted from the integration and the areas):**
- **Links in text are underlined**: a quiet underline (40 % of the link colour, 2 px offset) that firms up on hover —
  in cells, facts, timelines, notes and lists (WCAG 1.4.1; axe `link-in-text-block`: the accent alone is 2.8:1 against
  body text). Not underlined: chips, KPI tiles, tabs, the related-records trail and buttons styled as links — each is
  told apart by its own shape.
- **Every scroller contains its descendants**: a scrolling wrapper (`.rk-table-wrap`, `.tbl-wrap`, a drawer body, the
  mini-chart table) is `position: relative`, so an absolutely positioned descendant (a chip's visually hidden tone word)
  cannot escape the clip and widen the page (81–531 px of sideways scroll at 720 px on 14 pages before).
- **Chip glyph gap**: one fixed 5 px column gap between glyph, key and word, none between wrapped lines; the glyph has
  its own 8 px box and never leaves its word.
- **One state alias**: `rkStatusOf(panel)` (not-found → `hidden`, idle/ready → nothing), `rkWithHidden(state, what)` and
  `rkHiddenMessage(what)` ("This … is hidden from you or does not exist."). The SMX, dossier, investigations and PI
  helpers now delegate to them; new code calls the kit directly.
