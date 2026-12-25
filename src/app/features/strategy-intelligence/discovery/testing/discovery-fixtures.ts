/**
 * SX-1 discovery fixtures — EXACT engine shapes (feat/sx1 83b3a22ae). No Angular imports: the E2E loads this in Node.
 */
import type {
  DiscoveryAdmission,
  DiscoveryAdmissionTotals,
  DiscoveryCharge,
  DiscoveryOutcome,
  DiscoveryOutcomeTotals,
  DiscoveryQueueBudget,
  DiscoveryReopen,
  DiscoveryReport,
  DiscoveryReportContent,
  DiscoveryReportSummary,
  DiscoveryResource,
  DiscoveryRevisitCheck,
  DiscoveryStatus,
} from '../types/discovery.types';

export const DQ_URL = 'http://test/api/v1/lascodia-trading-engine/strategy-intelligence/discovery';
const T0 = '2026-12-21T09:00:00Z';
const r = (c: number, t: number, tr: number, b: number): DiscoveryResource => ({
  computeSeconds: c,
  llmTokens: t,
  trials: tr,
  exposureBuckets: b,
});

export function dqStatus(p: Partial<DiscoveryStatus> = {}): DiscoveryStatus {
  return {
    platformEnabled: true,
    enabled: true,
    mode: 'Enforce',
    source: 'policy',
    periodStartUtc: '2026-12-01T00:00:00Z',
    policyVersion: 7,
    shares: { explore: 0.2, challenge: 0.5, revisit: 0.3 },
    monthlyBudget: {
      computeSeconds: 100000,
      llmTokens: 10000000,
      trials: 1000,
      exposureBuckets: 100,
    },
    queues: [
      {
        queue: 'Explore',
        share: 0.2,
        policyVersion: 7,
        allotted: r(20000, 2000000, 200, 20),
        charged: r(5000, 500000, 50, 5),
        openReserved: r(1000, 0, 0, 0),
        headroom: r(14000, 1500000, 150, 15),
        openInvestigations: 2,
        stored: true,
      },
      {
        queue: 'Challenge',
        share: 0.5,
        policyVersion: 7,
        allotted: r(50000, 5000000, 500, 50),
        charged: r(10000, 1000000, 100, 10),
        openReserved: r(0, 0, 0, 0),
        headroom: r(40000, 4000000, 400, 40),
        openInvestigations: 1,
        stored: true,
      },
      {
        queue: 'Revisit',
        share: 0.3,
        policyVersion: 7,
        allotted: r(30000, 3000000, 300, 30),
        charged: r(30000, 3000000, 300, 30),
        openReserved: r(0, 0, 0, 0),
        headroom: r(0, 0, 0, 0),
        openInvestigations: 0,
        stored: false,
      },
    ],
    ...p,
  };
}

export function dqBudgets(): DiscoveryQueueBudget[] {
  return [
    {
      id: 11,
      periodStartUtc: '2026-12-01T00:00:00Z',
      queue: 'Explore',
      policyVersion: 7,
      share: 0.2,
      allotted: r(20000, 2000000, 200, 20),
      basis: { rule: 'largest remainder' },
      knownAtUtc: '2026-12-01T00:05:00Z',
    },
    {
      id: 12,
      periodStartUtc: '2026-12-01T00:00:00Z',
      queue: 'Explore',
      policyVersion: 6,
      share: 0.25,
      allotted: r(25000, 2500000, 250, 25),
      basis: null,
      knownAtUtc: '2026-11-01T00:05:00Z',
    },
  ];
}

export function dqAdmission(p: Partial<DiscoveryAdmission> = {}): DiscoveryAdmission {
  return {
    id: 21,
    investigationId: null,
    questionId: null,
    priorInvestigationId: 801,
    queue: 'Revisit',
    declaredQueue: 'Explore',
    decision: 'Refused',
    source: 'Framing',
    mode: 'Enforce',
    wouldRefuse: false,
    title: 'EURUSD H1 momentum, again',
    classificationReason:
      'renamed repeat of ended investigation #801 (title + decision Jaccard 0.86 ≥ 0.80): a Revisit whatever it is called; declared Explore',
    bases: [
      {
        basis: 'newData',
        verified: false,
        evidence: '12 days of closed bars after the prior window (needs 30)',
      },
      {
        basis: 'correctedAssumption',
        verified: false,
        evidence: 'no dependency flag raised after #801 ended',
      },
      {
        basis: 'materialControl',
        verified: false,
        evidence: 'control similarity 0.71 with "same session filter" (needs < 0.50)',
      },
    ],
    refusalReason:
      'unchanged revisit of #801: no verified basis (new data, corrected assumption, material control)',
    policyVersion: 7,
    periodStartUtc: '2026-12-01T00:00:00Z',
    mandateId: null,
    reservationState: 'None',
    reserved: r(0, 0, 0, 0),
    reservedAtUtc: null,
    settledAtUtc: null,
    wouldRefuseDispatch: null,
    actor: 'Agent:Director',
    knownAtUtc: T0,
    asOfUtc: null,
    ...p,
  };
}

export function dqAdmitted(p: Partial<DiscoveryAdmission> = {}): DiscoveryAdmission {
  return dqAdmission({
    id: 22,
    investigationId: 802,
    questionId: 702,
    priorInvestigationId: null,
    queue: 'Explore',
    declaredQueue: null,
    decision: 'Admitted',
    title: 'GBPJPY session breakout',
    classificationReason: 'familiarity 0.12 < 0.3: Explore',
    bases: [],
    refusalReason: null,
    mandateId: 44,
    programmeId: 7,
    reservationState: 'Reserved',
    reserved: r(1000, 0, 0, 0),
    reservedAtUtc: T0,
    ...p,
  });
}

const count = <T>(rows: readonly T[], names: readonly string[], key: (x: T) => string) => {
  const out: Record<string, number> = Object.fromEntries(names.map((n) => [n, 0]));
  for (const x of rows) out[key(x)] = (out[key(x)] ?? 0) + 1;
  return out;
};

/** The engine's `totals` of `admissions/list` over the given (filtered) rows — every name present, zeros kept. */
export function dqAdmissionTotals(rows: readonly DiscoveryAdmission[]): DiscoveryAdmissionTotals {
  return {
    total: rows.length,
    byDecision: count(rows, ['Admitted', 'Refused'], (a) => String(a.decision)),
    byQueue: count(rows, ['Explore', 'Challenge', 'Revisit'], (a) => String(a.queue)),
    wouldRefuse: rows.filter((a) => a.wouldRefuse).length,
  };
}

/** The engine's `totals` of `outcomes/list` over the given (filtered) rows. */
export function dqOutcomeTotals(rows: readonly DiscoveryOutcome[]): DiscoveryOutcomeTotals {
  return {
    total: rows.length,
    byKind: count(
      rows,
      [
        'Supported',
        'RuledOut',
        'Inconclusive',
        'NoDecisionChange',
        'Unanswerable',
        'Stopped',
        'Refused',
        'ConfirmationRequested',
        'Amended',
      ],
      (o) => String(o.kind),
    ),
    byQueue: count(rows, ['Explore', 'Challenge', 'Revisit'], (o) => String(o.queue)),
  };
}

export function dqCharge(p: Partial<DiscoveryCharge> = {}): DiscoveryCharge {
  return {
    id: 31,
    queue: 'Explore',
    investigationId: 802,
    mandateId: 44,
    sourceKind: 'Exposure',
    sourceKey: 'exposure:9001',
    attribution: 'question mandate #44 → investigation #802',
    programmeId: 7,
    periodStartUtc: '2026-12-01T00:00:00Z',
    amount: r(0, 0, 4, 1),
    outcomesVisible: true,
    symbol: 'GBPJPY',
    timeframe: 'H1',
    outcomeFamily: 'strategy-backtest:H1',
    freshnessReportOnly: false,
    queueReportOnly: false,
    note: null,
    occurredAtUtc: T0,
    knownAtUtc: T0,
    ...p,
  };
}

export function dqOutcome(p: Partial<DiscoveryOutcome> = {}): DiscoveryOutcome {
  return {
    id: 41,
    investigationId: 799,
    questionId: 699,
    queue: 'Challenge',
    kind: 'RuledOut',
    investigationOutcome: 'Rejected',
    findingId: 899,
    evidenceState: 'RejectedInScope',
    title: 'USDJPY carry survives costs ×2',
    statement: 'the carry edge disappears at cost ×2',
    reopenCondition: 'a cheaper venue for USDJPY',
    reason: null,
    variantsRun: 6,
    handoffId: null,
    strategyId: null,
    spent: r(4000, 300000, 24, 3),
    attempts: 1,
    periodStartUtc: '2026-12-01T00:00:00Z',
    endedAtUtc: T0,
    knownAtUtc: T0,
    ...p,
  };
}

export function dqReopen(p: Partial<DiscoveryReopen> = {}): DiscoveryReopen {
  return {
    id: 51,
    priorInvestigationId: 799,
    correctionKey: 'flag:301',
    dependencyFlagId: 301,
    findingId: 899,
    decision: 'Reopened',
    reopenedInvestigationId: 805,
    reason: 'material: the decisive finding depended on a feed corrected after #799 ended',
    correctionRaisedAtUtc: T0,
    knownAtUtc: T0,
    ...p,
  };
}

export function dqRevisitCheck(p: Partial<DiscoveryRevisitCheck> = {}): DiscoveryRevisitCheck {
  return {
    priorInvestigationId: 801,
    priorEnded: true,
    wouldAdmit: true,
    bases: [
      {
        basis: 'newData',
        verified: true,
        evidence: '41 days of closed bars after the prior window; 2026-12 untouched',
      },
      { basis: 'correctedAssumption', verified: false, evidence: 'no correction after #801 ended' },
      { basis: 'materialControl', verified: false, evidence: 'no control given' },
    ],
    refusalReason: null,
    ...p,
  };
}

export function dqReportSummary(p: Partial<DiscoveryReportSummary> = {}): DiscoveryReportSummary {
  return {
    id: 61,
    periodStartUtc: '2026-11-01T00:00:00Z',
    periodEndUtc: '2026-12-01T00:00:00Z',
    version: 2,
    admissions: 0,
    noAdmissions: true,
    investigationsEnded: 3,
    ruledOut: 1,
    uncertain: 1,
    furtherSpendingWouldHelp: false,
    summary: 'No strategy admitted; one idea ruled out, one inconclusive with fresh history left.',
    mode: 'Enforce',
    policyVersion: 7,
    generatedBy: 'engine',
    generatedAtUtc: '2026-12-01T06:00:00Z',
    knownAtUtc: '2026-12-01T06:00:00Z',
    ...p,
  };
}

export function dqReportContent(p: Partial<DiscoveryReportContent> = {}): DiscoveryReportContent {
  return {
    periodStartUtc: '2026-11-01T00:00:00Z',
    periodEndUtc: '2026-12-01T00:00:00Z',
    policyVersion: 7,
    mode: 'Enforce',
    knownAtUtc: '2026-12-01T06:00:00Z',
    admissions: 0,
    noAdmissions: true,
    admissionsNote: 'Zero admissions is a valid outcome: the ideas tried were recorded.',
    admittedStrategies: [],
    queues: [
      {
        queue: 'Explore',
        share: 0.2,
        allotted: r(20000, 2000000, 200, 20),
        charged: r(5000, 500000, 50, 5),
        openReserved: r(0, 0, 0, 0),
        headroom: r(15000, 1500000, 150, 15),
        computeUtilisation: 0.25,
        admitted: 2,
        refused: 0,
        wouldRefuse: 0,
        ended: 2,
        open: 0,
        outcomes: { Inconclusive: 1, RuledOut: 1 },
        searches: 6,
        refusedAttempts: 1,
        freshnessReportOnlyCharges: 0,
        deferredForBudget: 0,
        wouldHelp: false,
        spendingReasons: ['headroom left: spending was not the constraint'],
      },
    ],
    investigationsEnded: 3,
    ruledOutCount: 1,
    ruledOut: [
      {
        investigationId: 799,
        queue: 'Challenge',
        findingId: 899,
        title: 'USDJPY carry survives costs ×2',
        statement: 'the carry edge disappears at cost ×2',
        evidenceState: 'RejectedInScope',
        reopenCondition: 'a cheaper venue',
        variantsRun: 6,
      },
    ],
    uncertainCount: 1,
    uncertainty: [
      {
        investigationId: 798,
        queue: 'Explore',
        why: 'too few decisions',
        evidenceState: 'Inconclusive',
        smallestNextObservation: '20 more decisions',
        instrument: 'EURUSD H1',
        freshHistoryRemains: true,
      },
    ],
    refusedRevisitCount: 1,
    refusedRevisits: [
      {
        admissionId: 21,
        priorInvestigationId: 801,
        title: 'EURUSD H1 momentum, again',
        reason: 'unchanged revisit',
        enforced: true,
        atUtc: T0,
      },
    ],
    reopens: [],
    preserved: {
      findingsRecorded: 3,
      negativeFindings: 1,
      inconclusiveFindings: 1,
      variantsRun: 14,
      exposuresCharged: 9,
      trialsCharged: 40,
      historyBucketsCharged: 6,
      exposuresOutsideQueues: 2,
      trialsOutsideQueues: 5,
      freshHistory: [
        {
          symbol: 'EURUSD',
          family: 'strategy-backtest:H1',
          untouched: 3,
          developmentUsed: 8,
          spent: 1,
        },
      ],
    },
    furtherSpendingWouldHelp: false,
    furtherSpending: 'no queue was budget-limited',
    limits: ['Counts searches made by research agents under mandates.'],
    summary: 'No strategy admitted; one idea ruled out, one inconclusive with fresh history left.',
    ...p,
  };
}

export function dqReport(p: Partial<DiscoveryReport> = {}): DiscoveryReport {
  return {
    report: dqReportSummary(),
    content: dqReportContent(),
    contentDigest: 'abcdef0123456789',
    stored: true,
    ...p,
  };
}
