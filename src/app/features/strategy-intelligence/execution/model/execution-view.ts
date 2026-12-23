/**
 * SX-5 view decisions for the research kit (docs/design/research-ui-kit.md), pure — specs drive them. Units (pips | R |
 * price) from the engine's own `pipSize` / `riskPerUnit` and per-component `*MeanPips` / `*MeanR`, never account
 * currency (SX-5 has no money figure); the one paper / live control; kit tones for classes, routes, outcomes and flags;
 * the materiality verdict reconciled with the bars it was judged against (and the engine floor); the stage timeline.
 * Nothing here invents a value: an unknown stays unknown, a unit the engine did not send falls back to price units and
 * says so.
 */
import { rkStatusOf } from '@shared/components/research-kit/rk-state-alias';
import {
  duration,
  num,
  utcStamp,
  verdictState,
  type RkState,
  type RkStatus,
  type RkTone,
} from '@shared/components/research-kit';
import type { PanelState } from '@features/research-studio/model/panel-state';

import type {
  DivergenceComponent,
  DivergencePersistence,
  ExecutionChain,
  ExecutionDivergence,
  ExecutionStatus,
  MaterialityBars,
} from '../types/execution.types';
import {
  CLASS_LABEL,
  STAGE_LABEL,
  barSourceText,
  divergenceDocument,
  pctText,
  stageRows,
} from './execution-logic';

// ── units ──

export type EiUnit = 'pips' | 'R' | 'price';
export const EI_UNITS: readonly EiUnit[] = ['pips', 'R', 'price'];
export const EI_UNITS_KEY = 'lascodia.smx.execution.units';

export function unitOf(v: string | null | undefined): EiUnit {
  return v === 'R' || v === 'price' ? v : 'pips';
}

/** The unit's words in a header ("pips", "R", "price units"). */
export function unitWord(u: EiUnit): string {
  return u === 'price' ? 'price units' : u;
}

/** The control's label for a unit. */
export function unitLabel(u: EiUnit): string {
  return u === 'pips' ? 'Pips' : u === 'R' ? 'R' : 'Price';
}

/** A value in a unit: `unit` is the one actually used — price when the requested one was not sent (`fellBack`). */
export interface InUnit {
  readonly value: number | null;
  readonly unit: EiUnit;
  readonly fellBack: boolean;
}

/**
 * A per-unit price amount (cost-positive) in the chosen unit, from the chain's own `pipSize` / `riskPerUnit`. Without
 * them the value stays in price units and `fellBack` says the requested unit was not sent.
 */
export function inUnit(
  v: number | null | undefined,
  unit: EiUnit,
  pipSize: number | null | undefined,
  riskPerUnit: number | null | undefined,
): InUnit {
  const value = v === null || v === undefined || !Number.isFinite(v) ? null : v;
  if (unit === 'price') return { value, unit, fellBack: false };
  const d = unit === 'pips' ? pipSize : riskPerUnit;
  if (!d || !Number.isFinite(d) || d <= 0) return { value, unit: 'price', fellBack: true };
  return { value: value === null ? null : value / d, unit, fellBack: false };
}

/** Pips with 2 decimals, R with 3, price units with the engine's own digits. Null reads `empty` ("unknown"). */
export function unitNumber(
  v: number | null | undefined,
  unit: EiUnit,
  opts: { signed?: boolean; empty?: string } = {},
): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return opts.empty ?? 'unknown';
  const abs = Math.abs(v);
  const body = unit === 'price' ? String(abs) : num(abs, unit === 'pips' ? 2 : 3);
  const sign = v < 0 ? '−' : opts.signed ? (v > 0 ? '+' : '±') : '';
  return `${sign}${body}`;
}

/** "1.70 pips", "0.085 R", "0.00017 price units". */
export function unitText(x: InUnit, opts: { signed?: boolean; empty?: string } = {}): string {
  if (x.value === null) return opts.empty ?? 'unknown';
  return `${unitNumber(x.value, x.unit, opts)} ${unitWord(x.unit)}`;
}

type Side = 'realised' | 'assumed' | 'excess';

/**
 * One analysis component's mean per comparable fill in the chosen unit: the engine sends realised / assumed in price
 * units, pips and R, and (UX gaps 2026-12-23) the analysis's own `pipSize`. In pips the excess is the engine's price-unit
 * excess ÷ that pip size (exact); without a pip size it is realised − assumed of the engine's pips (derived, said in the
 * header). A pips value the engine did not send is the price figure ÷ `pipSize` when it sent one; otherwise (and for a
 * missing R) the value falls back to price units.
 */
export function componentInUnit(
  c: DivergenceComponent,
  side: Side,
  unit: EiUnit,
  pipSize: number | null = null,
): InUnit {
  const price =
    side === 'realised' ? c.realisedMean : side === 'assumed' ? c.assumedMean : c.excessMean;
  if (unit === 'price') return { value: price ?? null, unit, fellBack: false };
  const pip =
    unit === 'pips' && pipSize && Number.isFinite(pipSize) && pipSize > 0 ? pipSize : null;
  if (pip !== null && side === 'excess' && price !== null && price !== undefined)
    return { value: price / pip, unit, fellBack: false };
  const r = unit === 'pips' ? c.realisedMeanPips : c.realisedMeanR;
  const a = unit === 'pips' ? c.assumedMeanPips : c.assumedMeanR;
  const v =
    side === 'realised' ? r : side === 'assumed' ? a : r === null || a === null ? null : r - a;
  if (v === null || v === undefined) {
    if (pip !== null && price !== null && price !== undefined)
      return { value: price / pip, unit, fellBack: false };
    return { value: price ?? null, unit: 'price', fellBack: true };
  }
  return { value: v, unit, fellBack: false };
}

/**
 * Realised or assumed cost per comparable fill in the chosen unit: the price-unit total the engine sent, or — in pips / R
 * — the sum of the components' pips / R (every component must carry it; otherwise price units). In pips with the
 * analysis's `pipSize` the total is the engine's price total ÷ that pip size.
 */
export function perFillInUnit(
  components: readonly DivergenceComponent[],
  side: 'realised' | 'assumed',
  priceTotal: number | null | undefined,
  unit: EiUnit,
  pipSize: number | null = null,
): InUnit {
  const total = priceTotal ?? null;
  if (unit === 'price') return { value: total, unit: 'price', fellBack: false };
  if (unit === 'pips' && pipSize && Number.isFinite(pipSize) && pipSize > 0)
    return { value: total === null ? null : total / pipSize, unit, fellBack: false };
  if (!components.length) return { value: total, unit: 'price', fellBack: true };
  const parts = components.map((c) => componentInUnit(c, side, unit));
  if (parts.some((p) => p.fellBack || p.value === null))
    return { value: total, unit: 'price', fellBack: true };
  return { value: parts.reduce((s, p) => s + (p.value ?? 0), 0), unit, fellBack: false };
}

/** A stored divergence's realised / assumed per fill in the chosen unit (its `components` document and `pipSize`). */
export function divergencePerFill(
  d: ExecutionDivergence,
  side: 'realised' | 'assumed',
  unit: EiUnit,
): InUnit {
  return perFillInUnit(
    divergenceDocument(d).components,
    side,
    side === 'realised' ? d.realisedCostPerFill : d.assumedCostPerFill,
    unit,
    d.pipSize ?? null,
  );
}

/** The engine's `persistence` as the page states it. */
export interface PersistenceWords {
  decided: string;
  detail: string;
  ratesNote: string | null;
}

/**
 * Which bar decided "persistent" (UX gaps 2026-12-23), in words, from the engine's `persistence` — never re-judged here.
 * Null in → null out (the row recorded no bars: the page says "not recorded" and shows the engine's flag as given).
 */
export function persistenceText(
  p: DivergencePersistence | null | undefined,
): PersistenceWords | null {
  if (!p) return null;
  const bar = (k: string) =>
    k === 'minFills'
      ? `comparable fills ${num(p.comparableFills)} ${p.fillsMet ? '≥' : '<'} ${num(p.minFills)}`
      : k === 'minSessions'
        ? `sessions ${num(p.sessions)} ${p.sessionsMet ? '≥' : '<'} ${num(p.minSessions)}`
        : k;
  const names = p.decidedBy.map((k) =>
    k === 'minFills' ? 'fills bar' : k === 'minSessions' ? 'sessions bar' : k,
  );
  const decided = p.persistent
    ? `Persistent: both bars held (${names.join(' and ')})`
    : names.length
      ? `Not persistent: decided by the ${names.join(' and the ')}`
      : 'Not persistent';
  return {
    decided,
    detail: p.decidedBy.map(bar).join(' · '),
    ratesNote: p.ratesOverride
      ? 'A rejection or partial-fill rate classified this analysis although it is not persistent (rates are judged on reached orders, not comparable fills).'
      : null,
  };
}

/** The fixed component order on every SX-5 chart and table: the engine's physics (smx.md), delay before spread. */
export const PHYSICS_ORDER = ['Delay', 'Spread', 'Slippage', 'Commission'] as const;
export type PhysicsComponent = (typeof PHYSICS_ORDER)[number];

/** Fixed categorical slots (kit `rkAssignSlots` order): Spread 1, Delay 2, Slippage 3, Commission 4 on every chart. */
export const COMPONENT_SLOT: Readonly<Record<string, number>> = {
  Spread: 0,
  Delay: 1,
  Slippage: 2,
  Commission: 3,
};

export function physicsSorted<T extends { component: string }>(rows: readonly T[]): T[] {
  const rank = (c: string) => {
    const i = (PHYSICS_ORDER as readonly string[]).indexOf(c);
    return i < 0 ? 99 : i;
  };
  return [...rows].sort((a, b) => rank(String(a.component)) - rank(String(b.component)));
}

// ── venue ──

export type EiVenue = 'paper' | 'live' | 'both';

export function venueOf(v: string | null | undefined, allowBoth = true): EiVenue {
  if (v === 'paper' || v === 'live') return v;
  return allowBoth ? 'both' : 'live';
}

/** The chains list's `venue=` (omitted for both). */
export function venueParam(v: EiVenue): 'paper' | 'live' | null {
  return v === 'both' ? null : v;
}

/** A venue from a record's `isPaperAccount`. */
export function venueOfPaper(isPaper: boolean | null | undefined): EiVenue {
  return isPaper ? 'paper' : 'live';
}

export function venueWord(v: EiVenue): string {
  return v === 'paper' ? 'Paper' : v === 'live' ? 'Live' : 'Paper and live';
}

export function venueState(isPaper: boolean): RkState {
  return isPaper
    ? { tone: 'neutral', label: 'Paper', hint: 'Demo broker account' }
    : { tone: 'info', label: 'Live', hint: 'Live broker account' };
}

/** A client-side venue test of one row (every SX-5 list now takes the engine's `venue` filter; kept for row-level checks). */
export function matchesVenue(isPaper: boolean, v: EiVenue): boolean {
  return v === 'both' || (v === 'paper') === isPaper;
}

/** Query params for the chains list of one strategy / symbol / venue (venue carried on every cross-link). */
export function chainsLink(
  strategyId: number | null,
  symbol: string | null,
  venue: EiVenue,
  extra: Record<string, string | null> = {},
): Record<string, string | number | null> {
  return { strategyId, symbol, venue: venueParam(venue), ...extra };
}

/** Query params for the strategy decomposition (it reads `paper=true`, live otherwise). */
export function decompositionLink(
  strategyId: number,
  symbol: string,
  isPaper: boolean,
  extra: Record<string, string | null> = {},
): Record<string, string | number | boolean | null> {
  return { strategyId, symbol, paper: isPaper ? true : null, ...extra };
}

// ── kit tones ──

/** A divergence class as a kit state: insufficient evidence warn, economic change info (a finding), defects bad. */
export function classState(cls: string | null | undefined): RkState {
  const label = (cls && CLASS_LABEL[cls]) || (cls ? verdictState(cls).label : 'Not classified');
  switch (cls) {
    case 'WithinAssumption':
      return { tone: 'ok', label };
    case 'InsufficientEvidence':
      return { tone: 'warn', label, hint: 'Too few comparable fills or sessions to judge.' };
    case 'EconomicChange':
      return { tone: 'info', label, hint: 'A finding: trading got more (or less) expensive.' };
    case 'FeedDefect':
      return { tone: 'bad', label, hint: 'Broken input — not evidence against the strategy.' };
    case 'ExecutionDefect':
      return { tone: 'bad', label };
    default:
      return { tone: 'neutral', label };
  }
}

/** A route's state: Pending warn, Routed info, Stopped neutral. */
export function routeStateOf(state: string | null | undefined): RkState {
  switch (state) {
    case 'Pending':
      return { tone: 'warn', label: 'Pending', hint: 'The RI question is not created yet.' };
    case 'Routed':
      return { tone: 'info', label: 'Routed', hint: 'An RI question and investigation exist.' };
    case 'Stopped':
      return {
        tone: 'neutral',
        label: 'Stopped',
        hint: 'Back within the assumption; RI-10 recorded the stop.',
      };
    default:
      return { tone: 'neutral', label: state || 'Unknown' };
  }
}

const OUTCOME_LABEL: Record<string, string> = {
  Filled: 'Filled',
  PartiallyFilled: 'Partially filled',
  Rejected: 'Rejected',
  Unfilled: 'Unfilled',
};

export function outcomeLabel(o: string): string {
  return OUTCOME_LABEL[o] ?? o;
}

/** An order outcome: filled ok, partially filled warn, rejected bad, unfilled neutral. */
export function outcomeState(o: string | null | undefined): RkState {
  const label = o ? outcomeLabel(o) : 'Unknown';
  switch (o) {
    case 'Filled':
      return { tone: 'ok', label };
    case 'PartiallyFilled':
      return { tone: 'warn', label };
    case 'Rejected':
      return { tone: 'bad', label, hint: 'The broker rejected the order: no actual fill.' };
    default:
      return { tone: 'neutral', label };
  }
}

/** A chain flag: `feed:*` (input quality) warn, `execution:*` info, anything else neutral — never red, never raw. */
export function flagState(flag: string): RkState & { key: string } {
  const [ns, ...rest] = flag.split(':');
  const body = rest.join(':') || ns;
  const words = body.replace(/[-_]/g, ' ');
  const label =
    (rest.length ? `${ns === 'feed' ? 'Feed' : ns === 'execution' ? 'Execution' : ns}: ` : '') +
    words;
  const tone: RkTone = ns === 'feed' ? 'warn' : ns === 'execution' ? 'info' : 'neutral';
  return { tone, label, key: flag };
}

/** The worst tone among flags (for a count chip). */
export function worstFlagTone(flags: readonly string[]): RkTone {
  if (flags.some((f) => f.startsWith('feed:'))) return 'warn';
  if (flags.some((f) => f.startsWith('execution:'))) return 'info';
  return 'neutral';
}

// ── materiality: the verdict reconciled with its bars ──

/**
 * The engine's stated floor below which an organisation can never set the persistence bars (status page copy, engine
 * `docs/claude/smx.md` SX-5): 30 comparable fills, 5 distinct sessions.
 */
export const ENGINE_FLOOR = { fills: 30, sessions: 5 } as const;

export interface VerdictCheck {
  readonly key: 'material' | 'persistent';
  readonly label: string;
  /** The engine's verdict (authoritative). */
  readonly engine: boolean;
  /** One sentence: which bar decided, or why the bars shown do not explain it. */
  readonly decided: string;
  /** The bars shown agree with the engine's verdict (null = bars not recorded). */
  readonly consistent: boolean | null;
}

/**
 * Reconciles the headline verdict with the evidence: material = excess over its bar; persistent = comparable fills AND
 * sessions at or over theirs. When the recorded bars do not explain the engine's verdict, say so and test the engine
 * floor — never assume a default, never override the engine.
 */
export function verdictChecks(
  x: {
    material: boolean;
    persistent: boolean;
    excessRatio: number | null;
    comparableFills: number;
    sessions: number;
    /** The engine's own "which bar decided persistent" (UX gaps 2026-12-23): when sent it is the persistent check. */
    persistence?: DivergencePersistence | null;
  },
  bars: MaterialityBars | null,
): VerdictCheck[] {
  const engineP = persistenceText(x.persistence);
  const persistentByEngine: VerdictCheck | null =
    engineP && x.persistence
      ? {
          key: 'persistent',
          label: 'Persistent',
          engine: x.persistent,
          consistent: x.persistence.persistent === x.persistent,
          decided: `${engineP.decided} — ${engineP.detail} (the engine's record).${engineP.ratesNote ? ' ' + engineP.ratesNote : ''}`,
        }
      : null;
  if (!bars) {
    const none =
      'Bars not recorded for this analysis: the engine’s verdict stands; nothing is assumed.';
    return [
      { key: 'material', label: 'Material', engine: x.material, decided: none, consistent: null },
      persistentByEngine ?? {
        key: 'persistent',
        label: 'Persistent',
        engine: x.persistent,
        decided: none,
        consistent: null,
      },
    ];
  }
  const src = (b: { source: string }) => barSourceText(b.source);
  // material
  const excessMet = x.excessRatio === null ? null : x.excessRatio > bars.excess.value;
  const material: VerdictCheck = {
    key: 'material',
    label: 'Material',
    engine: x.material,
    consistent: excessMet === null ? null : excessMet === x.material,
    decided:
      excessMet === null
        ? 'Excess unknown (no comparable assumption): the engine’s verdict stands.'
        : excessMet === x.material
          ? `Decided by the excess bar: ${pctText(x.excessRatio)} ${excessMet ? '>' : '≤'} ${pctText(bars.excess.value, 0)} (${src(bars.excess)}).`
          : `The excess bar (${pctText(bars.excess.value, 0)}, ${src(bars.excess)}) does not explain the engine’s verdict: ${pctText(x.excessRatio)}.`,
  };
  if (persistentByEngine) return [material, persistentByEngine];
  // persistent — an older row without the engine's `persistence`: judged here against the recorded bars
  const fillsMet = x.comparableFills >= bars.fills.value;
  const sessionsMet = x.sessions >= bars.sessions.value;
  const byBars = fillsMet && sessionsMet;
  const floorMet = x.comparableFills >= ENGINE_FLOOR.fills && x.sessions >= ENGINE_FLOOR.sessions;
  let decided: string;
  if (byBars === x.persistent) {
    decided = x.persistent
      ? `Decided by the bars: ${x.comparableFills} fills ≥ ${bars.fills.value} (${src(bars.fills)}) and ${x.sessions} sessions ≥ ${bars.sessions.value} (${src(bars.sessions)}).`
      : `Decided by ${!fillsMet ? `the fills bar: ${x.comparableFills} < ${bars.fills.value} (${src(bars.fills)})` : `the sessions bar: ${x.sessions} < ${bars.sessions.value} (${src(bars.sessions)})`}.`;
  } else if (x.persistent && floorMet) {
    const missed = !fillsMet
      ? `${x.comparableFills} fills < ${bars.fills.value} (${src(bars.fills)})`
      : `${x.sessions} sessions < ${bars.sessions.value} (${src(bars.sessions)})`;
    decided = `Not explained by the recorded bars (${missed}); it matches only the engine floor (≥ ${ENGINE_FLOOR.fills} fills, ≥ ${ENGINE_FLOOR.sessions} sessions). The engine does not say which bar it applied.`;
  } else {
    decided =
      'The bars shown do not explain the engine’s verdict; the engine does not say which bar it applied.';
  }
  return [
    material,
    {
      key: 'persistent',
      label: 'Persistent',
      engine: x.persistent,
      consistent: byBars === x.persistent,
      decided,
    },
  ];
}

/** A meter's fill (0–100 %) for a value against a scale. */
export function meterPct(value: number | null, scaleMax: number): number {
  if (value === null || !Number.isFinite(value) || scaleMax <= 0) return 0;
  return Math.max(0, Math.min(100, (value / scaleMax) * 100));
}

// ── the stage timeline ──

export interface TimelinePoint {
  readonly stage: string;
  readonly label: string;
  readonly lane: string;
  /** ms since the decision (negative for the quote before it); null = unknown, never placed on the axis. */
  readonly ms: number | null;
  readonly atUtc: string | null;
}

/** The six stages on their clocks, as elapsed ms since the decision (from the engine's UTC instants). */
export function timelinePoints(c: ExecutionChain): TimelinePoint[] {
  const rows = stageRows(c);
  const t0s = rows.find((r) => r.stage === 'decision')?.atUtc ?? null;
  const t0 = t0s ? Date.parse(t0s) : NaN;
  return rows.map((r) => {
    const t = r.atUtc ? Date.parse(r.atUtc) : NaN;
    return {
      stage: r.stage,
      label: STAGE_LABEL[r.stage] ?? r.stage,
      lane: r.known ? (r.clock === 'not stated' ? 'Clock not stated' : r.clock) : 'Unknown',
      ms: Number.isFinite(t) && Number.isFinite(t0) ? t - t0 : null,
      atUtc: r.atUtc,
    };
  });
}

/** A delay as words: "1,000 ms", "2.40 s", "1.5 min"; null = unknown. */
export function msText(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return 'unknown';
  const sign = ms < 0 ? '−' : '';
  const a = Math.abs(ms);
  if (a >= 60_000) return `${sign}${num(a / 60_000, 1)} min`;
  if (a >= 1000) return `${sign}${num(a / 1000, 2)} s`;
  return `${sign}${num(a)} ms`;
}

// ── states ──

/**
 * A panel state as the kit's `rk-state` status: `-14` (missing OR withheld — the engine says the same) reads hidden
 * (dashed ⊘, no Retry); idle / ready render nothing.
 */
export function eiStatus(p: { status: string } | null | undefined): RkStatus | null {
  // Kit v4: the shared alias (same rule, one copy).
  return rkStatusOf(p);
}

/**
 * A quiet re-read that fails KEEPS the rows / record on screen: the previous ready state stays and `stale` carries the
 * engine's words for the "could not refresh" bar. A loud read (or a first paint) takes the new state as it is.
 */
export function keepOnQuietFailure<T>(
  prev: PanelState<T>,
  next: PanelState<T>,
  quiet: boolean,
): { state: PanelState<T>; stale: string | null } {
  if (quiet && prev.status === 'ready' && next.status !== 'ready' && next.status !== 'empty')
    return { state: prev, stale: next.message ?? 'The engine did not answer.' };
  return { state: next, stale: null };
}

/** Which switch turned the module off, in words (null = analysing). The worker alone does not switch it off. */
export function offSwitches(s: ExecutionStatus | null | undefined): string[] | null {
  if (!s) return null;
  const off: string[] = [];
  if (!s.platformEnabled) off.push('platform');
  if (!s.enabled) off.push('organisation');
  return off.length ? off : null;
}

/**
 * The capture backlog's age as the engine measured it (UX gaps 2026-12-23): the oldest pending capture's age at the engine's
 * read time (`outboxBacklogAgeSeconds` to `atUtc`) — never the console clock. Nothing pending → "nothing waiting"; an older
 * engine that sends no age → "age not sent".
 */
export function backlogAgeText(s: {
  outboxPending: number;
  outboxOldestPendingAtUtc?: string | null;
  outboxBacklogAgeSeconds?: number | null;
  atUtc?: string | null;
}): string {
  if (s.outboxBacklogAgeSeconds === undefined && s.outboxOldestPendingAtUtc === undefined)
    return '· age not sent';
  if (s.outboxBacklogAgeSeconds === null || s.outboxBacklogAgeSeconds === undefined)
    return s.outboxPending > 0 ? '· age not sent' : '· nothing waiting';
  const since = s.outboxOldestPendingAtUtc
    ? ` (oldest staged ${utcStamp(s.outboxOldestPendingAtUtc)})`
    : '';
  return `· oldest waiting ${duration(s.outboxBacklogAgeSeconds)}${since}`;
}
