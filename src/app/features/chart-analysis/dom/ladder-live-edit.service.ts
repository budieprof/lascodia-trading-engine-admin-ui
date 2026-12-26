import { Injectable, inject, signal } from '@angular/core';
import { firstValueFrom, type Observable } from 'rxjs';

import type { ResponseData } from '@core/api/api.types';
import { AuthService } from '@core/auth/auth.service';
import { NotificationService } from '@core/notifications/notification.service';

import { ChartPendingService } from '../trading/chart-pending.service';
import {
  PENDING_POLL_MS,
  commandVerdict,
  editStateText,
  holdReleased,
  newlyTimedOut,
  unknownFailure,
  type EditRecord,
  type EditState,
} from '../trading/live-order-edit';
import { ManualTradingService } from '../trading/manual-trading.service';
import type { PendingChange } from '../trading/position-lines';

/** The switch: moving and cancelling from the ladder under the chart's live-edit rules. New orders are not affected. */
export const LADDER_LIVE_EDIT_SAFETY_FLAG = 'ladder-live-edit-safety';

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
    change: Pick<
      LadderPending,
      'correlationId' | 'kind' | 'refId' | 'price' | 'label' | 'target' | 'listKey'
    > & { ocoGroupId?: number | null },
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
    this.records.update((l) =>
      [
        { ...what, correlationId: cid, state: 'sending' as const, detail: null, at: Date.now() },
        ...l,
      ].filter((r, i) => i < 5 || UNRESOLVED.has(r.state)),
    );

    let res: ResponseData<unknown> | null;
    try {
      res = await firstValueFrom(request());
    } catch {
      res = null;
    }
    // No answer, or an answer that says neither yes nor no.
    if (typeof res?.status !== 'boolean') {
      const message = `The engine did not answer: the ${sent.kind === 'cancel' ? 'cancel' : 'move'} may or may not have been applied. Check the order before trying again.`;
      this.hold(cid);
      this.record(cid, 'unknown', message);
      this.notify.warning(`${what.text} · ${what.account}. ${message}`);
      return { kind: 'unknown', message };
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
        this.accepted(cid);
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
      this.accepted(cid);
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

  private accepted(cid: string): void {
    this.patch(cid, { sending: false, startedAt: Date.now() });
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
