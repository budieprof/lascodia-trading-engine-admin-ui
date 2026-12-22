/**
 * Roadmap P2 "compare from a frozen start" and the PI-3 stress re-simulation fixtures — exact engine shapes (final: feat/ri 2da30212e; first on feat/pi-p2
 * f6b1c4020: `FrozenStartEvidence.cs`, `ComparisonDecisionRule`, `FillProvenance`, `StressReSimulation`). The account bridge is
 * the roadmap's acceptance example: Keep $12,000; the proposal ends at $11,200 = −800 = +4,800 − 1,300 − 4,300.
 */
import { piAlternative, piComparison, piDivergence } from './pi-fixtures';
import { piStressRun } from './pi-author-fixtures';
import type {
  AccountBridgePayload,
  ComparisonDecisionPayload,
  ComparisonResidualsPayload,
  FrozenTermsEnvelopePayload,
  JointInteractionPayload,
  NextObservationPayload,
  PortfolioComparisonDto,
  PortfolioDivergenceDto,
} from '../types/pi-compare.types';
import type {
  PortfolioStressRunDto,
  StressScenarioSimulationPayload,
} from '../types/pi-author.types';

const T0 = '2026-12-01T00:00:00Z';

export function p2Bridge(p: Partial<AccountBridgePayload> = {}): AccountBridgePayload {
  return {
    ordinal: 3,
    alternative: 'Add S2, fund by cutting S1',
    role: 'Proposal',
    control: 'Cut S1, leave unused',
    keep: 12000,
    candidateGain: 4800,
    fundingCost: -1300,
    displacement: -4300,
    residual: 0,
    result: 11200,
    differenceFromKeep: -800,
    equation: '−800 = +4,800 − 1,300 − 4,300',
    reconstructed: true,
    displacementExplained: { residual: 0 },
    firstCollision: 'opp-17',
    firstCollisionAtUtc: '2026-10-02T14:00:00Z',
    displacedTrades: ['opp-17', 'opp-22'],
    chains: ['opp-17 → opp-19'],
    version: 'pi-account-bridge/1',
    ...p,
  };
}

export const P2_BRIDGES: AccountBridgePayload[] = [
  {
    ordinal: 1,
    alternative: 'Keep',
    role: 'Incumbent',
    keep: 12000,
    candidateGain: 0,
    fundingCost: 0,
    displacement: 0,
    residual: 0,
    result: 12000,
    equation: '+0',
    reconstructed: true,
  },
  {
    ordinal: 2,
    alternative: 'Cut S1, leave unused',
    role: 'ReduceControl',
    keep: 12000,
    candidateGain: 0,
    fundingCost: -1300,
    displacement: 0,
    residual: 0,
    result: 10700,
    equation: '−1,300',
    reconstructed: true,
  },
  p2Bridge(),
];

export function p2Interaction(p: Partial<JointInteractionPayload> = {}): JointInteractionPayload {
  return {
    jointGroupKey: 'joint:S1+S3',
    members: ['S1', 'S3'],
    jointRemovalEffect: 900,
    singleRemovalEffects: { S1: 1300, S3: 200 },
    sumOfSingleRemovals: 1500,
    interaction: -600,
    additive: false,
    decisions: [
      {
        opportunityId: 'opp-31',
        memberKey: 'S2',
        atUtc: '2026-10-10T09:00:00Z',
        jointEffect: -400,
        sumOfSingleEffects: 200,
        singleEffects: { S1: 100, S3: 100 },
        interaction: -600,
        explanation:
          'opp-31 (S2, 2026-10-10 09:00 UTC): the capacity one removal frees is used, or lost, only once',
      },
    ],
    residual: 0,
    note: 'non-additive: removing S1 + S3 together costs +900 against +1,500 summed over the single removals — never add the single figures',
    ...p,
  };
}

export function p2NextObservation(p: Partial<NextObservationPayload> = {}): NextObservationPayload {
  return {
    alternative: 'Add S2, fund by cutting S1',
    episodesObserved: 1,
    episodesRequired: 2,
    additionalEpisodes: 1,
    members: ['S2'],
    memberOpportunitiesInWindow: 10,
    windowDays: 91,
    expectedDays: 10,
    notBeforeUtc: T0,
    what: '1 more independent difference episode(s) — a decision of S2 that this alternative and its comparison path decide differently',
    ...p,
  };
}

export function p2FrozenTerms(
  p: Partial<FrozenTermsEnvelopePayload> = {},
): FrozenTermsEnvelopePayload {
  return {
    version: 'pi-frozen-terms/1',
    digest: 'f0f0f0f0a1b2c3d4e5f6',
    terms: {
      startStateDigest: 'abc123def4567890',
      atUtc: '2026-09-01T00:00:00Z',
      currency: 'USD',
      balance: 100000,
      positionKeys: ['pos-1'],
      pendingOrderKeys: [],
      rulesVersion: 2,
      informationCutoffUtc: '2026-09-01T00:00:00Z',
      costModelKey: 'cm:v4:acct-7',
      costModelIsAccounts: true,
      objectiveVersion: 3,
      alternatives: [
        {
          ordinal: 1,
          label: 'Keep',
          kind: 'Keep',
          role: 'Incumbent',
          fundingKind: null,
          fundingCuts: [],
          fundingDescription: null,
          collisionPriority: null,
          policyHash: 'p1',
          startEquity: 100000,
          ruleSetVersion: 2,
          costModelKey: 'cm:v4:acct-7',
        },
        {
          ordinal: 3,
          label: 'Add S2, fund by cutting S1',
          kind: 'AddSubstitute',
          role: 'Proposal',
          fundingKind: 'ReduceMember',
          fundingCuts: [{ memberKey: 'S1' }],
          fundingDescription: 'cut S1 by 50 %',
          collisionPriority: 'IncumbentFirst',
          policyHash: 'p3',
          startEquity: 100000,
          ruleSetVersion: 2,
          costModelKey: 'cm:v4:acct-7',
        },
      ],
      problems: [],
    },
    ...p,
  };
}

export function p2Residuals(
  p: Partial<ComparisonResidualsPayload> = {},
): ComparisonResidualsPayload {
  return {
    bridges: P2_BRIDGES,
    interactions: [p2Interaction()],
    sufficiency: [
      {
        ordinal: 3,
        alternative: 'Add S2, fund by cutting S1',
        keepEpisodes: 1,
        controlEpisodes: 1,
        required: 2,
        basis:
          '1 independent episode(s) against Keep, 1 against the reduce control (at least 2 needed for a verdict)',
        next: p2NextObservation(),
        version: 'pi-evidence-sufficiency/1',
      },
    ],
    ...p,
  };
}

/** A comparison DEFERRED for want of evidence: every judged proposal is InsufficientEvidence, Defer is Chosen. */
export function p2DeferredDecision(
  p: Partial<ComparisonDecisionPayload> = {},
): ComparisonDecisionPayload {
  return {
    disposition: 'Defer',
    summary: 'Defer: insufficient evidence for a verdict.',
    reasons: [
      'insufficient evidence: no alternative has the 2 independent episodes a verdict needs',
    ],
    alternatives: [
      { ordinal: 1, label: 'Keep', kind: 'Keep', role: 'Incumbent', verdict: 'Kept' },
      {
        ordinal: 3,
        label: 'Add S2, fund by cutting S1',
        kind: 'AddSubstitute',
        role: 'Proposal',
        verdict: 'InsufficientEvidence',
      },
      { ordinal: 4, label: 'Defer', kind: 'Defer', role: 'DeferOption', verdict: 'Chosen' },
    ],
    insufficientEvidence: [p2NextObservation()],
    nextObservation: p2NextObservation(),
    ...p,
  };
}

export function p2Comparison(p: Partial<PortfolioComparisonDto> = {}): PortfolioComparisonDto {
  const base = piComparison();
  return {
    ...base,
    status: 'Deferred',
    residualsJson: JSON.stringify(p2Residuals()),
    frozenTermsJson: JSON.stringify(p2FrozenTerms()),
    decisionJson: JSON.stringify(p2DeferredDecision()),
    alternatives: base.alternatives.map((a) => ({
      ...piAlternative(a),
      recordedFills: 12,
      hypotheticalFills: a.kind === 'Keep' ? 0 : 3,
    })),
    ...p,
  };
}

export function p2Divergence(p: Partial<PortfolioDivergenceDto> = {}): PortfolioDivergenceDto {
  return piDivergence({
    baselineFill: 'Recorded',
    alternativeFill: 'Hypothetical',
    alternativeFillBasis: 'resized: recorded 10 lots, replayed 5',
    ...p,
  });
}

export const P2_SCENARIO_SIM: StressScenarioSimulationPayload = {
  ordinal: 0,
  scenario: 'capacity × 0.5',
  kind: 'ReducedCapacity',
  mode: 'StoredStream',
  reason: 'the comparison ran on StoredPrediction: nothing to re-simulate',
  engineChanges: [],
};

/** feat/ri 2da30212e: a delayed-fill stress without a bar source falls back to the stored stream, with that reason. */
export const P2_NO_BAR_SIM: StressScenarioSimulationPayload = {
  ordinal: 0,
  scenario: 'capacity × 0.5',
  kind: 'ReducedCapacity',
  // feat/ri 16180fd31: its own mode (the reason text is kept, never matched)
  mode: 'NoBarSource',
  reason: 'no bar source for the delayed-fill model: the stored stream is stressed',
  engineChanges: [],
};

export const P2_RESIMULATED_SIM: StressScenarioSimulationPayload = {
  ordinal: 0,
  scenario: 'capacity × 0.5',
  kind: 'ReducedCapacity',
  mode: 'ReSimulated',
  reason: null,
  engineChanges: [
    'the shared account\u2019s caps re-run: slots 1, open risk 2% of equity, margin use 30% of equity (the binding keys Capacity:MaxConcurrentPositions / Capacity:MaxOpenRisk / Capacity:Margin)',
  ],
};

/** A reduced-capacity run whose binding is the OPEN-RISK cap (`Capacity:MaxOpenRisk`), the policy alternative bound by margin. */
export function p2CapacityRun(p: Partial<PortfolioStressRunDto> = {}): PortfolioStressRunDto {
  const run = p2StressRun({
    id: 67,
    simulationMode: 'ReSimulated',
    simulationReason: null,
    simulation: [P2_RESIMULATED_SIM],
  });
  const entries = JSON.parse(JSON.stringify(run.bindingConstraints ?? [])) as {
    binding: {
      constraint: string;
      constraintKey: string;
      alternatives: { constraint: string; constraintKey: string }[];
    };
  }[];
  for (const e of entries) {
    e.binding.constraint = 'MaxOpenRisk';
    e.binding.constraintKey = 'Capacity:MaxOpenRisk';
    e.binding.alternatives[0].constraint = 'MaxOpenRisk';
    e.binding.alternatives[0].constraintKey = 'Capacity:MaxOpenRisk';
    if (e.binding.alternatives[1]) {
      e.binding.alternatives[1].constraint = 'Margin';
      e.binding.alternatives[1].constraintKey = 'Capacity:Margin';
    }
  }
  return {
    ...run,
    bindingConstraints: entries as unknown as PortfolioStressRunDto['bindingConstraints'],
    ...p,
  };
}

/** A stress run with its simulation mode and reason; every stressed fill hypothetical. */
export function p2StressRun(p: Partial<PortfolioStressRunDto> = {}): PortfolioStressRunDto {
  const run = piStressRun();
  const result = JSON.parse(JSON.stringify(run.result)) as {
    scenarios: { alternatives: Record<string, unknown>[] }[];
  };
  for (const s of result.scenarios)
    for (const a of s.alternatives) {
      a['recordedFills'] = 0;
      a['hypotheticalFills'] = 4;
      a['simulator'] = 'StoredPrediction';
    }
  return {
    ...run,
    result,
    simulationMode: 'StoredStream',
    simulationReason: 'the comparison ran on StoredPrediction: nothing to re-simulate',
    simulation: [P2_SCENARIO_SIM],
    ...p,
  };
}
