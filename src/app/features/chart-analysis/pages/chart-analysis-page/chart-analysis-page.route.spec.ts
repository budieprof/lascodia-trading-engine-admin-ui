import { describe, expect, it, vi } from 'vitest';
import { Injector, runInInjectionContext, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { convertToParamMap } from '@angular/router';
import { Subject } from 'rxjs';

import { RequestSequencer } from '../../datafeed/quality/request-sequencer';
import { SyntheticTicks } from '../../compare/synthetic';
import { FeedAgeClock } from '../../datafeed/feed-age';
import { LIVE_CUT } from '../../replay/cut/information-cut';
import { ensureTestBed } from '@core/testing/zoneless-test-bed';
import { Permission } from '@core/auth/permissions.generated';
import { MarketDataService } from '@core/services/market-data.service';
import { ScriptingApiError, ScriptingService } from '@core/services/scripting.service';
import { CandleFeedService } from '../../datafeed/candle-feed.service';
import { FocusSession } from '../../workspace/modes/focus-session';
import { ChartAnalysisPageComponent } from './chart-analysis-page.component';
import { ChartSessionStore, type ChartSessionFeed } from './chart-session-store';

// The page's symbol switch and its URL follower, run against just the state they touch (as the
// page's dock and editor specs do). The feed's history request never answers: what is counted is
// how many loads a switch starts, which is how many history requests reach the engine.

ensureTestBed();

type Page = ChartAnalysisPageComponent & Record<string, any>;

function setup(url: { tf?: string } = {}, readable = false) {
  const feed = {
    selectReader: vi.fn(),
    invalidate: vi.fn(),
    getBars: vi.fn(() => new Promise(() => undefined)),
    // 1m … 1h charts ask the symbol's session once (a one-bar `scripting/chart-bars`), not a load.
    learnSession: vi.fn(() => Promise.resolve(null)),
    sessionOf: vi.fn(() => null),
  };
  const router = { navigate: vi.fn(() => Promise.resolve(true)) };
  // US02b: the main series (symbol, timeframe, load state, requested series) is the page's ChartSessionStore.
  const p = Object.create(ChartAnalysisPageComponent.prototype) as Page;
  const session = new ChartSessionStore({
    recovery: readable
      ? {
          scope: () => p['recoveryScope'](),
          live: () => !p.replayActive(),
          failed: (error: unknown) => p['recoveryFailed'](error),
        }
      : undefined,
    feed: feed as unknown as ChartSessionFeed,
    host: () => (readable ? p['host']() : null),
    replay: () => ({ shift: () => undefined }),
    loadEvents: () => undefined,
    extendCompareBars: () => Promise.resolve(),
  });
  const facts = signal({ resolving: false, assetClass: 'Fx' });
  Object.assign(p, {
    session,
    symbol: session.symbol,
    resolution: session.resolution,
    replayActive: signal(false),
    replayHead: signal(null),
    // Layout memory per symbol (CC-I11): off unless a spec turns it on.
    rememberPerSymbol: signal(false),
    symbolMemory: signal({}),
    viewSnapshot: signal(null),
    pendingView: null,
    pendingViewFor: null,
    // Linked charts (CC-I5): none — a switch reaches ChartLinkedCharts (b10-ui; its sync is chart-linked-charts.spec).
    linked: { linkSymbol: vi.fn(), linkInterval: vi.fn() },
    symbolMenuOpen: signal(false),
    symbolQuery: signal(''),
    loading: session.loading,
    error: session.error,
    route: { snapshot: { queryParamMap: convertToParamMap(url) } },
    router,
    drawings: { setScope: vi.fn() },
    // US07: per-asset-class defaults (none unless a spec sets one); every symbol here FX unless a spec says otherwise.
    classDefaults: { defaults: signal({}) },
    facts,
    panelFacts: (s: string) => ({
      resolving: false,
      assetClass: /-USD$/.test(s) ? 'Crypto' : 'Fx',
    }),
    layoutStore: {
      templates: signal([{ id: 't1', name: 'Crypto', indicators: [], savedAt: 1 }]),
      instantiate: vi.fn(() => [{ uid: 'rsi-x', defId: 'rsi', params: {}, visible: true }]),
    },
    active: signal([]),
    loadTradingOverlays: vi.fn(),
    feed,
  });
  /** The router's paramMap emitting `params` (the page subscribes `followRoute` to it). */
  const follow = (params: Record<string, string>): void =>
    p['followRoute'](convertToParamMap(params));
  /** The symbols the history requests were for, in order. */
  const loads = (): string[] => feed.getBars.mock.calls.map((c: unknown[]) => c[0] as string);
  return { p, feed, router, follow, loads, facts };
}

describe('chart page — per-asset-class defaults (US07)', () => {
  it('a symbol of another class opens with its class default; another of the same class never does', () => {
    const { p, facts } = setup();
    p.classDefaults.defaults.set({ Crypto: { resolution: '240', templateId: 't1' } });
    p.selectSymbol('BTC-USD');
    expect(p.resolution()).toBe('240');
    expect(p.active().map((a: { defId: string }) => a.defId)).toEqual(['rsi']);
    p.resolution.set('60');
    p.active.set([]);
    facts.set({ resolving: false, assetClass: 'Crypto' });
    p.selectSymbol('ETH-USD');
    expect(p.resolution()).toBe('60');
    expect(p.active()).toEqual([]);
  });

  it('without a default for the class (the default), nothing changes', () => {
    const { p } = setup();
    p.resolution.set('15');
    p.selectSymbol('BTC-USD');
    expect(p.resolution()).toBe('15');
    expect(p.active()).toEqual([]);
  });
});

describe('chart page — layout memory per symbol (CC-I11)', () => {
  it('with it on, a symbol opens on the timeframe and zoom it was left on', () => {
    const { p, feed } = setup();
    const view = { barSpacing: 9, rightOffset: -20, paneHeights: [500] };
    p.rememberPerSymbol.set(true);
    p.resolution.set('240');
    p['viewSnapshot'].set(view);
    p.selectSymbol('USDJPY'); // EURUSD left on 4h with that zoom
    p.resolution.set('15');
    p['viewSnapshot'].set(null);
    p.selectSymbol('EURUSD');
    expect(p.resolution()).toBe('240');
    expect(feed.getBars).toHaveBeenLastCalledWith('EURUSD', '240', 0, expect.any(Number), 1500);
    expect(p['pendingView']).toEqual(view);
    expect(p['pendingViewFor']).toEqual({ symbol: 'EURUSD', resolution: '240' });
  });

  it('off, the timeframe stays as it is (it is still remembered for when it is turned on)', () => {
    const { p } = setup();
    p.resolution.set('240');
    p.selectSymbol('USDJPY');
    p.resolution.set('15');
    p.selectSymbol('EURUSD');
    expect(p.resolution()).toBe('15');
    expect(p.symbolMemory()['EURUSD']).toEqual({ resolution: '240' });
  });
});

describe('chart page — one load per symbol switch', () => {
  it('a symbol switch loads its series once: the navigation it makes is not loaded again', () => {
    const { p, feed, router, follow } = setup({ tf: '240' });
    p.resolution.set('240');

    p.selectSymbol('USDJPY');
    expect(feed.getBars).toHaveBeenCalledTimes(1);
    expect(feed.getBars).toHaveBeenLastCalledWith('USDJPY', '240', 0, expect.any(Number), 1500);
    expect(router.navigate).toHaveBeenCalledWith(['/chart-analysis', 'USDJPY'], {
      queryParams: { tf: '240' },
      replaceUrl: true,
    });

    // The router's paramMap echoing that navigation: the series is already loading.
    follow({ symbol: 'USDJPY' });
    expect(feed.getBars).toHaveBeenCalledTimes(1);
    expect(feed.invalidate).toHaveBeenCalledTimes(1);
  });

  it('a stored-grid switch also asks the symbol’s session; a session-grid switch does not', () => {
    const { p, feed } = setup();
    p.selectSymbol('USDJPY');
    expect(feed.learnSession).toHaveBeenCalledTimes(1);
    expect(feed.learnSession).toHaveBeenLastCalledWith('USDJPY');

    p.resolution.set('240');
    p.selectSymbol('GBPUSD');
    // The session-grid load reports the session itself.
    expect(feed.learnSession).toHaveBeenCalledTimes(1);
  });

  it('switching back loads the symbol again, once', () => {
    const { p, follow, loads } = setup();
    p.selectSymbol('USDJPY');
    follow({ symbol: 'USDJPY' });
    p.selectSymbol('EURUSD');
    follow({ symbol: 'EURUSD' });

    expect(loads()).toEqual(['USDJPY', 'EURUSD']);
  });

  it('a deep link opens on its symbol and timeframe', () => {
    const { p, feed, follow } = setup({ tf: '240' });

    follow({ symbol: 'gbpusd' });

    expect(p.symbol()).toBe('GBPUSD');
    expect(p.resolution()).toBe('240');
    expect(feed.getBars).toHaveBeenCalledTimes(1);
    expect(feed.getBars).toHaveBeenLastCalledWith('GBPUSD', '240', 0, expect.any(Number), 1500);
  });

  it('the page’s first URL loads the chart even when it names the default series', () => {
    const { feed, follow } = setup(); // bare /chart-analysis: EURUSD 1h, the chart's defaults

    follow({});

    expect(feed.getBars).toHaveBeenCalledTimes(1);
    expect(feed.getBars).toHaveBeenLastCalledWith('EURUSD', '60', 0, expect.any(Number), 1500);
  });

  it('a link to another symbol while the chart is open still switches it', () => {
    const { p, follow, loads } = setup();
    follow({ symbol: 'EURUSD' });

    follow({ symbol: 'XAUUSD' });

    expect(p.symbol()).toBe('XAUUSD');
    expect(loads()).toEqual(['EURUSD', 'XAUUSD']);
  });

  it('an unknown timeframe in the URL keeps the chart’s', () => {
    // Seconds have no source (no tick history); 7 minutes is a typed interval since CC-I8.
    const { p, feed, follow } = setup({ tf: '30S' });
    p.resolution.set('240');

    follow({ symbol: 'USDJPY' });

    expect(p.resolution()).toBe('240');
    expect(feed.getBars).toHaveBeenLastCalledWith('USDJPY', '240', 0, expect.any(Number), 1500);
  });

  it('a typed interval in the URL opens on it (CC-I8)', () => {
    const { p, feed, follow } = setup({ tf: '7' });
    follow({ symbol: 'USDJPY' });
    expect(p.resolution()).toBe('7');
    expect(feed.getBars).toHaveBeenLastCalledWith('USDJPY', '7', 0, expect.any(Number), 1500);
  });
});

describe('C26 main candle selection', () => {
  function controlled() {
    const { p, feed } = setup({}, true);
    const account = signal('7');
    const identity = signal('org1');
    const requests = new RequestSequencer();
    const refusal = signal<string | null>(null);
    const historyLoaded = vi.fn();
    const pending: { resolve: (bars: unknown) => void; reject: (reason: unknown) => void }[] = [];
    // Simulate a transport that resolves even after cancellation.
    feed.getBars.mockImplementation(
      () => new Promise((resolve, reject) => pending.push({ resolve, reject })),
    );
    p.resolution.set('240');
    Object.assign(p, {
      readability: true,
      destroyRef: { destroyed: false },
      displayAuth: { isAuthenticated: () => true, hasPermission: () => true },
      candleAccessVersion: 0,
      candleRequests: requests,
      accountScope: { accountIdsKey: account },
      readerIdentity: identity,
      exportReader: signal(''),
      candleScope: () => JSON.stringify([identity(), account(), p.symbol(), p.resolution()]),
      candleRefusal: refusal,
      host: () => ({ historyLoaded }),
      syntheticTicks: { reset: vi.fn() },
      feedAge: new FeedAgeClock(),
      syntheticNote: signal(null),
      loadEvents: vi.fn(),
    });
    return { p, feed, pending, account, identity, refusal, historyLoaded, requests };
  }
  const bars = [{ time: 1000, open: 1, high: 3, low: 1, close: 2, volume: 1 }];

  function interruptedLoad(resolution: string) {
    const fixture = controlled();
    const { p, feed } = fixture;
    const start = Date.UTC(2026, 8, 18, 8);
    const width = Number(resolution) * 60_000;
    const session = resolution === '120';
    const candle = (i: number) => ({
      ...bars[0],
      time: start + width * i,
      open: 10 + i,
      high: 10 + i,
      low: 10 + i,
      close: 10 + i,
      ...(session ? { closeTime: start + width * (i + 1) } : {}),
    });
    const minuteBarsSince = vi.fn(async () => [candle(1), candle(2)]);
    const sessionTail = vi.fn(async () =>
      [0, 1, 2].map((i) => ({ ...candle(i), forming: i === 2 })),
    );
    Object.assign(feed, { minuteBarsSince, sessionTail, gridOf: () => ({ kind: 'epoch' }) });
    Object.assign(p, {
      warmSessions: { all: () => [] },
      tradeLayers: { loadPaper: vi.fn() },
      instruments: { lookupState: () => 'missing' },
      resolutionLabel: () => resolution,
    });
    p.resolution.set(resolution);
    return { ...fixture, start, candle, minuteBarsSince, sessionTail };
  }

  it.each(['1', '60', '120'])(
    'recovers the missed %s bars once when a reconnect beats the main page',
    async (resolution) => {
      const { p, feed, pending, start, candle, minuteBarsSince, sessionTail } =
        interruptedLoad(resolution);
      const load = p.reload();
      p['runCatchUp'](new Set(['trading-reconnected']), vi.fn());
      p['runCatchUp'](new Set(['visible']), vi.fn());
      expect(minuteBarsSince).not.toHaveBeenCalled();
      expect(sessionTail).not.toHaveBeenCalled();
      pending[0].resolve({ bars: [candle(0)] });
      await load;
      await Promise.resolve();
      expect(feed.getBars).toHaveBeenCalledTimes(1);
      if (resolution === '120') {
        expect(sessionTail).toHaveBeenCalledExactlyOnceWith(
          'EURUSD',
          '120',
          start,
          expect.any(AbortSignal),
          expect.any(Function),
        );
        expect(minuteBarsSince).not.toHaveBeenCalled();
      } else {
        expect(minuteBarsSince).toHaveBeenCalledExactlyOnceWith(
          'EURUSD',
          start + 1,
          expect.any(AbortSignal),
        );
        expect(sessionTail).not.toHaveBeenCalled();
      }
      expect(p.session.bars()).toEqual([candle(0), candle(1), candle(2)]);
    },
  );

  it.each(['refresh', 'reader', 'cancel', 'replay', 'denial', 'normal', 'empty', 'destroy'])(
    'does not carry the initial catch-up past %s',
    async (change) => {
      const { p, pending, identity, candle, minuteBarsSince, sessionTail } = interruptedLoad('1');
      const first = p.reload();
      await p.session.syncFormingBars(change !== 'normal');
      if (change === 'cancel') p.session.cancelLiveRecovery();
      if (change === 'replay')
        Object.assign(p, { replayActive: () => true, replayHead: () => null });
      if (change === 'destroy') Object.assign(p['destroyRef'], { destroyed: true });
      if (change === 'reader') identity.set('org2');
      if (change === 'refresh' || change === 'reader') {
        const next = p.reload();
        pending[1].resolve({ bars: [candle(2)] });
        await next;
      }
      if (change === 'denial') pending[0].reject({ status: 403 });
      else pending[0].resolve({ bars: change === 'empty' ? [] : [candle(0)] });
      await first;
      expect(minuteBarsSince).not.toHaveBeenCalled();
      expect(sessionTail).not.toHaveBeenCalled();
      if (change === 'refresh' || change === 'reader')
        expect(p.session.bars()).toEqual([candle(2)]);
      if (change === 'empty') expect(p.error()).not.toContain('Could not load candles');
    },
  );

  it('keeps a normal M1 load quiet without a catch-up or with readability off', async () => {
    for (const readable of [true, false]) {
      const { p, feed } = setup({}, readable);
      const start = Date.UTC(2026, 8, 18, 8);
      const minuteBarsSince = vi.fn(async () => []);
      Object.assign(feed, { minuteBarsSince });
      const session = p.session;
      session.resolution.set('1');
      session.beginLoad('EURUSD', '1');
      if (!readable) await session.syncFormingBars(true);
      const input = [{ ...bars[0], time: start }];
      session.acceptBars('EURUSD', '1', input);
      session.resetFormingState(input, '1');
      expect(minuteBarsSince).not.toHaveBeenCalled();
      expect(session.bars()).toBe(input);
    }
  });

  it('shows the pending leg instead of a no-data error when the first join is empty', async () => {
    const { p, pending } = controlled();
    p.symbol.set('RATIO(EURUSD,GBPUSD)');
    p.resolution.set('1');
    const timer = vi.spyOn(p.session, 'syncFormingBars').mockResolvedValue();
    const waiting = { symbol: 'GBPUSD', time: Date.UTC(2026, 8, 18, 10) };
    const main = p.reload();
    pending[0].resolve({
      bars: [],
      synthetic: { bars: [], lastA: 4, lastB: null, carriedA: 0, carriedB: 0, dropped: 0, waiting },
    });
    await main;
    expect(p.session.waitingForLeg()).toContain('GBPUSD · 2026-09-18 10:00 UTC');
    expect(p.session.error()).toBeNull();
    expect(timer).toHaveBeenCalledOnce();
  });

  it.each([
    ['SPREAD(EURUSD,GBPUSD,2)', true, ['EURUSD', 'GBPUSD']],
    ['RATIO(EURUSD,GBPUSD)', true, ['EURUSD', 'GBPUSD']],
    ['RATIO(EURUSD,GBPUSD)', false, ['RATIO(EURUSD,GBPUSD)']],
    ['EURUSD', true, ['EURUSD']],
  ] as const)(
    'watches, reads and releases only the selected calendars on %s with readability %s',
    (symbol, readable, expected) => {
      const { p, feed } = controlled();
      const release = vi.fn();
      const watch = vi.fn((name: string) => () => release(name));
      const stateOf = vi.fn((name: string) => ({
        open: name !== 'GBPUSD',
        nextClose: null,
        nextOpen: null,
      }));
      Object.assign(feed, { factsOf: () => null });
      Object.assign(p, {
        readability: readable,
        marketSessions: { watch, stateOf },
        observedBars: () => [],
        sessionSpec: () => null,
        liveAt: () => null,
        marketClock: () => Date.now(),
      });
      p.symbol.set(symbol);
      const cleanup = p['watchMarkets'](symbol);
      const result = p['readMarketView']();
      cleanup();
      expect(watch.mock.calls.flat()).toEqual(expected);
      expect(stateOf.mock.calls.flat()).toEqual(expected);
      expect(release.mock.calls.flat()).toEqual(expected);
      expect(result.label).toBe(expected.length === 2 ? 'GBPUSD closed' : 'Market open');
    },
  );

  it('seeds the first live ratio from the accepted answer even after a different history join', async () => {
    const { p, feed, pending } = controlled();
    p.symbol.set('RATIO(EURUSD,GBPUSD)');
    p.feedAge.recordPair('EURUSD', 800, 'GBPUSD', 900);
    const ticks = new SyntheticTicks();
    Object.assign(p, { syntheticTicks: ticks });
    const synthetic = { bars, lastA: 4, lastB: 2, carriedA: 0, carriedB: 0, dropped: 0 };
    const otherBuild = vi.fn(() => ({ ...synthetic, lastB: 4, carriedA: 3 }));
    Object.assign(feed, { syntheticBuildOf: otherBuild });
    const main = p.reload();
    pending[0].resolve({ bars, synthetic });
    await main;
    expect(ticks.price('EURUSD', 6)).toBe(3);
    expect(p.feedAge.ageMs(1000)).toBeNull();
    expect(p.feedAge.olderLeg).toBeNull();
    expect(p['syntheticNote']()).not.toContain('3 bars');
    expect(otherBuild).not.toHaveBeenCalled();
  });

  it('selects the actual candle reader before any request, retires it on refusal and leaves the flag-off path alone', async () => {
    const { p, pending, feed, account, identity } = controlled();
    const initial = p.reload();
    expect(feed.selectReader).toHaveBeenCalledExactlyOnceWith('org1', '7');
    expect(feed.selectReader.mock.invocationCallOrder[0]).toBeLessThan(
      feed.getBars.mock.invocationCallOrder[0],
    );
    pending[0].resolve({ bars });
    await initial;
    account.set('8');
    identity.set('org2');
    const next = p.reload();
    expect(feed.selectReader).toHaveBeenLastCalledWith('org2', '8');
    pending[1].reject({ status: 403 });
    await next;
    expect(feed.selectReader).toHaveBeenLastCalledWith(null);
    expect(feed.getBars).toHaveBeenCalledTimes(2);
    const old = setup();
    void old.p.reload();
    expect(old.feed.selectReader).not.toHaveBeenCalled();
  });

  it.each(['history', 'session', 'minute'])(
    'blocks review after a current %s denial through retry until fresh bars arrive',
    async (channel) => {
      const { p, pending, feed, refusal } = controlled();
      const denied = new ScriptingApiError('Venue unavailable', '-403-entitlement');
      Object.assign(feed, {
        sessionTail: vi.fn().mockRejectedValue(denied),
        minuteBarsSince: vi.fn().mockRejectedValue(denied),
      });
      if (channel === 'minute') p.resolution.set('1');
      const initial = p.reload();
      pending[0].resolve({ bars });
      await initial;
      expect(p['recoveryScope']()).toBe(p['candleScope']());
      const recover = channel === 'history' ? p.loadOlder() : p.session.syncFormingBars(true);
      if (channel === 'history') pending[1].reject(denied);
      await recover;
      expect(p['exportReader']()).toBe('');
      expect(p['recoveryScope']()).toBeNull();
      expect(p.error()).toBe('Venue unavailable');
      expect(refusal()).toBe('Venue unavailable');
      expect(p.loading()).toBe(false);
      expect(p.session.bars()).toBe(bars);
      const retry = p.reload();
      expect(p['exportReader']()).toBe('');
      pending.at(-1)!.resolve({ bars });
      await retry;
      expect(p['exportReader']()).toBe('org1');
      expect(p.error()).toBeNull();
      expect(refusal()).toBeNull();
    },
  );

  it('does not label a transport error or a superseded refusal as lost access', async () => {
    const { p, pending, refusal, account } = controlled();
    const initial = p.reload();
    pending[0].resolve({ bars });
    await initial;
    const network = p.loadOlder();
    pending[1].reject(new Error('offline'));
    await network;
    expect(p['exportReader']()).toBe('org1');
    const late = p.loadOlder();
    account.set('8');
    pending[2].reject({ status: 403 });
    await late;
    expect(p['exportReader']()).toBe('org1');
    expect(p.error()).toBeNull();
    expect(refusal()).toBeNull();
  });

  it.each(['authentication', 'permission'])(
    'rechecks %s at delivery and before a retry, without an extra request',
    async (kind) => {
      const { p, pending, feed } = controlled();
      const request = p.reload();
      Object.assign(p, {
        displayAuth: {
          isAuthenticated: () => kind !== 'authentication',
          hasPermission: () => kind !== 'permission',
        },
      });
      pending[0].resolve({ bars });
      await request;
      expect(p.session.bars()).toEqual([]);
      expect(p['exportReader']()).toBe('');
      expect(p.loading()).toBe(false);
      await p.reload();
      expect(feed.getBars).toHaveBeenCalledTimes(1);
    },
  );

  it('revoking market data during a load prevents a late success even after permission returns', async () => {
    const { p, pending, historyLoaded } = controlled();
    const initial = p.reload();
    pending[0].resolve({ bars });
    await initial;
    const refresh = p.reload();
    p['revokeCandleAccess']();
    pending[1].resolve({ bars: [{ ...bars[0], close: 100 }] });
    await refresh;
    expect(p['exportReader']()).toBe('');
    expect(p.loading()).toBe(false);
    expect(p.session.bars()).toBe(bars);
    expect(historyLoaded).toHaveBeenCalledTimes(2);
  });

  it('cannot revive refused candles with the Focus return callback', async () => {
    const { p, pending, refusal } = controlled();
    const initial = p.reload();
    pending[0].resolve({ bars });
    await initial;
    const restore = p['holdCandleReader']();
    const older = p.loadOlder();
    pending[1].reject({ status: 403 });
    await older;
    expect(p.error()).toMatch(/access/i);
    expect(refusal()).toBeNull();
    const next = p.reload();
    pending[2].resolve({ bars });
    await next;
    expect(p['exportReader']()).toBe('org1');
    restore();
    expect(p['exportReader']()).toBe('');
  });

  it('rejects a late A success and B error after switching A → B → A, including loading cleanup', async () => {
    const { p, pending, historyLoaded, feed } = controlled();
    const a = p.reload();
    p.symbol.set('GBPUSD');
    const b = p.reload();
    p.symbol.set('EURUSD');
    const latest = p.reload();
    expect(
      feed.getBars.mock.calls.map((args: unknown[]) => (args[5] as AbortSignal).aborted),
    ).toEqual([true, true, false]);
    pending[0].resolve({ bars });
    pending[1].reject(new Error('old selection'));
    await Promise.all([a, b]);
    expect(p['session'].bars()).toEqual([]);
    expect(p['exportReader']()).toBe('');
    expect(p.error()).toBeNull();
    expect(p.loading()).toBe(true);
    expect(historyLoaded).not.toHaveBeenCalled();
    pending[2].resolve({ bars });
    await latest;
    expect(p['session'].bars()).toEqual(bars);
    expect(p['exportReader']()).toBe('org1');
    expect(p.error()).toBeNull();
    expect(p.loading()).toBe(false);
    expect(historyLoaded).toHaveBeenCalledOnce();
    expect(p['loadEvents']).toHaveBeenCalledOnce();
  });

  it('requires a fresh candle response for the new reader before reviewing the same series', async () => {
    const { p, pending, identity, account, feed } = controlled();
    const market = signal(true);
    const host = { historyLoaded: vi.fn(), paintedRecords: vi.fn(() => []) };
    Object.assign(feed, {
      factsOf: () => ({ source: { id: 'venue', kind: 'venue', label: 'Market feed' } }),
    });
    Object.assign(p, {
      host: () => host,
      destroyRef: { destroyed: false },
      barsFor: p['session'].barsFor,
      accountScope: { accountIdsKey: account, accountIds: () => [Number(account())] },
      displayAuth: {
        isAuthenticated: () => true,
        hasPermission: (key: string) => key === Permission.MarketdataRead && market(),
        permissions: () => (market() ? [Permission.MarketdataRead] : []),
      },
      informationCut: () => LIVE_CUT,
      resolutionLabel: () => '4h',
      style: () => 'candles',
      styleLabel: () => 'Candles',
      timezone: () => 'UTC',
      liveSourceId: () => null,
      chartDisplay: () => ({ preferences: {} }),
      overlaySettings: { layerGroupOpacity: () => 1 },
      showClosedTrades: () => false,
      showPositions: () => false,
      workspace: { active: () => ({ id: 1 }) },
      scriptResults: () => [],
    });
    const review = () => p['exportScope']();
    const first = p.reload();
    expect(review()).toBeNull();
    pending[0].resolve({ bars });
    await first;
    const initial = review();
    expect(initial?.context.source).toBe('Market feed');
    account.set('8');
    expect(review()?.key).not.toEqual(initial!.key);
    expect(review()).not.toBeNull();
    identity.set('org2');
    expect(review()).toBeNull();
    const next = p.reload();
    identity.set('org3');
    pending[1].resolve({ bars });
    await next;
    expect(p['exportReader']()).toBe('org1');
    expect(review()).toBeNull();
    const final = p.reload();
    pending[2].resolve({ bars });
    await final;
    expect(review()?.context.symbol).toBe(p.symbol());
    expect(p['exportReader']()).toBe('org3');
    market.set(false);
    expect(review()).toBeNull();
  });

  describe('when the account list fills after the page has opened', () => {
    /** The page on 1h with the real feed: the lookup of the session is still pending. */
    async function opened() {
      const c = controlled();
      const answers: Subject<unknown>[] = [];
      const chartBars = vi.fn(() => {
        const answer = new Subject<unknown>();
        answers.push(answer);
        return answer;
      });
      const injector = Injector.create({
        providers: [
          { provide: MarketDataService, useValue: {} },
          { provide: ScriptingService, useValue: { chartBars } },
          { provide: CandleFeedService, useClass: CandleFeedService },
        ],
      });
      const real = runInInjectionContext(injector, () => injector.get(CandleFeedService));
      Object.assign(c.feed, { learnSession: real.learnSession.bind(real) });
      c.p.resolution.set('60');
      c.account.set('');
      const load = c.p.reload();
      c.pending[0].resolve({ bars });
      await load;
      expect(chartBars).toHaveBeenCalledTimes(1);
      const answer = async (i: number) => {
        answers[i].next({ session: '0930-1600', timeZone: 'America/New_York', bars: [] });
        for (let n = 0; n < 5; n++) await Promise.resolve();
        return real.sessionOf(c.p.symbol())?.timeZone;
      };
      return { ...c, chartBars, answer };
    }

    it('asks again for the main symbol’s pending session, and keeps the loaded candles', async () => {
      const { p, account, feed, chartBars, answer } = await opened();
      account.set('7,8');
      expect(p['followCandleScope']()).toBe(false);
      expect(chartBars).toHaveBeenCalledTimes(2);
      expect(await answer(1)).toBe('America/New_York');
      expect(p['session'].bars()).toEqual(bars);
      expect(feed.getBars).toHaveBeenCalledTimes(1);
      // Known now: another change sends nothing.
      account.set('7');
      p['followCandleScope']();
      expect(chartBars).toHaveBeenCalledTimes(2);
    });

    it('asks nothing for another reader or after a loss of permission', async () => {
      const { p, account, identity, chartBars } = await opened();
      identity.set('org2');
      p['followCandleScope']();
      identity.set('org1');
      p['displayAuth'].hasPermission = () => false;
      account.set('9');
      p['followCandleScope']();
      expect(chartBars).toHaveBeenCalledTimes(1);
    });

    it.each([
      ['asks again for a session still pending', false],
      ['sends nothing for a known session', true],
    ])('%s after a symbol switch inside Focus and the return', async (_, known) => {
      const { p, chartBars, answer } = await opened();
      const symbol = p.symbol();
      if (known) await answer(0);
      const hold = { holdForFocus: () => vi.fn() };
      const resumeSplit = vi.fn();
      Object.assign(p, {
        restored: true,
        pageElement: { nativeElement: document.createElement('div') },
        pageInjector: TestBed.inject(Injector),
        focusSession: new FocusSession(),
        barsFor: p['session'].barsFor,
        host: () => ({
          historyLoaded: vi.fn(),
          selectedMark: () => null,
          viewState: () => null,
          focusChart: vi.fn(),
        }),
        linked: { activePaneChosen: () => false },
        drawings: {
          setScope: vi.fn(),
          selectedIds: () => [],
          selectedId: () => null,
          symbolDrawings: () => [],
          selectMany: vi.fn(),
        },
        chartPanels: { open: signal(null) },
        overlaySettings: { previousStrategyFilter: signal(null) },
        eventsState: hold,
        tradeLayers: hold,
        compareState: hold,
        split: { holdForFocus: () => resumeSplit },
        fundamentalPanes: hold,
        captureState: () => ({}),
        activeMode: () => null,
        modeTarget: () => null,
        holdSyntheticTicks: () => vi.fn(),
        holdDisplayRanges: vi.fn(),
        applyChartSettings: vi.fn(),
        applyModeTarget: vi.fn(),
        abortAllRuns: vi.fn(),
      });
      const signals = { layoutMenuOpen: false, comparePanels: [], splitLayout: '1', mainLink: 0 };
      for (const [name, value] of Object.entries({
        ...signals,
        ...{ chartSync: {}, watchlistOpen: false, scriptRuns: [], focusMode: null },
        ...{ dockWidth: 300, calendarAll: false, calendarMinImpact: 'Low', sidePane: 'none' },
      }))
        Object.assign(p, { [name]: signal<unknown>(value) });
      p.enterFocus();
      p.symbol.set('USDJPY');
      void p.reload();
      expect(chartBars).toHaveBeenCalledTimes(2);
      p.returnFromFocus();
      expect(resumeSplit).toHaveBeenCalledTimes(1);
      expect(p.symbol()).toBe(symbol);
      expect(p['session'].bars()).toEqual(bars);
      expect(chartBars).toHaveBeenCalledTimes(known ? 2 : 3);
      if (!known) {
        expect(chartBars).toHaveBeenLastCalledWith(expect.objectContaining({ symbol }));
        expect(await answer(2)).toBe('America/New_York');
      }
    });

    it('drops the repeated lookup when the reader changes before it answers', async () => {
      const { p, account, identity, answer } = await opened();
      account.set('7');
      p['followCandleScope']();
      identity.set('org2');
      expect(await answer(1)).toBeUndefined();
    });
  });

  it('only reports an entitlement refusal for the newest refresh, and clears it on retry', async () => {
    const { p, pending, refusal, historyLoaded } = controlled();
    const first = p.reload();
    const latest = p.reload();
    pending[1].reject(new ScriptingApiError('No venue licence', '-403-entitlement'));
    await latest;
    pending[0].resolve({ bars });
    await first;
    expect(refusal()).toBe('No venue licence');
    expect(p.error()).toBe('No venue licence');
    expect(historyLoaded).toHaveBeenCalledOnce();
    const retry = p.reload();
    expect(refusal()).toBeNull();
    pending[2].reject(new Error('network'));
    await retry;
    expect(p.error()).toContain('network');
    expect(refusal()).toBeNull();
  });

  it('drops answers between scope mutation and the next effect and after teardown', async () => {
    const { p, pending, account, identity, requests, historyLoaded } = controlled();
    for (const change of [
      () => account.set('8'),
      () => identity.set('org2'),
      () => requests.dispose(),
    ]) {
      const read = p.reload();
      change();
      pending.at(-1)!.resolve({ bars });
      await read;
      expect(p['session'].bars()).toEqual([]);
      expect(historyLoaded).not.toHaveBeenCalled();
    }
  });
});
