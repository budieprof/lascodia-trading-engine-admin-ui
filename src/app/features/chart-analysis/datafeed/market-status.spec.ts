import { describe, expect, it } from 'vitest';
import { countdown, marketView, nextChangeText } from './market-status';

const at = (iso: string) => Date.parse(iso);
const NOW = at('2026-11-10T15:00:00Z');
const base = { liveAt: 0, lastBarEnd: NOW - 30_000, nowMs: NOW };

describe('marketView (UD08: the engine’s session state, not a guess from bar age)', () => {
  it('pre / regular / post with a countdown to the close', () => {
    const pre = marketView({
      ...base,
      state: {
        open: true,
        sessionKind: 'Pre',
        nextOpen: null,
        nextClose: '2026-11-10T15:30:00Z',
        tradingDay: '2026-11-10',
      },
    });
    expect([pre.kind, pre.label, pre.tone]).toEqual(['pre', 'Pre-market', 'open']);
    expect(nextChangeText(pre, NOW)).toBe('closes in 30m 00s');
    const reg = marketView({
      ...base,
      state: {
        open: true,
        sessionKind: 'Regular',
        nextOpen: null,
        nextClose: null,
        tradingDay: null,
      },
    });
    expect([reg.kind, reg.label]).toEqual(['regular', 'Market open']);
    expect(
      marketView({
        ...base,
        state: {
          open: true,
          sessionKind: 'Post',
          nextOpen: null,
          nextClose: null,
          tradingDay: null,
        },
      }).label,
    ).toBe('Post-market');
  });

  it('closed: the closure’s name (holiday, break), and the countdown to the next open', () => {
    const state = {
      open: false,
      sessionKind: null,
      nextOpen: '2026-11-11T14:30:00Z',
      nextClose: null,
      tradingDay: null,
    };
    const holiday = marketView({
      ...base,
      state,
      closures: [{ fromMs: NOW - 1000, toMs: NOW + 1000, kind: 'Holiday', label: 'Veterans Day' }],
    });
    expect([holiday.kind, holiday.label]).toEqual(['closed', 'Market closed: Veterans Day']);
    expect(nextChangeText(holiday, NOW)).toBe('opens in 23h 30m');
    const brk = marketView({
      ...base,
      state,
      closures: [{ fromMs: NOW - 1000, toMs: NOW + 1000, kind: 'Break', label: 'CME maintenance' }],
    });
    expect([brk.kind, brk.label]).toEqual(['break', 'Break']);
    expect(marketView({ ...base, state }).label).toBe('Market closed');
  });

  it('prices arriving while the calendar says closed: trading outside its hours, never "closed"', () => {
    const v = marketView({
      ...base,
      liveAt: NOW - 10_000,
      state: { open: false, sessionKind: null, nextOpen: null, nextClose: null, tradingDay: null },
    });
    expect([v.kind, v.tone]).toEqual(['outside', 'open']);
  });

  it('open but nothing for ten minutes: feed stale', () => {
    const v = marketView({
      state: {
        open: true,
        sessionKind: 'Regular',
        nextOpen: null,
        nextClose: null,
        tradingDay: null,
      },
      liveAt: 0,
      lastBarEnd: NOW - 11 * 60_000,
      nowMs: NOW,
    });
    expect([v.kind, v.tone]).toEqual(['stale', 'stale']);
  });

  it('no engine answer: read from the data and say so; not yet answered: says it is asking', () => {
    expect(marketView({ ...base, state: null }).label).toBe('live (from the data)');
    expect(marketView({ ...base, state: null, lastBarEnd: NOW - 86_400_000 }).label).toBe(
      'quiet (from the data)',
    );
    expect(marketView({ ...base, state: null, lastBarEnd: null }).label).toBe('No data');
    expect(marketView({ ...base, state: undefined }).kind).toBe('unknown');
  });

  describe('guarded spread and ratio markets', () => {
    const open = {
      open: true,
      sessionKind: null,
      nextOpen: null,
      nextClose: '2026-11-10T15:30:00Z',
      tradingDay: null,
    };
    const closed = { ...open, open: false, nextClose: null, nextOpen: '2026-11-10T16:00:00Z' };
    function pair(
      a: typeof open | typeof closed | null | undefined,
      b: typeof open | typeof closed | null | undefined,
    ) {
      return {
        ...base,
        state: null,
        legs: [
          { symbol: 'EURUSD', state: a },
          { symbol: 'GBPUSD', state: b },
        ] as const,
      };
    }
    it('shows both calendars open and uses the earlier close, even after a quiet interval', () => {
      const both = pair({ ...open, nextClose: '2026-11-10T17:00:00Z' }, open);
      expect(nextChangeText(marketView(both), NOW)).toBe('closes in 30m 00s');
      expect(marketView({ ...both, lastBarEnd: NOW - 3600000 })).toMatchObject({
        kind: 'stale',
        tone: 'stale',
      });
    });
    it.each([null, undefined])(
      'shows a missing state (%s) as unknown even with recent or very old prices',
      (state) => {
        for (const age of [50, 3600000, 7 * 86400000]) {
          const view = marketView({ ...pair(open, state), lastBarEnd: NOW - age });
          expect(view.kind).toBe('unknown');
          expect(view.tone).not.toBe('closed');
          expect(view.label).toMatch(/GBPUSD.*unknown/i);
          expect(view.nextAt).toBeNull();
        }
      },
    );
    it('identifies the closed leg independently of fresh activity on the other one', () => {
      const view = marketView({ ...pair(closed, open), liveAt: NOW });
      expect(view.tone).toBe('closed');
      expect(view.label).toContain('EURUSD');
      expect(view.label).not.toContain('GBPUSD');
      expect(nextChangeText(view, NOW)).toBe('opens in 1h 00m');
      expect(marketView(pair(open, closed)).label).toContain('GBPUSD');
      expect(marketView(pair(closed, closed)).label).toMatch(/EURUSD.*GBPUSD/);
      expect(marketView(pair(closed, null)).label).toMatch(/EURUSD.*closed.*GBPUSD.*unknown/i);
    });
    it('does not keep showing a past close while the calendar refresh is pending', () => {
      expect(marketView({ ...pair(open, closed), nowMs: NOW + 3600000 }).kind).toBe('unknown');
    });
  });

  it('uses only the closed leg’s own timestamp for outside-hours trading', () => {
    const state = {
      open: false,
      sessionKind: null,
      nextOpen: null,
      nextClose: null,
      tradingDay: null,
    };
    const view = marketView({
      ...base,
      state: null,
      legs: [
        { symbol: 'EURUSD', state, liveAt: NOW - 1000 },
        { symbol: 'GBPUSD', state: { ...state, open: true } },
      ],
    });
    expect(view.kind).toBe('outside');
    expect(view.label).toContain('EURUSD');
  });

  it('countdown format', () => {
    expect(countdown(45_000)).toBe('45s');
    expect(countdown(12 * 60_000 + 5_000)).toBe('12m 05s');
    expect(countdown(2 * 3_600_000 + 5 * 60_000)).toBe('2h 05m');
    expect(countdown(3 * 86_400_000 + 4 * 3_600_000)).toBe('3d 4h');
  });
});
