import { describe, expect, it } from 'vitest';

import {
  CAPABILITY_EFFECT,
  capabilityList,
  elapsedText,
  formatAge,
  isStaleVersion,
  opsHeadline,
  pseudonymProblem,
  slotSentence,
  taskTone,
} from './ops-logic';
import { STUDIO_CAPABILITIES, type StudioOperations } from '../types/ops.types';

function ops(
  over: Partial<StudioOperations['state']> = {},
  capabilities: string[] = [...STUDIO_CAPABILITIES],
): StudioOperations {
  return {
    state: {
      admissionsPaused: false,
      batchPaused: false,
      notebookAdmissionDisabled: false,
      disabledCapabilities: [],
      reason: null,
      changedBy: null,
      changedAtUtc: null,
      version: 3,
      ...over,
    },
    capabilities,
    computeBudgetSlots: 4,
    reservedTrainingSlots: 1,
    runningPlatformTraining: 2,
    studioSlotLimitNow: 2,
    queuedRuns: 0,
    runningRuns: 0,
    oldestQueuedSeconds: null,
    activeNotebooks: 0,
    activeQuarantines: 0,
  };
}

describe('operator switches', () => {
  it('every capability says what it blocks', () => {
    for (const c of STUDIO_CAPABILITIES) expect(CAPABILITY_EFFECT[c].length).toBeGreaterThan(10);
  });

  it('lists ours first and keeps capabilities only the engine knows', () => {
    expect(capabilityList(null)).toEqual([...STUDIO_CAPABILITIES]);
    expect(capabilityList(ops({}, ['runs', 'quantum']))).toEqual([
      ...STUDIO_CAPABILITIES,
      'quantum',
    ]);
  });

  it('headline: worst state first', () => {
    expect(opsHeadline(ops()).tone).toBe('ok');
    expect(opsHeadline(ops({ admissionsPaused: true, batchPaused: true })).text).toMatch(
      /Admissions and batch/,
    );
    expect(opsHeadline(ops({ admissionsPaused: true })).text).toMatch(/deferred, retryable/);
    expect(opsHeadline(ops({ batchPaused: true })).text).toMatch(/drains/);
    const partly = opsHeadline(
      ops({ disabledCapabilities: ['runs'], notebookAdmissionDisabled: true }),
    );
    expect(partly).toEqual({ tone: 'warn', text: 'Partly disabled: Runs, Notebook admission.' });
  });

  it('recognises a stale-version refusal', () => {
    expect(
      isStaleVersion(
        'The operations state changed since you loaded it (expected version 3, now 4).',
      ),
    ).toBe(true);
    expect(isStaleVersion('Stale expectedVersion')).toBe(true);
    expect(isStaleVersion('Reason is required')).toBe(false);
    expect(isStaleVersion(null)).toBe(false);
  });

  it('ages and the slot sentence', () => {
    expect(formatAge(null)).toBe('—');
    expect(formatAge(42)).toBe('42 s');
    expect(formatAge(600)).toBe('10 min');
    expect(formatAge(7200)).toBe('2.0 h');
    expect(formatAge(3 * 86400)).toBe('3.0 d');
    expect(slotSentence(ops())).toMatch(
      /4 compute slot\(s\).*1 always kept.*2 training run\(s\).*hold 2 slot/,
    );
  });
});

describe('usability sessions', () => {
  it('asks for a pseudonym, never personal data', () => {
    expect(pseudonymProblem('')).toMatch(/pseudonym/);
    expect(pseudonymProblem('Jane Smith')).toMatch(/real name/);
    expect(pseudonymProblem('jane@example.com')).toMatch(/e-mail/);
    expect(pseudonymProblem('P 07')).toMatch(/Letters, digits/);
    expect(pseudonymProblem('x'.repeat(41))).toMatch(/40/);
    expect(pseudonymProblem('P07')).toBeNull();
    expect(pseudonymProblem('pilot_3-b')).toBeNull();
  });

  it('task elapsed and tone', () => {
    expect(elapsedText({ elapsedSeconds: null, targetMinutes: 5 })).toBe('—');
    expect(elapsedText({ elapsedSeconds: 125, targetMinutes: 5 })).toBe('2:05 of 5 min');
    expect(taskTone({ status: 'completed', withinTarget: true })).toBe('ok');
    expect(taskTone({ status: 'completed', withinTarget: false })).toBe('warn');
    expect(taskTone({ status: 'abandoned', withinTarget: false })).toBe('bad');
    expect(taskTone({ status: 'open', withinTarget: false })).toBe('open');
  });
});
