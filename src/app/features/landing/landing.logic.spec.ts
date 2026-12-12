import { describe, expect, it } from 'vitest';

import { FAULTS, GATES, TRACE } from './landing.content';
import {
  ORDER_STAGES,
  chartGeometry,
  countUpFrame,
  cvdSeries,
  ema,
  evaluateGates,
  footprintBars,
  heatColor,
  heatmapGrid,
  imbalance,
  ladder,
  nextCandle,
  nextStage,
  primaryCta,
  scaleY,
  seedCandles,
  seededRandom,
  sparkline,
  tickCandle,
  volumeProfile,
} from './landing.logic';

describe('landing logic', () => {
  it('seeded random is deterministic and in range', () => {
    const a = seededRandom(42);
    const b = seededRandom(42);
    for (let i = 0; i < 100; i++) {
      const v = a();
      expect(v).toBe(b());
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });

  it('candles are well formed and chain open to previous close', () => {
    const bars = seedCandles(50, 1.08, seededRandom(7));
    expect(bars).toHaveLength(50);
    bars.forEach((c, i) => {
      expect(c.h).toBeGreaterThanOrEqual(Math.max(c.o, c.c));
      expect(c.l).toBeLessThanOrEqual(Math.min(c.o, c.c));
      if (i > 0) expect(c.o).toBe(bars[i - 1].c);
    });
  });

  it('count-up frames scale the first number and keep the rest of the text', () => {
    expect(countUpFrame('< 3 s', 0)).toBe('< 0 s');
    expect(countUpFrame('< 3 s', 1)).toBe('< 3 s');
    expect(countUpFrame('7', 2)).toBe('7');
    expect(countUpFrame('100%', 0.5)).toBe('88%');
    expect(countUpFrame('no digits', 0.3)).toBe('no digits');
  });

  it('with an anchor the walk stays near it however long it runs', () => {
    const rnd = seededRandom(20261028);
    let open = 1.0842;
    for (let i = 0; i < 20000; i++) open = nextCandle(open, rnd, 0.0004, 1.0842).c;
    expect(Math.abs(open - 1.0842)).toBeLessThan(0.01);
  });

  it('a ticking bar keeps its open and contains its close', () => {
    const rnd = seededRandom(3);
    let bar = nextCandle(1.1, rnd);
    for (let i = 0; i < 40; i++) {
      bar = tickCandle(bar, rnd);
      expect(bar.o).toBe(1.1);
      expect(bar.h).toBeGreaterThanOrEqual(bar.c);
      expect(bar.l).toBeLessThanOrEqual(bar.c);
    }
  });

  it('ema starts at the first value and stays within the range', () => {
    const out = ema([1, 2, 3, 4, 5], 3);
    expect(out[0]).toBe(1);
    expect(out[4]).toBeGreaterThan(3);
    expect(out[4]).toBeLessThan(5);
    expect(ema([], 9)).toEqual([]);
  });

  it('geometry stays inside the box', () => {
    const bars = seedCandles(30, 1.2, seededRandom(11));
    const g = chartGeometry(bars, 600, 300, 16);
    expect(g.bodies).toHaveLength(30);
    for (const b of g.bodies) {
      expect(b.y).toBeGreaterThanOrEqual(15.99);
      expect(b.y + b.h).toBeLessThanOrEqual(284.01);
      expect(b.x).toBeGreaterThanOrEqual(0);
      expect(b.x + b.w).toBeLessThanOrEqual(600);
    }
    expect(g.lastY).toBeGreaterThan(0);
    expect(g.lastY).toBeLessThan(1);
    expect(g.emaPath.startsWith('M')).toBe(true);
    expect(chartGeometry([], 10, 10).bodies).toEqual([]);
  });

  it('ladder has asks above bids, best prices adjacent', () => {
    const rows = ladder(1.1, seededRandom(5));
    expect(rows).toHaveLength(10);
    expect(rows.slice(0, 5).every((r) => r.side === 'ask')).toBe(true);
    expect(rows.slice(5).every((r) => r.side === 'bid')).toBe(true);
    for (let i = 1; i < rows.length; i++) expect(rows[i].price).toBeLessThan(rows[i - 1].price);
  });

  it('stages cycle through every step and back to idle', () => {
    let s = 0;
    const seen = [s];
    for (let i = 0; i < ORDER_STAGES.length + 1; i++) seen.push((s = nextStage(s)));
    expect(seen.at(-1)).toBe(0);
    expect(Math.max(...seen)).toBe(ORDER_STAGES.length);
  });

  it('primary call to action follows sign-up availability', () => {
    expect(primaryCta({ available: true })).toEqual({
      label: 'Start free',
      route: '/signup',
      kind: 'signup',
    });
    // Sign-up off or unavailable: still a way in — /signup then asks for access.
    expect(primaryCta({ available: false }).route).toBe('/signup');
    expect(primaryCta(null)).toEqual({ label: 'Get started', route: '/signup', kind: 'request' });
  });

  it('sparklines are seeded, stay in their box and say which way they went', () => {
    const a = sparkline(7, 30, 100, 20);
    expect(sparkline(7, 30, 100, 20)).toEqual(a);
    const pts = a.path
      .slice(1)
      .split(' L')
      .map((p) => p.split(',').map(Number));
    expect(pts).toHaveLength(30);
    for (const [x, y] of pts) {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThanOrEqual(100);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(y).toBeLessThanOrEqual(20);
    }
    expect(a.area.endsWith('L100,20 L0,20 Z')).toBe(true);
  });

  it('the first gate a fault reaches refuses; earlier gates pass, later ones are not reached', () => {
    expect(evaluateGates(7, [])).toEqual({ states: Array(7).fill('pass'), refusedAt: null });
    const r = evaluateGates(7, [6, 1, 4]);
    expect(r.refusedAt).toBe(1);
    expect(r.states).toEqual(['pass', 'fail', 'skip', 'skip', 'skip', 'skip', 'skip']);
    expect(evaluateGates(7, [9, -1]).refusedAt).toBeNull();
  });

  it('every simulated fault lands on a real gate and says why', () => {
    for (const f of FAULTS) {
      expect(GATES[f.gate]).toBeDefined();
      expect(f.refusal.length).toBeGreaterThan(20);
    }
    expect(GATES[FAULTS.find((f) => f.id === 'kill')!.gate].name).toBe('Kill switch');
    expect(GATES[FAULTS.find((f) => f.id === 'news')!.gate].name).toBe('News blackout');
  });

  it('the trace fits its 3 s axis and children sit inside their parent', () => {
    for (const s of TRACE) {
      expect(s.start).toBeGreaterThanOrEqual(0);
      expect(s.start + s.dur).toBeLessThanOrEqual(3000);
    }
    const parent = TRACE.find((s) => s.name === 'Engine checks')!;
    for (const c of TRACE.filter((s) => s.child)) {
      expect(c.start).toBeGreaterThanOrEqual(parent.start);
      expect(c.start + c.dur).toBeLessThanOrEqual(parent.start + parent.dur);
    }
    const broker = TRACE.find((s) => s.where === 'Your broker')!;
    expect(broker.start + broker.dur).toBeLessThan(3000);
  });

  it('heat intensities stay in [0, 1] and map to colours from cold to hot', () => {
    const cells = heatmapGrid(4041, 40, 22);
    expect(cells).toHaveLength(880);
    expect(Math.min(...cells)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...cells)).toBeLessThanOrEqual(1);
    expect(heatColor(0)).toBe('rgb(12,18,40)');
    expect(heatColor(1)).toBe('rgb(255,214,120)');
    expect(heatColor(-3)).toBe(heatColor(0));
  });

  it('footprint bars box their busiest level and colour lopsided ones', () => {
    const bars = footprintBars(2207, 8, 13);
    expect(bars).toHaveLength(8);
    for (const b of bars) {
      expect(b.levels).toHaveLength(13);
      const total = (i: number) => b.levels[i].bid + b.levels[i].ask;
      for (let i = 0; i < 13; i++) expect(total(b.poc)).toBeGreaterThanOrEqual(total(i));
    }
    expect(imbalance({ bid: 10, ask: 30 })).toBe('buy');
    expect(imbalance({ bid: 30, ask: 10 })).toBe('sell');
    expect(imbalance({ bid: 20, ask: 25 })).toBeNull();
  });

  it('the value area holds at least 70% of the profile around its point of control', () => {
    const vp = volumeProfile(907, 30);
    expect(vp.bins[vp.poc]).toBe(1);
    expect(vp.vaLo).toBeLessThanOrEqual(vp.poc);
    expect(vp.vaHi).toBeGreaterThanOrEqual(vp.poc);
    const total = vp.bins.reduce((s, v) => s + v, 0);
    const inside = vp.bins.slice(vp.vaLo, vp.vaHi + 1).reduce((s, v) => s + v, 0);
    expect(inside / total).toBeGreaterThanOrEqual(0.7);
  });

  it('delta rises on up bars and falls on down bars; scaleY puts the largest value on top', () => {
    const up = { o: 1, h: 1.2, l: 0.9, c: 1.1 };
    const dn = { o: 1.1, h: 1.2, l: 0.9, c: 1 };
    const d = cvdSeries([up, up, dn]);
    expect(d[1]).toBeGreaterThan(d[0]);
    expect(d[2]).toBeLessThan(d[1]);
    const ys = scaleY([1, 3, 2], 100, 10);
    expect(ys[1]).toBe(10);
    expect(ys[0]).toBe(90);
    expect(scaleY([], 10)).toEqual([]);
  });
});
