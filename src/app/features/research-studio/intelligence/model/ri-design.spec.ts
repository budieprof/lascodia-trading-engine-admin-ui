import { describe, expect, it } from 'vitest';

import {
  riBlindPass,
  riChallengePass,
  riDesign,
  riDesignSummary,
  riObjectionEntry,
  riObjectionLookupFailed,
  riObjectionRegister,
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
  registerRow,
  severityText,
  severityWords,
  registerVerdict,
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

  it('register rows: the engine entries as written — design plans keep their reference state, links where there is a page', () => {
    const rows = riObjectionRegister().entries.map((e, i) => registerRow(e, i));
    expect(rows.map((r) => r.source)).toEqual([
      'Critique #8',
      'Critique resolution #61',
      'Design plan #3',
    ]);
    expect(rows[1].route).toEqual(['/research-studio/intelligence', 'critic-resolutions', 61]);
    expect(rows[2]).toMatchObject({
      referenceState: 'Pending',
      state: 'Unresolved',
      tone: 'bad',
      route: ['/research-studio/intelligence', 'designs', 3],
    });
    expect(rows[0].route).toBeNull();
  });

  it('severity: the engine label wins; the scale words mirror the engine; out of scale is never clamped', () => {
    expect(registerRow(riObjectionEntry({ severity: 3, severityLabel: 'Decisive' })).severity).toBe(
      '3 · Decisive',
    );
    expect(registerRow(riObjectionEntry({ severity: 2, severityLabel: null })).severity).toBe(
      '2 · Material',
    );
    expect(registerRow(riObjectionEntry({ severity: null })).severity).toBeNull();
    expect(severityWords(1)).toBe('Minor');
    expect(severityWords(9)).toBe('Outside the scale');
    expect(severityText(9, null)).toBe('Outside the scale');
    expect(severityText(2, 'Material')).toBe('Material');
  });

  it('a failed lookup is unresolved AND blocking whatever its flags say', () => {
    const row = registerRow(
      riObjectionEntry({ source: 'lookup', sourceId: 0, blocking: false, state: 'Open' }),
    );
    expect(row).toMatchObject({
      lookupFailed: true,
      blocking: true,
      state: 'Unresolved',
      source: 'Objection lookup',
    });
    expect(registerVerdict(riObjectionLookupFailed()).text).toContain('lookup failed');
  });

  it('the verdict is scoped to what the viewer sees and never claims the action is unblocked', () => {
    expect(registerVerdict(riObjectionRegister()).text).toBe(
      '3 blocking objection(s) visible to you withhold the action (some unresolved).',
    );
    const clear = registerVerdict(
      riObjectionRegister({ blocking: false, unresolved: false, entries: [] }),
    );
    expect(clear.text).toContain('No blocking objection is visible to you');
    expect(clear.text.toLowerCase()).not.toContain('unblocked');
    const warn = registerVerdict(
      riObjectionRegister({
        blocking: false,
        unresolved: true,
        entries: [riObjectionEntry({ blocking: false, state: 'Unresolved' })],
      }),
    );
    expect(warn.tone).toBe('warn');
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
    const withRegister = nextDecision('Adopt or not', [], null, riObjectionRegister());
    expect(withRegister[0]).toContain('visible to you withhold the action');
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
