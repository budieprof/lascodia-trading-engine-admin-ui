import { appStorage } from '@core/storage/app-storage';

/**
 * New orders sent from the ladder and not clearly answered, kept where a reload and the browser's other tabs see them.
 *
 * One entry per order in `appStorage`, so each belongs to one person in one organisation and nobody else ever reads it.
 * Checking for a conflict and writing the entry happen under one browser lock: two tabs cannot both pass. An entry says
 * what the order was and when it was sent, never a price or a size. Without storage or the lock a new order cannot be
 * held, so it is not sent; nothing but new orders asks this class anything.
 *
 * Known limits: a browser may show another tab's write slightly late, even under the lock; and the order ticket neither
 * takes nor asks for these holds.
 */

/** A new order without a clear answer may still be carried out for this long after it was sent (status 0 and 5xx too). */
export const NEW_ORDER_LIMIT_MS = 120_000;
/** A pair longer: the engine may send for 60 s, and gives up a leg that was never stored only after three minutes. */
const PAIR_LIMIT_MS = 240_000;
const limitMs = (what: NewOrderScope['what']) =>
  what === 'oco' ? PAIR_LIMIT_MS : NEW_ORDER_LIMIT_MS;
/** The same limit in words. */
export const limitText = (what: NewOrderScope['what']) =>
  what === 'oco' ? 'four minutes' : 'two minutes';
/**
 * While the pair list cannot be read, a pair without an answer is held this long, and then only until two reads in a row
 * of the orders showed nothing that could be one of its legs.
 */
export const PAIR_LIST_LIMIT_MS = 600_000;
/** No hold outlives this, whatever could or could not be read. */
export const HOLD_END_MS = 3_600_000;
const REREADS = 2;
const PREFIX = 'lascodia.chart.ladderNewOrder.v1.';
/**
 * Left when a person clears a hold, so the tab that sent the order (it keeps its own hold in memory) lets go too, unless
 * its request was still open then: what the person saw in MT5 cannot include what that request may still do.
 */
const CLEARED = 'lascodia.chart.ladderNewOrderCleared.v1.';
/** The lock is only ever held for one check and one write: longer means another tab is stuck. */
const LOCK_WAIT_MS = 5_000;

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

const STILL = 'Cancelling, moving and closing still work.';
export const CANNOT_HOLD = {
  http: `The order was not sent: this page is open over plain http, where the browser cannot stop two tabs sending the same order. Open the console over https. ${STILL}`,
  noLocks: `The order was not sent: this browser cannot stop two tabs sending the same order (it has no browser locks). Use a current browser. ${STILL}`,
  busy: `The order was not sent: another tab of this console did not finish its own order in time. Close or reload the other tab, then try again. ${STILL}`,
  storage: `The order was not sent: this browser's storage is unavailable or full, so a repeat could not be prevented. Allow or free site storage and reload. ${STILL}`,
  identity: 'The order was not sent: the signed-in person or organisation changed.',
} as const;
/** It may have been a pair, so it holds as long as one. */
const UNREADABLE_TEXT =
  'A record of an earlier order from the ladder could not be read, so new orders wait four minutes. Check the working orders and positions in MT5 before sending again.';

export class NewOrderHolds {
  /** This tab's own, with the identity they were sent under: they outlive storage being cleared under them. */
  private mine: readonly (NewOrderHold & { ns: string; endedAt?: number })[] = [];
  private readonly seen = new Map<string, Seen>();
  /** This tab's own, cleared by hand in another tab and not yet told to the ladder. */
  private clearedElsewhere: string[] = [];
  /** Holds dated ahead of this computer's clock (it was set back): they count from when this tab noticed. */
  private readonly clamped = new Map<string, number>();

  /** Why this order may not be sent yet, or null. */
  block(order: NewOrderScope): string | null {
    const { holds, unreadable } = this.read();
    const h = holds.find((x) => conflicts(x, order) && Date.now() - x.sentAt < HOLD_END_MS);
    if (!h) return unreadable ? UNREADABLE_TEXT : null;
    const last = h.what === 'oco' ? 'OCO pair' : `${h.what} order`;
    return Date.now() - h.sentAt < limitMs(h.what)
      ? `The last ${last} has not been answered yet and may still go through: wait for its answer before sending another. Without one, this is held for ${limitText(h.what)} and then until the orders have been read twice more.`
      : this.seen.get(h.cid)?.pairListFailed
        ? 'The last OCO pair was never answered, and the list of pairs could not be read: check the working orders and positions in MT5. Another order can be sent once the list has been read twice, or ten minutes after the pair was sent if no newer order shows. If you have checked MT5, clear it below the ladder.'
        : `The last ${last} was never answered: check the working orders and positions in MT5. Another can be sent once the orders have been read twice more, or once you clear it below the ladder.`;
  }

  /** Takes the hold BEFORE the request is made. The answer is why the order may not be sent, or null. */
  async take(order: NewOrderScope, cid: string): Promise<string | null> {
    const ns = appStorage.namespace;
    const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
    if (!ns) return CANNOT_HOLD.identity;
    if (!locks)
      return globalThis.isSecureContext === false ? CANNOT_HOLD.http : CANNOT_HOLD.noLocks;
    const waiting = new AbortController();
    const timer = setTimeout(() => waiting.abort(), LOCK_WAIT_MS);
    let granted = false;
    try {
      return await locks.request(`${ns}chart.ladderNewOrder`, { signal: waiting.signal }, () => {
        granted = true;
        if (appStorage.namespace !== ns) return CANNOT_HOLD.identity;
        const why = this.block(order);
        if (why) return why;
        const { listKey, mode, what } = order;
        const hold = { listKey, mode, what, sentAt: Date.now() };
        const text = JSON.stringify(hold);
        appStorage.setItem(PREFIX + cid, text);
        if (appStorage.getItem(PREFIX + cid) !== text) return CANNOT_HOLD.storage;
        this.mine = [...this.mine, { ...hold, cid, ns }];
        return null;
      });
    } catch {
      if (granted) return CANNOT_HOLD.storage;
      return waiting.signal.aborted ? CANNOT_HOLD.busy : CANNOT_HOLD.noLocks;
    } finally {
      clearTimeout(timer);
    }
  }

  /** A clear answer, or the order never left the browser. Whoever is signed in now, it goes from where it was saved. */
  release(cid: string): void {
    const ns = this.mine.find((h) => h.cid === cid)?.ns;
    this.mine = this.mine.filter((h) => h.cid !== cid);
    this.seen.delete(cid);
    this.clamped.delete(cid);
    // A key that already names its owner is used as it is.
    appStorage.removeItem((ns ? PREFIX.replace('lascodia.', ns) : PREFIX) + cid);
  }

  /** The request is over, with or without an answer: from now on a clear in another tab counts here. */
  sendEnded(cid: string): void {
    this.mine = this.mine.map((h) => (h.cid === cid ? { ...h, endedAt: Date.now() } : h));
  }

  /** Cleared by a person who looked in MT5: in every tab but one whose request is still open. */
  clearByHand(cid: string): void {
    this.release(cid);
    try {
      appStorage.setItem(CLEARED + cid, String(Date.now()));
    } catch {
      /* another tab that sent it keeps its own hold, and its own button */
    }
  }

  /** This tab's own holds that were cleared by hand in another tab, told once. */
  takeClearedElsewhere(): string[] {
    this.read();
    return this.clearedElsewhere.splice(0);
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
      if (startedAt - h.sentAt < limitMs(h.what)) continue;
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

  /** Ends the holds that are an hour old, and says which. */
  endOverdue(): NewOrderHold[] {
    const done = this.read().holds.filter((h) => Date.now() - h.sentAt >= HOLD_END_MS);
    for (const h of done) this.release(h.cid);
    return done;
  }

  /** The holds past their limit: a person who has looked in MT5 may clear these. */
  clearable(): NewOrderHold[] {
    return this.read().holds.filter((h) => Date.now() - h.sentAt >= limitMs(h.what));
  }

  /** The holds this tab did not take: another tab's, or from before a reload. */
  foreign(): NewOrderHold[] {
    return this.read().holds.filter((h) => !this.mine.some((m) => m.cid === h.cid));
  }

  private read(): { holds: NewOrderHold[]; unreadable: boolean } {
    const ns = appStorage.namespace;
    if (!ns) return { holds: [], unreadable: false };
    const keys = appStorage.keys();
    for (const key of keys) {
      if (!key.startsWith(CLEARED)) continue;
      const cid = key.slice(CLEARED.length);
      const at = Number(appStorage.getItem(key));
      if (this.mine.some((h) => h.cid === cid && h.ns === ns && at >= (h.endedAt ?? Infinity))) {
        this.clearedElsewhere.push(cid);
        this.release(cid);
      }
      // By then the hold has ended in every tab.
      if (!(Date.now() - at < HOLD_END_MS)) appStorage.removeItem(key);
    }
    const holds = new Map<string, NewOrderHold>();
    for (const h of this.mine) if (h.ns === ns) holds.set(h.cid, this.clamp(h));
    let unreadable = false;
    for (const key of keys) {
      if (!key.startsWith(PREFIX)) continue;
      const cid = key.slice(PREFIX.length);
      const text = appStorage.getItem(key);
      if (text === null || holds.has(cid)) continue;
      const entry = parse(cid, text);
      if ('sentAt' in entry) holds.set(cid, this.clamp(entry));
      else if (Date.now() - entry.unreadableSince >= PAIR_LIMIT_MS) appStorage.removeItem(key);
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

  private clamp(h: NewOrderHold): NewOrderHold {
    const sentAt = Math.min(h.sentAt, this.clamped.get(h.cid) ?? Infinity);
    const now = Date.now();
    if (sentAt <= now) return sentAt === h.sentAt ? h : { ...h, sentAt };
    this.clamped.set(h.cid, now);
    return { ...h, sentAt: now };
  }
}

function parse(cid: string, text: string): NewOrderHold | Unreadable {
  const now = Date.now();
  const time = (t: unknown): t is number => typeof t === 'number' && Number.isFinite(t) && t > 0;
  try {
    const e = JSON.parse(text) as Record<string, unknown> | null;
    if (time(e?.['unreadableSince']))
      return { cid, unreadableSince: Math.min(e['unreadableSince'], now) };
    const listKey = e?.['listKey'];
    const mode = e?.['mode'];
    const what = e?.['what'];
    const sentAt = e?.['sentAt'];
    if (
      typeof listKey === 'string' &&
      /^\d+\|\S+$/.test(listKey) &&
      (mode === 'Live' || mode === 'Paper') &&
      (what === 'Buy' || what === 'Sell' || what === 'oco') &&
      time(sentAt)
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
