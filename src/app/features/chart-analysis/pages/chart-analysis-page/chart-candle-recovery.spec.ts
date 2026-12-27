import { signal } from '@angular/core';
import { describe, expect, it, vi } from 'vitest';
import { EPOCH_GRID, type BarGrid } from '../../datafeed/aggregate';
import type { Bar, SessionBar } from '../../datafeed/candle-feed.service';
import { CATCH_UP_SETTLE_MS, ChartCatchUp } from './chart-catch-up';
import { ChartSessionStore, type ChartSessionFeed } from './chart-session-store';

const H = 3_600_000;
const bar = (i: number): Bar => ({
  time: i * H,
  open: 1.123456789,
  high: 1.2,
  low: 1,
  close: 1.11,
  volume: 7.25,
  spreadPoints: 3,
});

function setup(readable = true, grid: BarGrid = EPOCH_GRID) {
  const access = { account: '7', reader: 'user@org1', allowed: true, replay: false, now: 3 * H };
  const host = { historyLoaded: vi.fn() };
  const replay = { shift: vi.fn() };
  const loadEvents = vi.fn();
  const extendCompareBars = vi.fn(async () => {});
  const feed = {
    invalidate: vi.fn(),
    getBars: vi.fn<ChartSessionFeed['getBars']>().mockResolvedValue({ bars: [bar(1)] }),
    sessionOf: () => null,
    gridOf: () => grid,
    minuteBarsSince: vi.fn<ChartSessionFeed['minuteBarsSince']>().mockResolvedValue(null),
    sessionTail: vi.fn<ChartSessionFeed['sessionTail']>().mockResolvedValue(null),
  };
  const store: ChartSessionStore = new ChartSessionStore({
    feed,
    host: () => host,
    replay: () => replay,
    loadEvents,
    extendCompareBars,
    recovery: !readable
      ? undefined
      : {
          scope: (): string | null =>
            access.allowed
              ? JSON.stringify([access.account, access.reader, store.symbol(), store.resolution()])
              : null,
          live: () => !access.replay,
          feedNow: () => access.now,
          failed: vi.fn(),
        },
  });
  const held = [bar(2), bar(3)];
  store.resumeHeld('EURUSD', '60', held, null);
  return { access, feed, host, store, held, replay, loadEvents, extendCompareBars };
}

describe('C39 scroll-back ownership', () => {
  it('leaves the next main load busy even on a refresh of the same series', async () => {
    const { store, feed, host, held, replay, loadEvents, extendCompareBars } = setup();
    const before = store.loadOlder();
    store.beginLoad('EURUSD', '60');
    await before;
    expect(store.loading()).toBe(true);
    expect(store.bars()).toBe(held);
    expect(host.historyLoaded).not.toHaveBeenCalled();
    expect(replay.shift).not.toHaveBeenCalled();
    expect(loadEvents).not.toHaveBeenCalled();
    expect(extendCompareBars).not.toHaveBeenCalled();
    expect(feed.getBars.mock.calls[0][5]?.aborted).toBe(true);
  });

  it.each(['symbol', 'interval', 'account', 'reader', 'permission'])(
    'drops a page after a change of %s before effects flush',
    async (change) => {
      const { access, store, held, host, replay, loadEvents, extendCompareBars } = setup();
      const before = store.loadOlder();
      if (change === 'symbol') store.symbol.set('USDJPY');
      if (change === 'interval') store.resolution.set('15');
      if (change === 'account') access.account = '99';
      if (change === 'reader') access.reader = 'user@org2';
      if (change === 'permission') access.allowed = false;
      await before;
      expect(store.bars()).toBe(held);
      expect(store.loading()).toBe(false);
      expect(host.historyLoaded).toHaveBeenCalledTimes(1);
      expect(replay.shift).not.toHaveBeenCalled();
      expect(loadEvents).not.toHaveBeenCalled();
      expect(extendCompareBars).not.toHaveBeenCalled();
    },
  );

  it('does not latch an empty page after A → B → A or release the new page early', async () => {
    const { store, feed, host, held } = setup();
    feed.getBars.mockResolvedValueOnce({ bars: [] });
    const first = store.loadOlder();
    store.beginLoad('GBPUSD', '60');
    store.resumeHeld('EURUSD', '60', held, null);
    const next = store.loadOlder();
    await Promise.all([first, next]);
    expect(store.historyComplete()).toBe(false);
    expect(host.historyLoaded).toHaveBeenCalledTimes(1);
    expect(store.bars()).toEqual([bar(1), ...held]);
  });

  it('releases an interrupted scroll once without another read on a scope change', async () => {
    const { store, host, feed, held } = setup();
    const first = store.loadOlder();
    store.cancelRecovery();
    expect(store.loading()).toBe(false);
    expect(feed.getBars.mock.calls[0][5]?.aborted).toBe(true);
    await first;
    expect(store.bars()).toBe(held);
    expect(host.historyLoaded).toHaveBeenCalledTimes(1);
    expect(feed.getBars).toHaveBeenCalledTimes(1);
  });

  it('keeps a replay head on its bar with duplicate historical rows and no timestamp changes', async () => {
    const { access, store, feed, held, replay, loadEvents, extendCompareBars } = setup();
    access.replay = true;
    feed.getBars.mockResolvedValueOnce({ bars: [bar(1), bar(1), bar(2)] });
    await store.loadOlder();
    expect(store.bars()).toEqual([bar(1), ...held]);
    expect(replay.shift).toHaveBeenCalledExactlyOnceWith(1);
    expect(loadEvents).toHaveBeenCalledExactlyOnceWith(true);
    expect(extendCompareBars).toHaveBeenCalledExactlyOnceWith(H);
  });

  it('refuses a history request before sending when access is missing', async () => {
    const { access, store, feed, host } = setup();
    access.allowed = false;
    await store.loadOlder();
    expect(feed.getBars).not.toHaveBeenCalled();
    expect(host.historyLoaded).toHaveBeenCalledTimes(1);
  });
});

function hold<T>() {
  let finish!: (rows: T) => void;
  const promise = new Promise<T>((resolve) => (finish = resolve));
  return { promise, finish };
}

const period = (i: number): SessionBar => ({ ...bar(i), closeTime: (i + 2) * H, forming: true });
function sessionGrid(readable = true) {
  const value = setup(readable);
  value.store.resolution.set('120');
  value.store.resumeHeld('EURUSD', '120', [period(2)], null);
  return value;
}

describe('C39 prices delivered before the main history page', () => {
  it.each(['1', '60', '120'])(
    'keeps the current minute on %s when the first response is behind the push',
    async (res) => {
      const { store, access, feed, held } = setup();
      const session = res === '120';
      const last = session ? period(2) : bar(2);
      store.resolution.set(res);
      store.beginLoad('EURUSD', res);
      access.now = 6 * H + 5_000;
      store.applyPrice(9, access.now - 6_000);
      store.applyPrice(1.15, access.now, { high: 7, low: 0.1 });
      await store.syncFormingBars(true);
      store.applyPrice(1.41, access.now + 100);
      store.applyPrice(0.82, access.now + 200);
      store.applyPrice(1.19, access.now + 300, { low: 1.12, high: 1.23 });
      store.applyPrice(6, access.now + 150);
      expect(store.bars()).toBe(held);
      feed.minuteBarsSince.mockResolvedValue([bar(3), bar(4), bar(5)]);
      feed.sessionTail.mockResolvedValue([
        { ...period(2), forming: false },
        { ...period(4), forming: false },
        period(6),
      ]);
      store.acceptBars('EURUSD', res, [last]);
      store.resetFormingState([last], res);
      await store.syncFormingBars();
      await Promise.resolve();
      expect(store.bars().at(-1)).toMatchObject({
        time: 6 * H,
        open: session ? bar(6).open : 1.15,
        high: 1.41,
        low: 0.82,
        close: 1.19,
      });
      expect(store.bars().map((b) => b.time)).toEqual(
        (session ? [2, 4, 6] : [2, 3, 4, 5, 6]).map((i) => i * H),
      );
      expect(feed.minuteBarsSince).toHaveBeenCalledTimes(session ? 0 : 1);
      expect(feed.sessionTail).toHaveBeenCalledTimes(session ? 1 : 0);
    },
  );

  it('keeps a newer print when the first session is still unknown during the follow-up', async () => {
    const { store, feed, access } = sessionGrid();
    store.beginLoad('EURUSD', '120');
    access.now = 6 * H + 500;
    await store.syncFormingBars(true);
    store.applyPrice(1.31, access.now);
    const response = hold<SessionBar[]>();
    feed.sessionTail.mockReturnValueOnce(response.promise);
    store.acceptBars('EURUSD', '120', [period(2)]);
    store.resetFormingState([period(2)], '120');
    const done = store.syncFormingBars();
    store.applyPrice(1.24, access.now + 100);
    response.finish([
      { ...period(2), forming: false },
      { ...period(4), forming: false },
      period(6),
    ]);
    await done;
    expect(store.bars().at(-1)).toMatchObject({ time: 6 * H, high: 1.31, close: 1.24 });
    expect(feed.sessionTail).toHaveBeenCalledOnce();
  });

  it.each(['cancel', 'refresh', 'stale', 'normal', 'replay', 'closed'])(
    'never replays an ineligible initial print on %s',
    async (why) => {
      const { store, access, feed } = setup();
      store.resolution.set('1');
      store.beginLoad('EURUSD', '1');
      access.now = 4 * H + 500;
      if (why !== 'normal') await store.syncFormingBars(true);
      if (why === 'replay') access.replay = true;
      store.applyPrice(9, access.now);
      access.replay = false;
      if (why === 'cancel') store.cancelLiveRecovery();
      if (why === 'refresh') store.beginLoad('EURUSD', '1');
      if (why === 'stale') access.now += 121_000;
      const last = bar(why === 'closed' ? 4 : 3);
      feed.minuteBarsSince.mockResolvedValue([]);
      store.acceptBars('EURUSD', '1', [last]);
      store.resetFormingState([last], '1');
      await Promise.resolve();
      expect(store.bars()).toEqual([last]);
    },
  );
});

describe('C39 real prices across hub settlement', () => {
  function reconnect(store: ChartSessionStore) {
    let hidden = false;
    let visibility: (() => void) | undefined;
    let fire: (() => void) | undefined;
    let read: Promise<void> | undefined;
    const hub = new ChartCatchUp(
      {
        hidden: () => hidden,
        onVisibility: (fn) => {
          visibility = fn;
          return () => {
            visibility = undefined;
          };
        },
        setTimeout: (fn, ms) => {
          expect(ms).toBe(CATCH_UP_SETTLE_MS);
          fire = fn;
          return 1;
        },
        clearTimeout: () => {
          fire = undefined;
        },
      },
      () => {
        read = store.syncFormingBars(true);
      },
      () => store.cancelLiveRecovery(hidden ? undefined : 'reconnect'),
    );
    const recovery = store['deps'].recovery;
    if (recovery) {
      const live = recovery.live;
      recovery.live = () => !hidden && live();
      recovery.settling = () => hub.settling;
    }
    return {
      hub,
      setHidden(value: boolean) {
        hidden = value;
        visibility?.();
      },
      async settle() {
        expect(fire).toBeDefined();
        fire!();
        await read;
        hub.dispose();
      },
    };
  }

  describe.each(['1', '60', '120', '240'] as const)('%s', (resolution) => {
    it.each(['before', 'after'])(
      'keeps the real price when the page lands %s the hubs settle',
      async (timing) => {
        const { store, access, feed } = setup();
        store.resolution.set(resolution);
        store.beginLoad('EURUSD', resolution);
        const session = Number(resolution) >= 120;
        const width = Number(resolution) * 60_000;
        const start = 8 * H;
        const page = [{ ...bar(7), time: start - width, ...(session ? { closeTime: start } : {}) }];
        const tail = { ...period(8), closeTime: start + width };
        feed.sessionTail.mockResolvedValue([tail]);
        feed.minuteBarsSince.mockResolvedValue([]);
        access.now = start + 10_000;

        const { hub, settle } = reconnect(store);
        store.applyPrice(1.36, access.now - 300);
        hub.reconnected('trading');
        store.applyPrice(0.9, access.now - 200);
        hub.reconnected('scripting');
        store.applyPrice(1.29, access.now - 100);
        if (timing === 'after') await settle();
        expect(feed.minuteBarsSince).not.toHaveBeenCalled();
        expect(feed.sessionTail).not.toHaveBeenCalled();
        store.acceptBars('EURUSD', resolution, page);
        store.resetFormingState(page, resolution);
        if (timing === 'before') {
          expect(feed.minuteBarsSince).not.toHaveBeenCalled();
          expect(feed.sessionTail).not.toHaveBeenCalled();
          await settle();
        } else await store.syncFormingBars();
        expect(store.bars().at(-1)).toMatchObject({
          time: start,
          high: 1.36,
          low: 0.9,
          close: 1.29,
        });
        expect(feed.sessionTail).toHaveBeenCalledTimes(session ? 1 : 0);
        expect(feed.minuteBarsSince).toHaveBeenCalledTimes(session ? 0 : 1);
        store.applyPrice(1.18, access.now);
        expect(store.bars().at(-1)?.close).toBe(1.18);
      },
    );
  });

  it.each(['1', '60', '120', '240'] as const)(
    'keeps only post-show prices when the %s page beats visibility recovery',
    async (resolution) => {
      const { store, feed, access } = setup();
      const { setHidden, settle } = reconnect(store);
      const width = Number(resolution) * 60_000;
      const session = Number(resolution) >= 120;
      access.now = 8 * H + 500;
      store.resolution.set(resolution);
      store.beginLoad('EURUSD', resolution);
      store.applyPrice(9, access.now - 400);
      setHidden(true);
      store.applyPrice(7, access.now - 300);
      setHidden(false);
      store.applyPrice(1.32, access.now - 200);
      store.applyPrice(1.25, access.now - 100);
      const period = { ...bar(8), closeTime: 8 * H + width, forming: true };
      const page = session ? [period] : [{ ...bar(7), time: 8 * H - width }];
      feed.sessionTail.mockResolvedValue([period]);
      feed.minuteBarsSince.mockResolvedValue([]);
      store.acceptBars('EURUSD', resolution, page);
      store.resetFormingState(page, resolution);
      expect.soft(store.bars().at(-1)).toMatchObject({ time: 8 * H, high: 1.32, close: 1.25 });
      await settle();
      expect(store.bars().at(-1)).toMatchObject({ time: 8 * H, high: 1.32, close: 1.25 });
      expect(feed.sessionTail).toHaveBeenCalledTimes(session ? 1 : 0);
      expect(feed.minuteBarsSince).toHaveBeenCalledTimes(session ? 0 : 1);
    },
  );

  it.each(['hidden', 'reader', 'denied', 'replay', 'expired', 'closed', 'flag off'])(
    'drops ineligible prices during hub settlement on %s',
    async (why) => {
      const { store, feed, access } = setup(why !== 'flag off');
      store.resolution.set('1');
      store.beginLoad('EURUSD', '1');
      access.now = 4 * H + 500;
      const { hub, settle } = reconnect(store);
      store.applyPrice(9, access.now);
      hub.reconnected('trading');
      if (why === 'reader') {
        access.reader = 'user@org2';
        store.beginLoad('EURUSD', '1');
      }
      if (why === 'hidden') store.cancelLiveRecovery();
      if (why === 'denied') access.allowed = false;
      if (why === 'replay') access.replay = true;
      if (why === 'expired') access.now += 60_001;
      const page = [bar(why === 'closed' ? 4 : 3)];
      store.acceptBars('EURUSD', '1', page);
      store.resetFormingState(page, '1');
      await settle();
      expect(store.bars()).toEqual(page);
      if (why === 'replay' || why === 'denied') expect(feed.minuteBarsSince).not.toHaveBeenCalled();
    },
  );

  it('keeps a fresh rollover price when a reconnect retires its first session read', async () => {
    const { store, access, feed } = sessionGrid();
    access.now = 4 * H + 500;
    const old = hold<SessionBar[]>();
    feed.sessionTail.mockReturnValueOnce(old.promise).mockResolvedValueOnce([period(4)]);
    store.applyPrice(1.34, access.now);
    const retired = store.syncFormingBars();
    const { hub, settle } = reconnect(store);
    hub.reconnected('trading');
    expect(feed.sessionTail.mock.calls[0][3]?.aborted).toBe(true);
    await settle();
    old.finish([{ ...period(4), high: 9, close: 9 }]);
    await retired;
    expect(store.bars().at(-1)).toMatchObject({ time: 4 * H, high: 1.34, close: 1.34 });
    expect(feed.sessionTail).toHaveBeenCalledTimes(2);
  });
});

describe('C39 unconfirmed main session opening', () => {
  it('keeps the later delivery when the rollover buffer and an applied push have equal UTC times', async () => {
    const { store, feed, access } = sessionGrid();
    const known = signal(false);
    Object.assign(feed, {
      sessionOf: () => (known() ? { session: '24x7', timeZone: 'UTC' } : null),
    });
    const reply = hold<SessionBar[]>();
    feed.sessionTail.mockReturnValueOnce(reply.promise);
    access.now = 4 * H + 500;
    store.applyPrice(1.44, access.now);
    store.applyPrice(0.75, access.now);
    const read = store.syncFormingBars();
    expect(store.bars().at(-1)?.time).toBe(2 * H);

    // The trading hours arrive while the tail is still in flight. The
    // next delivery can now open the new period directly.
    known.set(true);
    store.applyPrice(1.26, access.now);
    expect(store.bars().at(-1)).toMatchObject({ time: 4 * H, close: 1.26 });
    reply.finish([{ ...period(2), forming: false }, period(4)]);
    await read;
    expect(feed.sessionTail).toHaveBeenCalledOnce();
    expect(store.bars().at(-1)).toMatchObject({ time: 4 * H, high: 1.26, low: 1, close: 1.26 });
    store.applyPrice(1.18, access.now);
    expect(store.bars().at(-1)?.close).toBe(1.18);
  });

  it('keeps the extremes and last delivery within one equal-time rollover buffer', async () => {
    const { store, feed, access } = sessionGrid();
    access.now = 4 * H + 500;
    feed.sessionTail.mockResolvedValue([period(4)]);
    for (const price of [1.15, 1.44, 0.75, 1.26]) store.applyPrice(price, access.now);
    await store.syncFormingBars();
    expect(store.bars().at(-1)).toMatchObject({ time: 4 * H, high: 1.44, low: 0.75, close: 1.26 });
    expect(feed.sessionTail).toHaveBeenCalledOnce();
  });

  it.each(['fresh', 'cancel', 'stale', 'closed', 'later'])(
    'checks a %s first push during the session read',
    async (kind) => {
      const { store, feed, access } = sessionGrid();
      access.now = 6 * H + 500;
      const response = hold<SessionBar[]>();
      feed.sessionTail.mockReturnValueOnce(response.promise);
      store.beginLoad('EURUSD', '120');
      await store.syncFormingBars(true);
      const page = [period(2)];
      store.acceptBars('EURUSD', '120', page);
      store.resetFormingState(page, '120');
      const done = store.syncFormingBars();
      store.applyPrice(1.31, access.now, { high: 9, low: 0.01 });
      if (kind === 'cancel') store.cancelLiveRecovery();
      if (kind === 'stale') access.now += 120_000;
      const previous = [
        { ...period(2), forming: false },
        { ...period(4), forming: false },
      ];
      const current = { ...period(6), forming: kind !== 'closed' };
      response.finish(kind === 'later' ? previous : [...previous, current]);
      await done;
      if (kind === 'cancel') expect(store.bars()).toBe(page);
      if (kind === 'later') {
        expect(store.bars().at(-1)?.close).toBe(period(4).close);
        feed.sessionTail.mockResolvedValue([current]);
        await store.syncFormingBars();
      }
      if (kind === 'fresh' || kind === 'later')
        expect(store.bars().at(-1)).toMatchObject({ time: 6 * H, high: 1.31, low: 1, close: 1.31 });
      if (kind === 'stale' || kind === 'closed')
        expect(store.bars().at(-1)).toMatchObject({ time: 6 * H, high: 1.2, low: 1, close: 1.11 });
      expect(feed.sessionTail).toHaveBeenCalledTimes(kind === 'later' ? 2 : 1);
    },
  );
});

describe.each(['120', '240'] as const)('C39 real %s session close', (resolution) => {
  const start = 8 * H;
  const width = Number(resolution) * 60_000;
  const current: SessionBar = { ...bar(8), closeTime: start + width, forming: true };
  const previous: SessionBar = {
    ...current,
    time: start - width,
    closeTime: start,
    forming: false,
  };
  const print = 1.283741;
  const engine = { ...current, low: 0.93, close: 1.169347, volume: 13 };

  function active(readable = true) {
    const chart = setup(readable);
    chart.access.now = start + 30 * 60_000;
    chart.store.resolution.set(resolution);
    chart.store.resumeHeld('EURUSD', resolution, [current], null);
    chart.feed.sessionTail.mockResolvedValue([engine]);
    return chart;
  }

  async function pending(page: SessionBar) {
    const chart = active();
    const { store, access } = chart;
    store.beginLoad('EURUSD', resolution);
    await store.syncFormingBars(true);
    store.applyPrice(print, access.now);
    store.acceptBars('EURUSD', resolution, [page]);
    store.resetFormingState([page], resolution);
    await store.syncFormingBars();
    return chart;
  }

  function checkNext({ store, access }: ReturnType<typeof active>) {
    store.applyPrice(1.142857, access.now + 1);
    expect(store.bars().at(-1)).toMatchObject({
      time: start,
      close: 1.142857,
      high: print,
      low: engine.low,
      volume: engine.volume,
    });
  }

  it.each(['tail restore', 'page restore', 'ordinary push'])(
    'keeps the current feed minute through repeated reads after %s',
    async (source) => {
      const chart =
        source === 'ordinary push'
          ? active()
          : await pending(source === 'tail restore' ? previous : current);
      const { store, access, feed } = chart;
      if (source === 'ordinary push') {
        store.applyPrice(print, access.now);
        await store.syncFormingBars();
      }
      expect(store.bars().at(-1)).toMatchObject({
        time: start,
        high: print,
        low: engine.low,
        close: print,
      });
      access.now += 59_999;
      await store.syncFormingBars();
      expect.soft(store.bars().at(-1)?.close).toBe(print);
      await store.syncFormingBars(true);
      expect.soft(store.bars().at(-1)?.close).toBe(print);
      expect(feed.sessionTail).toHaveBeenCalledTimes(3);
      checkNext(chart);
    },
  );

  it('takes the engine close if the print expired before the poll was sent', async () => {
    const chart = active();
    const { store, access, feed } = chart;
    store.applyPrice(print, access.now);
    access.now += 60_001;
    const read = store.syncFormingBars();
    access.now += 61_000;
    await read;
    expect(store.bars().at(-1)).toMatchObject({
      close: engine.close,
      high: print,
      low: engine.low,
    });
    expect(feed.sessionTail).toHaveBeenCalledOnce();
    checkNext(chart);
  });

  it.each(['during poll', 'during catch-up', 'during page follow-up'])(
    'keeps the price current at send when 61 seconds elapse %s',
    async (when) => {
      const chart = active();
      const { store, access, feed } = chart;
      const reply = hold<SessionBar[]>();
      feed.sessionTail.mockReturnValueOnce(reply.promise);
      const restoring = when === 'during page follow-up';
      if (restoring) {
        store.beginLoad('EURUSD', resolution);
        await store.syncFormingBars(true);
      }
      store.applyPrice(print, access.now);
      if (restoring) {
        store.acceptBars('EURUSD', resolution, [current]);
        store.resetFormingState([current], resolution);
      }
      expect(store.bars().at(-1)?.close).toBe(print);
      const read = store.syncFormingBars(when === 'during catch-up');
      expect(feed.sessionTail).toHaveBeenCalledOnce();
      access.now += 61_000;
      reply.finish([engine]);
      await read;
      expect
        .soft(store.bars().at(-1))
        .toMatchObject({ close: print, high: print, low: engine.low });
      expect(feed.sessionTail).toHaveBeenCalledOnce();
      await store.syncFormingBars();
      expect
        .soft(store.bars().at(-1))
        .toMatchObject({ close: engine.close, high: print, low: engine.low });
      expect(feed.sessionTail).toHaveBeenCalledTimes(2);
      checkNext(chart);
    },
  );

  it('counts a tail restore once when the next request starts exactly 60 seconds later', async () => {
    const chart = await pending(previous);
    const { store, access } = chart;
    expect(store.bars().at(-1)?.close).toBe(print);
    access.now += 60_000;
    await store.syncFormingBars();
    expect.soft(store.bars().at(-1)?.close).toBe(print);
    await store.syncFormingBars();
    expect(store.bars().at(-1)?.close).toBe(engine.close);
    checkNext(chart);
  });

  it('uses the minute at send even when a repeat read crosses the boundary', async () => {
    const chart = active();
    const { store, access, feed } = chart;
    access.now += 59_500;
    store.applyPrice(print, access.now);
    await store.syncFormingBars();
    expect(store.bars().at(-1)?.close).toBe(print);
    const reply = hold<SessionBar[]>();
    feed.sessionTail.mockReturnValueOnce(reply.promise);
    const read = store.syncFormingBars();
    access.now += 500;
    reply.finish([engine]);
    await read;
    expect.soft(store.bars().at(-1)?.close).toBe(print);
    await store.syncFormingBars();
    expect(store.bars().at(-1)?.close).toBe(engine.close);
    expect(feed.sessionTail).toHaveBeenCalledTimes(3);
    checkNext(chart);
  });

  it('keeps a push delivered after send even when the answer trails it by 61 seconds', async () => {
    const chart = active();
    const { store, access, feed } = chart;
    store.applyPrice(1.23, access.now - 65_000);
    const read = store.syncFormingBars();
    expect(feed.sessionTail).toHaveBeenCalledOnce();
    access.now += 3_000;
    store.applyPrice(print, access.now);
    access.now += 61_000;
    await read;
    expect(store.bars().at(-1)).toMatchObject({ close: print, high: print, low: engine.low });
    checkNext(chart);
  });

  it('still expires an unapplied rollover price while waiting for its opening', async () => {
    const chart = active();
    const { store, access, feed } = chart;
    store.resumeHeld('EURUSD', resolution, [previous], null);
    store.applyPrice(print, access.now);
    const read = store.syncFormingBars();
    expect(feed.sessionTail).toHaveBeenCalledOnce();
    access.now += 61_000;
    await read;
    expect(store.bars().at(-1)).toMatchObject({
      time: start,
      close: engine.close,
      high: engine.high,
      low: engine.low,
    });
  });

  it('uses the new price’s delay if the first delayed print lands during a slow read', async () => {
    const chart = active();
    const { store, access, feed } = chart;
    let delayMinutes = 0;
    access.now += 15 * 60_000;
    const feedNow = vi.fn((minutes = delayMinutes) => access.now - minutes * 60_000);
    Object.assign(store['deps'].recovery!, { feedNow, delayMinutes: () => delayMinutes });
    const read = store.syncFormingBars();
    expect(feed.sessionTail).toHaveBeenCalledOnce();
    access.now += 500;
    delayMinutes = 15;
    store.applyPrice(print, access.now - delayMinutes * 60_000);
    access.now += 61_000;
    await read;
    expect(store.bars().at(-1)).toMatchObject({ close: print, high: print, low: engine.low });
    expect(feedNow).toHaveBeenCalledOnce();
    await store.syncFormingBars();
    expect(store.bars().at(-1)?.close).toBe(engine.close);
  });

  it('keeps the original one-read rule without recovery', async () => {
    const chart = active(false);
    const { store, access, feed } = chart;
    store.applyPrice(print, access.now);
    await store.syncFormingBars();
    expect(store.bars().at(-1)?.close).toBe(print);
    await store.syncFormingBars();
    expect(store.bars().at(-1)?.close).toBe(engine.close);
    expect(feed.sessionTail.mock.calls).toEqual([
      ['EURUSD', resolution, start],
      ['EURUSD', resolution, start],
    ]);
    checkNext(chart);
  });
});

describe('C39 forming candles', () => {
  it('replaces a pre-gap session close on wake and keeps a print arriving during recovery', async () => {
    const { store, feed, access } = sessionGrid();
    const tick = 3 * H;
    store.applyPrice(1.19011, tick);
    store.cancelLiveRecovery();
    access.now = tick + 300000;
    const fresh = { ...period(2), close: 1.1689446 };
    feed.sessionTail.mockResolvedValue([fresh]);
    await store.syncFormingBars(true);
    expect(store.bars().at(-1)?.close).toBe(fresh.close);
    store.applyPrice(1.156, access.now);
    access.now += 300000;
    const next = store.syncFormingBars(true);
    store.applyPrice(1.134561, access.now);
    await next;
    expect(store.bars().at(-1)?.close).toBe(1.134561);
  });

  it('leaves a session tick in the current feed minute ahead of a closed-M1 tail', async () => {
    const { store, feed, access } = sessionGrid();
    store.applyPrice(1.1911, access.now);
    access.now += 53000;
    feed.sessionTail.mockResolvedValue([period(2)]);
    await store.syncFormingBars(true);
    expect(store.bars().at(-1)?.close).toBe(1.1911);
  });

  it('aborts a hidden rollover without cancelling scroll-back or replacing the next live close', async () => {
    const { store, feed, access } = sessionGrid();
    const old = hold<SessionBar[]>();
    feed.sessionTail.mockReturnValueOnce(old.promise).mockResolvedValueOnce([period(4)]);
    store.applyPrice(1.16, 4 * H + 1);
    const rollover = store.syncFormingBars();
    const page = store.loadOlder();
    store.cancelLiveRecovery();
    expect(feed.sessionTail.mock.calls[0][3]?.aborted).toBe(true);
    expect(feed.getBars.mock.calls[0][5]?.aborted).toBe(false);
    await page;
    expect(store.bars()[0]).toEqual(bar(1));
    access.replay = true;
    await store.syncFormingBars(true);
    expect(feed.sessionTail).toHaveBeenCalledTimes(1);
    access.replay = false;
    const visible = store.syncFormingBars(true);
    await visible;
    store.applyPrice(1.175431, 4 * H + 8);
    old.finish([period(6)]);
    await rollover;
    expect(store.bars().at(-1)).toMatchObject({ time: 4 * H, close: 1.175431 });
  });

  it('supersedes a pre-gap session poll and shares the fresh read with the minute timer', async () => {
    const { store, feed } = sessionGrid();
    const old = hold<SessionBar[]>();
    const current = hold<SessionBar[]>();
    feed.sessionTail.mockReturnValueOnce(old.promise).mockReturnValueOnce(current.promise);
    const pending = store.syncFormingBars();
    const wake = store.syncFormingBars(true);
    expect(feed.sessionTail).toHaveBeenCalledTimes(2);
    expect(feed.sessionTail.mock.calls[0][3]?.aborted).toBe(true);
    old.finish([period(10)]);
    await pending;
    const timer = store.syncFormingBars();
    expect(feed.sessionTail).toHaveBeenCalledTimes(2);
    current.finish([period(4)]);
    await Promise.all([wake, timer]);
    expect(store.bars().map((b) => b.time)).toEqual([2 * H, 4 * H]);
  });

  it('ignores a pre-gap M1 answer after wake-up without losing a later tick', async () => {
    const { store, feed } = setup();
    const old = hold<Bar[]>();
    feed.minuteBarsSince.mockReturnValueOnce(old.promise).mockResolvedValueOnce([bar(4)]);
    const pending = store.syncFormingBars();
    const wake = store.syncFormingBars(true);
    store.applyPrice(1.1999999, 4 * H + 12_345);
    await wake;
    const resumed = store.bars();
    old.finish([bar(5)]);
    await pending;
    expect(store.bars()).toBe(resumed);
    expect(store.bars().at(-1)).toMatchObject({ time: 4 * H, close: 1.1999999 });
    expect(feed.minuteBarsSince.mock.calls[0][2]?.aborted).toBe(true);
  });

  for (const [grid, start] of [
    ['stored', setup],
    ['session', sessionGrid],
  ] as const) {
    it.each(['account', 'organisation', 'permission', 'replay', 'refresh', 'Focus'])(
      'drops ' + grid + ' updates after %s',
      async (change) => {
        const { store, access, feed } = start();
        const series = store.bars();
        feed.minuteBarsSince.mockResolvedValue([bar(4)]);
        feed.sessionTail.mockResolvedValue([period(4)]);
        const pending = store.syncFormingBars(true);
        if (change === 'account') access.account = '42';
        if (change === 'organisation') access.reader = 'user@org2';
        if (change === 'permission') access.allowed = false;
        if (change === 'replay') access.replay = true;
        if (change === 'refresh') store.beginLoad('EURUSD', store.resolution());
        if (change === 'Focus') {
          store.beginLoad('GBPUSD', '15');
          store.resumeHeld('EURUSD', store.resolution(), series, null);
        }
        await pending;
        expect(store.bars()).toBe(series);
      },
    );

    it(
      'does not read ' + grid + ' in replay, without access or during a fresh main load',
      async () => {
        const { store, access, feed } = start();
        access.replay = true;
        await store.syncFormingBars(true);
        access.replay = false;
        access.allowed = false;
        await store.syncFormingBars();
        access.allowed = true;
        store.beginLoad('EURUSD', store.resolution());
        await store.syncFormingBars(true);
        expect(feed.minuteBarsSince).not.toHaveBeenCalled();
        expect(feed.sessionTail).not.toHaveBeenCalled();
      },
    );
  }

  it('keeps one-minute catch-up exclusive to recovery', async () => {
    const { store, feed, held } = setup();
    store.resolution.set('1');
    store.resumeHeld('EURUSD', '1', held, null);
    await store.syncFormingBars();
    expect(feed.minuteBarsSince).not.toHaveBeenCalled();
    feed.minuteBarsSince.mockResolvedValue([bar(4)]);
    await store.syncFormingBars(true);
    expect(feed.minuteBarsSince).toHaveBeenCalledExactlyOnceWith(
      'EURUSD',
      3 * H + 1,
      expect.any(AbortSignal),
      expect.any(Function),
    );
    expect(store.bars().map((b) => b.time)).toEqual([2 * H, 3 * H, 4 * H]);
  });

  it('preserves legacy argument lists and sharing when disabled', async () => {
    const { store, feed } = sessionGrid(false);
    await Promise.all([store.syncFormingBars(), store.syncFormingBars(true)]);
    expect(feed.sessionTail).toHaveBeenCalledExactlyOnceWith('EURUSD', '120', 2 * H);
    const stored = setup(false);
    await stored.store.syncFormingBars();
    expect(stored.feed.minuteBarsSince).toHaveBeenCalledExactlyOnceWith('EURUSD', 3 * H + 1);
  });
});

describe('C39 tick ordering', () => {
  for (const [grid, start] of [
    ['stored', setup],
    ['session', sessionGrid],
  ] as const) {
    it('keeps an older ' + grid + ' tick and its entire wick out of the current candle', () => {
      const { store } = start();
      const time = (grid === 'stored' ? 4 : 3) * H + 20_321;
      store.applyPrice(1.19766, time);
      const latest = store.bars();
      store.applyPrice(1.01, time - 1, { low: 0.8, high: 1.9 });
      expect(store.bars()).toBe(latest);
      store.applyPrice(1.176623, time, { low: 0.98, high: 1.3 });
      expect(store.bars().at(-1)).toMatchObject({ close: 1.176623, low: 0.98, high: 1.3 });
    });

    it(
      'ignores a ' +
        grid +
        ' push before the bar, in replay, on denied access or while replacing bars',
      () => {
        const { access, store } = start();
        const held = store.bars();
        store.applyPrice(0.8, H, { low: 0.7, high: 1.9 });
        expect(store.bars()).toBe(held);
        access.replay = true;
        const time = (grid === 'stored' ? 4 : 3) * H;
        store.applyPrice(1.19, time + 21_000);
        access.replay = false;
        access.allowed = false;
        store.applyPrice(1.18, time + 22_000);
        access.allowed = true;
        store.beginLoad('EURUSD', store.resolution());
        store.applyPrice(1.17, time + 23_000);
        expect(store.bars()).toBe(held);
      },
    );
  }

  it('does not rewrite an already closed H1 candle with a late push', () => {
    const { store, held } = setup();
    store.applyPrice(1.1757, 4 * H - 1, { high: 1.4, low: 0.5 });
    expect(store.bars()).toBe(held);
  });

  it('does not widen an expired session during rollover', async () => {
    const { store } = sessionGrid();
    const held = store.bars();
    store.applyPrice(1.1757, 4 * H, { high: 1.4, low: 0.5 });
    await store.syncFormingBars();
    expect(store.bars()).toBe(held);
  });

  it('retains the existing unsequenced push and wick with readability off', () => {
    const { store } = setup(false);
    store.applyPrice(1.19766, 4 * H + 20_321);
    store.applyPrice(1.01, 4 * H + 20_320, { low: 0.8, high: 1.9 });
    expect(store.bars().at(-1)).toMatchObject({ time: 4 * H, close: 1.01, low: 0.8, high: 1.9 });
  });
});

describe('C39 minute coverage', () => {
  it('replaces closed tick-built minutes exactly and rejects subsequent prints from those minutes', async () => {
    const { store, feed, held } = setup();
    store.resolution.set('1');
    store.resumeHeld('EURUSD', '1', held, null);
    store.applyPrice(1.7, 4 * H + 2000);
    const minute = { ...bar(4), close: 1.1212121, spreadPoints: 4.2 };
    feed.minuteBarsSince.mockResolvedValue([minute]);
    await store.syncFormingBars(true);
    expect(store.bars()).toEqual([...held, minute]);
    store.applyPrice(1.8, 4 * H + 59000);
    expect(store.bars().at(-1)).toEqual(minute);
    store.applyPrice(1.9, 4 * H + 60000);
    expect(store.bars().at(-1)).toMatchObject({ time: 4 * H + 60000, close: 1.9 });
  });

  it('retains the exact H1 fold, spread and volume after reconnect then keeps a genuinely newer tick', async () => {
    const { store, feed, held } = setup();
    store.applyPrice(1.4, 4 * H + 1000);
    const early = { ...bar(4), volume: 0.25, spreadPoints: 5 };
    const later = { ...bar(4), time: 4 * H + 120000, close: 1.1234569, low: 0.97, volume: 8.75 };
    feed.minuteBarsSince.mockResolvedValue([early, later]);
    await store.syncFormingBars(true);
    const exact = { ...early, volume: 9, low: 0.97, close: 1.1234569 };
    expect(store.bars()).toEqual([...held, exact]);
    store.applyPrice(1.37, 4 * H + 180000);
    await store.syncFormingBars();
    expect(store.bars().at(-1)).toEqual({ ...exact, high: 1.37, close: 1.37 });
  });

  it('rejects a shorter subsequent response and forgets the coverage on replacement', async () => {
    const { store, feed, held } = setup();
    const earlier = bar(4);
    const latest = { ...earlier, time: 4 * H + 60000, close: 1.16 };
    feed.minuteBarsSince.mockResolvedValueOnce([earlier, latest]).mockResolvedValue([earlier]);
    await store.syncFormingBars(true);
    const full = store.bars();
    await store.syncFormingBars();
    expect(store.bars()).toBe(full);
    store.resumeHeld('EURUSD', '60', held, null);
    await store.syncFormingBars();
    expect(store.bars().at(-1)).toEqual(earlier);
  });

  it('leaves legacy folding and tick precedence intact when disabled', async () => {
    const { store, feed } = setup(false);
    store.applyPrice(1.4, 4 * H + 1000);
    feed.minuteBarsSince.mockResolvedValue([bar(4)]);
    await store.syncFormingBars(true);
    expect(store.bars().at(-1)?.close).toBe(1.4);
    expect(store.bars().at(-1)).not.toHaveProperty('spreadPoints');
  });
});

describe('C39 confirmed history after a gap', () => {
  const M = 60_000;
  const at = (hour: number, minute: number) => ({ ...bar(hour), time: hour * H + minute * M });

  it('moves the next resync to the last complete H1 bucket and folds the open one from its start', async () => {
    const { store, feed } = setup();
    feed.minuteBarsSince.mockResolvedValueOnce([bar(4), at(4, 59), bar(5), at(5, 59), bar(6)]);
    await store.syncFormingBars(true);
    expect(store.lastStoredBarTime).toBe(5 * H);
    const before = store.bars().slice(0, -1);
    feed.minuteBarsSince.mockResolvedValueOnce([
      { ...at(5, 59), close: 10 },
      bar(6),
      { ...at(6, 59), close: 1.19999 },
    ]);
    await store.syncFormingBars();
    expect(feed.minuteBarsSince.mock.calls[1][1]).toBe(5 * H + 1);
    expect(store.lastStoredBarTime).toBe(6 * H);
    expect(store.bars().slice(0, -1)).toEqual(before);
    expect(store.bars().at(-1)).toEqual({ ...bar(6), volume: 14.5, close: 1.19999 });
  });

  it('keeps the entire M30 opening until the final minute or a successor confirms it', async () => {
    const { store, feed, held } = setup();
    store.resolution.set('30');
    store.resumeHeld('EURUSD', '30', held, null);
    feed.minuteBarsSince
      .mockResolvedValueOnce([bar(3), at(3, 14)])
      .mockResolvedValueOnce([bar(3), at(3, 14), at(3, 30)]);
    await store.syncFormingBars();
    expect(store.lastStoredBarTime).toBe(3 * H - 1);
    await store.syncFormingBars();
    expect(store.lastStoredBarTime).toBe(3 * H);
    expect(feed.minuteBarsSince.mock.calls.map((args) => args[1])).toEqual([3 * H, 3 * H]);
    expect(store.bars().at(-1)).toEqual(at(3, 30));
  });

  it('uses the early venue close for the last confirmed H1 bucket', async () => {
    const period = { open: 4 * H, anchor: 4 * H, close: 4 * H + 30 * M };
    const { store, feed } = setup(true, {
      kind: 'session',
      calendar: { periodAt: (t) => (t >= period.open && t < period.close ? period : null) },
    });
    feed.minuteBarsSince
      .mockResolvedValueOnce([bar(4), at(4, 28)])
      .mockResolvedValueOnce([bar(4), at(4, 29)]);
    await store.syncFormingBars();
    expect(store.lastStoredBarTime).toBe(3 * H);
    await store.syncFormingBars();
    expect(store.lastStoredBarTime).toBe(4 * H);
    expect(store.bars().at(-1)?.time).toBe(period.open);
  });

  it('moves M1 after each closed minute without turning the ordinary timer on', async () => {
    const { store, feed, held } = setup();
    store.resolution.set('1');
    store.resumeHeld('EURUSD', '1', held, null);
    feed.minuteBarsSince
      .mockResolvedValueOnce([at(3, 1), at(3, 2)])
      .mockResolvedValueOnce([at(3, 3)]);
    await store.syncFormingBars(true);
    expect(store.lastStoredBarTime).toBe(3 * H + 2 * M);
    await store.syncFormingBars();
    await store.syncFormingBars(true);
    expect(feed.minuteBarsSince.mock.calls.map((args) => args[1])).toEqual([
      3 * H + 1,
      3 * H + 2 * M + 1,
    ]);
    expect(store.lastStoredBarTime).toBe(3 * H + 3 * M);
  });

  it('does not certify a tick-only period when a later bucket arrives first', async () => {
    const { store, feed } = setup();
    store.applyPrice(1.19, 4 * H + 10);
    feed.minuteBarsSince.mockResolvedValueOnce([bar(5), at(5, 59)]);
    await store.syncFormingBars(true);
    expect(store.lastStoredBarTime).toBe(3 * H);
    feed.minuteBarsSince.mockResolvedValueOnce([bar(4), bar(5), at(5, 59)]);
    await store.syncFormingBars();
    expect(store.bars()[2]).toEqual(bar(4));
    expect(store.lastStoredBarTime).toBe(5 * H);
  });

  it('does not promote a stale answer after a reader switch or in replay', async () => {
    const { store, feed, access } = setup();
    feed.minuteBarsSince.mockResolvedValue([bar(4), at(4, 59)]);
    const first = store.syncFormingBars();
    access.reader = 'different';
    await first;
    access.replay = true;
    await store.syncFormingBars(true);
    expect(store.lastStoredBarTime).toBe(3 * H);
    expect(feed.minuteBarsSince).toHaveBeenCalledTimes(1);
  });

  it('retains the original fixed start with readability disabled', async () => {
    const { store, feed } = setup(false);
    feed.minuteBarsSince.mockResolvedValue([bar(4), at(4, 59)]);
    await store.syncFormingBars(true);
    await store.syncFormingBars();
    expect(store.lastStoredBarTime).toBe(3 * H);
    expect(feed.minuteBarsSince.mock.calls).toEqual([
      ['EURUSD', 3 * H + 1],
      ['EURUSD', 3 * H + 1],
    ]);
  });
});

describe.each(['120', '240'] as const)('C39 Focus at the %s session opening', (resolution) => {
  const start = 8 * H;
  const width = Number(resolution) * 60_000;
  const previous = { ...period(6), time: start - width, closeTime: start, forming: false };
  const opening = { ...period(8), closeTime: start + width };
  const displayed = {
    time: start,
    closeTime: start + width,
    open: opening.open,
    high: 1.2,
    low: 1,
    close: 1.11,
    volume: 7.25,
  };

  function crossing() {
    const { store, access, feed } = setup();
    store.resolution.set(resolution);
    store.resumeHeld('EURUSD', resolution, [previous], null);
    access.now = start + 500;
    const old = hold<SessionBar[]>();
    feed.sessionTail.mockReturnValueOnce(old.promise).mockResolvedValue([opening]);
    const push = () => {
      store.applyPrice(1.33, start + 300, { high: 9, low: 0 });
      store.applyPrice(1.26, start + 400, { high: 1.27, low: 0.93 });
      return store.syncFormingBars();
    };
    const leave = () => {
      store.symbol.set('USDJPY');
      store.resumeHeld('USDJPY', resolution, [previous], null);
    };
    return { store, access, feed, old, push, leave };
  }

  it.each(['before', 'during'])(
    'keeps prices from %s Focus until the first matching poll after Return',
    async (when) => {
      const { store, feed, old, push, leave } = crossing();
      const before = when === 'before' ? push() : undefined;
      const resume = store.holdForFocus();
      const retired = before ?? push();
      leave();
      expect(feed.sessionTail.mock.calls[0][3]?.aborted).toBe(true);
      store.applyPrice(99, start + 450);
      store.symbol.set('EURUSD');
      resume();
      expect(feed.getBars).not.toHaveBeenCalled();
      expect(feed.sessionTail).toHaveBeenCalledTimes(2);
      expect(feed.sessionTail.mock.calls[1][0]).toBe('USDJPY');
      expect(store.bars()).toEqual([previous]);
      const late = async () => {
        old.finish([{ ...opening, high: 7, close: 7 }]);
        await retired;
      };
      if (before) await late();
      expect(store.bars()).toEqual([previous]);
      await store.syncFormingBars();
      if (!before) await late();
      expect(feed.sessionTail).toHaveBeenCalledTimes(3);
      expect(feed.sessionTail.mock.calls[2].slice(0, 3)).toEqual([
        'EURUSD',
        resolution,
        previous.time,
      ]);
      expect(store.bars().at(-1)).toEqual({ ...displayed, high: 1.33, low: 0.93, close: 1.26 });
      store.applyPrice(1.24, start + 500);
      expect(store.bars().at(-1)?.close).toBe(1.24);
    },
  );

  it('returns to the live opening completed before switching away', async () => {
    const { store, feed, old, push, leave } = crossing();
    const resume = store.holdForFocus();
    const read = push();
    old.finish([opening]);
    await read;
    const live = store.bars();
    expect(live.at(-1)?.close).toBe(1.26);
    leave();
    store.symbol.set('EURUSD');
    resume();
    expect(store.bars()).toBe(live);
    expect(feed.sessionTail).toHaveBeenCalledTimes(1);
    await store.syncFormingBars();
    expect(store.bars().at(-1)?.close).toBe(1.26);
  });

  it('does not revive the held opening after an incoming layout replaces Focus', async () => {
    const { store, old, push, leave } = crossing();
    const read = push();
    const resume = store.holdForFocus();
    leave();
    store.discardFocus();
    store.symbol.set('EURUSD');
    const replacement = [{ ...opening, high: 1.51, close: 1.51 }];
    store.resumeHeld('EURUSD', resolution, replacement, null);
    resume();
    old.finish([opening]);
    await read;
    expect(store.bars()).toBe(replacement);
  });

  it('leaves the in-flight opening alone on Return without a switch', async () => {
    const { store, feed, old, push } = crossing();
    const read = push();
    store.holdForFocus();
    store.discardFocus();
    expect(feed.sessionTail.mock.calls[0][3]?.aborted).toBe(false);
    old.finish([opening]);
    await read;
    expect(store.bars().at(-1)).toEqual({ ...displayed, high: 1.33, low: 0.93, close: 1.26 });
    expect(feed.sessionTail).toHaveBeenCalledOnce();
  });

  it.each(['hidden', 'replay', 'expired'])(
    'drops pending prices if %s while away',
    async (reason) => {
      const { store, access, old, push, leave } = crossing();
      const read = push();
      const resume = store.holdForFocus();
      leave();
      if (reason === 'expired') access.now += 60_001;
      else {
        access.replay = reason === 'replay';
        store.cancelLiveRecovery();
        access.replay = false;
      }
      old.finish([opening]);
      await read;
      store.symbol.set('EURUSD');
      resume();
      await store.syncFormingBars();
      expect(store.bars().at(-1)).toEqual(displayed);
    },
  );
});

describe('C39 Focus recovery', () => {
  it('restores the open H1 bar as forming and preserves its last recovered minute without a read', async () => {
    const { store, feed } = setup();
    store.historyStart.set('EURUSD|60');
    feed.minuteBarsSince.mockResolvedValueOnce([
      bar(4),
      { ...bar(4), time: 5 * H - 60000 },
      bar(5),
    ]);
    await store.syncFormingBars();
    const held = store.bars();
    const resume = store.holdForFocus();
    store.symbol.set('USDJPY');
    store.resumeHeld('USDJPY', '60', [bar(7)], null);
    store.symbol.set('EURUSD');
    resume();
    expect(store.lastStoredBarTime).toBe(4 * H);
    expect(store.bars()).toBe(held);
    expect(store.historyComplete()).toBe(true);
    expect(feed.getBars).not.toHaveBeenCalled();
    expect(feed.minuteBarsSince).toHaveBeenCalledTimes(1);
    store.applyPrice(1.31, 5 * H + 59999);
    expect(store.bars()).toBe(held);
    store.applyPrice(1.17, 5 * H + 60000);
    expect(store.bars().at(-1)?.close).toBe(1.17);
    await store.syncFormingBars();
    expect(feed.minuteBarsSince.mock.calls.at(-1)?.[1]).toBe(4 * H + 1);
  });

  it('keeps a replacement hourly layout when an obsolete Focus callback runs', () => {
    const { store, feed } = setup();
    const resume = store.holdForFocus();
    store.resolution.set('15');
    store.resumeHeld('EURUSD', '15', [bar(5)], null);
    store.discardFocus();
    const replacement = [bar(8)];
    store.resolution.set('60');
    store.resumeHeld('EURUSD', '60', replacement, null);
    resume();
    expect(store.bars()).toBe(replacement);
    expect(store.lastStoredBarTime).toBe(8 * H);
    expect(feed.getBars).not.toHaveBeenCalled();
    expect(feed.minuteBarsSince).not.toHaveBeenCalled();
  });

  it('keeps the most recent print and its priority on a restored session bar', async () => {
    const { store, feed, access } = sessionGrid();
    store.applyPrice(1.146997, access.now);
    const resume = store.holdForFocus();
    store.resolution.set('15');
    store.resumeHeld('EURUSD', '15', [bar(1)], null);
    store.resolution.set('120');
    resume();
    expect(feed.sessionTail).not.toHaveBeenCalled();
    store.applyPrice(1.18, access.now - 1);
    expect(store.bars().at(-1)?.close).toBe(1.146997);
    feed.sessionTail.mockResolvedValueOnce([period(2)]);
    await store.syncFormingBars(true);
    expect(store.bars().at(-1)?.close).toBe(1.146997);
  });

  it('does not resume held bars under an unrelated symbol or interval', () => {
    const { store } = setup();
    const resume = store.holdForFocus();
    store.symbol.set('USDJPY');
    const other = [bar(9)];
    store.resumeHeld('USDJPY', '60', other, null);
    resume();
    expect(store.bars()).toBe(other);
  });
});
