import { loadErrorMessage } from '@core/api/load-error';
import type { OrderDto, ResponseData } from '@core/api/api.types';

import { exactStepDecimals, type InstrumentFacts } from '../datafeed/instrument-facts';
import type { ChartPosition, LiveQuote } from '../overlays/trade-layer';
import type {
  EaCommandStatus,
  OrderEntryMovePreview,
  PositionChangePreview,
} from './manual-trading.types';
import { PENDING_TIMEOUT_MS, type PendingChange } from './position-lines';

/**
 * P1-E / C20: explicit live order editing on the chart, behind the `chart-live-order-editing` switch (D5, D14; off by
 * default). With the switch off nothing here runs and the chart behaves as before.
 *
 * With it on, every drag of a position's stop or target, or of a working order's price, stop or target:
 * - snaps to the symbol's tick while it moves;
 * - is checked here against the symbol's specification (tick, digits, side of the market, side of the entry) before
 *   the confirm dialog offers it, and again right before it is sent;
 * - shows the old and new values and the original and proposed risk;
 * - needs a fresh check: when the position or order, the account scope or the price changes after the engine's preview,
 *   or the preview is too old, the preview is stale and must be run again.
 * It then goes through the existing modify endpoints only (`position/{id}/modify-sl-tp`, `order/{id}/modify`,
 * `order/{id}/move-entry`). Pure.
 */

export const LIVE_ORDER_EDITING_FLAG = 'chart-live-order-editing';

/** A preview older than this must be run again before the change is sent. */
export const PREVIEW_MAX_AGE_MS = 30_000;

/** A price move of more than this many ticks since the preview makes it stale. */
export const STALE_QUOTE_TICKS = 20;

/** What a drag edits. */
export type EditKind =
  'positionStop' | 'positionTarget' | 'orderStop' | 'orderTarget' | 'orderPrice';

/** The symbol's specification the checks use. */
export interface EditSpec {
  symbol: string;
  tickSize: number;
  /** Decimals a price is sent with: the quote's, or more when the tick needs them. */
  decimals: number;
}

/**
 * The specification edits are checked against, or the reason editing is off for the symbol: facts still resolving,
 * or only guessed from the bars (no broker or catalogue row), or a tick that is not a positive number.
 */
export function editSpec(facts: InstrumentFacts | null | undefined): EditSpec | string {
  if (!facts) return 'The symbol specification is not loaded yet, so a change cannot be checked.';
  if (facts.resolving)
    return `${facts.symbol} is still being resolved, so a change cannot be checked yet.`;
  if (facts.origin === 'guess')
    return `${facts.symbol} has no broker or catalogue specification (its tick is only guessed), so editing on the chart is off for it.`;
  const tick = facts.tickSize;
  if (!(tick > 0) || !Number.isFinite(tick))
    return `${facts.symbol} has no valid tick size, so a change cannot be checked.`;
  return {
    symbol: facts.symbol,
    tickSize: tick,
    decimals: Math.max(0, Math.min(12, Math.max(facts.precision, exactStepDecimals(tick)))),
  };
}

/** `price` on the nearest tick, at the spec's decimals. */
export function snapToTick(price: number, spec: EditSpec): number {
  const ticks = Math.round(price / spec.tickSize);
  return Number((ticks * spec.tickSize).toFixed(spec.decimals));
}

/** An entry move's levels on the symbol's tick, so the prices sent are exactly the prices checked. */
export function snapEntryLevels(
  levels: { price: number; stopLoss: number | null; takeProfit: number | null },
  spec: EditSpec,
): { price: number; stopLoss: number | null; takeProfit: number | null } {
  const snap = (v: number | null) => (v == null ? null : snapToTick(v, spec));
  return {
    price: snapToTick(levels.price, spec),
    stopLoss: snap(levels.stopLoss),
    takeProfit: snap(levels.takeProfit),
  };
}

/** `price` is a whole number of ticks (within float noise). */
export function onTick(price: number, spec: EditSpec): boolean {
  return Math.abs(snapToTick(price, spec) - price) <= spec.tickSize * 1e-6;
}

const fmt = (v: number, spec: EditSpec) => v.toFixed(spec.decimals);

/** What one edit is checked against. */
export interface EditCheck {
  kind: EditKind;
  /** A long position or a buy order. */
  long: boolean;
  from: number;
  to: number;
  quote: LiveQuote | null;
  /** A working order's entry (its stop and target are checked against it). */
  orderEntry?: number;
  /** A working order's execution type (Limit, Stop, StopLimit): which side of the market its entry may be on. */
  executionType?: string;
  /** The stop and target an entry move sends with it. */
  levels?: { stopLoss: number | null; takeProfit: number | null };
  /** M1: the time now (ms). Given, a quote older than {@link QUOTE_MAX_AGE_MS} (or with no time) does not count. */
  now?: number;
}

/** M1: a quote older than this cannot decide the side of the market. */
export const QUOTE_MAX_AGE_MS = 5_000;
/** A quote time further ahead of now than this counts as no time. */
export const QUOTE_FUTURE_MS = 2_000;

/** How old a quote is in ms, on this browser's clock; null when it carries no usable time. */
export function quoteAgeMs(quote: LiveQuote, now: number): number | null {
  const at = quote.at;
  return at == null || !Number.isFinite(at) || at - now > QUOTE_FUTURE_MS
    ? null
    : Math.max(0, now - at);
}

/** The quote has no usable time because it is ahead of our clock. */
export function quoteIsAhead(quote: LiveQuote, now: number): boolean {
  return quote.ahead === true || (quote.at != null && quote.at - now > QUOTE_FUTURE_MS);
}

/** Why a quote cannot decide the side of the market (older than {@link QUOTE_MAX_AGE_MS}, or no time), or null. */
export function oldQuoteProblem(quote: LiveQuote, now: number): string | null {
  const age = quoteAgeMs(quote, now);
  if (age === null && quoteIsAhead(quote, now))
    return 'The live quote’s time is ahead of our clock, so its age is not known and the side of the market cannot be checked.';
  if (age === null)
    return 'The live quote carries no usable time, so the side of the market cannot be checked.';
  return age > QUOTE_MAX_AGE_MS
    ? `The live quote is ${Math.round(age / 1000)} s old (over ${QUOTE_MAX_AGE_MS / 1000} s), so the side of the market cannot be checked.`
    : null;
}

/** Over this an open P&L says that its price is old. */
export const PNL_PRICE_MAX_AGE_MS = 10_000;

/** What an open P&L says about the price it is read at, or null while that price is recent (or there is none). */
export function pnlPriceNote(quote: LiveQuote | null, now: number): string | null {
  if (!quote) return null;
  const age = quoteAgeMs(quote, now);
  if (age === null)
    return quoteIsAhead(quote, now) ? 'price time ahead of our clock' : 'price time unknown';
  return age > PNL_PRICE_MAX_AGE_MS ? `price over ${PNL_PRICE_MAX_AGE_MS / 1000} s old` : null;
}

/**
 * Every reason the edit cannot be offered, in the operator's words; empty when it passes. The engine checks again
 * (the ATR stop guard, the EA, the account); these are the checks the chart can make itself.
 */
export function editProblems(check: EditCheck, specOrProblem: EditSpec | string): string[] {
  if (typeof specOrProblem === 'string') return [specOrProblem];
  const spec = specOrProblem;
  const { kind, long, from, to } = check;
  const out: string[] = [];
  if (!Number.isFinite(to) || to <= 0) return ['The new price is not a valid price.'];
  if (!onTick(to, spec))
    out.push(
      `${fmt(to, spec)} is not on ${spec.symbol}'s price step of ${spec.tickSize} (the broker may require a coarser tick): the nearest price on the step is ${fmt(snapToTick(to, spec), spec)}.`,
    );
  if (Math.abs(to - from) < spec.tickSize / 2)
    out.push('The new price is the same as the old one.');

  const tick = spec.tickSize;
  const raw = check.quote;
  const old = raw && check.now !== undefined ? oldQuoteProblem(raw, check.now) : null;
  const q = old ? null : raw;
  const noQuote = old ?? 'There is no live quote, so the side of the market cannot be checked.';
  const bid = q && Number.isFinite(q.bid) && q.bid > 0 ? q.bid : null;
  // M2: never the bid in place of an unknown ask.
  const ask = q && q.ask != null && Number.isFinite(q.ask) && q.ask > 0 ? q.ask : null;
  const noAsk = 'The ask is not known, so the side of the market cannot be checked.';
  const side = long ? 'long' : 'short';

  if (kind === 'positionStop' || kind === 'positionTarget') {
    // The price that would close the position now: the bid for a long, the ask for a short.
    const trigger = long ? bid : ask;
    if (trigger === null) {
      out.push(!long && bid !== null ? noAsk : noQuote);
      return out;
    }
    const stop = kind === 'positionStop';
    // At least one tick on the safe side: on or past the trigger it would close at once.
    const belowNeeded = stop === long;
    if (belowNeeded ? to > trigger - tick + tick * 1e-6 : to < trigger + tick - tick * 1e-6)
      out.push(
        `A ${side}'s ${stop ? 'stop' : 'target'} must stay ${belowNeeded ? 'below' : 'above'} the ${long ? 'bid' : 'ask'} ${fmt(trigger, spec)}: there it would close at once.`,
      );
    return out;
  }

  if (kind === 'orderStop' || kind === 'orderTarget') {
    const entry = check.orderEntry;
    if (entry == null || !Number.isFinite(entry)) {
      out.push('The order has no entry price to check the level against.');
      return out;
    }
    const stop = kind === 'orderStop';
    const belowNeeded = stop === long;
    if (belowNeeded ? to > entry - tick + tick * 1e-6 : to < entry + tick - tick * 1e-6)
      out.push(
        `A ${long ? 'buy' : 'sell'} order's ${stop ? 'stop' : 'target'} must stay ${belowNeeded ? 'below' : 'above'} its entry ${fmt(entry, spec)}.`,
      );
    return out;
  }

  // orderPrice: the entry must stay on its side of the market for its type, and its stop and target on theirs.
  const type = String(check.executionType ?? '');
  const market = long ? ask : bid;
  if (market === null) {
    out.push(long && bid !== null ? noAsk : noQuote);
  } else if (type === 'Limit') {
    if (long ? to >= market : to <= market) out.push(limitSideText(long, fmt(market, spec)));
  } else if (type === 'Stop' || type === 'StopLimit') {
    if (long ? to <= market : to >= market)
      out.push(
        long
          ? `A buy stop must stay above the ask ${fmt(market, spec)}: there it would trigger at once.`
          : `A sell stop must stay below the bid ${fmt(market, spec)}: there it would trigger at once.`,
      );
  } else {
    out.push(`An order of type "${type || 'unknown'}" cannot have its entry moved from the chart.`);
  }
  const lv = check.levels;
  if (lv) {
    for (const [level, stop] of [
      [lv.stopLoss, true],
      [lv.takeProfit, false],
    ] as const) {
      if (level == null) continue;
      if (!onTick(level, spec))
        out.push(
          `The moved ${stop ? 'stop' : 'target'} ${fmt(level, spec)} is not on the symbol's price step (the broker may require a coarser tick).`,
        );
      const belowNeeded = stop === long;
      if (belowNeeded ? level >= to : level <= to)
        out.push(
          `The ${stop ? 'stop' : 'target'} ${fmt(level, spec)} would be on the wrong side of the new entry ${fmt(to, spec)}.`,
        );
    }
  }
  return out;
}

/** Why a limit order's entry cannot go where it was dragged. */
export function limitSideText(long: boolean, market: string): string {
  return long
    ? `A buy limit must stay below the ask ${market}: there it would fill at once.`
    : `A sell limit must stay above the bid ${market}: there it would fill at once.`;
}

// ── Staleness ────────────────────────────────────────────────────────────────

/** What a check was made against: compared with the state now to tell whether it still holds. */
export interface EditBasis {
  /** The position's or order's levels, size, status and account, as a key. */
  target: string | null;
  /** The account scope. */
  scope: string;
  /** The price the check was made at (the trigger for a position, the fill side for an order). */
  price: number | null;
  /** When the check was made (ms). */
  at: number;
}

export function positionKey(p: ChartPosition | undefined): string | null {
  return p
    ? [p.id, p.tradingAccountId, p.openLots, p.stopLoss ?? null, p.takeProfit ?? null].join('|')
    : null;
}

/** What identifies a working order's state: the chart's order row, or the ladder's (which has no broker ticket). */
export type OrderKeyFields = Pick<OrderDto, 'id' | 'quantity' | 'price'> & {
  tradingAccountId?: number | null;
  status: unknown;
  stopLoss?: number | null;
  takeProfit?: number | null;
  brokerOrderId?: string | null;
};

export function orderKey(o: OrderKeyFields | undefined): string | null {
  return o
    ? [
        o.id,
        o.tradingAccountId,
        o.status,
        o.quantity,
        o.price,
        o.stopLoss ?? null,
        o.takeProfit ?? null,
        o.brokerOrderId ?? null,
      ].join('|')
    : null;
}

export function scopeKey(ids: ReadonlyArray<number>): string {
  return [...ids].sort((a, b) => a - b).join(',');
}

/** The price an edit's preview depends on: the trigger for a position, the fill side for an order. */
export function basisPrice(kind: EditKind, long: boolean, quote: LiveQuote | null): number | null {
  if (!quote || !(quote.bid > 0)) return null;
  const ask = quote.ask != null && quote.ask > 0 ? quote.ask : null;
  const position = kind === 'positionStop' || kind === 'positionTarget';
  return position ? (long ? quote.bid : ask) : long ? ask : quote.bid;
}

/** Why the check no longer describes the change (it must be run again), or null while it still holds. */
export function staleReason(
  basis: EditBasis,
  now: EditBasis,
  spec: EditSpec | string,
  what: 'position' | 'order',
): string | null {
  if (now.target === null) return `The ${what} is no longer open or working.`;
  if (basis.target !== now.target)
    return `The ${what} changed since the check (its levels, size, status or account).`;
  if (basis.scope !== now.scope) return 'The account scope changed since the check.';
  if (now.at - basis.at > PREVIEW_MAX_AGE_MS)
    return `The check is more than ${PREVIEW_MAX_AGE_MS / 1000} s old.`;
  if (typeof spec !== 'string' && basis.price !== null && now.price !== null) {
    const ticks = Math.abs(now.price - basis.price) / spec.tickSize;
    if (ticks > STALE_QUOTE_TICKS + 1e-6)
      return `The price moved ${Math.round(ticks)} ticks since the check.`;
  }
  if (basis.price !== null && now.price === null) return 'The live quote was lost since the check.';
  return null;
}

// ── Original and proposed risk ───────────────────────────────────────────────

export interface RiskRow {
  label: string;
  /** Money at the old level; null = none or not known. */
  before: number | null;
  /** Money at the new level; null = none or not known. */
  after: number | null;
  currency: string;
  /** Estimated by the chart from the symbol's specification (not the engine's account-currency numbers). */
  estimate?: boolean;
}

/** P&L of the position closed at `level`, from the preview's pip value; null when not known. */
function positionPnlAt(p: PositionChangePreview, level: number | null): number | null {
  if (level == null || p.pipValuePerLot == null || !(p.pipSize > 0)) return null;
  const move = p.isLong ? level - p.entry : p.entry - level;
  return (move / p.pipSize) * p.pipValuePerLot * p.openLots;
}

/** A position's stop or target move: the result at the old and the new level, in the account's currency. */
export function positionRisk(
  p: PositionChangePreview,
  kind: 'stop' | 'target',
  from: number,
  to: number,
): RiskRow {
  if (kind === 'stop')
    return {
      label: 'If stopped',
      before: positionPnlAt(p, p.currentStop ?? from),
      after: p.pnlAtNewStop ?? positionPnlAt(p, to),
      currency: p.currency,
    };
  return {
    label: 'At the target',
    before: positionPnlAt(p, p.currentTarget ?? from),
    after: p.pnlAtNewTarget ?? positionPnlAt(p, to),
    currency: p.currency,
  };
}

/** A working order's entry move: the risk at the stop and the reward at the target, before and after. */
export function entryMoveRisk(e: OrderEntryMovePreview): RiskRow[] {
  const money = (a: number | null, b: number | null) =>
    a == null || b == null || e.pipValuePerLot == null || !(e.pipSize > 0)
      ? null
      : (Math.abs(a - b) / e.pipSize) * e.pipValuePerLot * e.lots;
  return [
    {
      label: 'If stopped',
      before: neg(money(e.currentPrice, e.currentStop)),
      after: neg(e.riskAtStop ?? money(e.newPrice, e.newStop)),
      currency: e.currency,
    },
    {
      label: 'At the target',
      before: money(e.currentPrice, e.currentTarget),
      after: e.rewardAtTarget ?? money(e.newPrice, e.newTarget),
      currency: e.currency,
    },
  ];
}

const neg = (v: number | null) => (v == null ? null : -Math.abs(v));

/**
 * A working order's stop or target move (no engine preview exists for it): the money at the old and new level from
 * the entry, estimated from the symbol's specification in its P&L currency; null when the money facts are unknown.
 */
export function orderLevelRisk(
  o: Pick<OrderDto, 'price' | 'quantity' | 'orderType'>,
  kind: 'orderStop' | 'orderTarget',
  from: number,
  to: number,
  facts: InstrumentFacts | null | undefined,
): RiskRow | null {
  const vpp = facts?.valuePerPrice;
  if (vpp == null || facts?.inverse || !(o.quantity > 0)) return null;
  const long = String(o.orderType) === 'Buy';
  const at = (level: number) => (long ? level - o.price : o.price - level) * o.quantity * vpp;
  return {
    label: kind === 'orderStop' ? 'If stopped' : 'At the target',
    before: at(from),
    after: at(to),
    currency: facts?.pnlCurrency ?? '',
    estimate: true,
  };
}

// ── Acknowledgement ──────────────────────────────────────────────────────────

/** Where a sent change stands, as the chart shows it until the operator dismisses it. */
export type EditState =
  | 'sending'
  | 'waiting'
  | 'unverified'
  | 'skipped'
  | 'savedEngine'
  | 'confirmed'
  | 'partial'
  | 'refused'
  | 'unknown'
  | 'timedOut';

export interface EditRecord {
  correlationId: string;
  /** "SL 1.09700 → 1.09750". */
  text: string;
  state: EditState;
  /** The engine's or broker's words, when it refused. */
  detail: string | null;
  at: number;
}

/** How long a confirmed change stays in the list. Every other final state stays until dismissed. */
export const CONFIRMED_VISIBLE_MS = 8_000;

export function editStateText(state: EditState): string {
  switch (state) {
    case 'sending':
      return 'Sending to the engine…';
    case 'waiting':
      return 'Accepted by the engine · waiting for the EA';
    case 'confirmed':
      return 'Confirmed by the EA';
    case 'savedEngine':
      return 'Saved in the engine (no broker order)';
    case 'skipped':
      return 'Skipped: a close is already pending';
    case 'unverified':
      return 'Accepted by the broker · it did not report the remaining volume; check the position';
    case 'partial':
      return "Partly done · the rest stays open; the chart shows the engine's record, which may differ from the broker";
    case 'refused':
      return "Refused · the chart shows the engine's record, which may differ from the broker; check the position";
    case 'unknown':
      return "Outcome unknown · the chart re-read the engine's record; check the position before trying again";
    case 'timedOut':
      return 'No answer from the EA in two minutes · still queued; check before changing it again';
  }
}

/** The records still shown at `now`: a confirmed one fades after a while, the others stay. */
export function visibleRecords<T extends EditRecord>(records: readonly T[], now: number): T[] {
  return records.filter((r) => r.state !== 'confirmed' || now - r.at < CONFIRMED_VISIBLE_MS);
}

// ── C21: partial exits ───────────────────────────────────────────────────────

/**
 * What the chart cannot do for C21 because no engine route exists, said where the operator would look for it. The
 * position has one take-profit (`position/{id}/modify-sl-tp` takes a single `takeProfit`).
 */
export const MULTIPLE_TARGETS_UNAVAILABLE =
  'More than one take-profit per position is not available: the engine has no route for target levels (modify-sl-tp takes one take-profit).';

/**
 * What the broker reported about a confirmed close, read from the EA's acknowledgement (`command-status` `result`). The
 * EA writes "close: position closed", "close: position reduced to 0.3000 lots", "close: broker confirmed (partial
 * fill)" or "close: broker confirmed". The engine's own position row is NOT evidence: `position/{id}/close` lowers its
 * OpenLots when the close is SENT, before the EA acts.
 */
export type CloseOutcome =
  /** The broker's remaining volume matches what was asked (null remaining = it reports the position closed). */
  | { kind: 'asAsked'; brokerRemaining: number }
  /** The broker closed less than asked (remaining null = it did not say how much). */
  | { kind: 'partial'; brokerRemaining: number | null }
  /** The broker's report does not fit the request. */
  | { kind: 'unexpected'; detail: string }
  /** The EA confirmed without a volume: nothing broker-side to check it against. */
  | { kind: 'unreported' };

/**
 * Judges a close the EA confirmed from the broker data in its acknowledgement. `before` is the open quantity the
 * dialog showed (the engine's record before sending), `lots` what was asked, `step` the lot step (half of it is the
 * tolerance). A position the broker reports closed after a PARTIAL close is unexpected, never "closed".
 */
export function closeOutcomeFromAck(
  result: string | null | undefined,
  before: number,
  lots: number,
  step: number,
): CloseOutcome {
  const tol = Math.max(step / 2, 1e-9);
  const expected = Math.max(0, before - lots);
  const text = (result ?? '').toLowerCase();
  const reduced = /position reduced to ([0-9]+(?:\.[0-9]+)?) lots/.exec(text);
  if (reduced) {
    const remaining = Number(reduced[1]);
    if (Math.abs(remaining - expected) <= tol)
      return { kind: 'asAsked', brokerRemaining: remaining };
    if (remaining > expected + tol && remaining < before + tol)
      return { kind: 'partial', brokerRemaining: remaining };
    return {
      kind: 'unexpected',
      detail: `The broker reports ${remaining} lots open; ${expected} were expected after the close.`,
    };
  }
  if (text.includes('position closed')) {
    if (expected <= tol) return { kind: 'asAsked', brokerRemaining: 0 };
    return {
      kind: 'unexpected',
      detail: `The broker reports the position closed, but only ${lots} of ${before} lots were asked to close.`,
    };
  }
  if (text.includes('partial fill')) return { kind: 'partial', brokerRemaining: null };
  return { kind: 'unreported' };
}

// ── H3: demo accounts only ───────────────────────────────────────────────────

/** The account an edit acts on, as the dialog names it. */
export interface EditAccount {
  id: number;
  name: string | null;
  /** The engine's account type (Demo, Real, …); null = not known yet. */
  type: string | null;
}

/**
 * The account by id, as the account list (`rows`) names it. The list decides the type; the engine's preview can only
 * take it away — it says "Demo" for a missing account row (its default), so a disagreement counts as not known.
 */
export function resolveEditAccount(
  rows: ReadonlyArray<{ id: number; accountName?: string | null; accountType?: string | null }>,
  id: number | null | undefined,
  previewType: string | null,
): EditAccount | null {
  if (id == null) return null;
  const row = rows.find((x) => x.id === id);
  const listType = row?.accountType ?? null;
  const type =
    listType && previewType && previewType.toLowerCase() !== listType.toLowerCase()
      ? null
      : listType;
  return { id, name: row?.accountName ?? null, type };
}

/**
 * Why an edit on this account is refused, or null: until the owner widens it (D5), live editing from the chart acts
 * only on a broker Demo account. Not known = refused.
 */
export function demoOnlyProblem(
  account: EditAccount | null,
  allowed: ReadonlySet<number> = new Set(),
  realAllowed: ReadonlySet<number> = new Set(),
): string | null {
  if (!account)
    return 'The account of this position or order is not known, so it cannot be changed from the chart.';
  // Review 2 M2: the switch's own allow-lists; both empty = no account may be edited. Owner decision 2026-12-26:
  // `realAccounts` admits a listed REAL account (account 27); `accounts` stays Demo-only.
  const inDemo = allowed.has(account.id);
  const inReal = realAllowed.has(account.id);
  if (!inDemo && !inReal)
    return allowed.size === 0 && realAllowed.size === 0
      ? 'No account is enabled for changes from the chart yet (the switch lists no accounts).'
      : `Account #${account.id} is not enabled for changes from the chart.`;
  if (!account.type)
    return `The type of account #${account.id} is not known from the account list, so it cannot be changed from the chart.`;
  const type = account.type.toLowerCase();
  if (inDemo && type === 'demo') return null;
  if (inReal && type === 'real') return null;
  if (inReal && type === 'demo')
    return `Account #${account.id} is enabled as a real account, but the account list says Demo: the mismatch means something is wrong, so it cannot be changed from the chart.`;
  if (inReal)
    return `Account #${account.id} is enabled as a real account, but the account list says ${account.type}, so it cannot be changed from the chart.`;
  return `Changes from the chart are limited to Demo accounts for now; account #${account.id} is ${account.type}.`;
}

/** The account is a broker Real account by the account list (the dialog marks it and words its confirm button). */
export function isRealAccount(account: EditAccount | null | undefined): boolean {
  return !!account?.type && account.type.toLowerCase() === 'real';
}

/** Review 2 M2: the account ids the switch rule lists (`"chart-live-order-editing": { …, "accounts": [27] }`). */
export function allowedEditAccounts(rule: unknown): Set<number> {
  return idList(rule, 'accounts');
}

/**
 * Owner decision 2026-12-26: the REAL accounts the switch rule lists (`"realAccounts": [27]`), parsed with the same
 * strictness as `accounts` — a malformed value or a missing key means none.
 */
export function allowedRealAccounts(rule: unknown): Set<number> {
  return idList(rule, 'realAccounts');
}

function idList(rule: unknown, key: 'accounts' | 'realAccounts'): Set<number> {
  const list =
    rule && typeof rule === 'object' && !Array.isArray(rule)
      ? (rule as Record<string, unknown>)[key]
      : null;
  return new Set(
    Array.isArray(list) ? list.filter((x): x is number => Number.isSafeInteger(x) && x > 0) : [],
  );
}

/** "Desk 27 (#27) · Demo" */
export function accountText(account: EditAccount | null): string {
  if (!account) return 'unknown account';
  return `${account.name ? `${account.name} ` : ''}(#${account.id}) · ${account.type ?? 'type not known'}`;
}

// ── Review 2 H2: an EA "Failed" that is not a broker refusal ──────────────────

/**
 * The EA acknowledged Failed without the broker having refused: it timed out waiting ("close: no broker confirmation
 * within 30000 ms", AsyncTradeOpTracker), restarted before the broker answered ("EA restarted before the broker
 * confirmed the trade request - …", PendingAckHelpers), or reported a bare "Execution failed". The outcome is unknown,
 * never "refused".
 */
export function unknownFailure(result: string | null | undefined): boolean {
  const t = (result ?? '').trim().toLowerCase();
  return (
    t.includes('no broker confirmation within') ||
    t.includes('ea restarted before the broker confirmed') ||
    t === 'execution failed' ||
    /:\s*execution failed$/.test(t) ||
    // An operation prefix with no reason ("order modify: " — the TRADE_SUBMIT_UNCONFIRMED path) says nothing either.
    /^[a-z][a-z/ -]*:\s*$/.test(t)
  );
}

/**
 * The engine's words when an HTTP failure is a definite refusal (a 4xx: the request was judged and not carried out), or
 * null when the outcome is unknown: no connection, a timeout (408, 499), a 5xx. Null is never "not sent".
 */
export function definiteRefusal(error: unknown): string | null {
  const e = error as { status?: unknown; error?: { message?: unknown } | null } | null;
  const status = typeof e?.status === 'number' ? e.status : 0;
  if (status < 400 || status >= 500 || status === 408 || status === 499) return null;
  const said = e?.error?.message;
  if (typeof said === 'string' && said.trim()) return said.trim();
  if (status === 401) return 'Your session has ended. Sign in again.';
  if (status === 403) return 'You do not have permission to do this.';
  return loadErrorMessage(error, 'The engine refused it.');
}

// ── Following a sent change (the chart and the ladder) ───────────────────────

/** How often a pending change asks whether the EA has answered. */
export const PENDING_POLL_MS = 1_500;
/** A change with no EA command (no broker ticket: engine-side only) is done once this old. */
export const NO_COMMAND_GRACE_MS = 5_000;

/** What `command-status` says about a sent change. A `failed` one still needs {@link unknownFailure}. */
export type CommandVerdict =
  | { kind: 'waiting' }
  | { kind: 'applied' | 'failed'; result: string | null }
  /** No EA command carries it: the change was engine-side only (no broker ticket). */
  | { kind: 'engineOnly' };

export function commandVerdict(
  res: ResponseData<EaCommandStatus> | null | undefined,
  startedAt: number,
  now: number,
): CommandVerdict {
  if (res?.status && res.data?.acknowledged)
    return {
      kind: res.data.succeeded === true ? 'applied' : 'failed',
      result: res.data.result,
    };
  if (res && !res.status && res.responseCode === '-14' && now - startedAt > NO_COMMAND_GRACE_MS)
    return { kind: 'engineOnly' };
  return { kind: 'waiting' };
}

/** M4: the changes that just passed the two-minute wait (they stay pending, marked `timedOut`). */
export function newlyTimedOut<T extends PendingChange>(list: readonly T[], now: number): T[] {
  return list.filter((p) => !p.held && !p.timedOut && now - p.startedAt >= PENDING_TIMEOUT_MS);
}

/** Review 2 H2: a held change (unknown outcome) is released after TWO completed reads of its list. */
export function holdReleased(p: PendingChange, reads: number): boolean {
  return !!p.held && reads >= p.held.atRead + 2;
}
