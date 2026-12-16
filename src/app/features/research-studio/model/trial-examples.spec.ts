import { describe, expect, it } from 'vitest';
import { HttpErrorResponse } from '@angular/common/http';

import type { TrialExampleColumn, TrialExampleVerification } from '../types/examples.types';
import {
  clampPageSize,
  columnHeader,
  columnTitle,
  exampleCell,
  examplesPager,
  examplesRefusal,
  examplesRefusalOfEnvelope,
  examplesRefusalOfError,
  exclusionText,
  isEnsembleTrialKey,
  orderedColumns,
  PROOF_LABELS,
  unverifiedProof,
  rowHasPrediction,
  verificationBadge,
  verificationChecks,
} from './trial-examples';

const col = (o: Partial<TrialExampleColumn> = {}): TrialExampleColumn => ({
  index: 0,
  name: 'momentum',
  id: 'f.momentum',
  type: 'float',
  unit: 'price',
  min: null,
  max: null,
  origin: 'pine',
  dependsOn: [],
  datasets: ['EURUSD H1'],
  withheld: false,
  withheldReason: null,
  ...o,
});

const verification = (o: Partial<TrialExampleVerification> = {}): TrialExampleVerification => ({
  method: 'digests+fitKey+storedPredictions',
  partitionRowsDigest: 'abcdef0123456789',
  foldRowDigestsMatched: true,
  foldsChecked: 3,
  dataSnapshotsMatched: true,
  runtimeMatched: true,
  runtimeChanged: false,
  runRuntime: null,
  currentRuntime: null,
  fitKey: 'fold-zero-fit-key',
  fitKeyNote: null,
  testRowsChecked: 120,
  storedPredictionsMatched: true,
  rebuiltAtUtc: '2026-12-16T10:00:00Z',
  fromCache: false,
  ...o,
});

describe('training example refusals', () => {
  it('names every refusal the engine can give, in its own words', () => {
    expect(examplesRefusal('-11', 'examples.unverified: fold 1 rows differ')).toMatchObject({
      kind: 'unverified',
      message: 'fold 1 rows differ',
    });
    expect(
      examplesRefusal(
        '-11',
        'holdout.sealed: these rows reach the holdout [2024-01-01, 2025-01-01)',
      ).kind,
    ).toBe('holdoutSealed');
    expect(examplesRefusal('-11', 'run.quarantined: run 41 is quarantined').kind).toBe(
      'quarantined',
    );
    expect(examplesRefusal('-11', 'data.corrected: the EURUSD data changed').kind).toBe(
      'dataCorrected',
    );
    expect(
      examplesRefusal(
        '-11',
        'EURUSD H1 data is opted out of research for this organisation (dataset rule #3).',
      ).kind,
    ).toBe('dataRights');
    expect(examplesRefusal('-11', 'Trial candidate/ens:blend is an ensemble: …').kind).toBe(
      'ensemble',
    );
    expect(
      examplesRefusal(
        '-11',
        'Training examples are read from a completed development run or a completed final evaluation.',
      ).kind,
    ).toBe('notCompleted');
    expect(examplesRefusal('-403', 'Your access does not include study source').kind).toBe(
      'rights',
    );
    expect(examplesRefusal('-14', 'Trial not found').kind).toBe('notFound');
    expect(examplesRefusal('-503', 'previews disabled').kind).toBe('disabled');
    expect(examplesRefusal('-11', 'something else').kind).toBe('error');
  });

  it('re-review B1: names the failed content proof of an examples.unverified refusal', () => {
    const r = examplesRefusal(
      '-11',
      'examples.unverified: foldRowDigests: fold 1’s rebuilt rows do not match the stored row digests.',
    );
    expect(r).toMatchObject({
      kind: 'unverified',
      proof: 'foldRowDigests',
      proofLabel: 'Fold row digests',
      message: 'fold 1’s rebuilt rows do not match the stored row digests.',
    });
    expect(r.title).toContain('fold row digests proof failed');
    for (const proof of [
      'dataSnapshots',
      'foldRowCounts',
      'foldWindow',
      'exclusions',
      'fitKey',
      'storedPredictions',
      'featureProgram',
    ] as const) {
      const x = examplesRefusal('-11', `examples.unverified: ${proof}: detail of ${proof}`);
      expect(x.proof).toBe(proof);
      expect(x.proofLabel).toBe(PROOF_LABELS[proof]);
      expect(x.message).toBe(`detail of ${proof}`);
    }
    // An unknown token is not mistaken for a proof: the whole message is shown.
    expect(examplesRefusal('-11', 'examples.unverified: fold 1: rows differ')).toMatchObject({
      proof: null,
      proofLabel: null,
      message: 'fold 1: rows differ',
    });
    expect(unverifiedProof('runtime: x')).toEqual({ proof: null, detail: 'runtime: x' });
    expect(examplesRefusal('-11', 'holdout.sealed: x').proof).toBeNull();
  });

  it('reads envelopes and transport errors', () => {
    expect(
      examplesRefusalOfEnvelope({
        status: true,
        data: {} as never,
        message: null,
        responseCode: '00',
      }),
    ).toBeNull();
    expect(
      examplesRefusalOfEnvelope({
        status: false,
        data: null,
        message: 'holdout.sealed: x',
        responseCode: '-11',
      })?.kind,
    ).toBe('holdoutSealed');
    const e503 = new HttpErrorResponse({
      status: 503,
      error: { responseCode: '-503', message: 'off' },
    });
    expect(examplesRefusalOfError(e503).kind).toBe('disabled');
    const e403 = new HttpErrorResponse({
      status: 403,
      error: { responseCode: '-403', message: 'no' },
    });
    expect(examplesRefusalOfError(e403).kind).toBe('rights');
  });

  it('recognises ensemble and stacking trial keys', () => {
    expect(isEnsembleTrialKey('candidate/ens:blend')).toBe(true);
    expect(isEnsembleTrialKey('candidate/stack:meta')).toBe(true);
    expect(isEnsembleTrialKey('candidate/trees')).toBe(false);
  });
});

describe('verification', () => {
  it('lists every check and badges a proven page', () => {
    const checks = verificationChecks(verification());
    expect(checks.map((c) => c.label)).toEqual([
      'Fold row digests',
      'Data snapshots',
      'Runtime',
      'Fit key',
      'Stored predictions',
    ]);
    expect(checks.every((c) => c.ok)).toBe(true);
    expect(verificationBadge(verification())).toMatchObject({ ok: true });
    expect(verificationBadge(verification()).text).toContain('digests+fitKey+storedPredictions');
    expect(verificationBadge(verification({ fromCache: true })).text).toContain('from cache');
  });

  it('a non-comparable fit key is explained, not a failure', () => {
    const v = verification({
      fitKey: 'notComparable',
      fitKeyNote: 'policy changed since the run',
      method: 'digests+storedPredictions',
    });
    const fk = verificationChecks(v).find((c) => c.label === 'Fit key')!;
    expect(fk.ok).toBe(false);
    expect(fk.detail).toContain('policy changed since the run');
    expect(verificationBadge(v).ok).toBe(true);
    expect(verificationBadge(verification({ runtimeMatched: false })).ok).toBe(false);
  });

  it('re-review B1: a runtime change proven by every content proof is served, not an error', () => {
    const v = verification({
      runtimeMatched: false,
      runtimeChanged: true,
      runRuntime: 'rt:1.0.0+1a82020c/710d9be1bd04|reg:a8469c87',
      currentRuntime: 'rt:1.0.0+5ee8844a/3eddec9be670|reg:a8469c87',
    });
    const badge = verificationBadge(v);
    expect(badge.ok).toBe(true);
    expect(badge.text).toMatch(/^Served on a newer engine runtime — proven identical: /);
    expect(badge.runtimeChange).toEqual({
      run: 'rt:1.0.0+1a82020c/710d9be1bd04|reg:a8469c87',
      current: 'rt:1.0.0+5ee8844a/3eddec9be670|reg:a8469c87',
    });
    const rt = verificationChecks(v).find((c) => c.label === 'Runtime')!;
    expect(rt.ok).toBe(true);
    expect(rt.detail).toContain('rt:1.0.0+1a82020c');
    expect(rt.detail).toContain('rt:1.0.0+5ee8844a');
    expect(verificationBadge(verification()).runtimeChange).toBeNull();
    expect(verificationBadge(verification()).text).toMatch(/^Verified/);
    // A changed runtime with a failed content check is still "Not verified".
    expect(verificationBadge({ ...v, storedPredictionsMatched: false }).text).toContain(
      'Not verified: stored predictions',
    );
  });
});

describe('columns and cells', () => {
  it('headers carry unit and non-float type; titles carry provenance and the withheld rule', () => {
    expect(columnHeader(col())).toBe('momentum (price)');
    expect(columnHeader(col({ unit: 'none', type: 'bool', name: 'flag' }))).toBe('flag (bool)');
    expect(columnHeader(col({ unit: 'none' }))).toBe('momentum');
    expect(columnTitle(col({ withheld: true, withheldReason: 'licensed: CME depth' }))).toContain(
      'WITHHELD: licensed: CME depth',
    );
    expect(
      orderedColumns([col({ index: 1, name: 'b' }), col({ index: 0, name: 'a' })]).map(
        (c) => c.name,
      ),
    ).toEqual(['a', 'b']);
  });

  it('a withheld column is never blank or na; na and values are distinct', () => {
    const row = {
      rowId: 30,
      decisionTimeUtc: '2020-03-03T07:00:00Z',
      symbol: 'EURUSD',
      values: [0.00012345, null, 1.5],
      label: 1,
      targetValue: null,
      fitTarget: 1,
      netR: 2,
      outcome: 'Profit',
      resolveTimeUtc: null,
      sampleWeight: null,
      exclusionReason: null,
    };
    expect(exampleCell(row, col({ index: 0 }))).toEqual({ kind: 'value', text: '1.2345e-4' });
    expect(exampleCell(row, col({ index: 1 }))).toEqual({ kind: 'na' });
    expect(exampleCell(row, col({ index: 2 }))).toEqual({ kind: 'value', text: '1.5' });
    expect(exampleCell(row, col({ index: 2, withheld: true, withheldReason: 'licensed' }))).toEqual(
      {
        kind: 'withheld',
        reason: 'licensed',
      },
    );
  });

  it('words exclusions; only test rows have predictions', () => {
    expect(exclusionText('calibrationEmbargoed')).toContain('embargoed');
    expect(exclusionText('cohortSplit')).toContain('cross-section');
    expect(exclusionText(null)).toBe('—');
    expect(rowHasPrediction('test')).toBe(true);
    expect(rowHasPrediction('fit')).toBe(false);
  });
});

describe('pager', () => {
  it('pages within the engine cap', () => {
    expect(
      examplesPager({ currentPage: 2, itemCountPerPage: 50, totalItemCount: 120 }, 50),
    ).toEqual({
      page: 2,
      pages: 3,
      first: 51,
      last: 100,
      total: 120,
    });
    expect(
      examplesPager({ currentPage: 1, itemCountPerPage: 50, totalItemCount: 0 }, 0),
    ).toMatchObject({ first: 0, last: 0, pages: 1 });
    expect(clampPageSize(500)).toBe(200);
    expect(clampPageSize(0)).toBe(50);
  });
});
