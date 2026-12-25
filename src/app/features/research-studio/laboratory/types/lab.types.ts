/**
 * Alpha Research Laboratory DTOs (engine plan docs/strategy-discovery/alpha-research-laboratory-implementation-plan.md
 * §4 entities, §5.9 routes, §5.3 attribution records; workstream LW-F serves them from `AlphaLabController`).
 *
 * PROVISIONAL CONTRACT. LW-F's API (`Laboratory/Api/**`) did not exist when these were written (engine branch
 * `lab/p1-api-persistence` at dfefcbc70 had no DTOs), so the `*Wire` shapes mirror the plan's entity fields in camelCase
 * with enum NAMES as strings (the RI / SD convention), and the stored JSON columns (`*Json`) are accepted either as an
 * object or as a JSON string, in either the writer's PascalCase or camelCase. Pages never read a wire shape: every DTO is
 * mapped to a view type in `model/lab-wire.ts` (the one place to change when LW-F's DTOs land). Every field LW-F might
 * omit is optional and reads "not sent" / "not recorded", never 0.
 */

export type UtcString = string;

// ── enums (names as strings; appended values must never break a page: unknown names are shown verbatim) ──

/** `LabInvestigation.Kind` (phase 1). */
export const LAB_INVESTIGATION_KINDS = [
  'FailureAttribution',
  'Calibration',
  'SyntheticRecovery',
] as const;
export type LabInvestigationKind = (typeof LAB_INVESTIGATION_KINDS)[number] | (string & {});

/** `LabInvestigation.Status`. */
export const LAB_INVESTIGATION_STATUSES = [
  'Queued',
  'Running',
  'Completed',
  'Interrupted',
  'Cancelled',
  'Refused',
] as const;
export type LabInvestigationStatus = (typeof LAB_INVESTIGATION_STATUSES)[number] | (string & {});

/** `LabOutcome` (plan §4: NoUsefulEffect = 0, Unresolved = 1, PredictiveButUneconomic = 2, WorthStrategyExperiment = 3). */
export const LAB_OUTCOMES = [
  'NoUsefulEffect',
  'Unresolved',
  'PredictiveButUneconomic',
  'WorthStrategyExperiment',
] as const;
export type LabOutcome = (typeof LAB_OUTCOMES)[number];

/** `LabTrialKind` (phase 1). */
export type LabTrialKind =
  'AttributionCoalition' | 'CalibrationEvaluation' | 'SyntheticRun' | (string & {});

/** `LabLossStage` (K1's five categories + None). */
export type LabLossStage =
  | 'None'
  | 'Expressibility'
  | 'CostSurvival'
  | 'Validation'
  | 'SearchProposal'
  | 'CampaignLoss'
  | (string & {});

/** A stored JSON column: an object as served, or the JSON text itself. */
export type JsonColumn = unknown;

// ── settings (`GET/PUT alpha-lab/settings`, lab.read / lab.admin) ──

/** The organisation's laboratory switches (plan §5.8 `AlphaLabOptions`). */
export const LAB_SWITCHES = [
  'enabled',
  'attributionEnabled',
  'syntheticLabEnabled',
  'calibrationEnabled',
  'investigationsEnabled',
  'autoAttributeOnNoSurvivor',
] as const;
export type LabSwitch = (typeof LAB_SWITCHES)[number];

/**
 * `GET settings`: the organisation's own layered values (top-level booleans, what `PUT settings` changes), the platform
 * option per switch and the EFFECTIVE value (platform master AND platform capability AND organisation master AND
 * organisation capability AND not paused) — the SD settings shape, assumed for the laboratory.
 */
export interface LabSettingsWire extends Partial<Record<LabSwitch, boolean>> {
  tenantId?: number;
  /** LW-F `AlphaLabSettingsDto.Paused` (also served as `organisationPaused`). */
  paused?: boolean;
  /** The organisation's laboratory pause (incident switch, §10). */
  organisationPaused?: boolean;
  /** `AlphaLabOptions:Enabled` on the platform. */
  platformEnabled?: boolean;
  /** `AlphaLabWorkerOptions:Enabled`. */
  workerEnabled?: boolean;
  effective?: Partial<Record<LabSwitch, boolean>>;
  platform?: Partial<Record<LabSwitch, boolean>>;
  maxActiveInvestigationsPerOrganisation?: number;
  /** Concurrency token of the organisation's settings row, when sent. */
  version?: number;
}

/** `PUT settings` body: only the switches to change (a missing one is left as it is) and the audit reason. */
export type UpdateLabSettings = Partial<Record<LabSwitch | 'paused', boolean>> & {
  reason: string;
  expectedVersion?: number;
};

// ── investigations ──

/** A related record the engine may withhold from the caller (`linked | withheld | none`, the RI link-state words). */
export type LabLinkState = 'linked' | 'withheld' | 'none';

export interface LabInvestigationSummaryWire {
  /** LW-F serves `id`; `investigationId` is accepted too. */
  id?: number;
  investigationId?: number;
  questionId?: number | null;
  questionTitle?: string | null;
  kind: string;
  subjectKind?: string | null;
  subjectId?: number | null;
  trigger?: string | null;
  status: string;
  /** Why it is Interrupted / Refused (LW-F `StatusReason`). */
  statusReason?: string | null;
  outcome?: string | null;
  outcomeReason?: string | null;
  trialCount?: number | null;
  computeSeconds?: number | null;
  llmTokens?: number | null;
  elapsedSeconds?: number | null;
  mandateId?: number | null;
  /** The mandate's remaining budget at read time (§5.12 "remaining budget"); withheld when the caller cannot see it. */
  remainingTrials?: number | null;
  remainingComputeSeconds?: number | null;
  /** LW-F: Available | Exhausted | MandateInactive | Unknown. */
  budgetState?: string | null;
  /** The closest prior result the freshness check found (§5.12, §5.7). */
  closestPriorFindingId?: number | null;
  closestPriorSummary?: string | null;
  /** LW-F: None (no check stored) | Fresh | Duplicate. */
  closestPriorState?: string | null;
  createdAtUtc?: UtcString | null;
  updatedAtUtc?: UtcString | null;
}

export interface LabInvestigationWire extends LabInvestigationSummaryWire {
  designRecordId?: number | null;
  /** `CounterEvidenceJson`: the strongest evidence against the outcome. */
  counterEvidenceJson?: JsonColumn;
  counterEvidence?: JsonColumn;
  /** `DuplicateCheckJson`: RI-10's duplicate-stop precheck (§5.7). */
  duplicateCheckJson?: JsonColumn;
  duplicateCheck?: JsonColumn;
  /** The facts `LabOutcomeRules.Classify` decided on (§5.4), when sent. */
  outcomeFactsJson?: JsonColumn;
  outcomeFacts?: JsonColumn;
  /** The reopening condition: an `ri-reopen/1` trigger or a `lab-recommendation/1` document (no single text field). */
  reopenCondition?: unknown;
  /** LW-F: Linked | None. */
  stopRecordId?: number | null;
  stopRecordState?: string | null;
  findingId?: number | null;
  findingState?: string | null;
  attributionIds?: number[] | null;
  calibrationRunIds?: number[] | null;
  createdByActor?: string | null;
  version?: number | null;
}

// ── trials (`GET investigations/{id}/trials`) ──

export interface LabTrialWire {
  trialId?: number | null;
  id?: number | null;
  investigationId?: number | null;
  kind: string;
  market?: string | null;
  subjectKey?: string | null;
  familyKey?: string | null;
  symbol?: string | null;
  timeframe?: string | null;
  fromUtc?: UtcString | null;
  toUtc?: UtcString | null;
  outcomeFamily?: string | null;
  purpose?: string | null;
  variantJson?: JsonColumn;
  variant?: JsonColumn;
  resultDigest?: string | null;
  /** A failed evaluation is still a trial (outcomes may have been visible, plan §5.1 rule 1). */
  failure?: string | null;
  computeSeconds?: number | null;
  exposureProducerKey?: string | null;
  strategyTrialId?: number | null;
  recordedAtUtc?: UtcString | null;
  /** The exposure ledger's state of the trial's intent: `Captured` / `AwaitingBackfill` (capture off). */
  ledgerState?: string | null;
}

// ── attributions (`GET attributions/{id}`, `GET attributions/{id}/coalitions`) ──

export interface LabAttributionWire {
  attributionId?: number;
  id?: number;
  investigationId?: number | null;
  status?: string | null;
  designId?: number | null;
  sourceHash?: string | null;
  attemptId?: number | null;
  strategyId?: number | null;
  windowFromUtc?: UtcString | null;
  windowToUtc?: UtcString | null;
  interventionSetVersion?: string | null;
  /** `LabInterventionsRecord`. */
  interventionsJson?: JsonColumn;
  interventions?: JsonColumn;
  groupingJson?: JsonColumn;
  /** LW-F serves `grouping`. */
  grouping?: JsonColumn;
  opportunityCount?: number | null;
  referenceRisk?: number | string | null;
  idealisedValue?: number | string | null;
  realisticValue?: number | string | null;
  /** `LabSharesRecord`. */
  sharesJson?: JsonColumn;
  shares?: JsonColumn;
  interactionResidual?: number | string | null;
  efficiencyError?: number | string | null;
  /** `LabFirstLoss`. */
  firstLossJson?: JsonColumn;
  firstLoss?: JsonColumn;
  /** `LabAttributionLinks`. */
  linksJson?: JsonColumn;
  links?: JsonColumn;
  /** Composed sections the caller may not see (filtered at read time, §5.9) — served as hidden, never as empty. */
  hiddenSections?: string[] | null;
  lossStage?: string | null;
  knownRuleMatch?: boolean | null;
  refusalJson?: JsonColumn;
  refusal?: JsonColumn;
}

/** `LabCoalitionRecord` (LW-B): one of the 2ⁿ coalition replays. */
export interface LabCoalitionWire {
  mask: number;
  present: string[];
  designId?: number | null;
  value: number | string | null;
  trades?: number | null;
  trialId?: number | null;
  replayed?: boolean | null;
}

// ── synthetic sets (`GET synthetic-sets`, `GET synthetic-sets/{id}`) ──

export interface LabSyntheticSetWire {
  syntheticSetId?: number;
  id?: number;
  /** Null for a platform (House) set (Hybrid ownership). */
  tenantId?: number | null;
  /** LW-F: a platform (House) set. */
  platform?: boolean | null;
  caseCount?: number | null;
  name: string;
  generatorVersion?: string | null;
  specsJson?: JsonColumn;
  specs?: JsonColumn;
  specDigestsJson?: JsonColumn;
  specDigests?: JsonColumn;
  answerKeyDigest?: string | null;
  seedNamespace?: string | null;
  purpose?: string | null;
  frozenAtUtc?: UtcString | null;
}

// ── calibrations (`GET calibrations/{id}`) ──

export interface LabCalibrationRunWire {
  calibrationRunId?: number;
  id?: number;
  investigationId?: number | null;
  protocolVersion?: string | null;
  syntheticSetId?: number | null;
  gridJson?: JsonColumn;
  /** LW-F serves `grid` (`{ schema: lab-calibration-grid/1, grid }`). */
  grid?: JsonColumn;
  /** `CalibrationCurveDocument` (`lab-calibration/1`, LW-D). */
  curveJson?: JsonColumn;
  curve?: JsonColumn;
  status?: string | null;
  completedAtUtc?: UtcString | null;
  /** Raw evidence (`docs/strategy-discovery/evidence/lab/…`): a list, or LW-F's JSON document. */
  evidenceLinks?: unknown;
  syntheticSetName?: string | null;
  statusReason?: string | null;
  evaluationCount?: number | null;
  trialCount?: number | null;
  version?: number | null;
}

// ═══ view types (what pages read) ═══

export interface LabSettings {
  tenantId: number | null;
  organisation: Record<LabSwitch, boolean | null>;
  platform: Record<LabSwitch, boolean | null>;
  effective: Record<LabSwitch, boolean | null>;
  paused: boolean;
  platformEnabled: boolean | null;
  workerEnabled: boolean | null;
  maxActiveInvestigations: number | null;

  version: number | null;
}

export interface LabRef {
  id: number | null;
  state: LabLinkState;
}

export interface LabInvestigationSummary {
  investigationId: number;
  questionId: number | null;
  questionTitle: string | null;
  kind: string;
  subjectKind: string | null;
  subjectId: number | null;
  trigger: string | null;
  status: string;
  statusReason: string | null;
  outcome: LabOutcome | null;
  /** An outcome name this console does not know (shown verbatim). */
  outcomeRaw: string | null;
  outcomeReason: string | null;
  trialCount: number | null;
  computeSeconds: number | null;
  llmTokens: number | null;
  elapsedSeconds: number | null;
  mandateId: number | null;
  remainingTrials: number | null;
  remainingComputeSeconds: number | null;
  /** The mandate's budget: Available | Exhausted | MandateInactive | Unknown (as the engine says), or not sent. */
  budgetState: 'Available' | 'Exhausted' | 'MandateInactive' | 'Unknown' | null;
  closestPrior: {
    findingId: number | null;
    summary: string | null;
    /** The fresh-question check: None (no check stored) | Fresh | Duplicate, or not sent. */
    state: 'None' | 'Fresh' | 'Duplicate' | null;
  };
  createdAtUtc: UtcString | null;
  updatedAtUtc: UtcString | null;
}

export interface LabInterval {
  estimate: number | null;
  low: number | null;
  high: number | null;
}

/** `lab-outcome/1`: `{ facts, rule, rules, scope }` — every fact the classifier read. */
export interface LabOutcomeFacts {
  minimumUsefulGain: number | null;
  unit: string;
  idealised: LabInterval | null;
  realistic: LabInterval | null;
  independentEpisodes: number | null;
  minimumEpisodes: number | null;
  /** An operational cause (None when there was none). */
  operational: string | null;
  operationalDetail: string | null;
  largestCostStep: string | null;
  largestCostShare: number | null;
  lossStage: string | null;
  missing: string[];
  /** The §5.4 row that applied. */
  rule: string | null;
  /** The rule set's version (`lab-outcome-rules/1`). */
  rules: string | null;
}

/** `lab-counter-evidence/1`: `{ claim, against, details }`. */
export interface LabCounterEvidence {
  claim: string | null;
  against: string | null;
  details: string[];
}

/** `lab-duplicate-check/1`: `{ fresh, duplicateOf, reason, considered, rules }`. */
export interface LabDuplicateCheck {
  fresh: boolean | null;
  duplicateOf: string | null;
  reason: string | null;
  considered: {
    key: string;
    source: string | null;
    duplicate: boolean | null;
    verdict: string | null;
  }[];
}

/** A stored JSON document shown as labelled facts (the reopen trigger has no single text field). */
export interface LabDocFacts {
  schema: string | null;
  facts: [string, string][];
}

export interface LabInvestigation extends LabInvestigationSummary {
  designRecordId: number | null;
  counterEvidence: LabCounterEvidence | null;
  duplicateCheck: LabDuplicateCheck | null;
  outcomeFacts: LabOutcomeFacts | null;
  /** The reopening condition (`ri-reopen/1` trigger or `lab-recommendation/1`) as labelled facts. */
  reopen: LabDocFacts | null;
  stop: LabRef;
  finding: LabRef;
  attributionIds: number[];
  calibrationRunIds: number[];
  createdByActor: string | null;
  version: number | null;
}

export interface LabTrial {
  trialId: number | null;
  investigationId: number | null;
  kind: string;
  market: string | null;
  subjectKey: string | null;
  familyKey: string | null;
  symbol: string | null;
  timeframe: string | null;
  fromUtc: UtcString | null;
  toUtc: UtcString | null;
  outcomeFamily: string | null;
  purpose: string | null;
  variant: string | null;
  resultDigest: string | null;
  computeSeconds: number | null;
  exposureProducerKey: string | null;
  strategyTrialId: number | null;
  recordedAtUtc: UtcString | null;
  failure: string | null;
  ledgerState: string | null;
}

export interface LabPlayer {
  id: string;
  group: string | null;
  idealised: string | null;
  realistic: string | null;
  implementedThrough: string | null;
}

export interface LabMissingPlayer {
  id: string;
  heldAt: string | null;
  reason: string | null;
}

export interface LabShare {
  player: string;
  value: number | null;
  minMarginal: number | null;
  maxMarginal: number | null;
  singleStep: number | null;
}

export interface LabChainStep {
  label: string;
  atUtc: UtcString | null;
  detail: string | null;
}

export interface LabFirstLoss {
  stage: LabLossStage;
  rule: string | null;
  responsibleStep: string | null;
  firstFillDivergenceUtc: UtcString | null;
  fillDivergenceCause: string | null;
  opportunityId: string | null;
  firstDivergenceLabel: string | null;
  chain: LabChainStep[];
  residual: number | null;
  residualExplained: boolean | null;
  unmatchedLabels: string[];
  trace: string | null;
}

/** A composed section: visible with its value, hidden from the caller (never shown as empty), or genuinely none. */
export type LabSection<T> =
  { state: 'visible'; value: T } | { state: 'hidden' } | { state: 'none' };

export interface LabChainLinks {
  chains: number | null;
  chainIds: number[];
  meanSpreadCost: number | null;
  meanDelayCost: number | null;
  meanSlippageCost: number | null;
  meanCommissionCost: number | null;
  asOfUtc: UtcString | null;
}

export interface LabCrossInvestigation {
  investigationId: number | null;
  cause: string | null;
  summary: string | null;
  knownAtUtc: UtcString | null;
}

export interface LabLinks {
  executionChains: LabSection<LabChainLinks>;
  portfolioDivergence: LabSection<number[]>;
  crossInvestigation: LabSection<LabCrossInvestigation>;
  sdComparison: LabSection<string>;
  handoff: LabSection<number>;
}

export interface LabAttribution {
  attributionId: number;
  investigationId: number | null;
  status: string | null;
  designId: number | null;
  sourceHash: string | null;
  attemptId: number | null;
  strategyId: number | null;
  windowFromUtc: UtcString | null;
  windowToUtc: UtcString | null;
  interventionSetVersion: string | null;
  players: LabPlayer[];
  missing: LabMissingPlayer[];
  entryDelayBars: number | null;
  grouped: boolean;
  opportunityCount: number | null;
  referenceRisk: number | null;
  idealisedValue: number | null;
  realisticValue: number | null;
  method: string | null;
  shares: LabShare[];
  total: number | null;
  interactionResidual: number | null;
  efficiencyError: number | null;
  efficiencyTolerance: number | null;
  withinTolerance: boolean | null;
  firstLoss: LabFirstLoss | null;
  links: LabLinks;
  knownRuleMatch: boolean | null;
  refusal: { code: string | null; reason: string } | null;
}

export interface LabCoalition {
  mask: number;
  present: string[];
  designId: number | null;
  value: number | null;
  trades: number | null;
  trialId: number | null;
  replayed: boolean | null;
}

export interface LabSyntheticSet {
  syntheticSetId: number;
  name: string;
  platform: boolean;
  /** Markets in the set (the list sends a count, the detail its specs). */
  caseCount: number | null;
  generatorVersion: string | null;
  /** `lab-synthetic-set/1` cases: each market's PUBLIC fields (any answer-like field is dropped by the console too) and its series digest. */
  specs: {
    index: number;
    caseId: string | null;
    fields: [string, string][];
    digest: string | null;
  }[];
  answerKeyDigest: string | null;
  seedNamespace: string | null;
  purpose: string | null;
  frozenAtUtc: UtcString | null;
}

export interface LabRate {
  positive: number | null;
  n: number | null;
  rate: number | null;
  low: number | null;
  high: number | null;
}

export interface LabCurveCell {
  cell: string;
  strengthPips: number | null;
  episodes: number | null;
  variants: number | null;
  recovered: LabRate;
}

export interface LabCurveNull {
  point: string;
  episodes: number | null;
  variants: number | null;
  admitted: LabRate;
  withinBar: boolean | null;
}

export interface LabProtocolCurve {
  protocol: string;
  cells: LabCurveCell[];
  nulls: LabCurveNull[];
  cellsProduced: number | null;
  worstNullAdmission: number | null;
  minNullsPerPoint: number | null;
  nullPointsWithinBar: number | null;
}

export interface LabCalibrationRun {
  calibrationRunId: number;
  investigationId: number | null;
  protocolVersion: string | null;
  syntheticSetId: number | null;
  status: string | null;
  statusReason: string | null;
  completedAtUtc: UtcString | null;
  schema: string | null;
  setName: string | null;
  source: string | null;
  /** The false-admission bar the engine judged against; null = not sent (never guessed). */
  nullAdmissionBar: number | null;
  significanceBar: number | null;
  strengths: number[];
  episodes: number[];
  variants: number[];
  protocols: LabProtocolCurve[];
  evaluations: number | null;
  trialsRecorded: number | null;
  caseRefusals: string[];
  outcomesDigest: string | null;
  evidenceLinks: string[];
}
