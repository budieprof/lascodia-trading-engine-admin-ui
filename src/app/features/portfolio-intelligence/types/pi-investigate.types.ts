import type { LinkState } from '../model/pi-availability';

/**
 * Portfolio Intelligence PI-4 "Investigate" DTOs — the EXACT engine shapes (engine `feat/pi4` 2be6cf64b:
 * `Commissioning/PortfolioCommissionApi.cs`, `Commissioning/CommissionPlanning.cs`, `Commissioning/PortfolioCommissionReturn.cs`,
 * `Commissioning/ResearchStoppingSeam.cs`, `Benchmark/PortfolioBenchmarkV3.cs`, `Benchmark/PortfolioRealModelBenchmark.cs`).
 * camelCase with enum NAMES. The commission's `JsonElement` members were written with `ReplayJson.Options` (camelCase,
 * nulls omitted) — `model/pi-investigate.ts` reads them defensively; an unreadable payload is unavailable, never guessed.
 */

export type PortfolioObservationKind =
  | 'ContributionFell'
  | 'DrawdownImprovedAfterAdmission'
  | 'DeteriorateTogether'
  | 'LittleCapital'
  | 'AllocationKeepsChanging'
  | 'SharedExposureConcentration'
  | 'InsufficientEvidence';

export type PortfolioCommissionStatus =
  | 'Commissioned'
  | 'Returning'
  | 'AnsweredFromMemory'
  | 'RefusedDuplicate'
  | 'RefusedLoop'
  | 'Settled'
  | 'Stopped'
  | 'Declined';

export type PortfolioCommissionConclusion =
  'None' | 'Supported' | 'Rejected' | 'Unresolved' | 'Operational' | 'PriorEvidence';

/** `CommissionAction` (the decision of one `POST commissions`). */
export type CommissionAction =
  | 'Replay'
  | 'AnswerFromMemory'
  | 'RefuseDuplicate'
  | 'RefuseLoop'
  | 'Commission'
  | 'CommissionReopen';

export type PortfolioProposalStatus = 'AwaitingCritique' | 'Cleared' | 'Held' | 'Lapsed';

export const COMMISSION_STATUSES: readonly PortfolioCommissionStatus[] = [
  'Commissioned',
  'Returning',
  'AnsweredFromMemory',
  'RefusedDuplicate',
  'RefusedLoop',
  'Settled',
  'Stopped',
  'Declined',
];

export const PROPOSAL_STATUSES: readonly PortfolioProposalStatus[] = [
  'AwaitingCritique',
  'Cleared',
  'Held',
  'Lapsed',
];

/** `GET observations` row. */
export interface PortfolioObservationDto {
  kind: PortfolioObservationKind | string;
  scope: string;
  tradingAccountId: number | null;
  portfolioBacktestRunId: number | null;
  subjectStrategyIds: number[];
  summary: string;
  numbers: Record<string, number>;
  evidenceVolume: number;
  evidenceRefs: string[];
  rivals: string[];
  firstCheck: string;
  supported: string | null;
  blocksReallocation: boolean;
  fingerprint: string;
  classKey: string;
  commissionId: number | null;
  commissionStatus: PortfolioCommissionStatus | string | null;
  /** `linked` | `withheld` (a commission on research hidden from you exists; the id is null on purpose) | `none` (engine 5381633de). */
  commissionLink?: LinkState | string;
  /**
   * The unit of EVERY key of `numbers` (contract §5): `accountCurrency`, `accountCurrencyPerTrade`, `R`, `share` (0..1),
   * `fractionChange` (−0.1 = −10 %), `percent` (already ×100), `opportunities`, `decisions`, `strategies`, `days`,
   * `episodes`, `events`, `groups`, `turnover`, `flag` (1/0), `unspecified`. Absent from an older engine.
   */
  numberUnits?: Record<string, ObservationNumberUnit | string> | null;
  /** Only for keys with a sentinel (e.g. `controlDrawdownPct`: −1 = no control available). */
  numberNotes?: Record<string, string> | null;
  /** The scope's account currency; null for a backtest scope without one. */
  currency?: string | null;
  /** The engine clock (observations are computed on read) — the page's as-of. */
  computedAtUtc?: string | null;
}

export type ObservationNumberUnit =
  | 'accountCurrency'
  | 'accountCurrencyPerTrade'
  | 'R'
  | 'share'
  | 'fractionChange'
  | 'percent'
  | 'opportunities'
  | 'decisions'
  | 'strategies'
  | 'days'
  | 'episodes'
  | 'events'
  | 'groups'
  | 'turnover'
  | 'flag'
  | 'unspecified';

export interface ObservationQuery {
  tradingAccountId?: number | null;
  portfolioBacktestRunId?: number | null;
}

export interface CommissionRequest {
  tradingAccountId?: number | null;
  portfolioBacktestRunId?: number | null;
  observationFingerprint: string;
}

/**
 * `CommissionAnswer` — the answer of `POST commissions` (engine 07fa1ebfb). When the commission is hidden from the
 * reader, its id, status and links are null and `commissionLink` is `withheld`; action and reason are still sent.
 */
export interface CommissionOutcome {
  commissionId: number | null;
  /** Not sent by engines before U131. */
  commissionLink?: LinkState | string;
  action: CommissionAction | string;
  status: PortfolioCommissionStatus | string | null;
  reason: string;
  created: boolean;
  investigationId: number | null;
  researchQuestionId: number | null;
  findingId: number | null;
}

/** `PortfolioCommissionDto` (detail carries every payload; list rows only `subjectStrategyIds` and `returnVerdict`). */
export interface PortfolioCommissionDto {
  id: number;
  tradingAccountId: number | null;
  portfolioBacktestRunId: number | null;
  observationKind: PortfolioObservationKind | string;
  observationFingerprint: string;
  observationClassKey: string;
  evidenceVolume: number;
  question: string;
  status: PortfolioCommissionStatus | string;
  conclusion: PortfolioCommissionConclusion | string;
  statusReason: string | null;
  researchQuestionId: number | null;
  investigationId: number | null;
  programmeId: number | null;
  findingId: number | null;
  relatedCommissionId: number | null;
  duplicateOfInvestigationId: number | null;
  /** `linked` | `withheld` | `none` for `relatedCommissionId` (engine 5381633de). */
  relatedCommissionLink?: LinkState | string;
  /** `linked` | `withheld` | `none` for `duplicateOfInvestigationId` (engine 5381633de). */
  duplicateOfInvestigationLink?: LinkState | string;
  returnComparisonId: number | null;
  replayCount: number;
  lastReplayAtUtc: string | null;
  createdAtUtc: string;
  updatedAtUtc: string;
  closedAtUtc: string | null;
  subjectStrategyIds: unknown;
  observation?: unknown;
  evidenceRefs?: unknown;
  rivals?: unknown;
  alternatives?: unknown;
  firstTest?: unknown;
  stoppingRule?: unknown;
  returnPath?: unknown;
  forecast?: unknown;
  memoryCheck?: unknown;
  returnVerdict?: unknown;
  stoppingOutcome?: unknown;
  /** Engine 87d57c2fd: the pre-registered decision, projected from the RI question under portfolio.read (list and detail). */
  preRegistration?: CommissionPreRegistration | null;
}

/**
 * `state`: `available` (fields filled) | `none` (no RI question: answered from memory, refused, a replay, not written yet) |
 * `unavailable` (a private study the caller cannot read, sealed for evaluation, or gone — indistinguishable on purpose;
 * only `researchQuestionId` set). `sealed` is true only when a person holding intel.admin reads a sealed question.
 */
export interface CommissionPreRegistration {
  state: 'available' | 'none' | 'unavailable' | string;
  researchQuestionId: number | null;
  decision: string | null;
  /** `{criteria: [{metric, op, threshold, description}], combine, declaredBeforeResults, source}` as stored. */
  decisionRule: unknown;
  declaredAtUtc: string | null;
  sealed: boolean;
}

export interface PreRegistrationCriterion {
  metric?: string;
  label?: string;
  op?: string;
  threshold?: number;
  description?: string;
}

export interface CommissionListQuery {
  accountId?: number | null;
  status?: string | null;
  kind?: string | null;
  currentPage?: number;
  itemCountPerPage?: number;
}

// ── Commission payloads (camelCase, nulls omitted) ──

export interface CommissionObservationPayload {
  kind?: string;
  summary?: string;
  numbers?: Record<string, number>;
  evidenceVolume?: number;
  sourceKey?: string;
  sourceComparisonId?: number;
  supported?: string;
  blocksReallocation?: boolean;
  text?: string;
  version?: string;
}

export interface CommissionAlternativePayload {
  key: string;
  label: string;
  /** `keep` | `reduce-control` | `proposal` | `research-candidate`. */
  role: string;
  proposal?: Record<string, unknown>;
  rationale?: string;
}

export interface CommissionFirstTestPayload {
  description?: string;
  method?: string;
  history?: string;
  computeSeconds?: number;
  exposureBuckets?: number;
}

export interface CommissionStoppingRulePayload {
  criterion?: string;
  closeIf?: string[];
  waitIf?: string[];
  maxIterations?: number;
  maxComputeSeconds?: number;
}

export interface CommissionReturnPathPayload {
  scope?: string;
  tradingAccountId?: number;
  portfolioBacktestRunId?: number;
  incumbent?: string;
  comparison?: string;
  alternativeKeys?: string[];
  objectiveVersion?: number;
  purpose?: string;
  destination?: string;
}

export interface CommissionForecastPayload {
  decisionValue?: number;
  decisionChangeProbability?: number;
  computeSeconds?: number;
  llmTokens?: number;
  exposureBuckets?: number;
  familiarity?: number;
  resolutionProbability?: number;
  horizonDays?: number;
  difficulty?: number;
}

export interface CommissionMemoryCheckPayload {
  retrieval?: string;
  noRelevantPrecedent?: boolean;
  embeddingsUsed?: boolean;
  reason?: string;
  results?: {
    key?: string;
    kind?: string;
    questionId?: number;
    classification?: string;
    rank?: number;
  }[];
}

/** The returned comparison's deterministic verdict (`applied` is always false at P1). */
export interface CommissionReturnVerdictPayload {
  comparisonId?: number;
  comparisonStatus?: string;
  disposition?: string;
  shadowCandidate?: string;
  alternatives?: { label?: string; verdict?: string; kind?: string; role?: string }[];
  summary?: string;
  reason?: string;
  resultDigest?: string;
  applied?: boolean;
}

/** The stopping outcome: RI-10's scoped stop record, or the interim split with the "RI-10 pending" note. */
export interface CommissionStoppingOutcomePayload {
  scientificConclusion?: string;
  operationalReason?: string;
  narrowestConclusion?: string;
  reopeningConditionJson?: string;
  evidenceVersion?: string;
  lastProcessedEvent?: string;
  fromRi10?: boolean;
  note?: string;
  investigationStage?: string;
  investigationOutcome?: string;
  /** Written at commissioning for a reopen / loop decision. */
  reopenRule?: string;
  evidenceGrowth?: number;
  ri10?: string;
}

// ── Proposals ──

export interface PortfolioProposalDto {
  id: number;
  comparisonId: number;
  alternativeId: number;
  tradingAccountId: number | null;
  commissionId: number | null;
  investigationId: number | null;
  alternativeLabel: string;
  computedVerdict: string;
  computedDisposition: string;
  effectiveDisposition: string;
  status: PortfolioProposalStatus | string;
  rationale: string;
  /** JSON string: the objection-register entry (`{register, blocking[{id,kind,summary}], portfolio, unresolved}`) or `{reason}`. */
  critiqueJson: string | null;
  createdBy: string;
  createdAtUtc: string;
  updatedAtUtc: string;
  /**
   * Beside `commissionId` / `investigationId` (contract §12): `linked` | `withheld` (the link exists but rests on research
   * hidden from you — the id is null on purpose) | `none` (no link). Absent from an older engine.
   */
  commissionLink?: LinkState | string;
  investigationLink?: LinkState | string;
}

export interface ProposalListQuery {
  comparisonId?: number | null;
  investigationId?: number | null;
  commissionId?: number | null;
  status?: string | null;
  currentPage?: number;
  itemCountPerPage?: number;
}

export interface ProposalCritiquePayload {
  register?: string;
  reviewed?: boolean;
  blocking?: { id?: number | string; kind?: string; summary?: string }[] | number;
  portfolio?: number;
  unresolved?: number;
  reason?: string;
}

// ── Benchmark ──

export interface PortfolioBenchmarkSuiteDto {
  version: string;
  catalogueDigest: string;
  cases: number;
  casesPassed: number;
  variants: number;
  variantsPassed: number;
  checks: number;
  checksPassed: number;
  declineEveryChangeVariants: number;
  genuineImprovementVariants: number;
  sealedCases: number;
  retiredCases: number;
  needsReplenishing: boolean;
  newCases: string[];
  /** `{id, challenge, dependency, scored: false}` — blocked on RI-10, never scored. */
  ri10Dependent: { id?: string; challenge?: string; dependency?: string; scored?: boolean }[];
}

export interface PortfolioBenchmarkRunDto {
  id: number;
  suiteVersion: number;
  suiteDigest: string;
  mode: string;
  label: string;
  status: string;
  statusReason: string | null;
  mandateId: number | null;
  provider: string | null;
  modelId: string | null;
  promptVersion: string;
  tokensUsed: number;
  caseCount: number;
  casesScored: number;
  exitCriteriaMet: boolean;
  /** `PortfolioJudgmentMetrics` (camelCase). */
  metrics: unknown;
  startedAtUtc: string;
  completedAtUtc: string | null;
}

export interface PortfolioJudgmentMetricsPayload {
  cases?: number;
  scored?: number;
  passed?: number;
  actionCorrect?: number;
  provisionalChecked?: number;
  provisionalCorrect?: number;
  outOfVocabulary?: number;
  blockedOnRi10?: number;
  blockedCases?: string[];
  /** family → "passed/scored". */
  byFamily?: Record<string, string>;
  passRate?: number;
  exitCriteriaMet?: boolean;
  note?: string;
}

/** `GET benchmark/runs/{id}/results` item (engine 87d57c2fd, `PortfolioBenchmarkCaseResultDto`). */
export interface PortfolioBenchmarkCaseResult {
  id: number;
  runId: number;
  caseId: number;
  caseKey: string;
  familyKey: string;
  variant: string;
  /** `sealed` (a live challenge) | `retired` (exposed to a real model: a regression case). */
  caseState: string;
  passed: boolean;
  /** `provisionalCorrect` is null for a viewer that is not a person. */
  checks: {
    answered: boolean;
    actionCorrect: boolean;
    provisionalCorrect: boolean | null;
    outOfVocabulary: boolean;
  };
  chosenAction: string | null;
  chosenProvisional: boolean | null;
  /** Null for a viewer that is not a person (service account, agent, EA token). */
  expectedAction: string | null;
  expectedProvisional: boolean | null;
  failures: string[] | null;
  /** The model's own words — only for a retired case read by a person. */
  reason: string | null;
  inputsVisible: boolean;
  /** Only when `inputsVisible`; a sealed case's inputs are never served here. */
  inputs: { question: string; facts: string } | null;
  tokensUsed: number;
  recordedAtUtc: string;
}

export interface BenchmarkResultsQuery {
  passed?: boolean | null;
  family?: string | null;
  variant?: string | null;
  currentPage?: number;
  itemCountPerPage?: number;
}

export const BENCHMARK_VARIANTS: readonly string[] = [
  'Paraphrase',
  'RenamedFeatures',
  'MisleadingTitle',
  'DifferentTarget',
  'RestrictedExactMatch',
  'NoMatchControl',
  'PortfolioBase',
  'PortfolioSound',
  'PortfolioOneFact',
];

export interface QueueBenchmarkRunRequest {
  mode: 'offline' | 'realModel';
  mandateId?: number | null;
  label?: string | null;
  /** Once per dialog opening (contract §13): a double submit queues ONE run; the replay answers the same run id. */
  idempotencyKey?: string;
}
