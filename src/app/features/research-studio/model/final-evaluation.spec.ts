import { describe, expect, it } from 'vitest';

import type { ResearchHoldout } from '../research-studio.types';
import {
  blockingReservation,
  finalEvaluationState,
  reservationOrigin,
  reservationOverlaps,
  revisionHoldoutWindow,
} from './final-evaluation';

const DOC = `{
  // frozen revision
  "dataset": { "symbol": "EURUSD", "timeframe": "H1", "fromUtc": "2017-01-01T00:00:00Z", "toExclusiveUtc": "2025-01-01T00:00:00Z", },
  "validation": { "holdoutFromUtc": "2024-01-01T00:00:00Z" },
}`;

function holdout(o: Partial<ResearchHoldout> = {}): ResearchHoldout {
  return {
    id: 3,
    studyId: 7,
    revisionId: 902,
    candidate: 'candidate/trees',
    spent: true,
    createdBy: 'ola@example.com',
    createdAtUtc: '2026-12-10T09:00:00Z',
    completedAtUtc: '2026-12-10T09:30:00Z',
    researchStudyId: 7,
    lineageRootId: 7,
    revisionNumber: 2,
    symbol: 'EURUSD',
    timeframe: 'H1',
    holdoutFromUtc: '2024-01-01T00:00:00Z',
    holdoutToExclusiveUtc: '2025-01-01T00:00:00Z',
    candidateKey: 'candidate/trees',
    controlKey: 'control/trees',
    protocolHash: 'abc',
    status: 'Completed',
    reservedBy: 'ola@example.com',
    reservedAtUtc: '2026-12-10T09:00:00Z',
    consumedAtUtc: '2026-12-10T09:30:00Z',
    errorMessage: null,
    runId: 44,
    result: null,
    ...o,
  };
}

describe('final evaluation (re-review B2)', () => {
  it('reads the revision window as FoldPlanner.FinalWindow: [holdoutFromUtc, dataset end) on its market', () => {
    expect(revisionHoldoutWindow(DOC)).toEqual({
      window: {
        symbol: 'EURUSD',
        timeframe: 'H1',
        fromUtc: '2024-01-01T00:00:00Z',
        toExclusiveUtc: '2025-01-01T00:00:00Z',
      },
    });
    expect(revisionHoldoutWindow('{"dataset":{"symbol":"EURUSD"},"validation":{}}')).toEqual({
      problem: 'noHoldout',
    });
    expect(
      revisionHoldoutWindow(
        '{"dataset":{"symbol":"EURUSD","timeframe":"H1","toExclusiveUtc":"2024-01-01T00:00:00Z"},"validation":{"holdoutFromUtc":"2024-01-01T00:00:00Z"}}',
      ),
    ).toEqual({ problem: 'empty' });
    expect(revisionHoldoutWindow('{ not json')).toEqual({ problem: 'unreadable' });
  });

  it('overlap is half-open, per symbol (any case) and timeframe', () => {
    const w = {
      symbol: 'EURUSD',
      timeframe: 'H1',
      fromUtc: '2024-01-01T00:00:00Z',
      toExclusiveUtc: '2025-01-01T00:00:00Z',
    };
    expect(reservationOverlaps(holdout(), w)).toBe(true);
    expect(reservationOverlaps(holdout({ symbol: 'eurusd' }), w)).toBe(true);
    expect(reservationOverlaps(holdout({ timeframe: 'H4' }), w)).toBe(false);
    expect(reservationOverlaps(holdout({ symbol: 'GBPUSD' }), w)).toBe(false);
    // Touching ends do not overlap.
    expect(
      reservationOverlaps(
        holdout({
          holdoutFromUtc: '2023-01-01T00:00:00Z',
          holdoutToExclusiveUtc: '2024-01-01T00:00:00Z',
        }),
        w,
      ),
    ).toBe(false);
    expect(
      reservationOverlaps(
        holdout({
          holdoutFromUtc: '2024-06-01T00:00:00Z',
          holdoutToExclusiveUtc: '2026-01-01T00:00:00Z',
        }),
        w,
      ),
    ).toBe(true);
    // The earliest overlapping reservation is the one the engine names.
    const later = holdout({ id: 9, createdAtUtc: '2026-12-12T00:00:00Z' });
    expect(blockingReservation([later, holdout()], w)?.id).toBe(3);
  });

  it('spent and in-progress reservations offer no evaluation; an unspent window does', () => {
    const base = { revisionJson: DOC, holdoutsState: 'ready' as const };
    expect(finalEvaluationState({ ...base, holdouts: [] })).toMatchObject({ kind: 'open' });
    expect(finalEvaluationState({ ...base, holdouts: [holdout()] })).toMatchObject({
      kind: 'spent',
      inProgress: false,
      reservation: { id: 3 },
    });
    for (const status of ['Reserved', 'Running'] as const)
      expect(
        finalEvaluationState({
          ...base,
          holdouts: [holdout({ status, spent: false, completedAtUtc: null, runId: null })],
        }),
      ).toMatchObject({ kind: 'spent', inProgress: true });
    expect(finalEvaluationState({ ...base, holdouts: [holdout({ status: 'Failed' })] }).kind).toBe(
      'spent',
    );
    // Another family study's reservation on the same market counts.
    expect(
      finalEvaluationState({ ...base, holdouts: [holdout({ studyId: 12, researchStudyId: 12 })] })
        .kind,
    ).toBe('spent');
    // A reservation on another market does not.
    expect(finalEvaluationState({ ...base, holdouts: [holdout({ symbol: 'GBPUSD' })] }).kind).toBe(
      'open',
    );
  });

  it('never offers the action blind: loading, unreadable reservations, unreadable revision, no window', () => {
    expect(
      finalEvaluationState({ revisionJson: undefined, holdouts: [], holdoutsState: 'ready' }),
    ).toEqual({ kind: 'loading', what: 'revision' });
    expect(
      finalEvaluationState({ revisionJson: DOC, holdouts: [], holdoutsState: 'loading' }),
    ).toEqual({ kind: 'loading', what: 'holdouts' });
    expect(
      finalEvaluationState({
        revisionJson: DOC,
        holdouts: [],
        holdoutsState: 'error',
        holdoutsError: 'boom',
      }),
    ).toEqual({ kind: 'holdoutsError', message: 'boom' });
    expect(
      finalEvaluationState({ revisionJson: null, holdouts: [], holdoutsState: 'ready' }).kind,
    ).toBe('revisionError');
    expect(
      finalEvaluationState({
        revisionJson: '{"validation":{}}',
        holdouts: [],
        holdoutsState: 'ready',
      }),
    ).toEqual({ kind: 'noWindow', problem: 'noHoldout' });
  });

  it('names where a reservation came from', () => {
    expect(reservationOrigin(holdout(), 7)).toBe('revision 2 of this study');
    expect(reservationOrigin(holdout({ studyId: 12, isThisStudy: false }), 7)).toBe(
      'revision 2 of study #12 (another study of this family)',
    );
  });
});
