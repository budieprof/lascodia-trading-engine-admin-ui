import { describe, expect, it } from 'vitest';

import { NOW, SELECTION, TO, filledDraft } from './testing/design-fixtures';
import {
  NOT_AVAILABLE_YET,
  checkWords,
  designRequest,
  emptyDraft,
  readAnswer,
  scopeOf,
  searchAllowanceCount,
  statusWords,
  unseparatedRivals,
  validateDesign,
} from './design-record.logic';

describe('chart-lab design record logic', () => {
  const scope = scopeOf(SELECTION)!;

  it('prefills the scope from the selection window', () => {
    expect(scope).toEqual({
      symbol: 'EURUSD',
      timeframe: 'H1',
      fromUtc: '2026-11-02T00:00:00.000Z',
      toUtc: '2026-11-09T00:00:00.000Z',
    });
    expect(scopeOf(null)).toBeNull();
  });

  it('accepts a complete draft', () => {
    expect(validateDesign(7, scope, filledDraft(), NOW)).toEqual([]);
  });

  it('mirrors the engine refusals as field errors', () => {
    const fields = validateDesign(null, null, emptyDraft(), NOW).map((e) => e.field);
    for (const f of [
      'questionId',
      'title',
      'mechanism',
      'decision.action',
      'decision.currentDefault',
      'precedent.noPrecedentReason',
      'rivals[0].explanation',
      'discriminating.mechanismPrediction',
      'discriminating.cheapestControl',
      'feasibility.data.available',
      'feasibility.data.note',
      'cost.computeSeconds',
      'cost.cheaperFirst',
      'rule.searchAllowance',
      'rule.outcomes[1].action',
      'scope',
    ])
      expect(fields).toContain(f);
  });

  it('checks lengths, counts and the precedent shape', () => {
    const d = filledDraft();
    d.title = 'ab';
    d.precedentMode = 'prior';
    d.precedentDescriptorId = '0';
    d.computeSeconds = '0';
    d.llmTokens = '-1';
    d.searchAllowance = 'a few';
    d.requires = Array.from({ length: 9 }, (_, i) => 'dataset:' + i).join(',');
    const errs = validateDesign(7, scope, d, NOW);
    const by = (f: string) => errs.filter((e) => e.field === f).map((e) => e.text);
    expect(by('title')).toEqual(['at least 3 characters']);
    expect(by('precedent.descriptorId')).toEqual(['a whole number of at least 1']);
    expect(by('precedent.smallestMaterialDifference')).toHaveLength(1);
    expect(by('cost.computeSeconds')).toHaveLength(1);
    expect(by('cost.llmTokens')).toHaveLength(1);
    expect(by('rule.searchAllowance')).toEqual(['a counted budget, e.g. "at most 100 attempts"']);
    expect(by('feasibility.requires')).toEqual(['at most 8 capabilities']);
  });

  it('refuses two rivals with the same prediction, and all rivals equal to the hypothesis', () => {
    const d = filledDraft();
    d.rivals = [
      { explanation: 'Spread', prediction: 'No reversal.' },
      { explanation: 'Noise', prediction: 'no   reversal' },
    ];
    expect(validateDesign(7, scope, d, NOW).find((e) => e.field === 'rivals')?.text).toContain(
      'same prediction',
    );
    d.rivals = [{ explanation: 'Spread', prediction: 'A reversal larger than the spread.' }];
    expect(validateDesign(7, scope, d, NOW).find((e) => e.field === 'rivals')?.text).toContain(
      'no observation can separate',
    );
  });

  it('flags a rival that predicts what the hypothesis does (engine: Dormant), without refusing', () => {
    const d = filledDraft();
    d.rivals.push({ explanation: 'Noise', prediction: 'a reversal larger than the spread' });
    expect(unseparatedRivals(d)).toEqual([1]);
    expect(validateDesign(7, scope, d, NOW)).toEqual([]);
  });

  it('refuses a data cutoff in the future and a resolution with no engine timeframe', () => {
    const errs = validateDesign(7, { ...scope, timeframe: 'M30' }, filledDraft(), TO - 1);
    expect(errs.map((e) => e.field)).toEqual(['scope.timeframe', 'scope.toUtc']);
  });

  it('reads the search allowance count as the engine does', () => {
    expect(searchAllowanceCount('at most 1,000 trials and 5 variants')).toBe(1000);
    expect(searchAllowanceCount('as many as needed')).toBeNull();
    expect(searchAllowanceCount('0 attempts')).toBeNull();
  });

  it('builds the exact request body (no studyId, no schema key, no mandate)', () => {
    const d = filledDraft();
    d.requires = ' opportunity-stream , ';
    expect(designRequest(7, scope, d)).toEqual({
      questionId: 7,
      design: {
        title: 'London open fade',
        mechanism: 'Overnight inventory is unwound in the first hour of London.',
        decision: {
          action: 'Add a London-open fade to the playbook',
          currentDefault: 'No London-open rule',
        },
        precedent: { noPrecedentReason: 'No prior test of this window' },
        rivals: [
          {
            explanation: 'Spread widening at the open',
            predictionIfMechanismAbsent: 'no reversal after costs',
          },
        ],
        discriminating: {
          observation: 'Reversal size after the first hour',
          falsifier: 'No reversal beyond the spread',
          mechanismPrediction: 'a reversal larger than the spread',
          cheapestControl: 'Same window on a non-London session',
        },
        feasibility: {
          pointInTime: { available: true, note: 'stored candles' },
          data: { available: true, note: 'stored candles' },
          controls: { available: true, note: 'stored candles' },
          executionModel: { available: true, note: 'stored candles' },
          effectiveSample: { available: true, note: 'stored candles' },
          requires: ['opportunity-stream'],
        },
        cost: {
          computeSeconds: 120,
          llmTokens: 0,
          exposureBuckets: 0,
          cheaperFirst: 'Checked the stored attribution first',
        },
        rule: {
          primaryComparison: 'Fade vs no rule',
          usefulEffect: '0.2 R',
          uncertaintyMethod: 'block bootstrap',
          searchAllowance: 'at most 20 attempts',
          stoppingRule: 'stop after the allowance',
          outcomes: [
            { if: 'beats by 0.2 R', action: 'adopt the fade' },
            { if: 'otherwise', action: 'keep the default' },
          ],
        },
        scope: {
          symbol: 'EURUSD',
          timeframe: 'H1',
          fromUtc: '2026-11-02T00:00:00.000Z',
          toUtc: '2026-11-09T00:00:00.000Z',
        },
      },
    });
    d.precedentMode = 'prior';
    d.precedentKey = 'lineage:abc';
    d.precedentDescriptorId = '12';
    d.smallestMaterialDifference = 'a later window';
    expect(designRequest(7, scope, d).design.precedent).toEqual({
      key: 'lineage:abc',
      descriptorId: 12,
      smallestMaterialDifference: 'a later window',
    });
  });

  it('words each status; only Frozen is usable', () => {
    expect(statusWords('Frozen', null)).toMatchObject({ usable: true });
    expect(statusWords('Frozen', null).headline).toContain('usable for an investigation');
    for (const s of ['ClosedSameAction', 'ClosedInfeasible', 'Waiting', 'Dormant', 'Superseded']) {
      const w = statusWords(s, 'because');
      expect(w.usable).toBe(false);
      expect(w.reason).toBe('because');
      expect(w.headline).toContain('This record cannot open an investigation.');
    }
  });

  it('spells out a failed agent review', () => {
    expect(checkWords({ key: 'agent-review', passed: false, detail: 'not performed' })).toBe(
      'Not passed: no Designer, related-work search or Critic took part. not performed',
    );
    expect(checkWords({ key: 'feasibility', passed: true, detail: 'ok' })).toBe('Passed: ok');
  });

  it('reads the answer by responseCode, not the HTTP status', () => {
    const data = {
      summary: { id: 5, status: 'Waiting', statusReason: 'waits', designHash: 'h' },
      checks: [],
    };
    expect(readAnswer({ status: true, responseCode: '00', message: 'm', data })).toMatchObject({
      kind: 'recorded',
      message: 'm',
    });
    expect(
      readAnswer({ status: false, responseCode: '-11', message: 'design: title too short' }),
    ).toEqual({ kind: 'invalid', text: 'design: title too short' });
    expect(
      readAnswer({ status: false, responseCode: '-14', message: 'Question 7 not found' }),
    ).toEqual({ kind: 'hidden', text: 'This question is hidden from you or does not exist.' });
    expect(readAnswer({ status: false, responseCode: '-403', message: 'Only a person' }).kind).toBe(
      'forbidden',
    );
    expect(readAnswer({ status: false, responseCode: '-503', message: 'off' })).toEqual({
      kind: 'switched-off',
      text: 'Design records are switched off: off',
    });
    // An HTTP error carrying the envelope is still read by its code.
    expect(
      readAnswer({ status: 400, error: { status: false, responseCode: '-11', message: 'x' } }),
    ).toEqual({ kind: 'invalid', text: 'x' });
    // A plain 404 (no envelope) or a non-envelope 2xx: the route is not on this engine yet.
    expect(readAnswer({ status: 404, error: 'Not Found' })).toEqual({
      kind: 'not-available-yet',
      text: NOT_AVAILABLE_YET,
    });
    expect(readAnswer('<html></html>').kind).toBe('not-available-yet');
    expect(readAnswer({ status: 403, error: null }).kind).toBe('forbidden');
    expect(readAnswer({ status: 0, error: new Error('offline') }).kind).toBe('unknown');
  });
});
