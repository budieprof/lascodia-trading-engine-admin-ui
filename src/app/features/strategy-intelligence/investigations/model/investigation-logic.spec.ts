import { describe, expect, it } from 'vitest';

import { ciIncomplete, ciInvestigation, ciTimeline } from '../testing/investigation-fixtures';
import {
  checkNumberText,
  checksOf,
  strategyWords,
  actionsOf,
  areaCounts,
  askBody,
  askOutcome,
  askOutcomeState,
  asOfInput,
  asOfParam,
  causeState,
  criticState,
  evidenceCount,
  evidenceState,
  numberLabel,
  numberText,
  readState,
  refLabel,
  refQuery,
  selectedBudgetTitle,
  stateState,
  viewStatus,
  askProblems,
  causeText,
  critiqueOf,
  emptyAsk,
  evidenceOf,
  filterEntries,
  investigationViewsOf,
  isInvestigationKind,
  justificationOf,
  nextBudgetOf,
  refRoute,
  reopenOf,
} from './investigation-logic';

describe('SX-6 cross-capability investigation model', () => {
  it('evidence the cause requires, each present or missing', () => {
    expect(evidenceOf(ciInvestigation()).map((e) => [e.id, e.present])).toEqual([
      ['forecast-quality', true],
      ['execution-divergence', true],
      ['cost-replay', true],
    ]);
    expect(evidenceOf(ciIncomplete())[0]).toMatchObject({
      present: false,
      detail: 'only 1 failure (needs 3)',
    });
    expect(evidenceOf(ciInvestigation({ evidence: 'garbled' }))).toEqual([]);
  });

  it('actions carry their outcome within authority; an incomplete case takes none', () => {
    const a = actionsOf(ciInvestigation());
    expect(a.map((x) => [x.outcome, x.tone])).toEqual([
      ['applied', 'ok'],
      ['recorded', 'neutral'],
    ]);
    expect(a[0].effectRef).toBe('investigation:301');
    expect(actionsOf(ciIncomplete())[0].outcomeText).toBe('Not taken (evidence incomplete)');
    expect(actionsOf(ciInvestigation({ actions: [{ outcome: 'withheld' }] }))[0].outcomeText).toBe(
      'Withheld — no authority',
    );
  });

  it('the next budget: candidates by rank, the selected one; null = nothing deserves the budget', () => {
    const b = nextBudgetOf(ciInvestigation())!;
    expect(b.selectedKey).toBe('cost-assumption-update');
    expect(b.ranked.map((r) => r.key)).toEqual(['cost-assumption-update', 'signal-retest']);
    expect(nextBudgetOf(ciIncomplete())!.selectedKey).toBeNull();
    expect(nextBudgetOf(ciInvestigation({ nextBudget: null }))).toBeNull();
  });

  it('a changed conclusion is justified only by a decisive check that moved', () => {
    const j = justificationOf(ciInvestigation())!;
    expect(j).toMatchObject({
      changed: true,
      justified: true,
      priorInvestigationId: 70,
      changedInputs: ['execution'],
    });
    expect(j.changedChecks[0]).toEqual({
      id: 'execution-material',
      before: 'NotApplicable',
      after: 'Failed',
    });
    expect(justificationOf(ciIncomplete())).toBeNull();
  });

  it('the Critic check: a numeric stored verdict falls back to the DTO name; a string one is used as is', () => {
    expect(critiqueOf(ciInvestigation())!.verdict).toBe('Agrees');
    const blocked = critiqueOf(ciIncomplete())!;
    expect(blocked.verdict).toBe('Blocked');
    expect(blocked.objections[0]).toMatchObject({ blocking: true, check: 'unearned-confidence' });
    expect(critiqueOf(ciInvestigation({ critique: null }))).toBeNull();
  });

  it('reopen conditions keep their RI-10 stop; refs route to their console page or nowhere', () => {
    expect(reopenOf(ciInvestigation())[0].stopRecordId).toBe(7);
    expect(refRoute('investigation:301')).toEqual([
      '/research-studio/intelligence',
      'investigations',
      301,
    ]);
    expect(refRoute('divergence:61')).toEqual(['/strategy-intelligence/execution/divergences', 61]);
    expect(refRoute('cross-investigation:71')).toEqual([
      '/strategy-intelligence/investigations',
      71,
    ]);
    expect(refRoute('regime-decline-flag:7')).toEqual([
      '/strategy-intelligence/market/declines',
      7,
    ]);
    expect(refRoute('regime:EURUSD:H1')).toBeNull();
    expect(refRoute(null)).toBeNull();
  });

  it('the timeline: every area with its count (0 kept), entries filtered in the engine order', () => {
    const counts = areaCounts(ciTimeline().entriesByArea);
    expect(counts.map((c) => c.area).slice(0, 4)).toEqual([
      'strategy',
      'investigation',
      'research',
      'studio',
    ]);
    expect(counts.find((c) => c.area === 'investigation')!.count).toBe(0);
    expect(areaCounts(null).every((c) => c.count === 0)).toBe(true);
    const e = ciTimeline().entries;
    expect(filterEntries(e, ['studio', 'market']).map((x) => x.area)).toEqual(['studio', 'market']);
    expect(filterEntries(e, [])).toHaveLength(e.length);
  });

  it('realtime: the SX-6 kinds on smxStrategyActivity, never the SX-4 ones', () => {
    for (const k of [
      'strategy.investigationDiagnosed',
      'strategy.investigationActionsApplied',
      'strategy.investigationActionsWithheld',
      'strategy.investigationCritiqued',
      'strategy.rehabilitationDrafted',
    ])
      expect(isInvestigationKind(k), k).toBe(true);
    expect(isInvestigationKind('strategy.admissionRecorded')).toBe(false);
    expect(isInvestigationKind(null)).toBe(false);
    expect(investigationViewsOf('strategy.rehabilitationDrafted')).toEqual(['timeline']);
    expect(investigationViewsOf('strategy.investigationDiagnosed')).toEqual([
      'investigations',
      'investigation',
      'timeline',
    ]);
  });

  it('ask mirrors the validator; the body carries only the strategy, the question and the key', () => {
    const d = emptyAsk();
    expect(askProblems(d)).toEqual([
      'The strategy id is a positive whole number.',
      'The question needs at least 10 characters.',
    ]);
    d.strategyId = '1209';
    d.question = 'Why has it weakened since November?';
    d.idempotencyKey = 'x'.repeat(101);
    expect(askProblems(d)).toEqual(['The idempotency key is at most 100 characters.']);
    d.idempotencyKey = '';
    expect(askProblems(d)).toEqual([]);
    expect(askBody(d)).toEqual({
      strategyId: 1209,
      question: 'Why has it weakened since November?',
      idempotencyKey: null,
    });
    expect(askProblems({ ...d, question: 'x'.repeat(2001) })).toContain(
      'The question is at most 2000 characters.',
    );
  });

  it('the ask answer: created, the stored decision reused, and every refusal in the engine words', () => {
    const inv = ciInvestigation();
    expect(
      askOutcome({
        status: true,
        data: inv,
        message: 'ExecutionCostOnly: ActionsApplied',
        responseCode: '00',
      }),
    ).toMatchObject({
      tone: 'ok',
      kind: 'new',
      reused: false,
      text: 'Only execution costs changed: Actions applied within authority',
      engineMessage: 'ExecutionCostOnly: ActionsApplied',
    });
    expect(
      askOutcome({
        status: true,
        data: inv,
        message: 'Already investigated on these inputs: the stored decision answers.',
        responseCode: '00',
      }),
    ).toMatchObject({ tone: 'info', kind: 'stored', reused: true });
    expect(
      askOutcome({
        status: false,
        data: null as never,
        message: 'Strategy not found',
        responseCode: '-14',
      }).text,
    ).toContain('hidden from you or does not exist');
    expect(
      askOutcome({
        status: false,
        data: null as never,
        message:
          'Cross-capability investigations are off (StrategyIntelligenceCrossCapabilityOptions:Enabled).',
        responseCode: '-11',
      }),
    ).toMatchObject({ kind: 'off', tone: 'neutral' });
    expect(
      askOutcome({
        status: false,
        data: null as never,
        message: 'The question is too short.',
        responseCode: '-11',
      }),
    ).toMatchObject({ kind: 'refused', tone: 'bad', text: 'The question is too short.' });
    expect(askOutcomeState({ kind: 'stored' })).toMatchObject({
      tone: 'info',
      label: 'Stored decision',
    });
    expect(askOutcomeState({ kind: 'off' }).label).toBe('Switched off');
    expect(askOutcomeState({ kind: 'hidden' }).tone).toBe('hidden');
    expect(
      askOutcome({
        status: false,
        data: null as never,
        message: 'Sent for approval',
        responseCode: '-202-approval',
      }).tone,
    ).toBe('warn');
    expect(causeText('BetterOpportunitiesDisplaced')).toBe(
      'Better opportunities displaced the strategy',
    );
  });

  it('kit states: InsufficientEvidence warn, verdict None neutral "not assessed", missing evidence warn', () => {
    expect(causeState('InsufficientEvidence')).toMatchObject({
      tone: 'warn',
      label: 'Insufficient evidence',
    });
    expect(causeState('ExecutionCostOnly').hint).toBe('Only execution costs changed');
    expect(stateState('ReportOnly').tone).toBe('neutral');
    expect(stateState('ActionsApplied')).toMatchObject({ tone: 'ok', label: 'Actions applied' });
    expect(criticState('None')).toMatchObject({ tone: 'neutral', label: 'Not assessed' });
    expect(criticState('Blocked').tone).toBe('bad');
    expect(evidenceState(false)).toMatchObject({ tone: 'warn', label: 'Missing' });
  });

  it('numbers: whole counts without decimals, humanised labels; refs labelled by their area', () => {
    expect(numberText(34)).toBe('34');
    expect(numberText(0.2313)).toBe('0.231');
    expect(numberText(null)).toBe('unknown');
    expect(numberLabel('brierAdmission')).toBe('Brier at admission');
    expect(numberLabel('maxGapDays')).toBe('Max gap days');
    expect(refLabel('investigation:301')).toBe('RI investigation #301');
    expect(refLabel('divergence:61')).toBe('SX-5 divergence #61');
    expect(refLabel('cross-investigation:71')).toBe('Investigation #71');
    expect(refLabel('regime:EURUSD:H1')).toBe('regime:EURUSD:H1');
    expect(refQuery('cross-investigation:71', '2026-12-15T09:00:00.000Z')).toEqual({
      asOf: '2026-12-15T09:00:00.000Z',
    });
    expect(refQuery('finding:101', '2026-12-15T09:00:00.000Z')).toBeNull();
    // An SX-5 route opens itself on the routes page (engine GET routes/{id}), with or without an as-of.
    expect(refRoute('execution-route:12')).toEqual(['/strategy-intelligence/execution/routes']);
    expect(refQuery('execution-route:12', null)).toEqual({ id: '12' });
    expect(refQuery('execution-route:12', '2026-12-15T09:00:00.000Z')).toEqual({ id: '12' });
  });

  it('as-of in the URL round-trips through the form; counts come only from what was sent', () => {
    expect(asOfParam('2026-12-15T09:00:00Z')).toBe('2026-12-15T09:00:00.000Z');
    expect(asOfParam('garbled')).toBeNull();
    expect(asOfInput('2026-12-15T09:00:00.000Z')).toBe('2026-12-15T09:00');
    expect(evidenceCount(ciIncomplete())).toEqual({ present: 0, total: 1 });
    expect(evidenceCount(ciInvestigation({ evidence: null }))).toBeNull();
    expect(selectedBudgetTitle(ciInvestigation())).toBe('Update the cost assumption');
    expect(selectedBudgetTitle(ciIncomplete())).toBeNull();
  });

  it('reads: -14 is hidden with the record named, -11 "off" is switched off, not an error', () => {
    const h = readState(
      { status: false, data: null as never, message: 'nope', responseCode: '-14' },
      'x',
      'investigation',
    );
    expect(h.message).toBe('This investigation is hidden from you or does not exist.');
    expect(viewStatus(h.status)).toBe('hidden');
    const off = readState(
      {
        status: false,
        data: null as never,
        message: 'Cross-capability investigations are off.',
        responseCode: '-11',
      },
      'x',
      'investigation',
    );
    expect(off.status).toBe('disabled');
    expect(viewStatus('forbidden')).toBe('noPermission');
    expect(viewStatus('ready')).toBeNull();
  });
});

describe('UX gaps 2026-12-23: check units and strategy names from the engine', () => {
  it('a check number takes its unit from the engine units map, else from {value, unit}, else none', () => {
    const rows = checksOf({
      checks: [
        {
          id: 'a',
          question: 'q',
          outcome: 'yes',
          numbers: { fills: 34, excessRatio: 0.4, x: 1 },
          units: { fills: 'fills', excessRatio: 'ratio' },
          detail: '',
        },
        {
          id: 'b',
          question: 'q',
          outcome: 'yes',
          numbers: { trades: { value: 12, unit: 'trades' } },
          detail: '',
        },
      ],
    });
    expect(rows[0].numbers).toEqual([
      { name: 'fills', value: 34, unit: 'fills' },
      { name: 'excessRatio', value: 0.4, unit: 'ratio' },
      { name: 'x', value: 1, unit: null },
    ]);
    expect(rows[1].numbers[0].unit).toBe('trades');
  });

  it('a ratio reads as a percentage, an id as #N, a unit after the figure, none as the bare figure', () => {
    expect(checkNumberText({ value: 0.667, unit: 'ratio' })).toBe('66.7 %');
    expect(checkNumberText({ value: 61, unit: 'id' })).toBe('#61');
    expect(checkNumberText({ value: -0.12, unit: 'R' })).toBe('-0.12 R');
    expect(checkNumberText({ value: 34, unit: 'fills' })).toBe('34 fills');
    expect(checkNumberText({ value: 3, unit: null })).toBe('3');
    expect(checkNumberText({ value: null, unit: 'R' })).toBe('unknown');
  });

  it('a strategy is named by the engine when it can be, never guessed', () => {
    expect(strategyWords(ciInvestigation())).toBe('strategy EURUSD H1 compression (#1209, EURUSD)');
    expect(strategyWords({ strategyId: 1209, strategyName: null })).toBe('strategy #1209');
  });
});
