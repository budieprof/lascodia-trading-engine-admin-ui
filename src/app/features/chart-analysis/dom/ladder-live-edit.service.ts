import { Injectable, inject, signal } from '@angular/core';
import { firstValueFrom, type Observable } from 'rxjs';

import type { ResponseData } from '@core/api/api.types';
import { AuthService } from '@core/auth/auth.service';
import { NotificationService } from '@core/notifications/notification.service';

import { ChartPendingService } from '../trading/chart-pending.service';
import {
  PENDING_POLL_MS,
  commandVerdict,
  definiteRefusal,
  editStateText,
  holdReleased,
  newlyTimedOut,
  unknownFailure,
  type EditRecord,
  type EditState,
} from '../trading/live-order-edit';
import { ManualTradingService } from '../trading/manual-trading.service';
import type { PendingChange } from '../trading/position-lines';

/** The switch: the ladder under the chart's live-edit rules (moves, cancels) and the ticket's trade guard (new orders). */
export const LADDER_LIVE_EDIT_SAFETY_FLAG = 'ladder-live-edit-safety';

/**
 * The old ladder needs an explicit `false` (or `{ "enabled": false }`). A missing, misspelt or malformed rule means the
 * SAFE rules, so a broken `config.json` can never switch them off.
 */
export function ladderSafetyOn(rule: unknown): boolean {
  if (rule === false) return false;
  return !(rule && typeof rule === 'object' && (rule as { enabled?: unknown }).enabled === false);
}

/** A request unanswered for this long is treated as of unknown outcome (it is not aborted: it may still arrive). */
export const ANSWER_TIMEOUT_MS = 20_000;
/**
 * A new order without a clear answer may still be carried out: the engine can be working on a request whose connection
 * dropped or whose gateway gave up (status 0, 5xx). Re-reads of the orders prove nothing until this long after it was
 * sent; only the engine's own answer ends the hold sooner.
 */
export const NEW_ORDER_LIMIT_MS = 120_000;
/**
 * While the pair list cannot be read, a pair without an answer is held this long, and then only until two reads of the
 * orders showed nothing that could be one of its legs.
 */
export const PAIR_LIST_LIMIT_MS = 600_000;
export class NoAnswer extends Error {}
export function withinAnswerTime<T>(answer: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new NoAnswer('no answer in time')), ANSWER_TIMEOUT_MS);
  });
  return Promise.race([answer, late]).finally(() => clearTimeout(timer));
}

/** A change sent from the ladder and not settled yet. */
export interface LadderPending extends PendingChange {
  /** `order:{id}` or `oco:{id}`. */
  target: string;
  /** The orders list it belongs to (account and symbol): only reads of that list release a hold. */
  listKey: string;
  /** The request has not been answered. */
  sending?: boolean;
  /** When its outcome became unknown. */
  heldAt?: number;
}

export interface LadderRecord extends EditRecord {
  account: string;
  real: boolean;
  /** Replaces the state's standard words. */
  note?: string;
}

type SentChange = Pick<
  LadderPending,
  'correlationId' | 'kind' | 'refId' | 'price' | 'label' | 'target' | 'listKey'
>;

export type LadderSendOutcome =
  /** `check`: accepted, but the engine did not do what was asked (a pair that had already filled). */
  | { kind: 'accepted'; message: string; check: boolean }
  | { kind: 'blocked' | 'refused' | 'unknown'; message: string };

export const orderTarget = (id: number) => `order:${id}`;
export const ocoTarget = (id: number) => `oco:${id}`;
/** What a new order is: the orders of one account and symbol, live or paper, one side or a pair. */
export interface NewOrderScope {
  listKey: string;
  mode: 'Live' | 'Paper';
  what: 'Buy' | 'Sell' | 'oco';
}
interface NewOrderHold extends NewOrderScope {
  cid: string;
  sentAt: number;
  /** Completed re-reads still needed once the limit has passed. */
  reads: number;
  /** A pair only: the last read could not read the pair list. */
  pairListFailed?: boolean;
  /** A pair only: reads in a row since the limit without anything that could be a leg. */
  readsWithoutLeg?: number;
}
/** A pair has a leg on either side, so it conflicts with every other order of its account, symbol and mode. */
const conflicts = (a: NewOrderScope, b: NewOrderScope) =>
  a.listKey === b.listKey &&
  a.mode === b.mode &&
  (a.what === b.what || a.what === 'oco' || b.what === 'oco');
export const ordersListKey = (accountId: number, symbol: string) =>
  `${accountId}|${symbol.toUpperCase()}`;

/** A record that still needs the operator's eye (never pushed out of the list by newer ones). */
const UNRESOLVED: ReadonlySet<EditState> = new Set(['sending', 'waiting', 'unknown', 'timedOut']);
/** OCO states in which the pair is still being worked on. */
const OCO_OPEN: ReadonlySet<string> = new Set(['Active', 'Triggered', 'Cancelling']);

/**
 * What the ladder sent (order moves, cancels, OCO cancels) and where each one stands, behind
 * `ladder-live-edit-safety`. The rules are the chart's (`live-order-edit.ts`); this keeps the state outside the panel,
 * so closing and reopening the ladder does not forget an unanswered change.
 *
 * - One change per order at a time: a second send is refused before the request is made.
 * - "Accepted" is not "done": the change waits for the EA's answer (`position/command-status`).
 * - An unknown outcome is never reported as sent, refused or not sent. A MOVE is then blocked until the order's list
 *   has been read twice more; a CANCEL is not, because a person must always be able to cancel their own order (the
 *   engine refuses a second cancel of an order it is already cancelling).
 * - A new order without a clear answer blocks a repeat (another pair, or an order on the same side, of the same account
 *   and symbol, `conflicts`) for two minutes, and then until the orders were read twice more. Only the engine's own
 *   answer, in time or late, ends it sooner.
 */
@Injectable({ providedIn: 'root' })
export class LadderLiveEditService {
  private readonly trading = inject(ManualTradingService);
  private readonly notify = inject(NotificationService);
  private readonly auth = inject(AuthService);
  private readonly chart = inject(ChartPendingService);

  readonly pending = signal<readonly LadderPending[]>([]);
  readonly records = signal<readonly LadderRecord[]>([]);
  /** Counts settled changes: the panel re-reads its orders when it moves. */
  readonly settledCount = signal(0);

  /** New orders sent and not clearly answered. */
  private readonly newOrders = signal<readonly NewOrderHold[]>([]);

  private readonly reads = new Map<string, number>();
  private identity: string | null = null;
  private attached = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  private polling = false;

  /** The panel is open with the switch on: follow what was sent. Returns the release. */
  attach(): () => void {
    this.checkIdentity();
    if (++this.attached === 1) this.timer = setInterval(() => this.poll(), PENDING_POLL_MS);
    let released = false;
    return () => {
      if (released) return;
      released = true;
      if (--this.attached === 0 && this.timer !== null) {
        clearInterval(this.timer);
        this.timer = null;
      }
    };
  }

  /** Another person or organisation signed in: nothing of the previous one is kept. */
  private checkIdentity(): void {
    const id = JSON.stringify(this.auth.storageIdentity?.() ?? null);
    if (this.identity !== null && this.identity !== id) {
      this.pending.set([]);
      this.records.set([]);
      this.reads.clear();
      this.newOrders.set([]);
    }
    this.identity = id;
  }

  /**
   * One read of an account's orders on a symbol has COMPLETED. `openOco` = the pairs it lists as open, null when that
   * part of the read failed. A read that STARTED before a change became unknown says nothing about it.
   */
  noteRead(
    listKey: string,
    openOco: ReadonlySet<number> | null,
    startedAt = Date.now(),
    /** When each order, manual signal and position in the read was created. */
    created: readonly string[] = [],
  ): void {
    const n = (this.reads.get(listKey) ?? 0) + 1;
    this.reads.set(listKey, n);
    const list = this.pending().map((p) =>
      p.listKey === listKey && p.held && startedAt < (p.heldAt ?? 0)
        ? { ...p, held: { ...p.held, atRead: n } }
        : p,
    );
    this.pending.set(list);
    const kept = list.filter((p) => p.listKey !== listKey || !holdReleased(p, n));
    if (kept.length !== list.length) this.pending.set(kept);
    this.countNewOrderRead(listKey, openOco !== null, startedAt, created);
    if (!openOco) return;
    for (const p of kept)
      if (
        p.listKey === listKey &&
        !p.sending &&
        !p.held &&
        p.target.startsWith('oco:') &&
        !openOco.has(p.refId)
      ) {
        // No longer open is not proof of a cancel: a leg may have filled first.
        this.drop(p.correlationId);
        this.record(
          p.correlationId,
          'unverified',
          null,
          'The engine no longer lists the pair as open · check that no leg filled',
        );
      }
  }

  /** Why this order or pair may not be sent yet, or null. */
  newOrderBlock(order: NewOrderScope): string | null {
    const h = this.newOrders().find((x) => conflicts(x, order));
    if (!h) return null;
    const last = h.what === 'oco' ? 'OCO pair' : `${h.what} order`;
    return Date.now() - h.sentAt < NEW_ORDER_LIMIT_MS
      ? `The last ${last} has not been answered yet and may still go through: wait for its answer before sending another. Without one, this is held for two minutes and then until the orders have been read twice more.`
      : h.pairListFailed
        ? 'The last OCO pair was never answered, and the list of pairs could not be read: check the working orders and positions in MT5. Another order can be sent once the list has been read twice, or ten minutes after the pair was sent if neither leg shows among the orders.'
        : `The last ${last} was never answered: check the working orders and positions in MT5. Another can be sent once the orders have been read twice more.`;
  }

  /** Taken BEFORE the request is made, so closing and reopening the ladder does not forget it. */
  newOrderSent(order: NewOrderScope, cid: string): void {
    this.newOrders.update((l) => [...l, { ...order, cid, sentAt: Date.now(), reads: 2 }]);
  }

  /** Never left the browser: nothing to wait for, and nothing to look for. */
  newOrderNotSent(cid: string): void {
    this.newOrders.update((l) => l.filter((h) => h.cid !== cid));
    this.records.update((l) => l.filter((r) => r.correlationId !== cid));
  }

  /** A clear answer, in time or late: the hold ends, and the record of an unknown outcome is corrected. */
  newOrderAnswered(
    cid: string,
    res: Pick<ResponseData<unknown>, 'status' | 'message'> & { responseCode?: string | null },
  ): void {
    this.newOrders.update((l) => l.filter((h) => h.cid !== cid));
    if (res.status)
      this.record(cid, 'confirmed', res.message, 'The engine answered late: it was created');
    else if (res.responseCode === '-202-approval')
      this.record(cid, 'skipped', res.message, 'Held for approval · nothing has been sent yet');
    else this.record(cid, 'refused', res.message);
  }

  newOrderUnknown(cid: string, what: { text: string; account: string; real: boolean }): void {
    this.addRecord({
      ...what,
      correlationId: cid,
      state: 'unknown',
      detail: null,
      note: 'Outcome unknown · it may or may not have been created: check the working orders and positions before sending it again',
      at: Date.now(),
    });
  }

  private countNewOrderRead(
    listKey: string,
    pairsRead: boolean,
    startedAt: number,
    created: readonly string[],
  ): void {
    const list = this.newOrders();
    if (!list.some((h) => h.listKey === listKey)) return;
    const next = list.map((h) => {
      if (h.listKey !== listKey) return h;
      const pair = h.what === 'oco';
      const n = pair ? { ...h, pairListFailed: !pairsRead } : h;
      if (startedAt - h.sentAt < NEW_ORDER_LIMIT_MS) return n;
      if (!pair) return { ...n, reads: h.reads - 1 };
      return {
        ...n,
        reads: pairsRead ? h.reads - 1 : h.reads,
        readsWithoutLeg: created.some((t) => madeSince(t, h.sentAt))
          ? 0
          : (h.readsWithoutLeg ?? 0) + 1,
      };
    });
    const ended = (h: NewOrderHold) =>
      h.reads <= 0 ||
      (!!h.pairListFailed &&
        (h.readsWithoutLeg ?? 0) >= 2 &&
        Date.now() - h.sentAt >= PAIR_LIST_LIMIT_MS);
    this.newOrders.set(next.filter((h) => !ended(h)));
    for (const h of next.filter(ended))
      this.record(
        h.cid,
        'unknown',
        null,
        h.reads <= 0
          ? 'No answer within two minutes · check the working orders and positions in MT5 before sending it again'
          : 'No answer, and the list of pairs could not be read · check the working orders and positions in MT5 before sending it again',
      );
  }

  /** Why this order cannot be moved now, or null. */
  moveBlock(orderId: number, ocoGroupId: number | null): string | null {
    const mine = this.pending().find(
      (p) =>
        p.target === orderTarget(orderId) ||
        (ocoGroupId !== null && p.target === ocoTarget(ocoGroupId)),
    );
    if (mine) return blockText(mine, 'the ladder');
    const chart = this.chart
      .pending()
      .find(
        (p) =>
          p.refId === orderId &&
          (p.kind === 'orderEntry' ||
            p.kind === 'orderStop' ||
            p.kind === 'orderTarget' ||
            p.kind === 'cancel'),
      );
    return chart ? blockText(chart, 'the chart') : null;
  }

  /** Why a cancel of this order or pair would be a double send, or null. An unknown or timed-out one never blocks. */
  cancelBlock(target: string): string | null {
    const live = (p: PendingChange) => p.kind === 'cancel' && !p.held && !p.timedOut;
    if (this.pending().some((p) => p.target === target && live(p)))
      return 'A cancel has already been sent and is waiting for an answer.';
    if (this.chart.pending().some((p) => target === orderTarget(p.refId) && live(p)))
      return 'A cancel has already been sent from the chart and is waiting for the EA.';
    return null;
  }

  /** Sends one change, unless it would be a double send. The block is taken before the request is made. */
  async send(
    change: SentChange & { ocoGroupId?: number | null },
    what: { text: string; account: string; real: boolean },
    request: () => Observable<ResponseData<unknown>>,
  ): Promise<LadderSendOutcome> {
    const { ocoGroupId = null, ...sent } = change;
    const block =
      sent.kind === 'cancel'
        ? this.cancelBlock(sent.target)
        : this.moveBlock(sent.refId, ocoGroupId);
    if (block) return { kind: 'blocked', message: block };

    const cid = sent.correlationId;
    this.pending.update((l) => [...l, { ...sent, sending: true, startedAt: Date.now() }]);
    this.addRecord({
      ...what,
      correlationId: cid,
      state: 'sending',
      detail: null,
      at: Date.now(),
    });

    let res: ResponseData<unknown> | null = null;
    try {
      const answer = firstValueFrom(request());
      try {
        res = await withinAnswerTime(answer);
      } catch (e) {
        if (e instanceof NoAnswer) this.followLate(sent, answer);
        throw e;
      }
    } catch (e) {
      const why = definiteRefusal(e);
      if (why) {
        this.drop(cid);
        this.record(cid, 'refused', why);
        return { kind: 'refused', message: why };
      }
    }
    // No answer, or an answer that says neither yes nor no.
    if (typeof res?.status !== 'boolean') {
      const message = `The engine did not answer: the ${sent.kind === 'cancel' ? 'cancel' : 'move'} may or may not have been applied. Check the order before trying again.`;
      this.hold(cid);
      this.record(cid, 'unknown', message);
      this.notify.warning(`${what.text} · ${what.account}. ${message}`);
      return { kind: 'unknown', message };
    }
    return this.settle(sent, res);
  }

  /** The answer came after the change was given up as unknown: it is the truth now, whatever the ladder guessed. */
  private followLate(sent: SentChange, answer: Promise<ResponseData<unknown>>): void {
    const who = this.identity;
    const refused = (why: string) => {
      this.drop(sent.correlationId);
      this.record(sent.correlationId, 'refused', why);
      this.notify.warning(`${sent.label}: the engine answered late and refused it: ${why}`);
    };
    answer
      .then(
        (res) => {
          if (who !== this.identity || typeof res?.status !== 'boolean') return;
          const out = this.settle(sent, res);
          this.notify.warning(`The engine answered late. ${out.message}`);
        },
        (e: unknown) => {
          const why = definiteRefusal(e);
          if (why && who === this.identity) refused(why);
        },
      )
      .finally(() => this.settledCount.update((n) => n + 1));
  }

  /** What a clear answer of the engine means for a sent change. */
  private settle(sent: SentChange, res: ResponseData<unknown>): LadderSendOutcome {
    const cid = sent.correlationId;
    if (!res.status) {
      this.drop(cid);
      if (res.responseCode === '-202-approval') {
        const message =
          res.message || 'Held for approval: a second authorised person must approve it.';
        this.record(cid, 'skipped', message, 'Held for approval · nothing has been sent yet');
        return { kind: 'refused', message };
      }
      const message = res.message || 'The engine refused the change.';
      this.record(cid, 'refused', message);
      return { kind: 'refused', message };
    }
    const message = res.message || null;
    if (sent.target.startsWith('oco:')) {
      const status = (res.data as { status?: string } | null)?.status;
      if (status && !OCO_OPEN.has(status)) {
        this.drop(cid);
        this.record(
          cid,
          status === 'Cancelled' ? 'confirmed' : 'unverified',
          message,
          status === 'Cancelled'
            ? 'The engine reports the pair cancelled'
            : `The engine reports the pair as ${status} · check its orders and positions`,
        );
      } else {
        this.accepted(sent);
        this.record(
          cid,
          'waiting',
          message,
          'Accepted by the engine · waiting for the legs to be cancelled',
        );
      }
    } else if (res.responseCode === '01' || (sent.kind === 'cancel' && res.data === 'Cancelled')) {
      this.drop(cid);
      this.record(cid, 'savedEngine', message);
    } else {
      this.accepted(sent);
      this.record(cid, 'waiting');
    }
    const now = this.records().find((r) => r.correlationId === cid);
    return {
      kind: 'accepted',
      message: `${sent.label}: ${now ? this.stateText(now) : (message ?? 'accepted by the engine')}.`,
      check: now?.state === 'unverified',
    };
  }

  /** Dismissing a timed-out change stops waiting for it; a held one keeps its hold until its reads have happened. */
  dismiss(correlationId: string): void {
    const p = this.pending().find((x) => x.correlationId === correlationId);
    if (p?.sending) return;
    if (p && !p.held) this.drop(correlationId);
    this.records.update((l) => l.filter((r) => r.correlationId !== correlationId));
  }

  /** Where a record stands, in words about an order on the ladder. */
  stateText(r: LadderRecord): string {
    if (r.note) return r.note;
    if (r.state === 'unknown')
      return "Outcome unknown · the ladder re-reads the engine's record; check the order before trying again";
    if (r.state === 'refused')
      return "Refused · the ladder shows the engine's record, which may differ from the broker";
    return editStateText(r.state);
  }

  // ── Following ─────────────────────────────────────────────────────────────

  private poll(): void {
    this.checkIdentity();
    const now = Date.now();
    const expired = newlyTimedOut(
      this.pending().filter((p) => !p.sending),
      now,
    );
    if (expired.length > 0) {
      const ids = new Set(expired.map((p) => p.correlationId));
      this.pending.update((l) =>
        l.map((p) => (ids.has(p.correlationId) ? { ...p, timedOut: true } : p)),
      );
      for (const p of expired)
        this.record(
          p.correlationId,
          'timedOut',
          null,
          p.target.startsWith('oco:')
            ? 'The engine still lists the pair as open after two minutes · check its legs; you can cancel it again'
            : undefined,
        );
      this.notify.warning(
        'No answer from the EA within two minutes: a change sent from the ladder is still queued. Check the order.',
      );
    }
    if (this.polling) return;
    const live = this.pending().filter(
      (p) => !p.held && !p.sending && !p.target.startsWith('oco:'),
    );
    if (live.length === 0) return;
    this.polling = true;
    void Promise.all(live.map((p) => this.ask(p))).finally(() => (this.polling = false));
  }

  private async ask(p: LadderPending): Promise<void> {
    try {
      const res = await firstValueFrom(this.trading.commandStatus(p.correlationId));
      if (!this.pending().some((x) => x.correlationId === p.correlationId)) return;
      const v = commandVerdict(res, p.startedAt, Date.now());
      switch (v.kind) {
        case 'waiting':
          return;
        case 'engineOnly':
          this.drop(p.correlationId);
          this.record(p.correlationId, 'savedEngine');
          this.notify.warning(`${p.label}: saved in the engine (no broker order).`);
          break;
        case 'applied':
          this.drop(p.correlationId);
          this.record(p.correlationId, 'confirmed');
          this.notify.success(`${p.label}: confirmed by the EA.`);
          break;
        case 'failed': {
          const why = v.result?.trim() || null;
          // A failure without any reason is no refusal either.
          if (!why || unknownFailure(v.result)) {
            this.hold(p.correlationId);
            this.record(
              p.correlationId,
              'unknown',
              `The EA reported: ${why ?? 'a failure without a reason'}. Check the order before trying again.`,
            );
            this.notify.warning(`${p.label}: the outcome is unknown (${why ?? 'no reason'}).`);
          } else {
            this.drop(p.correlationId);
            this.record(p.correlationId, 'refused', why);
            this.notify.error(`${p.label}: the broker refused it: ${why}.`);
          }
        }
      }
      this.settledCount.update((n) => n + 1);
    } catch {
      /* the next poll asks again */
    }
  }

  private patch(cid: string, over: Partial<LadderPending>): void {
    this.pending.update((l) => l.map((p) => (p.correlationId === cid ? { ...p, ...over } : p)));
  }

  private accepted(sent: SentChange): void {
    // A late answer may find its hold already released: it is followed again.
    this.pending.update((l) => [
      ...l.filter((p) => p.correlationId !== sent.correlationId),
      { ...sent, startedAt: Date.now() },
    ]);
  }

  /** Newest first; a record that still needs the operator's eye is never pushed out by newer ones. */
  private addRecord(r: LadderRecord): void {
    this.records.update((l) => [r, ...l].filter((x, i) => i < 5 || UNRESOLVED.has(x.state)));
  }

  private hold(cid: string): void {
    const p = this.pending().find((x) => x.correlationId === cid);
    if (!p) return;
    this.patch(cid, {
      sending: false,
      heldAt: Date.now(),
      held: { list: 'orders', atRead: this.reads.get(p.listKey) ?? 0 },
    });
  }

  private drop(cid: string): void {
    this.pending.update((l) => l.filter((p) => p.correlationId !== cid));
  }

  private record(cid: string, state: EditState, detail: string | null = null, note?: string): void {
    this.records.update((l) =>
      l.map((r) => (r.correlationId === cid ? { ...r, state, detail, note, at: Date.now() } : r)),
    );
  }
}

/**
 * May this have been created by a request sent then? A leg's price can differ from what was asked (a move, rounding), so
 * only the time counts; a minute is allowed for clocks that differ, and a time that cannot be read counts as yes.
 */
function madeSince(createdAt: string, sentAt: number): boolean {
  const t = Date.parse(/(?:Z|[+-]\d\d:?\d\d)$/i.test(createdAt) ? createdAt : `${createdAt}Z`);
  return !(t < sentAt - 60_000);
}

function blockText(p: PendingChange, from: string): string {
  if (p.held)
    return `The outcome of the last change sent from ${from} for this order is unknown: it cannot be moved until its state has been read again twice.`;
  if (p.timedOut)
    return `A change sent from ${from} for this order is still queued for the EA. Dismiss it to stop waiting, then check the order.`;
  return `A change sent from ${from} for this order is still waiting for an answer.`;
}
