import { describe, expect, it } from 'vitest';

import { riLabel, riOptions, riState, rkToneOf } from './ri-states';

describe('ri-states — one RI state vocabulary', () => {
  it('reads engine enums as words, never the raw name', () => {
    expect(riState('stage', 'AwaitingAutonomy')).toEqual(
      expect.objectContaining({ tone: 'warn', label: 'Awaiting autonomy' }),
    );
    expect(riLabel('design', 'ClosedSameAction')).toBe('Closed — same action');
    expect(riLabel('linkRelation', 'DependsOn')).toBe('Depends on');
    expect(riLabel('handoff', 'Paper')).toBe('Paper trading');
  });

  it('a rejection AS A RESULT is information, not an error', () => {
    expect(riState('evidence', 'RejectedInScope').tone).toBe('info');
    expect(riState('confirmation', 'NotConfirmed').tone).toBe('neutral');
  });

  it('failed / blocking states are bad; pending ones warn', () => {
    expect(riState('run', 'Failed').tone).toBe('bad');
    expect(riState('proposal', 'Proposed').tone).toBe('warn');
    expect(riState('disposition', 'Withheld').tone).toBe('bad');
    expect(riState('freshness', 'Spent').tone).toBe('bad');
  });

  it('tool decisions keep the gateway words and flag security refusals', () => {
    expect(riState('toolDecision', 'RefusedPermission')).toEqual({
      tone: 'bad',
      label: 'Refused — permission',
    });
    expect(riState('toolDecision', 'RefusedBudget').tone).toBe('warn');
    expect(riState('toolDecision', 'Executed').tone).toBe('ok');
  });

  it('autonomy levels read with their meaning', () => {
    expect(riLabel('level', 'L2')).toBe('L2 — development runs');
  });

  it('an unknown value is spaced and neutral; a missing one says not sent', () => {
    expect(riState('stop', 'SomethingNew')).toEqual({ tone: 'neutral', label: 'Something new' });
    expect(riState('stop', null)).toEqual({ tone: 'neutral', label: 'Not sent' });
  });

  it('maps the legacy muted tone to neutral', () => {
    expect(rkToneOf('muted')).toBe('neutral');
    expect(rkToneOf('bad')).toBe('bad');
  });

  it('lists options with labels in engine order', () => {
    expect(riOptions('mandate', ['Active', 'Exhausted'])).toEqual([
      { value: 'Active', label: 'Active' },
      { value: 'Exhausted', label: 'Budget exhausted' },
    ]);
  });
});
