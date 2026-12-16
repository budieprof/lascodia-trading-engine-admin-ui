import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';

import {
  isPooledRun,
  parseReportedMetrics,
  binaryKind,
  cellSummary,
  contractLimit,
  featureSetsOf,
  filterPackages,
  foldModelMap,
  formatBytes,
  imageVerdict,
  importProblems,
  importRefusal,
  isTrainingDataPending,
  parseFeatureNames,
  parseKnownVectors,
  quotaBlocker,
  quotaMeters,
  nextSessionFreeUtc,
  quotaGate,
  quotaSessionLines,
  sessionHolder,
  sessionsInUseText,
  scriptUnavailableReason,
  sha256Hex,
  verificationRows,
} from './notebook-logic';
import type { NotebookQuota, NotebookQuotaSession } from '../types/governance.types';

const quota = (over: Partial<NotebookQuota> = {}): NotebookQuota => ({
  activeSessions: 1,
  maxSessions: 4,
  maxActiveSessions: 4,
  sessions: [],
  full: false,
  fullReason: null,
  cpuMinutesThisMonth: 850,
  cpuMinutesPerMonth: 1000,
  storageBytes: 5 * 1024 * 1024,
  storageLimitBytes: 100 * 1024 * 1024,
  notebooksAllowedByPolicy: true,
  ...over,
});

describe('quota meters', () => {
  it('text with every meter; tone at 80 % and at the limit', () => {
    const [s, cpu, st] = quotaMeters(quota());
    expect(s).toMatchObject({ text: '1 of 4', tone: 'ok', ratio: 0.25 });
    expect(cpu).toMatchObject({ text: '850 of 1000', tone: 'warn' });
    expect(st.text).toBe('5.0 MB of 100 MB');
    expect(quotaMeters(quota({ activeSessions: 4 }))[0].tone).toBe('bad');
    expect(quotaMeters(quota({ maxSessions: 0 }))[0].ratio).toBeNull();
  });

  it('says why a new notebook would be refused', () => {
    expect(quotaBlocker(quota())).toBeNull();
    expect(quotaBlocker(quota({ notebooksAllowedByPolicy: false }))).toMatch(/policy/);
    expect(quotaBlocker(quota({ activeSessions: 4, full: true }))).toMatch(/in use/);
    expect(
      quotaBlocker(
        quota({ activeSessions: 4, full: true, fullReason: 'All 4 notebook sessions are in use.' }),
      ),
    ).toBe('All 4 notebook sessions are in use.');
    expect(quotaBlocker(quota({ cpuMinutesThisMonth: 1000 }))).toMatch(/used up/);
  });

  it('bytes', () => {
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(2048)).toBe('2.0 KB');
    expect(formatBytes(3 * 1024 ** 3)).toBe('3.0 GB');
    expect(formatBytes(null)).toBe('—');
  });
});

describe('manifests', () => {
  it('filters and sorts the package lock', () => {
    const pkgs = [
      { name: 'pandas', version: '2.2.1' },
      { name: 'Numpy', version: '1.26.4' },
      { name: 'lascodia-research', version: '0.9.0' },
    ];
    expect(filterPackages(pkgs, '').map((p) => p.name)).toEqual([
      'lascodia-research',
      'Numpy',
      'pandas',
    ]);
    expect(filterPackages(pkgs, 'NUM').map((p) => p.name)).toEqual(['Numpy']);
    expect(filterPackages(pkgs, '2.2').map((p) => p.name)).toEqual(['pandas']);
  });

  it('warns when the kernel did not run the pinned image', () => {
    expect(
      imageVerdict({ imageMatchesPin: true, imageDigest: 'sha256:a', imageRef: 'img@sha256:a' }).ok,
    ).toBe(true);
    const bad = imageVerdict({
      imageMatchesPin: false,
      imageDigest: 'sha256:b',
      imageRef: 'img@sha256:a',
    });
    expect(bad.ok).toBe(false);
    expect(bad.text).toMatch(/^WARNING: .*sha256:b.*NOT the pinned img@sha256:a/);
  });

  it('script export reason and cell summary', () => {
    expect(scriptUnavailableReason({ scriptKept: true })).toBeNull();
    expect(scriptUnavailableReason({ scriptKept: false })).toMatch(/storage quota/);
    expect(
      cellSummary({
        executedCells: [
          {
            seq: 1,
            notebook: null,
            cellId: null,
            executionCount: 1,
            codeSha256: 'a',
            atUtc: null,
            ok: true,
          },
          {
            seq: 2,
            notebook: null,
            cellId: null,
            executionCount: 2,
            codeSha256: 'b',
            atUtc: null,
            ok: false,
          },
        ],
      }),
    ).toEqual({ total: 2, failed: 1 });
  });
});

describe('model import pre-checks', () => {
  const bytes = (...b: number[]) => new Uint8Array(b);
  it('recognises the binary formats the engine refuses', () => {
    expect(binaryKind(bytes(0x80, 0x04, 0x95))).toBe('a Python pickle');
    expect(binaryKind(bytes(0x50, 0x4b, 0x03, 0x04))).toBe('a zip archive');
    expect(binaryKind(bytes(0x7f, 0x45, 0x4c, 0x46))).toBe('an ELF executable');
    expect(binaryKind(bytes(0x4d, 0x5a, 0x90))).toBe('a Windows (PE) executable');
    expect(binaryKind(bytes(0xcf, 0xfa, 0xed, 0xfe))).toBe('a Mach-O executable');
    expect(binaryKind(bytes(0x93, 0x4e, 0x55, 0x4d, 0x50, 0x59))).toBe('a numpy file');
    expect(binaryKind(bytes(0x08, 0x07, 0x00, 0x12))).toMatch(/ONNX/);
    expect(binaryKind(new TextEncoder().encode('{"weights":[1]}'))).toBeNull();
    expect(importRefusal('a zip archive')).toMatch(/declarative JSON/);
  });

  it('computes the SHA-256 the engine recomputes', async () => {
    const text = '{"weights":[0.5],"intercept":0,"link":"logit"}';
    const expected = createHash('sha256').update(text).digest('hex');
    expect(await sha256Hex(text)).toBe(expected);
  });

  it('parses feature names and known vectors', () => {
    expect(parseFeatureNames('a, b\nc,,a')).toEqual({
      names: ['a', 'b', 'c', 'a'],
      duplicates: ['a'],
    });
    const ok = parseKnownVectors('# x => y\n1, 2 => 0.25\n3,4;0.75\n', 2);
    expect(ok).toEqual({
      vectors: [
        { input: [1, 2], output: 0.25 },
        { input: [3, 4], output: 0.75 },
      ],
      problem: null,
    });
    expect(parseKnownVectors('1,2,3 => 1', 2).problem).toMatch(/Line 1: 3 input/);
    expect(parseKnownVectors('1, x => 1', 2).problem).toMatch(/finite/);
    expect(parseKnownVectors('1 2', 2).problem).toMatch(/x1, x2/);
  });

  it('lists every pre-send problem', () => {
    const base = {
      format: 'linear/1',
      modelJson: '{"weights":[1,2],"intercept":0,"link":"logit"}',
      featureNames: ['a', 'b'],
      duplicates: [],
      vectors: Array.from({ length: 8 }, () => ({ input: [1, 2], output: 0.5 })),
      vectorProblem: null,
      minKnownVectors: 8,
      maxBytes: 4_000_000,
      trainerName: 'LogisticTrainer',
      trainerVersion: '1.0',
    };
    expect(importProblems(base)).toEqual([]);
    const bad = importProblems({
      ...base,
      modelJson: '{x',
      vectors: [],
      trainerName: '',
      duplicates: ['a'],
      maxBytes: 1,
    });
    expect(bad.join(' ')).toMatch(/not valid JSON/);
    expect(bad.join(' ')).toMatch(/limit is/);
    expect(bad.join(' ')).toMatch(/unique/);
    expect(bad.join(' ')).toMatch(/at least 8/);
    expect(bad.join(' ')).toMatch(/Name the trainer/);
  });

  it('reads contract limits case-insensitively and verification records', () => {
    expect(contractLimit({ minKnownVectors: 8 }, 'MinKnownVectors')).toBe(8);
    expect(contractLimit({}, 'x')).toBeNull();
    expect(contractLimit(null, 'x')).toBeNull();
    const rows = verificationRows({
      knownVectors: { passed: true, maxError: 1e-9 },
      sha256: 'ok',
      sizeBytes: 12,
    });
    expect(rows[0]).toMatchObject({ check: 'knownVectors', passed: true });
    expect(rows[1]).toEqual({ check: 'sha256', passed: null, detail: 'ok' });
    expect(verificationRows(null)).toEqual([]);
  });
});

describe('custom trainers', () => {
  it('needs a model per fold', () => {
    expect(
      foldModelMap([
        { fold: 0, importId: '11' },
        { fold: 1, importId: '12' },
      ]),
    ).toEqual({
      folds: { 0: 11, 1: 12 },
      problem: null,
    });
    expect(foldModelMap([{ fold: 0, importId: '' }]).problem).toMatch(/^Fold 1:/);
    expect(foldModelMap([]).problem).toMatch(/no folds/);
  });

  it('pending statuses', () => {
    expect(isTrainingDataPending('Queued')).toBe(true);
    expect(isTrainingDataPending('Completed')).toBe(false);
    expect(isTrainingDataPending(null)).toBe(false);
  });
});

describe('featureSetsOf', () => {
  it('reads features.sets from a commented document', () => {
    const doc =
      '{ // x\n "features": { "sets": { "control": ["a"], "candidate": ["a", "b"], "bad": 3 } }, }';
    expect(featureSetsOf(doc)).toEqual({ control: ['a'], candidate: ['a', 'b'] });
    expect(featureSetsOf('{')).toEqual({});
    expect(featureSetsOf(null)).toEqual({});
  });
});

describe('W11c trainer-reported metrics', () => {
  const known = { brier: 'Pooled Brier', auc: 'AUC' };

  it('parses name = number lines (comments and blanks ignored)', () => {
    expect(parseReportedMetrics('# extras\noob_auc = 0.61\n\nfit_seconds: 12', known)).toEqual({
      metrics: { oob_auc: 0.61, fit_seconds: 12 },
      problems: [],
    });
  });

  it('refuses engine metric names, repeats, non-identifiers, non-finite values and malformed lines', () => {
    const r = parseReportedMetrics(
      'Brier = 0.2\nx = 1\nx = 2\n1bad = 3\ny = NaN\nz = Infinity\njust text',
      known,
    );
    expect(r.metrics).toEqual({});
    expect(r.problems).toEqual([
      'Line 1: "Brier" is an engine metric; a trainer may not report it.',
      'Line 3: "x" repeats.',
      'Line 4: "1bad" is not an identifier.',
      'Line 5: "NaN" is not a finite number.',
      'Line 6: "Infinity" is not a finite number.',
      'Line 7: write "name = number".',
    ]);
  });

  it('caps the map at 32 metrics', () => {
    const lines = Array.from({ length: 33 }, (_, i) => `m${i} = ${i}`).join('\n');
    expect(parseReportedMetrics(lines, null).problems).toEqual(['At most 32 reported metrics.']);
  });

  it('a pooled run is read from the list summary streams, else the full summary', () => {
    expect(isPooledRun({ listSummary: { streams: [1, 2] } })).toBe(true);
    expect(isPooledRun({ listSummary: { streams: [1] }, summary: { pooledDatasets: [1] } })).toBe(
      false,
    );
    expect(isPooledRun({ summary: { pooledDatasets: [1] } })).toBe(true);
    expect(isPooledRun({})).toBe(false);
  });
});

describe('quota before starting a session (re-review B3)', () => {
  const s = (o: Partial<NotebookQuotaSession> = {}): NotebookQuotaSession => ({
    id: 5,
    status: 'Running',
    expiresAtUtc: '2026-12-16T18:00:00Z',
    mine: false,
    ownerDisplayName: null,
    studyId: null,
    ...o,
  });

  it('says whose each session is: yours, by a name, or by another member', () => {
    expect(sessionHolder(s({ mine: true }))).toBe('yours');
    expect(sessionHolder(s({ ownerDisplayName: 'Ada Lovelace' }))).toBe('by Ada Lovelace');
    expect(sessionHolder(s())).toBe('by another member (name not visible)');
    const q = quota({
      activeSessions: 1,
      maxSessions: 1,
      maxActiveSessions: 1,
      sessions: [s({ mine: true })],
      full: true,
    });
    expect(sessionsInUseText(q)).toBe('1 of 1 session in use — yours');
    expect(
      sessionsInUseText(
        quota({ activeSessions: 2, sessions: [s(), s({ id: 6, ownerDisplayName: 'Bo' })] }),
      ),
    ).toBe('2 of 4 sessions in use — by another member (name not visible), by Bo');
    expect(sessionsInUseText(quota({ activeSessions: 0 }))).toBe('0 of 4 sessions in use');
  });

  it('a session frees up at the earliest expiry (UTC)', () => {
    const q = quota({
      sessions: [
        s({ id: 1, expiresAtUtc: '2026-12-16T20:00:00Z' }),
        s({ id: 2, expiresAtUtc: '2026-12-16T18:30:00Z' }),
      ],
    });
    expect(nextSessionFreeUtc(q)).toBe('2026-12-16T18:30:00Z');
    expect(nextSessionFreeUtc(quota())).toBeNull();
    expect(quotaSessionLines(q)[1]).toMatchObject({
      id: 2,
      holder: 'by another member (name not visible)',
      expires: '16 Dec 2026, 18:30 UTC',
    });
  });

  it('confirm only on a readable quota with room: loading, unreadable and full are disabled', () => {
    expect(quotaGate({ loading: true })).toMatchObject({ kind: 'loading', canConfirm: false });
    expect(quotaGate({ error: 'HTTP 500' })).toMatchObject({
      kind: 'error',
      canConfirm: false,
    });
    expect(quotaGate({ error: 'HTTP 500' }).reason).toContain('could not be read; retry');
    expect(quotaGate({ quota: quota() })).toMatchObject({ kind: 'ok', canConfirm: true });
    const full = quotaGate({
      quota: quota({ full: true, fullReason: 'All 1 notebook session(s) are in use.' }),
    });
    expect(full).toMatchObject({
      kind: 'blocked',
      canConfirm: false,
      reason: 'All 1 notebook session(s) are in use.',
    });
  });
});
