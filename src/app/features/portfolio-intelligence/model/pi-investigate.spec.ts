import { describe, expect, it } from 'vitest';

import {
  PASS_RATE_LABEL,
  PASS_RATE_TARGET,
  appliedText,
  blockingEntries,
  commissionView,
  critiqueOf,
  familyScores,
  outcomeOfAction,
  outcomeOfCommission,
  preRegistrationView,
  probabilityText,
  proposalAppliedText,
  ratioText,
  recorded,
  ri10Note,
  blockingCount,
  commissionOutcomeState,
  commissionStatusState,
  evidenceRefRoute,
  familyLabel,
  kindLabel,
  numberLabel,
  observationCounts,
  passRatePct,
  passRateState,
  passRateText,
  preRegistrationState,
  proposalState,
  returnVerdictOf,
  observationNumber,
} from './pi-investigate';
import { viewsOf } from './pi-logic';
import {
  RI10_NOTE,
  piCommission,
  piProposal,
  piBenchmarkRun,
} from '../testing/pi-investigate-fixtures';
import type { PortfolioJudgmentMetricsPayload } from '../types/pi-investigate.types';

describe('PI-4 commissions', () => {
  it('reads every payload of the bounded question', () => {
    const v = commissionView(piCommission());
    expect(v.alternatives.map((a) => a.role)).toEqual([
      'keep',
      'reduce-control',
      'proposal',
      'research-candidate',
    ]);
    expect(v.firstTest?.exposureBuckets).toBe(0);
    expect(v.stoppingRule?.maxIterations).toBe(3);
    expect(v.returnPath?.destination).toContain('account 7');
    expect(v.forecast?.decisionValue).toBe(0.42);
    expect(v.returnVerdict?.applied).toBe(false);
    expect(v.subjects).toEqual([1300]);
  });

  it('a missing compute / bucket / probability reads "not recorded", never 0', () => {
    expect(recorded(0, 'bucket(s)')).toBe('0 bucket(s)');
    expect(recorded(120, 's compute')).toBe('120 s compute');
    expect(recorded(undefined, 's compute')).toBe('s compute: not recorded');
    expect(recorded(null, 'bucket(s)')).toBe('bucket(s): not recorded');
    expect(recorded(Number.NaN, 'tokens')).toBe('tokens: not recorded');
    expect(probabilityText(0.3)).toBe('30 %');
    expect(probabilityText(undefined)).toBe('not recorded');
  });

  it('an unreadable payload is unavailable, never invented', () => {
    const v = commissionView(
      piCommission({ alternatives: 'x', forecast: [1], firstTest: null, rivals: 5 }),
    );
    expect(v.alternatives).toEqual([]);
    expect(v.forecast).toBeNull();
    expect(v.firstTest).toBeNull();
    expect(v.rivals).toEqual([]);
  });

  it('every outcome kind: from the POST action and from a stored row', () => {
    expect(
      [
        'Replay',
        'AnswerFromMemory',
        'RefuseDuplicate',
        'RefuseLoop',
        'Commission',
        'CommissionReopen',
      ].map(outcomeOfAction),
    ).toEqual([
      'replay',
      'answerFromMemory',
      'duplicateRefused',
      'loopRefused',
      'commissioned',
      'reopened',
    ]);
    expect(outcomeOfAction('Other')).toBeNull();
    expect(outcomeOfCommission(piCommission({ status: 'AnsweredFromMemory' }))).toBe(
      'answerFromMemory',
    );
    expect(outcomeOfCommission(piCommission({ status: 'RefusedDuplicate' }))).toBe(
      'duplicateRefused',
    );
    expect(outcomeOfCommission(piCommission({ status: 'RefusedLoop' }))).toBe('loopRefused');
    expect(
      outcomeOfCommission(
        piCommission({
          status: 'Commissioned',
          relatedCommissionId: 400,
          stoppingOutcome: { reopenRule: 'evidence-growth', evidenceGrowth: 0.6 },
        }),
      ),
    ).toBe('reopened');
    expect(outcomeOfCommission(piCommission())).toBe('commissioned');
  });

  it('the RI-10 pending note is the engine’s own words', () => {
    expect(ri10Note(commissionView(piCommission()))).toBe(RI10_NOTE);
    expect(ri10Note(commissionView(piCommission({ stoppingOutcome: null })))).toBeNull();
  });

  it('a returned verdict says it is not applied only from the engine flag', () => {
    expect(appliedText({ applied: false })).toContain('applied: false');
    expect(appliedText({})).toContain('did not state');
  });
});

describe('PI-4 pre-registration (engine 87d57c2fd)', () => {
  it('available: the decision and its criteria as stored', () => {
    const v = preRegistrationView(piCommission());
    expect(v.state).toBe('available');
    expect(v.criteria).toEqual([
      {
        metric: 'incrementalNetPctOfEquity',
        op: '>=',
        threshold: '0.5',
        description: 'minimum worthwhile change',
      },
    ]);
    expect(v.source).toBe('pi-commission-plan/1');
  });

  it('none, unavailable and an older engine are each worded, never filled in', () => {
    const none = {
      state: 'none',
      researchQuestionId: null,
      decision: null,
      decisionRule: null,
      declaredAtUtc: null,
      sealed: false,
    };
    expect(preRegistrationView(piCommission({ preRegistration: none })).state).toBe('none');
    expect(
      preRegistrationView(
        piCommission({
          preRegistration: { ...none, state: 'unavailable', researchQuestionId: 701 },
        }),
      ),
    ).toMatchObject({
      state: 'unavailable',
      researchQuestionId: 701,
      criteria: [],
    });
    expect(preRegistrationView(piCommission({ preRegistration: undefined })).state).toBe('notSent');
  });
});

describe('PI-4 proposals', () => {
  it('a held proposal shows the blocking objection-register entries', () => {
    const p = piProposal();
    const entries = blockingEntries(critiqueOf(p));
    expect(entries).toEqual([
      { id: '77', kind: 'Portfolio', summary: 'the gain disappears under the cost ×2 rerun' },
    ]);
    expect(proposalAppliedText(p)).toContain('Held at Keep');
    expect(proposalAppliedText(p)).toContain('nothing is applied');
  });

  it('every status says nothing is applied', () => {
    for (const status of ['AwaitingCritique', 'Cleared', 'Held', 'Lapsed'])
      expect(proposalAppliedText(piProposal({ status }))).toMatch(/nothing is applied/);
    expect(critiqueOf(piProposal({ critiqueJson: '{bad' }))).toBeNull();
    expect(blockingEntries({ blocking: 0 })).toEqual([]);
  });
});

describe('PI-4 benchmark', () => {
  it('per-family scores keep their denominators', () => {
    const f = familyScores(piBenchmarkRun().metrics as PortfolioJudgmentMetricsPayload);
    expect(f.find((x) => x.family === 'commission-from-memory')).toEqual({
      family: 'commission-from-memory',
      passed: 4,
      scored: 5,
      raw: '4/5',
    });
    expect(familyScores({ byFamily: { odd: 'n/a' } })[0]).toEqual({
      family: 'odd',
      passed: null,
      scored: null,
      raw: 'n/a',
    });
  });

  it('0/0 is "no cases", never 0 %; the bar is labelled a plan default', () => {
    expect(ratioText(0, 0)).toBe('no cases');
    expect(ratioText(24, 26)).toBe('24 / 26 (92.3 %)');
    expect(PASS_RATE_TARGET).toBe(0.9);
    expect(PASS_RATE_LABEL).toContain('plan default');
  });
});

describe('PI-4 realtime kinds', () => {
  it('commission / proposal / benchmark kinds reach their views', () => {
    expect(viewsOf({ kind: 'commission.settled' })).toEqual(['commissions', 'observations']);
    expect(viewsOf({ kind: 'commission.refusedLoop' })).toEqual(['commissions', 'observations']);
    expect(viewsOf({ kind: 'proposal.reviewed' })).toEqual(['proposals', 'commissions']);
    expect(viewsOf({ kind: 'benchmark.completed' })).toEqual(['benchmark']);
    // the PI-3 invalidation kind still wins over the generic comparison prefix
    expect(viewsOf({ kind: 'comparison.invalidated' })).toEqual(['comparisons', 'policies']);
  });
});

describe('PI-4 research kit labels and states', () => {
  it('kinds and statuses read in words; an unknown kind keeps the engine name', () => {
    expect(kindLabel('LittleCapital')).toBe('Little capital reaches a member');
    expect(kindLabel('NewKind')).toBe('NewKind');
    expect(commissionStatusState('RefusedLoop')).toEqual({ tone: 'warn', label: 'Refused (loop)' });
    expect(proposalState('Held').tone).toBe('bad');
  });

  it('one chip carries the outcome and the status (the status in the hint)', () => {
    const settled = commissionOutcomeState(piCommission());
    expect(settled.label).toBe('Commissioned · Settled');
    expect(settled.hint).toContain('Status: Settled');
    const loop = commissionOutcomeState(piCommission({ status: 'RefusedLoop' }));
    expect(loop).toMatchObject({ tone: 'warn', label: 'Loop refused' });
  });

  it('a pass rate the engine did not send is "not scored" (neutral), never "below"', () => {
    expect(passRateText(null)).toBe('not scored');
    expect(passRateState({})).toMatchObject({ tone: 'neutral', label: 'Not scored' });
    expect(passRateState({ passRate: 0.95 }).tone).toBe('ok');
    expect(passRateState({ passRate: 0.5 }).tone).toBe('bad');
    expect(passRatePct({ passRate: 0.9231 })).toBeCloseTo(92.31);
    expect(passRatePct(undefined)).toBeNull();
  });

  it('counts derive only from the rows sent; blocking count from the critique', () => {
    const c = observationCounts([
      { blocksReallocation: true, commissionId: null, supported: null },
      {
        blocksReallocation: false,
        commissionId: null,
        commissionLink: 'withheld',
        supported: 'yes',
      },
    ]);
    expect(c).toEqual({ total: 2, blocking: 1, commissioned: 1, supported: 1, inconclusive: 1 });
    expect(blockingCount(piProposal())).toBe(1);
    expect(blockingCount(piProposal({ critiqueJson: null }))).toBeNull();
    expect(blockingCount(piProposal({ critiqueJson: '{"reviewed":true}' }))).toBe(0);
  });

  it('evidence references link only the kinds the console has a page for', () => {
    expect(evidenceRefRoute('comparison:91')).toEqual([
      '/portfolio-intelligence',
      'comparisons',
      91,
    ]);
    expect(evidenceRefRoute('strategy:1300')).toEqual(['/strategies', 1300]);
    expect(evidenceRefRoute('group:shared-eur')).toBeNull();
    expect(evidenceRefRoute('comparison:0')).toBeNull();
  });

  it('pre-registration states, family and number labels', () => {
    expect(preRegistrationState(preRegistrationView(piCommission())).label).toBe('Available');
    expect(
      preRegistrationState(preRegistrationView(piCommission({ preRegistration: undefined }))).label,
    ).toBe('Not sent');
    expect(familyLabel('commission-from-memory')).toBe('Commission from memory');
    expect(numberLabel('belowMinLot')).toBe('Below min lot');
    expect(returnVerdictOf(piCommission())?.disposition).toBe('Keep');
  });
});

describe('observationNumber (contract §5 units)', () => {
  it('formats each number for the unit the engine names; an unnamed unit says so', () => {
    expect(observationNumber('a', -120.5, { a: 'accountCurrency' }, null, 'USD')).toEqual({
      value: '-120.50',
      unit: 'USD',
      note: null,
      known: true,
    });
    expect(observationNumber('a', 3.2, { a: 'accountCurrencyPerTrade' }, null, null).unit).toBe(
      'account currency per trade',
    );
    expect(observationNumber('a', 0.25, { a: 'share' }, null, 'USD')).toMatchObject({
      value: '25.0',
      unit: '%',
    });
    expect(observationNumber('a', -0.1, { a: 'fractionChange' }, null, 'USD')).toMatchObject({
      value: '−10.0',
      unit: '%',
    });
    expect(observationNumber('a', 12.5, { a: 'percent' }, null, 'USD')).toMatchObject({
      value: '12.50',
      unit: '%',
    });
    expect(observationNumber('a', 4, { a: 'episodes' }, null, 'USD')).toMatchObject({
      value: '4',
      unit: 'episodes',
    });
    expect(observationNumber('a', 0, { a: 'flag' }, null, 'USD').value).toBe('no');
    expect(observationNumber('a', 1.5, { a: 'R' }, null, 'USD').unit).toBe('R');
    expect(
      observationNumber('a', -1, { a: 'percent' }, { a: '−1 = no control available' }, 'USD').note,
    ).toBe('−1 = no control available');
    expect(observationNumber('a', 7, { a: 'unspecified' }, null, 'USD')).toMatchObject({
      value: '7',
      known: false,
    });
    expect(observationNumber('a', 7, null, null, 'USD').known).toBe(false);
  });
});
