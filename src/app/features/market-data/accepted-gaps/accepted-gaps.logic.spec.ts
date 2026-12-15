import { describe, expect, it } from 'vitest';

import { gapBody, gapProblems, gapSpan, sortGaps, type GapDraft } from './accepted-gaps.logic';
import type { AcceptedDataGap } from './accepted-gaps.types';

const NOW = Date.UTC(2026, 11, 14, 20, 0);
const draft = (over: Partial<GapDraft> = {}): GapDraft => ({
  symbol: 'eurusd',
  timeframe: 'H1',
  from: '2024-07-02T10:00',
  to: '2024-07-02T14:00',
  reason: 'Broker history lacks these bars (checked in MT5).',
  ...over,
});
const gap = (over: Partial<AcceptedDataGap> = {}): AcceptedDataGap => ({
  id: 1,
  symbol: 'EURUSD',
  timeframe: 'H1',
  fromUtc: '2024-07-02T10:00:00Z',
  toUtc: '2024-07-02T14:00:00Z',
  reason: 'verified',
  acceptedBy: 'Ola (admin #1)',
  acceptedAtUtc: '2026-12-14T19:00:00Z',
  removed: false,
  removedBy: null,
  removedAtUtc: null,
  removalReason: null,
  ...over,
});

describe('accepted gap checks (AddAcceptedDataGapCommandValidator + handler)', () => {
  it('accepts a verified hole and builds the body', () => {
    expect(gapProblems(draft(), [], NOW)).toEqual([]);
    expect(gapBody(draft())).toEqual({
      symbol: 'EURUSD',
      timeframe: 'H1',
      fromUtc: '2024-07-02T10:00:00.000Z',
      toUtc: '2024-07-02T14:00:00.000Z',
      reason: 'Broker history lacks these bars (checked in MT5).',
    });
    expect(gapBody(draft({ timeframe: '' }))!.timeframe).toBeNull();
  });

  it('mirrors each refusal', () => {
    const p = (over: Partial<GapDraft>) => gapProblems(draft(over), [], NOW);
    expect(p({ symbol: 'EUR USD' })[0]).toContain('Symbol');
    expect(p({ symbol: 'US500.cash' })).toEqual([]);
    expect(p({ to: '' })[0]).toContain('start and end');
    expect(p({ to: '2024-07-02T09:00' })[0]).toContain('after the start');
    expect(p({ from: '2024-06-01T00:00', to: '2024-07-02T00:01' })[0]).toContain('31 days');
    expect(p({ from: '2026-12-14T19:00', to: '2026-12-14T21:00' })[0]).toContain(
      'wholly in the past',
    );
    expect(p({ from: '1999-12-31T00:00', to: '1999-12-31T02:00' })[0]).toContain('after 2000');
    expect(p({ reason: 'short' })[0]).toContain('at least 10');
    expect(p({ reason: 'x'.repeat(1001) })[0]).toContain('at most 1000');
  });

  it('spots a duplicate of a live acceptance (not of a removed one)', () => {
    expect(gapProblems(draft(), [gap()], NOW)).toEqual(['This gap is already accepted.']);
    expect(gapProblems(draft(), [gap({ removed: true })], NOW)).toEqual([]);
    expect(gapProblems(draft({ timeframe: '' }), [gap()], NOW)).toEqual([]);
  });

  it('words the span and orders live gaps first', () => {
    expect(gapSpan(gap())).toBe('4 h 00 min');
    const rows = sortGaps([
      gap({ id: 1, symbol: 'XAUUSD' }),
      gap({ id: 2, removed: true }),
      gap({ id: 3, fromUtc: '2025-01-01T00:00:00Z', toUtc: '2025-01-01T01:00:00Z' }),
      gap({ id: 4 }),
    ]);
    expect(rows.map((r) => r.id)).toEqual([3, 4, 1, 2]);
  });
});
