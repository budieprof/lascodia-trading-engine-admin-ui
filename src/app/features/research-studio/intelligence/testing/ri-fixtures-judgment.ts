/**
 * RI-8 fixtures (descriptors, related work, benchmark, sealing) — engine-shaped, for component specs and the Playwright
 * E2E (keep free of Angular and path aliases). Shapes follow `ResearchJudgmentApi.cs` / `ResearchRelatedWork.cs` on
 * engine feat/ri 0e5820bac. The "scrubbed" builders reproduce what the engine sends a viewer WITHOUT intel.admin: sealed
 * rows removed before retrieval (so totals exclude them), sealed case material null, neutral sealing events.
 */
import type {
  RelatedWorkItem,
  RelatedWorkResult,
  ResearchBenchmarkResult,
  ResearchBenchmarkRun,
  ResearchBenchmarkSuite,
  ResearchDescriptor,
  ResearchDescriptorSummary,
  ResearchEvalCase,
  ResearchSealedItem,
} from '../types/ri-judgment.types';

const T0 = '2026-12-16T08:00:00Z';

export function riDescriptorSummary(
  over: Partial<ResearchDescriptorSummary> = {},
): ResearchDescriptorSummary {
  return {
    id: 31,
    lineageKey: 'ledger:TRIALS.md#T33',
    version: 2,
    isCurrent: true,
    sourceKind: 'LedgerUnit',
    sourceRef: 'TRIALS.md#T33',
    title: 'T33 gradient boosting on compression features',
    status: 'Accepted',
    decisionKind: 'entry-selection',
    instruments: 'EURUSD',
    timeframes: 'H1',
    executedImplementation: 'local symmetric gradient boosting',
    resultKind: 'Rejected',
    knownFacts: 30,
    unknownFacts: 12,
    questionId: 41,
    updatedAtUtc: T0,
    sealedForEvaluation: false,
    ...over,
  };
}

export function riDescriptor(over: Partial<ResearchDescriptor> = {}): ResearchDescriptor {
  return {
    id: 31,
    lineageKey: 'ledger:TRIALS.md#T33',
    version: 2,
    isCurrent: true,
    supersededByDescriptorId: null,
    sourceKind: 'LedgerUnit',
    sourceId: null,
    sourceRef: 'TRIALS.md#T33',
    sourceDigest: 'sha256:ab12',
    questionId: 41,
    importCandidateId: 5,
    title: 'T33 gradient boosting on compression features',
    status: 'Accepted',
    statusReason: null,
    descriptor: {
      documentSchema: 1,
      lineageKey: 'ledger:TRIALS.md#T33',
      sourceKind: 'LedgerUnit',
      title: 'T33 gradient boosting on compression features',
      conceptsVersion: 'concepts-v1',
      dimensions: {
        decision: {
          kind: { value: 'entry-selection', source: 'deterministic' },
          statement: {
            value: 'Take a long entry when compression resolves upward',
            source: 'extracted',
            quote: 'enter long when the squeeze resolves up',
            alternate: 'long entries on an upward compression break',
          },
        },
        population: {
          instruments: { values: ['EURUSD'], source: 'deterministic' },
          timeframe: { value: 'H1', source: 'deterministic' },
          session: { source: 'unknown' },
        },
        information: {
          featureLineage: { value: 'bollinger width', source: 'derived', quote: 'bollinger width' },
        },
        provenance: {
          proposed: { value: 'CatBoost', source: 'extracted', quote: 'CatBoost proposed' },
          executed: {
            value: 'local symmetric gradient boosting',
            source: 'extracted',
            quote: 'we ran a local symmetric gradient boosting',
          },
        },
      },
      plan: [
        { stage: 'Proposed', subject: 'CatBoost', source: 'extracted', quote: 'CatBoost proposed' },
        {
          stage: 'Amended',
          subject: 'CatBoost → local GBM',
          source: 'extracted',
          quote: 'replaces the CatBoost proposal',
        },
        {
          stage: 'Executed',
          subject: 'local symmetric gradient boosting',
          source: 'extracted',
          quote: null,
        },
      ],
      results: [
        {
          variant: 'screen-a',
          population: 'EURUSD H1',
          metric: 'brierSkill',
          value: -0.012,
          count: 812,
          quote: 'Brier skill −0.012',
        },
      ],
      concepts: { decision: ['entry-selection'] },
      references: ['ledger:TRIALS.md#T19'],
    },
    unknowns: ['population.session', 'outcome.horizon'],
    contentDigest: 'sha256:cd34',
    extractorVersion: 'descriptors-v1|concepts-v1',
    modelA: 'quick',
    modelB: 'deep',
    extractionAttempts: 1,
    extractionCheck: { a: 'ok', b: 'ok', checks: [] },
    versions: [
      {
        id: 30,
        version: 1,
        isCurrent: false,
        status: 'Pending',
        contentDigest: 'sha256:0001',
        createdAtUtc: T0,
      },
      {
        id: 31,
        version: 2,
        isCurrent: true,
        status: 'Accepted',
        contentDigest: 'sha256:cd34',
        createdAtUtc: T0,
      },
    ],
    sealedForEvaluation: false,
    createdAtUtc: T0,
    ...over,
  };
}

export function riRelatedItem(over: Partial<RelatedWorkItem> = {}): RelatedWorkItem {
  return {
    key: 'ledger:TRIALS.md#T33',
    kind: 'descriptor',
    id: 31,
    descriptorId: 31,
    questionId: 41,
    title: 'T33 gradient boosting on compression features',
    rank: 1,
    score: 0.31234,
    channelRanks: { lexical: 2, identity: 1 },
    classification: 'likely-duplicate',
    classificationReason:
      'rank 1 with an identity match; decision, population, intervention and outcome agree',
    matches: ['decision: entry-selection', 'population: EURUSD H1'],
    differs: ['outcome.horizon: the question does not state it (gap)'],
    reusable: [
      'executed implementation: local symmetric gradient boosting',
      'figures: brierSkill −0.012',
    ],
    proposedImplementation: 'CatBoost',
    executedImplementation: 'local symmetric gradient boosting',
    plan: [],
    resultKind: 'Rejected',
    results: [],
    descriptorStatus: 'Accepted',
    unknowns: ['outcome.horizon'],
    sealed: false,
    relevantBy: ['identity'],
    ...over,
  };
}

export function riRelated(over: Partial<RelatedWorkResult> = {}): RelatedWorkResult {
  return {
    query: 'Does compression predict EURUSD H1 entries?',
    probe: {
      concepts: { decision: ['entry-selection'], population: ['EURUSD'] },
      identityKeys: ['EURUSD/H1'],
      decisionKind: 'entry-selection',
      subjectKey: null,
    },
    channels: [
      {
        channel: 'identity',
        candidates: 12,
        hits: [{ key: 'ledger:TRIALS.md#T33', rank: 1, score: 1, evidence: ['EURUSD/H1'] }],
      },
      { channel: 'structured', candidates: 12, hits: [] },
      {
        channel: 'lexical',
        candidates: 12,
        hits: [{ key: 'ledger:TRIALS.md#T33', rank: 2, score: 0.4, evidence: ['compression'] }],
      },
      { channel: 'link', candidates: 12, hits: [] },
    ],
    results: [
      riRelatedItem(),
      riRelatedItem({
        key: 'question:44',
        kind: 'question',
        id: 44,
        descriptorId: null,
        questionId: 44,
        title: 'Volatility forecast on compression',
        rank: 2,
        classification: 'different-decision',
        classificationReason: 'the question targets direction; the record forecasts volatility',
        channelRanks: { lexical: 1 },
        proposedImplementation: null,
        executedImplementation: null,
        descriptorStatus: null,
      }),
    ],
    contradictions: [
      {
        keyA: 'ledger:TRIALS.md#T33',
        keyB: 'ledger:FINDINGS.md#F7',
        why: 'Adopted vs Rejected on the same decision',
        scopeOverlap: 'EURUSD H1 2024',
      },
    ],
    retrievalVersion: 'related-v3',
    embeddingsUsed: false,
    note: 'Related work never merges records, transfers confirmation status or suppresses a record on similarity.',
    modelUsed: false,
    modelId: null,
    modelLlmInvocationId: null,
    noRelevantPrecedent: false,
    belowRelevanceFloor: 3,
    ...over,
  };
}

/** The engine's "No relevant precedent" answer (nothing reached a channel's relevance floor). */
export function riRelatedNone(): RelatedWorkResult {
  return riRelated({
    results: [],
    contradictions: [],
    noRelevantPrecedent: true,
    belowRelevanceFloor: 7,
    note: 'No relevant precedent: no visible record reached any channel’s relevance floor (identity, structured overlap, lexical coverage, links, model), so nothing is offered as earlier work.',
  });
}

export function riSuite(over: Partial<ResearchBenchmarkSuite> = {}): ResearchBenchmarkSuite {
  return {
    suiteKey: 'decision-memory',
    version: 1,
    digest: 'sha256:frozen01',
    frozenOn: '2026-12-15',
    families: 62,
    heldOutFamilies: 20,
    controls: 12,
    cases: 322,
    casesByVariant: {
      Paraphrase: 62,
      RenamedFeatures: 62,
      MisleadingTitle: 62,
      DifferentTarget: 62,
      RestrictedExactMatch: 62,
      NoMatchControl: 12,
    },
    sealedCases: 322,
    retiredCases: 0,
    materialised: true,
    needsReplenishing: false,
    minimumSealedCases: 200,
    ...over,
  };
}

const RATIO = (n: number, d: number) => ({
  numerator: n,
  denominator: d,
  rate: d ? Math.round((n / d) * 10000) / 10000 : 0,
});

export function riBenchRun(over: Partial<ResearchBenchmarkRun> = {}): ResearchBenchmarkRun {
  return {
    id: 4,
    suiteKey: 'decision-memory',
    suiteVersion: 1,
    suiteDigest: 'sha256:frozen01',
    mode: 'Offline',
    retrieval: 'RelatedWork',
    retrievalVersion: 'related-v3',
    label: 'offline',
    status: 'Completed',
    statusReason: null,
    mandateId: null,
    provider: null,
    modelId: null,
    promptVersion: 'ri-designer-bench-v2',
    tokensUsed: 0,
    caseCount: 322,
    casesScored: 322,
    metrics: {
      cases: 322,
      passed: 175,
      allRequiredTopFive: 261,
      casesWithRequired: 289,
      topFiveRate: 0.9031,
      heldOutTopFive: RATIO(86, 94),
      developmentTopFive: RATIO(175, 195),
      topFiveByVariant: { Paraphrase: RATIO(55, 62), NoMatchControl: RATIO(0, 0) },
      incorrectDuplicates: 0,
      contradictions: RATIO(36, 44),
      executedRevision: RATIO(50, 62),
      actionCorrect: RATIO(191, 322),
      controlsClean: RATIO(9, 12),
      restrictedDisclosures: 0,
      automaticMerges: 0,
      f01PassedWithAmendmentAndNearMatch: true,
      exitCriteriaMet: true,
    },
    exitCriteriaMet: true,
    performanceRecordId: 17,
    startedBy: 'person:1',
    startedAtUtc: T0,
    completedAtUtc: '2026-12-16T08:10:00Z',
    ...over,
  };
}

/** A scored case as an intel.admin person receives it (sealed material present). */
export function riBenchResult(
  over: Partial<ResearchBenchmarkResult> = {},
): ResearchBenchmarkResult {
  return {
    id: 901,
    caseKey: 'f01.paraphrase',
    familyKey: 'f01',
    variant: 'Paraphrase',
    heldOut: false,
    passed: true,
    requiredTotal: 2,
    requiredInTopFive: 2,
    allRequiredInTopFive: true,
    incorrectDuplicates: 0,
    contradictionsExpected: 1,
    contradictionsCovered: 1,
    executedRevisionCorrect: true,
    actionCorrect: true,
    action: 'differentiate',
    restrictedDisclosures: 0,
    automaticMerges: 0,
    tokensUsed: 0,
    sealed: true,
    question: 'SEALED-CASE-QUESTION: does compression beat momentum on EURUSD H1?',
    expectation: { required: ['T19', 'T33'] },
    detail: { top: ['T33', 'T19'] },
    failures: [],
    ...over,
  };
}

/** The same case as the engine sends it to a viewer WITHOUT intel.admin: sealed material null. */
export function riBenchResultScrubbed(
  over: Partial<ResearchBenchmarkResult> = {},
): ResearchBenchmarkResult {
  return riBenchResult({
    question: null,
    expectation: null,
    detail: null,
    failures: null,
    ...over,
  });
}

export function riEvalCase(over: Partial<ResearchEvalCase> = {}): ResearchEvalCase {
  return {
    id: 'designer.differentiate.01',
    suite: 'designer',
    role: 'Designer',
    title: 'Differentiates from a shown precedent',
    checks: 4,
    ...over,
  };
}

export function riSealedItem(over: Partial<ResearchSealedItem> = {}): ResearchSealedItem {
  return {
    kind: 'question',
    id: 77,
    title: 'SEALED-QUESTION-TITLE held out for the benchmark',
    sealedAtUtc: T0,
    sealedBy: 'person:1',
    sealReason: 'held out for the decision benchmark',
    ...over,
  };
}

/** The neutral realtime push the engine sends when sealing changes: no subject id, no record text. */
export const SEALING_EVENT = {
  tenantId: 1,
  eventId: 'ev-seal-1',
  dedupeKey: 'evaluation.sealingChanged:1',
  kind: 'evaluation.sealingChanged',
  subjectType: 'evaluation',
  subjectId: null,
  summary: 'Evaluation sealing changed: records were sealed for evaluation.',
  atUtc: T0,
};

/** Words that exist only inside sealed records: a leak check asserts they never render for a viewer without intel.admin. */
export const SEALED_MARKERS = [
  'SEALED-QUESTION-TITLE',
  'SEALED-CASE-QUESTION',
  'SEALED-DESCRIPTOR-TITLE',
  'SEALED-FINDING',
];
