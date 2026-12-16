import { describe, expect, it } from 'vitest';

import type {
  BindingRevision,
  QualificationRecord,
  ReplicaState,
  ResearchBinding,
} from '../types/deploy.types';
import {
  bindingTickleOf,
  recordKind,
  replicaSummaryText,
  bindingFormProblems,
  evidenceProblemText,
  parseOutputs,
  pineUsage,
  qualificationGates,
  qualificationOutcome,
  replicaWait,
  revisionIntervals,
  rollbackConsequence,
  stagedRevision,
  timelinePosition,
  timelineSpan,
  writeErrorResult,
  writeResult,
} from './binding-logic';

function rev(x: Partial<BindingRevision>): BindingRevision {
  return {
    id: 1,
    revisionNumber: 1,
    phase: 'Paper',
    kind: 'Qualification',
    status: 'Active',
    releaseId: 10,
    trialId: 100,
    bundleHash: 'h',
    runtimeContract: 'bundle:v2',
    effectiveFromUtc: '2026-12-01T00:00:00Z',
    effectiveToUtc: null,
    predecessorRevisionId: null,
    qualification: null,
    replicaSummary: null,
    reason: null,
    createdBy: 'me',
    createdAtUtc: '2026-12-01T00:00:00Z',
    stageDeadlineUtc: null,
    resolvedAtUtc: null,
    replicas: [],
    ...x,
  };
}

function binding(revisions: BindingRevision[], usage = 'Required'): ResearchBinding {
  return {
    id: 4,
    alias: 'eur-trend',
    pineAlias: 'binding:eur-trend',
    strategyId: null,
    scope: 'org',
    symbol: 'EURUSD',
    timeframe: 'H1',
    targetKey: 'k',
    outputs: { edge: 'probability' },
    usage,
    decisionThreshold: 0.6,
    description: null,
    isArchived: false,
    version: 3,
    createdBy: 'me',
    createdAtUtc: '2026-12-01T00:00:00Z',
    activePaper: null,
    activeLive: null,
    revisions,
    replicas: [],
  };
}

const replica = (state: string, hash: string | null = 'h'): ReplicaState => ({
  processKey: `p-${state}-${Math.random()}`,
  role: 'money-path',
  hostName: 'mac2',
  state,
  loadedBundleHash: hash,
  loadMilliseconds: 12,
  error: null,
  reportedAtUtc: null,
  lastSeenAtUtc: null,
});

describe('binding forms (mirror the engine validators)', () => {
  it('parses outputs and refuses names and sources the engine refuses', () => {
    expect(parseOutputs('edge = probability\nraw_score: raw')).toEqual({
      outputs: { edge: 'probability', raw_score: 'raw' },
      problem: null,
    });
    expect(parseOutputs('').problem).toBeNull();
    expect(parseOutputs('Edge = probability').problem).toMatch(/lower-case/);
    expect(parseOutputs('edge = calibrated').problem).toMatch(/probability or raw/);
    expect(parseOutputs('a = raw\na = probability').problem).toMatch(/twice/);
    expect(
      parseOutputs(Array.from({ length: 9 }, (_, i) => `o${i} = raw`).join('\n')).problem,
    ).toMatch(/At most 8/);
    expect(parseOutputs('edge').problem).toMatch(/not "name = probability"/);
  });

  it('lists every problem of a create form', () => {
    const ok = {
      alias: 'eur-trend',
      scope: 'org' as const,
      strategyId: '',
      trialId: '12',
      symbol: '',
      usage: 'Optional' as const,
      outputs: '',
      decisionThreshold: '0.55',
      description: '',
    };
    expect(bindingFormProblems(ok)).toEqual([]);
    const bad = bindingFormProblems({
      ...ok,
      alias: 'EUR!',
      scope: 'strategy',
      trialId: '0',
      decisionThreshold: '2',
    });
    expect(bad).toHaveLength(4);
    // No scope chosen is a problem: the form never silently takes the widest one.
    expect(bindingFormProblems({ ...ok, scope: '' })).toEqual([
      'Choose a scope: one strategy (only that strategy reads it) or the whole organisation (every strategy calling the alias).',
    ]);
  });

  it('words evidence problems that hold at zero and one decision', () => {
    expect(evidenceProblemText('0 shadow decisions recorded; 48 needed.')).toBe(
      'no shadow decisions yet; 48 needed.',
    );
    expect(evidenceProblemText('Shadow: 1 shadow decisions recorded; 48 needed.')).toBe(
      'Shadow: 1 shadow decision recorded; 48 needed.',
    );
    expect(evidenceProblemText('Shadow: 12 shadow decisions recorded; 48 needed.')).toBe(
      'Shadow: 12 shadow decisions recorded; 48 needed.',
    );
    const cov = 'coverage 0.0 % < 95 % (the rest abstained — see the score log).';
    expect(evidenceProblemText(cov, 0)).toBe(
      'coverage: nothing to measure yet — no decisions recorded (≥ 95% of them must be scored).',
    );
    // With decisions recorded, "the rest abstained" is true and the engine's words stand.
    expect(evidenceProblemText(cov, 10)).toBe(cov);
    expect(evidenceProblemText('drift too high')).toBe('drift too high');
  });

  it('marks the preview record’s contract as not checked (the preview runs the evidence gates only)', () => {
    const gates = qualificationGates({ kind: 'preview', phase: 'Paper', releaseId: 1 });
    expect(gates[0]).toMatchObject({ gate: 'Contract', verdict: 'info' });
    expect(gates[0].detail).toContain('Not checked by the preview');
    expect(
      qualificationGates({ kind: 'qualification', phase: 'Paper', releaseId: 1 })[0].verdict,
    ).toBe('pass');
  });

  it('writes the Pine calls of a binding (required adds true)', () => {
    const lines = pineUsage(binding([]));
    expect(lines[0]).toBe('p = lascodia.ml.predict("binding:eur-trend", true)');
    expect(lines.some((l) => l.includes('lascodia.ml.confidence("binding:eur-trend")'))).toBe(true);
    expect(lines.at(-1)).toBe('edge = lascodia.ml.predict("binding:eur-trend", "edge", false)');
    expect(pineUsage({ ...binding([], 'Optional'), outputs: {} })[0]).toBe(
      'p = lascodia.ml.predict("binding:eur-trend")',
    );
  });
});

describe('revisions and effective intervals', () => {
  const revs = [
    rev({ id: 1, revisionNumber: 1, status: 'Superseded', effectiveToUtc: '2026-12-05T00:00:00Z' }),
    rev({
      id: 2,
      revisionNumber: 2,
      predecessorRevisionId: 1,
      effectiveFromUtc: '2026-12-05T00:00:00Z',
    }),
    rev({ id: 3, revisionNumber: 1, phase: 'Live', status: 'Staged', effectiveFromUtc: null }),
  ];

  it('groups per phase, newest first, and marks the current one', () => {
    const iv = revisionIntervals(revs);
    expect(iv.Paper.map((i) => i.revision.id)).toEqual([2, 1]);
    expect(iv.Paper[0].current).toBe(true);
    expect(iv.Paper[1].current).toBe(false);
    expect(iv.Live[0].neverEffective).toBe(true);
    expect(stagedRevision(binding(revs))?.id).toBe(3);
  });

  it('places intervals on a shared timeline', () => {
    const iv = revisionIntervals(revs).Paper;
    const now = Date.parse('2026-12-09T00:00:00Z');
    const span = timelineSpan(iv, now)!;
    const first = timelinePosition(iv[1], span, now)!;
    const second = timelinePosition(iv[0], span, now)!;
    expect(first.left).toBe(0);
    expect(first.width).toBeCloseTo(50, 5);
    expect(second.left).toBeCloseTo(50, 5);
    expect(timelinePosition(revisionIntervals(revs).Live[0], span, now)).toBeNull();
    expect(timelineSpan(revisionIntervals(revs).Live)).toBeNull();
  });

  it('says what a rollback does', () => {
    const b = binding(revs);
    expect(rollbackConsequence(b, 'Paper')).toMatch(/restores release #10 \(revision 1\)/);
    expect(rollbackConsequence(b, 'Live')).toMatch(/nothing to roll back/);
    const lone = binding([rev({ id: 9, revisionNumber: 1 })]);
    expect(rollbackConsequence(lone, 'Paper')).toMatch(/Required reads abstain/);
    expect(rollbackConsequence(lone, 'Paper')).toMatch(/Exits, stops/);
  });
});

describe('replica-checked switch', () => {
  it('waits for every expected replica and fails on one failure', () => {
    expect(replicaWait([]).text).toMatch(/No replica has reported/);
    expect(replicaWait([replica('Loaded'), replica('Pending')], 'h')).toMatchObject({
      loaded: 1,
      pending: 1,
    });
    expect(replicaWait([replica('Loaded'), replica('Loaded', 'other')], 'h').pending).toBe(1);
    expect(replicaWait([replica('Loaded'), replica('Failed')]).text).toMatch(
      /previous revision stays effective/,
    );
    expect(replicaWait([replica('Loaded'), replica('Loaded')]).text).toMatch(/All 2/);
  });
});

describe('qualification records', () => {
  const shadow = {
    releaseId: 10,
    fromUtc: null,
    toUtc: '2026-12-09T00:00:00Z',
    decisions: 40,
    scored: 40,
    coverage: 1,
    late: 0,
    lateFraction: 0,
    inferenceP50Ms: 1,
    inferenceP95Ms: 2,
    psi: 0.05,
    psiReference: 'calibration window',
    resolved: 20,
    meanPredicted: 0.4,
    observedRate: 0.42,
    calibrationDrift: 0.02,
    brier: 0.2,
    champion: {
      kind: 'none',
      revisionId: null,
      releaseId: null,
      matched: 0,
      candidateOnly: 40,
      championOnly: 0,
      disagreement: null,
      meanAbsoluteDelta: null,
      matchedResolved: 0,
      candidateBrier: null,
      championBrier: null,
      beatsChampion: null,
    },
    platform: null,
    verdict: 'Fail',
    problems: ['Shadow: 40 decisions; 100 needed.'],
  };

  it('lists the gates with their verdicts', () => {
    const rec: QualificationRecord = {
      phase: 'Live',
      shadow,
      paper: null,
      platformLifecycle: { action: 'ShadowChallenger', championRevisionId: 2 },
      refusals: [
        'The release targets another symbol.',
        'Platform lifecycle: the candidate does not beat the current revision.',
      ],
    };
    const gates = qualificationGates(rec);
    expect(gates.map((g) => [g.gate, g.verdict])).toEqual([
      ['Contract', 'fail'],
      ['Shadow gate', 'fail'],
      ['Paper gate', 'absent'],
      ['Platform lifecycle', 'fail'],
    ]);
    expect(gates[1].detail).toMatch(/100 needed/);
    expect(qualificationGates(null)).toEqual([]);
    expect(
      qualificationGates({
        phase: 'Paper',
        shadow: { ...shadow, verdict: 'Pass', problems: [] },
      })[1].verdict,
    ).toBe('pass');
  });

  it('reads the outcome and the typed record kind (pre-W11 rows without kind are qualifications)', () => {
    expect(qualificationOutcome({ status: 'Staged' })).toBe('staged');
    expect(qualificationOutcome({ status: 'Held' })).toBe('held');
    expect(qualificationOutcome({ status: 'Refused' })).toBe('refused');
    expect(qualificationOutcome(null)).toBe('unknown');
    expect(recordKind({ phase: 'Paper' })).toBe('qualification');
    expect(recordKind({ kind: 'rollback', rolledBackRevisionId: 9 })).toBe('rollback');
    expect(recordKind(null)).toBe('qualification');
  });

  it('words a revision replica check', () => {
    expect(replicaSummaryText(null)).toMatch(/No replica check/);
    expect(
      replicaSummaryText({
        outcome: 'Switched',
        expected: [
          { processKey: 'a', role: 'money-path', hostName: 'h1', lastSeenAtUtc: null },
          { processKey: 'b', role: 'research', hostName: 'h2', lastSeenAtUtc: null },
        ],
        reports: [
          {
            processKey: 'a',
            role: 'money-path',
            hostName: 'h1',
            state: 'Loaded',
            loadedBundleHash: 'x',
            loadMilliseconds: 12,
            maxVectorDifference: 0,
            error: null,
            reportedAtUtc: '2026-12-16T00:00:00Z',
          },
          {
            processKey: 'b',
            role: 'research',
            hostName: 'h2',
            state: 'Failed',
            loadedBundleHash: null,
            loadMilliseconds: null,
            maxVectorDifference: null,
            error: 'hash',
            reportedAtUtc: '2026-12-16T00:00:00Z',
          },
        ],
      }),
    ).toBe('Switched: 1 of 2 expected replica(s) loaded, 1 failed.');
  });
});

describe('binding realtime tickles (W11c)', () => {
  it('reads both pushes by binding id and refuses anything else', () => {
    expect(
      bindingTickleOf('researchStudioBindingRevision', {
        bindingId: 61,
        revisionId: 9,
        state: 'Active',
        summary: 'switched',
      }),
    ).toEqual({
      kind: 'revision',
      bindingId: 61,
      revisionId: 9,
      state: 'Active',
      summary: 'switched',
    });
    expect(
      bindingTickleOf('researchStudioReplicaReport', { bindingId: 61, state: 'Loaded' }),
    ).toMatchObject({
      kind: 'replica',
      bindingId: 61,
      revisionId: null,
    });
    expect(bindingTickleOf('researchStudioReplicaReport', { bindingId: null })).toBeNull();
    expect(bindingTickleOf('researchStudioBindingRevision', 'x')).toBeNull();
    expect(bindingTickleOf('researchStudioBindingRevision', { bindingId: -1 })).toBeNull();
  });
});

describe('write outcomes', () => {
  it('keeps the refusal data and never reports approval or step-up as failure', () => {
    expect(writeResult({ status: true, data: 5, message: null, responseCode: '00' })).toMatchObject(
      { kind: 'ok', data: 5 },
    );
    expect(
      writeResult({ status: false, data: null, message: null, responseCode: '-202-approval' }).kind,
    ).toBe('pending');
    const refused = writeResult({
      status: false,
      data: { status: 'Refused' },
      message: 'shadow gate',
      responseCode: '-11',
    });
    expect(refused).toMatchObject({
      kind: 'refused',
      message: 'shadow gate',
      data: { status: 'Refused' },
    });
    expect(writeErrorResult({ status: 401, error: { responseCode: '-401-stepup' } }).kind).toBe(
      'stepup',
    );
    expect(writeErrorResult({ status: 503, error: {} }).message).toMatch(
      /disabled by a platform operator/,
    );
    expect(writeErrorResult({ status: 400, error: { message: 'stale version' } }).message).toBe(
      'stale version',
    );
  });
});
