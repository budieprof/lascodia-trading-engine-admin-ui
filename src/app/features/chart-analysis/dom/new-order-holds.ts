import { appStorage } from '@core/storage/app-storage';

/**
 * New orders sent from the ladder and not clearly answered, kept where a reload and the browser's other tabs see them.
 *
 * One entry per order in `appStorage`, so each belongs to one person in one organisation and nobody else ever reads it.
 * Checking for a conflict and writing the entry happen under one browser lock: two tabs cannot both pass. An entry says
 * what the order was and when it was sent, never a price or a size. Without storage or the lock a new order cannot be
 * held, so it is not sent; nothing but new orders asks this class anything.
 */

/** A new order without a clear answer may still be carried out for this long after it was sent (status 0 and 5xx too). */
export const NEW_ORDER_LIMIT_MS = 120_000;
/**
 * While the pair list cannot be read, a pair without an answer is held this long, and then only until two reads in a row
 * of the orders showed nothing that could be one of its legs.
 */
export const PAIR_LIST_LIMIT_MS = 600_000;
const REREADS = 2;
const PREFIX = 'lascodia.chart.ladderNewOrder.v1.';
/** The lock is only ever held for one check and one write: longer means another tab is stuck. */
const LOCK_WAIT_MS = 5_000;
/** Clocks do not run backwards by more than this; an entry from further ahead is not believed. */
const CLOCK_SLACK_MS = 5_000;

/** What a new order is: the orders of one account and symbol (`listKey`), live or paper, one side or a pair. */
export interface NewOrderScope {
  listKey: string;
  mode: 'Live' | 'Paper';
  what: 'Buy' | 'Sell' | 'oco';
}
export interface NewOrderHold extends NewOrderScope {
  cid: string;
  sentAt: number;
}
/** What this tab's reads since the limit say about one hold. */
interface Seen {
  /** Reads that could tell. */
  reads: number;
  /** A pair: the last read could not read the pair list. */
  pairListFailed: boolean;
  /** A pair: reads in a row without anything that could be a leg. */
  withoutLeg: number;
}
interface Unreadable {
  cid: string;
  unreadableSince: number;
}

/** A pair has a leg on either side, so it conflicts with every other order of its account, symbol and mode. */
const conflicts = (a: NewOrderScope, b: NewOrderScope) =>
  a.listKey === b.listKey &&
  a.mode === b.mode &&
  (a.what === b.what || a.what === 'oco' || b.what === 'oco');

const CANNOT_HOLD =
  'The order was not sent: this browser could not record it (storage or browser locks are unavailable), so a repeat could not be prevented. Cancelling, moving and closing still work. Use the MT5 terminal, or allow site storage and reload.';
const UNREADABLE_TEXT =
  'A record of an earlier order from the ladder could not be read, so new orders wait two minutes. Check the working orders and positions in MT5 before sending again.';

export class NewOrderHolds {
  /** This tab's own, with the identity they were sent under: they outlive storage being cleared under them. */
  private mine: readonly (NewOrderHold & { ns: string })[] = [];
  private readonly seen = new Map<string, Seen>();

  /** Why this order may not be sent yet, or null. */
  block(order: NewOrderScope): string | null {
    const { holds, unreadable } = this.read();
    const h = holds.find((x) => conflicts(x, order));
    if (!h) return unreadable ? UNREADABLE_TEXT : null;
    const last = h.what === 'oco' ? 'OCO pair' : `${h.what} order`;
    return Date.now() - h.sentAt < NEW_ORDER_LIMIT_MS
      ? `The last ${last} has not been answered yet and may still go through: wait for its answer before sending another. Without one, this is held for two minutes and then until the orders have been read twice more.`
      : this.seen.get(h.cid)?.pairListFailed
        ? 'The last OCO pair was never answered, and the list of pairs could not be read: check the working orders and positions in MT5. Another order can be sent once the list has been read twice, or ten minutes after the pair was sent if neither leg shows among the orders.'
        : `The last ${last} was never answered: check the working orders and positions in MT5. Another can be sent once the orders have been read twice more.`;
  }

  /** Takes the hold BEFORE the request is made. The answer is why the order may not be sent, or null. */
  async take(order: NewOrderScope, cid: string): Promise<string | null> {
    const ns = appStorage.namespace;
    const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
    if (!ns || !locks) return CANNOT_HOLD;
    const waiting = new AbortController();
    const timer = setTimeout(() => waiting.abort(), LOCK_WAIT_MS);
    try {
      return await locks.request(`${ns}chart.ladderNewOrder`, { signal: waiting.signal }, () => {
        if (appStorage.namespace !== ns) return CANNOT_HOLD;
        const why = this.block(order);
        if (why) return why;
        const { listKey, mode, what } = order;
        const hold = { listKey, mode, what, sentAt: Date.now() };
        const text = JSON.stringify(hold);
        appStorage.setItem(PREFIX + cid, text);
        if (appStorage.getItem(PREFIX + cid) !== text) return CANNOT_HOLD;
        this.mine = [...this.mine, { ...hold, cid, ns }];
        return null;
      });
    } catch {
      return CANNOT_HOLD;
    } finally {
      clearTimeout(timer);
    }
  }

  /** A clear answer, or the order never left the browser. */
  release(cid: string): void {
    const ns = this.mine.find((h) => h.cid === cid)?.ns;
    this.mine = this.mine.filter((h) => h.cid !== cid);
    this.seen.delete(cid);
    if (ns === undefined || ns === appStorage.namespace) appStorage.removeItem(PREFIX + cid);
  }

  /**
   * One read of the orders completed (`created` = when each order, manual signal and position in it was made). The
   * answer is the holds it ended.
   */
  noteRead(
    listKey: string,
    pairsRead: boolean,
    startedAt: number,
    created: readonly string[] = [],
  ): (NewOrderHold & { pairListFailed: boolean })[] {
    const done: (NewOrderHold & { pairListFailed: boolean })[] = [];
    for (const h of this.read().holds) {
      if (h.listKey !== listKey) continue;
      const pair = h.what === 'oco';
      const was = this.seen.get(h.cid) ?? { reads: 0, withoutLeg: 0 };
      const now: Seen = { ...was, pairListFailed: pair && !pairsRead };
      this.seen.set(h.cid, now);
      if (startedAt - h.sentAt < NEW_ORDER_LIMIT_MS) continue;
      if (!now.pairListFailed) now.reads++;
      now.withoutLeg = created.some((t) => madeSince(t, h.sentAt)) ? 0 : now.withoutLeg + 1;
      const overdue = Date.now() - h.sentAt >= PAIR_LIST_LIMIT_MS;
      if (now.reads >= REREADS) done.push({ ...h, pairListFailed: false });
      else if (now.pairListFailed && overdue && now.withoutLeg >= REREADS)
        done.push({ ...h, pairListFailed: true });
    }
    for (const h of done) this.release(h.cid);
    return done;
  }

  /** The holds this tab did not take: another tab's, or from before a reload. */
  foreign(): NewOrderHold[] {
    return this.read().holds.filter((h) => !this.mine.some((m) => m.cid === h.cid));
  }

  private read(): { holds: NewOrderHold[]; unreadable: boolean } {
    const ns = appStorage.namespace;
    if (!ns) return { holds: [], unreadable: false };
    const holds = new Map<string, NewOrderHold>();
    for (const h of this.mine) if (h.ns === ns) holds.set(h.cid, h);
    let unreadable = false;
    const keys: string[] = [];
    for (let i = 0; i < appStorage.length; i++) {
      const key = appStorage.key(i);
      if (key?.startsWith(PREFIX)) keys.push(key);
    }
    for (const key of keys) {
      const cid = key.slice(PREFIX.length);
      const text = appStorage.getItem(key);
      if (text === null || holds.has(cid)) continue;
      const entry = parse(cid, text);
      if ('sentAt' in entry) holds.set(cid, entry);
      else if (Date.now() - entry.unreadableSince >= NEW_ORDER_LIMIT_MS) appStorage.removeItem(key);
      else {
        unreadable = true;
        // Remember when it was first seen, or it would block for ever.
        const seen = JSON.stringify({ unreadableSince: entry.unreadableSince });
        if (text !== seen)
          try {
            appStorage.setItem(key, seen);
          } catch {
            /* storage is failing: `take` refuses new orders anyway */
          }
      }
    }
    return { holds: [...holds.values()], unreadable };
  }
}

function parse(cid: string, text: string): NewOrderHold | Unreadable {
  const now = Date.now();
  const past = (t: unknown): t is number =>
    typeof t === 'number' && Number.isFinite(t) && t > 0 && t <= now + CLOCK_SLACK_MS;
  try {
    const e = JSON.parse(text) as Record<string, unknown> | null;
    if (past(e?.['unreadableSince'])) return { cid, unreadableSince: e['unreadableSince'] };
    const listKey = e?.['listKey'];
    const mode = e?.['mode'];
    const what = e?.['what'];
    const sentAt = e?.['sentAt'];
    if (
      typeof listKey === 'string' &&
      /^\d+\|\S+$/.test(listKey) &&
      (mode === 'Live' || mode === 'Paper') &&
      (what === 'Buy' || what === 'Sell' || what === 'oco') &&
      past(sentAt)
    )
      return { cid, listKey, mode, what, sentAt };
  } catch {
    /* not JSON */
  }
  return { cid, unreadableSince: now };
}

/**
 * May this have been created by a request sent then? A leg's price can differ from what was asked (a move, rounding), so
 * only the time counts; a minute is allowed for clocks that differ, and a time that cannot be read counts as yes.
 */
function madeSince(createdAt: string, sentAt: number): boolean {
  const t = Date.parse(/(?:Z|[+-]\d\d:?\d\d)$/i.test(createdAt) ? createdAt : `${createdAt}Z`);
  return !(t < sentAt - 60_000);
}
