import { describe, expect, it } from 'vitest';
import type { Bar } from '../../datafeed/candle-feed.service';
import type { DisplayMark } from '../../display/mark-model';
import type { EventMark } from '../../overlays/chart-events';
import {
  AFTER_HEAD_WORDS,
  EVENT_NOTES,
  LIVE_CUT,
  UNKNOWN_TIME_WORDS,
  admits,
  admitsClosed,
  cutAt,
  cutBars,
  cutContext,
  cutDisplayMarks,
  cutEvent,
  cutEvents,
  cutInstant,
  cutOutcomes,
  cutPreamble,
  cutRecords,
  cutSeries,
  cutSpans,
  cutValue,
  ownBarEnd,
  type EventVintage,
  type InformationCut,
} from './information-cut';

const H = 3_600_000;
const M = 60_000;
const T0 = Date.parse('2026-09-14T00:00:00Z');

const bar = (i: number, close: number, res = H): Bar => ({
  time: T0 + i * res,
  open: close,
  high: close + 0.001,
  low: close - 0.001,
  close,
  volume: 10,
});
const endH = (b: Bar) => ownBarEnd(b, H);
const endM = (b: Bar) => ownBarEnd(b, M);

/** The head stands at the end of bar 5 (bars 0–5 closed). */
const CUT = cutAt(T0 + 6 * H, 'bar');

describe('the cut instant', () => {
  it('admits strictly before `until`; live admits everything', () => {
    expect(admits(CUT, T0 + 6 * H - 1)).toBe(true);
    expect(admits(CUT, T0 + 6 * H)).toBe(false);
    expect(admits(CUT, null)).toBe(false);
    expect(admits(CUT, Number.NaN)).toBe(false);
    expect(admits(LIVE_CUT, null)).toBe(true);
    expect(admits(LIVE_CUT, T0 + 1e12)).toBe(true);
    expect(admitsClosed(CUT, T0 + 6 * H)).toBe(true);
    expect(admitsClosed(CUT, T0 + 6 * H + 1)).toBe(false);
    expect(cutInstant(CUT)).toBe(T0 + 6 * H - 1);
    expect(cutInstant(LIVE_CUT)).toBeNull();
  });

  it('is no cut at a non-finite instant', () => {
    expect(cutAt(Number.POSITIVE_INFINITY, 'tick')).toBe(LIVE_CUT);
  });

  it('reads a bar’s end from the bar itself, never the next one', () => {
    expect(ownBarEnd({ time: T0 }, H)).toBe(T0 + H);
    expect(ownBarEnd({ time: T0, closeTime: T0 + 30 * M }, H)).toBe(T0 + 30 * M);
  });
});

describe('cutBars (a linked pane)', () => {
  const bars = Array.from({ length: 10 }, (_, i) => bar(i, 1.1 + i / 1000));

  it.each(['hour', 'session'])(
    'waits until the tick clock reaches the %s close for a candle and its indicator',
    (grid) => {
      const candle = {
        ...bar(10, 1.2),
        ...(grid === 'session' ? { closeTime: T0 + 10 * H + 40 * M } : {}),
      };
      const end = endH(candle);
      const prior = cutAt(end, 'tick'); // the tick at close − 1 ms
      const atClose = cutAt(end + 1, 'tick');
      expect(admits(prior, end - 1)).toBe(true);
      expect.soft(cutBars(prior, [candle], endH)).toEqual([]);
      expect.soft(cutSeries(prior, [candle], endH)).toEqual([]);
      for (const cut of [atClose, cutAt(end, 'bar'), cutAt(end, 'intrabar')]) {
        expect(cutBars(cut, [candle], endH)).toEqual([candle]);
        expect(cutSeries(cut, [candle], endH)).toEqual([candle]);
      }
    },
  );

  it('does not fold the last unfinished minute into a linked candle at the preceding tick', () => {
    const first = bar(0, 1.1, M);
    const minute = bar(1, 1.2, M);
    const view = (cut: InformationCut, final: Bar) =>
      cutBars(cut, bars, endH, { bars: [first, final], endOf: endM });
    const before = cutAt(endM(minute), 'tick');
    expect.soft(view(before, minute)).toEqual(view(before, bar(1, 7.5, M)));
    expect.soft(view(before, minute)[0]).toMatchObject({ close: 1.1, volume: 10 });
    expect(view(cutAt(endM(minute) + 1, 'tick'), minute)[0]).toMatchObject({
      close: 1.2,
      volume: 20,
    });
  });

  it('keeps the bars that closed by the cut and drops the forming bar without finer bars', () => {
    expect(cutBars(CUT, bars, endH).map((b) => b.time)).toEqual(
      bars.slice(0, 6).map((b) => b.time),
    );
    const mid = cutAt(T0 + 6 * H + 20 * M, 'intrabar');
    expect(cutBars(mid, bars, endH)).toHaveLength(6);
  });

  it('folds the forming bar from the finer bars that closed by the cut', () => {
    const minutes = Array.from({ length: 60 }, (_, k) => ({
      ...bar(0, 1.2 + k / 10_000, M),
      time: T0 + 6 * H + k * M,
    }));
    const mid = cutAt(T0 + 6 * H + 3 * M, 'intrabar');
    const out = cutBars(mid, bars, endH, { bars: minutes, endOf: endM });
    expect(out).toHaveLength(7);
    const forming = out[6];
    expect(forming.time).toBe(T0 + 6 * H);
    expect(forming.open).toBe(minutes[0].open);
    expect(forming.close).toBe(minutes[2].close);
    expect(forming.volume).toBe(30);
  });

  it('passes everything live', () => {
    expect(cutBars(LIVE_CUT, bars, endH)).toHaveLength(10);
  });
});

describe('cutSeries (indicator values)', () => {
  it('admits a value once its bar closed — not the forming bar’s', () => {
    const pts = Array.from({ length: 10 }, (_, i) => ({ time: T0 + i * H, value: i }));
    const mid = cutAt(T0 + 6 * H + 20 * M, 'intrabar');
    expect(cutSeries(mid, pts, (p) => p.time + H).map((p) => p.value)).toEqual([0, 1, 2, 3, 4, 5]);
  });
});

describe('cutSpans (trade reports)', () => {
  interface Trade {
    id: number;
    openedAt: number;
    closedAt: number | null;
    exit: number | null;
    profit: number | null;
  }
  const f = {
    openedAt: (t: Trade) => t.openedAt,
    closedAt: (t: Trade) => t.closedAt,
    asOpen: (t: Trade): Trade => ({ ...t, closedAt: null, exit: null, profit: null }),
  };

  it('drops a trade opened after the cut, reopens one closed after it, keeps one closed before', () => {
    const trades: Trade[] = [
      { id: 1, openedAt: T0 + H, closedAt: T0 + 2 * H, exit: 1.2, profit: 5 },
      { id: 2, openedAt: T0 + 3 * H, closedAt: T0 + 8 * H, exit: 1.3, profit: 9 },
      { id: 3, openedAt: T0 + 7 * H, closedAt: null, exit: null, profit: null },
    ];
    expect(cutSpans(CUT, trades, f)).toEqual([
      trades[0],
      { id: 2, openedAt: T0 + 3 * H, closedAt: null, exit: null, profit: null },
    ]);
  });
});

describe('cutOutcomes (forecast outcomes)', () => {
  it('drops a forecast made after the cut and keeps one resolved after it pending', () => {
    const rows = [
      { id: 1, madeAt: T0, resolvedAt: T0 + H, hit: true as boolean | null },
      { id: 2, madeAt: T0 + 2 * H, resolvedAt: T0 + 9 * H, hit: false as boolean | null },
      { id: 3, madeAt: T0 + 8 * H, resolvedAt: null, hit: null as boolean | null },
    ];
    const out = cutOutcomes(CUT, rows, {
      madeAt: (r) => r.madeAt,
      resolvedAt: (r) => r.resolvedAt,
      pending: (r) => ({ ...r, resolvedAt: null, hit: null }),
    });
    expect(out).toEqual([rows[0], { id: 2, madeAt: T0 + 2 * H, resolvedAt: null, hit: null }]);
  });
});

describe('cutDisplayMarks (P0 marks)', () => {
  const mark = (id: string, kind: DisplayMark['kind'], t: number, open = false): DisplayMark => ({
    id,
    recordId: 'r1',
    source: 'closed',
    sourceClass: 'broker',
    kind,
    symbol: 'EURUSD',
    timeMs: t,
    price: 1.1,
    side: 'buy',
    barSide: 'below',
    open,
    color: '#000',
    compact: 'B',
    label: 'Buy',
  });

  it('drops the exit after the cut and shows its entry open, nothing else changed', () => {
    const entry = mark('e', 'entry', T0 + H);
    const out = cutDisplayMarks(CUT, [entry, mark('x', 'exit', T0 + 8 * H)]);
    expect(out).toHaveLength(1);
    expect(out[0]).toEqual({ ...entry, open: true });
  });
});

describe('cutEvent (economic events)', () => {
  const ev = (time: number, extra: Partial<NonNullable<EventMark['event']>> = {}): EventMark => ({
    id: 7,
    time,
    title: 'CPI',
    currency: 'USD',
    impact: 'High',
    event: {
      id: 7,
      title: 'CPI',
      currency: 'USD',
      impact: 'High',
      scheduledAt: new Date(time).toISOString(),
      forecast: '3.1',
      previous: '3.0',
      actual: '3.3',
      forecastProvenance: 'PreRelease',
      result: 'Beat',
      ...extra,
    },
  });

  it('hides an event at or after the cut, or keeps its schedule only on request', () => {
    expect(cutEvent(CUT, ev(T0 + 6 * H))).toBeNull();
    const sched = cutEvent(CUT, ev(T0 + 7 * H), { after: 'schedule' })!;
    expect(sched.mark.event).toMatchObject({ actual: null, result: null, forecast: null });
    expect(sched.notes).toEqual([EVENT_NOTES.scheduledAfter]);
  });

  it('says a stored actual may be a later revision when no vintages are known', () => {
    const c = cutEvent(CUT, ev(T0 + H))!;
    expect(c.mark.event?.actual).toBe('3.3');
    expect(c.notes).toEqual([EVENT_NOTES.revisable]);
  });

  it('shows the vintage published before the cut, and drops the result read off the revised value', () => {
    const vintages: EventVintage[] = [
      { value: '3.2', publishedAt: T0 + H },
      { value: '3.3', publishedAt: T0 + 30 * 24 * H },
    ];
    const c = cutEvent(CUT, ev(T0 + H), { vintages: () => vintages })!;
    expect(c.mark.event).toMatchObject({ actual: '3.2', result: null });
    expect(c.notes).toEqual([EVENT_NOTES.fromVintage]);
  });

  it('removes a forecast recorded after the release, and words an unknown one', () => {
    const post = cutEvent(CUT, ev(T0 + H, { forecastProvenance: 'PostRelease' }))!;
    expect(post.mark.event).toMatchObject({ forecast: null, result: null });
    expect(post.notes).toContain(EVENT_NOTES.forecastAfter);
    const unknown = cutEvent(CUT, ev(T0 + H, { forecastProvenance: 'Unknown' }))!;
    expect(unknown.mark.event?.forecast).toBe('3.1');
    expect(unknown.notes).toContain(EVENT_NOTES.forecastUnknown);
  });

  it('changes nothing live', () => {
    const m = ev(T0 + 9 * H);
    expect(cutEvent(LIVE_CUT, m)).toEqual({ mark: m, notes: [] });
  });
});

describe('cutValue (tooltips, inspector)', () => {
  it('shows a value before the cut and words one after it or without a time', () => {
    expect(cutValue(CUT, T0, 1.1)).toEqual({ shown: true, value: 1.1 });
    expect(cutValue(CUT, T0 + 9 * H, 1.1)).toEqual({ shown: false, words: AFTER_HEAD_WORDS });
    expect(cutValue(CUT, undefined, 1.1)).toEqual({ shown: false, words: UNKNOWN_TIME_WORDS });
  });
});

describe('the assistant', () => {
  it('keeps only context known at the cut and opens the prompt with the cut', () => {
    const items = [{ t: T0 }, { t: T0 + 9 * H }, { t: null }];
    expect(cutContext(CUT, items, (i) => i.t)).toEqual([{ t: T0 }]);
    expect(cutPreamble(CUT)).toContain(new Date(T0 + 6 * H - 1).toISOString());
    expect(cutPreamble(LIVE_CUT)).toBeNull();
  });
});

// ── The roadmap's test (C24): the same replay twice, with different data after T, gives identical visible state ──

interface World {
  bars: Bar[];
  minutes: Bar[];
  fills: { id: number; time: number; price: number }[];
  indicator: { time: number; value: number }[];
  events: EventMark[];
  vintages: Record<number, EventVintage[]>;
  forecasts: { id: number; madeAt: number; resolvedAt: number | null; hit: boolean | null }[];
  trades: { id: number; openedAt: number; closedAt: number | null; profit: number | null }[];
  context: { t: number | null; text: string }[];
}

/** A seeded world; everything at or after `fork` comes from `seed`, everything before it is shared. */
function world(fork: number, seed: number): World {
  let s = seed;
  const rnd = () => (s = (s * 1_103_515_245 + 12_345) % 2_147_483_648) / 2_147_483_648;
  const shared = (t: number) => t < fork;
  const price = (t: number) => (shared(t) ? 1.1 + ((t / H) % 7) / 1000 : 1 + rnd());
  const bars = Array.from({ length: 24 }, (_, i) => ({ ...bar(i, price(T0 + i * H)) }));
  // A bar spanning the fork has shared open time but values that depend on what came after.
  for (const b of bars) if (b.time < fork && b.time + H > fork) b.close = 1 + rnd();
  const minutes = Array.from({ length: 24 * 60 }, (_, k) => ({
    ...bar(0, price(T0 + k * M), M),
    time: T0 + k * M,
  }));
  const later = Array.from(
    { length: 1 + Math.floor(rnd() * 5) },
    (_, k) => fork + k * H + rnd() * H,
  );
  const ev = (id: number, time: number, actual: string): EventMark => ({
    id,
    time,
    title: `E${id}`,
    currency: 'USD',
    impact: 'High',
    event: {
      id,
      title: `E${id}`,
      currency: 'USD',
      impact: 'High',
      scheduledAt: new Date(time).toISOString(),
      forecast: '1',
      previous: '0',
      actual,
      forecastProvenance: 'PreRelease',
      result: 'Beat',
    },
  });
  return {
    bars,
    minutes,
    fills: [
      { id: 1, time: T0 + 2 * H, price: 1.1 },
      ...later.map((t, k) => ({ id: 100 + k + seed, time: t, price: rnd() })),
    ],
    indicator: bars.map((b) => ({ time: b.time, value: b.close * 2 })),
    events: [
      // Revised after the fork: today's stored actual differs between the worlds.
      ev(1, T0 + 3 * H, String(seed)),
      ...later.map((t, k) => ev(50 + k + seed, t, String(rnd()))),
    ],
    vintages: {
      1: [
        { value: '2.0', publishedAt: T0 + 3 * H },
        { value: String(seed), publishedAt: fork + 40 * H },
      ],
    },
    forecasts: [
      { id: 1, madeAt: T0 + H, resolvedAt: fork + rnd() * 10 * H, hit: rnd() > 0.5 },
      ...later.map((t, k) => ({ id: 30 + k + seed, madeAt: t, resolvedAt: null, hit: null })),
    ],
    trades: [
      { id: 1, openedAt: T0 + 4 * H, closedAt: fork + rnd() * 5 * H, profit: rnd() * 100 },
      ...later.map((t, k) => ({ id: 60 + k + seed, openedAt: t, closedAt: null, profit: null })),
    ],
    context: [
      { t: T0, text: 'shared' },
      ...later.map((t) => ({ t, text: String(rnd()) })),
      { t: null, text: 'undated' },
    ],
  };
}

/** Everything a person or the assistant can see at the cut. */
function visible(w: World, cut: InformationCut) {
  return {
    bars: cutBars(cut, w.bars, endH, { bars: w.minutes, endOf: endM }),
    fills: cutRecords(cut, w.fills, (f) => f.time),
    indicator: cutSeries(cut, w.indicator, (p) => p.time + H),
    events: cutEvents(cut, w.events, { vintages: (m) => w.vintages[m.id] ?? null }),
    forecasts: cutOutcomes(cut, w.forecasts, {
      madeAt: (f) => f.madeAt,
      resolvedAt: (f) => f.resolvedAt,
      pending: (f) => ({ ...f, resolvedAt: null, hit: null }),
    }),
    trades: cutSpans(cut, w.trades, {
      openedAt: (t) => t.openedAt,
      closedAt: (t) => t.closedAt,
      asOpen: (t) => ({ ...t, closedAt: null, profit: null }),
    }),
    // The crosshair over a bar: its close is final at the bar's end (its last instant is end − 1).
    tooltips: [T0 + H, T0 + 6 * H - 1, T0 + 6 * H, T0 + 12 * H].map((t) => {
      const b = w.bars.find((x) => x.time <= t && t < x.time + H)!;
      return cutValue(cut, endH(b) - 1, b.close);
    }),
    context: cutContext(cut, w.context, (c) => c.t),
    preamble: cutPreamble(cut),
  };
}

describe('C24: the same replay twice, different data after T', () => {
  const cases: [string, InformationCut][] = [
    ['a closed bar', cutAt(T0 + 6 * H, 'bar')],
    ['an intrabar step', cutAt(T0 + 6 * H + 17 * M, 'intrabar')],
    ['a tick', cutAt(T0 + 6 * H + 17 * M + 4_321 + 1, 'tick')],
  ];
  for (const [name, cut] of cases)
    it(`gives identical visible state at ${name}`, () => {
      const a = visible(world(cut.until, 7), cut);
      for (const seed of [11, 23, 1_234, 99_991]) {
        const b = visible(world(cut.until, seed), cut);
        expect(b).toEqual(a);
      }
      // …and the worlds really differ after T.
      expect(world(cut.until, 7)).not.toEqual(world(cut.until, 11));
    });

  it('shows the shared past in full', () => {
    const cut = cutAt(T0 + 6 * H, 'bar');
    const v = visible(world(cut.until, 7), cut);
    expect(v.bars).toHaveLength(6);
    expect(v.fills.map((f) => f.id)).toEqual([1]);
    expect(v.events[0].mark.event?.actual).toBe('2.0');
    expect(v.trades).toEqual([{ id: 1, openedAt: T0 + 4 * H, closedAt: null, profit: null }]);
    expect(v.forecasts[0]).toMatchObject({ id: 1, hit: null });
    expect(v.tooltips.map((t) => t.shown)).toEqual([true, true, false, false]);
  });
});
