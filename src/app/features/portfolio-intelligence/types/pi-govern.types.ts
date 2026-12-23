/**
 * PI-6 "Govern" — the FINAL engine shapes (feat/ri 2da30212e; unchanged from feat/pi6 cf803ffdf except the source-comparison
 * refusal: `ApplicationEligibility.SourceComparisonRefusal` — a decision whose comparison is not Completed, or whose proposal's
 * verdict is not ShadowCandidate, is refused NotEligible; `PortfolioIntelligence/Govern/PortfolioGovernApi.cs`, enums
 * `PortfolioIntelligenceGovernEnums.cs`). PI-6 changes ALLOCATIONS of a live
 * account (a lot multiplier in [0, 1] per account × strategy), never orders. Stored JSON is `ReplayJson` (camelCase, enum
 * names, nulls omitted) and read defensively by `model/pi-govern.ts`.
 */
import type { AuthorityCriterion, AuthorityLevel } from './pi-observe.types';

export type ApplicationKind = 'Apply' | 'Revert';
export type ApplicationStatus =
  'Proposed' | 'Applied' | 'Refused' | 'Expired' | 'Superseded' | 'Revoked' | 'Reverted';
export const APPLICATION_STATUSES: readonly ApplicationStatus[] = [
  'Proposed',
  'Applied',
  'Refused',
  'Expired',
  'Superseded',
  'Revoked',
  'Reverted',
];
export type AttemptOutcome =
  | 'Proposed'
  | 'Applied'
  | 'Deferred'
  | 'Refused'
  | 'Expired'
  | 'Superseded'
  | 'Revoked'
  | 'Duplicate'
  | 'Recovered'
  | 'Failed'
  | 'Reverted';
export type FailureKind =
  | 'None'
  | 'StaleEvidence'
  | 'ChangedBinding'
  | 'ConcurrentCapacityClaim'
  | 'FeedFailure'
  | 'ExternalPositions'
  | 'WorkerUnavailable'
  | 'OutOfBounds'
  | 'Halt'
  | 'Revocation'
  | 'DuplicateDelivery'
  | 'CostModelMismatch'
  | 'NotEligible'
  | 'AllocationNotEnforced'
  | 'CapacityExceeded';
/** Every failure kind except `None` — the applications list's failure-kind filter (contract §9). */
export const FAILURE_KINDS: readonly FailureKind[] = [
  'StaleEvidence',
  'ChangedBinding',
  'ConcurrentCapacityClaim',
  'FeedFailure',
  'ExternalPositions',
  'WorkerUnavailable',
  'OutOfBounds',
  'Halt',
  'Revocation',
  'DuplicateDelivery',
  'CostModelMismatch',
  'NotEligible',
  'AllocationNotEnforced',
  'CapacityExceeded',
];

/** `PortfolioApplicationAttemptDto`: one append-only attempt, with the rechecks it read. */
export interface PortfolioApplicationAttempt {
  id: number;
  sequence: number;
  atUtc: string;
  outcome: AttemptOutcome | string;
  failureKind: FailureKind | string;
  reason: string;
  stateVersionSeen: number | null;
  worker: string;
  rechecks: unknown;
}

/** `PortfolioApplicationDto` (detail adds the members, eligibility, rechecks, reconciliation and the attempt log). */
export interface PortfolioApplication {
  id: number;
  tradingAccountId: number;
  kind: ApplicationKind | string;
  decisionId: number | null;
  revertsApplicationId: number | null;
  revertedByApplicationId: number | null;
  trigger: string;
  status: ApplicationStatus | string;
  statusReason: string | null;
  failureKind: FailureKind | string;
  proposedAtUtc: string;
  expiresAtUtc: string;
  appliedAtUtc: string | null;
  revokedAtUtc: string | null;
  revokedBy: string | null;
  closedAtUtc: string | null;
  fromStateVersion: number;
  toStateVersion: number | null;
  claimBefore: number;
  claimAfter: number;
  increasesExposure: boolean;
  attempts: number;
  version: number;
  /**
   * Σ baseline weights of the members the target was computed against — the same unit as `claimBefore` / `claimAfter`
   * (gap closure, contract §9). Absent from an older engine.
   */
  capacity?: number | null;
  /** The unit of `claimBefore` / `claimAfter` / `capacity` ("weight"). */
  claimUnit?: string | null;
  /** The account's currency (for any money in the detail JSON). */
  currency?: string | null;
  fromMembers?: unknown;
  targetMembers?: unknown;
  eligibility?: unknown;
  rechecks?: unknown;
  reconciliation?: unknown;
  attemptLog?: PortfolioApplicationAttempt[] | null;
}

export interface PortfolioAllocationOverlay {
  strategyId: number;
  memberKey: string;
  /** In [0, 1]: never above 1.0 (a 0 is a zero target — entries refused under Enforce). */
  lotMultiplier: number;
  applicationId: number;
  stateVersion: number;
  effectiveFromUtc: string;
}

/** `PortfolioAllocationDto`: the account's managed allocation state and current overlay. */
export interface PortfolioAllocation {
  tradingAccountId: number;
  managed: boolean;
  version: number;
  capacity: number;
  claimed: number;
  activeApplicationId: number | null;
  lastChangedAtUtc: string | null;
  expansionSuspendedAtUtc: string | null;
  expansionSuspendedReason: string | null;
  baselinePolicyHash: string;
  members: unknown;
  overlay: PortfolioAllocationOverlay[];
  note: string;
}

export interface PortfolioAccountAuthorityEvaluation {
  id: number;
  tradingAccountId: number;
  earnedLevel: AuthorityLevel | string;
  previousLevel: AuthorityLevel | string | null;
  promoted: boolean;
  demoted: boolean;
  p3Eligible: boolean;
  shadowTradingDays: number;
  independentEpisodes: number;
  scoredProposals: number;
  incrementalNet: number | null;
  criteriaVersion: string;
  evaluatedAtUtc: string;
  criteria: unknown;
  demotion: unknown;
  reasons: unknown;
}

export interface P3Verdict {
  version: string;
  earnedLevel: AuthorityLevel | string;
  p3Eligible: boolean;
  demoted: boolean;
  shadowTradingDays: number;
  independentEpisodes: number;
  scoredProposals: number;
  incrementalNet: number | null;
  criteria: AuthorityCriterion[];
  demotion: AuthorityCriterion[];
  reasons: string[];
}

/** `GET accounts/{id}/authority`: the latest P3 evaluation, the verdict now, the ceilings and the Govern switch. */
export interface PortfolioAccountAuthority {
  latest: PortfolioAccountAuthorityEvaluation | null;
  current: P3Verdict;
  platformCeiling: AuthorityLevel | string;
  organisationCeiling: AuthorityLevel | string;
  governEnabled: boolean;
  governDetail: string;
  note: string;
  /** The engine clock when the verdict was computed (gap closure, contract §6) — the page's as-of. */
  computedAtUtc?: string | null;
  /** The account's currency (`incrementalNet`, money criteria). */
  currency?: string | null;
}

/** FR-P22 `FailureResponse`: one defined, tested response per failure kind. */
export interface FailureResponse {
  kind: FailureKind | string;
  vision: string;
  response: string;
  outcome: AttemptOutcome | string;
  status: ApplicationStatus | string | null;
  protectiveUnaffected: boolean;
  test: string;
}

export interface ApplicationListQuery {
  accountId?: number | null;
  decisionId?: number | null;
  status?: string | null;
  kind?: string | null;
  /** One failure kind or a comma list (`StaleEvidence,CapacityExceeded`, contract §9); an unknown value is `-11`. */
  failureKind?: string | null;
  currentPage?: number;
  itemCountPerPage?: number;
}

export interface ReasonRequest {
  reason: string;
}

/**
 * Revoke / revert body (contract §13): the reason, the key generated ONCE per dialog opening (same key + same body
 * replays the same answer; a different body is `-409`) and the version the page read (a mismatch is `-409`).
 */
export interface GuardedReasonRequest extends ReasonRequest {
  idempotencyKey?: string;
  expectedVersion?: number;
}

export interface SetCeilingRequest {
  level: AuthorityLevel;
  reason: string;
  /** Once per dialog opening (contract §13). */
  idempotencyKey?: string;
  /** `ceiling.ownCeiling` as read from `GET admin/level` — the configuration value's version guard (`-409`). */
  expectedOwnCeiling?: string;
}

/**
 * `GovernCeiling` (`GET admin/level`, feat/ri 16180fd31): the organisation's authority ceiling IN FORCE and the source of every part.
 * `inForce` = min(platform, organisation); organisation = min(House P3 / opt-in P3 / otherwise P2, its own tighten-only ceiling).
 * Sources: `platformOption` | `compiledDefault` | `platformConfig` | `organisationOverride` | `accountOverride` | `legacyAccountKey` |
 * `houseRule` | `optIn` | `notOptedIn` | `ownCeiling` (additive vocabulary).
 */
export interface GovernCeiling {
  inForce: AuthorityLevel | string;
  inForceSource: string;
  platformCeiling: AuthorityLevel | string;
  platformCeilingSource: string;
  platformCeilingKey: string;
  organisationCeiling: AuthorityLevel | string;
  organisationCeilingSource: string;
  organisationBaseCeiling: AuthorityLevel | string;
  organisationBaseCeilingSource: string;
  isHouse: boolean;
  optIn: boolean;
  optInValue: string;
  optInSource: string;
  optInKey: string;
  ownCeiling: AuthorityLevel | string;
  ownCeilingSource: string;
  ownCeilingKey: string;
}

/** `PortfolioAuthorityCeilingDto` (`GET admin/level`, portfolio.read). */
export interface PortfolioAuthorityCeiling {
  ceiling: GovernCeiling;
  governEnabled: boolean;
  governDetail: string;
  note: string;
}

/**
 * `PortfolioApplicationRefusalDto` (`GET applications/refusals?accountId&decisionId`, feat/ri 16180fd31): a decision refused at
 * PROPOSAL time because of its source comparison (not Completed, or the proposal's verdict not ShadowCandidate). `id` is the history
 * row's id — there is NO application row for it.
 */
export interface PortfolioApplicationRefusal {
  id: number;
  decisionId: number;
  tradingAccountId: number | null;
  comparisonId: number | null;
  comparisonStatus: string | null;
  proposalVerdict: string | null;
  failureKind: string;
  reason: string;
  summary: string;
  actor: string;
  atUtc: string;
  ruleVersion: string;
}
