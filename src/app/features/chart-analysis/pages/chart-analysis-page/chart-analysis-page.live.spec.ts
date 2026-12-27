import { describe, expect, it, vi } from 'vitest';
import { signal } from '@angular/core';

import { FeedAgeClock } from '../../datafeed/feed-age';
import { qualityAgeLabel } from '../../datafeed/quality/data-quality';
import { SyntheticTicks, parseSynthetic } from '../../compare/synthetic';
import { EPOCH_GRID } from '../../datafeed/aggregate';
import { ChartSessionStore } from './chart-session-store';
import { ChartAnalysisPageComponent } from './chart-analysis-page.component';

// Chart live v2 on the page (built from its prototype, as the other page specs do): what a catch-up re-reads, and
// what a price push feeds (the wick, the feed-age clock).

type Page = any;

function page(opts: { replay?: boolean; overlays?: boolean } = {}) {
  const p = Object.create(ChartAnalysisPageComponent.prototype) as Page;
  const session = { syncFormingBars: vi.fn(() => Promise.resolve()), applyPrice: vi.fn() };
  const engine = { resyncWarm: vi.fn(), warmCovered: vi.fn((key: string) => key === 'warm') };
  const tradeLayers = { loadPaper: vi.fn(), load: vi.fn() };
  Object.assign(p, {
    session,
    engine,
    tradeLayers,
    warmSessions: { all: () => [{ key: 'warm' }] },
    replayActive: () => opts.replay ?? false,
    anyTradeOverlay: () => opts.overlays ?? true,
    showClosedTrades: () => false,
    synthetic: () => null,
    symbol: () => 'EURUSD',
    serverClock: { now: () => Date.now(), skewMs: () => 0 },
    liveAt: signal<number | null>(null),
    liveQuote: signal(null),
    feedAge: new FeedAgeClock(),
  });
  return { p, session, engine, tradeLayers };
}

describe('chart live v2 — catch-up after a reconnect or a hidden tab', () => {
  it('re-reads the forming bar (1m included), resyncs warm sessions, re-runs the rest and the paper trades', () => {
    const { p, session, engine, tradeLayers } = page();
    const rerun = vi.fn();
    p.runCatchUp(new Set(['visible']), rerun);
    expect(session.syncFormingBars).toHaveBeenCalledWith(true);
    expect(engine.resyncWarm).toHaveBeenCalledWith('warm');
    expect(rerun).toHaveBeenCalledTimes(1);
    const filter = rerun.mock.calls[0][0] as (r: unknown) => boolean;
    expect(filter({ item: { key: 'cold' }, result: { kind: 'indicator' } })).toBe(true);
    expect(filter({ item: { key: 'warm' }, result: { kind: 'indicator' } })).toBe(false);
    expect(filter({ item: { key: 'cold' }, result: { kind: 'strategy' } })).toBe(false);
    expect(tradeLayers.loadPaper).toHaveBeenCalled();
    // The trading hub stayed up: its trade events arrived — the trade layers are not re-read.
    expect(tradeLayers.load).not.toHaveBeenCalled();
  });

  it('after the trading hub reconnected, the trade layers are re-read too', () => {
    const { p, tradeLayers } = page();
    p.runCatchUp(new Set(['trading-reconnected']), vi.fn());
    expect(tradeLayers.load).toHaveBeenCalled();
  });

  it('catches up external exposure and the full book once after a trading reconnect with layers hidden', () => {
    const { p, tradeLayers } = page({ overlays: false });
    p.readability = true;
    p.externalAccounts = { refresh: vi.fn() };
    p.runCatchUp(new Set(['trading-reconnected', 'scripting-reconnected']), vi.fn());
    expect(p.externalAccounts.refresh).toHaveBeenCalledOnce();
    expect(tradeLayers.load).toHaveBeenCalledOnce();
    // The full loader already includes the paper GET.
    expect(tradeLayers.loadPaper).not.toHaveBeenCalled();
  });

  it('leaves tab visibility to the external poller and reconnects to the legacy path with readability off', () => {
    const { p, tradeLayers } = page();
    p.externalAccounts = { refresh: vi.fn() };
    p.readability = true;
    p.runCatchUp(new Set(['trading-reconnected', 'visible']), vi.fn());
    expect(p.externalAccounts.refresh).not.toHaveBeenCalled();
    expect(tradeLayers.load).toHaveBeenCalledOnce();
    p.readability = false;
    p.runCatchUp(new Set(['trading-reconnected']), vi.fn());
    expect(p.externalAccounts.refresh).not.toHaveBeenCalled();
    expect(tradeLayers.loadPaper).toHaveBeenCalledOnce();
    expect(tradeLayers.load).toHaveBeenCalledTimes(2);
    p.readability = true;
    p.replayActive = () => true;
    p.runCatchUp(new Set(['trading-reconnected']), vi.fn());
    expect(p.externalAccounts.refresh).not.toHaveBeenCalled();
    expect(tradeLayers.load).toHaveBeenCalledTimes(2);
  });

  it('does nothing in Bar Replay', () => {
    const { p, session, tradeLayers } = page({ replay: true });
    p.runCatchUp(new Set(['visible']), vi.fn());
    expect(session.syncFormingBars).not.toHaveBeenCalled();
    expect(tradeLayers.loadPaper).not.toHaveBeenCalled();
  });
});

describe('chart live v2 — a price push', () => {
  it('passes its wick to the forming bar and feeds the feed-age clock', () => {
    const { p, session } = page();
    const now = Date.now();
    p.applyTick({
      symbol: 'EURUSD',
      bid: 1.1,
      ask: 1.1001,
      high: 1.102,
      low: 1.099,
      timeUtc: now - 400,
      serverUtc: now,
    });
    expect(session.applyPrice).toHaveBeenCalledWith(1.1, expect.any(Number), {
      high: 1.102,
      low: 1.099,
    });
    const age = (p.feedAge as FeedAgeClock).ageMs(Date.now());
    expect(age).not.toBeNull();
    expect(age!).toBeGreaterThanOrEqual(400);
    expect(age!).toBeLessThan(2_000);
  });

  it('a push without a range (older engine) moves the bar as before', () => {
    const { p, session } = page();
    p.applyTick({ symbol: 'EURUSD', bid: 1.1, timeUtc: Date.now() });
    expect(session.applyPrice).toHaveBeenCalledWith(1.1, expect.any(Number), null);
  });
});

describe('C39 push delivery', () => {
  function readable() {
    const { p, session } = page();
    const now = Date.now();
    Object.assign(p, {
      readability: true,
      serverClock: { now: () => now, skewMs: () => 0 },
      liveSourceId: signal(null),
      quoteDelay: signal(null),
    });
    return { p, session, now };
  }

  it('rejects an older push before a clock fallback can promote it to now, preserving the order quote boundary', () => {
    const { p, session, now } = readable();
    p.applyTick({ symbol: 'EURUSD', bid: 1.1829, timeUtc: now - 100, sourceId: 'A' });
    const age = p.feedAge.ageMs(now);
    p.applyTick({
      symbol: 'EURUSD',
      bid: 1.16,
      ask: 1.17,
      timeUtc: now - 90000,
      sourceId: 'B',
      high: 2,
      low: 0.8,
    });
    expect(session.applyPrice).toHaveBeenCalledExactlyOnceWith(1.1829, now - 100, null);
    expect(p.liveSourceId()).toBe('A');
    expect(p.feedAge.ageMs(now)).toBe(age);
    expect(p.liveQuote()).toEqual({ bid: 1.16, ask: 1.17, at: now - 90000 });
  });

  it('uses an explicitly delayed print’s UTC instant and leaves an unlabelled stale print off the latest candle', () => {
    const { p, session, now } = readable();
    p.applyTick({ symbol: 'EURUSD', bid: 1.154, timeUtc: now - 960000 });
    expect(session.applyPrice).not.toHaveBeenCalled();
    expect(p.feedAge.ageMs(now)).toBe(960000);
    const time = now - 900000;
    p.applyTick({
      symbol: 'EURUSD',
      bid: 1.1829,
      timeUtc: new Date(time).toISOString().slice(0, -1),
      delayedMinutes: 15,
    });
    expect(session.applyPrice).toHaveBeenCalledExactlyOnceWith(1.1829, time, null);
    expect(p.feedAge.ageMs(now)).toBe(900000);
    expect(p.quoteDelay()).toBe(15);
  });

  it('uses B at now-300 after A at now-100 and places the spread at the later print', () => {
    const { p, now } = readable();
    const symbol = 'SPREAD(EURUSD,GBPUSD)';
    const syntheticTicks = new SyntheticTicks();
    syntheticTicks.reset(parseSynthetic(symbol), 3, 2);
    const store = new ChartSessionStore({
      feed: {
        invalidate: vi.fn(),
        getBars: vi.fn(),
        gridOf: () => EPOCH_GRID,
        sessionOf: () => null,
        minuteBarsSince: vi.fn(),
        sessionTail: vi.fn(),
      },
      recovery: { scope: () => symbol, live: () => true, failed: vi.fn() },
      replay: () => ({ shift: vi.fn() }),
      host: () => null,
      loadEvents: vi.fn(),
      extendCompareBars: vi.fn(),
    });
    const start = Math.floor((now - 1000) / 3600000) * 3600000;
    store.symbol.set(symbol);
    store.resumeHeld(
      symbol,
      '60',
      [{ time: start - 3600000, open: 1, high: 1, low: 1, close: 1, volume: 0 }],
      null,
    );
    const applied = vi.spyOn(store, 'applyPrice');
    Object.assign(p, {
      symbol: store.symbol,
      session: store,
      syntheticTicks,
      synthetic: () => parseSynthetic(symbol),
    });
    p.applyTick({ symbol: 'EURUSD', bid: 5, timeUtc: now - 100 });
    p.applyTick({ symbol: 'GBPUSD', bid: 3, timeUtc: now - 300 });
    expect(store.bars().at(-1)?.close).toBe(2);
    expect(applied).toHaveBeenLastCalledWith(2, now - 100, null);
    expect(p.feedAge.ageMs(now)).toBe(300);
    expect(p.liveQuote().at).toBe(now - 100);
    p.applyTick({ symbol: 'gbpusd', bid: 1, timeUtc: now - 301 });
    p.applyTick({ symbol: 'EURUSD', bid: 6, timeUtc: now - 90 });
    expect(applied.mock.calls).toEqual([
      [3, now - 100, null],
      [2, now - 100, null],
      [3, now - 90, null],
    ]);
    expect(store.bars().at(-1)?.close).toBe(3);
  });

  it('keeps an unseeded ratio’s first print while waiting for the other leg', () => {
    const { p, session, now } = readable();
    const symbol = 'RATIO(EURUSD,GBPUSD)';
    const syntheticTicks = new SyntheticTicks();
    syntheticTicks.reset(parseSynthetic(symbol));
    Object.assign(p, {
      symbol: () => symbol,
      syntheticTicks,
      synthetic: () => parseSynthetic(symbol),
    });
    p.applyTick({ symbol: 'GBPUSD', bid: 2, timeUtc: now - 100 });
    p.applyTick({ symbol: 'EURUSD', bid: 8, timeUtc: now - 500 });
    expect(session.applyPrice).toHaveBeenCalledExactlyOnceWith(4, now - 100, null);
    expect(p.feedAge.ageMs(now)).toBe(500);
    expect(p.feedAge.olderLeg).toBe('EURUSD');
    p.applyTick({ symbol: 'EURUSD', bid: 9, timeUtc: now - 400 });
    expect(session.applyPrice).toHaveBeenLastCalledWith(4.5, now - 100, null);
    expect(p.feedAge.ageMs(now)).toBe(400);
  });

  function scopedSpread() {
    const { p, session, now } = readable();
    const symbol = 'SPREAD(EURUSD,GBPUSD)';
    const selected = signal('7');
    const reader = signal('org1');
    const key = () => JSON.stringify([reader(), selected(), symbol, '60']);
    const feed = {
      selectReader: vi.fn(() => true),
      syntheticBuildOf: vi.fn(() => ({ lastA: 90, lastB: 20 })),
    };
    const requests = { current: key(), dispose: vi.fn() };
    Object.assign(p, {
      feed,
      symbol: () => symbol,
      resolution: () => '60',
      synthetic: () => parseSynthetic(symbol),
      syntheticTicks: new SyntheticTicks(),
      candleRequests: requests,
      candleScope: key,
      readerIdentity: reader,
      accountScope: { accountIdsKey: selected },
      exportReader: signal(reader()),
      candleRefusal: signal(null),
      candleAccessVersion: 0,
      suspendPine: vi.fn(),
      canReadCandles: () => true,
      loading: () => false,
      destroyRef: { destroyed: false },
      error: signal(null),
    });
    Object.assign(session, { cancelRecovery: vi.fn() });
    p.syntheticTicks.reset(parseSynthetic(symbol), 3, 2);
    const accept = () => {
      p.selectCandleReader();
      requests.current = key();
      p.exportReader.set(reader());
    };
    const leg = (symbol: string, bid: number, ago: number) =>
      p.applyTick({ symbol, bid, timeUtc: now - ago });
    return { p, now, session, selected, reader, feed, accept, leg };
  }

  function recoveredSpread(resolution: string) {
    const { p } = scopedSpread();
    const symbol = p.symbol();
    const H = 3600000,
      M = 60000;
    const start = Date.UTC(2026, 8, 18, 10);
    const now = start + 10 * M + 500;
    const clock = { time: now };
    const minute = (time: number, value: number) => ({
      time,
      open: value,
      close: value,
      high: value,
      low: value,
      volume: 1,
    });
    const period = (time: number, value: number, forming = false) => ({
      ...minute(time, value),
      closeTime: time + 2 * H,
      forming,
    });
    const read = (leg: string) => (leg === 'EURUSD' ? 10 : 4);
    const sync = vi.fn((...args: unknown[]) => p.reconcileLegs(...args));
    const store = new ChartSessionStore({
      feed: {
        invalidate: vi.fn(),
        getBars: vi.fn(),
        sessionOf: () => null,
        gridOf: () => EPOCH_GRID,
        minuteBarsSince: async (leg) => [
          minute(start, read(leg)),
          minute(start + 9 * M, read(leg)),
        ],
        sessionTail: async (leg) => [
          period(start - 2 * H, leg === 'EURUSD' ? 3 : 2),
          period(start, read(leg), true),
        ],
      },
      recovery: {
        scope: () => symbol,
        live: () => true,
        failed: vi.fn(),
        feedNow: () => clock.time,
        reconcileLegs: sync,
      },
      replay: () => ({ shift: vi.fn() }),
      host: () => null,
      loadEvents: vi.fn(),
      extendCompareBars: vi.fn(),
    });
    store.symbol.set(symbol);
    store.resolution.set(resolution);
    store.resumeHeld(symbol, resolution, [period(start - 2 * H, 1)], null);
    p.session = store;
    p.serverClock = { now: () => clock.time, skewMs: () => 0 };
    const push = (symbol: string, bid: number, ago: number) =>
      p.applyTick({ symbol, bid, timeUtc: clock.time - ago });
    return { p, store, now, push, clock };
  }

  it.each(['60', '120'])(
    'uses the other leg’s recovered close on the first %s tick',
    async (resolution) => {
      const { store, push } = recoveredSpread(resolution);
      await store.syncFormingBars(true);
      expect(store.bars().at(-1)?.close).toBe(6);
      push('EURUSD', 12, 200);
      expect(store.bars().at(-1)?.close).toBe(8);
      push('GBPUSD', 5, 300);
      expect(store.bars().at(-1)?.close).toBe(7);
    },
  );

  it.each(['60', '120'])(
    'rejoins a push during %s recovery without leaving an old-price wick',
    async (resolution) => {
      const { store, push } = recoveredSpread(resolution);
      const work = store.syncFormingBars(true);
      push('EURUSD', 12, 100);
      await work;
      expect(store.bars().at(-1)).toMatchObject({ open: 6, high: 8, low: 6, close: 8, volume: 0 });
      push('GBPUSD', 5, 300);
      expect(store.bars().at(-1)?.close).toBe(7);
    },
  );

  it('keeps a closed minute from mutating the other side of a subsequent live join', async () => {
    const { store, push } = recoveredSpread('60');
    await store.syncFormingBars(true);
    push('GBPUSD', 2, 501);
    push('EURUSD', 12, 100);
    expect(store.bars().at(-1)?.close).toBe(8);
    push('GBPUSD', 5, 500);
    expect(store.bars().at(-1)?.close).toBe(7);
  });

  it('keeps a genuine session high when neither tick price needed correction', async () => {
    const { store, push } = recoveredSpread('120');
    await store.syncFormingBars(true);
    push('EURUSD', 15, 300);
    push('EURUSD', 12, 200);
    await store.syncFormingBars();
    expect(store.bars().at(-1)).toMatchObject({ open: 6, high: 11, low: 6, close: 8 });
  });

  it('retires a pre-minute leg on a regular session poll without accepting an older replayed push', async () => {
    const { store, push, clock } = recoveredSpread('120');
    await store.syncFormingBars(true);
    push('GBPUSD', 3, 100);
    expect(store.bars().at(-1)?.close).toBe(7);
    clock.time += 65_000;
    await store.syncFormingBars();
    expect(store.bars().at(-1)?.close).toBe(6);
    push('GBPUSD', 1, 65101);
    push('EURUSD', 12, 200);
    expect(store.bars().at(-1)?.close).toBe(8);
  });

  it('keeps both real UTC clocks on either side of a recovery', async () => {
    const { store, push, now, p } = recoveredSpread('60');
    push('EURUSD', 12, 100);
    push('GBPUSD', 5, 300);
    await store.syncFormingBars(true);
    expect(store.bars().at(-1)?.close).toBe(7);
    push('GBPUSD', 1, 301);
    push('EURUSD', 13, 90);
    expect(store.bars().at(-1)?.close).toBe(8);
    expect(p.feedAge.ageMs(now)).toBe(300);
    expect(p.liveQuote().at).toBe(now - 90);
  });

  it('ages the spread by the slower leg while the faster leg keeps moving its price', () => {
    const { p, now, session, leg } = scopedSpread();
    const label = (after: number) =>
      qualityAgeLabel(p.feedAge.ageMs(now + after), 'live', p.feedAge.olderLeg);
    leg('gbpusd', 4, 500);
    leg('EURUSD', 11, 100);
    expect(label(0)).toEqual({ tone: 'fresh', text: '0.5 s ago' });
    expect(label(2500)).toEqual({ tone: 'amber', text: 'GBPUSD 3.0 s ago' });
    p.serverClock.now = () => now + 15_000;
    leg('EURUSD', 12, -14_950);
    leg('GBPUSD', 2, 501);
    expect(label(15_000)).toEqual({ tone: 'red', text: 'GBPUSD 15 s ago' });
    expect(session.applyPrice).toHaveBeenLastCalledWith(8, now + 14_950, null);
    leg('GBPUSD', 5, -14_980);
    expect(label(15_000)).toEqual({ tone: 'fresh', text: '0.1 s ago' });
    expect(label(30_000)).toEqual({ tone: 'red', text: 'EURUSD 15 s ago' });
    expect(session.applyPrice).toHaveBeenLastCalledWith(7, now + 14_980, null);
  });

  it('never dates a leg from a recovery cutoff or an undated price', () => {
    const { p, now, leg, session } = scopedSpread();
    leg('GBPUSD', 3, 18000);
    leg('EURUSD', 11, 500);
    p.reconcileLegs({ prices: [10, 4], coverage: [now - 1000, now - 1000], omitted: new Set() });
    leg('EURUSD', 12, 400);
    expect(session.applyPrice).toHaveBeenLastCalledWith(8, now - 400, null);
    expect(p.feedAge.ageMs(now)).toBe(18000);
    expect(p.feedAge.olderLeg).toBe('GBPUSD');
    p.applyTick({ symbol: 'GBPUSD', bid: 5 });
    expect(p.feedAge.ageMs(now)).toBeNull();
    expect(p.feedAge.olderLeg).toBe('GBPUSD');
    leg('GBPUSD', 4, 1500);
    expect(p.feedAge.ageMs(now)).toBeNull();
    leg('GBPUSD', 4, 200);
    expect(p.feedAge.ageMs(now)).toBe(400);
    expect(p.feedAge.olderLeg).toBe('EURUSD');
  });

  it('never dates a cached seed from the other leg’s first or subsequent push', () => {
    const { p, now, leg } = scopedSpread();
    leg('EURUSD', 11, 400);
    leg('EURUSD', 12, 150);
    expect(p.feedAge.ageMs(now)).toBeNull();
    expect(qualityAgeLabel(null, 'live', p.feedAge.olderLeg)?.text).toBe('Waiting for GBPUSD');
    leg('GBPUSD', 4, 200);
    expect(p.feedAge.ageMs(now)).toBe(200);
    p.revokeCandleAccess();
    expect(p.feedAge.ageMs(now)).toBeNull();
    expect(p.feedAge.olderLeg).toBeNull();
  });

  it.each(['account', 'organisation'])(
    'waits for both fresh spread legs across a change of %s',
    (kind) => {
      const { session, selected, reader, accept, now, leg } = scopedSpread();
      leg('GBPUSD', 4, 200);
      session.applyPrice.mockClear();
      if (kind === 'account') selected.set('8');
      else reader.set('org2');
      leg('EURUSD', 15, 50);
      expect(session.applyPrice).not.toHaveBeenCalled();
      accept();
      leg('EURUSD', 7, 100);
      expect(session.applyPrice).not.toHaveBeenCalled();
      leg('GBPUSD', 3, 300);
      expect(session.applyPrice).toHaveBeenCalledExactlyOnceWith(4, now - 100, null);
    },
  );

  it('does not join a new leg with a cached close after a candle refusal', () => {
    const { p, leg, session } = scopedSpread();
    p.revokeCandleAccess();
    leg('EURUSD', 5, 100);
    leg('GBPUSD', 4, 90);
    expect(session.applyPrice).not.toHaveBeenCalled();
  });

  it('restores the live spread and both UTC clocks after Focus even if older history replaced the cached build', () => {
    const { p, now, leg, feed, session } = scopedSpread();
    leg('EURUSD', 7, 100);
    leg('GBPUSD', 4, 200);
    const restore = p.holdSyntheticTicks();
    p.syntheticTicks.reset(null);
    p.feedAge.reset();
    p.legPrints = undefined;
    session.applyPrice.mockClear();
    restore();
    expect(p.feedAge.ageMs(now)).toBe(200);
    expect(p.feedAge.olderLeg).toBe('GBPUSD');
    leg('EURUSD', 11, 101);
    leg('GBPUSD', 5, 190);
    expect(session.applyPrice).toHaveBeenCalledExactlyOnceWith(2, now - 100, null);
    expect(feed.syntheticBuildOf).not.toHaveBeenCalled();
  });

  it('does not restore held legs after A → B → A during Focus', () => {
    const { p, selected, accept, leg, now, session } = scopedSpread();
    const restore = p.holdSyntheticTicks();
    selected.set('8');
    accept();
    selected.set('7');
    accept();
    restore();
    leg('EURUSD', 7, 100);
    expect(session.applyPrice).not.toHaveBeenCalled();
    leg('GBPUSD', 3, 200);
    expect(session.applyPrice).toHaveBeenCalledExactlyOnceWith(4, now - 100, null);
  });

  it('keeps the original leg timestamps with readability disabled', () => {
    const { p, session, now } = readable();
    const symbol = 'SPREAD(EURUSD,GBPUSD)';
    const syntheticTicks = new SyntheticTicks();
    syntheticTicks.reset(parseSynthetic(symbol), 3, 2);
    Object.assign(p, {
      readability: false,
      symbol: () => symbol,
      syntheticTicks,
      synthetic: () => parseSynthetic(symbol),
    });
    p.applyTick({ symbol: 'EURUSD', bid: 5, timeUtc: now - 100 });
    p.applyTick({ symbol: 'GBPUSD', bid: 3, timeUtc: now - 300 });
    expect(session.applyPrice.mock.calls).toEqual([
      [3, now - 100, null],
      [2, now - 300, null],
    ]);
    expect(p.feedAge.ageMs(now)).toBe(300);
    expect(p.feedAge.olderLeg).toBeFalsy();
  });

  it('does not seed a synthetic leg with an out-of-order price', () => {
    const { p, session, now } = readable();
    const price = vi.fn((_s: string, leg: number) => leg + 1);
    Object.assign(p, { synthetic: () => true, syntheticTicks: { isLeg: () => true, price } });
    p.applyTick({ symbol: 'GBPUSD', bid: 1.33, timeUtc: now - 500 });
    p.applyTick({ symbol: 'GBPUSD', bid: 1.24, timeUtc: now - 501 });
    expect(price).toHaveBeenCalledExactlyOnceWith('GBPUSD', 1.33);
    expect(session.applyPrice).toHaveBeenCalledTimes(1);
  });

  it('keeps the clock fallback and delivery order when disabled', () => {
    const { p, session, now } = readable();
    p.readability = false;
    p.applyTick({ symbol: 'EURUSD', bid: 1.19, timeUtc: now - 1 });
    p.applyTick({ symbol: 'EURUSD', bid: 1.15, timeUtc: now - 90000 });
    expect(session.applyPrice).toHaveBeenCalledTimes(2);
    expect(session.applyPrice).toHaveBeenLastCalledWith(1.15, now, null);
  });
});
