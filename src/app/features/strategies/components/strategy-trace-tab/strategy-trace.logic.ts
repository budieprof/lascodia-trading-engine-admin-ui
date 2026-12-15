import type {
  StrategyTrace,
  StrategyTraceFocus,
  StrategyTraceSignal,
  TraceTone,
} from './strategy-trace.types';

/** One line of a chain's timeline, oldest first. `route` links to the item's own page. */
export interface TraceEvent {
  at: string;
  kind:
    | 'signal'
    | 'tier1'
    | 'tier2'
    | 'ea'
    | 'order'
    | 'deal'
    | 'command'
    | 'position'
    | 'terminal';
  title: string;
  detail: string | null;
  tone: TraceTone;
  route: (string | number)[] | null;
  /** A correlation id the operator can search logs / traces with. */
  correlationId: string | null;
}

const STATE_LABELS: Record<string, string> = {
  NotRunning: 'Not running',
  EvaluationFailing: 'Evaluation failing',
  MissingInputs: 'Missing inputs',
  BlockedBeforeSignal: 'Held back before a signal',
  NoActivity: 'No activity yet',
  Rejected: 'Rejected',
  Blocked: 'Blocked',
  Expired: 'Expired',
  Cancelled: 'Cancelled',
  Waiting: 'Waiting for an EA',
  Working: 'Order working',
  PartiallyFilled: 'Partially filled',
  Filled: 'Filled',
  PositionOpen: 'Position open',
  PositionClosed: 'Position closed',
};

/** The verdict state in words; an unknown state is shown as sent. */
export function stateLabel(state: string | null | undefined): string {
  if (!state) return '—';
  return STATE_LABELS[state] ?? state;
}

const TIER_LABELS: Record<string, string> = {
  generation: 'Before a signal',
  tier1: 'Signal validation (Tier 1)',
  tier2: 'Account risk check (Tier 2)',
  ea: 'EA',
};

export function tierLabel(tier: string): string {
  return TIER_LABELS[tier] ?? tier;
}

/** Query string for GET strategy/{id}/trace. */
export function traceQuery(focus: StrategyTraceFocus | null | undefined, limit?: number): string {
  const parts: string[] = [];
  if (focus?.orderId) parts.push(`orderId=${focus.orderId}`);
  else if (focus?.signalId) parts.push(`signalId=${focus.signalId}`);
  if (limit != null) parts.push(`limit=${limit}`);
  return parts.length ? `?${parts.join('&')}` : '';
}

/** Parses a positive integer id from a query parameter (anything else = none). */
export function readId(raw: string | null | undefined): number | null {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
}

const CHECK_KIND: Record<string, TraceEvent['kind']> = { tier1: 'tier1', tier2: 'tier2', ea: 'ea' };

/**
 * One chain as a single timeline: signal → checks → order states / deals / commands → position, oldest first,
 * ending with the verdict as the terminal line. Every line carries the link to its own page.
 */
export function chainTimeline(signal: StrategyTraceSignal): TraceEvent[] {
  const events: TraceEvent[] = [
    {
      at: signal.generatedAt,
      kind: 'signal',
      title: `Signal #${signal.id} generated`,
      detail: `${signal.direction} ${signal.symbol} @ ${signal.entryPrice} · ${signal.suggestedLotSize} lots · now ${signal.status}`,
      tone: 'info',
      route: ['/trade-signals', signal.id],
      correlationId: signal.correlationId,
    },
  ];
  for (const c of [...signal.tier1, ...signal.tier2]) {
    events.push({
      at: c.at,
      kind: CHECK_KIND[c.tier] ?? 'tier1',
      title: `${tierLabel(c.tier)}: ${c.passed ? 'passed' : c.outcome.toLowerCase()}`,
      detail: c.plainReason,
      tone: c.passed ? 'ok' : 'bad',
      route: c.tradingAccountId ? ['/trading-accounts', c.tradingAccountId] : null,
      correlationId: null,
    });
  }
  for (const o of signal.orders) {
    for (const s of o.states) {
      events.push({
        at: s.at,
        kind: s.state.toLowerCase().includes('fill') ? 'deal' : 'order',
        title: `Order #${o.id}: ${s.state}`,
        detail: s.detail,
        tone: s.tone,
        route: ['/orders', o.id],
        correlationId: o.correlationId,
      });
    }
    for (const c of o.commands) {
      events.push({
        at: c.createdAt,
        kind: 'command',
        title: `EA command #${c.id} ${c.commandType} (${c.status})`,
        detail: [
          `to ${c.targetInstanceId}`,
          c.targetTicket ? `ticket ${c.targetTicket}` : null,
          c.ackResult,
        ]
          .filter(Boolean)
          .join(' · '),
        tone: c.status === 'failed' ? 'bad' : c.status === 'pending' ? 'warn' : 'ok',
        route: null,
        correlationId: c.correlationId,
      });
    }
    const p = o.position;
    if (p) {
      events.push({
        at: p.openedAt,
        kind: 'position',
        title: `Position #${p.id} opened`,
        detail: `${p.direction} ${p.openLots} lots @ ${p.averageEntryPrice}${p.brokerPositionId ? ` · ticket ${p.brokerPositionId}` : ''}`,
        tone: 'ok',
        route: ['/positions', p.id],
        correlationId: null,
      });
      for (const e of p.events) {
        if (e.state === 'Opened') continue;
        events.push({
          at: e.at,
          kind: 'position',
          title: `Position #${p.id}: ${e.state}`,
          detail: e.detail,
          tone: e.tone,
          route: ['/positions', p.id],
          correlationId: null,
        });
      }
      if (p.closedAt) {
        events.push({
          at: p.closedAt,
          kind: 'position',
          title: `Position #${p.id} closed`,
          detail: `realised P&L ${p.realizedPnL}`,
          tone: p.realizedPnL >= 0 ? 'ok' : 'bad',
          route: ['/positions', p.id],
          correlationId: null,
        });
      }
    }
  }
  events.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const v = signal.verdict;
  events.push({
    at: v.at ?? events[events.length - 1].at,
    kind: 'terminal',
    title: `Ends: ${stateLabel(v.state)}`,
    detail: v.summary,
    tone: v.tone,
    route: v.positionId ? ['/positions', v.positionId] : v.orderId ? ['/orders', v.orderId] : null,
    correlationId: null,
  });
  return events;
}

/** True when the headline explains a strategy that is not producing trades. */
export function isBlockedState(state: string | null | undefined): boolean {
  return [
    'NotRunning',
    'EvaluationFailing',
    'MissingInputs',
    'BlockedBeforeSignal',
    'Rejected',
    'Blocked',
    'Expired',
    'Cancelled',
  ].includes(state ?? '');
}

/** The page's sentence for a refused or failed trace. */
export function refusalText(
  code: string | null | undefined,
  message: string | null | undefined,
): string {
  if (code === '-403') return `You may not see this trace: ${message ?? 'permission refused'}`;
  if (code === '-14') return message ?? 'Not found.';
  return message ?? 'The trace could not be loaded.';
}

/** "Showing 5 of 132 signals" / "Showing signal #12 only". */
export function scopeText(trace: StrategyTrace): string {
  if (trace.focusOrderId) return `Showing the chain of order #${trace.focusOrderId} only.`;
  if (trace.focusSignalId) return `Showing signal #${trace.focusSignalId} only.`;
  if (trace.totalSignals === 0) return 'This strategy has no signals yet.';
  return `Showing the newest ${trace.signals.length} of ${trace.totalSignals} signal(s).`;
}
