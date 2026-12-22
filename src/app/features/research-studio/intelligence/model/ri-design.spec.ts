import { describe, expect, it } from 'vitest';

import { riCritique } from '../testing/ri-fixtures';
import {
  riBlindPass,
  riChallengePass,
  riDesign,
  riDesignSummary,
  riResolution,
} from '../testing/ri-fixtures-design';
import {
  blocksRecommendation,
  checkResultsOf,
  designChecks,
  designDocument,
  entriesOf,
  hiddenOf,
  nextDecision,
  objectionsOf,
  passPairs,
  registerEntries,
  shownOf,
  spendOf,
} from './ri-design';

describe('RI-9 design model', () => {
  it('reads the design document and checks defensively', () => {
    expect(designDocument(riDesign())?.rivals).toHaveLength(2);
    expect(designDocument(riDesign({ document: 'garbled' }))).toBeNull();
    expect(designDocument(null)).toBeNull();
    expect(designChecks(riDesign()).map((c) => c.key)).toEqual(['rivals', 'distinct-actions']);
    expect(designChecks(riDesign({ checks: { not: 'an array' } }))).toEqual([]);
  });

  it('withheld, invalidated and missing review block the recommendation; cleared and narrowed do not', () => {
    for (const d of ['Withheld', 'Invalidated', 'MissingReview'])
      expect(blocksRecommendation(d), d).toBe(true);
    for (const d of ['Cleared', 'Narrowed']) expect(blocksRecommendation(d), d).toBe(false);
  });

  it('a pass shows what it was shown and what was withheld', () => {
    expect(shownOf(riBlindPass())).toEqual({
      text: 'Design #3 and computation 7002 (recommendation withheld).',
      shown: ['design:3', 'computation:7002'],
    });
    expect(hiddenOf(riBlindPass())).toEqual(['recommendation', 'analyst narrative']);
    expect(shownOf(riBlindPass({ shown: null }))).toBeNull();
    expect(hiddenOf(riBlindPass({ hidden: { x: 1 } }))).toEqual([]);
  });

  it('objections keep their kind as written (a pre-F-2 number is never re-mapped)', () => {
    const rows = objectionsOf(riChallengePass().objections);
    expect(rows[0]).toMatchObject({
      kind: 'Statistical',
      reversing: true,
      blocking: true,
      material: true,
      severity: 2,
    });
    expect(objectionsOf([{ kind: 2, objection: 'old row' }])[0].kind).toBe('2');
    expect(objectionsOf('nope')).toEqual([]);
  });

  it('deterministic checks and free-form documents', () => {
    expect(checkResultsOf(riResolution())[0]).toMatchObject({
      key: 'interval-min-effect',
      ran: true,
      demonstrated: false,
      critical: true,
    });
    expect(entriesOf(['a', { b: 1 }])).toEqual([
      { key: '1', value: 'a' },
      { key: '2', value: '{"b":1}' },
    ]);
    expect(entriesOf({ data: 'ok' })).toEqual([{ key: 'data', value: 'ok' }]);
    expect(entriesOf(null)).toEqual([]);
  });

  it('pairs passes per iteration with the BLIND reconstruction first, newest iteration first', () => {
    const pairs = passPairs([
      riChallengePass(),
      riBlindPass(),
      riBlindPass({ id: 60, iteration: 2 }),
      riBlindPass({ id: 40 }), // an older blind of iteration 1: the newest wins
    ]);
    expect(pairs.map((p) => p.iteration)).toEqual([2, 1]);
    expect(pairs[1].blind?.id).toBe(51);
    expect(pairs[1].challenge?.id).toBe(52);
    expect(pairs[0].challenge).toBeNull();
  });

  it('composes the register from OPEN BLOCKING critiques and a blocking latest resolution only', () => {
    const critiques = [
      riCritique(),
      riCritique({ id: 9, blocking: false }),
      riCritique({ id: 10, status: 'Resolved' }),
    ];
    const entries = registerEntries(critiques, [
      riResolution({ id: 60, disposition: 'Cleared' }),
      riResolution(),
    ]);
    expect(entries.map((e) => `${e.source}:${e.id}`)).toEqual(['critique:8', 'resolution:61']);
    // the latest resolution cleared it: only the critique stays
    expect(
      registerEntries(critiques, [
        riResolution(),
        riResolution({ id: 70, disposition: 'Cleared' }),
      ]).map((e) => e.id),
    ).toEqual([8]);
    expect(registerEntries([], [])).toEqual([]);
  });

  it('spend: the Director forecast against what was spent (null = not settled)', () => {
    const [row] = spendOf([
      {
        id: 1,
        investigationId: 21,
        forecastComputeSeconds: 600,
        forecastLlmTokens: 50_000,
        forecastExposureBuckets: 2,
        forecastDecisionChangeProbability: 0.3,
        decisionValue: 0.4,
        exploration: false,
        rank: 1,
        actualComputeSeconds: 420,
        actualLlmTokens: null,
        actualExposureBuckets: 1,
        decisionChanged: null,
        computeLogError: null,
        decisionBrier: null,
        createdAtUtc: '2026-12-16T00:00:00Z',
        scoredAtUtc: null,
      },
    ]);
    expect(row.forecast).toEqual({ computeSeconds: 600, llmTokens: 50_000, exposureBuckets: 2 });
    expect(row.actual).toEqual({ computeSeconds: 420, llmTokens: null, exposureBuckets: 1 });
  });

  it('the next decision names the open design, a withheld recommendation and the decision', () => {
    const waiting = nextDecision(
      'Adopt or not',
      [riDesignSummary({ status: 'Waiting', waitingFor: 'fresh data' })],
      riResolution(),
    );
    expect(waiting[0]).toBe('Design #3 is waiting for fresh data.');
    expect(waiting[1]).toContain('withheld (Withheld)');
    expect(waiting[2]).toBe('The decision this investigation informs: Adopt or not');
    const cleared = nextDecision(
      'Adopt or not',
      [riDesignSummary({ status: 'Executed' })],
      riResolution({ disposition: 'Cleared', finalRecommendation: 'Adopt compression' }),
    );
    expect(cleared).toEqual([
      'Recommendation after the Critic: Adopt compression',
      'The decision this investigation informs: Adopt or not',
    ]);
  });
});
