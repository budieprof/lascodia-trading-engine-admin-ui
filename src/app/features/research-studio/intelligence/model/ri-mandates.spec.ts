import { describe, expect, it } from 'vitest';

import { specFromMandate } from './ri-logic';
import {
  allowedLevels,
  budgetSummary,
  editModes,
  formFromSpec,
  fromUtcInput,
  mandateActions,
  programmeActions,
  specFromForm,
  specSummary,
  terminalReason,
  toUtcInput,
} from './ri-mandates';
import { riMandate } from '../testing/ri-fixtures';

describe('ri-mandates', () => {
  it('round-trips a mandate spec through the form', () => {
    const spec = specFromMandate(riMandate());
    const back = specFromForm(formFromSpec(spec));
    expect(back).toEqual({
      ...spec,
      expiresAtUtc: '2026-12-30T00:00:00.000Z',
      rationale: spec.rationale,
    });
  });

  it('parses list fields and empty caps', () => {
    const f = formFromSpec(specFromMandate(riMandate()));
    const s = specFromForm({
      ...f,
      eligibleInstruments: 'eurusd, gbpusd eurusd',
      eligibleStudies: '7, x, 9',
      protectedStrategies: '3',
      maxToolCallsPerStep: '',
      maxStepsPerRun: '20',
      agentRole: '',
      rationale: '  ',
    });
    expect(s.eligibleMaterial!.instruments).toEqual(['EURUSD', 'GBPUSD']);
    expect(s.eligibleMaterial!.studies).toEqual([7, 9]);
    expect(s.protectedMaterial!.strategies).toEqual([3]);
    expect(s.maxToolCallsPerStep).toBeNull();
    expect(s.maxStepsPerRun).toBe(20);
    expect(s.agentRole).toBeNull();
    expect(s.rationale).toBeNull();
  });

  it('converts UTC datetime-local values', () => {
    expect(toUtcInput('2026-12-30T05:07:00Z')).toBe('2026-12-30T05:07');
    expect(fromUtcInput('2026-12-30T05:07')).toBe('2026-12-30T05:07:00.000Z');
    expect(fromUtcInput('nope')).toBe('');
    expect(toUtcInput(null)).toBe('');
  });

  it('mirrors the engine lifecycle', () => {
    expect(mandateActions('Active')).toEqual(['pause', 'revoke']);
    expect(mandateActions('Paused')).toEqual(['resume', 'revoke']);
    expect(mandateActions('Exhausted')).toEqual(['revoke']);
    expect(mandateActions('Revoked')).toEqual([]);
    expect(editModes('Exhausted')).toEqual(['extend']);
    expect(editModes('Expired')).toEqual([]);
    expect(terminalReason('Revoked')).toContain('revoked');
    expect(terminalReason('Active')).toBeNull();
    expect(programmeActions('Dormant')).toEqual(['resume', 'revoke']);
    expect(programmeActions('Closed')).toEqual([]);
  });

  it('limits levels to the policy maximum', () => {
    expect(allowedLevels('L2')).toEqual(['L0', 'L1', 'L2']);
    expect(allowedLevels('bogus')).toEqual(['L0']);
  });

  it('summarises budgets and specs', () => {
    expect(budgetSummary(riMandate())).toEqual({ text: 'Compute 88 % used', tone: 'warn' });
    expect(
      budgetSummary({
        budget: { computeSeconds: 0, llmTokens: 0, trials: 0, exposureBuckets: 0 },
        spent: { computeSeconds: 0, llmTokens: 0, trials: 0, exposureBuckets: 0 },
        reserved: { computeSeconds: 0, llmTokens: 0, trials: 0, exposureBuckets: 0 },
      }).text,
    ).toBe('no budget');
    expect(specSummary(specFromMandate(riMandate()))).toContain('level L2');
  });
});
