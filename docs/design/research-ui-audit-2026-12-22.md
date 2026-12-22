# Research UI audit — 22 Dec 2026 (before the kit)

Scope: Research Studio, Research Intelligence (RI), Portfolio Intelligence (PI) and SMX. Rendered against the e2e mocked
engines with `tools/visual-review/ux-shots` (nothing reaches a live engine), both themes at 1440 px and light at 720 px
(the 200 % zoom proxy). 17 pages × 3 variants: the three pilots and 14 representative pages (RI briefing, findings list,
finding detail, programmes; PI landing, comparison detail, policy workspace, decisions list, pause dialog; SMX discovery
status, strategy dossier, execution chain, investigations list, Ask form). Shots: the session scratchpad
`ux-pilot/before/`. Prior findings: the dashboard review of 16 Dec 2026.

The pages are **correct and honest** — every refusal has its own words, gaps are gaps, untrusted text is boxed, times
say UTC. What they lack is a visual language: each area grew its own, and the result reads as long, flat, grey text.

## 1. Hierarchy

- **Every record page leads with the area, not the record.** RI/PI/SMX shells put the area title, lede and 10–20 tabs on
  top; the record's own title sits under them in body-size text ("Investigation #21", "Strategy dossier — #42",
  "Exness Real9 · Account #7"). On the investigation the first thing in reading order after the shell is a refresh
  button.
- **No "what state is it in" at a glance.** Stage, outcome and last evidence state are rows 1, 2 and 10 of an 11-row
  key-value list; the stage pill is 11 px in the far corner.
- **Investigation order is engine order, not reading order.** The investigation page is 4,456 px tall at 1440: Next
  decision → register → boundary → alternatives → spend → Critic passes → timeline → deliverables → Critic → forecasts →
  triggers → confirmations. The two figures an observer opens it for (is it blocked? what did the Critic say?) sit at
  1,000 px and 3,800 px.
- Headings are all the same weight: h2 18 px, h3 16 px regular, so sections are told apart only by grey boxes.

## 2. Density

- **Wasted vertical space:** PI timeline draws seven 260 px charts in a 3-column grid that leaves a hole after the
  seventh; the window form, presets and the clock line take ~190 px before any number. Studies list: three stacked
  full-width cards (census, notebooks, shared) push the studies themselves below the fold at 1440 × 900.
- **Unproductive width:** fact lists (`.kv`) use one 160 px label column and a full-width value column — at 1440 most of
  each row is empty. The PI "Accounts" table has five columns across 1,100 px.
- **Rows are both too tall and too loose:** ag-grid rows are 44 px (data-table default) while static `.tbl` rows are
  ~22 px with 0.8rem text — two densities on one page.

## 3. Consistency across areas

- Four card styles: rs-ops `.panel` (grey fill, 10 px radius), Tailwind `card p-4` (Studio list), `app-chart-card`,
  nested `.panel` inside `.panel` (RI Critic passes, SMX admission records — grey on grey).
- Three KPI tile implementations: Studio census `.tiles` (no box, no unit), PI timeline `.tile`, `app-metric-card`
  elsewhere.
- Two status vocabularies with different colours: RI/SMX outline pills (`.pill tone-*`) and ag-grid `.pill` fills
  (status-pill renderer with hard-coded light hexes — e.g. `#248A3D` on dark at ~3:1).
- Area tabs: underline tabs (SMX, PI shell), plain text links (RI shell — 20 tabs over two lines), pill links (PI
  account views). A person moving RI → PI → SMX learns three navigation patterns.
- Amber vs red: the brand's light `--tone-amber` (#b52a00) and `--tone-red` (#c00013) are indistinguishable at chip size,
  so "Open" and "blocking" look the same (investigation register, dossier).

## 4. Unlabelled numbers

- Studio census: "412 / 1280 / 3150 / 23 / 3562" — counts with a word under them but no as-of; "combined N" is not
  explained on the tile.
- Investigation: "Priority · decision value 0.80 · 0.42" (what scale?), forecasts "742 of 600" in a column headed
  "Compute (s)" while the other table prints "10 min 0 s → 12 min 22 s" for the same figures.
- PI timeline tiles: "Rejected / blocked 8 / 35" with no denominator (eligible signals are in the DTO); "Submitted /
  filled 90 / 67" with no fill rate; money tiles carry "USD" but deltas none.
- SMX discovery: "Revisit 30.0 % · v7 computed now (not stored yet)" — a share, a version and a storage state in one cell.
- No strip anywhere says when its numbers were read.

## 5. State communication

- Good: failure ≠ empty is consistent (`app-rs-panel-state`), hidden-or-missing words are identical everywhere.
- Weak: states are text-only in tables ("Open", "Resolved", "Completed"), so scanning a column for problems is reading
  every cell. Pills that do exist carry no glyph (colour-only at a glance).
- Live-update banner ("Live updates reconnecting…", "Refreshing every 10 s") is red-outlined on every page in the mocked
  run — it reads as an error when it is the designed fallback.
- Loading is a single "Loading…" line; the page jumps when data lands (no skeleton).

## 6. Navigation between related records

- Related records are words in a row ("question #41 programme #3 mandate #12 Active run #77 …") inside the fact list.
  There is no trail (programme › question › investigation), and nothing links back up from a finding or a stop.
- PI account pages do not link to the trading account itself; the account header has only "All accounts".
- Studio list: the links to Bindings / Governance / Ops / Usability are full-size buttons styled like actions.
- Row → detail: tables either navigate away (studies) or offer nothing (PI "every day" table is collapsed in a
  `<details>` with no per-day detail; the day's refusals by reason and exposure per currency exist in the DTO but are
  shown only as totals).

## 7. Accessibility and 200 %

- No page scrolled sideways at 720 px in this run (the 16 Dec fixes hold); wide tables scroll inside their regions.
- At 720 px the RI shell's 20 tab links take ~300 px before the record starts.
- Disabled buttons (PI "Open" with no id) read as dashed ghosts with no reason given beside them.

## 8. Prior findings (dashboard review, 16 Dec) — still relevant

| Finding | Where it still shows | Kit answer |
| --- | --- | --- |
| Unstyled buttons | Studio notebook "Refresh" and the PI "Open by id" button sit outside the `.btn` sizes of their neighbours | every button is `.btn`/`.btn-sm`; spec §3 |
| Lost first clicks | not reproduced in the research areas | spec §10: nothing moves under the pointer |
| One-click actions without confirmation | none found on the 17 pages (all audited writes use reason / typed-word dialogs) | `rk-confirm-action` |
| Numbers mismatched between panels | investigation: forecast compute in seconds in Spend vs minutes in Forecasts | one formatter (`rk-format`), units in headers |
| Sideways scroll at 200 % | none in this run | `min(100%, …)` rule, driver logs `[overflow]` |
| Role redirects without explanation | refusal page exists; inline refusals don't name the key | `rk-state noPermission` names key + why |

## 9. Direction (applied in the pilots)

Record-first header with a trail of related records, state chips and one primary action; a fact grid instead of a
two-column `dl`; a KPI strip with units, denominators and one as-of; sections in reading order with counts and
"what this is" hints; a rail with related records, derived "what this means" and provenance; dense `.rk-table`s with
right-aligned numbers; charts on the validated palette with a Table toggle; row → side-panel detail. See
`docs/design/research-ui-kit.md`.
