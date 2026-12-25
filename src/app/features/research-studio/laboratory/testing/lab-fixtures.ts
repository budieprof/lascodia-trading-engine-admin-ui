/**
 * Alpha Research Laboratory fixtures in WIRE shape (what the engine is assumed to send, `types/lab.types.ts` *Wire):
 * stored JSON columns in their writer's PascalCase (LW-B's / LW-D's C# records) and as JSON text where a real column
 * would be text, so the specs and the e2e mock exercise `model/lab-wire.ts` the way LW-F's API will.
 * Shared by the component specs and `e2e/support/alpha-lab-engine.ts` (no Angular imports).
 */
import type {
  LabAttributionWire,
  LabCalibrationRunWire,
  LabCoalitionWire,
  LabInvestigationSummaryWire,
  LabInvestigationWire,
  LabSettingsWire,
  LabSyntheticSetWire,
  LabTrialWire,
} from '../types/lab.types';

export const LAB_URL = 'http://test/api/v1/lascodia-trading-engine/alpha-lab';

const ALL = {
  enabled: true,
  attributionEnabled: true,
  syntheticLabEnabled: true,
  calibrationEnabled: true,
  investigationsEnabled: true,
  autoAttributeOnNoSurvivor: false,
};

/** The shipped state: every switch off on the platform and for the organisation. */
export function labSettingsOff(over: Partial<LabSettingsWire> = {}): LabSettingsWire {
  const off = {
    enabled: false,
    attributionEnabled: false,
    syntheticLabEnabled: false,
    calibrationEnabled: false,
    investigationsEnabled: false,
    autoAttributeOnNoSurvivor: false,
  };
  return {
    tenantId: 1,
    ...off,
    organisationPaused: false,
    platformEnabled: false,
    workerEnabled: false,
    effective: { ...off },
    platform: { ...off },
    maxActiveInvestigationsPerOrganisation: 1,
    version: 3,
    ...over,
  };
}

export function labSettingsOn(over: Partial<LabSettingsWire> = {}): LabSettingsWire {
  return {
    ...labSettingsOff(),
    ...ALL,
    platformEnabled: true,
    workerEnabled: true,
    effective: { ...ALL },
    platform: { ...ALL, autoAttributeOnNoSurvivor: true },
    ...over,
  };
}

export function labSummary(
  over: Partial<LabInvestigationSummaryWire> = {},
): LabInvestigationSummaryWire {
  return {
    id: 21,
    questionId: 41,
    questionTitle: 'Does the Tokyo-close drift survive costs on USDJPY H1?',
    kind: 'FailureAttribution',
    subjectKind: 'Attempt',
    subjectId: 905,
    trigger: 'NoSurvivor',
    status: 'Completed',
    outcome: 'PredictiveButUneconomic',
    outcomeReason: 'Idealised interval above the minimum gain; realistic below it.',
    trialCount: 64,
    computeSeconds: 1810,
    llmTokens: 0,
    elapsedSeconds: 2400,
    mandateId: 5,
    remainingTrials: 136,
    remainingComputeSeconds: 7200,
    budgetState: 'Available',
    closestPriorFindingId: null,
    closestPriorState: 'Fresh',
    closestPriorSummary: 'No visible precedent covers the whole question.',
    createdAtUtc: '2026-12-23T08:00:00Z',
    updatedAtUtc: '2026-12-23T08:40:00Z',
    ...over,
  };
}

export function labRunningSummary(): LabInvestigationSummaryWire {
  return labSummary({
    id: 22,
    questionId: 42,
    questionTitle: 'How often does sd-eval/2 recover a 4-pip effect?',
    kind: 'Calibration',
    subjectKind: 'CalibrationRun',
    subjectId: 3,
    trigger: 'Agent',
    status: 'Running',
    outcome: null,
    outcomeReason: null,
    trialCount: 410,
    // A running investigation has budget left and passed the freshness check (a duplicate is refused, never run).
    budgetState: 'Available',
    remainingTrials: 90,
    remainingComputeSeconds: 3600,
    closestPriorFindingId: 77,
    closestPriorSummary: 'sd-eval/1 recovered 8-pip effects at 250 episodes',
    closestPriorState: 'Fresh',
  });
}

/** #23: a completed calibration whose mandate spent its whole budget (the exhausted-budget chip). */
export function labExhaustedSummary(): LabInvestigationSummaryWire {
  return labSummary({
    id: 23,
    questionId: 43,
    questionTitle: 'Does sd-eval/2 keep false admissions under the bar at 40 episodes?',
    kind: 'Calibration',
    subjectKind: 'CalibrationRun',
    subjectId: 4,
    trigger: 'Schedule',
    status: 'Completed',
    outcome: 'PreciseNegative',
    outcomeReason: 'The realistic interval sits below the minimum gain.',
    trialCount: 500,
    budgetState: 'Exhausted',
    remainingTrials: 0,
    remainingComputeSeconds: 0,
    closestPriorFindingId: null,
    closestPriorSummary: 'No visible precedent covers the whole question.',
    closestPriorState: 'Fresh',
  });
}

export function labInvestigation(over: Partial<LabInvestigationWire> = {}): LabInvestigationWire {
  return {
    ...labSummary(),
    designRecordId: 12,
    // LW-F `AlphaLabInvestigationDto` JSON values, in the engine's web (camelCase) casing.
    counterEvidence: {
      claim: 'Predictive but uneconomic: costs eat the effect.',
      against: 'With spread at half the model the realistic value would clear the minimum gain.',
      details: ['Spread share is 71% of the total change', 'Only 46 independent episodes'],
      schema: 'lab-counter-evidence/1',
    },
    duplicateCheck: {
      fresh: true,
      duplicateOf: null,
      reason: 'No visible precedent covers the whole question.',
      considered: [
        {
          key: 'finding:77',
          source: 'memory',
          duplicate: false,
          verdict: 'a different session window',
        },
      ],
      rules: 'ri-stop-rules/1',
      schema: 'lab-duplicate-check/1',
    },
    outcomeFacts: {
      facts: {
        minimumUsefulGainR: 0.05,
        idealised: {
          estimate: 0.21,
          lower: 0.09,
          upper: 0.33,
          units: 46,
          method: 'moving-block bootstrap',
        },
        realistic: {
          estimate: -0.04,
          lower: -0.15,
          upper: 0.02,
          units: 46,
          method: 'moving-block bootstrap',
        },
        independentEpisodes: 46,
        minimumEpisodes: 30,
        operational: 'None',
        operationalDetail: null,
        largestCostStep: 'spread',
        largestCostShare: -0.178,
        lossStage: 'CostSurvival',
        missing: null,
        schema: 'lab-outcome/1',
      },
      rule: 'idealised interval above the minimum gain, realistic below it',
      rules: 'lab-outcome-rules/1',
      scope: null,
    },
    // An `ri-reopen/1` trigger: no single text field.
    reopenCondition: {
      schema: 'ri-reopen/1',
      kind: 'FailedAdoption',
      subjects: ['question:41'],
      materialDimensions: ['execution'],
      assumption: 'the engine spread model',
      requiresAuthority: true,
    },
    stopRecordId: 301,
    stopRecordState: 'Linked',
    findingId: 88,
    findingState: 'Linked',
    attributionIds: [7],
    calibrationRunIds: [],
    createdByActor: 'AlphaLabWorker',
    version: 4,
    ...over,
  };
}

export function labRunningInvestigation(): LabInvestigationWire {
  return labInvestigation({
    ...labRunningSummary(),
    counterEvidence: null,
    outcomeFacts: null,
    reopenCondition: null,
    stopRecordId: null,
    stopRecordState: 'None',
    findingId: null,
    findingState: 'None',
    attributionIds: [],
    calibrationRunIds: [3],
  });
}

/**
 * #21's 64 coalition trials (ids 5001–5064, one per coalition mask; the engine pages them at 50). Trial #5003 (mask 2)
 * FAILED — it is still a trial; its coalition therefore has no value.
 */
export function labTrials(): LabTrialWire[] {
  const base = {
    investigationId: 21,
    kind: 'AttributionCoalition',
    subjectKey: 'design:31',
    familyKey: 'usdjpy-h1-tokyo-close',
    symbol: 'USDJPY',
    timeframe: 'H1',
    fromUtc: '2024-01-01T00:00:00Z',
    toUtc: '2025-06-30T23:00:00Z',
    outcomeFamily: 'mean-r',
    purpose: 'Development',
  };
  const stamp = (mask: number) =>
    new Date(Date.UTC(2026, 11, 23, 8, 2) + mask * 30_000).toISOString().replace('.000', '');
  return Array.from({ length: 64 }, (_, mask): LabTrialWire => {
    if (mask === 0)
      return {
        ...base,
        id: 5001,
        variantJson: JSON.stringify({ schema: 'lab-variant/1', mask: 0, present: [] }),
        resultDigest: 'ab12cd34ef56ab12cd34',
        computeSeconds: 28,
        exposureProducerKey: 'lab:21:coalition:0',
        strategyTrialId: 9101,
        recordedAtUtc: stamp(0),
        ledgerState: 'AwaitingBackfill',
      };
    if (mask === 2)
      return {
        id: 5003,
        investigationId: 21,
        kind: 'AttributionCoalition',
        market: 'Real',
        symbol: 'USDJPY',
        timeframe: 'H1',
        variant: { mask: 2 },
        failure: 'The replay timed out after 600 s.',
        computeSeconds: 600,
        exposureProducerKey: 'lab:21:coalition:2',
        recordedAtUtc: stamp(2),
        ledgerState: 'Captured',
      };
    return {
      ...base,
      id: 5001 + mask,
      variantJson: { mask },
      resultDigest: `ff00ee11dd22cc33bb${String(mask).padStart(2, '0')}`,
      computeSeconds: 30 + (mask % 5),
      exposureProducerKey: `lab:21:coalition:${mask}`,
      strategyTrialId: 9101 + mask,
      recordedAtUtc: stamp(mask),
      ledgerState: 'Captured',
    };
  });
}

const PLAYERS = ['commission', 'entry', 'exit', 'slippage', 'spread', 'stop'];

export function labAttribution(over: Partial<LabAttributionWire> = {}): LabAttributionWire {
  return {
    attributionId: 7,
    investigationId: 21,
    status: 'Completed',
    designId: 31,
    sourceHash: '9f8e7d6c5b4a39281706',
    attemptId: 905,
    strategyId: null,
    windowFromUtc: '2024-01-01T00:00:00Z',
    windowToUtc: '2025-06-30T23:00:00Z',
    interventionSetVersion: 'lab-interventions/1',
    interventionsJson: JSON.stringify({
      Version: 'lab-interventions/1',
      Players: PLAYERS.map((p) => ({
        Id: p,
        Group: 'Execution',
        Idealised: 'absent',
        Realistic: 'present',
        ImplementedThrough: 'DiscoveryStress',
      })),
      Missing: [],
      EntryDelayBars: 1,
      ReferenceRiskBasis: 'stop distance',
    }),
    opportunityCount: 412,
    referenceRisk: 1,
    idealisedValue: '0.210000000000',
    realisticValue: '-0.040000000000',
    sharesJson: JSON.stringify({
      Method: 'exact-shapley/1',
      Shares: [
        {
          Player: 'spread',
          Value: -0.178,
          MinMarginal: -0.2,
          MaxMarginal: -0.15,
          SingleStep: -0.19,
        },
        {
          Player: 'entry',
          Value: -0.041,
          MinMarginal: -0.06,
          MaxMarginal: -0.02,
          SingleStep: -0.05,
        },
        {
          Player: 'commission',
          Value: -0.021,
          MinMarginal: -0.021,
          MaxMarginal: -0.021,
          SingleStep: -0.021,
        },
        {
          Player: 'slippage',
          Value: -0.012,
          MinMarginal: -0.02,
          MaxMarginal: -0.005,
          SingleStep: -0.01,
        },
        { Player: 'stop', Value: 0.004, MinMarginal: -0.01, MaxMarginal: 0.02, SingleStep: 0.003 },
        {
          Player: 'exit',
          Value: -0.002,
          MinMarginal: -0.01,
          MaxMarginal: 0.004,
          SingleStep: -0.001,
        },
      ],
      Total: -0.25,
      InteractionResidual: 0.019,
      EfficiencyError: 0.0000000000004,
      EfficiencyTolerance: 0.000000001,
      WithinTolerance: true,
    }),
    firstLossJson: JSON.stringify({
      Schema: 'lab-first-loss/1',
      Stage: 'CostSurvival',
      Rule: 'idealised earns, realistic loses',
      ResponsibleStep: 'spread',
      FirstFillDivergenceUtc: '2024-01-03T00:00:00Z',
      FillDivergenceCause: 'entry price moved by the spread',
      OpportunityId: 'sig-118',
      FirstDivergenceLabel: 'Fill price differs',
      Chain: [
        // PI `ChainLink`
        {
          Sequence: 1,
          Kind: 'Next entry blocked',
          AtUtc: '2024-01-03T05:00:00Z',
          OpportunityId: 'sig-119',
          MemberKey: 'design:31',
          NetEffect: -0.05,
          Mechanism: 'position still open',
        },
      ],
      Residual: 0.001,
      ResidualExplained: true,
      UnmatchedLabels: [],
      Trace: 'k1-classify/2',
    }),
    // LW-F `AlphaLabAttributionLinksDto`: each section `{ hidden, hiddenReason, content }`.
    links: {
      executionChains: { hidden: false, hiddenReason: null, content: null },
      portfolioDivergences: { hidden: true, hiddenReason: 'needs portfolio.read', content: null },
      crossInvestigation: { hidden: false, hiddenReason: null, content: null },
      sdComparison: {
        hidden: false,
        hiddenReason: null,
        content:
          'strategy-discovery/designs/31/compare/30?fromUtc=2024-01-01T00:00:00Z&toUtc=2025-06-30T23:00:00Z',
      },
      discoveryHandoffId: null,
    },
    hiddenSections: ['portfolioDivergences'],
    lossStage: 'CostSurvival',
    knownRuleMatch: true,
    refusalJson: null,
    ...over,
  };
}

export function labCoalitions(): LabCoalitionWire[] {
  return Array.from({ length: 64 }, (_, mask) => ({
    mask,
    present: PLAYERS.filter((_, i) => (mask & (1 << i)) !== 0),
    designId: 31,
    // Mask 2's replay (trial #5003) failed: the coalition has no value.
    value: mask === 2 ? null : Number((0.21 - mask * 0.0039).toFixed(6)),
    trades: mask === 2 ? null : 400 - (mask % 7),
    trialId: 5001 + mask,
    replayed: false,
  }));
}

/** LW-F `AlphaLabCoalitionsDto`: the stored coalitions wrapped with their attribution. */
export function labCoalitionsDto(): {
  attributionId: number;
  interventionSetVersion: string;
  coalitions: LabCoalitionWire[];
} {
  return {
    attributionId: 7,
    interventionSetVersion: 'lab-interventions/1',
    coalitions: labCoalitions(),
  };
}

/** LW-F `GET synthetic-sets`: a page of summaries (a count of markets, no specs). */
export function labSyntheticSetSummaries(): LabSyntheticSetWire[] {
  return [
    {
      id: 3,
      name: 'lab-calibration-grid-v1',
      platform: true,
      generatorVersion: 'sd-synthetic/2',
      caseCount: 2,
      answerKeyDigest: 'a11ce5ea1ed0123456789abcdef',
      seedNamespace: 'lab-calibration/1',
      purpose: 'Calibration',
      frozenAtUtc: '2026-12-22T00:00:00Z',
    },
  ];
}

export function labSyntheticSets(): LabSyntheticSetWire[] {
  return [
    {
      id: 3,
      platform: true,
      caseCount: 2,
      name: 'lab-calibration-grid-v1',
      generatorVersion: 'sd-synthetic/2',
      // `lab-synthetic-set/1`. StrengthPips is NOT an engine field: it is here to prove the console drops an answer-like field.
      specs: {
        schema: 'lab-synthetic-set/1',
        cases: [
          {
            caseId: 'LC-0001',
            symbol: 'ZAAUSD',
            timeframe: 'H1',
            startUtc: '2020-01-01T00:00:00Z',
            bars: 8760,
            candles: 8760,
            strengthPips: 4,
          },
          {
            caseId: 'LC-0002',
            symbol: 'ZABUSD',
            timeframe: 'H1',
            startUtc: '2020-01-01T00:00:00Z',
            bars: 8760,
            candles: 8712,
          },
        ],
      },
      specDigests: { 'LC-0001': 'd1d1d1d1d1d1', 'LC-0002': 'd2d2d2d2d2d2' },
      answerKeyDigest: 'a11ce5ea1ed0123456789abcdef',
      seedNamespace: 'lab-calibration/1',
      purpose: 'Calibration',
      frozenAtUtc: '2026-12-22T00:00:00Z',
    },
  ];
}

const STRENGTHS = [2, 4, 8, 12];
const EPISODES = [40, 100, 250];
const KS = [1, 10, 50];

export function labCalibration(over: Partial<LabCalibrationRunWire> = {}): LabCalibrationRunWire {
  const proto = (name: string, worst: number) => ({
    Protocol: name,
    Cells: STRENGTHS.flatMap((s) =>
      EPISODES.flatMap((e) =>
        KS.map((k) => {
          const pos = Math.min(10, Math.round((s * e) / 120 - k / 25));
          return {
            Cell: `s${s}-e${e}-k${k}`,
            CellStrengthPips: s,
            Episodes: e,
            Variants: k,
            Recovered: {
              Positive: Math.max(0, pos),
              N: 10,
              Rate: Math.max(0, pos) / 10,
              Low: Math.max(0, pos / 10 - 0.25),
              High: Math.min(1, pos / 10 + 0.2),
            },
          };
        }),
      ),
    ),
    Nulls: EPISODES.flatMap((e) =>
      KS.map((k) => {
        const bad = name === 'sd-eval/1' && e === 40 && k === 50;
        return {
          Point: `null-e${e}-k${k}`,
          Episodes: e,
          Variants: k,
          Admitted: {
            Positive: bad ? 3 : 0,
            N: 20,
            Rate: bad ? worst : 0,
            Low: 0,
            High: bad ? 0.36 : 0.16,
          },
          WithinBar: !bad,
        };
      }),
    ),
    CellsProduced: 36,
    WorstNullAdmission: name === 'sd-eval/1' ? worst : 0,
    MinNullsPerPoint: 20,
    NullPointsWithinBar: name === 'sd-eval/1' ? 8 : 9,
  });
  return {
    id: 3,
    syntheticSetName: 'lab-calibration-grid-v1',
    evaluationCount: 9920,
    trialCount: 9920,
    investigationId: 22,
    protocolVersion: 'sd-eval/1',
    syntheticSetId: 3,
    status: 'Completed',
    completedAtUtc: '2026-12-23T12:00:00Z',
    curveJson: {
      Schema: 'lab-calibration/1',
      SetName: 'lab-calibration-grid-v1',
      Source: 'SyntheticMarkets',
      Grid: {
        StrengthsPips: STRENGTHS,
        Episodes: EPISODES,
        Variants: KS,
        RecoverablePerCell: 10,
        NullsPerPoint: 20,
      },
      SignificanceBar: 0.95,
      NullAdmissionBar: 0.05,
      Protocols: [proto('sd-eval/1', 0.15), proto('sd-eval/2', 0)],
      Evaluations: 9920,
      TrialsRecorded: 9920,
      CasesScored: 540,
      CaseRefusals: [],
      OutcomesDigest: 'feedfacecafebeef0011',
    },
    evidenceLinks: ['docs/strategy-discovery/evidence/lab/calibration-run-3.json'],
    version: 2,
    ...over,
  };
}
