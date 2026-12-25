import { describe, expect, it } from 'vitest';

import type {
  ResearchHoldout,
  ResearchRelease,
  ResearchStudyDetail,
  ResearchStudyRun,
} from '../research-studio.types';
import {
  bestRun,
  headerKpis,
  highestRelease,
  marketText,
  releaseState,
  runRow,
  skillPct,
  studyEyebrow,
  studyMarket,
  visibilityState,
} from './editor-header';

const run = (id: number, over: Partial<ResearchStudyRun> = {}): ResearchStudyRun =>
  ({
    id,
    researchStudyId: 7,
    researchStudyRevisionId: 100 + id,
    revisionNumber: 2,
    kind: 'Development',
    researchHoldoutEvaluationId: null,
    status: 'Completed',
    stage: 'done',
    progressDone: 1,
    progressTotal: 1,
    progressMessage: null,
    queuedBy: 'ana',
    queuedAtUtc: '2026-12-15T14:05:00Z',
    startedAtUtc: '2026-12-15T14:06:00Z',
    completedAtUtc: '2026-12-15T15:00:00Z',
    cancelRequestedAtUtc: null,
    attempt: 1,
    errorCode: null,
    errorMessage: null,
    fitsExecuted: 3,
    fitsReused: 0,
    summary: null,
    trials: [],
    listSummary: null,
    ...over,
  }) as ResearchStudyRun;

const summary = (skill: number | null, key = 'candidate/trees') =>
  ({
    taskType: 'classification',
    trials: 4,
    bestTrialKey: key,
    bestTrialId: 501,
    bestBrierSkill: skill,
    bestPooledBrier: 0.2,
    usableRowsCommon: 90,
    labelledRows: 90,
    eventRate: 0.366,
    comparisons: 1,
    warnings: 2,
    dataKey: null,
    streams: [],
    ablations: [],
    ablationVariantSets: [],
    estimatedSeconds: 60,
    wallSeconds: 3725,
    cpuSeconds: 100,
    peakWorkingSetMb: 512,
  }) as ResearchStudyRun['listSummary'];

const study = (over: Partial<ResearchStudyDetail> = {}): ResearchStudyDetail =>
  ({
    id: 7,
    name: 'Compression',
    description: null,
    draftStudyJson: '{}',
    draftFeatureSource: '',
    draftVersion: 3,
    latestRevisionNumber: 2,
    forkedFromStudyId: null,
    forkedFromRevisionId: null,
    isArchived: false,
    createdBy: 'ana',
    createdAtUtc: '2026-12-01T00:00:00Z',
    updatedAtUtc: '2026-12-15T14:05:00Z',
    revisions: [
      {
        id: 102,
        revisionNumber: 2,
        parentRevisionId: 101,
        contentHash: 'abc',
        note: null,
        createdBy: 'ana',
        createdAtUtc: '2026-12-10T09:00:00Z',
      },
    ],
    trialCount: 12,
    ...over,
  }) as ResearchStudyDetail;

describe('editor header', () => {
  it('reads the market and window from the draft document', () => {
    const m = studyMarket({
      dataset: {
        symbol: 'EURUSD',
        timeframe: 'H1',
        fromUtc: '2017-01-01T00:00:00Z',
        toExclusiveUtc: '2025-01-01T00:00:00Z',
      },
    });
    expect(marketText(m)).toBe('EURUSD H1 · 1 Jan 2017 → 1 Jan 2025');
    expect(studyEyebrow(7, m)).toBe('Study #7 · EURUSD H1 · 1 Jan 2017 → 1 Jan 2025');
    expect(marketText(studyMarket(null))).toBe('market not declared');
  });

  it('picks the best completed run by the list summary only', () => {
    const runs = [
      run(3, { status: 'Running', listSummary: summary(0.5) }),
      run(2, { listSummary: summary(0.04) }),
      run(1, { listSummary: summary(-0.01) }),
    ];
    expect(bestRun(runs)?.id).toBe(2);
    expect(bestRun([run(1)])).toBeNull();
  });

  it('formats skill as a signed percentage and never shows 0 for a missing value', () => {
    expect(skillPct(0.042)).toBe('+4.2 %');
    expect(skillPct(-0.01)).toBe('−1.0 %');
    expect(skillPct(null)).toBe('—');
  });

  it('KPIs say "not read" for a list that was not read, never 0', () => {
    const k = headerKpis({
      study: study(),
      runs: [],
      runsKnown: false,
      holdouts: [],
      holdoutsKnown: false,
      releases: [],
      releasesKnown: false,
    });
    const by = (id: string) => k.find((x) => x.testId === id)!;
    expect(by('rs-kpi-runs').value).toBe('—');
    expect(by('rs-kpi-holdout').value).toBe('—');
    expect(by('rs-kpi-releases').value).toBe('—');
    expect(by('rs-kpi-revisions').value).toBe('R2');
    expect(by('rs-kpi-trials').value).toBe(12);
  });

  it('KPIs name the spent holdout and the furthest release', () => {
    const k = headerKpis({
      study: study(),
      runs: [run(2, { listSummary: summary(0.04) })],
      runsKnown: true,
      holdouts: [
        {
          researchStudyId: 7,
          status: 'Completed',
          revisionNumber: 2,
          completedAtUtc: '2026-12-12T00:00:00Z',
          reservedAtUtc: '2026-12-11T00:00:00Z',
        } as ResearchHoldout,
      ],
      holdoutsKnown: true,
      releases: [
        { status: 'Shadow' } as ResearchRelease,
        { status: 'Withdrawn' } as ResearchRelease,
      ],
      releasesKnown: true,
    });
    const by = (id: string) => k.find((x) => x.testId === id)!;
    expect(by('rs-kpi-holdout').value).toBe('Spent');
    expect(by('rs-kpi-releases').caption).toBe('furthest: Shadow');
    expect(by('rs-kpi-best').value).toBe('+4.0 %');
  });

  it('a runs-table row comes from listSummary, with the year and UTC', () => {
    const r = runRow(run(41, { listSummary: summary(0.042), attempt: 2 }));
    expect(r.queued).toBe('15 Dec 2026, 14:05 UTC');
    expect(r.skill).toBe('+4.2 %');
    expect(r.eventRate).toBe('36.6 %');
    expect(r.wall).toBe('1 h 02 min');
    expect(r.memory).toBe('512 MB');
    expect(r.attempts).toBe('attempt 2');
    expect(runRow(run(1)).skill).toBe('—');
  });

  it('a cancel requested on a running run reads "Cancelling"', () => {
    expect(
      runRow(run(5, { status: 'Running', cancelRequestedAtUtc: '2026-12-15T14:10:00Z' })).state
        .label,
    ).toBe('Cancelling');
  });

  it('release and visibility tones: Private is neutral, never the error tone', () => {
    expect(visibilityState('Private').tone).toBe('neutral');
    expect(visibilityState('Organisation').tone).toBe('info');
    expect(releaseState('Released').tone).toBe('ok');
    expect(releaseState('Withdrawn').tone).toBe('neutral');
    expect(
      highestRelease([
        { status: 'Paper' } as ResearchRelease,
        { status: 'Validated' } as ResearchRelease,
      ]),
    ).toBe('Paper');
  });
});
