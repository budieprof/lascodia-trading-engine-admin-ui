import { Injectable, inject, signal } from '@angular/core';
import { firstValueFrom, type Observable } from 'rxjs';

import type { ResponseData } from '@core/api/api.types';
import { AuthService } from '@core/auth/auth.service';
import { NotificationService } from '@core/notifications/notification.service';
import { appStorage } from '@core/storage/app-storage';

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
import { ManualTradingService, ocoNotSettled } from '../trading/manual-trading.service';
import type { PendingChange } from '../trading/position-lines';
import { limitText, NewOrderHolds, type NewOrderHold, type NewOrderScope } from './new-order-holds';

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
  /** The working orders of this account and symbol are listed under the record. */
  listKey?: string;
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
 *   and symbol) for two minutes (a pair: four), and then until the orders were read twice more. Only the engine's own answer, in time
 *   or late, ends it sooner. These holds, and only these, survive a reload and reach other tabs (`NewOrderHolds`).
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

  private readonly newOrders = new NewOrderHolds();
  /** Records shown for holds this tab did not send (another tab, or before a reload). */
  private readonly foreign = new Set<string>();
  /** Holds a person who has looked in MT5 may clear by hand. */
  readonly clearable = signal<readonly { cid: string; text: string }[]>([], {
    equal: (a, b) => a.length === b.length && a.every((x, i) => x.cid === b[i].cid),
  });
  private describe: (accountId: number) => { account: string; real: boolean } = (id) => ({
    account: `Account #${id}`,
    real: false,
  });

  private readonly reads = new Map<string, number>();
  private identity: string | null = null;
  private attached = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  private polling = false;

  /** The panel is open with the switch on: follow what was sent. Returns the release. */
  attach(describe?: (accountId: number) => { account: string; real: boolean }): () => void {
    this.checkIdentity();
    if (describe) this.describe = describe;
    this.followHolds();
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

  /** Who is signed in, and where: compared before a late answer is shown to anyone. */
  identityKey(): string {
    return JSON.stringify([appStorage.namespace ?? null, this.auth.storageIdentity?.() ?? null]);
  }

  /** Another person or organisation signed in: nothing of the previous one is kept. */
  private checkIdentity(): void {
    const id = this.identityKey();
    if (this.identity !== null && this.identity !== id) {
      this.pending.set([]);
      this.records.set([]);
      this.reads.clear();
      this.foreign.clear();
      this.clearable.set([]);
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
    for (const h of this.newOrders.noteRead(listKey, openOco !== null, startedAt, created)) {
      this.foreign.delete(h.cid);
      this.record(
        h.cid,
        'unknown',
        null,
        h.pairListFailed
          ? 'No answer, and the list of pairs could not be read · check the working orders and positions in MT5 before sending it again'
          : `No clear answer within ${limitText(h.what)} · check the working orders and positions in MT5 before sending it again`,
      );
    }
    this.followHolds();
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
    return this.newOrders.block(order);
  }

  /**
   * Takes the hold BEFORE the request is made, for this and every other tab. The answer is why the order may not be
   * sent, or null.
   */
  holdNewOrder(order: NewOrderScope, cid: string): Promise<string | null> {
    return this.newOrders.take(order, cid);
  }

  /** The order's request is over, with or without an answer. */
  newOrderSendEnded(cid: string): void {
    this.newOrders.sendEnded(cid);
  }

  /** Never left the browser: nothing to wait for, and nothing to look for. */
  newOrderNotSent(cid: string): void {
    this.newOrders.release(cid);
    this.records.update((l) => l.filter((r) => r.correlationId !== cid));
  }

  /** A clear answer, in time or late: the hold ends, and the record of an unknown outcome is corrected. */
  newOrderAnswered(
    cid: string,
    res: Pick<ResponseData<unknown>, 'status' | 'message'> & { responseCode?: string | null },
  ): void {
    this.newOrders.release(cid);
    if (res.status)
      this.record(cid, 'confirmed', res.message, 'The engine answered late: it was created');
    else if (res.responseCode === '-202-approval')
      this.record(cid, 'skipped', res.message, 'Held for approval · nothing has been sent yet');
    else this.record(cid, 'refused', res.message);
  }

  /**
   * The pair failed or is not settled, and an order of it may still be working: the record says so and lists them.
   * `keepHold`: the first attempt may still be running, so a repeat stays blocked as after no answer.
   */
  pairFailed(
    cid: string,
    what: { text: string; account: string; real: boolean; listKey: string },
    note: string,
    keepHold = false,
  ): void {
    if (!keepHold) this.newOrders.release(cid);
    this.records.update((l) => l.filter((r) => r.correlationId !== cid));
    this.addRecord({
      ...what,
      correlationId: cid,
      state: 'unknown',
      detail: null,
      note,
      at: Date.now(),
    });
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

  /** Cleared by a person who looked in MT5, after its limit only. The record says so. */
  clearByHand(cid: string): void {
    const h = this.newOrders.clearable().find((x) => x.cid === cid);
    if (h) {
      this.newOrders.clearByHand(cid);
      this.foreign.delete(cid);
      if (!this.records().some((r) => r.correlationId === cid)) this.addHoldRecord(h);
      this.record(
        cid,
        'unverified',
        null,
        `Cleared by hand at ${utc(Date.now())} after checking MT5 · the engine never answered`,
      );
    }
    this.followHolds();
  }

  private followHolds(): void {
    this.showForeign();
    for (const cid of this.newOrders.takeClearedElsewhere())
      this.record(
        cid,
        'unverified',
        null,
        'Cleared by hand in another tab after checking MT5 · the engine never answered',
      );
    for (const h of this.newOrders.endOverdue()) {
      this.foreign.delete(h.cid);
      this.record(
        h.cid,
        'unknown',
        null,
        'No answer within an hour, so it no longer holds new orders · check the working orders and positions in MT5 before sending it again',
      );
    }
    this.clearable.set(this.newOrders.clearable().map((h) => ({ cid: h.cid, text: holdText(h) })));
  }

  /** Holds left by a reload or taken in another tab: shown once their answer is overdue, corrected when they end. */
  private showForeign(): void {
    const holds = this.newOrders.foreign();
    const now = Date.now();
    for (const h of holds) if (now - h.sentAt >= ANSWER_TIMEOUT_MS) this.showForeignHold(h);
    const open = new Set(holds.map((h) => h.cid));
    for (const cid of this.foreign)
      if (!open.has(cid)) {
        this.foreign.delete(cid);
        this.record(
          cid,
          'unverified',
          null,
          'Answered or cleared in another tab · check the working orders and positions',
        );
      }
  }

  private showForeignHold(h: NewOrderHold): void {
    // Once: a dismissed record does not come back.
    if (this.foreign.has(h.cid)) return;
    this.foreign.add(h.cid);
    this.addHoldRecord(h);
  }

  private addHoldRecord(h: NewOrderHold): void {
    this.newOrderUnknown(h.cid, {
      ...this.describe(Number(h.listKey.split('|')[0])),
      text: holdText(h),
    });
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

    const who = this.identityKey();
    let res: ResponseData<unknown> | null = null;
    try {
      const answer = firstValueFrom(request());
      try {
        res = await withinAnswerTime(answer);
      } catch (e) {
        if (e instanceof NoAnswer) this.followLate(sent, answer, who);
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
  private followLate(sent: SentChange, answer: Promise<ResponseData<unknown>>, who: string): void {
    const refused = (why: string) => {
      this.drop(sent.correlationId);
      this.record(sent.correlationId, 'refused', why);
      this.notify.warning(`${sent.label}: the engine answered late and refused it: ${why}`);
    };
    answer
      .then(
        (res) => {
          if (who !== this.identityKey() || typeof res?.status !== 'boolean') return;
          const out = this.settle(sent, res);
          this.notify.warning(`The engine answered late. ${out.message}`);
        },
        (e: unknown) => {
          const why = definiteRefusal(e);
          if (why && who === this.identityKey()) refused(why);
        },
      )
      .finally(() => this.settledCount.update((n) => n + 1));
  }

  /** What a clear answer of the engine means for a sent change. */
  private settle(sent: SentChange, res: ResponseData<unknown>): LadderSendOutcome {
    const cid = sent.correlationId;
    // The pair's cancel is recorded and the engine keeps trying, but a leg still works: no refusal, and not done.
    const open = sent.target.startsWith('oco:') ? ocoNotSettled(res) : null;
    if (open) {
      this.hold(cid); // a held cancel never blocks another one
      this.record(cid, 'unknown', null, open);
      return { kind: 'accepted', message: `${sent.label}: ${open}`, check: true };
    }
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
    this.followHolds();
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

const utc = (at: number) => `${new Date(at).toISOString().slice(11, 19)} UTC`;
const holdText = (h: NewOrderHold) =>
  `${h.what === 'oco' ? 'OCO pair' : `${h.what} order`} on ${h.listKey.split('|')[1]} (${h.mode}), sent ${utc(h.sentAt)}`;

function blockText(p: PendingChange, from: string): string {
  if (p.held)
    return `The outcome of the last change sent from ${from} for this order is unknown: it cannot be moved until its state has been read again twice.`;
  if (p.timedOut)
    return `A change sent from ${from} for this order is still queued for the EA. Dismiss it to stop waiting, then check the order.`;
  return `A change sent from ${from} for this order is still waiting for an answer.`;
}
