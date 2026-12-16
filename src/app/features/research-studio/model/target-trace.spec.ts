import { describe, expect, it } from 'vitest';

import {
  availableAfterDecision,
  inputKindLabel,
  inputUsable,
  isLateAnswer,
  overBudgetText,
  traceForDecision,
  traceUnavailableText,
} from './target-trace';
import type { TargetInputAvailability, TargetTrace } from '../types/data.types';

const row = (anchorUtc: string): TargetTrace => ({
  decisionIndex: 0,
  anchorUtc,
  earliestEntryUtc: null,
  entryPrice: null,
  profitBarrier: null,
  stopBarrier: null,
  eventLevel: null,
  expiryUtc: null,
  path: [],
  outcome: 'Profit',
  label: 1,
  className: null,
  value: null,
  netR: 1,
  reason: 'r',
  finalObservationUtc: null,
  costs: null,
});

const input = (over: Partial<TargetInputAvailability> = {}): TargetInputAvailability => ({
  input: 'cpi',
  kind: 'sideInput',
  feed: 'econ',
  eventTimeUtc: '2024-01-01T12:30:00Z',
  availableAtUtc: '2024-01-01T12:30:05Z',
  ageMinutes: 30,
  state: 'Value',
  value: 3.1,
  ...over,
});

describe('engine trace of one decision', () => {
  it('finds the row of the inspected decision by its anchor', () => {
    const rows = [row('2024-01-02T03:00:00Z'), row('2024-01-02T04:00:00Z')];
    expect(traceForDecision(rows, '2024-01-02T04:00:00.000Z')).toBe(rows[1]);
    expect(traceForDecision(rows, '2024-01-02T05:00:00Z')).toBeNull();
    expect(traceForDecision(null, '2024-01-02T05:00:00Z')).toBeNull();
  });

  it('says the trace is unavailable, never that it is reconstructed', () => {
    const t = traceUnavailableText('refused');
    expect(t).toContain('unavailable (refused)');
    expect(t).not.toMatch(/reconstruct/i);
    expect(traceUnavailableText(null)).toContain("only the preview's outcome and net R");
  });

  it('labels inputs and their usability, and flags an availability after the decision', () => {
    expect(inputKindLabel('sideInput')).toBe('Side input');
    expect(inputKindLabel('other')).toBe('other');
    expect(inputUsable(input())).toBe(true);
    expect(inputUsable(input({ state: 'NoFactYet' }))).toBe(false);
    expect(inputUsable(input({ kind: 'feature', state: 'na' }))).toBe(false);
    expect(availableAfterDecision(input(), '2024-01-01T13:00:00Z')).toBe(false);
    expect(availableAfterDecision(input(), '2024-01-01T12:00:00Z')).toBe(true);
    expect(availableAfterDecision(input({ availableAtUtc: null }), '2024-01-01T12:00:00Z')).toBe(
      false,
    );
  });

  it('words the §5 over-budget notice and drops late answers', () => {
    expect(overBudgetText(null, 'x')).toBeNull();
    expect(
      overBudgetText(
        {
          serverMilliseconds: 900,
          budgetMilliseconds: 250,
          overBudget: false,
          ifOverBudget: null,
          traceId: 't',
        },
        'x',
      ),
    ).toBeNull();
    const text = overBudgetText(
      {
        serverMilliseconds: 912.4,
        budgetMilliseconds: 250,
        overBudget: true,
        ifOverBudget: 'asynchronousPreview',
        traceId: 'abc',
      },
      'The preview',
    );
    expect(text).toContain('The preview took 912 ms against a 250 ms budget');
    expect(text).toContain('asynchronous');
    expect(text).toContain('abc');
    expect(isLateAnswer(3, 4)).toBe(true);
    expect(isLateAnswer(4, 4)).toBe(false);
    expect(isLateAnswer(null, 4)).toBe(false);
  });
});
