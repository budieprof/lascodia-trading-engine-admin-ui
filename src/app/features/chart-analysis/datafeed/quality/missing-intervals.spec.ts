import { describe, expect, it } from 'vitest';

import type { Bar } from '../candle-feed.service';
import { TradingCalendar } from '../session-calendar';
import {
  dailyBreakOverlapMs,
  knownDailyBreakFor,
  METALS_DAILY_BREAK,
  MissingIntervalsMemo,
  missingIntervals,
  SHORT_GAP_BARS,
} from './missing-intervals';

const at = (iso: string) => Date.parse(iso);
const MIN = 60_000;
const H = 60 * MIN;
const FX = new TradingCalendar({ session: '1700-1700:23456', timeZone: 'America/New_York' });
const UTC = new TradingCalendar({ session: '0000-0000:1234567', timeZone: 'Etc/UTC' });

const bar = (time: number, closeTime?: number): Bar => ({
  time,
  open: 1,
  high: 1,
  low: 1,
  close: 1,
  volume: 1,
  ...(closeTime !== undefined ? { closeTime } : {}),
});

/** Hourly bars from `from`, every hour, skipping the hours listed. */
function hourly(from: number, count: number, skip: number[] = []): Bar[] {
  const out: Bar[] = [];
  for (let k = 0; k < count; k++) if (!skip.includes(k)) out.push(bar(from + k * H));
  return out;
}

describe('missingIntervals — stored grid', () => {
  it('finds none in contiguous bars', () => {
    const r = missingIntervals({
      bars: hourly(at('2026-12-02T00:00:00Z'), 24),
      resolution: '60',
      calendar: FX,
    });
    expect(r).toMatchObject({ judged: true, count: 0, missingBars: 0, scanned: 24 });
  });

  it('counts a hole in trading hours in whole bars, and lists it newest first', () => {
    const from = at('2026-12-02T00:00:00Z'); // a Wednesday
    const r = missingIntervals({
      bars: hourly(from, 24, [5, 6, 7, 8, 15]),
      resolution: '60',
      calendar: FX,
    });
    expect(r.count).toBe(2);
    expect(r.missingBars).toBe(5);
    expect(r.longestBars).toBe(4);
    expect(r.longCount).toBe(1);
    expect(r.recent[0]).toEqual({ fromMs: from + 15 * H, toMs: from + 16 * H, bars: 1 });
    expect(r.recent[1]).toEqual({ fromMs: from + 5 * H, toMs: from + 9 * H, bars: 4 });
  });

  it('does not count the FX weekend (Friday 17:00 to Sunday 17:00 New York) as a gap', () => {
    // Friday 2026-12-04 21:00 UTC (16:00 NY, the last hour) then Sunday 22:00 UTC (17:00 NY).
    const r = missingIntervals({
      bars: [bar(at('2026-12-04T21:00:00Z')), bar(at('2026-12-06T22:00:00Z'))],
      resolution: '60',
      calendar: FX,
    });
    expect(r.count).toBe(0);
  });

  it('counts a break as a closure when the engine reported it', () => {
    const from = at('2026-12-02T00:00:00Z');
    const cal = new TradingCalendar({
      session: '0000-0000:1234567',
      timeZone: 'Etc/UTC',
      closures: [{ fromMs: from + 5 * H, toMs: from + 9 * H, kind: 'Break', label: 'Maintenance' }],
    });
    const r = missingIntervals({
      bars: hourly(from, 24, [5, 6, 7, 8]),
      resolution: '60',
      calendar: cal,
    });
    expect(r.count).toBe(0);
  });

  it('without a session counts breaks as unexplained, never as gaps', () => {
    const r = missingIntervals({
      bars: hourly(at('2026-12-02T00:00:00Z'), 10, [3, 4]),
      resolution: '60',
      calendar: null,
    });
    expect(r).toMatchObject({ judged: false, count: 0, unexplained: 1 });
  });

  it('leaves out the forming bar, and every bar after the replay head', () => {
    const from = at('2026-12-02T00:00:00Z');
    const bars = hourly(from, 10, [7, 8]); // gap before the newest bar
    expect(
      missingIntervals({ bars, resolution: '60', calendar: UTC, lastForming: true }).count,
    ).toBe(0);
    expect(missingIntervals({ bars, resolution: '60', calendar: UTC }).count).toBe(1);
    // In Bar Replay at hour 6 the gap is in the future: not read.
    const replay = missingIntervals({
      bars,
      resolution: '60',
      calendar: UTC,
      headMs: from + 6 * H,
    });
    expect(replay.count).toBe(0);
    expect(replay.scanned).toBe(7);
  });

  it('treats a 1-2 bar hole as short', () => {
    const r = missingIntervals({
      bars: hourly(at('2026-12-02T00:00:00Z'), 10, [3, 4]),
      resolution: '60',
      calendar: UTC,
    });
    expect(r.longestBars).toBe(SHORT_GAP_BARS);
    expect(r.longCount).toBe(0);
  });

  it('answers empty for fewer than two bars and for an unknown resolution', () => {
    expect(missingIntervals({ bars: [bar(0)], resolution: '60', calendar: UTC }).count).toBe(0);
    expect(
      missingIntervals({ bars: hourly(0, 5, [2]), resolution: 'bogus', calendar: UTC }).count,
    ).toBe(0);
  });
});

describe('missingIntervals — session grid', () => {
  it('finds a missing trading day between two daily bars', () => {
    const day = (iso: string) => {
      const t = at(iso);
      return bar(t, t + 24 * H);
    };
    // UTC days Tue 1st, Wed 2nd, (Thu 3rd missing), Fri 4th.
    const r = missingIntervals({
      bars: [day('2026-12-01T00:00:00Z'), day('2026-12-02T00:00:00Z'), day('2026-12-04T00:00:00Z')],
      resolution: '1D',
      calendar: UTC,
    });
    expect(r.count).toBe(1);
    expect(r.missingBars).toBe(1);
  });

  it('reads the engine close of each bar, so the FX weekend between Friday and Monday is no gap', () => {
    // FX daily bars (EST): Thursday 12-02 22:00Z → 12-03 22:00Z, Friday → 12-04 22:00Z, Monday from Sunday 12-06 22:00Z.
    const r = missingIntervals({
      bars: [
        bar(at('2026-12-02T22:00:00Z'), at('2026-12-03T22:00:00Z')),
        bar(at('2026-12-03T22:00:00Z'), at('2026-12-04T22:00:00Z')),
        bar(at('2026-12-06T22:00:00Z'), at('2026-12-07T22:00:00Z')),
      ],
      resolution: '1D',
      calendar: FX,
    });
    expect(r.count).toBe(0);
  });
});

describe('MissingIntervalsMemo', () => {
  it('rescans only when the closed bars change', () => {
    const memo = new MissingIntervalsMemo();
    const from = at('2026-12-02T00:00:00Z');
    const bars = hourly(from, 10, [3]);
    const first = memo.read({ bars, resolution: '60', calendar: UTC, lastForming: true });
    // A tick moves only the forming bar: the same answer object.
    const ticked = [...bars.slice(0, -1), { ...bars[bars.length - 1], close: 2 }];
    expect(memo.read({ bars: ticked, resolution: '60', calendar: UTC, lastForming: true })).toBe(
      first,
    );
    // A new bar opens: rescanned.
    const grown = [...bars, bar(from + 10 * H)];
    expect(memo.read({ bars: grown, resolution: '60', calendar: UTC, lastForming: true })).not.toBe(
      first,
    );
    // Another calendar: rescanned.
    expect(memo.read({ bars: grown, resolution: '60', calendar: FX, lastForming: true })).not.toBe(
      first,
    );
  });
});

describe('missingIntervals — known daily break (metals, engine session 1700-1700)', () => {
  // XAUUSD on M15 around the CME break: Wed 2026-12-02 22:00–23:00 UTC is 17:00–18:00 New York (EST).
  const quarter = (from: number, count: number, skip: (t: number) => boolean) => {
    const out: Bar[] = [];
    for (let k = 0; k < count; k++) {
      const t = from + k * 15 * MIN;
      if (!skip(t)) out.push(bar(t));
    }
    return out;
  };
  const from = at('2026-12-02T20:00:00Z');
  const brk = (t: number) => t >= at('2026-12-02T22:00:00Z') && t < at('2026-12-02T23:00:00Z');

  it('counts the daily break as a gap without the known break (the engine says 24h)', () => {
    const r = missingIntervals({ bars: quarter(from, 16, brk), resolution: '15', calendar: FX });
    expect(r.count).toBe(1);
    expect(r.missingBars).toBe(4);
  });

  it('does not count the daily break once it is known, but still counts a real hole', () => {
    const bars = quarter(from, 16, (t) => brk(t) || t === at('2026-12-02T20:30:00Z'));
    const r = missingIntervals({
      bars,
      resolution: '15',
      calendar: FX,
      dailyBreak: knownDailyBreakFor('XAUUSD'),
    });
    expect(r.count).toBe(1);
    expect(r.recent[0].fromMs).toBe(at('2026-12-02T20:30:00Z'));
  });

  it('follows New York daylight time (21:00–22:00 UTC in summer) and only for metals', () => {
    expect(
      dailyBreakOverlapMs(
        METALS_DAILY_BREAK,
        at('2026-07-01T20:00:00Z'),
        at('2026-07-01T23:00:00Z'),
      ),
    ).toBe(H);
    expect(
      dailyBreakOverlapMs(
        METALS_DAILY_BREAK,
        at('2026-07-01T21:00:00Z'),
        at('2026-07-01T22:00:00Z'),
      ),
    ).toBe(H);
    expect(
      dailyBreakOverlapMs(
        METALS_DAILY_BREAK,
        at('2026-12-02T22:00:00Z'),
        at('2026-12-02T23:00:00Z'),
      ),
    ).toBe(H);
    expect(knownDailyBreakFor('EURUSD')).toBeNull();
    expect(knownDailyBreakFor('xagusd')).toBe(METALS_DAILY_BREAK);
  });
});
