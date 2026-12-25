/**
 * Research Intelligence's ONE state vocabulary (redesign brief §3.4, docs/design/research-ui-kit.md §5): every RI status
 * enum the engine sends → a kit state (tone + readable label + optional one-sentence hint). It replaces the ~20 per-page
 * tone maps (`statusTone`, `DESIGN_STATUS_TONE`, `STOP_STATUS_TONE`, `PHASE_TONE`, `handoffTone`, …) for DISPLAY; the
 * old maps stay where specs or decisions still read them. Raw enum names are never the visible text — pass the raw
 * name as the chip's `hint` / a `code` only where it is the identity. Pure: `ri-states.spec.ts` drives it.
 *
 * Tones follow the kit's meanings: ok = met / healthy / done; warn = open / pending / needs a look; bad = failed /
 * blocking / refused; info = in progress / linked / a rejection AS A RESULT; neutral = none / closed / superseded;
 * external = depends on something outside the engine; hidden = withheld.
 */
import { spaced, type RkState, type RkTone } from '@shared/components/research-kit';

import { decisionLabel, evidenceLabel, levelLabel } from './ri-logic';

export type RiStateKind =
  | 'mandate'
  | 'programme'
  | 'run'
  | 'step'
  | 'stepOutcome'
  | 'toolDecision'
  | 'riskClass'
  | 'question'
  | 'evidence'
  | 'stage'
  | 'investigationOutcome'
  | 'trigger'
  | 'confirmationRequest'
  | 'critique'
  | 'proposal'
  | 'import'
  | 'briefing'
  | 'freshness'
  | 'dependency'
  | 'numberStatus'
  | 'linkRelation'
  | 'design'
  | 'criticPass'
  | 'disposition'
  | 'objection'
  | 'objectionReference'
  | 'stop'
  | 'stopAction'
  | 'situation'
  | 'conclusion'
  | 'operational'
  | 'reopenDecision'
  | 'handoff'
  | 'confirmation'
  | 'accountability'
  | 'accountabilityAction'
  | 'benchmarkRun'
  | 'descriptor'
  | 'factSource'
  | 'classification'
  | 'phase'
  | 'comparisonConclusion'
  | 'policyStatus'
  | 'deterioration'
  | 'methodDecision'
  | 'followUp'
  | 'scoreStatus'
  | 'boundaryOutcome'
  | 'autonomyChange'
  | 'level';

type Entry = readonly [RkTone, string, string?];
type Table = Readonly<Record<string, Entry>>;

const TABLES: Readonly<Record<RiStateKind, Table>> = {
  mandate: {
    Active: ['ok', 'Active'],
    Paused: ['warn', 'Paused', 'No new work starts under it until it is resumed.'],
    Exhausted: ['neutral', 'Budget exhausted'],
    Expired: ['neutral', 'Expired'],
    Revoked: ['bad', 'Revoked', 'Ended for good; a new mandate is needed.'],
  },
  programme: {
    Active: ['ok', 'Active'],
    Dormant: ['warn', 'Dormant', 'Waits for one of its watches or a new mandate.'],
    Closed: ['neutral', 'Closed'],
  },
  run: {
    Running: ['info', 'Running'],
    AwaitingEvidence: ['warn', 'Awaiting evidence', 'Waits for a run or result it asked for.'],
    Completed: ['ok', 'Completed'],
    Stopped: ['neutral', 'Stopped'],
    Failed: ['bad', 'Failed'],
  },
  step: {
    PendingLlm: ['info', 'Waiting for the model'],
    PendingTools: ['info', 'Running tools'],
    Completed: ['ok', 'Completed'],
  },
  stepOutcome: {
    None: ['neutral', 'No outcome yet'],
    Continue: ['info', 'Continues'],
    AwaitTool: ['info', 'Awaits a tool'],
    AwaitEvidence: ['warn', 'Awaits evidence'],
    Done: ['ok', 'Done'],
    Stopped: ['neutral', 'Stopped'],
    Failed: ['bad', 'Failed'],
  },
  toolDecision: {},
  riskClass: {
    Read: ['neutral', 'Read'],
    Draft: ['info', 'Draft'],
    Execute: ['warn', 'Execute', 'Runs work that spends budget or history.'],
    Protocol: ['bad', 'Protocol', 'Confirms or hands off — the highest risk class.'],
  },
  question: {
    Open: ['warn', 'Open'],
    Investigating: ['info', 'Investigating'],
    AwaitingEvidence: ['warn', 'Awaiting evidence'],
    Closed: ['neutral', 'Closed'],
  },
  evidence: {
    Exploratory: ['warn', 'Exploratory', 'No decision rule was declared before the results.'],
    SupportedInScope: ['ok', 'Supported in scope'],
    RejectedInScope: ['info', 'Rejected in scope', 'A result: the evidence rejected the claim.'],
    Inconclusive: ['warn', 'Inconclusive'],
    Invalidated: ['bad', 'Invalidated'],
    Superseded: ['neutral', 'Superseded'],
  },
  stage: {
    Framed: ['warn', 'Framed'],
    Queued: ['warn', 'Queued'],
    Retrieving: ['info', 'Retrieving'],
    Designing: ['info', 'Designing'],
    Analysing: ['info', 'Analysing'],
    Critiquing: ['info', 'Critiquing'],
    Recording: ['info', 'Recording'],
    Linking: ['info', 'Linking'],
    Deciding: ['info', 'Deciding'],
    Waiting: ['warn', 'Waiting'],
    AwaitingAutonomy: [
      'warn',
      'Awaiting autonomy',
      'Needs a higher autonomy level than its mandate allows.',
    ],
    ConfirmationRequested: ['warn', 'Confirmation requested'],
    Closed: ['ok', 'Closed'],
    Stopped: ['neutral', 'Stopped'],
  },
  investigationOutcome: {
    None: ['warn', 'Open'],
    Failed: ['bad', 'Failed'],
  },
  trigger: {
    Pending: ['warn', 'Pending'],
    Consumed: ['ok', 'Consumed'],
    Dropped: ['neutral', 'Dropped'],
    Expired: ['neutral', 'Expired'],
  },
  confirmationRequest: {
    Requested: ['info', 'Requested'],
    Accepted: ['ok', 'Accepted'],
    Rejected: ['neutral', 'Declined'],
    Expired: ['neutral', 'Expired'],
  },
  critique: {
    Open: ['warn', 'Open'],
    Resolved: ['ok', 'Resolved'],
    Upheld: ['bad', 'Upheld'],
    Dismissed: ['neutral', 'Dismissed'],
  },
  proposal: {
    Proposed: ['warn', 'Proposed', 'Waits for the loop (or an optional override) to accept it.'],
    Accepted: ['info', 'Accepted'],
    Rejected: ['neutral', 'Rejected'],
    Expired: ['neutral', 'Expired'],
    Completed: ['ok', 'Completed'],
    BudgetExceeded: ['bad', 'Budget exceeded'],
    Quarantined: ['bad', 'Quarantined'],
    Failed: ['bad', 'Failed'],
  },
  import: {
    Proposed: ['warn', 'Proposed', 'Extracted, not yet accepted into memory.'],
    Accepted: ['ok', 'Accepted'],
    Edited: ['ok', 'Accepted with edits'],
    Ambiguous: ['warn', 'Ambiguous', 'The extractions disagreed; nothing extracted is used.'],
    Rejected: ['neutral', 'Rejected'],
  },
  briefing: {
    Requested: ['info', 'Being built'],
    Delivered: ['ok', 'Delivered'],
    Failed: ['bad', 'Failed'],
  },
  freshness: {
    Untouched: ['ok', 'Untouched', 'Never read — still usable for confirmation.'],
    DevelopmentUsed: [
      'warn',
      'Development used',
      'Read during development; confirmation needs other history.',
    ],
    Spent: ['bad', 'Spent', 'Used for confirmation; never usable for confirmation again.'],
  },
  dependency: {
    Clear: ['ok', 'Clear'],
    Flagged: ['bad', 'Flagged', 'Something it depends on changed or was invalidated.'],
  },
  numberStatus: {
    Verified: ['ok', 'Verified'],
    Suppressed: ['warn', 'Suppressed', 'Could not be verified; not used as evidence.'],
  },
  linkRelation: {
    Supports: ['ok', 'Supports'],
    Contradicts: ['bad', 'Contradicts'],
    Supersedes: ['neutral', 'Supersedes'],
    DependsOn: ['info', 'Depends on'],
    DerivedFrom: ['info', 'Derived from'],
    Duplicates: ['warn', 'Duplicates'],
  },
  design: {
    Frozen: ['info', 'Frozen', 'Fixed before execution; changes need an amendment.'],
    Executed: ['ok', 'Executed'],
    Waiting: ['warn', 'Waiting'],
    ClosedSameAction: [
      'neutral',
      'Closed — same action',
      'No affordable test could change the action.',
    ],
    ClosedInfeasible: ['bad', 'Closed — infeasible'],
    Superseded: ['neutral', 'Superseded'],
  },
  criticPass: {
    Pending: ['info', 'Pending'],
    Recorded: ['ok', 'Recorded'],
    Failed: ['bad', 'Failed'],
  },
  disposition: {
    Cleared: ['ok', 'Cleared'],
    Narrowed: ['info', 'Narrowed'],
    Withheld: ['bad', 'Withheld', 'Blocks the recommendation.'],
    Invalidated: ['bad', 'Invalidated', 'Blocks the recommendation.'],
    MissingReview: ['warn', 'Missing review', 'Blocks the recommendation until reviewed.'],
  },
  objection: {
    Open: ['warn', 'Open'],
    Withheld: ['bad', 'Withheld'],
    Invalidated: ['bad', 'Invalidated'],
    MissingReview: ['warn', 'Missing review'],
    Unresolved: ['bad', 'Unresolved'],
  },
  objectionReference: {
    Pending: ['warn', 'Reference pending'],
    Quarantined: ['bad', 'Reference quarantined'],
  },
  stop: {
    Active: ['info', 'In force'],
    Reopened: ['ok', 'Reopened'],
    Superseded: ['neutral', 'Superseded'],
    Invalidated: ['bad', 'Invalidated'],
  },
  stopAction: {
    Closed: ['neutral', 'Closed'],
    Waiting: ['warn', 'Waiting'],
    Quarantined: ['bad', 'Quarantined'],
    Dormant: ['warn', 'Dormant'],
    Redirected: ['info', 'Redirected'],
  },
  situation: {
    Duplicate: ['neutral', 'Duplicate'],
    AdoptionRuleFailed: ['info', 'Adoption rule failed'],
    PreciseNegative: ['info', 'Precise negative'],
    InsufficientEvidence: ['warn', 'Insufficient evidence'],
    InvalidData: ['bad', 'Invalid data'],
    OperationalInterruption: ['warn', 'Operational interruption'],
    IndistinguishableAlternatives: ['warn', 'Indistinguishable alternatives'],
  },
  conclusion: {
    NotAssessed: ['neutral', 'Not assessed', 'An operational stop — the science was not judged.'],
    AlreadyAnswered: ['ok', 'Already answered'],
    RejectedForScope: ['info', 'Rejected for this scope'],
    RetiredInSetting: ['info', 'Retired in this setting'],
    Inconclusive: ['warn', 'Inconclusive'],
    Invalidated: ['bad', 'Invalidated'],
    Unresolved: ['warn', 'Unresolved'],
  },
  operational: {
    None: ['neutral', 'None'],
    BudgetExpired: ['warn', 'Budget expired'],
    MandateRevoked: ['warn', 'Mandate revoked'],
    CapabilityUnavailable: ['bad', 'Capability unavailable'],
    ToolFailed: ['bad', 'Tool failed'],
    WorkerInterrupted: ['warn', 'Worker interrupted'],
    LoopDetected: ['bad', 'Loop detected'],
    DecisionRoundsExhausted: ['warn', 'Decision rounds exhausted'],
    RightsWithdrawn: ['bad', 'Rights withdrawn'],
  },
  reopenDecision: {
    Reopened: ['ok', 'Reopened'],
    Progress: ['info', 'Progress'],
    NotMatching: ['neutral', 'Not matching'],
    OutOfScope: ['neutral', 'Out of scope'],
    NoAuthority: ['warn', 'No authority'],
    Invalidated: ['bad', 'Invalidated'],
  },
  handoff: {
    Qualifying: ['info', 'Qualifying'],
    Paper: ['info', 'Paper trading'],
    Live: ['ok', 'Live'],
    Paused: ['warn', 'Paused'],
    Halted: ['bad', 'Halted'],
    Retired: ['neutral', 'Retired'],
  },
  confirmation: {
    Evaluating: ['info', 'Evaluating'],
    Confirmed: ['ok', 'Confirmed'],
    NotConfirmed: ['neutral', 'Not confirmed', 'A result: the fresh history did not confirm it.'],
    Failed: ['bad', 'Failed'],
  },
  accountability: {
    Insufficient: ['neutral', 'Not enough trades yet'],
    Within: ['ok', 'Within the prediction'],
    Diverged: ['bad', 'Diverged from the prediction'],
    DrawdownBreach: ['bad', 'Drawdown breach'],
  },
  accountabilityAction: {
    None: ['neutral', 'No action'],
    Paused: ['warn', 'Paused'],
    Retired: ['neutral', 'Retired'],
    RetirePending: ['warn', 'Retire pending'],
  },
  benchmarkRun: {
    Running: ['info', 'Running'],
    Completed: ['ok', 'Completed'],
    Failed: ['bad', 'Failed'],
    Refused: ['bad', 'Refused'],
    BudgetStopped: ['warn', 'Stopped by budget'],
  },
  descriptor: {
    Pending: ['warn', 'Pending', 'Deterministic facts only; the prose extraction has not run.'],
    Accepted: ['ok', 'Accepted'],
    Ambiguous: ['bad', 'Ambiguous', 'The two extractions disagreed; no extracted fact is used.'],
  },
  factSource: {
    deterministic: ['ok', 'Deterministic'],
    derived: ['info', 'Derived'],
    extracted: ['warn', 'Extracted (agent)'],
    unknown: ['neutral', 'Unknown'],
  },
  classification: {
    'likely-duplicate': ['warn', 'Likely duplicate'],
    'related-test': ['info', 'Related test'],
    'different-decision': ['neutral', 'Different decision'],
    'genuine-contradiction': ['bad', 'Genuine contradiction'],
  },
  phase: {
    Registered: ['info', 'Registered'],
    Shadow: ['info', 'Shadow'],
    VolumeStated: ['info', 'Volume stated'],
    Prospective: ['warn', 'Prospective'],
    Replication: ['warn', 'Replication'],
    Concluded: ['neutral', 'Concluded'],
  },
  comparisonConclusion: {
    None: ['neutral', 'No conclusion yet'],
    Adopted: ['ok', 'Adopted'],
    Retained: ['info', 'Incumbent retained'],
    StoppedForHarm: ['bad', 'Stopped for harm'],
    Invalidated: ['bad', 'Invalidated'],
  },
  policyStatus: {
    Active: ['ok', 'Active'],
    Superseded: ['neutral', 'Superseded'],
    Reverted: ['warn', 'Reverted'],
  },
  deterioration: {
    None: ['ok', 'None'],
    StaleInputs: ['warn', 'Stale inputs'],
    FallingCoverage: ['warn', 'Falling coverage'],
    DeterioratingCalibration: ['warn', 'Deteriorating calibration'],
    WorseOutcome: ['bad', 'Worse outcome'],
    GovernanceCheck: ['warn', 'Governance check'],
  },
  methodDecision: {
    Funded: ['ok', 'Funded'],
    Deferred: ['warn', 'Deferred'],
    Rejected: ['info', 'Rejected'],
    MethodChosen: ['info', 'Method chosen'],
    DecisionChanged: ['info', 'Decision changed'],
    NoChange: ['neutral', 'No change'],
    Unresolved: ['warn', 'Unresolved'],
  },
  followUp: {
    FirstEvidence: ['info', 'First evidence'],
    Changed: ['info', 'Changed'],
    UncertaintyResolved: ['ok', 'Uncertainty resolved'],
    Survived: ['ok', 'Survived'],
    Overturned: ['bad', 'Overturned'],
    Invalidated: ['bad', 'Invalidated'],
    Missing: ['warn', 'Missing', 'Not observed — kept apart, never scored as 0.'],
  },
  scoreStatus: {
    Scored: ['ok', 'Scored'],
    Missing: ['warn', 'Missing'],
    Ineligible: ['neutral', 'Ineligible'],
  },
  boundaryOutcome: {
    Crossed: ['ok', 'Crossed'],
    Stopped: ['bad', 'Stopped', 'A recheck failed; the boundary was not crossed.'],
    Replayed: ['info', 'Replayed'],
  },
  autonomyChange: {
    Promoted: ['ok', 'Promoted'],
    Demoted: ['warn', 'Demoted'],
  },
  level: {},
};

/** The kit state of one RI enum value. Unknown values read as their spaced name in a neutral chip — never blank. */
export function riState(kind: RiStateKind, value: string | null | undefined): RkState {
  if (value === null || value === undefined || value === '') {
    return { tone: 'neutral', label: 'Not sent' };
  }
  if (kind === 'toolDecision') {
    const tone: RkTone =
      value === 'Executed'
        ? 'ok'
        : value === 'Failed' || value === 'RefusedPermission' || value === 'RefusedIrreversible'
          ? 'bad'
          : 'warn';
    return { tone, label: decisionLabel(value) };
  }
  if (kind === 'level') {
    return { tone: 'neutral', label: levelLabel(value) };
  }
  if (kind === 'evidence' && !(value in TABLES.evidence)) {
    return { tone: 'neutral', label: evidenceLabel(value) };
  }
  if (kind === 'investigationOutcome' && !(value in TABLES.investigationOutcome)) {
    return { tone: 'neutral', label: spaced(value) };
  }
  const e = TABLES[kind][value];
  if (!e) return { tone: 'neutral', label: spaced(value) };
  return e[2] ? { tone: e[0], label: e[1], hint: e[2] } : { tone: e[0], label: e[1] };
}

/** The readable label alone (table cells, select options, summaries). */
export function riLabel(kind: RiStateKind, value: string | null | undefined): string {
  return riState(kind, value).label;
}

/** The legacy RI tone words (`muted` included) as kit tones — for code that still computes an RI `Tone`. */
export function rkToneOf(t: string | null | undefined): RkTone {
  switch (t) {
    case 'ok':
    case 'warn':
    case 'bad':
    case 'info':
    case 'external':
    case 'hidden':
    case 'accent':
      return t;
    default:
      return 'neutral';
  }
}

/** Every value of a kind's vocabulary in engine order (filters list them with readable labels). */
export function riOptions(
  kind: RiStateKind,
  values: readonly string[],
): { value: string; label: string }[] {
  return values.map((value) => ({ value, label: riLabel(kind, value) }));
}
