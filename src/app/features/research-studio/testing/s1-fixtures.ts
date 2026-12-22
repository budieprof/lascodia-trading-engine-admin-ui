/**
 * Roadmap S1 fixtures — the impact answer, a preview's `inputs` with a missing week of the primary feed and a stale context
 * feed, and a DraftSaved event with its impact (exact engine shapes, feat/ri incl. feat/studio deba1d30f). Shared by the
 * unit / component specs and the E2E journey mock.
 */
import type { ResearchStudyEvent } from '../research-studio.types';
import type { FeedCoverage, StreamInputsReport } from '../types/data.types';
import type { StudyChangeImpact } from '../types/impact.types';

const T0 = '2026-12-22T08:00:00Z';

export function s1Coverage(p: Partial<FeedCoverage> = {}): FeedCoverage {
  return {
    feed: 'synthetic:demo',
    symbol: 'EURUSD',
    timeframe: 'H1',
    calendar: 'FX',
    warmupBars: 200,
    present: 1080,
    closedSlots: 288,
    missingSlots: 120,
    staleBars: 0,
    presentWhileClosed: 0,
    recordedSpreadBars: 1080,
    sessions: [{ session: 'London', expected: 400, present: 360, missing: 40, stale: 0 }],
    longestMissing: [
      { fromUtc: '2026-03-02T00:00:00Z', toExclusiveUtc: '2026-03-07T00:00:00Z', slots: 120 },
    ],
    publication: 'bar close',
    ...p,
  };
}

export function s1Inputs(p: Partial<StreamInputsReport> = {}): StreamInputsReport {
  return {
    symbol: 'EURUSD',
    identity: null,
    coverage: s1Coverage(),
    sideInputs: [],
    context: [
      {
        id: 'dxy',
        symbol: 'DXY',
        timeframe: 'H1',
        decisions: 1080,
        fresh: 1040,
        fallback: 0,
        stale: 40,
        noBarYet: 0,
        maxAgeMinutes: 180,
        fallbackReason: null,
        contextBars: 1100,
        barsAfterCutoff: 0,
      },
    ],
    contextCoverage: [
      s1Coverage({ feed: 'synthetic:dxy', symbol: 'DXY', missingSlots: 0, longestMissing: [] }),
    ],
    featureValues: [],
    contextExcludedRows: 40,
    providerReads: 2,
    costUnavailableRows: 0,
    costs: {
      symbol: 'EURUSD',
      priceBasis: 'bid',
      spreadCharge: 'recorded',
      spreadPips: 0.8,
      spreadSource: 'bars',
      recordedSpreadBars: 1080,
      slippagePips: 0.1,
      slippageRule: 'fixed',
      commissionPips: 0.3,
      commissionConversion: null,
      financing: 'none',
      quoteCurrency: 'USD',
      contractSize: 100000,
      fxPairs: [],
      proxies: [],
    },
    instrumentEvents: [],
    inputsDigest: 'abc123',
    ...p,
  } as StreamInputsReport;
}

/** Revision 3 against the current draft after "target ×2": the target changed, fits needed, one binding untouched. */
export function s1Impact(p: Partial<StudyChangeImpact> = {}): StudyChangeImpact {
  return {
    studyId: 7,
    draftVersion: 9,
    from: {
      kind: 'revision',
      revisionId: 103,
      revisionNumber: 3,
      draftVersion: null,
      contentHash: 'h3',
      valid: true,
      problems: [],
    },
    to: {
      kind: 'draft',
      revisionId: null,
      revisionNumber: null,
      draftVersion: 9,
      contentHash: 'hd',
      valid: true,
      problems: [],
    },
    comparable: true,
    notComparableReason: null,
    invalidation: {
      changedStages: ['target'],
      recompute: ['target', 'validation', 'learners', 'calibration'],
      requiresFits: true,
    },
    documentChanges: [{ path: 'target.profitAtr', kind: 'changed', before: '1.5', after: '3' }],
    documentChangesTruncated: false,
    source: {
      changed: false,
      linesBefore: 40,
      linesAfter: 40,
      linesAdded: 0,
      linesRemoved: 0,
      firstChangedLine: null,
      beforeHash: 'a',
      afterHash: 'a',
    },
    runs: [
      {
        runId: 55,
        revisionNumber: 3,
        kind: 'Development',
        status: 'Completed',
        completedAtUtc: T0,
        trials: [
          {
            trialId: 501,
            key: 'core/logistic',
            featureSet: 'core',
            learnerId: 'logistic',
            effect: 'refit',
            reason: 'the target changed: every label is recomputed',
          },
          {
            trialId: 502,
            key: 'core/lightgbm',
            featureSet: 'core',
            learnerId: 'lightgbm',
            effect: 'refit',
            reason: 'the target changed: every label is recomputed',
          },
        ],
      },
    ],
    releases: [
      {
        releaseId: 21,
        trialId: 501,
        candidateKey: 'core/logistic',
        revisionNumber: 3,
        status: 'Shadow',
        fromBaseline: true,
        effect: 'refit',
        reason: 'its trial refits;',
      },
    ],
    bindings: [
      {
        bindingId: 4,
        alias: 'eurusd-h1-compression',
        version: 2,
        effectiveRevisions: [
          {
            revisionId: 31,
            phase: 'Shadow',
            status: 'Active',
            releaseId: 21,
            effectiveFromUtc: T0,
          },
        ],
        untouched: true,
        reason: 'A saved change never reaches a binding.',
      },
    ],
    summary:
      'The target changed against revision 3: 2 trials refit, 1 release would be rebuilt; no binding changed.',
    ...p,
  };
}

export function s1DraftSavedEvent(p: Partial<ResearchStudyEvent> = {}): ResearchStudyEvent {
  return {
    id: 900,
    studyId: 7,
    kind: 'study.draftSaved',
    subjectType: 'study',
    subjectId: 7,
    actor: 'owner',
    atUtc: T0,
    summary: 'Draft saved (version 9): target changed against revision 3 (fits needed)',
    details: {
      draftVersion: 9,
      impact: {
        againstRevisionId: 103,
        changedStages: ['target'],
        recompute: ['target', 'validation'],
        requiresFits: true,
        bindingsTouched: 0,
      },
    },
    ...p,
  };
}
