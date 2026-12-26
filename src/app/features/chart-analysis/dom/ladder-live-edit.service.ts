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
 * - An OCO pair whose creation got no answer blocks another one until the open pairs have been read twice more (the
 *   engine takes no submission id for a pair, so a repeat could create it twice).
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

  /** OCO creations of unknown outcome: list key → the record, and the reads of the open pairs still to complete. */
  private readonly ocoCreates = signal<ReadonlyMap<string, { cid: string; reads: number }>>(
    new Map(),
  );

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
      this.ocoCreates.set(new Map());
    }
    this.identity = id;
  }

  /**
   * One read of an account's orders on a symbol has COMPLETED. `openOco` = the pairs it lists as open, null when that
   * part of the read failed.
   */
  noteRead(listKey: string, openOco: ReadonlySet<number> | null): void {
    const n = (this.reads.get(listKey) ?? 0) + 1;
    this.reads.set(listKey, n);
    const list = this.pending();
    const kept = list.filter((p) => p.listKey !== listKey || !holdReleased(p, n));
    if (kept.length !== list.length) this.pending.set(kept);
    if (!openOco) return;
    this.countOcoCreateRead(listKey);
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

  /** Why another OCO pair may not be sent for this account and symbol yet, or null. */
  ocoCreateBlock(listKey: string): string | null {
    return this.ocoCreates().has(listKey)
      ? 'The outcome of the last OCO pair is unknown: wait until the working orders have been read again, then check them before sending another.'
      : null;
  }

  /** A pair was sent and got no answer: remembered here, so closing the panel does not forget it. */
  ocoCreateUnknown(
    listKey: string,
    cid: string,
    what: { text: string; account: string; real: boolean },
  ): void {
    this.ocoCreates.update((m) => new Map(m).set(listKey, { cid, reads: 2 }));
    this.addRecord({
      ...what,
      correlationId: cid,
      state: 'unknown',
      detail: null,
      note: 'Outcome unknown · the pair may or may not have been created: check the working orders before sending it again',
      at: Date.now(),
    });
  }

  /** The late answer to an unknown creation. */
  ocoCreateAnswered(listKey: string, cid: string, created: boolean, message: string): void {
    if (this.ocoCreates().get(listKey)?.cid === cid)
      this.ocoCreates.update((m) => {
        const next = new Map(m);
        next.delete(listKey);
        return next;
      });
    this.record(
      cid,
      created ? 'confirmed' : 'refused',
      message,
      created ? 'The engine answered late: the pair was created' : undefined,
    );
  }

  private countOcoCreateRead(listKey: string): void {
    const hold = this.ocoCreates().get(listKey);
    if (!hold) return;
    this.ocoCreates.update((m) => {
      const next = new Map(m);
      if (hold.reads > 1) next.set(listKey, { ...hold, reads: hold.reads - 1 });
      else next.delete(listKey);
      return next;
    });
    if (hold.reads <= 1)
      this.record(
        hold.cid,
        'unknown',
        null,
        'Outcome unknown · the working orders have been read again: check that the pair is not among them before sending it again',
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

function blockText(p: PendingChange, from: string): string {
  if (p.held)
    return `The outcome of the last change sent from ${from} for this order is unknown: it cannot be moved until its state has been read again twice.`;
  if (p.timedOut)
    return `A change sent from ${from} for this order is still queued for the EA. Dismiss it to stop waiting, then check the order.`;
  return `A change sent from ${from} for this order is still waiting for an answer.`;
}
