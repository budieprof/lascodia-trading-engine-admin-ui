import { describe, expect, it } from 'vitest';

import type { ResearchStudyRun, ResearchStudyTrial } from '../research-studio.types';
import {
  TRIAL_VIEWS,
  bestTrial,
  isComparableRun,
  isTrialView,
  revisionTimeline,
  runPairCaution,
  runPairDeltas,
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

  it('shows B − A with units; better skill is ok; identities read same / differs', () => {
    const a = run(1);
    const b = run(2, {
      revisionNumber: 3,
      fitsExecuted: 8,
      trials: [trial(300, 'candidate/linear', 0.05), trial(301, 'control/linear', 0.0)],
    });
    const rows = runPairRows(a, b);
    const row = (label: string) => rows.find((r) => r.label === label)!;
    expect(row('Revision')).toMatchObject({ a: 'R2', b: 'R3', diff: 'differs' });
    expect(row('Data hash').diff).toBe('same');
    expect(row('Best Brier skill vs baseline')).toMatchObject({
      unit: '%',
      a: '2.00 %',
      b: '5.00 %',
      diff: '+3.00 pp',
      tone: 'ok',
    });
    expect(row('Fits executed')).toMatchObject({ a: '12', b: '8', diff: '−4', tone: null });
    expect(row('Wall time')).toMatchObject({ unit: 's', a: '120', b: '120', diff: '±0' });
    expect(runPairCaution(a, b)).toBeNull();
  });

  it('an unknown figure reads "not recorded", never 0, and has no difference', () => {
    const a = run(1, { summary: null, startedAtUtc: null });
    const rows = runPairRows(a, run(2));
    const bars = rows.find((r) => r.label === 'Decision bars')!;
    expect(bars.a).toBe('not recorded');
    expect(bars.diff).toBe('—');
    expect(rows.find((r) => r.label === 'Wall time')!.a).toBe('not recorded');
    expect(runPairCaution(a, run(2))).toMatch(/no data summary/);
  });

  it('warns when the two runs read different data', () => {
    const b = run(2);
    (b.summary!.dataset as { contentHash: string }).contentHash = 'f'.repeat(64);
    expect(runPairCaution(run(1), b)).toMatch(/different data/);
  });

  it('pairs candidates by key and picks the best by skill', () => {
    const d = runPairDeltas(run(1), run(2));
    expect(d.map((x) => x.key)).toEqual(['candidate/linear', 'control/linear']);
    expect(bestTrial(run(1).trials)?.key).toBe('candidate/linear');
    expect(bestTrial([trial(1, 'x/y', null)])).toBeNull();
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
