# Research UI kit — the design language of Studio, RI, PI and SMX

Status: **phase 1** (kit + three pilots, awaiting the owner's approval of the direction). Every later agent that touches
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
- **Rail** order: Related records → What this means (derived hints) → Provenance (chips) → secondary lists.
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

Eight tones, each = glyph + word + 11 % tint (16 % in dark) of the brand's AA `--tone-*` ink:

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
|    | `rk-format.ts`                    | `num`, `count`, `ofTotal`, `ratioPct` (0/0 = "—"), `money`, `signed`, `utcStamp`, `asOfText`, `age`, `duration`, `shortSha` |

Reused, not duplicated: `app-data-table`, `app-metric-card`, `app-chart-card`, `ui-skeleton`, `app-confirm-dialog`,
`app-typed-confirm`, `app-refresh-button`, `appModalA11y`. `app-page-header` stays for non-research pages;
`app-status-badge` stays for trading entities (orders, positions) — research states use `rk-chip`.

### Tables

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

## 12. Rolling out (phase 2+)

Per page: replace the header with `rk-page-shell`; group panels into `rk-section`s in investigation order; move counts
into a KPI strip with an as-of; replace `.tbl` with `.rk-table`; swap `app-rs-panel-state` for `rk-state [panel]`;
restyle charts with `rkStyleChart` and wrap them in `rk-mini-chart`; add the related-records rail. Keep every route,
role, `data-testid` and accessible name; capture before/after with `tools/visual-review/ux-shots`. Then migrate the
embedded components (inspector, timeline, transcript) off `rs-ops.scss`'s `.panel` and retire the page-level
`::ng-deep` bridge the RI pilot uses.
