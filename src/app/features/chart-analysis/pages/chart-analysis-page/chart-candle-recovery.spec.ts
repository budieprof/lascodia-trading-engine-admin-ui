import { describe, expect, it, vi } from 'vitest';
import { EPOCH_GRID } from '../../datafeed/aggregate';
import type { Bar } from '../../datafeed/candle-feed.service';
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

function setup() {
  const access = { account: '7', reader: 'user@org1', allowed: true, replay: false };
  const host = { historyLoaded: vi.fn() };
  const replay = { shift: vi.fn() };
  const loadEvents = vi.fn();
  const extendCompareBars = vi.fn(async () => {});
  const feed = {
    invalidate: vi.fn(),
    getBars: vi.fn<ChartSessionFeed['getBars']>().mockResolvedValue({ bars: [bar(1)] }),
    sessionOf: () => null,
    gridOf: () => EPOCH_GRID,
    minuteBarsSince: vi.fn<ChartSessionFeed['minuteBarsSince']>().mockResolvedValue(null),
    sessionTail: vi.fn<ChartSessionFeed['sessionTail']>().mockResolvedValue(null),
  };
  const store: ChartSessionStore = new ChartSessionStore({
    feed,
    host: () => host,
    replay: () => replay,
    loadEvents,
    extendCompareBars,
    recovery: {
      scope: (): string | null =>
        access.allowed
          ? JSON.stringify([access.account, access.reader, store.symbol(), store.resolution()])
          : null,
      live: () => !access.replay,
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
