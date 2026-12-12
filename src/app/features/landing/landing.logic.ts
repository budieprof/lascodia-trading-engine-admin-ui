/**
 * Pure helpers for the public landing page (`/`, `/welcome`). The hero shows an illustrated console fed by a
 * seeded random walk — decoration, never market data — so everything here is deterministic and testable.
 */

import type { PlanOffer } from '@features/billing/billing.types';
import { isPaid, limitPoints, planPrice } from '@features/billing/plan-price';
import type { Plan } from './landing.content';

export interface Candle {
  o: number;
  h: number;
  l: number;
  c: number;
}

export interface LadderLevel {
  price: number;
  size: number;
  side: 'ask' | 'bid';
}

/** mulberry32: small, fast, seedable. Returns floats in [0, 1). */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * One new bar opening at `open`; a gentle upward drift keeps the illustration optimistic but not cartoonish.
 * With an `anchor` the drift also pulls back toward it, so a tab left open for hours stays near a believable
 * price instead of walking EURUSD to 2.1 (+97%, seen 2026-10-31).
 */
export function nextCandle(
  open: number,
  rnd: () => number,
  step = 0.0004,
  anchor?: number,
): Candle {
  const drift = step * 0.12 + (anchor === undefined ? 0 : (anchor - open) * 0.04);
  const c = open + (rnd() - 0.47) * step * 2 + drift;
  const h = Math.max(open, c) + rnd() * step * 0.8;
  const l = Math.min(open, c) - rnd() * step * 0.8;
  return { o: open, h, l, c };
}

/** The forming bar moves: the close wanders and the range widens to contain it. */
export function tickCandle(bar: Candle, rnd: () => number, step = 0.0004): Candle {
  const c = bar.c + (rnd() - 0.5) * step * 0.5;
  return { o: bar.o, c, h: Math.max(bar.h, c), l: Math.min(bar.l, c) };
}

export function seedCandles(count: number, start: number, rnd: () => number): Candle[] {
  const out: Candle[] = [];
  let open = start;
  for (let i = 0; i < count; i++) {
    const bar = nextCandle(open, rnd);
    out.push(bar);
    open = bar.c;
  }
  return out;
}

export function ema(values: readonly number[], period: number): number[] {
  if (!values.length) return [];
  const k = 2 / (period + 1);
  const out = [values[0]];
  for (let i = 1; i < values.length; i++) out.push(values[i] * k + out[i - 1] * (1 - k));
  return out;
}

export interface ChartGeometry {
  bodies: { x: number; y: number; w: number; h: number; up: boolean }[];
  wicks: { x: number; y1: number; y2: number; up: boolean }[];
  emaPath: string;
  areaPath: string;
  /** Vertical position of the last close, 0..1 from the top — places the HTML price tag. */
  lastY: number;
}

/** Lays candles out in a `width` × `height` box with `pad` px of headroom above and below. */
export function chartGeometry(
  candles: readonly Candle[],
  width: number,
  height: number,
  pad = 16,
): ChartGeometry {
  if (!candles.length) return { bodies: [], wicks: [], emaPath: '', areaPath: '', lastY: 0.5 };
  let lo = Infinity;
  let hi = -Infinity;
  for (const c of candles) {
    lo = Math.min(lo, c.l);
    hi = Math.max(hi, c.h);
  }
  const span = hi - lo || 1;
  const y = (p: number) => pad + (1 - (p - lo) / span) * (height - pad * 2);
  const slot = width / candles.length;
  const bodyW = Math.max(1, slot * 0.62);

  const bodies: ChartGeometry['bodies'] = [];
  const wicks: ChartGeometry['wicks'] = [];
  candles.forEach((c, i) => {
    const cx = i * slot + slot / 2;
    const up = c.c >= c.o;
    const top = y(Math.max(c.o, c.c));
    const bottom = y(Math.min(c.o, c.c));
    bodies.push({ x: cx - bodyW / 2, y: top, w: bodyW, h: Math.max(1, bottom - top), up });
    wicks.push({ x: cx, y1: y(c.h), y2: y(c.l), up });
  });

  const line = ema(
    candles.map((c) => c.c),
    9,
  ).map((v, i) => `${(i * slot + slot / 2).toFixed(1)},${y(v).toFixed(1)}`);
  const emaPath = `M${line.join(' L')}`;
  const firstX = (slot / 2).toFixed(1);
  const lastX = ((candles.length - 1) * slot + slot / 2).toFixed(1);
  const areaPath = `${emaPath} L${lastX},${height} L${firstX},${height} Z`;

  return { bodies, wicks, emaPath, areaPath, lastY: y(candles[candles.length - 1].c) / height };
}

/** Ten-level book around `mid`: five asks above, five bids below, sizes from the walk. */
export function ladder(mid: number, rnd: () => number, levels = 5, tick = 0.00005): LadderLevel[] {
  const out: LadderLevel[] = [];
  for (let i = levels; i >= 1; i--)
    out.push({ price: mid + tick * i, size: Math.round(2 + rnd() * 38) / 2, side: 'ask' });
  for (let i = 1; i <= levels; i++)
    out.push({ price: mid - tick * (i - 1), size: Math.round(2 + rnd() * 38) / 2, side: 'bid' });
  return out;
}

/** The trip every order takes, in order. The hero's strip steps through these. */
export const ORDER_STAGES = [
  'Signal received',
  'Risk gates 7/7',
  'Sent to MT5',
  'Filled',
  'Reconciled',
] as const;

export function nextStage(stage: number): number {
  return (stage + 1) % (ORDER_STAGES.length + 1);
}

/** A short correlation id for the illustration, shaped like the engine's. */
export function illustrationCid(rnd: () => number): string {
  return Math.floor(rnd() * 0xffffff)
    .toString(16)
    .padStart(6, '0');
}

export type PrimaryCta = { label: string; route: string; kind: 'signup' | 'request' };

/**
 * What the main button offers. It always leads to `/signup`: while the engine answers `GET onboarding/signup` with
 * `available` that page creates an organisation ("Start free"); otherwise it is a request-access form, because
 * organisations are then created by invitation ("Get started"). Sign-in is always a separate link.
 */
export function primaryCta(signup: { available: boolean } | null | undefined): PrimaryCta {
  if (signup?.available) return { label: 'Start free', route: '/signup', kind: 'signup' };
  return { label: 'Get started', route: '/signup', kind: 'request' };
}

/** Cards whose copy never takes an engine price: the Trial is always "Free", Enterprise always "Talk to us". */
const FIXED_PLAN_SLUGS = new Set(['trial', 'enterprise']);

/**
 * The plan cards with the engine's real prices (`GET billing/plans/public`). With no paid offer — the call failed,
 * self-serve billing is off, or only the free default plan exists — the static cards come back untouched, so the
 * page never shows a price the engine did not send. A paid offer fills the card with its slug; a paid offer with
 * no card gets one of its own (its limits as the points), placed before Enterprise. Paid cards lead to sign-up.
 */
export function mergePlanOffers(
  plans: readonly Plan[],
  offers: readonly PlanOffer[] | null | undefined,
): readonly Plan[] {
  const paid = (offers ?? []).filter(
    (o): o is PlanOffer => !!o && typeof o.slug === 'string' && !!o.name && isPaid(o),
  );
  if (paid.length === 0) return plans;

  const bySlug = new Map(paid.map((o) => [o.slug.toLowerCase(), o]));
  const merged: Plan[] = plans.map((p) => {
    const o = FIXED_PLAN_SLUGS.has(p.slug) ? undefined : bySlug.get(p.slug);
    return o ? { ...p, name: o.name, ...offerPriceParts(o), cta: 'upgrade' } : p;
  });

  const shown = new Set(plans.map((p) => p.slug));
  const extra: Plan[] = paid
    .filter((o) => !shown.has(o.slug.toLowerCase()))
    .map((o) => ({
      slug: o.slug,
      name: o.name,
      ...offerPriceParts(o),
      blurb: o.description ?? '',
      points: limitPoints(o),
      cta: 'upgrade',
    }));
  if (extra.length === 0) return merged;

  const enterprise = merged.findIndex((p) => p.slug === 'enterprise');
  const at = enterprise === -1 ? merged.length : enterprise;
  return [...merged.slice(0, at), ...extra, ...merged.slice(at)];
}

/** "$49" over "per month" — the card's big price and its small note. */
function offerPriceParts(o: PlanOffer): { price: string; priceNote: string } {
  const priceNote = o.interval === 'month' ? 'per month' : o.interval === 'year' ? 'per year' : '';
  return { price: planPrice(o.priceAmount, o.currency, null), priceNote };
}

/**
 * One frame of a count-up: the first whole number in `target` scaled by eased progress `t` (0..1), the rest of
 * the text untouched — "< 3 s" at t=0 is "< 0 s", at t=1 exactly "< 3 s".
 */
export function countUpFrame(target: string, t: number): string {
  const m = /\d+/.exec(target);
  if (!m) return target;
  const clamped = Math.max(0, Math.min(1, t));
  const eased = 1 - Math.pow(1 - clamped, 3);
  const n = Math.round(Number(m[0]) * eased);
  return target.slice(0, m.index) + n + target.slice(m.index + m[0].length);
}

export function formatPrice(p: number): string {
  return p.toFixed(5);
}

/** A seeded sparkline: `n` points of a gentle walk in a `w` × `h` box, as an SVG path. `up`: it ends above its start. */
export function sparkline(
  seed: number,
  n = 20,
  w = 64,
  h = 20,
): { path: string; area: string; up: boolean } {
  const rnd = seededRandom(seed);
  const vals: number[] = [];
  let v = 0;
  for (let i = 0; i < n; i++) vals.push((v += rnd() - 0.48));
  const lo = Math.min(...vals);
  const span = Math.max(...vals) - lo || 1;
  const step = w / Math.max(1, n - 1);
  const pts = vals.map(
    (x, i) => `${(i * step).toFixed(1)},${(h - 1 - ((x - lo) / span) * (h - 2)).toFixed(1)}`,
  );
  const path = `M${pts.join(' L')}`;
  return { path, area: `${path} L${w},${h} L0,${h} Z`, up: vals[n - 1] >= vals[0] };
}

export type GateState = 'pass' | 'fail' | 'skip';

/**
 * The safety simulator. Gates are checked in order and the first one an active fault reaches refuses the order:
 * every gate before it passed, every gate after it is never reached. No faults: all pass.
 */
export function evaluateGates(
  count: number,
  faultGates: readonly number[],
): { states: GateState[]; refusedAt: number | null } {
  const hits = faultGates.filter((g) => g >= 0 && g < count);
  const refusedAt = hits.length ? Math.min(...hits) : null;
  const states: GateState[] = [];
  for (let i = 0; i < count; i++)
    states.push(refusedAt === null || i < refusedAt ? 'pass' : i === refusedAt ? 'fail' : 'skip');
  return { states, refusedAt };
}

/**
 * Liquidity heat for the order-flow showcase: `cols` × `rows` intensities in [0, 1], row-major from the top. A few
 * bands of resting size drift slowly, and one wall is pulled part-way across — the story a heatmap tells.
 */
export function heatmapGrid(seed: number, cols: number, rows: number): number[] {
  const rnd = seededRandom(seed);
  const bands = [0.18, 0.42, 0.63, 0.86].map((b) => ({
    at: b * rows,
    width: 0.6 + rnd() * 1.2,
    weight: 0.45 + rnd() * 0.5,
    drift: (rnd() - 0.5) * 2.4,
  }));
  const pulledAt = Math.floor(cols * 0.62);
  const out: number[] = [];
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      let v = rnd() * 0.12;
      bands.forEach((b, i) => {
        const centre = b.at + (b.drift * c) / cols;
        const pulled = i === 1 && c > pulledAt ? 0.15 : 1;
        v += b.weight * pulled * Math.exp(-((r - centre) ** 2) / (2 * b.width ** 2));
      });
      out.push(Math.min(1, v));
    }
  return out;
}

/** Cold → hot: deep blue through violet to amber, for heat intensities in [0, 1]. */
export function heatColor(v: number): string {
  // A gamma above 1 keeps the quiet book dark, so the bands of resting size stand out.
  const t = Math.pow(Math.max(0, Math.min(1, v)), 1.7);
  const stops: [number, number, number][] = [
    [12, 18, 40],
    [40, 72, 200],
    [123, 92, 255],
    [255, 140, 60],
    [255, 214, 120],
  ];
  const x = t * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(x));
  const f = x - i;
  const [a, b] = [stops[i], stops[i + 1]];
  const mix = (k: number) => Math.round(a[k] + (b[k] - a[k]) * f);
  return `rgb(${mix(0)},${mix(1)},${mix(2)})`;
}

export interface FootprintLevel {
  bid: number;
  ask: number;
}

export interface FootprintBar {
  /** Top level first. */
  levels: FootprintLevel[];
  /** Index of the busiest level (the bar's point of control). */
  poc: number;
  up: boolean;
}

/** Footprint candles: per level the size sold into the bid and bought from the ask, busiest near the middle. */
export function footprintBars(seed: number, bars: number, levels: number): FootprintBar[] {
  const rnd = seededRandom(seed);
  const out: FootprintBar[] = [];
  for (let b = 0; b < bars; b++) {
    const up = rnd() > 0.4;
    const mid = levels / 2 + (rnd() - 0.5) * 3;
    const rows: FootprintLevel[] = [];
    for (let l = 0; l < levels; l++) {
      const body = Math.exp(-((l - mid) ** 2) / (2 * (levels / 4) ** 2));
      const base = 4 + body * 90 * (0.6 + rnd() * 0.6);
      const skew = (up ? 1.25 : 0.8) * (0.7 + rnd() * 0.6);
      rows.push({ bid: Math.round(base), ask: Math.round(base * skew) });
    }
    let poc = 0;
    rows.forEach((r, i) => {
      if (r.bid + r.ask > rows[poc].bid + rows[poc].ask) poc = i;
    });
    out.push({ levels: rows, poc, up });
  }
  return out;
}

/** True when one side outweighs the other by `ratio` or more — the levels a footprint colours. */
export function imbalance(l: FootprintLevel, ratio = 2.2): 'buy' | 'sell' | null {
  if (l.ask >= l.bid * ratio) return 'buy';
  if (l.bid >= l.ask * ratio) return 'sell';
  return null;
}

/**
 * A session's volume profile over `rows` price bins (top first): normalised sizes, the point of control and the
 * value area — the bins around the POC, widened toward the bigger neighbour, until they hold 70% of the total.
 */
export function volumeProfile(
  seed: number,
  rows: number,
): { bins: number[]; poc: number; vaLo: number; vaHi: number } {
  const rnd = seededRandom(seed);
  const raw: number[] = [];
  for (let r = 0; r < rows; r++) {
    const a = Math.exp(-((r - rows * 0.58) ** 2) / (2 * (rows * 0.14) ** 2));
    const b = 0.55 * Math.exp(-((r - rows * 0.24) ** 2) / (2 * (rows * 0.08) ** 2));
    raw.push(0.06 + a + b + rnd() * 0.12);
  }
  const max = Math.max(...raw);
  const bins = raw.map((v) => v / max);
  const poc = bins.indexOf(1);
  const total = bins.reduce((s, v) => s + v, 0);
  let lo = poc;
  let hi = poc;
  let sum = bins[poc];
  while (sum < total * 0.7 && (lo > 0 || hi < rows - 1)) {
    const up = lo > 0 ? bins[lo - 1] : -1;
    const dn = hi < rows - 1 ? bins[hi + 1] : -1;
    if (up >= dn) sum += bins[--lo];
    else sum += bins[++hi];
  }
  return { bins, poc, vaLo: lo, vaHi: hi };
}

/** A running delta from candles: each bar adds its signed body, weighted by its range (the tick-rule picture). */
export function cvdSeries(candles: readonly Candle[]): number[] {
  let run = 0;
  return candles.map((c) => {
    const range = c.h - c.l || 1e-9;
    run += ((c.c - c.o) / range) * (range * 1e5);
    return run;
  });
}

/** Maps values onto a `height`-tall box with `pad` px headroom, top = largest. */
export function scaleY(values: readonly number[], height: number, pad = 8): number[] {
  if (!values.length) return [];
  const lo = Math.min(...values);
  const span = Math.max(...values) - lo || 1;
  return values.map((v) => pad + (1 - (v - lo) / span) * (height - pad * 2));
}
