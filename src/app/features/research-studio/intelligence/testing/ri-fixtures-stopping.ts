/**
 * RI-10 fixtures — exact engine shapes (`types/ri-stopping.types.ts`, feat/ri b7b089312). Shared by the unit / component
 * specs and the E2E engine mock.
 */
import type {
  ResearchDecisionSummary,
  ResearchStop,
  ResearchStopSuite,
  ResearchStopSummary,
  ResearchStopTable,
  ResearchTimeline,
  T14Readiness,
} from '../types/ri-stopping.types';

const T0 = '2026-12-22T08:00:00Z';

/** A scientific stop: failed adoption rule, narrowest conclusion stated, no operational reason. */
export function riStopSummary(over: Partial<ResearchStopSummary> = {}): ResearchStopSummary {
  return {
    id: 7,
    key: 't14-default-change-v1',
    investigationId: 21,
    questionId: 41,
    programmeId: 3,
    designRecordId: 3,
    findingId: 101,
    situation: 'AdoptionRuleFailed',
    conclusion: 'RejectedForScope',
    conclusionText:
      'Rejected for #1209’s registered scope: +0.001R a trade and 3 of 10 pairs against +0.01R and 7 of 10.',
    operationalReason: 'None',
    action: 'Closed',
    triggerKind: 'NewRegistration',
    triggerText: 'a distinct mechanism or corrected evidence with a new registration',
    status: 'Active',
    lastEventKey: 'design:4',
    lastEventAtUtc: T0,
    reopenedByEventKey: null,
    reopenedInvestigationId: null,
    evidenceVersion: 'c0ffee00aa11bb22cc33dd44ee55ff6600112233445566778899aabbccddeeff',
    stoppedAtUtc: T0,
    ...over,
  };
}

/** An operational stop: the budget expired — never a rejection. */
export function riOperationalStop(over: Partial<ResearchStopSummary> = {}): ResearchStopSummary {
  return riStopSummary({
    id: 8,
    key: null,
    situation: 'OperationalInterruption',
    conclusion: 'NotAssessed',
    conclusionText: 'Not assessed: the mandate budget expired before the evidence was judged.',
    operationalReason: 'BudgetExpired',
    action: 'Waiting',
    triggerKind: 'CapacityRestored',
    triggerText: 'an active mandate with budget',
    lastEventKey: null,
    lastEventAtUtc: null,
    ...over,
  });
}

export function riStop(over: Partial<ResearchStop> = {}): ResearchStop {
  return {
    summary: riStopSummary(),
    scope: { symbol: 'EURUSD', timeframe: 'H1', registration: 1209 },
    remainsOpen: ['does cost share select better opportunities than outcome-blind thinning?'],
    operationalDetail: null,
    trigger: {
      schema: 'ri-reopen/1',
      kind: 'NewRegistration',
      subjects: ['question:41', 'registration:1209'],
      rejectedMechanism: 'cost-share thinning',
    },
    triggerProgress: {},
    facts: { observedEffectR: 0.001, improvingPairs: 3, registeredEffectR: 0.01, requiredPairs: 7 },
    remainingAuthority: { policy: 'enabled', paused: false },
    costAvoidedComputeSeconds: null,
    pendingEventKey: null,
    supersededByStopId: null,
    recordedBy: 'system',
    ruleVersion: 'ri-stop-rules/1',
    dependsOn: ['question:41', 'finding:101', 'registration:1209'],
    events: [
      {
        id: 90,
        eventKey: 'design:4',
        eventKind: 'Proposal',
        subjectRef: 'design:4',
        decision: 'NotMatching',
        reason: 'a renamed proposal is not a distinct mechanism',
        wokenInvestigationId: null,
        eventAtUtc: T0,
        processedAtUtc: T0,
      },
    ],
    ...over,
  };
}

export function riDecisionSummary(
  over: Partial<ResearchDecisionSummary> = {},
): ResearchDecisionSummary {
  return {
    id: 31,
    subjectKey: 'investigation:21',
    version: 2,
    isCurrent: true,
    investigationId: 21,
    questionId: 41,
    stopRecordId: 7,
    decision: 'Keep the default unchanged',
    why: 'The registered adoption rule failed.',
    competingExplanation: 'Outcome-blind thinning at comparable exposure',
    unknown: 'Whether selection or thinning drives the gain',
    nextAction: 'Wait for the ordered pre-entry stream',
    whatWouldChange: 'A distinct mechanism with a new registration, or corrected evidence',
    basis: { stop: 7 },
    reason: 'stop recorded',
    supersedesSummaryId: 30,
    computedAtUtc: T0,
    ...over,
  };
}

export function riTimeline(over: Partial<ResearchTimeline> = {}): ResearchTimeline {
  const at = (m: number) => `2026-12-2${m}T08:00:00Z`;
  return {
    investigationId: 21,
    chain: [21, 22],
    entries: [
      {
        atUtc: at(0),
        kind: 'investigation',
        ref: 'investigation:21',
        summary: 'Question framed: Compression vs momentum',
        believedThen: 'decision on the table: Adopt compression or not',
        correctedBy: null,
        concerns: null,
        order: 0,
      },
      {
        atUtc: at(0),
        kind: 'design.amendment',
        ref: 'design:4',
        summary: 'Design #4 amends #3',
        believedThen: 'status then: Frozen',
        correctedBy: null,
        concerns: 'design:3',
        order: 1,
      },
      {
        atUtc: at(1),
        kind: 'execution',
        ref: 'action:5',
        summary: 'Executed studio.run (run:88)',
        believedThen: null,
        correctedBy: null,
        concerns: 'design:4',
        order: 2,
      },
      {
        atUtc: at(1),
        kind: 'finding',
        ref: 'finding:101',
        summary: 'Finding #101 v1: compression adds 0.06 R',
        believedThen: 'evidence state when published: as recorded before the correction',
        correctedBy: 'invalidation of finding:101',
        concerns: null,
        order: 3,
      },
      {
        atUtc: at(2),
        kind: 'objection',
        ref: 'critique:8',
        summary: 'Statistical objection (blocking): interval crosses the minimum effect',
        believedThen: 'open',
        correctedBy: 'critique:8:resolution',
        concerns: null,
        order: 4,
      },
      {
        atUtc: at(3),
        kind: 'objection.resolved',
        ref: 'critique:8:resolution',
        summary: 'Objection #8 Upheld',
        believedThen: null,
        correctedBy: null,
        concerns: 'critique:8',
        order: 5,
      },
      {
        atUtc: at(4),
        kind: 'finding.correction',
        ref: 'invalidation of finding:101',
        summary: 'Finding #101 invalidated: data correction',
        believedThen: null,
        correctedBy: null,
        concerns: 'finding:101',
        order: 6,
      },
      {
        atUtc: at(5),
        kind: 'stop',
        ref: 'stop:7',
        summary: 'Stop #7 — AdoptionRuleFailed',
        believedThen: 'conclusion then: RejectedForScope',
        correctedBy: null,
        concerns: null,
        order: 7,
      },
      {
        atUtc: at(6),
        kind: 'summary',
        ref: 'summary:investigation:21:v2',
        summary: 'Decision: Keep the default unchanged. What would change it: a new registration',
        believedThen: 'stop recorded',
        correctedBy: null,
        concerns: null,
        order: 8,
      },
    ],
    currentSummary: riDecisionSummary(),
    ...over,
  };
}

export function riStopTable(): ResearchStopTable {
  return {
    version: 'ri-stop-table/1',
    rulesVersion: 'ri-stop-rules/1',
    reopenRulesVersion: 'ri-reopen-rules/1',
    rows: [
      {
        situation: 'Duplicate',
        conclusion: 'AlreadyAnswered',
        action: 'Closed',
        trigger: 'MaterialDifference',
        conclusionAndAction: 'Already answered: close',
        triggerForFurtherWork: 'a materially different test',
      },
      {
        situation: 'OperationalInterruption',
        conclusion: 'NotAssessed',
        action: 'Waiting',
        trigger: 'CapacityRestored',
        conclusionAndAction: 'Not assessed: wait',
        triggerForFurtherWork: 'the capability returns',
      },
    ],
  };
}

export function riStopSuite(): ResearchStopSuite {
  return {
    suite: 'stop-reopen',
    version: 1,
    digest: 'abcdef0123456789abcd',
    frozenOn: '2026-12-20',
    pairs: 20,
    pairsBySituation: { Duplicate: 3, InvalidData: 3 },
    target: 20,
    exitCriterion: 'both actions correct on every pair',
  };
}

export function riT14Readiness(): T14Readiness {
  return {
    canExecute: false,
    evidence: [
      {
        item: 'ordered pre-entry stream 2013-03 → 2020-12',
        needed: 'complete',
        have: 'from 2026-12',
        available: false,
        why: 'not captured before the stream existed',
      },
      {
        item: 'acceptance-rate data 2010-01 → 2013-03',
        needed: 'present',
        have: 'present',
        available: true,
        why: 'filled-trade ledger',
      },
    ],
    planDigest: '9988776655443322110',
    planViolations: [],
  };
}
