import { describe, expect, it } from 'vitest';

import {
  CAPABILITY_EFFECT,
  capabilityList,
  elapsedText,
  sessionTotalText,
  withinTargetText,
  formatAge,
  isStaleVersion,
  opsHeadline,
  pseudonymProblem,
  slotSentence,
  taskTone,
  quarantineOutcome,
  elapsedOnlyText,
  opsDialog,
  opsHeadlineLabel,
  opsHints,
  sessionDurationText,
  OPS_PAUSE_WORD,
  OPS_REVOKE_WORD,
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
    // 59.6 s rounds to a whole minute, never "0:60".
    expect(elapsedText({ elapsedSeconds: 59.6, targetMinutes: 5 })).toBe('1:00 of 5 min');
    // The engine clamps a completion before the start mark to 0: said so, not shown as a real duration.
    expect(elapsedText({ elapsedSeconds: 0, targetMinutes: 5, status: 'completed' })).toContain(
      'at or before the start mark',
    );
    // An abandoned task is untimed (the engine reports no abandon time) — never "0" or a blank dash.
    const abandoned = elapsedText({
      elapsedSeconds: null,
      targetMinutes: 8,
      status: 'abandoned',
      startedAtUtc: '2026-12-16T12:20:05',
    });
    expect(abandoned).toContain('not timed — abandoned');
    expect(abandoned).toContain('started 12:20:05 UTC');
    // Review fix (2026-12-16): the engine times an abandoned task to its abandonment mark and says so.
    expect(
      elapsedText({
        elapsedSeconds: 312,
        targetMinutes: 8,
        status: 'abandoned',
        startedAtUtc: '2026-12-16T12:20:05Z',
        abandonedAtUtc: '2026-12-16T12:25:17Z',
        elapsedUntil: 'abandoned',
      }),
    ).toBe('5:12 of 8 min until abandoned at 12:25:17 UTC');
    // An open task of an ended session is timed to the session end.
    expect(
      elapsedText({
        elapsedSeconds: 600,
        targetMinutes: 8,
        status: 'open',
        elapsedUntil: 'sessionEnded',
      }),
    ).toBe('10:00 of 8 min until the session ended (never completed)');
    expect(elapsedText({ elapsedSeconds: null, targetMinutes: 8, status: 'open' })).toBe(
      'in progress (target 8 min)',
    );
    expect(withinTargetText({ status: 'abandoned', withinTarget: false })).toBe('n/a (abandoned)');
    expect(withinTargetText({ status: 'completed', withinTarget: false })).toBe('no');
    expect(sessionTotalText(2460)).toBe('41:00 (41.0 min)');
    expect(sessionTotalText(null)).toBe('session not ended');
    expect(taskTone({ status: 'completed', withinTarget: true })).toBe('ok');
    expect(taskTone({ status: 'completed', withinTarget: false })).toBe('warn');
    expect(taskTone({ status: 'abandoned', withinTarget: false })).toBe('bad');
    expect(taskTone({ status: 'open', withinTarget: false })).toBe('open');
  });
});

describe('declaring a known data problem (POST ops/quarantines)', () => {
  const affected = {
    runIds: [41, 42],
    trialIds: [9],
    releaseIds: [],
    activeBindingRevisionIds: [],
    spentHoldoutIds: [],
    studyIds: [7],
  };
  it('reports what a quarantine reached, with its id', () => {
    const out = quarantineOutcome({
      status: true,
      responseCode: '00',
      message: 'Quarantined',
      data: {
        quarantineId: 5,
        snapshotId: 1,
        contentHash: 'h',
        symbol: 'EURUSD',
        timeframe: 'H1',
        cause: 'BadData',
        reason: 'r',
        affected,
      },
    });
    expect(out.kind).toBe('quarantined');
    expect(out.text).toContain('Quarantine #5');
    expect(out.text).toContain('2 run(s), 1 trial(s)');
  });
  it('a parked two-person change is pending, never refused', () => {
    expect(
      quarantineOutcome({
        status: false,
        responseCode: '-202-approval',
        message: 'Sent',
        data: null as never,
      }).kind,
    ).toBe('approval');
  });
  it('a refusal keeps the engine’s words', () => {
    expect(
      quarantineOutcome({
        status: false,
        responseCode: '-11',
        message: 'Snapshot not found',
        data: null as never,
      }),
    ).toEqual({ kind: 'refused', text: 'Snapshot not found' });
  });
});

describe('console redesign: dialogs follow direction, hints, elapsed without target', () => {
  it('a dialog title is the action, never a state string; stopping is danger with a typed word', () => {
    const now = ops().state;
    const pause = opsDialog(
      { kind: 'admissions', admissionsPaused: true, batchPaused: false },
      now,
    );
    expect(pause).toMatchObject({
      title: 'Pause run admissions for every organisation?',
      confirm: 'Pause admissions',
      tone: 'danger',
      word: OPS_PAUSE_WORD,
    });
    expect(
      opsDialog({ kind: 'admissions', admissionsPaused: true, batchPaused: true }, now),
    ).toMatchObject({
      confirm: 'Pause both',
      word: 'PAUSE',
    });
    expect(
      opsDialog({ kind: 'admissions', admissionsPaused: false, batchPaused: true }, now).title,
    ).toBe('Pause batch work for every organisation?');
    const paused = ops({ admissionsPaused: true, batchPaused: true }).state;
    expect(
      opsDialog({ kind: 'admissions', admissionsPaused: false, batchPaused: true }, paused),
    ).toMatchObject({
      title: 'Reopen run admissions for every organisation?',
      tone: 'primary',
      word: null,
    });
    expect(
      opsDialog({ kind: 'admissions', admissionsPaused: true, batchPaused: false }, paused).confirm,
    ).toBe('Resume batch work');
    for (const d of [
      opsDialog({ kind: 'capability', capability: 'runs', disabled: true }, now),
      opsDialog({ kind: 'notebooks', admissionDisabled: true, revokeActive: false }, now),
      opsDialog({ kind: 'quarantine', snapshotId: 12, cause: 'leakage' }, now),
    ]) {
      expect(d.tone).toBe('danger');
      expect(d.confirm).not.toBe('Apply');
    }
    expect(opsDialog({ kind: 'capability', capability: 'runs', disabled: false }, now).tone).toBe(
      'primary',
    );
    expect(
      opsDialog({ kind: 'notebooks', admissionDisabled: false, revokeActive: false }, now).tone,
    ).toBe('primary');
    expect(
      opsDialog({ kind: 'notebooks', admissionDisabled: true, revokeActive: true }, now),
    ).toMatchObject({
      confirm: 'Revoke now',
      word: OPS_REVOKE_WORD,
    });
  });

  it('a short headline label and at most three hints from the state on screen', () => {
    expect(opsHeadlineLabel(ops())).toBe('All open');
    expect(opsHeadlineLabel(ops({ batchPaused: true }))).toBe('Batch work paused');
    expect(opsHeadlineLabel(ops({ disabledCapabilities: ['runs'] }))).toBe('Partly disabled');
    expect(opsHints(ops())).toHaveLength(1);
    const busy = {
      ...ops({ admissionsPaused: true, batchPaused: true }),
      queuedRuns: 3,
      activeQuarantines: 2,
    };
    const h = opsHints(busy);
    expect(h).toHaveLength(3);
    expect(h[1]).toContain('3 queued run(s)');
    expect(h[2]).toContain('2 active quarantine(s)');
  });

  it('elapsed without the target, and a listed session duration', () => {
    expect(elapsedOnlyText({ elapsedSeconds: 125 })).toBe('2:05');
    expect(
      elapsedOnlyText({
        elapsedSeconds: 312,
        status: 'abandoned',
        abandonedAtUtc: '2026-12-16T12:25:17Z',
        elapsedUntil: 'abandoned',
      }),
    ).toBe('5:12 until abandoned at 12:25:17 UTC');
    expect(elapsedOnlyText({ elapsedSeconds: null, status: 'open' })).toBe('in progress');
    expect(
      elapsedOnlyText({
        elapsedSeconds: null,
        status: 'abandoned',
        startedAtUtc: '2026-12-16T12:20:05',
      }),
    ).toContain('not timed — abandoned (started 12:20:05 UTC)');
    expect(sessionDurationText('2026-12-14T10:00:00Z', '2026-12-14T11:00:00Z')).toBe(
      '60:00 (60.0 min)',
    );
    expect(sessionDurationText('2026-12-14T10:00:00', null)).toBe('still open');
  });
});
