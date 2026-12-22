import { describe, expect, it } from 'vitest';

import { DESCRIPTOR_SCHEMA } from '../types/ri-judgment.types';
import {
  riBenchResult,
  riBenchRun,
  riDescriptor,
  riRelated,
  riRelatedItem,
  riRelatedNone,
} from '../testing/ri-fixtures-judgment';
import {
  channelRanks,
  classificationTone,
  descriptorDimensions,
  factKnown,
  factLabel,
  failureLines,
  metricRows,
  noRelevantPrecedent,
  rateText,
  ratioText,
  relatedItemRoute,
  relatedQueryProblems,
  resultForViewer,
  sealCascade,
  sealProblems,
  sealedItemRoute,
  startRunProblems,
  visibleToViewer,
} from './ri-judgment';

describe('descriptor dimensions (mirror of ExperimentDescriptorDocument.Schema)', () => {
  it('the schema has the engine’s seven dimensions and 42 facts, in order', () => {
    expect(DESCRIPTOR_SCHEMA.map(([d]) => d)).toEqual([
      'decision',
      'mechanism',
      'information',
      'population',
      'intervention',
      'outcome',
      'provenance',
    ]);
    expect(DESCRIPTOR_SCHEMA.reduce((n, [, f]) => n + f.length, 0)).toBe(42);
  });

  it('every fact is present; omitted and unknown facts are explicit, never dropped or guessed', () => {
    const dims = descriptorDimensions(riDescriptor().descriptor, riDescriptor().unknowns);
    expect(dims).toHaveLength(7);
    const all = dims.flatMap((d) => d.facts);
    expect(all).toHaveLength(42);
    const by = (p: string) => all.find((f) => f.path === p)!;
    expect(by('decision.kind')).toMatchObject({
      known: true,
      source: 'deterministic',
      values: ['entry-selection'],
    });
    expect(by('decision.statement')).toMatchObject({
      known: true,
      source: 'extracted',
      quote: 'enter long when the squeeze resolves up',
      alternate: 'long entries on an upward compression break',
    });
    expect(by('population.instruments').values).toEqual(['EURUSD']);
    expect(by('information.featureLineage').source).toBe('derived');
    // explicitly unknown in the document
    expect(by('population.session')).toMatchObject({ known: false, source: 'unknown', values: [] });
    // omitted from the document entirely
    expect(by('outcome.minimumUsefulEffect')).toMatchObject({ known: false, source: 'unknown' });
    expect(dims.find((d) => d.dimension === 'population')!.known).toBe(2);
  });

  it('a fact the engine lists in unknowns is unknown even if a value slipped into the document', () => {
    const doc = { dimensions: { outcome: { horizon: { value: '20 bars', source: 'derived' } } } };
    const dims = descriptorDimensions(doc, ['outcome.horizon']);
    expect(
      dims.find((d) => d.dimension === 'outcome')!.facts.find((f) => f.fact === 'horizon')!.known,
    ).toBe(false);
    expect(
      descriptorDimensions(null)
        .flatMap((d) => d.facts)
        .every((f) => !f.known),
    ).toBe(true);
  });

  it('factKnown follows DescriptorFact.Known (source other than unknown AND a value)', () => {
    expect(factKnown({ value: 'x', source: 'deterministic' })).toBe(true);
    expect(factKnown({ value: '  ', source: 'deterministic' })).toBe(false);
    expect(factKnown({ value: 'x', source: 'unknown' })).toBe(false);
    expect(factKnown({ values: ['a'], source: 'extracted' })).toBe(true);
    expect(factKnown(undefined)).toBe(false);
    expect(factLabel('minimumUsefulEffect')).toBe('Minimum useful effect');
  });
});

describe('related work', () => {
  it('validator mirror: q ≤ 1000, take 1–50, subjectKind enum, q OR subject', () => {
    expect(relatedQueryProblems({ q: 'x' })).toEqual([]);
    expect(relatedQueryProblems({ subjectKind: 'descriptor', subjectId: 3 })).toEqual([]);
    expect(relatedQueryProblems({})).toContain('Give a question, or a record (kind and id).');
    expect(relatedQueryProblems({ subjectKind: 'descriptor', subjectId: 0 })).toContain(
      'Give a question, or a record (kind and id).',
    );
    expect(relatedQueryProblems({ q: 'a'.repeat(1001) })[0]).toMatch(/at most 1000/);
    expect(relatedQueryProblems({ q: 'x', take: 51 })).toContain('Take between 1 and 50 results.');
    expect(relatedQueryProblems({ q: 'x', take: 0 })).toContain('Take between 1 and 50 results.');
    expect(relatedQueryProblems({ q: 'x', subjectKind: 'study' as never, subjectId: 1 })).toContain(
      'subjectKind is descriptor, question or finding.',
    );
  });

  it('channel ranks in the engine’s channel order; routes per kind; no relevant precedent is its own state', () => {
    expect(channelRanks(riRelatedItem())).toEqual([
      { channel: 'identity', rank: 1 },
      { channel: 'lexical', rank: 2 },
    ]);
    expect(relatedItemRoute(riRelatedItem())).toBe('/research-studio/intelligence/descriptors/31');
    expect(relatedItemRoute({ kind: 'question', id: 44, descriptorId: null, questionId: 44 })).toBe(
      '/research-studio/intelligence/questions/44',
    );
    expect(
      relatedItemRoute({ kind: 'other', id: 1, descriptorId: null, questionId: null }),
    ).toBeNull();
    expect(noRelevantPrecedent(riRelatedNone())).toBe(true);
    expect(noRelevantPrecedent(riRelated())).toBe(false);
    expect(classificationTone('genuine-contradiction')).toBe('bad');
    expect(classificationTone('likely-duplicate')).toBe('warn');
  });
});

describe('benchmark', () => {
  it('ratios always carry their denominator; a zero denominator is "no cases", not 0 %', () => {
    expect(ratioText({ numerator: 86, denominator: 94, rate: 0.9149 })).toBe('86/94 (91.5 %)');
    expect(ratioText({ numerator: 0, denominator: 0 })).toBe('0/0 (no cases)');
    expect(ratioText(null)).toBe('—');
  });

  it('metric rows from a completed run; none while queued', () => {
    const rows = metricRows(riBenchRun().metrics)!;
    expect(rows.find((r) => r.label.startsWith('All required'))!.value).toBe('261/289 (90.3 %)');
    expect(rows.find((r) => r.label === 'Restricted disclosures')).toMatchObject({
      value: '0',
      tone: 'ok',
    });
    expect(metricRows({})).toBeNull();
    expect(metricRows(null)).toBeNull();
  });

  it('start-run validator mirror', () => {
    expect(startRunProblems({ mode: 'offline', retrieval: 'relatedWork' })).toEqual([]);
    expect(startRunProblems({ mode: 'realModel', retrieval: 'relatedWork' })).toContain(
      'A real-model run is charged to a mandate: give its id.',
    );
    expect(
      startRunProblems({ mode: 'realModel', retrieval: 'relatedWork', mandateId: 12 }),
    ).toEqual([]);
    expect(
      startRunProblems({ mode: 'x' as never, retrieval: 'y' as never, label: 'l'.repeat(65) }),
    ).toHaveLength(3);
  });

  it('sealed case material is dropped for a viewer without intel.admin, kept for intel.admin', () => {
    const r = riBenchResult({ failures: ['harness: said differentiate, registered nothing'] });
    expect(resultForViewer(r, true).question).toContain('SEALED-CASE-QUESTION');
    const scrubbed = resultForViewer(r, false);
    expect(scrubbed).toMatchObject({
      question: null,
      expectation: null,
      detail: null,
      failures: null,
    });
    expect(scrubbed.passed).toBe(true);
    expect(failureLines(r.failures)).toEqual(['harness: said differentiate, registered nothing']);
    expect(failureLines({ a: 1 })).toEqual([]);
  });
});

describe('sealing', () => {
  it('visibleToViewer drops sealed rows for non-admins and keeps everything for intel.admin', () => {
    const rows = [
      { id: 1, s: false },
      { id: 2, s: true },
    ];
    expect(visibleToViewer(rows, false, (r) => r.s).map((r) => r.id)).toEqual([1]);
    expect(visibleToViewer(rows, true, (r) => r.s).map((r) => r.id)).toEqual([1, 2]);
  });

  it('seal validator mirror: kind, id, reason required to seal (≤ 500), optional to unseal', () => {
    expect(sealProblems(true, 'question', 7, 'held out for evaluation')).toEqual([]);
    expect(sealProblems(true, 'question', 7, '')).toHaveLength(1);
    expect(sealProblems(false, 'finding', 7, '')).toEqual([]);
    expect(sealProblems(true, 'benchmarkCase', 7, 'reason')).toContain(
      'kind is question, finding, descriptor or import.',
    );
    expect(sealProblems(true, 'import', 0, 'reason')).toHaveLength(1);
    expect(sealProblems(false, 'import', 3, 'r'.repeat(501))[0]).toMatch(/at most 500/);
  });

  it('cascade words and routes per kind', () => {
    expect(sealCascade('question')).toMatch(/findings, decision records and descriptors/);
    expect(sealCascade('import')).toMatch(/materialised/);
    expect(sealedItemRoute('question', 7)).toBe('/research-studio/intelligence/questions/7');
    expect(sealedItemRoute('descriptor', 7)).toBe('/research-studio/intelligence/descriptors/7');
    expect(sealedItemRoute('benchmarkCase', 7)).toBeNull();
  });
});

describe('rateText', () => {
  it('a missing rate is named, never 0.0 %', () => {
    expect(rateText(0.9031)).toBe('90.3 %');
    expect(rateText(0)).toBe('0.0 %');
    expect(rateText(null)).toBe('rate not recorded');
    expect(rateText(undefined)).toBe('rate not recorded');
    expect(rateText(Number.NaN)).toBe('rate not recorded');
  });
});
