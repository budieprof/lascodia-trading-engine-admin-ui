# Charting improvement: implementation plan

**Console module plan** · 23 December 2026 · status: proposed; decision defaults chosen under the owner's delegation (§10) · base: `main` at `f4635f24` (the live console)

The [roadmap](CHARTING_IMPROVEMENT_ROADMAP.md) decides the product and this plan decides the engineering. It follows the engine's Strategy Discovery implementation plan in shape (requirements with ids, architecture per component, work breakdown with exclusive file ownership, dependency and merge order, a test plan, exits with measurable bars, rollout, defaults, risks and effort), adapted to a console. P0 is detailed to file level and is ready to build. P1 is at work-breakdown level. P2 is an outline and is gated on the engine's Alpha Research Laboratory.

Companions: [current chart plan](CHART_ANALYSIS_PLAN.md) · [feature gaps](CHART_FEATURE_GAPS.md) · [research UI kit](design/research-ui-kit.md) · engine `docs/strategy-discovery/alpha-research-laboratory-implementation-plan.md` and `alpha-research-laboratory.md` (on the engine's lab-plan branch).

| Inventory finding | Consequence in this plan |
|---|---|
| 1. Paper, closed-trade and timeline marks go through Lightweight Charts' `createSeriesMarkers` (`chart-host.component.ts` `applyMarkers`), which cannot measure, move or group text | P0 adds a console-owned marks primitive behind the flag; the built-in path stays for flag-off |
| 2. Three local collision answers already exist: Pine `MarkerStacks`, S/R `nudge`, event `groupEventMarks` | One placement engine; Pine output becomes a fixed obstacle; event grouping is the model for clustering |
| 3. Trade-line labels (`overlay-renderer.ts`) stack at the right edge with no avoidance | Price tags are placement requests of the highest priority; their lines never move |
| 4. `TradingAccountDto.externalExposure` (engine `4e6fa741`, 2026-12-14) is served by `GET trading-account/{id}` and `POST trading-account/list`, but the console type lacks it and nothing reads it | C04 needs no engine change for P0; the exposure strip reads it by polling |
| 5. The paper chart read (`GET paper-trading/executions/chart`) has no strategy parameter and returns at most 300 rows | Isolation filters in the browser and states when the result was capped; engine gap E5 |
| 6. Workspace state is v2; an older build rejects any other `v` (`isWorkspaceState`) and would open the layout empty | v3 ships with a forward-tolerant reader one release before anything writes v3 |
| 7. `tradeLinesFit` (default off since 2026-11-29) is the only fit control; script layers and study markers add their own ranges | Three named fit modes that every price-pane primitive obeys |
| 8. Drawing (101 `TOOLS`) and indicator (113 `INDICATORS`) counts in the roadmap are correct | No change |
| 9. The laboratory plan specifies no chart, selection, similarity or scanner routes; AL-2 is outline-level | P2 is an outline; its engine gaps are E7–E9 |

## 0. Document control

| Item | Value |
|---|---|
| Module | Chart readability, exposure and laboratory entry point (`features/chart-analysis/display/`) |
| Owner | Console chart agents; the owner reviews each gate in the browser |
| Scope | Roadmap C01–C08 (P0, full detail), C09–C27 (P1, work breakdown), C28–C34 (P2, outline), C35–C40 within each phase |
| Out of scope | Any engine change for P0; order placement, amendment or cancellation from any display control; research computation in the browser |
| Definition of done | Every P0 exit in §6.6 Met with its evidence, the combined gate green, the owner's browser review recorded, the flag enabled for everyone |
| Change control | A change to an exit bar or a decision default is a plan revision with a decision-log entry (§10.2) |
| Production posture | Ships dark: `chart-readability` flag off in `public/config.json` |

## 1. Summary

The chart is hard to read when several strategies trade one symbol: built-in markers overlap, trade labels collide at the axis, history competes with current exposure, and exposure the engine did not open is not shown at all. P0 fixes legibility and exposure with one placement engine, density levels, clustering, historical fading, a strategy picker, named scaling modes and an inspector popover, plus an exposure layer that includes external MT5 positions. P1 makes the workspace fit the task and explains trades. P2 makes the chart the entry point to the Alpha Research Laboratory.

### 1.1 Goals

- **G1** The current price, every open exposure (engine and external) and its protection are readable on the dense EURUSD fixture without hiding history.
- **G2** No historical mark is lost: every hidden mark is recoverable through a cluster or list, and the display never changes a recorded time or price.
- **G3** One strategy can be isolated and the previous view restored in at most two actions each.
- **G4** The vertical scale is predictable and named.
- **G5** Nothing on the display path can reach an order route.

### 1.2 Non-goals

- No change to Pine output geometry, inputs or results. Pine layers are obstacles, not placement subjects.
- No new engine endpoint in P0. Engine gaps are recorded (§5) and P0 works around them visibly.
- No replacement of Lightweight Charts, the trade ticket, the depth ladder or replay.
- No client-side research: no similarity search, event study, attribution or alternative-exit evaluation in the browser, in any phase.

### 1.3 Operating principle

The display is a view over records. Every placed glyph maps to record ids; every transformation (placement, density, clustering, fading, filtering, fitting) is a pure function of records plus viewport plus display state. Records are never rewritten, merged or dropped to make room.

## 2. Requirements

### 2.1 Functional

| ID | Requirement | Roadmap | Phase |
|---|---|---|---|
| FR-CH01 | **Exposure strip**: a persistent strip states, for the accounts in scope on this symbol, engine positions (count, lots, side), pending orders, external positions (count, lots, side, snapshot age), external positions on other symbols (count), exposure hidden by the current filters or layer groups (count), and positions without a stop. An unreadable source reads "unavailable" with the reason, never zero | C04 | P0 |
| FR-CH02 | **External exposure lines**: each external position on this symbol draws an entry line in a distinct dotted style with an `EXT` badge, ticket, side, volume and "protection not reported". It is never grabbable and never opens a ticket | C04 | P0 |
| FR-CH03 | **Source badges and missing protection**: account entry, stop, target and pending lines carry a source badge (`ACCT`, `PAPER`, `EXT`); an engine position without a stop shows `NO STOP` beside its entry; quote age and staleness reuse `feed-age.ts` | C04 | P0 |
| FR-CH04 | **Placement engine**: console-owned labels are placed deterministically by priority (§3.3) in candidate positions, with leader lines when displaced and icon or count fallback when nothing fits; reserved rectangles (legend, OHLC, controls, axis chips) and Pine obstacles are never covered; labels are clipped to the pane | C01 | P0 |
| FR-CH05 | **Density levels** per source: Off, Markers, Compact, Full, Auto; Auto chooses by bar spacing and measured fit, with hysteresis | C02 | P0 |
| FR-CH06 | **Clustering**: marks of one source class that would collide are grouped into a cluster glyph with count and entry/exit split; broker, paper, replay, backtest and script classes never share a cluster; a cluster's members equal the input records exactly | C03 | P0 |
| FR-CH07 | **Historical fading**: console-owned closed marks fade by age in bars; open, selected and current-protection marks never fade; script boxes fade only when the per-script opt-in is on, alpha only | C05 | P0 |
| FR-CH08 | **Strategy picker**: searchable by name and id, multi-select, "Only this strategy", "Show all", a visible chip naming the filter, what it affects and whether the result was capped; an unknown or inaccessible id stays in the filter and is shown as such | C06 | P0 |
| FR-CH09 | **Scaling modes**: Fit visible candles, Include active orders, Fit all visible layers; manual range kept across updates; one reset; edge indicators for off-screen active exposure that bring it into view | C07 | P0 |
| FR-CH10 | **Inspector popover**: hover, keyboard focus or tap opens one summary of a mark or cluster; click or Enter pins; Escape closes and returns focus; it never covers the selected candle and swallows its own clicks | C08 | P0 |
| FR-CH11 | **Display state persistence**: density, fading, fit, filter and strip state saved in workspace state v3 with a lossless v2 → v3 migration | C01–C08 | P0 |
| FR-CH12 | **Display commands**: density, fit, isolate and show-all are `chart-commands.ts` commands, so the palette and assistant offer them | C11 (part) | P0 |
| FR-CH20 | Modes and immersive workspace | C09, C10, C15 | P1 |
| FR-CH21 | Toolbars, watchlist, drawings, linked charts | C11–C14 | P1 |
| FR-CH22 | Trade inspector, decision reconstruction, intended vs actual | C16–C18 | P1 |
| FR-CH23 | Execution controls and alerts | C19–C22 | P1 |
| FR-CH24 | Replay, information cut, Pine diagnostics, data quality, order flow | C23–C27 | P1 |
| FR-CH30 | Laboratory entry point: selection capture, investigation, attribution, scan, results, return | C28–C34 | P2 |

### 2.2 Non-functional

These inherit the console's CLAUDE.md rules (permission keys, `appStorage`, `appModalA11y`, the account-scope effect pattern, scoped styles). Additions:

| ID | Area | Requirement |
|---|---|---|
| NFR-CH01 | Safety | No display control, popover, chip, edge indicator or keyboard shortcut added by this plan issues a non-GET request other than the existing read-POSTs (`position/list`, `order/list`, `strategy/list`, `trading-account/list`) |
| NFR-CH02 | Fidelity | Display transforms never change a record's time, price, quantity, side or id; Pine output is byte-identical with the flag on or off |
| NFR-CH03 | Determinism | Same records, viewport and state give the same placement, cluster membership and density on every run |
| NFR-CH04 | Performance | p95 frame ≤ 20 ms panning the dense fixture on the reference machine; per-component budgets in §3 |
| NFR-CH05 | Accessibility | Keyboard-only inspection journey; zero critical or serious axe findings in the changed views; colour never the only signal |
| NFR-CH06 | Isolation | Symbol, account or organisation change discards in-flight exposure and paper responses for the previous selection |
| NFR-CH07 | Honesty | Unknown, hidden, stale and capped states are worded; none is drawn as empty, zero or neutral |
| NFR-CH08 | Reversibility | The flag off restores today's rendering path; layouts written by P0 stay readable by every build from release R0 on |
| NFR-CH09 | No look-ahead | In Bar Replay, every P0 component reads only marks at or before the head (the existing `applyMarkers` cut) |

## 3. Architecture

### 3.1 Components

| Component | Folder (owner workstream) | Reuse / New |
|---|---|---|
| Mark model | `display/mark-model.ts` (contracts, WS-A) | New: `DisplayMark`, `MarkSource`, `SourceClass`, `PlacementRequest`, `Obstacle` |
| Placement engine | `display/placement/*` (WS-A) | New; absorbs the ideas of `nudge` and `MarkerStacks` |
| Display frame | `display/display-frame.ts` (WS-A) | New; per-pane solve cache shared by primitives |
| Trade marks primitive | `display/trade-marks-primitive.ts` (WS-A) | New; replaces `createSeriesMarkers` for console marks when the flag is on |
| Density | `display/density.ts` (WS-B) | New |
| Clustering | `display/clusters.ts` (WS-B) | New; generalises `groupEventMarks` |
| Fading | `display/fade.ts` (WS-B) | New |
| Exposure layer | `display/exposure/*` (WS-C), `overlays/trade-layer.ts`, `overlays/overlay-renderer.ts` (WS-C) | Extends trade layer and overlay renderer; new strip and service |
| Strategy picker | `display/strategy-filter/*` (WS-D), `chart-overlay-settings.ts`, `chart-overlays-menu.*` (WS-D) | Extends the paper id filter |
| Scaling modes | `display/scale-fit.ts`, `display/edge-indicators-primitive.ts` (WS-E), `scripts/script-renderer.ts` (WS-E), `chart-bottom-bar.component.ts` (WS-E) | Extends `tradeLinesFit` and `resetScales` |
| Inspector popover | `display/inspector/*` (WS-E), `overlays/overlay-hits.ts` (WS-E) | Extends the provenance tip and hit regions |
| State and wiring | `workspace/workspace-state.ts`, `chart/chart-host.component.ts`, `pages/chart-analysis-page/*` page files, `trade-layers-loader.ts`, `chart-commands.ts`, `public/config.json` (WS-F) | Extends |

All paths are under `src/app/features/chart-analysis/` unless they start with `src/`, `e2e/`, `public/` or `scripts/`.

### 3.2 Frame pipeline

```mermaid
sequenceDiagram
  participant Page as Chart page (signals)
  participant Host as Chart host
  participant Frame as DisplayFrame (per pane)
  participant Prims as Trade marks / overlay / edge primitives
  Page->>Host: records (positions, orders, external, paper, timeline), display state
  Host->>Frame: setRecords(marks), setState(density, fade, fit, filter)
  Note over Frame: filter → density → cluster → fade (on data or state change)
  Prims->>Frame: placed(viewportKey)
  Frame->>Frame: solve once per viewport key (placement)
  Frame-->>Prims: boxes, leaders, alpha, hit regions
  Prims->>Prims: draw
```

**Order independence.** Lightweight Charts gives no guaranteed order between primitives' `updateAllViews` calls. The solve is therefore lazy: the first primitive that reads the frame in a paint computes it for the current viewport key and the rest reuse it. The key is the visible logical range, the y of two reference prices (so a price-scale change invalidates), the pane size, the device pixel ratio and a data revision counter. A tick that only moves the last price re-solves only the price-tag column (fast path).

### 3.3 Placement and collision engine

- **Where.** `display/placement/placement.ts` (solver), `display/placement/text-metrics.ts` (measurement cache), `display/placement/grid.ts` (occupancy), `display/placement/obstacles.ts` (reserved rects and Pine footprints). Pure TypeScript, no Angular.
- **Priorities.**
  - 0: account and feed warnings, exposure strip anchors.
  - 1: current price tag, active account and external entry, stop, target and pending labels.
  - 2: the selected mark or cluster.
  - 3: open paper positions.
  - 4: recent closed marks.
  - 5: older closed marks, then events.
  - 6: passive context.
- **Candidates.**
  - Marks try their positions in a fixed order: the natural side (below for a buy entry, above for a sell), the opposite side, right, left.
  - Then up to three offsets of one label height, joined by a leader line of at most 24 px.
  - Price-tag labels keep their line at the true price. Only the label box moves, vertically along the axis edge, joined by a leader.
- **Tie-break.**
  - Order is priority, then time, then record id, so the result is deterministic.
  - A request that fits nowhere falls back: first to an icon glyph with no text, then to joining its source-class cluster (§3.5).
  - Priority 0–2 requests never fall back below text: the solver displaces lower priorities to make room.
- **Occupancy.**
  - A uniform grid of 32 px cells over the pane gives O(1) average overlap queries.
  - It is seeded with reserved rectangles before any request:
    - the legend and OHLC, measured from the DOM with a `ResizeObserver` and the existing `measured-bottom.directive.ts`;
    - the top-left controls;
    - the countdown and feed-age chips' screen footprint where they spill into the pane;
    - the event lane;
    - Pine footprints.
- **Pine obstacles.**
  - `shared/pine-chart/lwc/paint-markers.ts` gains an exported pure `markerFootprints(layer, bars, projection)`. It returns the rectangles `paintMarkers` would paint, using the same `MarkerStacks` arithmetic. It is a refactor with no drawing change.
  - Script labels and boxes contribute their bounding boxes.
  - Pine output is never moved.
- **Text.**
  - Measurements are cached by font string and text, and the cache is cleared on `document.fonts` `loadingdone` and on a device-pixel-ratio change.
  - Long labels are ellipsised at a 220 px cap, and the inspector shows the full text.
- **Plugs into.**
  - The trade marks primitive (new `ISeriesPrimitive<Time>`, attached in `attachToPriceSeries` with the other price primitives) draws the console-owned marks from the frame's placement.
  - `OverlayRenderer` submits its line labels as priority-1 requests and draws them at the placed y.
  - Hit regions are published for the inspector in the `overlay-hits.ts` region format.
- **Flag off.** `applyMarkers` keeps calling `createSeriesMarkers` exactly as today.
- **State.** None beyond density and fade (placement is derived).
- **Budget.**
  - Placement solve p95 ≤ 3 ms for 600 visible requests and 80 obstacles.
  - The price-tag fast path takes ≤ 0.5 ms.
  - The text cache stays at most 5,000 entries (LRU).

### 3.4 Density levels

- **Where.** `display/density.ts` (pure).
- **Model.**
  - `DensityChoice = 'off' | 'markers' | 'compact' | 'full' | 'auto'` per `MarkSource`: `account`, `external`, `paper`, `closed`, `timeline`, `replay`, `events`.
  - Off hides the source's marks. They remain in the inspector's list of hidden sources and in the strip's hidden count.
  - Markers shows glyphs only.
  - Compact shows the glyph plus a short label: price or outcome.
  - Full shows the glyph, strategy, price and outcome.
- **Auto.**
  - Bar spacing comes from `timeScale().options().barSpacing`.
  - The thresholds are Markers below 6 px per bar, Compact from 6 to under 14 px, and Full from 14 px.
  - Hysteresis: a level steps up only at 1.15 × its threshold and down only below 0.85 × it. The last level is kept per source in memory, not in the layout.
  - A measured override steps one level down when more than 30% of a source's requests fell back to an icon at the current level, and steps back up only when the spacing rule would raise it by two levels.
- **Plugs into.** It runs after the filter and before clustering. It sets each request's label text and size.
- **State.** `display.density` in v3 (§4). The default is `auto` for every source except `account` and `external`, which default to `full` and cannot be set below `markers`: exposure is never hidden by density.
- **Budget.** O(1) per source per frame; recomputed only when the viewport key or state changes.

### 3.5 Clustering

- **Where.** `display/clusters.ts` (pure); the glyph is drawn by the trade marks primitive.
- **Key.**
  - Marks cluster only within a `SourceClass`: `broker` (account fills, closed positions), `external`, `paper`, `replay` (browser paper broker), `backtest` (Tester and timeline backtest fills) and `script` (live script session).
  - Classes never mix, and broker never joins paper, replay or simulation.
  - Within a class the side of the bar is part of the key.
- **Algorithm.**
  - The grouping generalises `groupEventMarks`: sort by x, then start a new group whenever a mark's x is at least `gap` px from the group's first mark.
  - `gap` is the density level's label width: 10 px for Markers, the measured label width for Compact and Full.
  - Within a group, marks whose y boxes overlap at the current level are merged; the others stay separate.
  - The primary member (shown first) is the newest, or the selected mark when it is in the group.
- **Glyph.**
  - A count badge with the entry and exit split (`3▲ 2●`, plus `▼` for sells) in the class's colour and its shape.
  - Paper is a hollow badge; broker is solid; external is dotted.
  - The glyph is a placement request of the class's priority.
- **Invariant.** The union of cluster members plus unclustered marks equals the filtered input, by id, with no duplicates. Each member keeps its true time, price, side and quantity. A development-mode assertion and the vitest fixture check it.
- **Plugs into.** It reads density output and writes placement requests. Expanding a cluster opens the inspector list (§3.10).
- **State.** None persisted. An expanded cluster is session state.
- **Budget.** ≤ 1 ms for 2,000 filtered marks (O(n log n)).

### 3.6 Exposure layer

- **Where.**
  - `display/exposure/exposure-model.ts` (pure: the summary from positions, orders, external snapshots, filters and layer groups).
  - `display/exposure/external-exposure.service.ts` (reads accounts).
  - `display/exposure/exposure-strip.component.ts` (standalone, OnPush, inline styles, DOM above the price pane, outside the canvas, so it never competes for placement).
  - Additions to `overlays/trade-layer.ts`: `externalLines()`, source badges and `NO STOP`.
  - Additions to `overlays/overlay-renderer.ts`: a dotted style for `external` and registration of label requests.
- **Data.**
  - Engine positions and pending orders: the existing `trade-layers-loader.ts` reads (`POST position/list`, `POST order/list`, `orders.read`).
  - External: `POST trading-account/list` filtered to the accounts in scope (`accounts.read`), reading `externalExposure`.
  - `src/app/core/api/api.types.ts` `TradingAccountDto` gains `externalExposure?: ExternalExposureSnapshot | null` with `ExternalBrokerPosition` (`ticket`, `identifier`, `magic`, `symbol`, `side`, `volume`, `entryPrice`, `currentPrice`, `profit`) and `grossLots`, `isStale`, `asOfMs`.
  - De-duplication: the engine excludes the tickets it manages (`IsManaged`, engine `ee8292144`). The model still drops an external row whose ticket equals the broker ticket of an engine position, where one is present, and counts the drop in a development log.
- **Refresh.**
  - Poll every 15 s while the chart tab is visible, with `core/polling` and the account-scope pattern (`accountIdsKey` + `untracked`).
  - Refresh immediately on `positionOpened`, `positionClosed` and `positionLifecycleEvent`. No realtime event exists for external changes (engine gap E2).
  - A symbol or account change aborts in-flight reads (NFR-CH06).
- **Wording.**
  - Stale (`isStale`, or `asOfMs` older than 60 s): "External snapshot 74 s old · stale".
  - Missing permission: "External exposure hidden · needs accounts.read".
  - Read failure: "External exposure unavailable · <reason>".
  - None of these reads as "no exposure".
  - External protection always reads "not reported" (engine gap E1).
  - Exposure hidden on the chart (Trades layer group hidden, `showPositions` or `showOrders` off, density Off, or a filter) is counted as "2 positions hidden on chart · Show".
- **Plugs into.**
  - External lines join `OverlayRenderer` with `kind: 'entry'` and `style: 'external'`.
  - They are excluded from `position-lines.ts` grabbable lines by construction: the grab set is built from engine positions and orders only, and a spec asserts it.
  - Clicking an external line opens the inspector, never the ticket.
- **State.** `display.exposureStrip.collapsed` in v3. Collapsing leaves a one-line summary; the strip cannot be hidden entirely while any exposure exists.
- **Budget.**
  - Summary recompute ≤ 1 ms.
  - The strip re-renders only on a summary change.
  - The poll adds at most one `trading-account/list` call per 15 s per tab.

### 3.7 Historical fading

- **Where.** `display/fade.ts` (pure). Alpha is applied in the trade marks primitive's draw and in the overlay renderer for paper lines.
- **Rule.**
  - Alpha is 1 for:
    - open positions, pending orders and external lines;
    - the selected mark, its cluster and its linked marks (the entry–exit segment from `TradeLinkRenderer`);
    - the mark under hover or focus.
  - A closed mark keeps alpha 1 up to 50 bars old, then falls linearly to 0.35 at 500 bars and stays at that floor.
  - Event flags older than 200 bars take 0.5.
  - The selected mark gets a 2 px border in the selection token.
  - Layer-group opacity multiplies on top, so the group slider keeps working.
- **Scripts.** A per-script `display.fade.scripts` opt-in applies the same age alpha to that script's boxes and labels at render time through the existing `styleRenderModel` path. Geometry is untouched; default off.
- **Replay.** Age is measured from the replay head, not the live bar.
- **State.** `display.fade` (`on`, default true with the flag; `scripts`, default empty).
- **Budget.** Computed inside the draw loop, ≤ 0.3 ms for 600 marks.

### 3.8 Strategy picker

- **Where.**
  - `display/strategy-filter/strategy-filter.ts` (pure: scope, chip text, capped detection, unknown ids).
  - `display/strategy-filter/strategy-picker.component.ts` (standalone, OnPush; `appModalA11y` with trap off).
  - The chip renders in the exposure strip's filter slot and in the overlay menu.
  - `chart-overlay-settings.ts` keeps `paperStrategyIds` as the signal of record, extended with `mode` and `scope`.
- **Candidates.**
  - First, the strategies present in the loaded paper rows (`PaperChartTradeDto.strategyId`, `strategyName`) and in the timeline's strategy, with their trade counts on this symbol.
  - Then `POST strategy/list` (`strategies.read`, nested `filter: { search, symbol }`, explicit `sortBy` and `sortDirection`), retried in upper case because the engine's search is case-sensitive (engine gap E4).
  - A number typed in the search box is looked up with `GET strategy/{id}`, the pattern of `backtest-queue-form.component.ts` `search()`.
- **Behaviour.**
  - Multi-select; **Only this strategy** (from the picker or the inspector); **Show all**.
  - The chip reads "Strategy #1208 · paper and backtest fills · newest 300 paper trades" when the paper response length equals the engine's cap.
  - Scope checkboxes: paper fills (default on), backtest and timeline fills (on), script session fills (on), account fills (off by default; broker fills carry a strategy only through their signal, so the chip says "account fills not filtered").
  - An id that is not found, or a `-14` or 403 answer, stays in the filter as "#9999 · not found or hidden" and matches nothing. The selection never widens.
- **State.** `display.strategyFilter` in v3 (`ids`, `scope`), mirrored to `overlays.paperStrategies` for v2 readers.
- **Budget.**
  - Search debounced 250 ms; the previous request is aborted.
  - The local candidate filter takes ≤ 5 ms for 1,000 strategies.
  - Applying a filter re-solves the frame once.

### 3.9 Scaling modes

- **Where.**
  - `display/scale-fit.ts`: the policy (`fit: 'candles' | 'orders' | 'all'`) and a pure `rangeFor(mode, layerKind, values)`.
  - `display/edge-indicators-primitive.ts`.
  - The bottom bar gains a three-way fit control beside autoscale, log and percent.
  - `chart-commands.ts` gains `chart.fit` with these values. The command file is owned by WS-F, which merges WS-E's command definitions.
- **Rule.** Every price-pane primitive's `autoscaleInfo` and every overlay series' `autoscaleInfoProvider` consults the policy.

  | Mode | What contributes to the price scale |
  |---|---|
  | `candles` | Only the price series. Overlay studies, Pine price-pane layers, study markers and every trade line return `null`. |
  | `orders` | Candles plus active account entry, stop, target and pending prices plus external entries. Paper lines, history and scripts are excluded. |
  | `all` | Every visible layer. |

  Separate-pane scripts keep their own autoscale in every mode.
- **Manual.** When the operator drags or wheels the scale, Lightweight Charts turns `autoScale` off, and updates then keep the range (today's behaviour, reported by `autoScaleChange`). The existing `resetScales` is the single reset and returns to the current fit mode.
- **Edge indicators.**
  - Each active exposure line outside the visible price range draws a chip at the top or bottom edge, at the right: "▲ TP 1.09120 · 84 pips".
  - The chips are focusable through the inspector's mark list. Click or Enter applies `orders` fit for this view only (not saved) and announces it.
- **Scales.** Normal, log, percent, indexed, inverted and left-side are all honoured: ranges are returned in price and Lightweight Charts transforms them. Tests cover each.
- **State.**
  - `display.fit` in v3. The default for a new layout is `candles`.
  - Migration maps `overlays.tradeLinesFit: true` to `all`, keeping that layout's behaviour: lines including paper widened the scale. Anything else maps to `candles`.
- **Budget.** ≤ 0.3 ms per `autoscaleInfo` call; no allocation per call beyond the result object.

### 3.10 Inspector popover

- **Where.**
  - `display/inspector/mark-inspector.component.ts` (standalone, OnPush, inline styles), absolutely positioned in the chart host's container like `provenance-tip.component.ts`.
  - `display/inspector/inspector-model.ts` (pure: rows from mark ids).
  - `overlays/overlay-hits.ts` gains a `mark` and `cluster` region type.
- **Open.**
  - Hover with a 150 ms delay, keyboard focus or a touch tap open the same summary.
  - Keyboard: with the chart focused, `Alt+]` and `Alt+[` step through placed marks in time order, through the announcer. Final keys are checked against `chart-keyboard.ts`.
  - Click or Enter pins; Escape closes and returns focus to the chart container (`appModalA11y` with trap off).
- **Placement.** The popover is a priority-2 rectangle in the frame. It flips sides to stay clear of the selected candle's body and wicks.
- **Content (P0).**
  - Source badge and class; strategy id and name.
  - Side, quantity in its unit, entry and exit with UTC and display-zone times, outcome in pips and account currency where recorded, exit reason and record id.
  - External rows add ticket, magic and snapshot age, and "not engine-managed".
  - A cluster lists its members in time order, capped at 50 rows with "show all n", each row focusing its mark.
  - Actions:
    - **Only this strategy** and **Show all** (the picker).
    - **Open in trade detail** for Tester trades (the existing popup).
    - **Copy id**.
  - No trading action.
- **Click safety.**
  - The popover stops pointer propagation.
  - The chart's click and double-click handlers ignore events whose target is inside it.
  - A spec and the order-safety e2e prove that no ticket opens and no request leaves.
- **State.** None persisted.
- **Budget.** ≤ 100 ms from trigger to painted popover with local data; the cluster list renders ≤ 50 rows.

## 4. State model: workspace v3

```ts
export const WORKSPACE_VERSION = 3;
interface ChartWorkspaceState {
  v: 1 | 2 | 3;
  // …every v2 field unchanged…
  /** v3 (P0): display preferences; absent = defaults. */
  display?: {
    density?: Partial<Record<MarkSource, DensityChoice>>;
    fade?: { on?: boolean; scripts?: string[] };
    fit?: 'candles' | 'orders' | 'all';
    strategyFilter?: { ids: number[]; scope?: { paper?: boolean; backtest?: boolean; script?: boolean; account?: boolean } };
    exposureStrip?: { collapsed?: boolean };
  };
}
```

**Migration (`migrateWorkspaceState`).**

- v1 → v2: unchanged.
- v2 → v3: adds `display` with:
  - `fit` from `overlays.tradeLinesFit` (§3.9);
  - `strategyFilter.ids` from `overlays.paperStrategies`;
  - nothing else (defaults apply).
- Every v2 field stays where it is. The writer also keeps writing `overlays.paperStrategies` and `overlays.tradeLinesFit` (mirrors), so the v2 meaning of a v3 layout is intact.

**Forward tolerance (release R0).** `isWorkspaceState` accepts any positive integer `v`. A state newer than the build is read for the fields it knows, and its unknown fields are kept and written back untouched. R0 ships this reader with the flag off and nothing writing v3. The flag is enabled only after R0 is live, so every rollback target from then on reads v3 layouts. Rolling back below R0 is forbidden (§6.7).

**Writer.** It writes v3 when the flag is on, or when the layout was already v3. With the flag off it writes `display` back unchanged. Turning the flag off therefore never erases P0 settings.

**Device-local.** Nothing new. Pane sizes stay in `device-sizes.ts`.

**Budget.** Migration ≤ 2 ms per layout.

## 5. Engine dependencies

The engine's default branch is `master`; everything below was read at `origin/master` `43c7e9a0b`. Routes start `api/v1/lascodia-trading-engine/`.

### 5.1 Existing endpoints P0 uses

| Need | Endpoint | Permission | Notes |
|---|---|---|---|
| Engine positions | `POST position/list` | `orders.read` | Used today by `trade-layers-loader.ts` |
| Pending orders | `POST order/list` (per status) | `orders.read` | No symbol filter; the loader rechecks the symbol |
| External MT5 exposure (C04) | `POST trading-account/list`, `GET trading-account/{id}` → `externalExposure` | `accounts.read` | Shipped 2026-12-14 (engine `4e6fa741`, EA 8.47.314), ownership fixes `ee8292144`; snapshot `asOfMs`, `positions[]`, `grossLots`, `isStale` (60 s) |
| Strategy picker | `POST strategy/list` (`filter.search`, `filter.symbol`), `GET strategy/{id}` | `strategies.read` | `StrategiesService` exists |
| Paper trades | `GET paper-trading/executions/chart?symbol=&days=&max=` | `strategies.read` | Rows carry `strategyId`, `strategyName`; default `max` 300 |
| Timeline fills | `GET strategy/{id}/parity/timeline` | existing | BX-1 |
| Quote age | `priceUpdated` on `/api/hubs/trading` (`timeUtc`, `serverUtc`) | existing | `feed-age.ts` |
| Refresh triggers | `orderCreated`, `orderFilled`, `positionOpened`, `positionClosed`, `positionLifecycleEvent` | existing | Already in `REALTIME_EVENTS` |

### 5.2 Engine gaps

None blocks P0. Each is filed on the engine pending-items tracker when P0 starts.

| Id | Gap | P0 workaround | Needed by |
|---|---|---|---|
| E1 | The external snapshot has no stop or target per position | "Protection not reported" | P1 (protection coverage, C21) |
| E2 | No realtime event when external exposure changes (only `BrokerReconciliation` alert rows) | 15 s poll plus position events | P1 (nice to have) |
| E3 | No per-symbol or netted exposure read that includes external positions (`GET risk/exposure` excludes them) | Client sums the snapshot | P1 (account summary in Trading mode) |
| E4 | `strategy/list` search is case-sensitive and does not match ids | Upper-case retry and id lookup | P0 tolerable; fix in P1 |
| E5 | The paper chart read has no `strategyIds` parameter and caps at 300 rows | Client filter and a "capped" chip | P1 (accurate isolation of older trades) |
| E6 | No `orderCancelled`, `orderModified` or `positionUpdated` events | Poll and lifecycle event | P1 (C20–C22 reconciliation) |
| E7 | An RI question has no structured field for a chart selection | — | P2 (C28) |
| E8 | The laboratory's scanner route (AL-2) is not specified | — | P2 (C29) |
| E9 | No laboratory link back to a chart viewport (saved definition → selection id) | — | P2 (C34) |

**Engine status of E1–E6 (2026-12-24, plan revision 1).** These were built on engine branch `feat/chart-engine-gaps`. E2–E6 are live in production since 2026-12-24 11:58Z (engine `049682367`, digest `bbe8b38e43eb`). The console uses them and keeps every P0 workaround as its fallback for an engine rollback. E1 waits for EA 8.47.321.

| Id | Engine answer |
|---|---|
| E1 | External SL/TP is reported once EA 8.47.321 rolls out (later). Until then `protectionReported` is false, and the console keeps "Protection not reported" |
| E2 | Hub event `externalExposureChanged` (to `accounts.read` holders): `{tenantId, tradingAccountId, asOfMs, positionCount, grossLots, symbols, symbolsTruncated}`. It triggers a refresh; the 15 s poll stays as the safety net |
| E3 | `GET risk/exposure/symbol?symbol=&tradingAccountId=` (`risk.read`): engine positions, working orders and external positions, with freshness and `protectionReported` |
| E4 | `strategy/list` search is already case-insensitive and matches ids. The upper-case retry and id lookup can go |
| E5 | `GET paper-trading/executions/chart` takes `strategyIds`, plus cursor-paged `GET paper-trading/executions/chart/page` |
| E6 | Hub events `orderCancelled`, `orderModified`, `positionUpdated` (`kind: stops \| price`, throttled to 1/s) |

## 6. P0 in full

### 6.1 Workstreams and ownership

Each workstream is one agent on its own branch off `main` (`feat/chart-p0-<ws>`), merged into `integrate/chart-p0`. A file is edited by exactly one workstream. "Shared files it alone edits" are files other workstreams read but must not change.

| WS | Scope | Owns (exclusive) | Shared files it alone edits | Effort |
|---|---|---|---|---|
| **WS-K** Contracts (day 1, before the rest) | `DisplayMark`, `MarkSource`, `SourceClass`, `PlacementRequest`, `Obstacle`, `DisplayState` types; v3 state types | `display/mark-model.ts`, `display/display-state.ts` | `workspace/workspace-state.ts` (types only; WS-F owns its logic afterwards) | 1 |
| **WS-0** Baseline and fixtures | Dense EURUSD fixture, mocked engine, baseline measurements and screenshots of `f4635f24` | `overlays/__fixtures__/eurusd-h1-dense.ts`, `e2e/support/chart-dense-engine.ts`, `e2e/chart-dense.spec.ts`, `e2e/chart-dense.visual.spec.ts`, `tools/visual-review/chart-dense-measure.js` | — | 4 |
| **WS-A** Placement | Solver, text metrics, grid, obstacles, display frame, trade marks primitive, Pine footprints | `display/placement/**`, `display/display-frame.ts`, `display/trade-marks-primitive.ts` | `src/app/shared/pine-chart/lwc/paint-markers.ts` (export `markerFootprints`, no drawing change) | 6 |
| **WS-B** Density, clustering, fading | Pure transforms and their glyph specs | `display/density.ts`, `display/clusters.ts`, `display/fade.ts` | — | 4 |
| **WS-C** Exposure layer | Strip, model, external service, external lines, badges, `NO STOP`, external DTO types | `display/exposure/**` | `overlays/trade-layer.ts`, `overlays/overlay-renderer.ts`, `src/app/core/api/api.types.ts` (`TradingAccountDto` only), `trading/position-lines.ts` (assertion that the grab set excludes external) | 5 |
| **WS-D** Strategy picker | Filter model, picker, chip, overlay-menu changes | `display/strategy-filter/**` | `pages/chart-analysis-page/chart-overlay-settings.ts`, `chart-overlays-menu.component.{ts,html,scss}` | 4 |
| **WS-E** Scaling and inspector | Fit policy, edge indicators, bottom-bar control, inspector component and model, hit regions, script autoscale | `display/scale-fit.ts`, `display/edge-indicators-primitive.ts`, `display/inspector/**` | `overlays/overlay-hits.ts`, `scripts/script-renderer.ts` (autoscale consults the policy), `pages/chart-analysis-page/chart-bottom-bar.component.ts` | 6 |
| **WS-F** State and integration | v3 migration and forward-tolerant reader; host and page wiring; flag; commands; loader; e2e additions to order safety and a11y | `workspace/workspace-state.ts` (logic), `chart/chart-host.component.ts`, `pages/chart-analysis-page/chart-analysis-page.component.{ts,html,scss}`, `trade-layers-loader.ts`, `chart-commands.ts`, `palette/chart-palette.ts`, `public/config.json` | `e2e/order-safety.spec.ts`, `e2e/a11y.spec.ts` | 5 |
| **Gate** | Combined build and tests, Linux visual baselines, browser review, acceptance measurements | — | — | 2 |

**Total:** about 37 agent-days. With up to six agents in parallel the critical path is WS-K (1), WS-A (6), WS-F final wiring (2) and the gate (2): 11 working days, about 2.5 weeks.

### 6.2 Dependency order

```mermaid
flowchart LR
  K[WS-K contracts] --> A[WS-A placement]
  K --> B[WS-B density / cluster / fade]
  K --> C[WS-C exposure]
  K --> D[WS-D picker]
  K --> E[WS-E scaling / inspector]
  K --> F1[WS-F R0: v3 reader + flag off]
  W0[WS-0 fixtures + baseline] --> G[Gate]
  A --> F2[WS-F wiring]
  B --> F2
  C --> F2
  D --> F2
  E --> F2
  F1 --> F2
  F2 --> G
```

WS-0 starts at once and needs nothing. The other workstreams code against the contracts and the fixture as it lands.

### 6.3 Merge order

1. WS-K contracts into `integrate/chart-p0`.
2. WS-F part 1: the forward-tolerant reader, the v3 types and migration, and the flag key `chart-readability: { "enabled": false }`. This is **release R0**: it is shipped to `main` and published on its own (flag off, no visible change).
3. WS-0, WS-B, WS-D, in any order. They are pure or isolated.
4. WS-A, then WS-C (consumes the frame's request API), then WS-E (consumes hit regions and the frame).
5. WS-F part 2: host and page wiring, commands, loader.
6. The gate on `integrate/chart-p0`, then merge to `main` with the flag still off, then the rollout (§6.7).

### 6.4 Rules for every P0 agent

- Read `CLAUDE.md` and this plan. Touch only files you own (§6.1). Ask WS-F, through the integration notes, for any change to the host or page.
- Write tests for everything you add. Do not run builds or test suites: one combined gate runs after all merges (owner decision, 2026-12-22).
- No `localStorage` (use `appStorage`). No new global styles. Every popover and menu uses `appModalA11y`. Gate controls by permission key.
- Nothing you add may call a non-GET route other than the four read-POSTs in NFR-CH01. Put no trading control in any new component.
- Never alter a record's time, price, quantity, side or id. Do not move, merge or restyle Pine geometry.
- Every new unknown, hidden, stale or capped state gets words, never a blank or a zero.
- Commit messages end with the Co-Authored-By line; back up each branch to `wip/` on origin.

### 6.5 Test plan

**Unit (vitest, pure, deterministic).** Each spec sits beside its module.

| Spec | Fixture cases | Asserts |
|---|---|---|
| `display/placement/placement.spec.ts` | Simultaneous fills on one bar (8 strategies); 220 px label; a gap in bars; a stop 400 pips away; empty chart; partial candle at the right edge; both axes; legend reserved; Pine footprint obstacles | Zero overlaps among priority 0–2; priority order respected; same input gives the same output (run twice, deep-equal); leaders ≤ 24 px; clipped to the pane |
| `display/placement/text-metrics.spec.ts` | Font load event; DPR change | Cache cleared, sizes re-measured |
| `display/density.spec.ts` | Bar spacing sweeps 3 → 20 px and back; ±5% oscillation around each threshold; fallback rate 35% | Levels per thresholds; zero flips under oscillation; one-level step down on fallback; account and external never below Markers |
| `display/clusters.spec.ts` | Broker and paper at the same x; replay and backtest together; 2,000 random marks; selected member | Classes never mix; member union = input ids exactly, no duplicates; primary is the selected or newest; true time and price preserved |
| `display/fade.spec.ts` | Ages 0, 50, 275, 500, 900 bars; open, selected, replay head | Alpha 1, 1, 0.675, 0.35, 0.35; open and selected 1; age from the head in replay |
| `display/exposure/exposure-model.spec.ts` | External on this symbol and another; stale snapshot; `externalExposure: null`; 403 on accounts; Trades group hidden; position with no stop; duplicate ticket | Counts; stale wording; hidden ≠ none; "needs accounts.read"; `NO STOP`; de-duplicated |
| `display/strategy-filter/strategy-filter.spec.ts` | Ids `[1208]`; unknown `9999`; 300-row response; scope off for paper | Never widens; unknown chip; capped chip; scope labelling |
| `display/scale-fit.spec.ts` | Each mode × normal, log, percent, indexed, inverted; a far target; separate-pane script | Candle-fit range covers every visible high and low and nothing else; orders includes active lines only; separate panes unaffected |
| `display/inspector/inspector-model.spec.ts` | Single mark; cluster of 60; external row; Tester trade | Rows and order; 50-row cap with "show all"; no trading action in the model |
| `workspace/workspace-state.spec.ts` (extended) | v1, v2 with `tradeLinesFit` true and false and `paperStrategies`, v3, v4 (unknown future), garbage | v2 → v3 mapping; mirrors kept; v4 fields round-trip untouched; garbage rejected as today |
| `trading/position-lines.spec.ts` (extended) | Positions plus external snapshot | External never in the grab set |
| `shared/pine-chart/lwc/paint-markers.spec.ts` (extended) | Existing cases | `markerFootprints` equals the rectangles `paintMarkers` paints |
| `display/placement/placement.bench.spec.ts` | Dense fixture viewport at 1440×900 | Solve p95 ≤ 3 ms on the reference machine (reported; enforced at the gate) |

**Mocked-engine Playwright (`e2e/chart-dense.spec.ts`, mock `e2e/support/chart-dense-engine.ts`).**

The fixture is the 400 recorded H1 bars plus:

- paper trades from six strategies, including #1208 (60 trades, 14 sharing bars);
- two recorded Pine overlays, one with Playbook-style boxes and labels;
- overlapping economic events;
- one broker long with a stop and a target 180 pips away;
- one pending order;
- two external positions (one on EURUSD, one on GBPUSD), plus a third run with a stale snapshot.

The spec covers:

- the strip contents and wording;
- the cluster with the most members expands to exactly the expected ids;
- isolation of #1208 from the inspector and restore, counted in actions;
- the fit modes and an edge chip;
- Escape and focus return;
- a symbol switch mid-poll discarding the late response;
- replay hiding marks after the head;
- flag off rendering today's built-in markers.

Every non-GET request is recorded and must be one of the four read-POSTs.

**Visual (Linux baselines).**

- `e2e/chart-dense.visual.spec.ts` at 1440×900 and 1280×720, light and dark, flag on, plus one flag-off frame at 1440×900 light.
- Rendered and checked with `scripts/visual-linux.sh` (`update` once at the gate, reviewed, then `check`). The script and the Linux baselines live on branch `ci/linux-baselines`, which merges to `main` before the gate (§10, D-CH11).
- The existing `v2-pages.visual.spec.ts` baselines must not change.

**Accessibility.**

- `e2e/a11y.spec.ts` gains the chart page with the flag on: the strip, the picker, the inspector pinned and the cluster list open. Zero critical or serious axe findings.
- A keyboard-only journey (focus the chart, step to the tightest cluster, open, choose a member, isolate the strategy, Escape) is asserted in `chart-dense.spec.ts`.

**Order safety.** `e2e/order-safety.spec.ts` gains a block that:

- enables the flag;
- clicks every new control (density choices, fit control, fade toggle, picker, chip, inspector actions, cluster rows, edge chip, external line);
- drags across an external line, long-presses with touch emulation and double-clicks inside the popover;
- asserts zero non-GET requests outside the four read-POSTs and that no ticket element appears.

**Browser review.** At the gate, Claude drives the page against the mocked engine and the live read-only console (the `tools/visual-review` write block copied in) at 1920×1080, 1440×900, 1280×720 and 390 px. Screenshots go in the gate notes; the owner reviews them.

### 6.6 Acceptance targets (exits)

The reference machine is the dev laptop's Chromium driven by Playwright: 1440×900, device pixel ratio 2, the dense fixture, a fixed clock. Measurements are recorded with the console and fixture revisions.

| Registry id | Kind | Quote | Threshold |
|---|---|---|---|
| `CH-0.no-required-overlap` | PlanExit | "zero overlaps among required price, active-order, exposure and warning labels" | 0 at 3 viewports × 3 zooms × 2 themes |
| `CH-0.no-clipped-selected` | PlanExit | "zero clipped selected labels" | 0 |
| `CH-0.history-recoverable` | PlanExit | "every hidden historical event recoverable through its cluster or list" | visible ∪ cluster members = filtered input, by id: 100% |
| `CH-0.anchor-invariance` | PlanExit | "changing density never changes a trade, Pine output or price anchor" | 0 differences in the record hash and Pine output hash across all density × fade × fit × flag combinations |
| `CH-0.external-counted` | PlanExit | "every external position in the fixture is counted in the account summary" | 100%; 0 cases of "no exposure" with a non-null snapshot; stale shown within one poll (≤ 15 s) |
| `CH-0.external-inert` | PlanExit | external lines are never grabbable and never open a ticket | 0 grabs, 0 tickets in the order-safety block |
| `CH-0.isolation-two-actions` | PlanExit | "isolate one strategy and restore the previous view in at most two actions each" | ≤ 2 and ≤ 2 |
| `CH-0.never-widens` | PlanExit | an unknown or hidden id never broadens the selection | 0 marks shown for an unknown-only filter |
| `CH-0.candle-fit` | PlanExit | "zero missing visible highs or lows in candle-fit mode" | 0 across five scale modes |
| `CH-0.density-stable` | PlanExit | a small pan or zoom does not repeatedly change labels | 0 level flips under ±5% zoom oscillation |
| `CH-0.frame-time` | PlanExit | p95 frame time while panning the dense fixture | ≤ 20 ms; placement solve p95 ≤ 3 ms |
| `CH-0.inspector-latency` | PlanExit | local inspector response | ≤ 100 ms p95 |
| `CH-0.no-order-request` | PlanExit (release-blocking) | "a display change … must never submit, amend or cancel an order" | 0 non-GET requests outside the four read-POSTs |
| `CH-0.a11y` | PlanExit | keyboard-only journey completes; no critical or serious axe findings | journey passes; 0 findings |
| `CH-0.visual-baselines` | PlanExit | Linux baselines committed and re-checked | 0 diffs on `visual-linux.sh check`; existing baselines unchanged |
| `CH-0.migration-lossless` | PlanExit | v2 → v3 keeps every field and future fields round-trip | 0 lost fields over the spec corpus |
| `CH-0.flag-off-identical` | Regression | flag off renders today's path | flag-off visual frame equals the `f4635f24` baseline |
| `CH-0.replay-cut` | Regression | no mark after the replay head | 0 |
| `CH-0.sustained` | Observe | 30-minute synthetic feed with layout cycling | subscriptions return to baseline; no monotonic heap growth over 3 samples |

### 6.7 Rollout and rollback

**Flag.** `public/config.json` → `featureFlags["chart-readability"]`, read through `FeatureFlagsService`. A flag change ships on the next publish (`deploy-ui.sh` takes flags from the commit).

**Stages.**

1. **R0.** Forward-tolerant reader, flag `{ "enabled": false }`, published.
2. **Dark merge.** Full P0 on `main` with the flag off. The gate exits are Met on `integrate/chart-p0` and are rechecked on `main`'s build.
3. **Owner stage.** `{ "enabled": true, "permissions": ["access.admin"] }` for at least two trading days. The owner and Claude review the live chart (read-only), and Claude records screenshots.
4. **Everyone.** `true`. The flag key stays for one more release, then the flag-off path is removed in P1 (after an exit check that no layout still depends on it).

**Rollback.**

- First lever: set the flag back to `false` and publish. That takes minutes, keeps every layout (§4 writer rule) and restores the built-in markers.
- Second lever: `release.sh rollback` to any release from R0 on.
- Never roll back below R0: such a build reads v3 layouts as empty. If it is ever unavoidable, run the documented one-shot that rewrites `v: 3` to `v: 2` (safe because the v2 mirrors are kept) before rolling back.
- Disable at once if the strip misstates exposure, an external line becomes actionable, or any request outside NFR-CH01 is seen.
- No rollback step touches positions, orders or engine configuration.

**Shipping.** Per the owner's standing instruction, gated console changes ship without waiting for approval. Every production change is reported. P0 changes no live-trading behaviour.

## 7. P1 work breakdown

P1 starts after the P0 gate. It extends P0's display state (a mode is a named bundle of `display`, layer groups and the side pane, so no further migration is planned). Agent rules as in §6.4. Each P1 workstream gets file-level ownership in a plan revision before it starts.

| WS | Roadmap | Main files | Engine dependency | Effort |
|---|---|---|---|---|
| P1-A Modes and immersive workspace | C09, C10, C15 | new `workspace/modes.ts`; `chart-layout-actions.ts`, `workspace-sync.service.ts` (visible conflict, previous-version copy), `dock-layout.ts` | none | 10 |
| P1-B Toolbars, palette, watchlist, drawings | C11, C12, C13 | `palette/*`, `chart-commands.ts` (shortcut sheet), `watchlist/*`, `drawings/ui/*`, `undo-history.ts` (visible list) | none | 9 |
| P1-C Linked charts | C14 | `chart-linked-charts.ts`, `workspace/chart-panels.ts`, `drawings/drawing-sync.ts` | none | 4 |
| P1-D Trade inspector and decision reconstruction | C16, C17, C18 | `display/inspector/*` (full inspector), `scripts/trade-detail.ts`, `trading/trade-timeline.ts` | decision-record and signal-internals reads to be confirmed at planning; E5 | 12 |
| P1-E Execution controls and alerts | C19, C20, C21, C22 | `trading/position-lines.ts`, `oco-lines.ts`, `order-ticket.component.ts`, `chart-alerts-controller.ts` | E1, E6; C19 replays run in the engine and are recorded as trials | 14 |
| P1-F Replay and information cut | C23, C24 | `replay/*`, inspector and event reads honouring the head | none | 8 |
| P1-G Pine, data quality, order flow | C25, C26, C27 | `scripts/*`, `datafeed/*`, `dom/*`, `orderflow/*` | none | 10 |
| Gate | C35–C40 for P1 | — | — | 3 |

**Total:** about 70 agent-days, about 6–7 weeks with four to five parallel agents. C20–C22 change how live orders are edited and are the only roadmap items that alter trading behaviour. They need the owner's approval before release, even under the standing approval to ship.

**Parallel P1 tracks (plan revision 2, 2026-12-25).** The owner asked for the chart work to go faster. P1 items that touch no P0 file and need nothing from P0 state may start before the P0 gate. Each runs on its own branch and worktree, owns its files exclusively under the §6.1 rule, and merges into `feat/chart-readability` only after the operator's gate.

| Track | Roadmap | Owns (exclusive) | Branch / worktree | Status |
|---|---|---|---|---|
| P1-WL | C12 watchlist row density and collapsible details sections | `features/chart-analysis/watchlist/**` | `feat/chart-p1-watchlist` / `ui-chart-p1-wl` | started 2026-12-25 (Claude agent) |
| P1-OF | C27 order-flow interpretation, captions and states only | `orderflow/caption-primitive.ts`, `flow-labels.ts`, `canvas-text.ts`, `sourceRefusal` in `orderflow-feed.ts`, new files under `orderflow/` (exports used outside `orderflow/` unchanged; not `dom/**`, not the overlays menu) | `feat/chart-p1-orderflow` / `ui-chart-p1-of` | started 2026-12-25 (Claude agent); menu wiring waits for the P0 gate |
| P1-DR | C13 drawing search and recents, visible undo list | `drawings/ui/**`, `workspace/undo-history.ts` | — | proposed; waits for P0 to release `chart-undo-controller.ts` and the page |

Anything that needs the page, the host, `chart-commands.ts`, the overlays menu, `display/**`, `scripts/**`, `replay/**` or `trading/**` stays with the P0 owner until the P0 gate. P1-E (C19–C22, live order editing) is not a parallel track. Per decision D5 it gets its own switch, off by default, after P2 and the order-safety suite, then a demo-only week before account 27.

**Revision 3 (2026-12-25): every track in parallel.** Each track is one Claude agent in its own worktree. All tracks are cut from `base/chart-fmt` (feat at `62734a53` + main `46007303`, past the format baseline). Each builds its core in its own files now. Its page and host wiring goes later to the P0 owner, as hooks specified in the track's report. P1-E (C19–C22) is not a track (D5). P2 waits for the laboratory (AL-1/AL-2, E7–E9).

| Track | Roadmap | Owns now (exclusive) | Wires later (through the operator) |
|---|---|---|---|
| HEAP | CH-0.sustained | `tools/visual-review/chart-heap*.mjs`, `e2e/chart-sustained.spec.ts`, `docs/chart-impl/evidence/heap-*`, `docs/chart-impl/heap/**` | any app fix in P0-owned files |
| P1-DR | C13 drawing search and recents, visible undo list | `drawings/ui/**`, new `drawings/search/**`, `workspace/undo-history.ts`, `pages/chart-analysis-page/chart-undo-controller.ts`, new `workspace/undo-list/**` | mount the undo list and search on the page |
| P1-MODES | C09, C10, C15 modes, immersive workspace, portable preferences | new `workspace/modes/**`, new `workspace/layout-versions/**`, `pages/chart-analysis-page/chart-layout-actions.ts` | mode switcher on the page; the visible conflict and previous-version copy in `workspace-sync.service.ts` |
| P1-LINK | C14 linked charts | `pages/chart-analysis-page/chart-linked-charts.ts`, `workspace/chart-panels.ts`, `drawings/drawing-sync.ts`, new `workspace/linking/**` | active-pane and link-group chrome on the page and host |
| P1-INSP | C16–C18 trade inspector, decision reconstruction, intended vs actual | new `display/trade-inspector/**`, `scripts/trade-detail.ts`, `trading/trade-timeline.ts` | opening it from the P0 popover (`display/inspector/**`) and the page |
| P1-REPLAY | C23, C24 replay and the information cut | `replay/**` except `replay-script-sessions.*`, new `replay/cut/**` | the cut applied to linked panes, events, tooltips and the P0 inspector |
| P1-PINE | C25 Pine diagnostics | new `scripts/diagnostics/**`, `scripts/realtime-truth.ts` | jumps from the editor, the tester and plots (`script-renderer`, `strategy-tester-panel`) |
| P1-DATA | C26 data quality | `datafeed/**` except `futures-series.ts`, new `datafeed/quality/**` | the strip and legend on the page; `chart/feed-age-primitive.ts` |

P1-WL and P1-OF are done and merged.

## 8. P2 outline: the laboratory entry point

**Revision 4 (2026-12-26): P2 in full is `docs/chart-impl/P2-PLAN.md`.** The gate below is relaxed by main: P2-A–D start on AL-1; everything that needs the AL-2 scanner (E8) reads "not available yet". Everything is behind the flag `chart-lab` (off).

**Gate.** P2 starts only when every exit of AL-1 and AL-2 is Met in the engine's exit registry (plan `AL`), and when E7 and E8 have engine owners. A plan revision then expands this outline to P0 detail.

**Principle.** The chart captures, links and renders. Every evaluation is the laboratory's and goes through its gateway, so each one is a recorded trial on the RI exposure ledger. The chart runs no similarity, event-study or attribution code; manual previews count as trials too.

**Calls.**

- Questions and mandates: `research-intelligence/questions`, `research-intelligence/mandates`.
- Investigations, under `alpha-lab/…`:
  - `GET investigations`, `POST investigations`
  - `GET investigations/{id}`, `GET investigations/{id}/trials`
  - `POST investigations/{id}/cancel`
- Attributions: `POST attributions`, `GET attributions/{id}`, `GET attributions/{id}/coalitions`.
- The AL-2 scanner route (gap E8).
- Permissions: `lab.read` (view), `lab.investigate` (open, cancel, attribute), `lab.admin` (never from the chart).
- Realtime: `alphaLabActivity`.

**Workstreams.**

| WS | Roadmap | Scope | Effort |
|---|---|---|---|
| P2-A Selection capture | C28 | Selection model and capture UI on the chart; RI question with the selection (E7); read-only reopen | 6 |
| P2-B Laboratory client | C29, C30, C32 | Types and calls shared with `research-studio/laboratory/`; actions with permission and switch states; trial counts from the lab | 7 |
| P2-C Results on the chart | C31, C34 | Attribution first-loss point on the timeline, matches and cases with return to viewport (E9), finding links, redacted snapshot | 8 |
| P2-D Intelligence overlays | C33 | Opt-in layers from existing intelligence and laboratory reads; hidden ≠ empty | 4 |

**Total:** about 25 agent-days, about 4 weeks.

## 9. Security, safety and non-goals

| Threat | Control |
|---|---|
| A display control reaches an order route | Components add no trading call; `CH-0.no-order-request` is release-blocking; the order-safety e2e covers every new control |
| A click through the popover opens a ticket | Pointer propagation is stopped; chart handlers ignore popover targets; e2e asserts no ticket |
| An external position is dragged or closed from the chart | External lines are built outside the grab set; the spec asserts it; the inspector has no trading action |
| Exposure is understated (hidden, stale, unreadable) | The strip counts hidden exposure; stale and unavailable states are worded; a missing permission reads "needs accounts.read" |
| Cross-account or cross-organisation leakage | Reads go through the account scope; a symbol or account change aborts in-flight reads; an organisation switch reloads the console (existing) |
| Look-ahead in replay | Every P0 component reads only marks the existing `applyMarkers` cut admits; the age for fading is measured from the head; `CH-0.replay-cut` |
| Replay reaching live | Replay keeps its browser-only paper broker; P0 adds no order path in or out of replay |
| Layout loss on rollback | R0 reader before any v3 write; v2 mirrors kept; rollback below R0 forbidden |
| Research computed in the browser (P2) | No client evaluator; trial counts come from the laboratory; a static spec forbids similarity or event-study code under `chart-analysis` |

**Non-goals.** No display change can submit, amend or cancel an order. Replay stays isolated from engine paper executions and live accounts. Nothing shows an observation after the replay head or the selection's clock cutoff. P0 makes no engine change. No phase runs research computation in the browser.

## 10. Decision defaults

No decision is required; the plan runs on these until they are changed. The owner has delegated these decisions.

### 10.1 Defaults

| # | Setting | Default | Why |
|---|---|---|---|
| D-CH1 | Console marks renderer | A console primitive replaces `createSeriesMarkers` for console-owned marks when the flag is on | The built-in API cannot measure, move or group text; the flag keeps the old path one switch away |
| D-CH2 | Pine output | Obstacle only; never moved, clustered or restyled except the opt-in age alpha | Pine output is the script's result; the roadmap requires density never to change it |
| D-CH3 | Cluster boundaries | Six source classes that never mix; side of bar in the key | Merging broker with simulated fills is the error the roadmap forbids |
| D-CH4 | Auto density thresholds | 6 and 14 px per bar, hysteresis ×1.15 / ×0.85, one-level step on > 30% fallback | Spacing is cheap and stable; hysteresis stops label flicker; the fallback check catches dense bars at wide spacing |
| D-CH5 | Exposure density floor | Account and external never below Markers; default Full | Exposure must never be hidden by a readability control |
| D-CH6 | Fading curve | Alpha 1 to 50 bars, linear to 0.35 at 500, floor 0.35; events 0.5 after 200 | History stays legible but subordinate; the floor keeps old trades findable |
| D-CH7 | Default fit | `candles` for new layouts; `tradeLinesFit: true` maps to `all` | Squeezed candles are the reported problem; existing explicit choices keep their behaviour |
| D-CH8 | External exposure source | Poll `trading-account/list` every 15 s plus position events; no engine change | The field already ships; a realtime event (E2) is an optimisation, not a blocker |
| D-CH9 | External protection | Always "not reported" | The snapshot has no stop or target (E1); "none" would be a claim the data cannot support |
| D-CH10 | Picker candidates | Strategies in the loaded paper and timeline rows first, then `strategy/list` | The rows already carry names and are what the operator sees; it saves a search for the common case |
| D-CH11 | Visual baselines | Merge `ci/linux-baselines` (with `scripts/visual-linux.sh`) to `main` before the P0 gate | macOS rendering cannot check the committed Linux baselines |
| D-CH12 | Workspace version | v3 with a forward-tolerant reader shipped first (R0) and v2 mirrors kept | The current reader rejects unknown versions; this is the only rollback-safe order |
| D-CH13 | Flag | `chart-readability`, off, then owner-only for two trading days, then everyone | Reversible in one publish; the owner sees it on live data first |
| D-CH14 | Inspector scope in P0 | Summary popover and cluster list only; the full trade inspector is P1 (C16) | Keeps P0 to legibility; P1 builds on the same component |
| D-CH15 | Tests | Agents write tests, do not run them; one combined gate after all merges | Owner decision of 2026-12-22 |
| D-CH16 | Reference machine | Dev laptop Chromium via Playwright, 1440×900, DPR 2, fixed clock | It is where the gate runs; the baseline and the result are measured on the same machine |
| D-CH17 | P2 sequencing | The whole laboratory entry point waits for AL-2, although attribution needs only AL-1 | One coherent journey: "Explain" without "Find similar" would ship half the workflow and invite a client-side search |
| D-CH18 | Research worked example | Stop-outs in the rollover hour; the London failed break is not used | London is spent evidence: the Playbook trials, the lab's synthetic plants and K1 cover it |
| D-CH19 | Keyboard stepping keys | `Alt+]` / `Alt+[`, subject to a conflict check in `chart-keyboard.ts` | `[`/`]` alone are taken by common drawing shortcuts; the check is WS-F's |
| D-CH20 | Branching | Workstreams off `main`, integration on `integrate/chart-p0` | `main` is the live console (`f4635f24`); `integrate/console-ux` carries unrelated work |

### 10.2 Decision log

| Date | Decision | By |
|---|---|---|
| 2026-12-23 | Plan defaults D-CH1–D-CH20 adopted under the owner's delegation | Claude (delegated) |
| 2026-12-26 | Revision 4: P2 expanded to P0 detail (`docs/chart-impl/P2-PLAN.md`); §8 gate relaxed to AL-1 by main; D-CH17 superseded | Claude (P2 lead, delegated) |
| 2026-12-25 | Revision 3: every track in parallel (table in §7); the heap moves to its own agent; Codex keeps P0 only | Claude (operator, owner asked for parallel work) |
| 2026-12-25 | C27 wording: CVD built by the tick rule over venue trade prices reads "Estimated delta (CVD) — tick rule over X trade prices" (was "Delta (CVD) — estimated (…)"), so the estimate is named first; the pinned spec was changed on purpose | Claude (operator, delegated) |
| 2026-12-25 | Revision 2: parallel P1 tracks with exclusive folders (§7); P1-WL (C12) started before the P0 gate because it touches no P0 file | Claude (operator, owner asked for speed) |
| 2026-12-24 | Revision 1: engine answers to E1–E6 recorded (§5.2). The console adopts them behind fallbacks, and nothing that depends on them ships before the engine release is live | Claude (operator) |

## 11. Risks

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Primitive call order makes a shared solve inconsistent | Medium | Labels jump between frames | Lazy solve keyed by viewport, independent of call order; determinism spec |
| Pine footprints drift from what Pine paints | Medium | Console labels cover Pine markers | `markerFootprints` shares `MarkerStacks` arithmetic; equality spec |
| Placement exceeds budget on dense history | Medium | Pan stutter | Visible range only, grid index, text cache, fallback to clusters; benchmark at the gate |
| External snapshot double-counts an engine ticket | Low | Overstated exposure | Engine `IsManaged` exclusion plus console de-duplication by ticket |
| Candle-fit default surprises users of overlay studies | Medium | Bands clipped at edges | One click to `all`; the chip in the bottom bar names the mode |
| The 300-row paper cap hides older trades of an isolated strategy | High on busy symbols | Isolation looks incomplete | Worded "capped" chip; E5 in P1 |
| `chart-host.component.ts` (4,869 lines) merge conflicts | Medium | Delays | Exclusive ownership by WS-F; other streams expose functions WS-F wires |
| Linux baselines branch not yet on `main` | Medium | Visual gate blocked | D-CH11 merges it first |

## 12. Effort and sequencing

| Phase | Engineering (agent-days) | Calendar | Dependencies | Earliest window |
|---|---|---|---|---|
| P0 | about 37 (WS-K 1, WS-0 4, WS-A 6, WS-B 4, WS-C 5, WS-D 4, WS-E 6, WS-F 5, gate 2) | about 2.5 weeks | none (engine reads exist); `ci/linux-baselines` merged | start 2026-12-28; gate about 2027-01-13; owner stage two trading days after |
| P1 | about 70 | about 6–7 weeks | P0 gate; E1, E5, E6 for the execution items; owner approval for C20–C22 | about 2027-01-18 to early March 2027 |
| P2 | about 25 | about 4 weeks | AL-1 exits (lab relative start 2027-01-11, about 4–5 weeks), then AL-2 exits (about 5 weeks); E7–E9 | earliest late March 2027, finishing about late April 2027 |

```mermaid
gantt
  dateFormat YYYY-MM-DD
  title Charting improvement (estimates)
  section P0
  Contracts + R0            :p0k, 2026-12-28, 2d
  Workstreams 0, A–E        :p0w, after p0k, 7d
  Integration (WS-F)        :p0f, after p0w, 2d
  Gate                      :p0g, after p0f, 2d
  section P1
  P1 workstreams + gate     :p1, after p0g, 35d
  section Laboratory (engine)
  AL-1                      :al1, 2027-01-11, 30d
  AL-2                      :al2, after al1, 35d
  section P2
  Laboratory entry point    :p2, after al2, 20d
```

Only P0 is ready to build now. P1 is ready to plan at file level once P0's state and components exist. P2 waits for the laboratory.
