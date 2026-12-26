import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { setStorageIdentity } from '@core/storage/app-storage';
import {
  CANNOT_HOLD,
  HOLD_END_MS,
  NEW_ORDER_LIMIT_MS,
  NewOrderHolds,
  PAIR_LIST_LIMIT_MS,
  type NewOrderScope,
} from './new-order-holds';
import { fakeLocks } from './new-order-holds.testing';

const BUY: NewOrderScope = { listKey: '17|EURUSD', mode: 'Live', what: 'Buy' };
const SELL: NewOrderScope = { ...BUY, what: 'Sell' };
const OCO: NewOrderScope = { ...BUY, what: 'oco' };
const ADA = { userKey: 'u1', tenantId: 1 };
/** What a pair is held for: longer than the engine takes to give up a leg that was never stored (three minutes). */
const PAIR_LIMIT = 240_000;
const PREFIX = 'lascodia.u1.t1.chart.ladderNewOrder.v1.';

class MemoryStorage {
  readonly map = new Map<string, string>();
  get length() {
    return this.map.size;
  }
  key = (i: number) => [...this.map.keys()][i] ?? null;
  getItem = (k: string) => this.map.get(k) ?? null;
  setItem = (k: string, v: string) => void this.map.set(k, v);
  removeItem = (k: string) => void this.map.delete(k);
}

/** Each `new NewOrderHolds()` is a tab, or the same tab after a reload: they share only the browser's storage. */
describe('NewOrderHolds', () => {
  let store: MemoryStorage;
  const entries = () => [...store.map.keys()].filter((k) => k.includes('ladderNewOrder'));

  beforeEach(() => {
    vi.useFakeTimers();
    store = new MemoryStorage();
    vi.stubGlobal('localStorage', store);
    vi.stubGlobal('navigator', { locks: fakeLocks() });
    setStorageIdentity(ADA);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('two tabs sending at the same instant: one passes', async () => {
    const [a, b] = [new NewOrderHolds(), new NewOrderHolds()];
    const answers = await Promise.all([a.take(BUY, 'a'), b.take(BUY, 'b')]);
    expect(answers.filter((x) => x === null)).toHaveLength(1);
    expect(entries()).toHaveLength(1);
  });

  it('a pair and a single order in different tabs hold each other; a sell and a buy do not', async () => {
    const [a, b] = [new NewOrderHolds(), new NewOrderHolds()];
    expect(await a.take(BUY, 'a')).toBeNull();
    expect(await b.take(OCO, 'b')).toContain('The last Buy order');
    expect(await b.take(SELL, 'c')).toBeNull();
    expect(await b.take({ ...BUY, mode: 'Paper' }, 'd')).toBeNull();
    a.release('a');
    b.release('c');
    expect(b.block(OCO)).toBeNull();
  });

  it('stores no price, size or name', async () => {
    await new NewOrderHolds().take(BUY, 'a');
    expect(Object.keys(JSON.parse(store.map.get(`${PREFIX}a`)!)).sort()).toEqual([
      'listKey',
      'mode',
      'sentAt',
      'what',
    ]);
  });

  it('survives a reload, and ends after two reads that started after the limit', async () => {
    await new NewOrderHolds().take(OCO, 'a');
    const after = new NewOrderHolds();
    const sent = Date.now();
    expect(after.foreign()).toHaveLength(1);
    vi.advanceTimersByTime(PAIR_LIMIT + 1_000);
    expect(after.noteRead(OCO.listKey, true, sent + 1)).toEqual([]);
    expect(after.noteRead(OCO.listKey, true, Date.now())).toEqual([]);
    expect(after.noteRead(OCO.listKey, false, Date.now())).toEqual([]);
    expect(after.block(BUY)).toContain('in MT5');
    expect(after.noteRead(OCO.listKey, true, Date.now())).toHaveLength(1);
    expect(after.block(BUY)).toBeNull();
    expect(entries()).toEqual([]);
  });

  it('after a reload, a pair whose list cannot be read ends after ten minutes without a possible leg', async () => {
    await new NewOrderHolds().take(OCO, 'a');
    const after = new NewOrderHolds();
    const made = new Date(Date.now() + 1_000).toISOString();
    const old = new Date(Date.now() - 3_600_000).toISOString();
    const read = (created: string[]) =>
      after.noteRead(OCO.listKey, false, Date.now(), created).length;
    vi.advanceTimersByTime(PAIR_LIMIT);
    expect([read([old]), read([old])]).toEqual([0, 0]);
    expect(after.block(BUY)).toContain('list of pairs could not be read');
    vi.advanceTimersByTime(PAIR_LIST_LIMIT_MS);
    // A possible leg, or a time that cannot be read, starts the count again.
    expect([read([made]), read([old]), read(['?']), read([old]), read([old])]).toEqual([
      0, 0, 0, 0, 1,
    ]);
    expect(after.block(BUY)).toBeNull();
  });

  it('storage cleared under a tab: its own hold stays', async () => {
    const a = new NewOrderHolds();
    await a.take(BUY, 'a');
    store.map.clear();
    expect(a.block(BUY)).not.toBeNull();
  });

  it.each([
    ['another person', { userKey: 'u2', tenantId: 1 }],
    ['another organisation', { userKey: 'u1', tenantId: 2 }],
  ])('%s sees and holds nothing of it, in the same tab or a new one', async (_, who) => {
    const a = new NewOrderHolds();
    await a.take(BUY, 'a');
    setStorageIdentity(who);
    for (const tab of [a, new NewOrderHolds()]) {
      expect(tab.block(BUY)).toBeNull();
      expect(tab.foreign()).toEqual([]);
    }
    expect(await a.take(BUY, 'b')).toBeNull();
  });

  it('an identity change while waiting for the lock: refused, nothing written', async () => {
    const taking = new NewOrderHolds().take(BUY, 'a');
    setStorageIdentity({ userKey: 'u2', tenantId: 1 });
    expect(await taking).toContain('not sent');
    expect(entries()).toEqual([]);
  });

  it.each([
    ['not JSON', '{oops'],
    ['null', 'null'],
    ['a missing field', '{"listKey":"17|EURUSD","what":"Buy"}'],
    ['a mark ahead of the clock', '{"unreadableSince":9e15}'],
  ])(
    'an unreadable entry (%s) may have been a pair: it holds new orders four minutes from when it was seen',
    async (_, text) => {
      store.map.set(`${PREFIX}x`, text);
      const why = new NewOrderHolds().block(BUY);
      for (const words of ['earlier order', 'could not be read', 'four minutes', 'in MT5'])
        expect(why).toContain(words);
      vi.advanceTimersByTime(PAIR_LIMIT - 1);
      // A reload does not start the four minutes again.
      const after = new NewOrderHolds();
      expect(await after.take(SELL, 's')).toContain('could not be read');
      vi.advanceTimersByTime(1);
      expect(after.block(BUY)).toBeNull();
      expect(entries()).toEqual([]);
    },
  );

  it('newer orders keep a pair held while its list cannot be read, but never past an hour', async () => {
    await new NewOrderHolds().take(OCO, 'a');
    const after = new NewOrderHolds();
    for (let at = 0; at < HOLD_END_MS - 60_000; at += 60_000) {
      vi.advanceTimersByTime(60_000);
      after.noteRead(OCO.listKey, false, Date.now(), [new Date().toISOString()]);
    }
    expect(after.block(BUY)).toContain('list of pairs could not be read');
    expect(after.endOverdue()).toEqual([]);
    vi.advanceTimersByTime(60_000);
    expect(after.block(BUY)).toBeNull();
    expect(after.endOverdue().map((h) => h.cid)).toEqual(['a']);
    expect(entries()).toEqual([]);
  });

  it.each([
    ['a single order', BUY, NEW_ORDER_LIMIT_MS, 'two minutes'],
    ['a pair', OCO, PAIR_LIMIT, 'four minutes'],
  ])(
    '%s is held to its own limit, which is said, and may be cleared by hand only after it',
    async (_, order, limit, words) => {
      const a = new NewOrderHolds();
      await a.take(order, 'a');
      expect(a.block(BUY)).toContain(`held for ${words}`);
      vi.advanceTimersByTime(limit - 1);
      expect(a.noteRead(order.listKey, true, Date.now())).toEqual([]);
      expect(a.noteRead(order.listKey, true, Date.now())).toEqual([]);
      expect(a.block(BUY)).toContain('has not been answered yet');
      expect(a.clearable()).toEqual([]);
      vi.advanceTimersByTime(1);
      expect(a.block(BUY)).toContain('never answered');
      expect(a.clearable().map((h) => h.cid)).toEqual(['a']);
    },
  );

  it('cleared by hand in either tab, it is gone in both, and the marker goes after an hour', async () => {
    const [a, b] = [new NewOrderHolds(), new NewOrderHolds()];
    for (const [i, tab] of [a, b].entries()) {
      expect(await a.take(OCO, `x${i}`)).toBeNull();
      a.sendEnded(`x${i}`);
      vi.advanceTimersByTime(PAIR_LIMIT);
      tab.clearByHand(`x${i}`);
      expect([a.block(BUY), b.block(BUY)]).toEqual([null, null]);
    }
    expect(a.takeClearedElsewhere()).toEqual(['x1']);
    expect(a.takeClearedElsewhere()).toEqual([]);
    expect(entries()).toHaveLength(2);
    vi.advanceTimersByTime(HOLD_END_MS);
    b.block(BUY);
    expect(entries()).toEqual([]);
  });

  it('cleared in another tab while the request is open: the sending tab keeps its hold, also after a dropped connection', async () => {
    const [a, b] = [new NewOrderHolds(), new NewOrderHolds()];
    await a.take(OCO, 'x');
    vi.advanceTimersByTime(PAIR_LIMIT);
    b.clearByHand('x');
    expect(b.block(BUY)).toBeNull();
    expect(a.block(BUY)).toContain('never answered');
    vi.advanceTimersByTime(1);
    a.sendEnded('x');
    expect(a.block(BUY)).toContain('never answered');
    expect(a.takeClearedElsewhere()).toEqual([]);
    // Looked at again after the request ended.
    b.clearByHand('x');
    expect(a.block(BUY)).toBeNull();
  });

  it('a clock moved back: held for two minutes from then and two reads, in every tab', async () => {
    const a = new NewOrderHolds();
    await a.take(BUY, 'a');
    const b = new NewOrderHolds();
    vi.setSystemTime(Date.now() - 86_400_000);
    for (const tab of [a, b]) {
      expect(tab.block(SELL)).toBeNull();
      expect(tab.block(BUY)).toContain('has not been answered yet');
    }
    vi.advanceTimersByTime(NEW_ORDER_LIMIT_MS);
    for (const tab of [b, a]) {
      expect(tab.block(BUY)).toContain('read twice more');
      expect(tab.noteRead(BUY.listKey, true, Date.now())).toEqual([]);
      expect(tab.noteRead(BUY.listKey, true, Date.now())).toHaveLength(1);
      expect(tab.block(BUY)).toBeNull();
    }
  });

  it('released for another person: the entry goes from where it was saved', async () => {
    const a = new NewOrderHolds();
    await a.take(BUY, 'a');
    for (const who of [null, { userKey: 'u2', tenantId: 1 }]) {
      setStorageIdentity(who);
      expect(entries()).toHaveLength(1);
    }
    a.release('a');
    expect(entries()).toEqual([]);
  });

  describe('cannot hold, so may not send', () => {
    it('plain http', async () => {
      vi.stubGlobal('navigator', {});
      vi.stubGlobal('isSecureContext', false);
      expect(await new NewOrderHolds().take(BUY, 'a')).toBe(CANNOT_HOLD.http);
    });
    it('no locks', async () => {
      vi.stubGlobal('navigator', {});
      expect(await new NewOrderHolds().take(BUY, 'a')).toBe(CANNOT_HOLD.noLocks);
    });
    it('storage throws, or drops the write', async () => {
      const a = new NewOrderHolds();
      store.setItem = () => {
        throw new Error('quota');
      };
      expect(await a.take(BUY, 'a')).toBe(CANNOT_HOLD.storage);
      store.setItem = () => undefined;
      expect(await a.take(BUY, 'b')).toBe(CANNOT_HOLD.storage);
      expect(a.block(BUY)).toBeNull();
    });
    it('nobody signed in', async () => {
      setStorageIdentity(null);
      expect(await new NewOrderHolds().take(BUY, 'a')).toContain('not sent');
    });
    it('a lock that never comes: refused after 5 s', async () => {
      vi.stubGlobal('navigator', {
        locks: {
          request: (_: string, o: { signal: AbortSignal }) =>
            new Promise((_ok, fail) =>
              o.signal.addEventListener('abort', () => fail(new Error('aborted'))),
            ),
        },
      });
      const taking = new NewOrderHolds().take(BUY, 'a');
      await vi.advanceTimersByTimeAsync(5_000);
      expect(await taking).toContain('Close or reload the other tab');
    });
  });
});
