import { DestroyRef, Injectable, inject, signal } from '@angular/core';
import { map, Subscription, type Observable } from 'rxjs';

import type { OrderDto, PositionDto, TradeSignalDto } from '@core/api/api.types';

import { msOf } from './trade-inspector-format';
import { scopedTimeline } from '../inspector/scoped-timeline';
import { TradeInspectorReads } from './trade-inspector-reads.service';
import {
  emptyEvidence,
  ok,
  unavailable,
  type ReadState,
  type TradeEvidence,
  type TradeInspectorSubject,
} from './trade-inspector.types';

const DAY = 86_400_000;

/** Check the returned identity before publishing evidence or following a
 * link from it. A mismatched record must never become a new source of IDs. */
function matching<T>(
  read: Observable<ReadState<T>>,
  belongs: (data: T) => boolean,
): Observable<ReadState<T>> {
  return read.pipe(
    map((answer) =>
      answer.state === 'ok' && !belongs(answer.data)
        ? unavailable('hidden', 'Record unavailable for this trade')
        : answer,
    ),
  );
}

/**
 * Loads the evidence for one subject, read by read, into `evidence` — each read lands as it answers, so a slow or
 * failing one never blanks another. Reads follow the recorded links only: position → its opening order → the order's
 * signal → the signal's story, rejections, regime record, model; the order → its SX-5 chain and timing; the strategy →
 * its dossier AS OF the decision and the timeline around the trade. A link that is not recorded is `not-linked`; a read
 * a source has no record for is `not-applicable`. Opening another subject (or closing) discards every answer still in
 * flight for the previous one (NFR-CH06). Provide it per inspector component.
 */
@Injectable()
export class TradeInspectorLoader {
  private readonly reads = inject(TradeInspectorReads);
  readonly evidence = signal<TradeEvidence>(emptyEvidence());
  private subs = new Subscription();
  private gen = 0;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.close());
  }

  close(): void {
    this.gen++;
    this.subs.unsubscribe();
    this.subs = new Subscription();
  }

  open(subject: TradeInspectorSubject, nowMs = Date.now()): void {
    this.close();
    const gen = this.gen;
    this.evidence.set(emptyEvidence());
    const flow = new Flow(
      this.reads,
      subject,
      nowMs,
      (key, value) => {
        if (gen !== this.gen) return;
        this.evidence.update((e) => ({ ...e, [key]: value }));
      },
      (s) => this.subs.add(s),
    );
    flow.start();
  }
}

type Setter = <K extends keyof TradeEvidence>(key: K, value: TradeEvidence[K]) => void;

/** One subject's read graph. */
class Flow {
  private positionAccount?: number;
  constructor(
    private readonly reads: TradeInspectorReads,
    private readonly subject: TradeInspectorSubject,
    private readonly nowMs: number,
    private readonly set: Setter,
    private readonly keep: (s: Subscription) => void,
  ) {}

  private run<K extends keyof TradeEvidence, T>(
    key: K,
    read: Observable<ReadState<T>>,
    settled?: (data: T | null) => void,
  ): void {
    let done = false;
    this.keep(
      read.subscribe((s) => {
        this.set(key, s as unknown as TradeEvidence[K]);
        if (done || s.state === 'loading') return;
        done = true;
        settled?.(s.state === 'ok' ? s.data : null);
      }),
    );
  }

  private none(
    keys: readonly (keyof TradeEvidence)[],
    reason: 'not-linked' | 'not-applicable',
    text: string,
  ) {
    for (const k of keys) this.set(k, unavailable(reason, text) as never);
  }

  start(): void {
    const s = this.subject;
    if (s.source === 'simulation' || s.source === 'replay') {
      const text =
        s.source === 'replay'
          ? 'Bar Replay trades exist only in this browser'
          : 'a simulated trade has no engine record';
      this.none(
        [
          'position',
          'lifecycle',
          'order',
          'orderTiming',
          'chain',
          'signal',
          'story',
          'rejections',
          'regime',
          'model',
          'dossier',
          'decisionRecord',
          'competitors',
        ],
        'not-applicable',
        text,
      );
      if (s.source === 'simulation' && s.timelineFillId && s.strategyId != null)
        this.timeline(s.strategyId, s.tester?.entry.timeMs ?? null, s.tester?.exit?.timeMs ?? null);
      else this.none(['timeline'], 'not-applicable', text);
      return;
    }
    if (s.source === 'paper') {
      this.none(
        ['position', 'lifecycle', 'order', 'orderTiming', 'chain'],
        'not-applicable',
        'a paper execution has no broker order or position',
      );
      const entry = msOf(s.paper?.entryAt);
      const exit = msOf(s.paper?.closedAt);
      this.signalStage(s.signalId ?? null, null, entry, exit);
      return;
    }
    // An engine position or order.
    if (s.positionId != null)
      this.run(
        'position',
        matching(
          this.reads.position(s.positionId),
          (p) =>
            p.id === s.positionId &&
            p.symbol?.toUpperCase() === s.symbol.toUpperCase() &&
            (s.accountId == null || p.tradingAccountId === s.accountId),
        ),
        (p) => this.afterPosition(p),
      );
    else {
      this.none(['position', 'lifecycle'], 'not-linked', 'no position is linked to this fill');
      this.afterPosition(null);
    }
  }

  private afterPosition(p: PositionDto | null): void {
    const s = this.subject;
    this.positionAccount = p?.tradingAccountId;
    if (p) this.run('lifecycle', this.reads.lifecycle(p.id));
    else if (s.positionId != null)
      this.none(['lifecycle'], 'not-linked', 'the position was not read');
    const orderId = p?.openOrderId ?? s.orderId ?? null;
    const entry = msOf(p?.openedAt);
    const exit = msOf(p?.closedAt);
    if (orderId === null) {
      this.none(['order', 'orderTiming', 'chain'], 'not-linked', 'no opening order is linked');
      this.signalStage(s.signalId ?? null, null, entry, exit);
      return;
    }
    const account = s.accountId ?? p?.tradingAccountId;
    this.run(
      'orderTiming',
      matching(this.reads.orderTiming(orderId), (timing) => timing.orderId === orderId),
    );
    this.run(
      'chain',
      matching(
        this.reads.chain(orderId),
        ({ chain }) =>
          chain?.orderId === orderId && (account == null || chain.tradingAccountId === account),
      ),
    );
    this.run(
      'order',
      matching(
        this.reads.order(orderId),
        (order) =>
          order.id === orderId &&
          order.symbol?.toUpperCase() === s.symbol.toUpperCase() &&
          (account == null || order.tradingAccountId === account),
      ),
      (o) =>
        this.signalStage(
          o?.tradeSignalId ?? s.signalId ?? null,
          o,
          entry ?? msOf(o?.filledAt),
          exit,
        ),
    );
  }

  private signalStage(
    signalId: number | null,
    order: OrderDto | null,
    entryMs: number | null,
    exitMs: number | null,
  ): void {
    if (signalId === null) {
      this.none(
        ['signal', 'story', 'rejections', 'regime', 'model', 'decisionRecord', 'competitors'],
        'not-linked',
        'no signal is linked to this trade',
      );
      this.strategyStage(
        this.subject.strategyId ?? order?.strategyId ?? null,
        null,
        entryMs,
        exitMs,
      );
      return;
    }
    this.run('story', this.reads.story(signalId));
    this.run('rejections', this.reads.rejections(signalId));
    this.run('signal', this.reads.signal(signalId), (sig) =>
      this.afterSignal(sig, order, entryMs, exitMs),
    );
  }

  private afterSignal(
    sig: TradeSignalDto | null,
    order: OrderDto | null,
    entryMs: number | null,
    exitMs: number | null,
  ): void {
    const decided = msOf(sig?.generatedAt);
    if (sig && decided !== null) this.run('regime', this.reads.regime(sig.id, decided));
    else this.none(['regime'], 'not-linked', 'the signal’s decision time was not read');
    if (sig?.mlModelId != null) this.run('model', this.reads.model(sig.mlModelId));
    else
      this.none(
        ['model'],
        sig ? 'not-applicable' : 'not-linked',
        sig ? 'no model scored this signal' : 'the signal was not read',
      );
    if (sig) {
      this.run('decisionRecord', this.reads.decisionRecord());
      this.run('competitors', this.reads.competitors());
    } else this.none(['decisionRecord', 'competitors'], 'not-linked', 'the signal was not read');
    this.strategyStage(
      this.subject.strategyId ?? order?.strategyId ?? sig?.strategyId ?? null,
      decided,
      entryMs,
      exitMs,
    );
  }

  private strategyStage(
    strategyId: number | null,
    decidedMs: number | null,
    entryMs: number | null,
    exitMs: number | null,
  ): void {
    if (strategyId === null) {
      this.none(['dossier', 'timeline'], 'not-linked', 'no strategy is recorded for this trade');
      return;
    }
    // As of the decision (else the entry): never what the strategy is now.
    const asOf = decidedMs ?? entryMs;
    if (asOf !== null) this.run('dossier', this.reads.dossier(strategyId, asOf));
    else this.none(['dossier'], 'not-linked', 'the decision time is not recorded');
    this.timeline(strategyId, entryMs ?? decidedMs, exitMs);
  }

  private timeline(strategyId: number, entryMs: number | null, exitMs: number | null): void {
    if (entryMs === null) {
      this.none(['timeline'], 'not-linked', 'the entry time is not recorded');
      return;
    }
    const from = entryMs - 2 * DAY;
    const to = Math.min(this.nowMs, Math.max(exitMs ?? entryMs, entryMs) + 2 * DAY);
    const account = this.subject.accountId ?? this.positionAccount;
    const accounts = new Set(this.subject.timelineAccounts ?? (account != null ? [account] : []));
    const timeline = matching(
      this.reads.timeline(strategyId, from, Math.max(to, entryMs + 1)),
      (row) =>
        row.strategyId === strategyId &&
        row.symbol?.toUpperCase() === this.subject.symbol.toUpperCase(),
    );
    this.run(
      'timeline',
      timeline.pipe(
        map((answer) => {
          if (answer.state !== 'ok') return answer;
          const scoped = scopedTimeline(answer.data, accounts);
          // The comparison follows a graph keyed only by raw fill ID.
          return scoped.ambiguous
            ? unavailable('failed', 'Timeline comparison unavailable · ambiguous fill IDs')
            : ok(scoped.timeline);
        }),
      ),
    );
  }
}
