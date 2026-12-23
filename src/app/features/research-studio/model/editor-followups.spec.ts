import { describe, expect, it } from 'vitest';

import type { ResearchStudyRun, ResearchStudyTrial } from '../research-studio.types';
import type { RunComparison, RunComparisonCandidate } from '../types/run-compare.types';
import {
  TRIAL_VIEWS,
  bestTrial,
  isComparableRun,
  isTrialView,
  revisionTimeline,
  runCompareData,
  runCompareLevel,
  runCompareMethod,
  runCompareMetric,
  runCompareRefusal,
  runCompareRow,
  runCompareRows,
  runPairRows,
  stopNotebookConfirm,
} from './editor-followups';

function trial(id: number, key: string, skill: number | null, brier = 0.24): ResearchStudyTrial {
  return {
    id,
    researchStudyRunId: 1,
    revisionNumber: 1,
    key,
    featureSet: 'candidate',
    learnerId: key.split('/')[1] ?? 'x',
    learnerType: 'linear',
    trialKey: 'tk-' + id,
    reused: false,
    pooledBrier: brier,
    pooledBrierSkill: skill,
    testRows: 100,
    createdAtUtc: '2026-12-15T10:00:00Z',
    metrics: null,
  };
}

function run(id: number, over: Partial<ResearchStudyRun> = {}): ResearchStudyRun {
  return {
    id,
    researchStudyId: 7,
    researchStudyRevisionId: 30 + id,
    revisionNumber: 2,
    kind: 'Development',
    researchHoldoutEvaluationId: null,
    status: 'Completed',
    stage: 'done',
    progressDone: 4,
    progressTotal: 4,
    progressMessage: null,
    queuedBy: 'e2e',
    queuedAtUtc: '2026-12-15T09:00:00Z',
    startedAtUtc: '2026-12-15T09:00:00Z',
    completedAtUtc: '2026-12-15T09:02:00Z',
    cancelRequestedAtUtc: null,
    attempt: 1,
    errorCode: null,
    errorMessage: null,
    fitsExecuted: 12,
    fitsReused: 0,
    summary: {
      dataset: {
        symbol: 'EURUSD',
        timeframe: 'H1',
        warmupBarsLoaded: 100,
        decisionBars: 5000,
        firstBarUtc: '2024-01-01T00:00:00Z',
        lastBarUtc: '2025-01-01T00:00:00Z',
        developmentCutoffUtc: '2025-01-01T00:00:00Z',
        gaps: 0,
        weekendGaps: 0,
        contentHash: 'a'.repeat(64),
      },
      usableRowsCommon: 4000,
      labels: { eventRate: 0.3 },
    } as unknown as ResearchStudyRun['summary'],
    trials: [trial(100 + id, 'candidate/linear', 0.02), trial(200 + id, 'control/linear', 0.0)],
    ...over,
  };
}

describe('trial sub-tabs', () => {
  it('lists the five views in reading order, keeping the old model-link test ids', () => {
    expect(TRIAL_VIEWS.map((v) => v.id)).toEqual([
      'evaluation',
      'replay',
      'examples',
      'predictions',
      'insights',
    ]);
    expect(TRIAL_VIEWS.map((v) => v.testId).slice(0, 4)).toEqual([
      'rs-model-split',
      'rs-model-eval',
      'rs-model-examples',
      'rs-model-preds',
    ]);
    expect(isTrialView('replay')).toBe(true);
    expect(isTrialView('decision')).toBe(false);
    expect(isTrialView(null)).toBe(false);
  });
});

describe('revisionTimeline', () => {
  const study = {
    id: 7,
    updatedAtUtc: '2026-12-16T08:00:00Z',
    createdAtUtc: '2026-12-01T08:00:00Z',
    forkedFromStudyId: 3,
    forkedFromRevisionId: 12,
    revisions: [
      {
        id: 32,
        revisionNumber: 2,
        parentRevisionId: 31,
        contentHash: 'b'.repeat(64),
        note: 'wider horizon',
        createdBy: 'ana',
        createdAtUtc: '2026-12-15T08:00:00Z',
      },
      {
        id: 31,
        revisionNumber: 1,
        parentRevisionId: null,
        contentHash: 'c'.repeat(64),
        note: null,
        createdBy: 'ana',
        createdAtUtc: '2026-12-10T08:00:00Z',
      },
    ],
  };

  it('puts the draft first, then the revisions in the engine order, then the fork source', () => {
    const items = revisionTimeline(study, [], 9, false);
    expect(items.map((i) => i.id)).toEqual(['draft', 32, 31, 'fork']);
    expect(items[0].title).toBe('Draft v9');
    expect(items[0].state?.label).toBe('Saved');
    expect(items[1].title).toBe('Revision 2 — wider horizon');
    expect(items[2].title).toBe('Revision 1 (no note)');
    expect(items[3].route).toEqual(['/research-studio', 3]);
  });

  it('says unsaved edits, the parent revision and links every run of a revision', () => {
    const items = revisionTimeline(
      study,
      [
        { id: 41, revisionNumber: 2, status: 'Completed', kind: 'Development' },
        { id: 42, revisionNumber: 2, status: 'Failed', kind: 'Reproduction' },
        { id: 40, revisionNumber: 1, status: 'Completed', kind: 'Development' },
      ],
      9,
      true,
    );
    expect(items[0].state?.label).toBe('Unsaved edits in this browser');
    const r2 = items[1];
    expect(r2.details).toContain('From revision 1.');
    expect(r2.details).toContain('2 runs of this revision.');
    expect(r2.links?.map((l) => l.text)).toEqual([
      'Run #41 (completed)',
      'Run #42 (failed, reproduction)',
    ]);
    expect(r2.links?.[0].queryParams).toEqual({ tab: 'results', run: 41 });
    expect(items[2].details).toContain('First revision of this study.');
  });
});

describe('two finished runs side by side', () => {
  it('only ended runs with results are comparable', () => {
    expect(isComparableRun({ status: 'Completed' })).toBe(true);
    expect(isComparableRun({ status: 'Cancelled' })).toBe(true);
    expect(isComparableRun({ status: 'Running' })).toBe(false);
    expect(isComparableRun({ status: 'Failed' })).toBe(false);
  });

  it('shows B − A with units for the context counts; identities read same / differs; no pooled skill row', () => {
    const a = run(1);
    const b = run(2, {
      revisionNumber: 3,
      fitsExecuted: 8,
      trials: [trial(300, 'candidate/linear', 0.05), trial(301, 'control/linear', 0.0)],
    });
    const rows = runPairRows(a, b);
    const row = (label: string) => rows.find((r) => r.label === label)!;
    expect(row('Revision')).toMatchObject({ a: 'R2', b: 'R3', diff: 'differs' });
    expect(row('Market').diff).toBe('same');
    // Gaps round 2: the pooled per-run skill and the data hash are no longer differenced here — the engine compares the
    // runs on their common rows and decides whether they read the same data.
    expect(rows.find((r) => r.label === 'Best Brier skill vs baseline')).toBeUndefined();
    expect(rows.find((r) => r.label === 'Best candidate (by Brier skill)')).toBeUndefined();
    expect(rows.find((r) => r.label === 'Data hash')).toBeUndefined();
    expect(row('Candidates')).toMatchObject({ unit: 'trials', a: '2', b: '2', diff: '±0' });
    expect(row('Fits executed')).toMatchObject({ a: '12', b: '8', diff: '−4', tone: null });
    expect(row('Wall time')).toMatchObject({ unit: 's', a: '120', b: '120', diff: '±0' });
  });

  it('an unknown figure reads "not recorded", never 0, and has no difference', () => {
    const a = run(1, { summary: null, startedAtUtc: null });
    const rows = runPairRows(a, run(2));
    const bars = rows.find((r) => r.label === 'Decision bars')!;
    expect(bars.a).toBe('not recorded');
    expect(bars.diff).toBe('—');
    expect(rows.find((r) => r.label === 'Wall time')!.a).toBe('not recorded');
    expect(rows.find((r) => r.label === 'Market')!.a).toBe('not recorded');
  });

  it('picks the best candidate of a run by skill', () => {
    expect(bestTrial(run(1).trials)?.key).toBe('candidate/linear');
    expect(bestTrial([trial(1, 'x/y', null)])).toBeNull();
  });
});

describe('the engine’s paired comparison of two runs (gaps round 2)', () => {
  const cand = (over: Partial<RunComparisonCandidate> = {}): RunComparisonCandidate => ({
    key: 'candidate/linear',
    featureSet: 'candidate',
    learnerId: 'linear',
    metric: 'brier',
    commonRows: 1800,
    rowsOnlyInA: 12,
    rowsOnlyInB: 0,
    meanA: 0.2412,
    meanB: 0.2389,
    meanDifference: -0.0023,
    intervalLow: -0.0041,
    intervalHigh: -0.0006,
    pValue: 0.004,
    holmAdjustedP: 0.008,
    significantAfterAdjustment: true,
    note: null,
    ...over,
  });
  const comparison = (over: Partial<RunComparison> = {}): RunComparison => ({
    studyId: 7,
    a: {
      runId: 40,
      revisionNumber: 1,
      kind: 'Development',
      status: 'Completed',
      completedAtUtc: null,
      candidates: 2,
    },
    b: {
      runId: 41,
      revisionNumber: 2,
      kind: 'Development',
      status: 'Completed',
      completedAtUtc: null,
      candidates: 2,
    },
    metric: 'brier',
    sameData: true,
    data: [
      {
        kind: 'candles',
        key: 'EURUSD H1',
        hashA: 'a'.repeat(64),
        hashB: 'a'.repeat(64),
        same: true,
      },
    ],
    onlyInA: [],
    onlyInB: [],
    candidates: [
      cand(),
      cand({
        key: 'control/linear',
        meanDifference: 0.0004,
        significantAfterAdjustment: false,
        pValue: 0.41,
        holmAdjustedP: 0.41,
      }),
    ],
    comparisonFamily: 2,
    alpha: 0.05,
    bootstrapResamples: 2000,
    bootstrapBlock: 24,
    seed: 1208,
    method: 'engine words',
    ...over,
  });

  it('shows the engine’s figures, interval and adjusted p; a lower loss in B that survives Holm is better', () => {
    const [better, none] = runCompareRows(comparison());
    expect(better).toMatchObject({
      a: '0.24120',
      b: '0.23890',
      diff: '−0.00230',
      interval: '−0.00410 to −0.00060',
      p: '0.004',
      holm: '0.008',
      tone: 'ok',
    });
    expect(better.verdict).toContain('lower loss (better)');
    expect(none.tone).toBeNull();
    expect(none.verdict).toBe('No difference shown after Holm');
    expect(runCompareRow(cand({ meanDifference: 0.003 }), 'brier').tone).toBe('bad');
  });

  it('a candidate the engine could not compare says why (its note), with no figure', () => {
    const r = runCompareRow(
      cand({
        commonRows: 10,
        meanA: 0.2,
        meanB: 0.21,
        meanDifference: null,
        intervalLow: null,
        intervalHigh: null,
        pValue: null,
        holmAdjustedP: null,
        significantAfterAdjustment: false,
        note: 'Too few common rows (10) for the block bootstrap (needs at least 48).',
      }),
      'brier',
    );
    expect(r.diff).toBe('—');
    expect(r.interval).toBe('—');
    expect(r.p).toBe('—');
    expect(r.verdict).toContain('Too few common rows (10)');
    expect(r.tone).toBeNull();
    expect(runCompareRow(cand({ pValue: 0.0002 }), 'brier').p).toBe('< 0.001');
  });

  it('names the metric with its unit and the method from the engine’s own figures', () => {
    expect(runCompareMetric('brier')).toEqual({
      label: 'Brier term',
      unit: 'squared probability error, 0–1',
    });
    expect(runCompareMetric('squaredError').unit).toBe("the target's unit, squared");
    expect(runCompareMetric('').unit).toBe('unit not stated by the engine');
    expect(runCompareLevel({ alpha: 0.05, comparisonFamily: 2 })).toBe('97.5 %');
    const m = runCompareMethod(comparison());
    expect(m).toContain('block 24 bar(s)');
    expect(m).toContain('2,000 resamples');
    expect(m).toContain('seed 1208');
    expect(m).toContain('Holm across 2 candidate(s)');
    expect(m).toContain('97.5 %');
    expect(runCompareRow(cand({ meanA: 1234.56789 }), 'squaredError').a).toBe('1,234.6');
  });

  it('lists each shared input with both hashes and same / differs', () => {
    const rows = runCompareData([
      {
        kind: 'candles',
        key: 'EURUSD H1',
        hashA: 'a'.repeat(64),
        hashB: 'b'.repeat(64),
        same: false,
      },
      { kind: 'sideInput', key: 'cpi', hashA: null, hashB: 'c'.repeat(64), same: false },
    ]);
    expect(rows[0]).toMatchObject({ what: 'EURUSD H1 candles', same: false });
    expect(rows[0].a).not.toBe(rows[0].b);
    expect(rows[1]).toMatchObject({ what: 'side input cpi', a: 'nothing recorded' });
  });

  it('says a different-data refusal in words, input by input; another refusal is the engine’s message', () => {
    const refused = runCompareRefusal(
      'No paired comparison: they read different data: candles EURUSD H1 (aaaaaaaaaaaa vs bbbbbbbbbbbb).',
      {
        sameData: false,
        data: [
          {
            kind: 'candles',
            key: 'EURUSD H1',
            hashA: 'a'.repeat(64),
            hashB: 'b'.repeat(64),
            same: false,
          },
          {
            kind: 'sideInput',
            key: 'cpi',
            hashA: 'c'.repeat(64),
            hashB: 'c'.repeat(64),
            same: true,
          },
        ],
      },
    );
    expect(refused.differentData).toBe(true);
    expect(refused.headline).toBe('No paired comparison: the runs read different data');
    expect(refused.reasons).toHaveLength(1);
    expect(refused.reasons[0]).toMatch(
      /^Run A and run B read different EURUSD H1 candles: run A .+, run B .+\.$/,
    );
    expect(refused.engine).toContain('they read different data');

    const unknown = runCompareRefusal(
      'No paired comparison: the runs share no recorded candle snapshot.',
      {
        sameData: false,
        data: [],
      },
    );
    expect(unknown.differentData).toBe(true);
    expect(unknown.headline).toContain('unknown whether the runs read the same data');

    const other = runCompareRefusal('Run #40 has not completed (Cancelled).', null);
    expect(other).toMatchObject({
      differentData: false,
      reasons: [],
      engine: 'Run #40 has not completed (Cancelled).',
    });
    expect(runCompareRefusal('', null).engine).toBe('The engine refused to compare the two runs.');
  });
});

describe('stopNotebookConfirm', () => {
  it('names the session, says what is lost and kept, and the safe choice keeps it running', () => {
    const c = stopNotebookConfirm({ id: 12, researchStudyId: 7 });
    expect(c.title).toBe('Stop notebook session #12?');
    expect(c.message).toContain('study #7');
    expect(c.details.join(' ')).toMatch(/not saved inside the notebook is lost/);
    expect(c.details.join(' ')).toMatch(/manifests .* are kept/);
    expect(c.cancelLabel).toBe('Keep it running');
    expect(c.variant).toBe('destructive');
  });
});

describe('Build › Target routing and the revision deep link (2026-12-23)', () => {
  it('sends the old Feature studio target link to the Target tab, and nothing else', async () => {
    const { targetRedirect } = await import('./editor-followups');
    expect(targetRedirect('featureStudio', 'target')).toBe('target');
    expect(targetRedirect('featureStudio', 'mined')).toBe('featureStudio');
    expect(targetRedirect('history', 'target')).toBe('history');
    expect(targetRedirect(null, null)).toBeNull();
  });

  it('follows ?revision= only for a positive id the study has', async () => {
    const { revisionLinkOf } = await import('./editor-followups');
    const revs = [{ id: 901 }, { id: 902 }];
    expect(revisionLinkOf('901', revs)).toBe(901);
    expect(revisionLinkOf('903', revs)).toBeNull();
    expect(revisionLinkOf('0', revs)).toBeNull();
    expect(revisionLinkOf('9e2', revs)).toBeNull();
    expect(revisionLinkOf(null, revs)).toBeNull();
    expect(revisionLinkOf('901', undefined)).toBeNull();
  });
});
