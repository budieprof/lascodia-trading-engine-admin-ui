import { canSee, rulesFor, satisfies, type AccessSubject } from '@core/auth/route-access';

import { decisionMs } from './trade-inspector-model';
import { msOf } from './trade-inspector-format';
import {
  dataOf,
  type ReadState,
  type TradeEvidence,
  type TradeInspectorSubject,
} from './trade-inspector.types';

/**
 * C17: links from the inspector to the console pages that explain a trade further — the dossier, the signal (with its
 * account attempts and rejection reasons), signal internals, the execution investigation (SX-5 chain), the regime
 * record, the position, the order and the model — each by a RECORDED id and each checked against the console's route
 * table for the person (`canSee`). A link the person may not open names the key it needs; a record the engine hid
 * (`-14`) is not linked at all. Pure.
 */
export interface InspectorLink {
  readonly id: string;
  readonly label: string;
  /** The console path; null when the person may not open it or the record is hidden. */
  readonly url: string | null;
  readonly queryParams?: Readonly<Record<string, string>>;
  /** Why there is no link (words, never a blank). */
  readonly blocked?: string;
}

/** The keys of the rules the person fails, e.g. "needs smx.read". */
function needs(url: string, who: AccessSubject): string {
  const keys = [
    ...new Set(
      rulesFor(url)
        .filter((r) => !satisfies(r, who))
        .flatMap((r) => r.anyOf),
    ),
  ];
  return keys.length ? `needs ${keys.join(' or ')}` : 'not available to you';
}

export function inspectorLinks(
  subject: TradeInspectorSubject,
  ev: TradeEvidence,
  who: AccessSubject,
): InspectorLink[] {
  const out: InspectorLink[] = [];
  const add = (
    id: string,
    label: string,
    url: string,
    read?: ReadState<unknown>,
    queryParams?: Record<string, string>,
  ) => {
    if (read?.state === 'unavailable' && read.reason === 'hidden')
      out.push({ id, label, url: null, blocked: 'hidden from you or does not exist' });
    else if (!canSee(url, who)) out.push({ id, label, url: null, blocked: needs(url, who) });
    else if (read?.state === 'unavailable' && read.reason === 'not-entitled')
      out.push({ id, label, url: null, blocked: read.text });
    else out.push({ id, label, url, ...(queryParams ? { queryParams } : {}) });
  };
  if (subject.source === 'simulation' || subject.source === 'replay' || subject.cutMs != null)
    return out;
  const position = dataOf(ev.position);
  const order = dataOf(ev.order);
  const signal = dataOf(ev.signal);
  const strategyId = subject.strategyId ?? order?.strategyId ?? signal?.strategyId ?? null;
  const orderId = order?.id ?? position?.openOrderId ?? subject.orderId ?? null;
  const signalId = signal?.id ?? order?.tradeSignalId ?? subject.signalId ?? null;
  const decided = decisionMs(subject, ev);

  if (strategyId !== null) {
    // Use the same historical instant as the loader. An unqualified dossier
    // URL would show today's strategy revision for an earlier decision.
    const asOf =
      decided ?? msOf(subject.paper?.entryAt) ?? msOf(position?.openedAt) ?? msOf(order?.filledAt);
    if (asOf === null)
      out.push({
        id: 'dossier',
        label: 'Strategy dossier',
        url: null,
        blocked: 'decision and entry times unavailable',
      });
    else
      add(
        'dossier',
        decided !== null ? 'Strategy dossier at the decision' : 'Strategy dossier at entry',
        `/strategy-intelligence/dossier/strategies/${strategyId}`,
        ev.dossier,
        { asOf: new Date(asOf).toISOString() },
      );
  }
  if (signalId !== null) {
    add(
      'signal',
      'Signal, account attempts and rejection reasons',
      `/trade-signals/${signalId}`,
      ev.signal,
    );
    add('internals', 'Signal internals', '/trade-signals/internals');
  }
  if (orderId !== null) {
    add(
      'chain',
      'Execution investigation (SX-5 chain)',
      `/strategy-intelligence/execution/chains/${orderId}`,
      ev.chain,
    );
    add('order', 'Order', `/orders/${orderId}`, ev.order);
  }
  const positionId = position?.id ?? subject.positionId ?? null;
  if (positionId !== null) add('position', 'Position', `/positions/${positionId}`, ev.position);
  const regime = (dataOf(ev.regime) ?? []).find((r) => r.tradeSignalId === signalId);
  if (regime) add('regime', 'Regime record', `/strategy-intelligence/market/records/${regime.id}`);
  if (signal?.mlModelId != null) add('model', 'Model', `/ml-models/${signal.mlModelId}`, ev.model);
  return out;
}
