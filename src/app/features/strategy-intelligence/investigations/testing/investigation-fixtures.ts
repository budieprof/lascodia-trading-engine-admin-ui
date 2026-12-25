/**
 * SX-6 fixtures — exact engine shapes (`types/investigation.types.ts`, feat/ri 9326a5566). Shared by the unit / component
 * specs and the E2E engine mock. Strategy #1209 is the live strategy; #1208 is its laboratory twin (same name and market)
 * that contributes nothing.
 */
import type {
  StrategyInvestigation,
  StrategyInvestigationTotals,
  StrategyTimeline,
} from '../types/investigation.types';

export const CI_URL = 'http://test/api/v1/lascodia-trading-engine/strategy-intelligence';
const T0 = '2026-12-22T09:00:00Z';

/** ExecutionCostOnly, every required piece of evidence present, actions applied within authority, the Critic agrees. */
export function ciInvestigation(p: Partial<StrategyInvestigation> = {}): StrategyInvestigation {
  return {
    id: 71,
    strategyId: 1209,
    strategyName: 'EURUSD H1 compression',
    strategySymbol: 'EURUSD',
    strategyNameState: 'named',
    researchInvestigationId: 640,
    question: 'Why has EURUSD H1 compression weakened since November?',
    askedBy: 'owner',
    askedByKind: 'Person',
    cause: 'ExecutionCostOnly',
    situation: 'ExecutionCostOnly',
    response: 'ResearchCostAssumption',
    summary:
      'Only execution costs changed: forecasts still useful, realised commission up 66.7 % over 34 fills.',
    evidenceComplete: true,
    nextBudgetKey: 'cost-assumption-update',
    state: 'ActionsApplied',
    stateReason: '2 effect(s) applied, 0 already applied',
    priorInvestigationId: 70,
    changedFromPrior: true,
    recommendationVerdict: 'Agrees',
    inputDigest: 'a1b2c3d4e5f60718293a4b5c6d7e8f90',
    investigatorVersion: 'smx-x6/1',
    asOfUtc: T0,
    knownAtUtc: T0,
    evidence: [
      {
        id: 'forecast-quality',
        requirement: 'Forecast quality held (calibration, Brier)',
        present: true,
        detail: 'Brier 0.231 vs 0.236 at admission',
        refs: ['finding:101'],
      },
      {
        id: 'execution-divergence',
        requirement: 'A material, persistent SX-5 divergence',
        present: true,
        detail: 'excess 66.7 % over 34 fills in 9 sessions',
        refs: ['divergence:61'],
      },
      {
        id: 'cost-replay',
        requirement: 'The cost-only replay explains the loss',
        present: true,
        detail: '120 decisions, exact decomposition',
        refs: [],
      },
    ],
    actions: [
      {
        kind: 'QueueResearchQuestion',
        description: 'Queue "update the cost assumption" on the strategy track',
        effectful: true,
        effectKey: 'x6:1209:ExecutionCostOnly:queue:70',
        target: null,
        outcome: 'applied',
        effectRef: 'investigation:301',
      },
      {
        kind: 'RecordProposal',
        description: 'Record the assumption-update proposal',
        effectful: false,
        effectKey: null,
        target: null,
        outcome: 'recorded',
        effectRef: null,
      },
    ],
    nextBudget: {
      selectedKey: 'cost-assumption-update',
      explanation:
        'The highest worth per unit of cost; signal work is ruled out by the held forecast quality.',
      ranked: [
        {
          key: 'signal-retest',
          title: 'Re-test the signal',
          addresses: 'SignalWeakened',
          decisionValue: 0.2,
          changeProbability: 0.1,
          computeSeconds: 7200,
          worth: 0.02,
          cost: 3,
          score: 0.0067,
          rank: 2,
          selected: false,
          explanation: 'ruled out by the diagnosis',
        },
        {
          key: 'cost-assumption-update',
          title: 'Update the cost assumption',
          addresses: 'ExecutionCostOnly',
          decisionValue: 0.6,
          changeProbability: 0.7,
          computeSeconds: 900,
          worth: 0.42,
          cost: 1.25,
          score: 0.336,
          rank: 1,
          selected: true,
          explanation: 'addresses the diagnosed cause',
        },
      ],
    },
    checks: [
      {
        id: 'forecast-held',
        question: 'Did forecast quality hold?',
        outcome: 'Passed',
        numbers: { brierNow: 0.231, brierAdmission: 0.236 },
        detail: 'within the registered band',
      },
      {
        id: 'execution-material',
        question: 'Is the execution divergence material and persistent?',
        outcome: 'Failed',
        numbers: { excess: 0.667, fills: 34, sessions: 9 },
        // UX gaps 2026-12-23: the engine's unit of each number (`DiagnosisCheckUnits`); the first check has none catalogued.
        units: { excess: 'ratio', fills: 'fills', sessions: 'sessions' },
        detail: 'over every bar',
      },
    ],
    claims: [{ claim: 'The mechanism still holds', status: 'Survived', evidence: 'forecast-held' }],
    reopenConditions: [
      {
        text: 'research stop #7 (RI-10): a new registration',
        trigger: { schema: 'ri-reopen/1', kind: 'NewRegistration' },
        stopRecordId: 7,
      },
    ],
    dataLimits: ['MT5 reports no market depth: market impact cannot be separated from slippage.'],
    changeJustification: {
      priorInvestigationId: 70,
      priorCause: 'InsufficientEvidence',
      cause: 'ExecutionCostOnly',
      changed: true,
      justified: true,
      changedChecks: [{ id: 'execution-material', before: 'NotApplicable', after: 'Failed' }],
      changedInputs: ['execution'],
      reason:
        'InsufficientEvidence → ExecutionCostOnly because execution-material: NotApplicable → Failed (inputs changed: execution)',
    },
    recommendation: {
      cause: 'ExecutionCostOnly',
      nextBudgetKey: 'cost-assumption-update',
      citedEvidence: ['execution-divergence', 'cost-replay'],
      confidence: 'medium',
      rationale: 'Forecasts held; the commission rose.',
    },
    critique: {
      version: 'smx-x6-critic/1',
      verdict: 1 as unknown as string, // the stored critique holds the enum as a NUMBER (1 = Agrees; web defaults)
      objections: [],
      summary:
        'The recommendation names the computed cause and next investigation and cites only evidence that appeared.',
    },
    inputs: { strategyId: 1209 },
    effects: [
      {
        id: 501,
        effectKey: 'x6:1209:ExecutionCostOnly:queue:70',
        kind: 'QueueResearchQuestion',
        targetRef: 'investigation:301',
        detail: 'Queued research question "update the cost assumption"',
        atUtc: T0,
      },
    ],
    ...p,
  };
}

/** EvidenceIncomplete: a required piece did not appear — nothing was done; the Critic blocked a confident wrong recommendation. */
export function ciIncomplete(p: Partial<StrategyInvestigation> = {}): StrategyInvestigation {
  return ciInvestigation({
    id: 72,
    researchInvestigationId: null,
    cause: 'SignalWeakened',
    situation: 'MechanismFailed',
    state: 'EvidenceIncomplete',
    stateReason: 'the required evidence did not all appear: no action',
    evidenceComplete: false,
    priorInvestigationId: null,
    changedFromPrior: false,
    changeJustification: null,
    recommendationVerdict: 'Blocked',
    evidence: [
      {
        id: 'mechanism-failures',
        requirement: 'Repeated failures of the predeclared conditions',
        present: false,
        detail: 'only 1 failure (needs 3)',
        refs: [],
      },
    ],
    actions: [
      {
        kind: 'QueueResearchQuestion',
        description: 'Queue a signal re-test',
        effectful: true,
        effectKey: 'x6:1209:SignalWeakened:queue:72',
        target: null,
        outcome: 'not-taken',
        effectRef: null,
      },
    ],
    nextBudget: {
      selectedKey: null,
      ranked: [],
      explanation: 'Nothing deserves the budget now: the case is incomplete.',
    },
    critique: {
      version: 'smx-x6-critic/1',
      verdict: 'Blocked',
      objections: [
        {
          check: 'unearned-confidence',
          blocking: true,
          objection: 'High confidence on an incomplete case',
          evidence: 'mechanism-failures missing',
        },
      ],
      summary: 'A blocking objection.',
    },
    effects: [],
    ...p,
  });
}

/** The stitched timeline of strategy #1209 across every area, with what the viewer may not see counted as missing. */
export function ciTimeline(p: Partial<StrategyTimeline> = {}): StrategyTimeline {
  const at = (d: number) => `2026-12-${String(10 + d).padStart(2, '0')}T09:00:00Z`;
  return {
    strategyId: 1209,
    strategyName: 'EURUSD H1 compression',
    strategySymbol: 'EURUSD',
    strategyNameState: 'named',
    investigationId: null,
    asOfUtc: null,
    entries: [
      {
        atUtc: at(0),
        area: 'strategy',
        kind: 'admission',
        ref: 'admission:12',
        summary: 'Admitted from research handoff #4',
        believedThen: 'hypothesis as stated',
        correctedBy: null,
        concerns: null,
      },
      {
        atUtc: at(1),
        area: 'studio',
        kind: 'execution',
        ref: 'action:5',
        summary: 'Studio run 88 (cost-only replay)',
        believedThen: null,
        correctedBy: null,
        concerns: 'design:4',
      },
      {
        atUtc: at(2),
        area: 'memory',
        kind: 'finding',
        ref: 'finding:101',
        summary: 'Finding #101: forecast quality held',
        believedThen: 'SupportedInScope',
        correctedBy: null,
        concerns: null,
      },
      {
        atUtc: at(3),
        area: 'designer',
        kind: 'design',
        ref: 'design:4',
        summary: 'Design #4 amends #3',
        believedThen: null,
        correctedBy: null,
        concerns: 'design:3',
      },
      {
        atUtc: at(4),
        area: 'critic',
        kind: 'critique',
        ref: 'cross-investigation:71',
        summary: 'Critic: Agrees',
        believedThen: null,
        correctedBy: null,
        concerns: null,
      },
      {
        atUtc: at(5),
        area: 'portfolio',
        kind: 'comparison',
        ref: 'comparison:91',
        summary: 'Comparison 91: Keep',
        believedThen: null,
        correctedBy: null,
        concerns: null,
      },
      {
        atUtc: at(6),
        area: 'risk',
        kind: 'protection',
        ref: 'strategy:1209',
        summary: 'Paused by drawdown protection',
        believedThen: null,
        correctedBy: null,
        concerns: null,
      },
      {
        atUtc: at(7),
        area: 'execution',
        kind: 'divergence',
        ref: 'divergence:61',
        summary: 'Commission divergence 66.7 %',
        believedThen: null,
        correctedBy: null,
        concerns: null,
      },
      {
        atUtc: at(8),
        area: 'market',
        kind: 'regime',
        ref: 'regime:EURUSD:H1',
        summary: 'Regime: range-bound',
        believedThen: null,
        correctedBy: null,
        concerns: null,
      },
    ],
    entriesByArea: {
      strategy: 1,
      investigation: 0,
      research: 0,
      studio: 1,
      memory: 1,
      designer: 1,
      critic: 1,
      portfolio: 1,
      risk: 1,
      execution: 1,
      market: 1,
    },
    researchInvestigations: [21],
    withheld: [
      '1 finding(s) hidden from this viewer',
      'research investigation hidden from this viewer',
    ],
    ...p,
  };
}

export const ciPaged = <T>(data: T[], total = data.length) => ({
  pager: {
    totalItemCount: total,
    filter: null,
    currentPage: 1,
    itemCountPerPage: 50,
    pageNo: 1,
    pageSize: 50,
  },
  data,
});

/** The engine's `totals` of `investigations/list` over the given (filtered) rows — every name present, zeros kept. */
export function ciTotals(rows: readonly StrategyInvestigation[]): StrategyInvestigationTotals {
  const by = (names: readonly string[], key: (x: StrategyInvestigation) => string) => {
    const out: Record<string, number> = Object.fromEntries(names.map((n) => [n, 0]));
    for (const x of rows) out[key(x)] = (out[key(x)] ?? 0) + 1;
    return out;
  };
  return {
    total: rows.length,
    byState: by(
      ['Diagnosed', 'ActionsApplied', 'ActionsWithheld', 'EvidenceIncomplete', 'ReportOnly'],
      (x) => String(x.state),
    ),
    byCause: by(
      [
        'NormalVariation',
        'SignalWeakened',
        'ExecutionCostOnly',
        'InputCorrected',
        'BetterOpportunitiesDisplaced',
        'InsufficientEvidence',
      ],
      (x) => String(x.cause),
    ),
  };
}
