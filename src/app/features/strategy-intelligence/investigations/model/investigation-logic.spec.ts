import { describe, expect, it } from 'vitest';

import { ciIncomplete, ciInvestigation, ciTimeline } from '../testing/investigation-fixtures';
import {
  actionsOf,
  areaCounts,
  askBody,
  askOutcome,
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
      ['recorded', 'muted'],
    ]);
    expect(a[0].effectRef).toBe('investigation:301');
    expect(actionsOf(ciIncomplete())[0].outcomeText).toBe('not taken (evidence incomplete)');
    expect(actionsOf(ciInvestigation({ actions: [{ outcome: 'withheld' }] }))[0].outcomeText).toBe(
      'withheld — no authority',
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
    expect(refRoute('regime-decline-flag:7')).toEqual(['/strategy-intelligence/market/declines', 7]);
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
    ).toMatchObject({ tone: 'ok', reused: false });
    expect(
      askOutcome({
        status: true,
        data: inv,
        message: 'Already investigated on these inputs: the stored decision answers.',
        responseCode: '00',
      }),
    ).toMatchObject({ tone: 'warn', reused: true });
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
      }).text,
    ).toContain('are off');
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
});
