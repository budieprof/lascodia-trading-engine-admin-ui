import { describe, expect, it, vi } from 'vitest';
import type { Bar } from '../datafeed/candle-feed.service';
import { SplitPanelsController, type ComparePanel } from './split-panels.controller';

const H = 3_600_000;
const T = Date.UTC(2026, 8, 18, 10);
function bar(i: number, price = 10): Bar {
  return { time: T + i * H, open: price, high: price, low: price, close: price, volume: 8 };
}
function panel(id = 'p', symbol = 'ABC'): ComparePanel {
  return {
    id,
    symbol,
    resolution: '60',
    indicators: [],
    scripts: [],
    link: 1,
    bars: [bar(0)],
    load: { kind: 'ready' },
  };
}

function setup(readable = true) {
  const access = { user: '1', tenant: 'org', allowed: true };
  const readScope = () => (access.allowed ? JSON.stringify([access.user, access.tenant]) : null);
  const work: {
    resolve: (answer: { bars: Bar[] }) => void;
    reject: (error: unknown) => void;
    signal?: AbortSignal;
    current?: () => boolean;
  }[] = [];
  const getBars = vi.fn(
    (
      _sym: string,
      _r: string,
      _from: number,
      _to: number,
      _count: number,
      signal?: AbortSignal,
      current?: () => boolean,
    ) =>
      new Promise<{ bars: Bar[] }>((resolve, reject) =>
        work.push({ resolve, reject, signal, current }),
      ),
  );
  const learnSession = vi.fn(async () => null);
  const hosts = [{ historyLoaded: vi.fn() }, { historyLoaded: vi.fn() }];
  const config = {
    readScope: readable ? readScope : undefined,
    feed: { getBars, learnSession, gridOf: () => ({ kind: 'epoch' as const }) },
    isSessionResolution: (r: string) => r === '120',
    noDataMessage: () => 'No stored bars.',
    candidates: () => [],
    mainSymbol: () => 'MAIN',
    mainResolution: () => '60',
    hostAt: (i: number) => hosts[i],
    now: () => T + H / 2,
    calendarOf: () => null,
    calendarCodeOf: () => null,
    loadCalendar: async () => null,
    linkSymbol: vi.fn(),
    linkInterval: vi.fn(),
  };
  const split = new SplitPanelsController(config);
  split.syncScope();
  split.panels.set([panel(), panel('q', 'DEF')]);
  const first = () => split.panels()[0];
  return { access, work, hosts, getBars, learnSession, config, first, split };
}

describe('C39 independent split reads', () => {
  it('ignores a late price and its wick and stops ticks before a pending reader change', () => {
    const { split, access, first } = setup();
    split.applyTick({ symbol: 'ABC', bid: 11, timeUtc: T + H / 2 - 100 });
    const held = first().bars;
    split.applyTick({ symbol: 'ABC', bid: 15, high: 16, low: 2, timeUtc: T + H / 2 - 200 });
    expect(first().bars).toBe(held);
    access.tenant = 'other';
    split.applyTick({ symbol: 'ABC', bid: 17, timeUtc: T + H / 2 });
    expect(first().bars).toBe(held);
  });
  it('keeps an early closing venue still while the other panel trades through the same hour', () => {
    const { split, config, first } = setup();
    Object.assign(config.feed, {
      gridOf: (sym: string) =>
        sym === 'ABC' ? { kind: 'session', calendar: { periodAt: () => null } } : { kind: 'epoch' },
    });
    const old = first().bars;
    for (const symbol of ['ABC', 'DEF'])
      split.applyTick({ symbol, bid: 11, high: 12, low: 9, timeUtc: T + H / 2 });
    expect(first().bars).toBe(old);
    expect(split.panels()[1].bars[0]).toEqual({ ...bar(0), close: 11, high: 12, low: 9 });
  });
  it('retires other intervals for the refused instrument, including an in-flight success', async () => {
    const { split, work, first } = setup();
    split.panels.set([panel(), { ...panel('q'), resolution: '120' }]);
    const other = split.load('q');
    const history = split.loadOlder('p');
    work[1].reject({ status: 403 });
    await history;
    work[0].resolve({ bars: [bar(1)] });
    await other;
    expect(first().bars).toEqual([]);
    expect(split.panels()[1]).toMatchObject({ bars: [], load: { kind: 'error' } });
    expect(work[0].signal?.aborted).toBe(true);
  });
  it('keeps both held charts live through a Focus switch without reading candles on Return', () => {
    const { split, config, getBars, first } = setup();
    const restore = split.holdForFocus();
    split.panels.set([]);
    split.applyTick({ symbol: 'ABC', bid: 13, high: 14, low: 8, timeUtc: T + H / 2 });
    config.now = () => T + H + 5000;
    split.panels.set([panel('p', 'XYZ')]);
    split.applyTick({ symbol: 'ABC', bid: 12, timeUtc: T + H + 4000 });
    split.applyTick({ symbol: 'DEF', bid: 17, timeUtc: T + H + 3000 });
    split.applyTick({ symbol: 'XYZ', bid: 99, timeUtc: T + H + 3000 });
    restore();
    expect(split.focusSymbols()).toEqual([]);
    expect(first().bars).toEqual([
      { ...bar(0), high: 14, low: 8, close: 13 },
      { ...bar(1, 12), volume: 0 },
    ]);
    expect(split.panels()[1].bars.at(-1)?.close).toBe(17);
    split.applyTick({ symbol: 'ABC', bid: 55, timeUtc: T + H + 3000 });
    expect(first().bars.at(-1)?.close).toBe(12);
    expect(getBars).not.toHaveBeenCalled();
  });

  it('releases detached price subscriptions on refusal, reader change, and Return', () => {
    const { split, access } = setup();
    const restore = split.holdForFocus();
    split.panels.set([]);
    expect(split.focusSymbols()).toEqual(['ABC', 'DEF']);
    split.deny('ABC');
    expect(split.focusSymbols()).toEqual(['DEF']);
    split.applyTick({ symbol: 'ABC', bid: 42 });
    access.user = '2';
    split.syncScope();
    expect(split.focusSymbols()).toEqual([]);
    restore();
    expect(split.panels().every((p) => !p.bars.length)).toBe(true);
    const legacy = setup(false);
    legacy.split.holdForFocus();
    expect(legacy.split.focusSymbols()).toEqual([]);
  });

  it('keeps confirmed panels on Return and releases an interrupted history host exactly once', async () => {
    const { split, work, hosts, getBars, first } = setup();
    const old = split.loadOlder('p');
    const before = first();
    const restore = split.holdForFocus();
    split.panels.set([]);
    restore();
    work[0].resolve({ bars: [bar(-1)] });
    await old;
    expect(first()).toBe(before);
    expect(hosts[0].historyLoaded).toHaveBeenCalledTimes(1);
    expect(getBars).toHaveBeenCalledTimes(1);
  });

  it('offers Retry on Return if the first load was interrupted instead of staying on Loading', async () => {
    const { split, work, first, getBars } = setup();
    const original = split.load('p');
    const restore = split.holdForFocus();
    split.panels.set([]);
    work[0].resolve({ bars: [bar(0)] });
    await original;
    restore();
    expect(first().load).toMatchObject({
      kind: 'error',
      message: expect.stringContaining('Retry'),
    });
    const retry = split.load('p');
    work[1].resolve({ bars: [bar(1)] });
    await retry;
    expect(first().bars).toEqual([bar(1)]);
    expect(getBars).toHaveBeenCalledTimes(2);
  });

  it('does not land a temporary Focus result on a restored panel with the same id', async () => {
    const { split, work, first } = setup();
    const restore = split.holdForFocus();
    split.panels.set([panel()]);
    const temporary = split.load('p');
    restore();
    work[0].resolve({ bars: [bar(5)] });
    await temporary;
    expect(first().bars).toEqual([bar(0)]);
    expect(work[0].signal?.aborted).toBe(true);
  });

  it('does not reinstate refused prices when returning from Focus', async () => {
    const { split, work, first } = setup();
    const restore = split.holdForFocus();
    split.panels.set([panel('temporary', 'ABC')]);
    const temp = split.load('temporary');
    work[0].reject({ status: 403 });
    await temp;
    restore();
    expect(first()).toMatchObject({ bars: [], load: { kind: 'error' } });
    expect(split.panels()[1].bars).toEqual([bar(0)]);
  });

  it('does not reinstate a previous reader’s panels through Focus, even on A → B → A', () => {
    const { split, access, first, getBars } = setup();
    const restore = split.holdForFocus();
    split.panels.set([]);
    access.user = '2';
    split.syncScope();
    access.user = '1';
    split.syncScope();
    restore();
    expect(first()).toMatchObject({ bars: [], load: { kind: 'error' } });
    expect(getBars).not.toHaveBeenCalled();
  });
  it.each(['success', 'refusal'])('rejects the first A %s after A → B → A', async (result) => {
    const { split, work, first } = setup();
    const old = split.load('p');
    split.setSymbol('p', 'XYZ', false);
    split.setSymbol('p', 'ABC', false);
    work[2].resolve({ bars: [bar(1, 20)] });
    await vi.waitFor(() => expect(first().load?.kind).toBe('ready'));
    if (result === 'success') work[0].resolve({ bars: [bar(0, 99)] });
    else work[0].reject({ status: 403 });
    work[1].reject(new Error('offline'));
    await old;
    expect(first()).toMatchObject({ bars: [bar(1, 20)], load: { kind: 'ready' } });
    expect(work[0].signal?.aborted).toBe(true);
    expect(work[1].signal?.aborted).toBe(true);
  });

  it('checks the exact tenant, reader and permission before the feed writes to cache', async () => {
    const { access, work, split, learnSession } = setup();
    const load = split.load('p');
    expect(learnSession).toHaveBeenCalledExactlyOnceWith('ABC', work[0].signal, work[0].current);
    expect(work[0].current?.()).toBe(true);
    access.tenant = 'other';
    expect(work[0].current?.()).toBe(false);
    access.tenant = 'org';
    access.user = '2';
    expect(work[0].current?.()).toBe(false);
    access.user = '1';
    access.allowed = false;
    expect(work[0].current?.()).toBe(false);
    work[0].resolve({ bars: [bar(9)] });
    await load;
    expect(split.panels()[0].bars).toEqual([]);
  });

  it('retires the previous interval’s history limit and legend on a new load', async () => {
    const { split, work, first } = setup();
    split.panels.update(([p, q]) => [{ ...p, historyComplete: true }, q]);
    split.onLegend('p', { close: 10 } as never);
    split.setResolution('p', '120', false);
    expect(split.legends()['p']).toBeUndefined();
    expect(first().historyComplete).toBeFalsy();
    work[0].resolve({ bars: [bar(1)] });
    await vi.waitFor(() => expect(first().load?.kind).toBe('ready'));
    const history = split.loadOlder('p');
    work[1].resolve({ bars: [bar(0)] });
    await history;
    expect(first().bars).toEqual([bar(0), bar(1)]);
  });

  it('coalesces duplicate scrolls and prepends without reverting live prices', async () => {
    const { split, work, hosts, first } = setup();
    const a = split.loadOlder('p'),
      b = split.loadOlder('p');
    expect(work).toHaveLength(1);
    split.applyTick({ symbol: 'ABC', bid: 15 });
    work[0].resolve({ bars: [bar(-1), bar(0, 50)] });
    await Promise.all([a, b]);
    expect(first().bars).toEqual([bar(-1), { ...bar(0), high: 15, close: 15 }]);
    expect(hosts[0].historyLoaded).toHaveBeenCalledTimes(1);
  });

  it('a superseded page cannot prepend bars or finish a newer scroll', async () => {
    const { split, work, hosts, first } = setup();
    const old = split.loadOlder('p');
    const newer = split.load('p');
    work[1].resolve({ bars: [bar(1)] });
    await newer;
    const history = split.loadOlder('p');
    expect(hosts[0].historyLoaded).toHaveBeenCalledTimes(1);
    work[0].resolve({ bars: [bar(-1)] });
    await old;
    expect(first().bars).toEqual([bar(1)]);
    expect(hosts[0].historyLoaded).toHaveBeenCalledTimes(1);
    work[2].resolve({ bars: [bar(0)] });
    await history;
    expect(first().bars).toEqual([bar(0), bar(1)]);
    expect(hosts[0].historyLoaded).toHaveBeenCalledTimes(2);
  });

  it('does not complete a replacement host at the same index', async () => {
    const { split, work, hosts } = setup();
    const old = split.loadOlder('q');
    const removed = hosts[1];
    split.setLayout('2h');
    hosts[1] = { historyLoaded: vi.fn() };
    work[0].resolve({ bars: [] });
    await old;
    expect(hosts[1].historyLoaded).not.toHaveBeenCalled();
    expect(removed.historyLoaded).toHaveBeenCalledTimes(1);
    expect(work[0].signal?.aborted).toBe(true);
  });

  it('keeps a refusal local to the affected panel and clears its held values', async () => {
    const { split, work, first, config } = setup();
    const other = split.panels()[1];
    split.onLegend('p', { close: 10 } as never);
    const history = split.loadOlder('p');
    work[0].reject({ status: 403 });
    await history;
    expect(first().bars).toEqual([]);
    expect(first().load).toMatchObject({
      kind: 'error',
      message: expect.stringContaining('access'),
    });
    expect(split.legends()['p']).toBeUndefined();
    expect(split.panels()[1]).toBe(other);
    expect(config.linkSymbol).not.toHaveBeenCalled();
    expect(config.linkInterval).not.toHaveBeenCalled();
  });

  it('keeps confirmed prices on a temporary history error and permits another scroll', async () => {
    const { split, work, first } = setup();
    const history = split.loadOlder('p');
    work[0].reject(new Error('offline'));
    await history;
    expect(first().bars).toEqual([bar(0)]);
    expect(first().historyComplete).toBeFalsy();
    const retry = split.loadOlder('p');
    work[1].resolve({ bars: [] });
    await retry;
    expect(first().historyComplete).toBe(true);
  });

  it('does not start calendar, candle or history reads without access', async () => {
    const { split, access, getBars, learnSession, first } = setup();
    access.allowed = false;
    void split.load('p');
    void split.loadOlder('q');
    expect(learnSession).not.toHaveBeenCalled();
    expect(getBars).not.toHaveBeenCalled();
    expect(first()).toMatchObject({ bars: [], load: { kind: 'error' } });
  });

  it('retains the original request arguments when disabled', async () => {
    const { split, getBars, learnSession, work } = setup(false);
    const load = split.load('p');
    expect(learnSession).toHaveBeenCalledExactlyOnceWith('ABC');
    expect(getBars).toHaveBeenCalledExactlyOnceWith('ABC', '60', 0, expect.any(Number), 1500);
    work[0].resolve({ bars: [bar(0)] });
    await load;
    const history = split.loadOlder('p');
    expect(getBars).toHaveBeenLastCalledWith('ABC', '60', 0, T - 1, 1500);
    work[1].resolve({ bars: [] });
    await history;
  });

  it.each(['user', 'tenant', 'permission'])(
    'retires outstanding work across a %s change and back',
    async (kind) => {
      const { split, access, work, first, hosts, getBars } = setup();
      const page = split.loadOlder('p');
      split.onLegend('p', { close: 10 } as never);
      expect(split.legends()['p'].close).toBe(10);
      const load = split.load('q');
      const original = { ...access };
      if (kind === 'permission') access.allowed = false;
      else access[kind === 'user' ? 'user' : 'tenant'] = 'other';
      split.syncScope();
      Object.assign(access, original);
      split.syncScope();
      work[0].resolve({ bars: [bar(-1)] });
      work[1].resolve({ bars: [bar(4)] });
      await Promise.all([page, load]);
      expect(work.every((w) => w.signal?.aborted)).toBe(true);
      expect(first().load?.kind).toBe('error');
      expect(split.panels().every((p) => p.bars.length === 0)).toBe(true);
      expect(split.legends()).toEqual({});
      expect(hosts[0].historyLoaded).toHaveBeenCalledTimes(1);
      expect(getBars).toHaveBeenCalledTimes(2);
    },
  );
});
