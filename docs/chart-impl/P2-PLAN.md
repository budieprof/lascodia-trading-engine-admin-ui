# P2 · the laboratory entry point from the chart (plan revision 4, P0-level detail)

Revision 4 of `docs/CHARTING_IMPLEMENTATION_PLAN.md` §8, written 2026-12-26 by the P2 lead (Claude). Branch `chart/p2`, cut
from `feat/chart-readability` at `c684f5c6`. Everything ships behind the flag **`chart-lab`** (default off; main switches it
on after the P2 gate).

## 0. Gate decision (relaxes §8 and D-CH17)

**Decision (main, under the owner's delegated decisions, 2026-12-26).** The Alpha Research Laboratory phase 1 (AL-1) is live
in production for House: synthetic markets, calibration, attribution, investigations and exit replays. 12 of 13 AL-1 exits
are Met. The §8 gate ("every AL-1 and AL-2 exit Met") is relaxed. P2 workstreams that need only AL-1 capabilities start now:
P2-A, P2-B, P2-C, and P2-D on existing reads.

**Not built until AL-2 exists:** everything that needs the scanner route (gap E8): "Find similar", matches and cases (C29's
search half, C31's matches). The UI shows these as **"Not available yet: waits for the laboratory's scanner (AL-2)"**. It
never fakes them and never computes a substitute in the browser.

D-CH17 is superseded. The half-journey risk it named is handled by labelling: "Explain" ships; "Find similar" is visibly
not available yet.

## 1. Engine contract (read at engine `origin/master` `808961136`, LIVE)

All routes start `api/v1/lascodia-trading-engine/`. Every response is the `ResponseData<T>` envelope.

States, as the console's laboratory pages already define them (`research-studio/laboratory`):
- A plain 404 with no envelope means **not on this engine**.
- HTTP 503 or `-503` means **switched off**: the capability, the master switch or a pause. The engine's `message` is shown.
- `-14` means **hidden from you or does not exist**.
- `-403` means refused. The message is shown verbatim.
- `-11` means invalid. The field errors are shown.

### 1.1 Alpha lab (`AlphaLabController`, `alpha-lab/…`, research process)

| Call | Route | Permission | Request | Answer (DTO) |
|---|---|---|---|---|
| List investigations | `GET alpha-lab/investigations` | `lab.read` | `?kind&status&outcome&questionId&sortBy&sortDirection&currentPage&itemCountPerPage` (flat query) | `PagedData<AlphaLabInvestigationSummaryDto>`: `id, questionId, questionTitle, kind, subjectKind, subjectId, trigger, status, outcome, trialCount, computeSeconds, llmTokens, elapsedSeconds, mandateId, remainingTrials, remainingComputeSeconds, remainingLlmTokens, budgetState, closestPriorFindingId, closestPriorSummary, closestPriorState, createdAtUtc, updatedAtUtc, completedAtUtc, version` |
| Open | `POST alpha-lab/investigations` | `lab.investigate` | `OpenAlphaLabInvestigationCommand { questionId, mandateId, designRecordId, kind: FailureAttribution, subjectKind: Strategy\|Design\|Attempt\|Campaign, subjectId, windowFromUtc?, windowToUtc? (both or neither), comparisonCampaignId?, requestKey? (≤120, [A-Za-z0-9._:-]) }` | `AlphaLabOpenResultDto { investigationId, status: Queued\|Refused, reason, existing }`. A duplicate is stored Refused by RI-10's precheck and never runs |
| One | `GET alpha-lab/investigations/{id}` | `lab.read` | — | `AlphaLabInvestigationDto`: as the summary plus `designRecordId, mandateTitle, mandateStatus, statusReason, outcomeReason, counterEvidence, outcomeFacts, stopRecordId, findingId, findingState, duplicateCheck, parameters, attributionId, result, attributionIds[], calibrationRunIds[], startedAtUtc` |
| Cancel | `POST alpha-lab/investigations/{id}/cancel` | `lab.investigate` | `{ reason, expectedVersion }` | `bool`. Never refused by a switch |
| Trials | `GET alpha-lab/investigations/{id}/trials` | `lab.read` | `?currentPage&itemCountPerPage` (≤ 50) | `PagedData<AlphaLabTrialDto>`: `id, investigationId, kind, market, subjectKey, familyKey, designId, sourceHash, symbol, timeframe, fromUtc, toUtc, outcomeFamily, purpose, variant, resultDigest, failure, computeSeconds, exposureProducerKey, ledgerState: Captured\|AwaitingBackfill, strategyTrialId, mandateId, recordedAtUtc, measuredValueR?, tradeCount?` |
| Attribute | `POST alpha-lab/attributions` | `lab.investigate` | `AttributeAlphaLabCommand { subjectKind: Design\|Attempt\|Strategy, subjectId, comparisonCampaignId?, investigationId?, fromUtc, toUtc }`. The window is development only and at most 3,700 days | `AlphaLabAttributionDto`. **Synchronous**: it runs 2ⁿ recorded coalition replays inside the request (see E11) |
| One attribution | `GET alpha-lab/attributions/{id}` | `lab.read` | — | `AlphaLabAttributionDto`: `id, investigationId, subjectKind, subjectId, designId, sourceHash, attemptId, campaignId, strategyId, comparisonCampaignId, symbol, timeframe, windowFromUtc, windowToUtc, familyKey, status, interventionSetVersion, interventions, grouping, opportunityCount, referenceRisk, idealisedValue, realisticValue, shares, interactionResidual, efficiencyError, firstLoss, lossStage, links, knownRuleMatch, refusal, trialCount, computeSeconds, createdAtUtc, completedAtUtc, hiddenSections[]` |
| Coalitions | `GET alpha-lab/attributions/{id}/coalitions` | `lab.read` | — | `AlphaLabCoalitionsDto { attributionId, interventionSetVersion, coalitions }` |
| Exit replays | `POST/GET alpha-lab/exit-replays…` | — | — | Already on the chart (C19, `display/trade-inspector/exit-replay`). Not P2 work |
| **Never from the chart** | `alpha-lab/settings` (`lab.admin`), `synthetic-sets`, `calibrations` | — | — | Enforced by `lab/lab-no-evaluator.spec.ts` |

`firstLoss` (`lab-first-loss/1`, `LabFirstLoss`) has these fields: `schema, stage, rule, responsibleStep, firstFillDivergenceUtc, fillDivergenceCause, opportunityId, firstDivergenceLabel, chain[] (PI ChainLink), residual, residualExplained, unmatchedLabels[], trace`. The trace basis is fills only: "fills reconstructed from each coalition's engine trades; the signal trace is not compared". The chart shows that sentence beside the mark.

**Realtime.** `alphaLabActivity` is already in `REALTIME_EVENTS`. Its payload is `ResearchIntelligenceActivityIntegrationEvent { tenantId, dedupeKey, eventId, kind, subjectType, subjectId, summary, atUtc }`.
- Kinds: `lab.investigation.{opened,running,completed,interrupted,cancelled,refused}`, `lab.attribution.completed`, `lab.calibration.{progress,completed}`, `lab.settings.changed`.
- Subject types: `lab-investigation`, `lab-attribution`, `lab-calibration`, `lab-settings`.
- It is pushed to `lab.read` holders only. It is a **tickle**: re-read the record it names, drop redeliveries by `dedupeKey`, and poll 15 s only while the hub is down.

### 1.2 Research Intelligence (`research-intelligence/…`)

| Call | Route | Permission | Request | Answer |
|---|---|---|---|---|
| Questions | `GET questions/list` | `intel.read` | `?status&search&programmeId&currentPage&itemCountPerPage` (≤ 200) | `ResearchPagedData<ResearchQuestionSummaryDto>`: `id, title, status, decisionOwner, priority, createdAtUtc, findingCount, identityKeys, sealedForEvaluation, programmeId` |
| One question | `GET questions/{id}` | `intel.read` | — | `ResearchQuestionDto`: `…, decision, competingExplanations, stopRule, decisionRule, identityKeys (string), decisions[], planLifecycle[]` |
| Record a question | `POST questions` | `intel.review` | `CreateResearchQuestionCommand { title ≤400, decision ≤4000, decisionOwner?, competingExplanations? (≤20×1000), stopRule? ≤2000, decisionRule? {criteria 1–20 {label, op, threshold}, combine all\|any}, priority −100..100, identityKeys? (≤50×100) }` | `long` (the id). **No selection field: gap E7** |
| Mandates | `GET mandates/list` | `intel.read` | `?status=Active&programmeId&currentPage&itemCountPerPage` | `ResearchPagedData<ResearchMandateDto>`. The chart never issues, edits, pauses or revokes a mandate (`intel.mandate` is not used) |
| Design records | `GET designs/list` | `intel.read` | `?investigationId&status=Frozen&key&currentPage&itemCountPerPage` | `ResearchDesignSummaryDto { id, key, title, status, questionId, … }`. **No `questionId` filter: gap E10** |
| Findings | `GET findings/list` | `intel.read` | `?questionId&currentOnly&…` | finding summaries (links only) |
| Freshness | `GET freshness` | `intel.read` | `?symbol&from&to&timeframe&family` | `FreshnessReport { state, maxEffectiveTrialCount, confirmationAllowed, enforced, buckets[] {periodStart, timeframe, family, state: Untouched\|DevelopmentUsed\|Spent, trialCount, inheritedTrialCount, effectiveTrialCount, exposureCount, confirmationSpent, lowerBound} }` |
| Exposure ledger | `GET exposure/list` | `intel.read` | `?symbol&timeframe&family&producerKind&purpose&from&to&currentPage&itemCountPerPage` | `PagedData<ResearchExposureDto { id, producerKind, symbol, timeframe, fromUtc, toUtc, outcomeFamily, trialCount, purpose, occurredAtUtc, recordedAtUtc, backfilled, … }>`. Laboratory trials are `producerKind=LaboratoryTrial` |

`researchFreshnessChanged` and `researchIntelligenceActivity` are in `REALTIME_EVENTS`. Both are tickles.

### 1.3 Permissions used by the chart

`lab.read` (view), `lab.investigate` (open, cancel, attribute), `intel.read` (questions, mandates, designs, freshness, exposure), `intel.review` (record a question), `intel.register` (record a design for a question: `POST research-intelligence/designs`, round 6, track P2-E).
- **`lab.admin` is never requested, checked or offered** (static guard).
- Each action reads `AuthService.hasPermission`. A missing key is worded "needs lab.investigate", never shown as a silent disable.

### 1.4 Engine gaps

| Id | Gap | Engine status at `808961136` | P2 handling | Brief |
|---|---|---|---|---|
| E7 | An RI question has no structured field for a chart selection | **Missing** (`CreateResearchQuestionCommand` has none) | Fallback: the selection goes into the question as text. The `decision` gets a strict line `chart-selection/1 {canonical JSON}`, plus the identity key `chart-selection:{digest16}`. Reopen parses that line only when its digest verifies, and labels it "kept in the question's text until engine E7". When the engine serves `chartSelection` (feature-detected on `GET questions/{id}`), it is used instead | §6.1, sent to main |
| E8 | The AL-2 scanner route | **Missing**: AL-2 does not exist | "Not available yet" | Out of P2 scope |
| E9 | Laboratory link back to a chart viewport | **Partly unnecessary.** Attributions, trials and exit replays carry `symbol, timeframe, window`, so the chart returns to their viewport from the record itself. The selection ↔ investigation link is `investigation.questionId` → the question's selection (E7) | Return to viewport from record fields now. Selection link through E7 or its fallback | Folded into E7 (§6.1) |
| E10 | `designs/list` cannot filter by `questionId` | **Missing** | The page reads `status=Frozen` pages, filters by `questionId` in the browser, and offers "Show more". The note says "filtered in the browser over N read" | §6.2 |
| E11 | `POST attributions` is synchronous (2ⁿ replays in the request) and has no idempotency key; there is no attribution list route | **As built** | Always attribute under an investigation when one is chosen; on a timeout, re-read `investigation.attributionIds` instead of re-posting. Never retry automatically. Busy state with the engine's estimate | §6.3 (non-blocking) |

## 2. Rules for every P2 agent (in addition to plan §6.4)

1. **Flag.** Everything is behind `chart-lab`: `FeatureFlagsService.isOn(CHART_LAB_FLAG)`, mounted only through `ChartLabPanelComponent`. With the flag off, nothing renders and nothing is requested. A spec asserts this.
2. **No evaluation in the browser.**
   - Every evaluation is an `alpha-lab/*` gateway call, recorded as a trial by the engine.
   - The chart never computes a similarity, event study, attribution, Shapley value, backtest, replay or statistic. It draws the engine's numbers as sent.
   - `lab/lab-no-evaluator.spec.ts` is release-blocking.
3. **Consequential writes confirm first.**
   - Open, attribute and cancel go through `app-confirm-dialog`. Each names what is charged: the mandate, the trial family and the window.
   - Cancel takes a reason (≥ 5 characters).
   - `-202-approval` is shown as pending. Nothing fires from one click.
4. **Information cut.** Nothing after the replay head, or after a selection's `clockCutoffMs`, is shown for that selection or overlay.
5. **States.** Loading, ready, empty (only after a successful empty read), needs-permission, switched-off, not-on-engine, hidden (`-14`) and not-available-yet are distinct words, never one blank.
6. **Ownership.**
   - Edit only your track's files (§4). Shared contracts (`lab/chart-lab.contracts.ts`, `lab/chart-lab-state.ts`, `lab/chart-lab-panel.component.ts`, `lab/chart-lab-port.ts`, the page, `e2e/support/chart-lab.ts`, `playwright.chart.config.ts`) belong to the lead. A change goes to the lead as a request in your report.
   - Import from `research-studio/laboratory` and `research-studio/intelligence` freely, but never edit them, except the one new file P2-B owns.
7. **Styles.** Inline component styles only, with theme tokens (`var(--…)`). No page SCSS and no global selectors.
8. **Tests.** Write vitest specs beside your files and one guarded e2e spec (§5). Format with `npm run format` only. Heavy jobs go through `/tmp/lascodia-heavy.sh` with `LASCODIA_RELEASE=1`. Run only your own specs while developing. The lead runs the full gate.
9. **Network guard.** Mocks only. `localhost:5081` is the LIVE engine. Use `e2e/support/chart-lab.ts` `openLabChart`, which aborts everything unmocked, and assert `writesOf(nonGets)` equals exactly the mocked lab or RI writes the test made. Use bundled Chromium.
10. **Development data only (main, 2026-12-26).** A window the person selected on the chart has been seen. Label every
    selection, and every evaluation run on it, "development data". Never offer it, or anything built from it, as a
    confirmation or holdout window.
11. **Show what is saved (main).** The question form shows the exact decision text that will be saved, including the
    machine-readable `chart-selection/1` line, while the E7 fallback is in use.
12. **Unknown after a timeout (main).** A timed-out or failed-transport attribution may already have recorded trials. Say
    "Outcome unknown until re-read: trials may already be recorded", re-read (`investigation.attributionIds`, or the E11
    list when served), and never retry automatically. A re-post after E11 reuses the same `requestKey`.
13. **No order path.** No lab control reaches `order/`, `position/`, `trade-signal/` or `trading-account/` writes. The static guard checks this.

## 3. Shared contracts (lead, in this commit)

- `lab/chart-lab.contracts.ts`: `CHART_LAB_FLAG`, `CHART_LAB_PERMISSIONS`, `ChartSelection` (`chart-selection/1`), `ChartViewportTarget`, `ChartLabPort`, `LabCapabilityState`, `CHART_LAB_OVERLAYS`.
- `lab/chart-lab-state.ts`: `ChartLabState`, provided per panel. It holds `selection`, `selectionReadOnly`, `questionId`, `investigationId`, `attributionId` and `tab`. These are ids and the operator's own selection only.
- `lab/chart-lab-panel.component.ts`: the toggle and side panel with tabs Selection, Laboratory, Results and Overlays. All four stay mounted.
- `lab/chart-lab-port.ts`: `chartLabPort(deps)`, the page adapter. `timeframe()` is the engine timeframe (`M1…D1`, `H4`, `D1`; `''` when the lab has none). `goTo` changes symbol and resolution, then glides to the range.
- Page wiring: `chartLab`, `labPort` and `@if (chartLab) { <app-chart-lab-panel [port]="labPort" /> }`. These are the only page lines P2 adds.
- `public/config.json`: `"chart-lab": { "enabled": false }`.
- `e2e/support/chart-lab.ts`: `openLabChart`, `writesOf`, `envelope`, `notOnEngine`. `playwright.chart.config.ts` matches `chart-lab-*.spec.ts`. Test titles start "chart-lab".
- `lab/lab-no-evaluator.spec.ts`: the static guard.

## 4. Workstreams, files and exits

Each track is one Claude agent in its own worktree, cut from `chart/p2`. The lead merges the tracks back into `chart/p2`.

### P2-A · selection capture and the RI question (C28) · `lab/selection/**`, `e2e/chart-lab-selection.spec.ts`

- **Model** (`selection.ts`):
  - `buildSelection(port, {fromMs, toMs, priceLow?, priceHigh?, note?}, nowMs)`. The cut is `clockCutoffMs = replayHead ?? now`. It refuses: `toMs > cutoff`, `from ≥ to`, an empty timeframe ("this resolution has no laboratory timeframe"), and a price band given only one side.
  - `selectionDigest`: SHA-256 (WebCrypto) over `chart-selection/1|SYMBOL|TF|fromMs|toMs|round(priceLow·1e8)|round(priceHigh·1e8)|cutoffMs|sortedStrategyIds`. The value is lower-case hex, first 16 characters. Empty fields are `''`. The same rule is in the E7 brief.
  - `selectionLine(sel)` and `parseSelectionLine(text)`: strict, and the digest is re-verified.
- **Capture UI** (`app-chart-lab-selection`):
  - "Use visible range", or "Pick start / end" via `port.pickPoint('time')`. Optional price band via `pickPoint('price')`. Note.
  - Shows symbol, timeframe, the window in UTC, the cut, and isolated strategies.
  - Draws a band primitive on the price series (`selection-primitive.ts`). Sets `ChartLabState.selection`.
- **Question** (`selection-question.ts` with its component part):
  - "Record as a research question" (`intel.review`). A form with title (prefilled from the selection), decision, competing explanations and an optional stop rule.
  - The decision gets the selection line appended. `identityKeys` gets `chart-selection:{digest}` and `symbol:{SYMBOL}`.
  - Confirm, then `POST research-intelligence/questions`. Store the id in `ChartLabState.questionId`.
  - Offers "Use an existing question" (`questions/list?search=`).
- **Read-only reopen**:
  - `?labQuestion=<id>` on `/chart-analysis`, read with `ActivatedRoute` in the component. Then `GET questions/{id}`, and `chartSelection` if served (E7), else the verified line.
  - Then `port.goTo`, the band, and `selectionReadOnly = true`. A **veil primitive** (`cut-veil-primitive.ts`) covers every bar after `clockCutoffMs`, opaque and labelled "After this selection's clock: hidden".
  - Unverifiable text reads "This question carries no chart selection".
- **Exits**:
  - A-1: digest and line round-trip, refusals worded (vitest).
  - A-2: capture by range and by pick, band drawn (vitest with a fake port).
  - A-3: question POST body exact; `-11`, `-403`, `-202-approval` and missing `intel.review` each worded.
  - A-4: reopen renders read-only with the veil; a tampered line is refused.
  - A-5: e2e captures, records (mocked POST is the only write) and reopens.

### P2-B · laboratory client and actions (C29 own half, C30, C32) · `lab/client/**`, new `research-studio/laboratory/services/lab-commands.service.ts` (+ spec), `e2e/chart-lab-actions.spec.ts`

- **`lab-commands.service.ts`** (shared with the Studio): `openInvestigation(cmd)` and `attribute(cmd)`. Silent. Mapped through the existing `lab-wire.ts` (`attributionOf`).
- **`lab/client/chart-lab-client.ts`** (injectable, provided in the component):
  - Capability states per action (`LabCapabilityState`): permission, then a probe of `GET alpha-lab/investigations?itemCountPerPage=1` (404 means not on the engine; 503 means switched off).
  - Calls: `questions/list`, `mandates/list?status=Active`, `designs/list?status=Frozen` (E10 browser filter), `investigations?questionId=`, `investigations/{id}`, `trials`, and `freshness` (trial counts for the selection's window: `maxEffectiveTrialCount` and buckets).
  - The `alphaLabActivity` tickle through `RealtimeService`.
- **Component `app-chart-lab-client` (Laboratory tab)**:
  - **Trials already spent on this window**, from freshness: the engine's numbers with the family, "lower bound" when flagged.
  - **Explain this window** (attribute):
    - Subject = an isolated strategy (picker over `port.isolatedStrategyIds()`) or none, which reads "isolate a strategy first".
    - Under the chosen investigation when one is set. Window = the selection.
    - Confirm names the 2ⁿ recorded replays and the family. Busy, no retry.
    - On success, set `attributionId` and move to Results. Refusal codes (`subject.live-strategy`, `not-development`, `no-data`, …) are shown verbatim.
  - **Open an investigation**: question (from P2-A's state, or a picker), active mandate with remaining budget, frozen design record of that question, subject, window = the selection, `requestKey = chart:{digest}:{subjectKind}:{subjectId}`. Confirm, then POST. Queued, Refused with the duplicate reason, and `existing` are each worded.
  - **This question's investigations**: list with status, outcome, trial count, budget state and closest prior. Select one to set `investigationId`. Cancel (`lab.investigate`, reason + confirm, `expectedVersion`).
  - **Find similar**: disabled with "Not available yet: waits for the laboratory's scanner (AL-2)".
  - A link "Open in the laboratory" goes to `/research-studio/lab/investigations/:id`.
- **Exits**:
  - B-1: POST bodies exact for open and attribute.
  - B-2: every capability state worded (vitest).
  - B-3: the tickle re-reads only the record it names; redeliveries are dropped.
  - B-4: trial counts are the engine's (no client sum).
  - B-5: "Find similar" is never enabled.
  - B-6: e2e opens and attributes with mocked POSTs being the only writes.

### P2-C · results on the chart (C31 without matches, C34) · `lab/results/**`, `e2e/chart-lab-results.spec.ts`

- **Component `app-chart-lab-results` (Results tab)**, reading `ChartLabState.attributionId` and `investigationId`:
  - The attribution's summary: stage, rule, idealised vs realistic value, shares as sent, residual, efficiency error, trial count. `hiddenSections` read "hidden: needs smx.read / portfolio.read / sd.read".
  - The trace-basis sentence.
- **On the chart** (`first-loss-primitive.ts`, `trial-windows-primitive.ts`):
  - The attribution window band, and the first-loss mark at `firstFillDivergenceUtc` with `responsibleStep` and `firstDivergenceLabel`.
  - `chain[]` times as small ticks when present.
  - The investigation's trials as faint window bands with the trial count. Only those with `symbol` equal to the chart's are drawn; the rest are listed with "Go to".
  - Respect the replay cut: no mark after the head.
- **Return to viewport**: every record (attribution, trial, the selection) has "Show on chart", which calls `port.goTo` with its own symbol, timeframe and window (E9 answer).
- **Finding links**: the investigation's `findingId` goes to `/research-studio/intelligence/findings/:id`, and `stopRecordId` and the closest prior are linked. A null with `findingState` is worded.
- **Matches and cases**: "Not available yet: waits for the laboratory's scanner (AL-2)".
- **Redacted snapshot**:
  - `port.snapshotCanvas(title)`, then a PNG with a caption footer: symbol, timeframe, window, the investigation and attribution ids, UTC time.
  - No account id, login, balance, P&L or position size in the caption. The snapshot is downloaded locally only; nothing is uploaded.
- **Exits**:
  - C-1: the mark sits at the engine's time (vitest on the primitive's model).
  - C-2: nothing after the replay head.
  - C-3: `goTo` targets from records exact.
  - C-4: hidden sections worded.
  - C-5: the snapshot caption carries no account fields (spec).
  - C-6: e2e shows a mocked attribution's first-loss mark and returns to its viewport.

### P2-D · intelligence overlays (C33) · `lab/overlays/**`, `e2e/chart-lab-overlays.spec.ts`

- **Component `app-chart-lab-overlays` (Overlays tab)**: three opt-in toggles, all off by default, kept per layout through `appStorage` key `tradingChart.labOverlays.v1`.
  - **Freshness**: `GET research-intelligence/freshness?symbol&timeframe&from&to` over the visible range, re-read on range settle (debounced 400 ms, previous aborted). A bottom strip per bucket month: Untouched, Development used (n trials) or Spent, plus the confirmation-spent mark. The legend uses the engine's words.
  - **Exposure**: `GET exposure/list?symbol&timeframe&from&to` (≤ 200 rows, "capped" chip when there are more). Window bands with producer kind and trial count.
  - **Laboratory trials**: the same read with `producerKind=LaboratoryTrial`.
- `researchFreshnessChanged` and `researchIntelligenceActivity` tickles trigger a re-read.
- Information cut: in replay, rows with `recordedAtUtc` after the head are dropped and bands are clipped to the head.
- **Hidden ≠ empty**: "needs intel.read", "not on this engine", "switched off", "none in view" (only after a successful empty read) and a failed refresh that keeps the rows and says so are all distinct.
- **Exits**:
  - D-1: each overlay off by default; the toggles persist.
  - D-2: states worded (vitest).
  - D-3: bands are the engine's windows, clipped at the cut.
  - D-4: reads debounced and aborted.
  - D-5: e2e toggles all three with mocked reads and zero writes.

## 5. E2E and the gate

- **Specs.** One per track, `e2e/chart-lab-<selection|actions|results|overlays>.spec.ts`. Titles start `chart-lab`. Each uses `openLabChart` and also asserts:
  - with `flag: false` there is no toggle and no lab or RI request;
  - `writesOf(nonGets)` equals exactly the mocked writes it made.
- **Gate** (lead, on `chart/p2` after all merges):
  1. `npx tsc -p tsconfig.app.json --noEmit` and `tsconfig.spec.json`.
  2. `ng build --configuration production` with **0 warnings**.
  3. The full vitest run.
  4. The guarded chart e2e (`playwright.chart.config.ts`: the four lab specs plus order-safety, a11y and the existing chart specs).
  5. The visual check (`scripts/visual-linux.sh --chart`).
- All heavy jobs go through `/tmp/lascodia-heavy.sh` with `LASCODIA_RELEASE=1`.
- **Rollout.** The flag stays off. Main switches `chart-lab` on after the gate, per the owner's 2026-12-26 order (release and enable completed features). Nothing in P2 changes live-trading behaviour.

## 6. Engine briefs

### 6.1 E7 (with E9): a chart selection on an RI question

- **Domain.** `ResearchQuestion.ChartSelectionJson` (text, nullable, ≤ 4 KB). Expand-only migration after the current head.
- **Command.** `CreateResearchQuestionCommand.ChartSelection` (`ChartSelectionDto`, optional):
  - fields: `schema = "chart-selection/1"`, `symbol` (≤ 32, upper case), `timeframe` (M1, M5, M15, H1, H4, D1), `fromUtc`, `toUtc`, `priceLow?` / `priceHigh?` (both or neither, low < high), `clockCutoffUtc`, `strategyIds` (≤ 20, each visible to the caller under `strategies.read`, else `-14`), `note?` (≤ 1000), `digest`;
  - validator: `fromUtc < toUtc ≤ clockCutoffUtc ≤ now + 1 min`, window ≤ `AlphaLabApi.MaxWindowDays`;
  - the engine recomputes the digest and refuses `-11 selection.digest-mismatch` when it differs. The rule is `sha256_hex("chart-selection/1|SYMBOL|TF|fromMs|toMs|round(priceLow*1e8)|round(priceHigh*1e8)|cutoffMs|sortedStrategyIdsCommaJoined")[0..16]`, with empty fields `''` and ms as Unix epoch milliseconds;
  - it adds the identity key `chart-selection:{digest}`. FR-AL11's answer-key guard applies: no field beyond these.
- **Reads.**
  - `ResearchQuestionDto.ChartSelection` (null when none).
  - `ResearchQuestionSummaryDto.HasChartSelection`.
  - `GET questions/list?selectionDigest=`.
  - Same visibility as the question: sealed or private reads `-14`.
  - The agent tool gateway may read it but never write it.
- **E9.** Nothing more: investigations already carry `questionId`, and lab records carry symbol, timeframe and window.
- **Tests.**
  - Validator cases.
  - Digest parity with a fixed vector: `chart-selection/1|EURUSD|H1|1764000000000|1764086400000|||1764090000000|1208`. Compute and pin it in both repos.
  - Visibility.
  - Contract test.
- **Console fallback until live.** The strict decision line. The console feature-detects `chartSelection` on the GET.

### 6.2 E10: `designs/list?questionId=`

Add `long? QuestionId` to `GetResearchDesignsQuery`, filtered server-side under the existing visibility. Add totals. Contract test.

### 6.3 E11 (non-blocking): attribution idempotency and long runs

- Add `requestKey` to `AttributeAlphaLabCommand`. The same key returns the stored attribution with `existing: true` and records nothing.
- Optionally answer `Running` with the id at once when the estimate is over 60 s, and complete through `lab.attribution.completed`.
- Add `GET alpha-lab/attributions?investigationId=&subjectKind=&subjectId=` (lab.read, paged).

## 7. Decision log (P2)

| Date | Decision | By |
|---|---|---|
| 2026-12-26 | §8 gate relaxed; P2-A–D start on AL-1; AL-2 items say "not available yet" | main (delegated) |
| 2026-12-26 | Selection kept in the question's text with a verified digest until E7; feature-detected switch to the structured field | P2 lead |
| 2026-12-26 | main: engine agent builds E7, E10, E11 (requestKey + attributions list, not async) on `feat/chart-lab-routes`; settled DTOs to follow and replace §6 shapes; rules 10–12 added | main |
| 2026-12-26 | E9 answered from record fields; no new engine route | P2 lead |
| 2026-12-26 | Reopen hides bars after the selection's clock with an opaque veil (no replay start from the lab) | P2 lead |
