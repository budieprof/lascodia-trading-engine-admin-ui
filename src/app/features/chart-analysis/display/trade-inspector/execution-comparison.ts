import type {
  ExecutionChain,
  ExecutionStage,
} from '@features/strategy-intelligence/execution/types/execution.types';

import {
  timelineDivergences,
  timelineSourceTag,
  timelineTrade,
  type TimelineDivergence,
  type TimelineDivergences,
} from '../../trading/trade-timeline';
import { elapsed, isNum, msOf, price, signed, utc } from './trade-inspector-format';
import {
  dataOf,
  type InspectorField,
  type InspectorSection,
  type ReadState,
  type TradeEvidence,
  type TradeInspectorSubject,
} from './trade-inspector.types';

/**
 * C18: intended against actual execution, from what was recorded. Pure.
 *
 * - The SX-5 execution chain is the primary evidence (six stages with their clocks and quotes, realised cost components
 *   per unit); the order, its timing, its MT5 deals and the position's lifecycle fill in where an engine has no chain.
 * - A missing observation is "not recorded" — never a zero cost. A computed value says it was computed.
 * - The BX-1 timeline gives the same trade's fills in every source, the first divergence and how many follow it; the
 *   host navigates to the first mismatched candle (`firstDivergence.candleMs`).
 * - Bar Replay: nothing at or after the head.
 */

export const STAGE_ORDER = [
  'decision',
  'quote',
  'claim',
  'submission',
  'acknowledgement',
  'fill',
] as const;

const missing = (label: string, value: string): InspectorField => ({ label, value, missing: true });
const rec = (label: string, value: string, note?: string): InspectorField => ({
  label,
  value,
  kind: 'recorded',
  note,
});

export interface ExecutionComparison {
  readonly sections: readonly InspectorSection[];
  /** The first divergence on the timeline, for "Go to the first mismatched candle". */
  readonly firstDivergence: TimelineDivergence | null;
  readonly divergences: TimelineDivergences | null;
}

function why<T>(r: ReadState<T>): string {
  return r.state === 'loading' ? 'loading…' : r.state === 'unavailable' ? r.text : '';
}

function stageOf(chain: ExecutionChain | null, name: string): ExecutionStage | null {
  return chain?.stages.find((s) => s.stage === name) ?? null;
}

const strings = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && !!x.trim()) : [];

export function executionComparison(
  subject: TradeInspectorSubject,
  ev: TradeEvidence,
  tolerancePips = 0.5,
): ExecutionComparison {
  const timelineSection = timelineComparison(subject, ev, tolerancePips);
  if (subject.source === 'replay' || subject.source === 'simulation') {
    const note =
      subject.source === 'replay'
        ? 'Bar Replay fills are simulated in the browser at the bar’s bid or ask; there is no execution to compare.'
        : 'A simulated trade has no broker execution. The timeline compares it with live fills when it is a backtest fill.';
    return {
      sections: [
        { id: 'intended-actual', title: 'Intended and actual', fields: [], notice: note },
        ...timelineSection.sections,
      ],
      firstDivergence: timelineSection.divergences?.first ?? null,
      divergences: timelineSection.divergences,
    };
  }
  const d = subject.priceDecimals ?? 5;
  const cut = subject.cutMs;
  const chainRead = ev.chain;
  const chain = dataOf(chainRead)?.chain ?? null;
  const order = dataOf(ev.order);
  const signal = dataOf(ev.signal);
  const position = dataOf(ev.position);
  const timing = dataOf(ev.orderTiming);
  const lifecycle = (dataOf(ev.lifecycle) ?? []).filter((e) => {
    const t = msOf(e.occurredAt);
    return cut === undefined || (t !== null && t < cut);
  });
  const sideIsBuy =
    String(chain?.side ?? order?.orderType ?? position?.direction ?? signal?.direction ?? '').match(
      /^(buy|long)$/i,
    ) !== null;
  const sideKnown = !!(chain?.side ?? order?.orderType ?? position?.direction ?? signal?.direction);
  const dir = sideIsBuy ? 1 : -1;

  const fillStage = stageOf(chain, 'fill');
  const fillMs = msOf(fillStage?.atUtc) ?? msOf(order?.filledAt) ?? msOf(position?.openedAt);
  if (cut !== undefined && (fillMs === null || fillMs >= cut))
    return {
      sections: [
        {
          id: 'intended-actual',
          title: 'Intended and actual',
          fields: [],
          notice: 'The fill is after the replay head.',
        },
      ],
      firstDivergence: null,
      divergences: null,
    };

  const rows: InspectorField[] = [];
  // Prices: what the signal intended, what the order requested, what filled.
  rows.push(
    signal
      ? { label: 'Signal entry', value: price(signal.entryPrice, d), kind: 'intended' }
      : missing('Signal entry', why(ev.signal) || 'not read'),
  );
  const decisionStage = stageOf(chain, 'decision');
  const requested = isNum(decisionStage?.price) ? decisionStage!.price! : (order?.price ?? null);
  rows.push(
    isNum(requested)
      ? {
          label: 'Requested price',
          value: price(requested, d),
          kind: 'intended',
          note: isNum(decisionStage?.price)
            ? 'at the decision (SX-5)'
            : isNum(order?.originalSignalEntry)
              ? `order price; ${price(order!.originalSignalEntry, d)} before the spread pad`
              : 'order price',
        }
      : missing('Requested price', 'not recorded'),
  );
  const filled = isNum(fillStage?.price)
    ? fillStage!.price!
    : isNum(order?.filledPrice)
      ? order!.filledPrice!
      : (position?.averageEntryPrice ?? null);
  rows.push(
    isNum(filled)
      ? {
          label: 'Filled price',
          value: price(filled, d),
          kind: 'realised',
          note: isNum(fillStage?.price)
            ? 'fill stage (SX-5)'
            : isNum(order?.filledPrice)
              ? 'order fill'
              : 'position average entry',
        }
      : missing('Filled price', 'not recorded'),
  );

  // Quotes and spread at the decision and at the fill.
  for (const [label, stage] of [
    ['decision', decisionStage ?? stageOf(chain, 'quote')],
    ['fill', fillStage],
  ] as const) {
    const bid = stage?.bid ?? null;
    const ask = stage?.ask ?? null;
    rows.push(
      isNum(bid) || isNum(ask)
        ? rec(
            `Bid / ask at ${label}`,
            `${price(bid, d)} / ${price(ask, d)}`,
            stage?.source ? `quote: ${stage.source}` : undefined,
          )
        : missing(
            `Bid / ask at ${label}`,
            chain ? 'not recorded' : why(chainRead) || 'not recorded',
          ),
    );
    rows.push(
      isNum(bid) && isNum(ask)
        ? rec(`Spread at ${label}`, price(ask - bid, d))
        : missing(`Spread at ${label}`, 'not recorded'),
    );
  }

  // Slippage: the engine's realised component, else computed from requested → filled (positive = worse).
  const realised = chain?.realised ?? null;
  if (isNum(realised?.slippage))
    rows.push({
      label: 'Slippage',
      value: `${signed(realised!.slippage!, d)} per unit`,
      kind: 'realised',
      note: 'SX-5 realised, cost-positive',
    });
  else if (isNum(requested) && isNum(filled) && sideKnown)
    rows.push({
      label: 'Slippage',
      value: `${signed((filled - requested) * dir, d)} per unit`,
      kind: 'realised',
      note: 'computed: filled − requested, positive = worse',
    });
  else rows.push(missing('Slippage', 'not recorded'));
  rows.push(
    isNum(realised?.spread)
      ? rec('Spread cost', `${price(realised!.spread, d)} per unit`)
      : missing('Spread cost', 'not recorded'),
    isNum(realised?.delay)
      ? rec('Delay cost', `${signed(realised!.delay!, d)} per unit`)
      : missing('Delay cost', 'not recorded'),
  );

  // Elapsed time.
  if (chain) {
    rows.push(
      isNum(chain.decisionToFillMs)
        ? rec('Decision → fill', elapsed(chain.decisionToFillMs))
        : missing('Decision → fill', 'not recorded'),
      isNum(chain.submitToFillMs)
        ? rec('Submit → fill', elapsed(chain.submitToFillMs))
        : missing('Submit → fill', 'not recorded'),
      isNum(chain.decisionQuoteAgeMs)
        ? rec('Quote age at decision', elapsed(chain.decisionQuoteAgeMs))
        : missing('Quote age at decision', 'not recorded'),
    );
  } else {
    const g = msOf(timing?.signalGeneratedAt);
    const p = msOf(timing?.orderPlacedAt);
    const f = msOf(timing?.orderFilledAt);
    rows.push(
      g !== null && p !== null
        ? rec('Signal → order', elapsed(p - g))
        : missing(
            'Signal → order',
            timing ? 'not recorded' : why(ev.orderTiming) || 'not recorded',
          ),
      p !== null && f !== null
        ? rec('Order → fill', elapsed(f - p))
        : missing('Order → fill', 'not recorded'),
    );
  }

  // Partial fills.
  const deals = order?.entryDeals ?? null;
  if (chain)
    rows.push(
      rec(
        'Filled / requested',
        `${chain.filledLots} / ${chain.requestedLots} lots · ${chain.fillCount} fill${chain.fillCount === 1 ? '' : 's'}`,
        chain.filledLots < chain.requestedLots ? 'partial fill' : undefined,
      ),
    );
  else if (order)
    rows.push(
      isNum(order.filledQuantity)
        ? rec(
            'Filled / requested',
            `${order.filledQuantity} / ${order.quantity} lots`,
            order.filledQuantity < order.quantity ? 'partial fill' : undefined,
          )
        : missing(
            'Filled / requested',
            `requested ${order.quantity} lots; filled quantity not recorded`,
          ),
    );
  else rows.push(missing('Filled / requested', why(ev.order) || 'not recorded'));
  if (deals?.length)
    for (const [i, x] of deals.entries())
      rows.push(
        rec(
          `Deal ${i + 1}`,
          `${x.lots} lots at ${price(x.price, d)} · ${utc(msOf(x.filledAtUtc))}`,
          `ticket ${x.ticket}`,
        ),
      );

  // Fees and financing — only where recorded.
  if (isNum(realised?.commission))
    rows.push(
      rec(
        'Commission',
        `${price(realised!.commission, d)} per unit`,
        chain?.commissionBasis || undefined,
      ),
    );
  else if (deals?.length) {
    const known = deals.filter((x) => isNum(x.commission));
    rows.push(
      known.length === deals.length
        ? rec(
            'Commission',
            `${signed(
              known.reduce((s, x) => s + x.commission!, 0),
              2,
            )} (deal sum)`,
          )
        : missing(
            'Commission',
            `not recorded for ${deals.length - known.length} of ${deals.length} deals`,
          ),
    );
  } else {
    const c = [...lifecycle].reverse().find((e) => isNum(e.commissionAccumulated));
    rows.push(
      c
        ? rec('Commission', signed(c.commissionAccumulated!, 2), 'accumulated, position lifecycle')
        : missing('Commission', 'not recorded'),
    );
  }
  const swap = [...lifecycle].reverse().find((e) => isNum(e.swapAccumulated));
  rows.push(
    swap
      ? rec(
          'Financing (swap)',
          signed(swap.swapAccumulated!, 2),
          `accumulated to ${utc(msOf(swap.occurredAt))}`,
        )
      : missing(
          'Financing (swap)',
          ev.lifecycle.state === 'ok' ? 'not recorded' : why(ev.lifecycle) || 'not recorded',
        ),
  );
  const unknowns = strings(chain?.unknowns);
  if (unknowns.length) rows.push(missing('Unknown to the engine', unknowns.join('; ')));
  if (chain?.rejectionReason)
    rows.push(
      rec(
        'Broker rejection',
        chain.rejectionReason,
        isNum(chain.brokerRetcode) ? `retcode ${chain.brokerRetcode}` : undefined,
      ),
    );

  const stages: InspectorField[] = chain
    ? STAGE_ORDER.map((name) => {
        const s = stageOf(chain, name);
        const t = msOf(s?.atUtc);
        if (!s || t === null) return missing(name, 'not recorded');
        if (cut !== undefined && t >= cut) return missing(name, 'after the replay head');
        const quote =
          isNum(s.bid) || isNum(s.ask) ? ` · ${price(s.bid, d)} / ${price(s.ask, d)}` : '';
        return rec(
          name,
          `${utc(t)}${isNum(s.price) ? ` · ${price(s.price, d)}` : ''}${quote}`,
          s.note ?? undefined,
        );
      })
    : [missing('Stages', why(chainRead) || 'not recorded')];

  return {
    sections: [
      { id: 'intended-actual', title: 'Intended and actual', fields: rows },
      { id: 'stages', title: 'Execution stages (SX-5)', fields: stages },
      ...timelineSection.sections,
    ],
    firstDivergence: timelineSection.divergences?.first ?? null,
    divergences: timelineSection.divergences,
  };
}

function timelineComparison(
  subject: TradeInspectorSubject,
  ev: TradeEvidence,
  tolerancePips: number,
): { sections: InspectorSection[]; divergences: TimelineDivergences | null } {
  const id = 'timeline';
  const title = 'Across sources (trade timeline)';
  if (subject.source === 'replay') return { sections: [], divergences: null };
  const t = dataOf(ev.timeline);
  if (!t)
    return {
      sections: [{ id, title, fields: [missing('Timeline', why(ev.timeline) || 'not read')] }],
      divergences: null,
    };
  const trade = timelineTrade(t, subject.symbol, {
    fillId: subject.timelineFillId,
    orderId: subject.orderId ?? dataOf(ev.order)?.id ?? dataOf(ev.position)?.openOrderId,
    positionId: subject.positionId,
    signalId: subject.signalId ?? dataOf(ev.signal)?.id,
    paperExecutionId: subject.paperExecutionId,
  });
  if (!trade.fills.length)
    return {
      sections: [
        {
          id,
          title,
          fields: [missing('Timeline', 'this trade has no fill on the timeline in this window')],
        },
      ],
      divergences: null,
    };
  const d = subject.priceDecimals ?? 5;
  const cut = subject.cutMs;
  const div = timelineDivergences(trade, t.pipSize, tolerancePips, cut);
  const fields: InspectorField[] = trade.fills
    .filter((f) => cut === undefined || Date.parse(f.timeUtc) < cut)
    .map((f) =>
      rec(
        `${timelineSourceTag(f.source)} ${f.kind}`,
        `${price(f.price, d)} · ${utc(msOf(f.timeUtc))}`,
        f.timeBasis === 'bar' ? 'bar time only' : undefined,
      ),
    );
  fields.push(
    div.first
      ? {
          label: 'First divergence',
          value: div.first.text,
          kind: 'recorded',
          tone: 'neg',
          note: utc(div.first.timeMs),
        }
      : div.comparedSources.length
        ? rec('First divergence', `none beyond ${tolerancePips} pips`)
        : missing('First divergence', 'no fills of this trade were compared'),
  );
  if (div.first) {
    fields.push(
      rec(
        'Later in this trade',
        div.later === 0
          ? 'no further divergence'
          : `${div.later} further divergence${div.later === 1 ? '' : 's'}`,
      ),
    );
    // The effect on later entries and exits: divergences on the rest of the timeline after this one.
    const mine = new Set(trade.fills.map((f) => f.id));
    const rest = timelineDivergences(
      { fills: t.fills, pairs: t.pairs },
      t.pipSize,
      tolerancePips,
      cut,
    ).all.filter((x) => x.timeMs > div.first!.timeMs && !mine.has(x.fill.id));
    fields.push(
      rec(
        'Later trades in the window',
        rest.length === 0
          ? 'no divergence'
          : `${rest.length} divergence${rest.length === 1 ? '' : 's'}`,
      ),
    );
  }
  if (t.truncated)
    fields.push(missing('Coverage', 'the timeline holds only its oldest fills (5,000 cap)'));
  return { sections: [{ id, title, fields }], divergences: div };
}
