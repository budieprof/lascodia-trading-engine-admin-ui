import { describe, expect, it } from 'vitest';

import { riAction, riImport } from '../testing/ri-fixtures';
import {
  cleanExtraction,
  editableExtraction,
  extractionProblems,
  importChecks,
  stepActions,
} from './ri-agents';

describe('ri-agents model', () => {
  it('reads failed checks as rows, anything else as null', () => {
    expect(importChecks([{ kind: 'disagreement', field: 'outcome', detail: 'A vs B' }])).toEqual([
      { kind: 'disagreement', field: 'outcome', detail: 'A vs B' },
    ]);
    expect(importChecks({ a: 1 })).toBeNull();
    expect(importChecks([1])).toBeNull();
    expect(importChecks(null)).toBeNull();
  });

  it('keeps a step’s own actions in call order', () => {
    const a = [
      riAction({ id: 1, agentStepId: 5, callIndex: 1 }),
      riAction({ id: 2, agentStepId: 6, callIndex: 0 }),
      riAction({ id: 3, agentStepId: 5, callIndex: 0 }),
    ];
    expect(stepActions(a, 5).map((x) => x.id)).toEqual([3, 1]);
  });

  it('copies the proposed record (never aliasing it) and blanks a missing one', () => {
    const c = riImport();
    const e = editableExtraction(c);
    e.numbers[0].label = 'changed';
    expect(c.proposed!.numbers[0].label).toBe('Brier skill');
    const blank = editableExtraction({ proposed: null, recordKind: 'trial' });
    expect(blank.recordKind).toBe('trial');
    expect(blank.statement).toBe('');
  });

  it('mirrors the engine validator', () => {
    const e = editableExtraction(riImport());
    expect(extractionProblems(e)).toEqual([]);
    expect(extractionProblems({ ...e, statement: ' ' })).toContain('The statement is required.');
    expect(extractionProblems({ ...e, statement: 'x'.repeat(4001) })[0]).toMatch(
      /longer than 4000/,
    );
    const many = Array.from({ length: 201 }, () => ({ label: 'a', value: 1, quote: '' }));
    expect(extractionProblems({ ...e, numbers: many })).toContain('At most 200 numbers.');
    expect(extractionProblems({ ...e, numbers: [{ label: '', value: NaN, quote: '' }] })).toEqual([
      'Number 1 needs a label.',
      'Number 1 needs a numeric value.',
    ]);
  });

  it('cleans the record as sent', () => {
    const e = editableExtraction(riImport());
    const c = cleanExtraction({
      ...e,
      statement: '  s  ',
      limits: '  ',
      references: ['T1', ' '],
      hypothesis: '',
    });
    expect(c.statement).toBe('s');
    expect(c.limits).toBeNull();
    expect(c.hypothesis).toBeNull();
    expect(c.references).toEqual(['T1']);
  });
});
