import type { ParityTimelineFill } from '@features/scripting/api/scripting-api.types';
import type { StrategyAdmission } from '@features/strategy-intelligence/dossier/types/dossier.types';

import { isNum, money, msOf, price, signed, tone, utc } from './trade-inspector-format';
import {
  dataOf,
  type InspectorField,
  type InspectorSection,
  type ReadState,
  type TradeEvidence,
  type TradeInspectorSubject,
  type ValueKind,
} from './trade-inspector.types';

/**
 * C16: the trade itself — where it comes from, its ids, what it did and what it came to — from the records only. Pure.
 *
 * Rules (roadmap C16, plan §1.3 / NFR-CH02 / NFR-CH07):
 * - realised, unrealised and estimated values are separate rows with their kind, never one blended figure;
 * - an initial risk that is not recorded leaves the risk multiple "unavailable" — the current stop, a paper or replay
 *   stop that may have moved, or a signal's intended stop are never used in its place;
 * - a P&L the engine marked unreconciled reads unknown, never 0;
 * - in Bar Replay nothing at or after the head is shown.
 */

export interface Fill {
  readonly price: number | null;
  readonly timeMs: number | null;
}

/** The trade, normalised across sources. Every member is as recorded; null = not recorded. */
export interface TradeFacts {
  readonly source: TradeInspectorSubject['source'];
  readonly sourceText: string;
  readonly accountId: number | null;
  readonly symbol: string;
  readonly strategyId: number | null;
  readonly strategyName: string | null;
  readonly side: 'buy' | 'sell' | null;
  readonly quantity: number | null;
  readonly quantityUnit: string;
  readonly open: boolean | null;
  readonly entry: Fill | null;
  readonly exit: Fill | null;
  readonly initialStop: number | null;
  /** Why the initial stop is not known, when it is not. */
  readonly initialStopUnknown: string | null;
  readonly currentStop: number | null;
  readonly target: number | null;
  readonly exitReason: string | null;
  /** The money outcome: its kind, or the words for why it is unknown. */
  readonly moneyValue: number | null;
  readonly moneyKind: ValueKind;
  readonly moneyUnknown: string | null;
  readonly moneyNote: string | null;
  readonly currency: string | null;
  /** The engine's own R (Strategy Tester C6), preferred over a price-based one. */
  readonly recordedR: number | null;
  /** The last price an unrealised outcome is measured at. */
  readonly markPrice: number | null;
  readonly ids: readonly { label: string; value: string }[];
}

const UNKNOWN_INITIAL = {
  account: 'the engine did not record the stop this position opened with',
  paper: 'the paper record does not say whether its stop is the one it opened with',
  simulation: 'the trade opened without a stop, or the run predates recorded initial stops',
  replay: 'the replay stop can be moved, so it is not the initial risk',
};

function sideOf(v: string | null | undefined): 'buy' | 'sell' | null {
  const s = String(v ?? '').toLowerCase();
  return s === 'buy' || s === 'long' ? 'buy' : s === 'sell' || s === 'short' ? 'sell' : null;
}

function timelineFill(
  subject: TradeInspectorSubject,
  ev: TradeEvidence,
): ParityTimelineFill | null {
  const t = dataOf(ev.timeline);
  if (!t || !subject.timelineFillId) return null;
  return t.fills.find((f) => f.id === subject.timelineFillId) ?? null;
}

const idRow = (label: string, v: number | string | null | undefined) =>
  v === null || v === undefined || v === '' ? [] : [{ label, value: String(v) }];

/** Normalise the records for one subject. */
export function tradeFacts(subject: TradeInspectorSubject, ev: TradeEvidence): TradeFacts {
  const position = dataOf(ev.position);
  const order = dataOf(ev.order);
  const signal = dataOf(ev.signal);
  const story = dataOf(ev.story);
  const fill = timelineFill(subject, ev);
  const strategyId = subject.strategyId ?? order?.strategyId ?? signal?.strategyId ?? null;
  const strategyName = subject.strategyName ?? story?.strategyName ?? null;
  const common = {
    source: subject.source,
    symbol: subject.symbol,
    strategyId,
    strategyName,
    currency: subject.accountCurrency ?? null,
    recordedR: null,
    markPrice: null,
    moneyNote: null,
  };

  if (subject.source === 'simulation') {
    const t = subject.tester;
    const ids = [
      ...idRow('Tester trade', t ? `#${t.number}` : null),
      ...idRow('Timeline fill', subject.timelineFillId),
    ];
    return {
      ...common,
      sourceText: 'Simulation · Strategy Tester (no account, no broker fill)',
      accountId: null,
      side: t ? (t.side === 'long' ? 'buy' : 'sell') : sideOf(fill?.side),
      quantity: t?.qty ?? fill?.lots ?? null,
      quantityUnit: t ? 'units' : 'lots',
      open: t ? t.isOpen : null,
      entry: t ? t.entry : fill ? { price: fill.price, timeMs: msOf(fill.timeUtc) } : null,
      exit: t?.exit ?? null,
      initialStop: t?.initialStop ?? null,
      initialStopUnknown:
        t?.initialStop !== null && t?.initialStop !== undefined ? null : UNKNOWN_INITIAL.simulation,
      currentStop: null,
      target: null,
      exitReason: t ? [t.exitSignal, t.exitLeg].filter(Boolean).join(' · ') || null : null,
      moneyValue: t?.profit ?? null,
      moneyKind: 'estimated',
      moneyUnknown: t ? null : 'not recorded on the timeline',
      moneyNote: 'simulated by the Strategy Tester',
      currency: t?.currency ?? null,
      recordedR: t?.rMultiple ?? null,
      ids,
    };
  }

  if (subject.source === 'replay') {
    const r = subject.replay;
    const closed = !!r && r.closedAt !== undefined && r.exit !== undefined;
    return {
      ...common,
      sourceText: 'Bar Replay · browser-only paper broker (never sent to the engine)',
      accountId: null,
      side: r?.side ?? null,
      quantity: r?.lots ?? null,
      quantityUnit: 'lots',
      open: r ? !closed : null,
      entry: r ? { price: r.entry, timeMs: r.openedAt } : null,
      exit: closed ? { price: r!.exit!, timeMs: r!.closedAt! } : null,
      initialStop: null,
      initialStopUnknown: UNKNOWN_INITIAL.replay,
      currentStop: r?.stop ?? null,
      target: r?.target ?? null,
      exitReason: r?.reason ?? null,
      moneyValue: null,
      moneyKind: 'estimated',
      moneyUnknown: 'not computed for replay trades',
      ids: idRow('Replay trade', r ? `#${r.id}` : null),
    };
  }

  if (subject.source === 'paper') {
    const p = subject.paper;
    const closed = !!p && !!p.closedAt && isNum(p.exitPrice);
    return {
      ...common,
      sourceText: 'Paper execution · simulated fills (no broker)',
      accountId: subject.accountId ?? null,
      strategyId: p?.strategyId ?? strategyId,
      strategyName: p?.strategyName ?? strategyName,
      side: sideOf(p?.direction ?? fill?.side),
      quantity: p?.lotSize ?? fill?.lots ?? null,
      quantityUnit: 'lots',
      open: p ? p.status === 'Open' : null,
      entry: p
        ? { price: p.entryPrice, timeMs: msOf(p.entryAt) }
        : fill
          ? { price: fill.price, timeMs: msOf(fill.timeUtc) }
          : null,
      exit: closed ? { price: p!.exitPrice!, timeMs: msOf(p!.closedAt) } : null,
      initialStop: null,
      initialStopUnknown: UNKNOWN_INITIAL.paper,
      currentStop: p?.stopLoss ?? null,
      target: p?.takeProfit ?? null,
      exitReason: p?.exitReason ?? null,
      moneyValue: p?.netPnl ?? null,
      moneyKind: 'estimated',
      moneyUnknown: isNum(p?.netPnl)
        ? null
        : p
          ? p.status === 'Open'
            ? 'open: no simulated result yet'
            : 'not recorded'
          : 'not recorded on the timeline',
      moneyNote: 'simulated paper fills, net of simulated costs',
      ids: [
        ...idRow('Paper execution', subject.paperExecutionId ?? p?.id),
        ...idRow('Signal', subject.signalId),
        ...idRow('Timeline fill', subject.timelineFillId),
      ],
    };
  }

  // An engine position (a broker account, or the engine's own paper account).
  const closedAt = msOf(position?.closedAt);
  const openStatus = position ? position.status !== 'Closed' : null;
  const closePrice = (position as { closePrice?: number | null } | null)?.closePrice ?? null;
  const exitEvent = [...(dataOf(ev.lifecycle) ?? [])]
    .reverse()
    .find((e) => /close/i.test(e.eventType));
  const unreconciled = !!position?.pnlUnreconciledAt;
  const realised = position && !openStatus;
  const deals = order?.entryDeals ?? [];
  return {
    ...common,
    sourceText: position
      ? position.isPaper
        ? `Engine paper account #${position.tradingAccountId}`
        : `Account #${position.tradingAccountId} · broker position`
      : subject.accountId
        ? `Account #${subject.accountId}`
        : 'Account (position not read)',
    accountId: position?.tradingAccountId ?? order?.tradingAccountId ?? subject.accountId ?? null,
    side: sideOf(position?.direction ?? order?.orderType ?? fill?.side),
    quantity:
      position?.tradedLots ??
      (position && openStatus ? position.openLots : null) ??
      order?.filledQuantity ??
      null,
    quantityUnit: 'lots',
    open: openStatus,
    entry: position
      ? { price: position.averageEntryPrice, timeMs: msOf(position.openedAt) }
      : fill
        ? { price: fill.price, timeMs: msOf(fill.timeUtc) }
        : null,
    exit: realised ? { price: isNum(closePrice) ? closePrice : null, timeMs: closedAt } : null,
    initialStop: isNum(position?.initialStopLoss) ? position!.initialStopLoss! : null,
    initialStopUnknown: isNum(position?.initialStopLoss)
      ? null
      : position
        ? UNKNOWN_INITIAL.account
        : 'the position was not read',
    currentStop: position?.stopLoss ?? null,
    target: position?.takeProfit ?? null,
    exitReason: realised
      ? story?.review?.closeReason || exitEvent?.description || exitEvent?.eventType || null
      : null,
    moneyValue: position
      ? realised
        ? unreconciled
          ? null
          : position.realizedPnL
        : position.unrealizedPnL
      : null,
    moneyKind: realised ? 'realised' : 'unrealised',
    moneyUnknown: !position
      ? 'the position was not read'
      : realised && unreconciled
        ? `unknown: the broker P&L was not reconciled (since ${utc(msOf(position.pnlUnreconciledAt))})`
        : null,
    moneyNote: realised ? 'as the broker reported it' : 'at the last engine price',
    markPrice: openStatus ? (position?.currentPrice ?? null) : null,
    ids: [
      ...idRow('Position', position?.id ?? subject.positionId),
      ...idRow('Broker position', position?.brokerPositionId),
      ...idRow('Order', order?.id ?? position?.openOrderId ?? subject.orderId),
      ...idRow('Broker order', order?.brokerOrderId),
      ...(deals.length
        ? [
            {
              label: deals.length === 1 ? 'Fill' : `Fills (${deals.length})`,
              value: deals.map((d) => d.ticket).join(', '),
            },
          ]
        : []),
      ...idRow('Signal', signal?.id ?? order?.tradeSignalId ?? subject.signalId),
      ...idRow('Timeline fill', subject.timelineFillId),
    ],
  };
}

/** The admission version recorded at or before `atMs` (the dossier read as of then). Never the current one. */
export function admissionAt(
  admissions: readonly StrategyAdmission[],
  atMs: number,
): StrategyAdmission | null {
  let best: StrategyAdmission | null = null;
  for (const a of admissions) {
    const at = msOf(a.admittedAtUtc) ?? msOf(a.knownAtUtc);
    if (at === null || at > atMs) continue;
    if (!best || a.version > best.version) best = a;
  }
  return best;
}

/** "Strategy revision" row: the SX-4 admission version known when the trade was decided — named as such. */
export function revisionField(
  dossier: TradeEvidence['dossier'],
  atMs: number | null,
  source: TradeInspectorSubject['source'],
): InspectorField {
  const label = 'Revision at entry';
  if (source === 'simulation' || source === 'replay')
    return { label, value: 'the script as run on this chart', kind: 'recorded' };
  if (atMs === null)
    return { label, value: 'unknown: the decision time is not recorded', missing: true };
  if (dossier.state === 'loading') return { label, value: 'loading…', missing: true };
  if (dossier.state === 'unavailable')
    return { label, value: `unknown: ${dossier.text}`, missing: true };
  const a = admissionAt(dossier.data.admissions, atMs);
  if (!a) return { label, value: 'no admission record known at entry', missing: true };
  return {
    label,
    value: `admission v${a.version}${a.strategyConfigHash ? ` · config ${a.strategyConfigHash.slice(0, 12)}` : ''}`,
    kind: 'recorded',
    note:
      'SX-4 admission known at entry; the engine records no strategy revision on the trade' +
      (a.backfilled ? ' · reconstructed after the fact' : ''),
  };
}

function hiddenByCut(ms: number | null | undefined, cutMs: number | undefined): boolean {
  return cutMs !== undefined && (ms === null || ms === undefined || ms >= cutMs);
}

/** The C16 sections: Source and ids, Trade, Outcome. */
export function tradeSections(
  subject: TradeInspectorSubject,
  ev: TradeEvidence,
): InspectorSection[] {
  const f = tradeFacts(subject, ev);
  const d = subject.priceDecimals ?? 5;
  const cut = subject.cutMs;
  if (f.entry && hiddenByCut(f.entry.timeMs, cut))
    return [
      {
        id: 'source',
        title: 'Source',
        fields: [{ label: 'Source', value: f.sourceText }],
        notice: 'This trade opens after the replay head; nothing of it is shown yet.',
      },
    ];
  const exitHidden = !!f.exit && hiddenByCut(f.exit.timeMs, cut);
  const exit = exitHidden ? null : f.exit;
  const open = exitHidden ? true : f.open;

  const source: InspectorField[] = [
    { label: 'Source', value: f.sourceText },
    { label: 'Symbol', value: f.symbol },
    {
      label: 'Strategy',
      value:
        f.strategyId === null && !f.strategyName
          ? 'not recorded'
          : [
              f.strategyId !== null ? `#${f.strategyId}` : 'id not recorded',
              f.strategyName ?? 'name not recorded',
            ].join(' · '),
      missing: f.strategyId === null && !f.strategyName,
    },
    revisionField(ev.dossier, decisionMs(subject, ev) ?? f.entry?.timeMs ?? null, f.source),
    ...f.ids.map((r) => ({ ...r, kind: 'recorded' as const })),
  ];

  const qty = isNum(f.quantity) ? `${f.quantity} ${f.quantityUnit}` : 'quantity not recorded';
  const trade: InspectorField[] = [
    {
      label: 'Side',
      value: f.side ? (f.side === 'buy' ? 'Buy · long' : 'Sell · short') : 'side not recorded',
      missing: !f.side,
      tone: f.side === 'buy' ? 'pos' : f.side === 'sell' ? 'neg' : undefined,
    },
    { label: 'Quantity', value: qty, missing: !isNum(f.quantity) },
    f.entry
      ? {
          label: 'Entry',
          value: `${price(f.entry.price, d)} · ${utc(f.entry.timeMs)}`,
          kind: 'recorded',
        }
      : { label: 'Entry', value: 'not recorded', missing: true },
    {
      label: 'Initial stop',
      value: isNum(f.initialStop)
        ? price(f.initialStop, d)
        : `not recorded (${f.initialStopUnknown})`,
      missing: !isNum(f.initialStop),
    },
    ...(f.source === 'account' || f.source === 'paper' || f.source === 'replay'
      ? [
          {
            label: open ? 'Current stop' : 'Last stop',
            value: isNum(f.currentStop) ? price(f.currentStop, d) : 'none recorded',
            missing: !isNum(f.currentStop),
          },
        ]
      : []),
    {
      label: 'Target',
      value: isNum(f.target) ? price(f.target, d) : 'none recorded',
      missing: !isNum(f.target),
    },
    exitHidden
      ? { label: 'Exit', value: 'after the replay head', missing: true }
      : open
        ? { label: 'Exit', value: 'still open', missing: true }
        : exit
          ? {
              label: 'Exit',
              value: `${price(exit.price, d)} · ${utc(exit.timeMs)}`,
              kind: 'recorded',
            }
          : { label: 'Exit', value: 'not recorded', missing: true },
    {
      label: 'Exit reason',
      value: exitHidden
        ? 'after the replay head'
        : open
          ? 'still open'
          : f.exitReason || 'not recorded',
      missing: exitHidden || !!open || !f.exitReason,
    },
  ];

  return [
    { id: 'source', title: 'Source and ids', fields: source },
    { id: 'trade', title: 'Trade', fields: trade },
    { id: 'outcome', title: 'Outcome', fields: outcomeFields(f, subject, exit, open, exitHidden) },
  ];
}

/** The decision instant: the signal's generation time when recorded, else none (the caller falls back to the entry). */
export function decisionMs(subject: TradeInspectorSubject, ev: TradeEvidence): number | null {
  if (subject.source === 'simulation' || subject.source === 'replay')
    return subject.tester?.entry.timeMs ?? subject.replay?.openedAt ?? null;
  return msOf(dataOf(ev.signal)?.generatedAt);
}

function outcomeFields(
  f: TradeFacts,
  subject: TradeInspectorSubject,
  exit: Fill | null,
  open: boolean | null,
  exitHidden: boolean,
): InspectorField[] {
  const d = subject.priceDecimals ?? 5;
  const pip = subject.pipSize;
  if (exitHidden) return [{ label: 'Outcome', value: 'after the replay head', missing: true }];
  const dir = f.side === 'buy' ? 1 : f.side === 'sell' ? -1 : 0;
  const entry = f.entry?.price ?? null;
  const unrealised = !!open;
  const at = unrealised ? f.markPrice : (exit?.price ?? null);
  const kind: ValueKind =
    f.source === 'account' ? (unrealised ? 'unrealised' : 'realised') : 'estimated';
  const move = dir && isNum(entry) && isNum(at) ? (at - entry) * dir : null;
  const out: InspectorField[] = [];
  out.push(
    move === null
      ? {
          label: 'Price units',
          value: !dir
            ? 'unknown: side not recorded'
            : unrealised
              ? 'unknown: no current price'
              : 'unknown: exit price not recorded',
          missing: true,
        }
      : {
          label: 'Price units',
          value: signed(move, d),
          kind,
          tone: tone(move),
          note: unrealised ? `at ${price(at, d)}` : undefined,
        },
  );
  if (move !== null)
    out.push(
      isNum(pip) && pip > 0
        ? { label: 'Pips', value: signed(move / pip, 1), kind, tone: tone(move) }
        : { label: 'Pips', value: 'unknown: pip size not known', missing: true },
    );
  out.push(
    isNum(f.moneyValue) && !f.moneyUnknown
      ? {
          label: 'Account currency',
          value: money(f.moneyValue, f.currency),
          kind: f.source === 'account' ? f.moneyKind : 'estimated',
          tone: tone(f.moneyValue),
          note: f.moneyNote ?? undefined,
        }
      : { label: 'Account currency', value: f.moneyUnknown ?? 'not recorded', missing: true },
  );
  out.push(riskField(f, move, kind));
  return out;
}

/** The outcome in initial-risk multiples — "risk multiple unavailable" whenever the initial risk is not recorded. */
export function riskField(f: TradeFacts, move: number | null, kind: ValueKind): InspectorField {
  const label = 'Initial-risk multiple';
  if (isNum(f.recordedR))
    return {
      label,
      value: `${signed(f.recordedR, 2)}R`,
      kind,
      tone: tone(f.recordedR),
      note: 'as the engine computed it',
    };
  if (!isNum(f.initialStop) || !isNum(f.entry?.price))
    return {
      label,
      value: `risk multiple unavailable: ${f.initialStopUnknown ?? 'the entry is not recorded'}`,
      missing: true,
    };
  const risk = Math.abs(f.entry!.price! - f.initialStop);
  if (!(risk > 0))
    return {
      label,
      value: 'risk multiple unavailable: the initial stop is at the entry',
      missing: true,
    };
  if (move === null)
    return { label, value: 'risk multiple unavailable: the outcome is not known', missing: true };
  const r = move / risk;
  return {
    label,
    value: `${signed(r, 2)}R`,
    kind,
    tone: tone(r),
    note: 'price move ÷ distance to the initial stop',
  };
}

/** Whether a read state is worth a row: loading and ok render; unavailable renders its words. */
export function readText<T>(r: ReadState<T>): string | null {
  return r.state === 'unavailable' ? r.text : r.state === 'loading' ? 'loading…' : null;
}
