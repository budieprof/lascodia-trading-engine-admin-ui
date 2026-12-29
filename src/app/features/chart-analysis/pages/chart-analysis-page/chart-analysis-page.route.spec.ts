import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { Injector, runInInjectionContext, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { convertToParamMap } from '@angular/router';
import { of, Subject } from 'rxjs';

import { RequestSequencer } from '../../datafeed/quality/request-sequencer';
import { parseSynthetic, SyntheticTicks } from '../../compare/synthetic';
import type { Bar, SessionBar } from '../../datafeed/candle-feed.service';
import { checkedSyntheticBars, type RecoveredLegs } from '../../datafeed/synthetic-recovery';
import { TradingCalendar } from '../../datafeed/session-calendar';
import { FeedAgeClock } from '../../datafeed/feed-age';
import { ReplayController, type ReplayDeps } from '../../replay/replay-controller';
import { ReplayScriptSessions } from '../../replay/replay-script-sessions';
import type { ChartScriptService } from '../../scripts/chart-script.service';
import { normalizeOutputs } from '@shared/pine-chart/model/normalize';
import type {
  PineReplayFrame,
  PineReplayStartResponse,
} from '@shared/pine-chart/model/pine-outputs.types';
import { seedScriptAttachments, attachScriptEngine } from './chart-analysis-page.engine.testing';
import { realtimePageState } from './chart-analysis-page.realtime.testing';
import { ChartTimeNavigator } from './chart-time-navigator';
import { LIVE_CUT } from '../../replay/cut/information-cut';
import { buildSelection } from '../../lab/selection/selection';
import { cutOf, resultMarks, resultsTrialOf } from '../../lab/results/results-model';
import { readWindow } from '../../lab/overlays/overlay-geometry';
import { editorErrorBar, tradeJump } from '../../scripts/diagnostics/bar-jump';
import { ensureTestBed } from '@core/testing/zoneless-test-bed';
import { Permission } from '@core/auth/permissions.generated';
import type { CandleDto, PagerRequest } from '@core/api/api.types';
import { MarketDataService } from '@core/services/market-data.service';
import { ScriptingApiError, ScriptingService } from '@core/services/scripting.service';
import { CandleFeedService, toBar } from '../../datafeed/candle-feed.service';
import { FocusSession } from '../../workspace/modes/focus-session';
import { ChartAnalysisPageComponent, type ChartScriptRun } from './chart-analysis-page.component';
import { ChartSessionStore, type ChartSessionFeed } from './chart-session-store';
import { browserCatchUpEnv, CATCH_UP_SETTLE_MS } from './chart-catch-up';
import { browserSchedulerEnv, ChartScheduler } from './chart-scheduler';

// The page's symbol switch and its URL follower, run against just the state they touch (as the
// page's dock and editor specs do). The feed's history request never answers: what is counted is
// how many loads a switch starts, which is how many history requests reach the engine.

ensureTestBed();

type Page = ChartAnalysisPageComponent & Record<string, any>;

function setup(url: { tf?: string } = {}, readable = false, tickData?: ReplayDeps['tickData']) {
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
          reader: () => p['recoveryReader'](),
          navigationReader: () => p['navigationReader'](),
          live: () => !p.replayActive(),
          failed: (error, source) => p['recoveryFailed'](error, source),
        }
      : undefined,
    feed: feed as unknown as ChartSessionFeed,
    host: () => (readable ? p['host']() : null),
    replay: () => p.replay,
    loadEvents: () => undefined,
    extendCompareBars: () => Promise.resolve(),
  });
  const facts = signal({ resolving: false, assetClass: 'Fx' });
  const fetchIntrabar = vi.fn(async (): Promise<Bar[]> => []);
  const replay = new ReplayController({
    readability: readable,
    bars: session.bars,
    heldResolution: () => session.barsFor()?.resolution,
    resolution: session.resolution,
    digits: () => 5,
    symbolFacts: () => ({ pipSize: 0.0001, unitLabel: 'pips', valuePerPrice: 100_000 }),
    fetchIntrabar,
    tickData,
  });
  replay.intrabar.set(false);
  Object.assign(p, {
    session,
    symbol: session.symbol,
    resolution: session.resolution,
    replay,
    replayActive: replay.active,
    replayHead: () => replay.closedHead()?.time ?? null,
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
    ...seedScriptAttachments(p),

    replacedNotice: signal(null),
    engine: { suspendForAccess: vi.fn() },
    split: { deny: vi.fn() },
    compareState: { deny: vi.fn() },
    loadTradingOverlays: vi.fn(),
    feed,
  });
  /** The router's paramMap emitting `params` (the page subscribes `followRoute` to it). */
  const follow = (params: Record<string, string>): void =>
    p['followRoute'](convertToParamMap(params));
  /** The symbols the history requests were for, in order. */
  const loads = (): string[] => feed.getBars.mock.calls.map((c: unknown[]) => c[0] as string);
  return { p, feed, router, follow, loads, facts, fetchIntrabar };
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
  function controlled(readable = true, tickData?: ReplayDeps['tickData']) {
    const { p, feed, fetchIntrabar } = setup({}, readable, tickData);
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
      readability: readable,
      destroyRef: { destroyed: false },
      displayAuth: { isAuthenticated: () => true, hasPermission: () => true },
      candleAccessVersion: 0,
      candleRequests: readable ? requests : null,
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
    return { p, feed, pending, account, identity, refusal, historyLoaded, requests, fetchIntrabar };
  }
  const bars = [{ time: 1000, open: 1, high: 3, low: 1, close: 2, volume: 1 }];

  it('retries a failed saved-script read once when Reload accepts candles', async () => {
    const { p, identity, pending } = controlled();
    const item = { key: 'mine:9', name: 'Mine', pineSource: 'plot(close)', kind: 'indicator' };
    const values = { len: 7 };
    const first = new Subject<unknown>();
    const latest = vi
      .fn()
      .mockReturnValueOnce(first)
      .mockReturnValueOnce(
        of({ id: '9', name: 'Changed', source: 'plot(low)', kind: 'indicator' }),
      );
    const runScript = vi.fn();
    Object.assign(p, {
      destroyRef: { destroyed: false, onDestroy: () => () => {} },
      ...seedScriptAttachments(p, [
        { reader: identity(), item, values } as unknown as ChartScriptRun,
      ]),
      chartBasis: signal('standard'),

      scriptAccess: signal({ reader: identity(), allowed: true }),
      chartScripts: { latest },
      engine: { setFailure: vi.fn(), dropFailure: vi.fn() },
      runScript,
    });
    p.attachments.read(item as ChartScriptRun['item']);
    p['syncPinePermissions']();
    expect(latest).toHaveBeenCalledExactlyOnceWith('9');
    first.error(new Error('Unavailable'));
    const load = p.reload();
    expect(latest).toHaveBeenCalledOnce();
    expect(runScript).not.toHaveBeenCalled();
    pending[0].resolve({ bars });
    await load;
    expect(p.error()).toBeNull();
    expect(latest.mock.calls).toEqual([['9'], ['9']]);
    expect(runScript).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ key: item.key, pineSource: 'plot(low)' }),
      values,
      true,
    );
  });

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
          expect.any(Function),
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

  function firstPair(
    kind = 'SPREAD',
    resolution: '1' | '15' | '60' | '120' = '60',
    readable = true,
  ) {
    const fixture = controlled(readable);
    const { p, feed, pending } = fixture;
    const symbol = kind + '(EURUSD,GBPUSD)';
    const H = 3_600_000,
      M = 60_000,
      start = Date.UTC(2026, 8, 18, 10);
    const clock = { now: start + 10 * M + 500 };
    const ticks = new SyntheticTicks();
    const quote = signal({ bid: 71, ask: 72, at: start });
    const original = quote();
    p.symbol.set(symbol);
    p.resolution.set(resolution);
    Object.assign(p, {
      synthetic: () => parseSynthetic(p.symbol()),
      syntheticTicks: ticks,
      serverClock: { now: () => clock.now, skewMs: () => 0 },
      liveAt: signal(null),
      liveQuote: quote,
      liveSourceId: signal(null),
      quoteDelay: signal(null),
      warmSessions: { all: () => [] },
      tradeLayers: { loadPaper: vi.fn() },
    });
    if (readable)
      Object.assign(p.session['deps'].recovery!, {
        feedNow: () => clock.now,
        reconcileLegs: (legs: RecoveredLegs, before?: number) => p['reconcileLegs'](legs, before),
      });
    const work: {
      leg: string;
      since: number;
      signal: AbortSignal;
      resolve: (bars: Bar[]) => void;
      reject: (e: unknown) => void;
    }[] = [];
    const wait = (leg: string, since: number, signal: AbortSignal) =>
      new Promise<Bar[]>((resolve, reject) => work.push({ leg, since, signal, resolve, reject }));
    const cached = vi.fn(() => ({ lastA: 91, lastB: 41 }));
    Object.assign(feed, {
      gridOf: () => ({ kind: 'epoch' }),
      minuteBarsSince: wait,
      sessionTail: (leg: string, _: string, since: number, signal: AbortSignal) =>
        wait(leg, since, signal),
      syntheticBuildOf: cached,
    });
    const bar = (time: number, n: number): Bar => ({
      time,
      open: n,
      close: n,
      high: n,
      low: n,
      volume: 0,
    });
    const period = (time: number, n: number, forming = false): SessionBar => ({
      ...bar(time, n),
      forming,
      closeTime: time + 2 * H,
    });
    const seed = (index = 0, time = start - H) => {
      const row = (n: number) => (resolution === '120' ? period(start - 2 * H, n) : bar(time, n));
      const synthetic = checkedSyntheticBars(
        p['feed'],
        parseSynthetic(symbol)!,
        resolution,
        [row(10)],
        [row(2)],
      );
      pending[index].resolve({ bars: synthetic.bars, synthetic });
      return synthetic.bars;
    };
    const finish = async () => {
      for (const w of work) {
        const price = w.leg === 'EURUSD' ? 10 : 4;
        w.resolve(
          resolution === '120'
            ? [period(start - 2 * H, price), period(start, price, true)]
            : [bar(start, price), bar(start + 9 * M, price)],
        );
      }
      await p.session.syncFormingBars();
    };
    const reconnect = () => p['runCatchUp'](new Set(['trading-reconnected']), vi.fn());
    const push = (leg: string, bid: number, ago: number) =>
      p['applyTick']({ symbol: leg, bid, timeUtc: clock.now - ago });
    return {
      ...fixture,
      ticks,
      quote,
      original,
      work,
      start,
      clock,
      seed,
      finish,
      bar,
      reconnect,
      push,
      cached,
    };
  }

  it.each(['spread', 'ratio', 'account', 'reader', 'refusal', 'replacement', 'session'])(
    'resumes paused Pine only on the first accepted synthetic bars (%s)',
    async (change) => {
      const sessionGrid = change === 'session';
      const { p, pending, identity, account, start, work, finish } = firstPair(
        change === 'ratio' ? 'RATIO' : 'SPREAD',
        sessionGrid ? '120' : '1',
      );
      const clock = vi.spyOn(Date, 'now').mockReturnValue(start + 600_500);
      onTestFinished(() => {
        clock.mockRestore();
      });
      const runScript = vi.fn();
      const rerunScripts = vi.fn();
      Object.assign(p, {
        bars: p.session.bars,
        barsFor: p.session.barsFor,
        chartScripts: { savedScripts: () => [] },
        runScript,
        rerunScripts,
        destroyRef: { destroyed: false, onDestroy: () => () => undefined },
      });
      p.attachments.restore(
        [
          {
            key: 'mine:9',
            source: 'mine',
            kind: 'indicator',
            name: 'Length',
            values: { len: 14 },
            pineSource: 'plot(close)',
          },
        ],
        identity(),
      );
      TestBed.runInInjectionContext(() => p['watchLivePine']());
      const load = p.reload();
      const waiting = { symbol: 'GBPUSD', time: sessionGrid ? start - 7_200_000 : start };
      pending[0].resolve({
        bars: [],
        synthetic: {
          bars: [],
          lastA: 10,
          lastB: null,
          carriedA: 0,
          carriedB: 0,
          dropped: 0,
          waiting,
        },
      });
      await load;
      TestBed.tick();
      expect(p.session.waitingForLeg()).toContain('GBPUSD');
      expect(runScript).not.toHaveBeenCalled();
      if (sessionGrid) void p.session.syncFormingBars();
      expect(work).toHaveLength(2);
      await finish();
      expect(p.session.bars().length).toBeGreaterThan(0);
      // A denial or navigation can win before the live-bars effect runs.
      if (change === 'reader') identity.set('org2');
      if (change === 'refusal') p['revokeCandleAccess']('Access refused');
      if (change === 'replacement') void p.reload();
      if (change === 'account') {
        account.set('7,9');
        p['followCandleScope']();
      }
      TestBed.tick();
      const resume = !['reader', 'refusal', 'replacement'].includes(change);
      expect.soft(runScript).toHaveBeenCalledTimes(Number(resume));
      if (resume)
        expect
          .soft(runScript)
          .toHaveBeenCalledWith(
            expect.objectContaining({ key: 'mine:9', pineSource: 'plot(close)' }),
            { len: 14 },
            true,
          );
      expect.soft(rerunScripts).not.toHaveBeenCalled();
      identity.set('org1');
      p.session.bars.update((rows) => [...rows]);
      TestBed.tick();
      expect(runScript).toHaveBeenCalledTimes(Number(resume));
      if (resume) expect(rerunScripts).toHaveBeenCalledOnce();
    },
  );

  const grids = ['1', '60', '120'] as const;
  it.each(['SPREAD', 'RATIO'].flatMap((kind) => grids.map((res) => [kind, res] as const)))(
    'recovers independent %s prints on %s when both arrive before the first page',
    async (kind, res) => {
      const { p, clock, start, push, seed, reconnect, work, finish, quote, original, cached } =
        firstPair(kind, res);
      const initial = p.reload();
      push('EURUSD', 12, 100);
      reconnect();
      push('gbpusd', 3, 300);
      push('GBPUSD', 1, 301);
      push('EURUSD', 81, 101);
      expect(work).toHaveLength(0);
      seed();
      await initial;
      expect(work.map((w) => w.leg)).toEqual(['EURUSD', 'GBPUSD']);
      await finish();
      expect(p.session.bars().at(-1)).toMatchObject({
        time: res === '1' ? start + 600_000 : start,
        close: kind === 'SPREAD' ? 9 : 4,
      });
      expect(p.feedAge.ageMs(clock.now)).toBe(300);
      expect(p.feedAge.olderLeg).toBe('GBPUSD');
      expect(quote()).toBe(original);
      expect(cached).not.toHaveBeenCalled();
      push('EURUSD', 90, 101);
      push('GBPUSD', 4, 250);
      expect(p.session.bars().at(-1)?.close).toBe(kind === 'SPREAD' ? 8 : 3);
      expect(quote().at).toBe(clock.now - 100);
      expect(p.feedAge.ageMs(clock.now)).toBe(250);
    },
  );

  it.each(grids)(
    'keeps the first leg across the %s seed until the other leg ticks',
    async (res) => {
      const { p, clock, push, seed, reconnect, finish } = firstPair('RATIO', res);
      const initial = p.reload();
      reconnect();
      push('EURUSD', 12, 100);
      seed();
      await initial;
      push('GBPUSD', 3, 300);
      await finish();
      expect(p.session.bars().at(-1)?.close).toBe(4);
      expect(p.feedAge.ageMs(clock.now)).toBe(300);
      expect(p['legPrints']?.get('EURUSD')?.quotedAt).toBe(clock.now - 100);
      expect(p['legPrints']?.get('GBPUSD')?.quotedAt).toBe(clock.now - 300);
    },
  );

  it('does not join a pending leg with the previous pair or publish a quote from history', async () => {
    const { p, ticks, quote, original, push, seed, reconnect, finish } = firstPair();
    ticks.reset(parseSynthetic('RATIO(EURUSD,USDJPY)'), 91, 41);
    p['exportReader'].set('org1');
    const initial = p.reload();
    reconnect();
    push('EURUSD', 12, 200);
    push('USDJPY', 5, 100);
    expect(quote()).toBe(original);
    seed();
    await initial;
    await finish();
    expect(p.session.bars().at(-1)).toMatchObject({ open: 6, low: 6, high: 8, close: 8 });
    expect(p.feedAge.olderLeg).toBe('GBPUSD');
    expect(quote()).toBe(original);
  });

  it.each([true, false])(
    'holds both legs if the page beats reconnect settlement on 2h: %s',
    async (early) => {
      const { p, push, seed, reconnect, work, finish } = firstPair('SPREAD', '120');
      const initial = p.reload();
      push('EURUSD', 12, 200);
      p.session.cancelLiveRecovery('reconnect');
      push('GBPUSD', 3, 300);
      if (!early) reconnect();
      seed();
      await initial;
      if (early) reconnect();
      expect(work).toHaveLength(2);
      await finish();
      expect(p.session.bars().at(-1)?.close).toBe(9);
    },
  );

  it.each(['only A', 'B covered'])(
    'opens M1 with the recovered opposite price (%s) and no spurious range',
    async (mode) => {
      const { p, push, seed, reconnect, finish, clock, start, quote, original } = firstPair(
        'RATIO',
        '1',
      );
      const initial = p.reload();
      reconnect();
      push('EURUSD', 12, 100);
      if (mode === 'B covered') push('GBPUSD', 1, 600);
      seed();
      await initial;
      await finish();
      expect(p.session.bars().at(-1)).toMatchObject({
        time: start + 600_000,
        open: 3,
        close: 3,
        low: 3,
        high: 3,
      });
      expect(quote()).toBe(original);
      push('GBPUSD', 8, 599);
      expect(quote()).toBe(original);
      push('GBPUSD', 6, 200);
      expect(p.session.bars().at(-1)?.close).toBe(2);
      expect(p.feedAge.ageMs(clock.now)).toBe(200);
    },
  );

  it('ignores a pre-seed price belonging to the last closed M1 even before recovery lands', async () => {
    const { p, push, seed, reconnect, finish, start } = firstPair('RATIO', '1');
    const initial = p.reload();
    reconnect();
    push('GBPUSD', 1, 600);
    const history = seed(0, start + 540_000);
    await initial;
    push('EURUSD', 12, 100);
    expect(p.session.bars().at(-1)).toMatchObject({ open: 6, close: 6, high: 6, low: 6 });
    await finish();
    expect(p.session.bars()[0]).toEqual(history[0]);
  });

  it('keeps the seeded ratio leg until covered even if the tail takes 61 seconds', async () => {
    const { p, push, seed, reconnect, finish, clock, work, quote, original } = firstPair(
      'RATIO',
      '60',
    );
    const initial = p.reload();
    reconnect();
    push('EURUSD', 90, 100);
    seed();
    await initial;
    expect(work).toHaveLength(2);
    clock.now += 61_000;
    await finish();
    expect(p.session.bars().at(-1)?.close).toBe(22.5);
    expect(quote()).toBe(original);
    push('GBPUSD', 5, 50);
    expect(p.session.bars().at(-1)?.close).toBe(18);
  });

  it.each(['SPREAD', 'RATIO'])('ages each 120 leg at send across a slow %s poll', async (kind) => {
    const { p, push, seed, reconnect, finish, clock, work, quote, ticks } = firstPair(kind, '120');
    const initial = p.reload();
    reconnect();
    seed();
    await initial;
    await finish();
    // One leg is already older than 60 s at send. Only its price
    // should yield to the answer, even if the other leg ages in flight.
    push('GBPUSD', 3, 100);
    clock.now += 61_000;
    push('EURUSD', 12, 100);
    const snapshot = quote();
    const read = p.session.syncFormingBars();
    expect(work).toHaveLength(4);
    clock.now += 61_000;
    await finish();
    await read;
    const expected = kind === 'SPREAD' ? 8 : 3;
    expect(p.session.bars().at(-1)?.close).toBe(expected);
    expect(ticks.value()).toBe(expected);
    expect(quote()).toBe(snapshot);
    const next = p.session.syncFormingBars();
    await finish();
    await next;
    expect(work).toHaveLength(6);
    expect(p.session.bars().at(-1)?.close).toBe(kind === 'SPREAD' ? 6 : 2.5);
    push('EURUSD', 16, 50);
    expect(p.session.bars().at(-1)?.close).toBe(kind === 'SPREAD' ? 12 : 4);
  });

  it.each(['1', '60'] as const)(
    'keeps the uncovered %s spread leg through a slow read until the next minute covers it',
    async (res) => {
      const { p, push, seed, reconnect, finish, clock, work, quote, original, ticks, bar, start } =
        firstPair('SPREAD', res);
      const initial = p.reload();
      reconnect();
      const at = clock.now - 100;
      push('EURUSD', 12, 100);
      seed();
      await initial;
      expect(work).toHaveLength(2);
      clock.now += 61_000;
      await finish();
      const minute = start + 10 * 60_000;
      const time = res === '1' ? minute : start;
      expect(p.session.bars().at(-1)).toMatchObject({ time, close: 8 });
      expect(ticks.value()).toBe(8);
      expect(p['legPrints']?.get('EURUSD')).toMatchObject({ time: at, tick: true });
      expect(quote()).toBe(original);

      const covered = p.session.syncFormingBars();
      expect(work).toHaveLength(4);
      for (const w of work.slice(2)) {
        const value = w.leg === 'EURUSD' ? 11 : 4;
        w.resolve([bar(minute, value)]);
      }
      await covered;
      expect(p.session.bars().at(-1)).toMatchObject({ time, close: 7 });
      expect(ticks.value()).toBe(7);
      expect(p['legPrints']?.get('EURUSD')).toMatchObject({
        time: minute + 60_000,
        tick: false,
        quotedAt: at,
      });
      expect(quote()).toBe(original);
      push('GBPUSD', 5, 100);
      expect(p.session.bars().at(-1)?.close).toBe(6);
    },
  );

  it.each(['1', '60'] as const)(
    'holds a %s print at exclusive coverage even when it predates the request by 61 seconds',
    async (res) => {
      const { p, push, seed, reconnect, clock, work, ticks, bar, start } = firstPair('SPREAD', res);
      const initial = p.reload();
      reconnect();
      seed();
      await initial;
      const opening = p.session.syncFormingBars();
      for (const w of work) w.resolve([bar(start + 8 * 60_000, w.leg === 'EURUSD' ? 10 : 4)]);
      await opening;
      const at = start + 10 * 60_000;
      push('EURUSD', 12, clock.now - at);
      clock.now = at + 61_000;
      const read = p.session.syncFormingBars();
      expect(work).toHaveLength(4);
      for (const w of work.slice(2)) w.resolve([bar(at - 60_000, w.leg === 'EURUSD' ? 10 : 5)]);
      await read;
      expect(p.session.bars().at(-1)?.close).toBe(7);
      expect(ticks.value()).toBe(7);
      expect(p['legPrints']?.get('EURUSD')).toMatchObject({ time: at, tick: true });
    },
  );

  it.each(
    ['SPREAD', 'RATIO'].flatMap((kind) =>
      ['EURUSD', 'GBPUSD'].map((slower) => [kind, slower] as const),
    ),
  )('keeps the open %s hour in sync when %s has one fewer closed minute', async (kind, slower) => {
    const { p, push, seed, reconnect, clock, work, ticks, bar, start, quote, original } = firstPair(
      kind,
      '60',
    );
    const minute = start + 10 * 60_000;
    const value = (leg: string) => (leg === 'EURUSD' ? 10 : 4);
    const join = (a: number, b: number) => (kind === 'SPREAD' ? a - b : a / b);
    const expected = (price: number) => (slower === 'EURUSD' ? join(price, 4) : join(10, price));
    const other = slower === 'EURUSD' ? 'GBPUSD' : 'EURUSD';
    const initial = p.reload();
    reconnect();
    push(slower, 8, 100);
    seed();
    await initial;
    const read = p.session.syncFormingBars();
    clock.now += 61_000;
    for (const w of work) {
      const last = w.leg === slower ? minute - 60_000 : minute;
      w.resolve([bar(start, value(w.leg)), bar(last, value(w.leg))]);
    }
    await read;
    expect(work).toHaveLength(2);
    expect(quote()).toBe(original);
    expect(ticks.value()).toBe(expected(8));
    expect(p.session.bars().at(-1)).toMatchObject({
      time: start,
      open: join(10, 4),
      close: expected(8),
      high: Math.max(join(10, 4), expected(8)),
      low: Math.min(join(10, 4), expected(8)),
    });
    // The same timestamp is covered for just one leg. Changing the
    // covered leg must have no effect on the chart or the next join.
    const at = minute + 50_000;
    push(other, 100, clock.now - at);
    expect(quote()).toBe(original);
    push(slower, 5, clock.now - at);
    expect(ticks.value()).toBe(expected(5));
    expect(p.session.bars().at(-1)?.close).toBe(expected(5));
    const lastQuote = quote();
    const covered = p.session.syncFormingBars();
    for (const w of work.slice(2)) w.resolve([bar(start, value(w.leg)), bar(minute, value(w.leg))]);
    await covered;
    expect(p.session.bars().at(-1)?.close).toBe(join(10, 4));
    expect(ticks.value()).toBe(join(10, 4));
    expect(quote()).toBe(lastQuote);
    expect(work).toHaveLength(4);
  });

  it.each([false, true])(
    'accepts the first uncovered print after an uneven hourly merge (covered opposite push = %s)',
    async (coveredPush) => {
      const { p, push, seed, reconnect, clock, work, bar, start, quote } = firstPair('SPREAD');
      const initial = p.reload();
      reconnect();
      seed();
      await initial;
      const read = p.session.syncFormingBars();
      const minute = start + 600_000;
      if (coveredPush) {
        push('GBPUSD', 1, 100);
        expect(p.session.bars().at(-1)?.close).toBe(9);
      }
      const original = quote();
      clock.now += 61_000;
      work[0].resolve([bar(minute - 60_000, 10)]);
      work[1].resolve([bar(minute, 4)]);
      await read;
      expect(p.session.bars().at(-1)?.close).toBe(6);
      // The two exclusive cutoffs and the incoming tick age check are
      // independent. Only a labelled delay admits a 61.5 s old print.
      p['applyTick']({ symbol: 'EURUSD', bid: 90, timeUtc: minute - 1, delayedMinutes: 1 });
      push('GBPUSD', 90, clock.now - (minute + 59_999));
      push('EURUSD', 90, clock.now - minute);
      expect(quote()).toBe(original);
      p['applyTick']({ symbol: 'EURUSD', bid: 12, timeUtc: minute, delayedMinutes: 1 });
      expect(quote().at).toBe(minute);
      expect(p.session.bars().at(-1)).toMatchObject({
        time: start,
        open: 6,
        high: 8,
        low: 6,
        close: 8,
      });
    },
  );

  it.each([
    ['15', 'during load'],
    ['15', 'before reply'],
    ['15', 'after reply'],
    ['60', 'during load'],
    ['60', 'before reply'],
    ['60', 'after reply'],
  ] as const)('opens a %sm spread with the late leg arriving %s', async (res, when) => {
    const { p, push, seed, clock, work, bar, start, quote, original, ticks } = firstPair(
      'SPREAD',
      res,
    );
    const width = Number(res) * 60_000;
    const next = start + width;
    const initial = p.reload();
    clock.now = next + 60_500;
    if (when === 'during load') push('GBPUSD', 3, 15_500);
    seed(0, start - width);
    await initial;
    const read = p.session.syncFormingBars();
    if (when === 'before reply') push('GBPUSD', 3, 15_500);
    const lastQuote = quote();
    work[0].resolve([bar(start, 10), bar(next - 60_000, 10), bar(next, 14)]);
    work[1].resolve([bar(start, 4), bar(next - 60_000, 4)]);
    await read;
    expect(quote()).toBe(lastQuote);
    expect(p.session.lastStoredBarTime).toBe(start);
    expect(p.session.waitingForLeg()).toContain('GBPUSD');
    push('EURUSD', 100, 15_500);
    expect(quote()).toBe(lastQuote);
    if (when === 'during load') expect(quote()).toBe(original);
    if (when === 'after reply') {
      expect(quote()).toBe(original);
      expect(ticks.value()).toBeNull();
      // A price from just before the new opening belongs to the old bar.
      p['applyTick']({ symbol: 'GBPUSD', bid: 77, timeUtc: next - 1, delayedMinutes: 1 });
      expect(quote()).toBe(original);
      expect(p.session.bars().at(-1)).toMatchObject({ time: start, close: 6 });
      push('GBPUSD', 3, 15_500);
    }
    expect(ticks.value()).toBe(11);
    expect(p.session.bars().slice(-2)).toMatchObject([
      { time: start, open: 6, close: 6, high: 6, low: 6 },
      { time: next, close: 11 },
    ]);
    expect(p.session.waitingForLeg()).toContain('GBPUSD');
    push('GBPUSD', 5, 10_500);
    expect(p.session.bars().at(-1)?.close).toBe(9);
    const latest = quote();
    // The routine retry limits its history window against the wall clock.
    const now = vi.spyOn(Date, 'now').mockReturnValue(clock.now);
    try {
      const covered = p.session.syncFormingBars();
      expect(work.slice(2).map((w) => w.since)).toEqual([start + 1, start + 1]);
      work[2].resolve([bar(next, 14)]);
      work[3].resolve([bar(next, 6)]);
      await covered;
    } finally {
      now.mockRestore();
    }
    expect(p.session.waitingForLeg()).toBeNull();
    expect(p.session.bars().slice(-2)).toMatchObject([
      { time: start, close: 6 },
      { time: next, open: 8, close: 8, high: 8, low: 8 },
    ]);
    expect(quote()).toBe(latest);
    expect(work).toHaveLength(4);
  });

  it('joins a late hourly ratio price at the other venue’s half-hour opening', async () => {
    const { p, feed, push, seed, clock, work, bar, start, quote, original } = firstPair('RATIO');
    const calendar = new TradingCalendar({ session: '0930-1600:23456', timeZone: 'Etc/UTC' });
    Object.assign(feed, {
      gridOf: (leg: string) =>
        leg === 'GBPUSD' ? { kind: 'session', calendar } : { kind: 'epoch' },
    });
    const next = start + 30 * 60_000;
    const initial = p.reload();
    seed(0, start - 30 * 60_000);
    await initial;
    const read = p.session.syncFormingBars();
    clock.now = next + 60_500;
    work[0].resolve([bar(start, 10), bar(next - 60_000, 10)]);
    work[1].resolve([bar(start, 4), bar(next, 5)]);
    await read;
    expect(p.session.waitingForLeg()).toBeNull();
    expect(p.session.bars().slice(-2)).toMatchObject([
      { time: start, close: 2.5 },
      { time: next, close: 2 },
    ]);
    push('GBPUSD', 100, 15_500);
    expect(quote()).toBe(original);
    push('EURUSD', 15, 15_500);
    expect(p.session.bars().slice(-2)).toMatchObject([
      { time: start, close: 2.5 },
      { time: next, open: 2, close: 3, high: 3, low: 2 },
    ]);
    expect(work).toHaveLength(2);
  });

  it('confirms the next spread hour only when the silent market is closed by its calendar', async () => {
    const { p, feed, seed, work, bar, start, quote, original } = firstPair();
    Object.assign(feed, {
      sessionOf: (leg: string) =>
        leg === 'GBPUSD' ? { session: '0800-1100:23456', timeZone: 'Etc/UTC' } : null,
    });
    const next = start + 60 * 60_000;
    const initial = p.reload();
    seed();
    await initial;
    const read = p.session.syncFormingBars();
    work[0].resolve([bar(start, 10), bar(next, 14), bar(next + 59 * 60_000, 15)]);
    work[1].resolve([bar(start, 4), bar(next - 60_000, 4)]);
    await read;
    expect(p.session.waitingForLeg()).toBeNull();
    expect(p.session.lastStoredBarTime).toBe(next);
    expect(p.session.bars().slice(-2)).toMatchObject([
      { time: start, close: 6 },
      { time: next, open: 10, close: 11 },
    ]);
    expect(quote()).toBe(original);
  });

  it('withdraws an unbounded hourly ratio even while the numerator is late', async () => {
    const { p, push, seed, clock, work, bar, start, quote } = firstPair('RATIO');
    const next = start + 60 * 60_000;
    const initial = p.reload();
    seed();
    await initial;
    const read = p.session.syncFormingBars();
    clock.now = next + 60_500;
    push('EURUSD', 12, 15_500);
    const lastQuote = quote();
    work[0].resolve([bar(start, 10), bar(next - 60_000, 10)]);
    work[1].resolve([bar(start, 4), { ...bar(next, 2), low: -1 }]);
    await read;
    expect(quote()).toBe(lastQuote);
    expect(p.session.waitingForLeg()).toContain('EURUSD');
    expect(p.session.bars().at(-1)).toMatchObject({ time: start, close: 2.5 });
    push('EURUSD', 14, 100);
    expect(p.session.bars().at(-1)).toMatchObject({ time: start, close: 2.5 });
  });

  it('keeps a complete spread minute immutable while waiting for the next leg', async () => {
    const { p, push, seed, reconnect, clock, work, bar, start, quote, original } = firstPair(
      'SPREAD',
      '1',
    );
    const initial = p.reload();
    reconnect();
    seed();
    await initial;
    const read = p.session.syncFormingBars();
    const minute = start + 600_000;
    clock.now += 61_000;
    work[0].resolve([bar(minute - 60_000, 10)]);
    work[1].resolve([bar(minute - 60_000, 4), bar(minute, 6)]);
    await read;
    const complete = p.session.bars();
    expect(complete.at(-1)).toMatchObject({ time: minute - 60_000, close: 6 });
    expect(p.session.waitingForLeg()).toContain('EURUSD');
    p['applyTick']({ symbol: 'EURUSD', bid: 90, timeUtc: minute - 1, delayedMinutes: 1 });
    push('GBPUSD', 90, clock.now - (minute + 59_999));
    expect(p.session.bars()).toBe(complete);
    expect(quote()).toBe(original);
  });

  it.each(['already stale', 'undated', 'future', 'expired by seed'])(
    'discards an unusable pending price (%s)',
    async (reason) => {
      const { p, push, seed, reconnect, finish, clock } = firstPair('RATIO', '60');
      const initial = p.reload();
      reconnect();
      if (reason === 'undated') p['applyTick']({ symbol: 'EURUSD', bid: 90 });
      else
        push(
          'EURUSD',
          90,
          reason === 'already stale' ? 60_001 : reason === 'future' ? -10_000 : 100,
        );
      if (reason === 'expired by seed') clock.now += 61_000;
      seed();
      await initial;
      await finish();
      expect(p.session.bars().at(-1)?.close).toBe(2.5);
      push('GBPUSD', 5, 50);
      expect(p.session.bars().at(-1)?.close).toBe(2);
    },
  );

  it.each(['reader', 'refresh', 'replay', 'hidden', 'denied'])(
    'retires pending legs on %s before the main answer',
    async (reason) => {
      const { p, identity, push, pending, seed, reconnect, finish, work, quote, original } =
        firstPair('RATIO', '120');
      const initial = p.reload();
      reconnect();
      push('EURUSD', 90, 100);
      if (reason === 'reader') identity.set('org2');
      if (reason === 'replay') Object.assign(p, { replayActive: () => true });
      if (reason === 'hidden') p.session.cancelLiveRecovery();
      if (reason === 'reader' || reason === 'refresh') {
        const next = p.reload();
        reconnect();
        push('GBPUSD', 5, 200);
        seed(1);
        await next;
        pending[0].reject({ status: 403 });
        await initial;
        await finish();
        expect(p.session.bars().at(-1)?.close).toBe(2);
        expect(p.error()).toBeNull();
      } else {
        if (reason === 'denied') pending[0].reject({ status: 403 });
        else seed();
        await initial;
        expect(work).toHaveLength(0);
        expect(p['legPrints']).toBeUndefined();
        expect(p['syntheticTicks'].value()).toBe(reason === 'denied' ? null : 5);
      }
      expect(quote()).toBe(original);
    },
  );

  it.each([0, 1])(
    'revokes the first join and releases its sibling on refusal of leg %i',
    async (i) => {
      const { p, push, seed, reconnect, work, quote, original } = firstPair();
      const initial = p.reload();
      reconnect();
      push('EURUSD', 90, 100);
      seed();
      await initial;
      const pending = p.session.syncFormingBars();
      work[i].reject({ status: 403 });
      await pending;
      expect(work[1 - i].signal.aborted).toBe(true);
      expect(p['syntheticTicks'].value()).toBeNull();
      expect(p.feedAge.olderLeg).toBeNull();
      expect(p['exportReader']()).toBe('');
      expect(p.error()).toContain('access');
      push('GBPUSD', 3, 100);
      expect(quote()).toBe(original);
    },
  );

  it('leaves a pending flag-off pair on the legacy seed and session request path', async () => {
    const { p, push, seed, work, feed, cached, quote, original } = firstPair('RATIO', '120', false);
    const initial = p.reload();
    push('EURUSD', 90, 100);
    await p.session.syncFormingBars(true);
    seed();
    await initial;
    expect(feed.getBars).toHaveBeenCalledWith(p.symbol(), '120', 0, expect.any(Number), 1500);
    expect(cached).toHaveBeenCalledOnce();
    expect(work).toHaveLength(0);
    expect(p['syntheticTicks'].value()).toBe(91 / 41);
    expect(quote()).toBe(original);
  });

  it('replaces an M1 opening made with a covered pending leg when the opposite leg ticks during recovery', async () => {
    const { p, push, seed, reconnect, finish } = firstPair('RATIO', '1');
    const initial = p.reload();
    reconnect();
    push('GBPUSD', 1, 600);
    seed();
    await initial;
    push('EURUSD', 12, 100);
    await finish();
    expect(p.session.bars().at(-1)).toMatchObject({ open: 3, close: 3, high: 3, low: 3 });
  });

  it('refuses a repeated closed-minute price on either side of the M1 seed', async () => {
    const { p, push, seed, reconnect, start, quote, original, work } = firstPair('RATIO', '1');
    const initial = p.reload();
    reconnect();
    push('GBPUSD', 1, 600);
    seed(0, start + 540_000);
    await initial;
    push('GBPUSD', 1, 600);
    expect(quote()).toBe(original);
    push('EURUSD', 12, 100);
    expect(p.session.bars().at(-1)?.close).toBe(6);
    const pendingRead = p.session.syncFormingBars();
    work.forEach((w) => w.resolve([]));
    await pendingRead;
  });

  it('keeps an explicitly delayed fresh leg at its actual UTC minute', async () => {
    const { p, clock, seed, reconnect, finish, quote, original } = firstPair('SPREAD', '60');
    const initial = p.reload();
    reconnect();
    clock.now += 15 * 60_000;
    p['applyTick']({ symbol: 'EURUSD', bid: 12, timeUtc: clock.now - 900_100, delayedMinutes: 15 });
    seed();
    await initial;
    await finish();
    expect(p.session.bars().at(-1)?.close).toBe(8);
    expect(quote()).toBe(original);
    expect(p['legPrints']?.get('EURUSD')?.quotedAt).toBe(clock.now - 900_100);
  });

  it('waits for a valid denominator after a zero pending leg', async () => {
    const { p, push, seed, reconnect, finish, quote, original } = firstPair('RATIO', '60');
    const initial = p.reload();
    reconnect();
    push('EURUSD', 12, 300);
    push('GBPUSD', 0, 200);
    seed();
    await initial;
    expect(p['syntheticTicks'].value()).toBeNull();
    await finish();
    expect(quote()).toBe(original);
    expect(p.session.bars().every((b) => Number.isFinite(b.close))).toBe(true);
    push('GBPUSD', 6, 100);
    expect(p.session.bars().at(-1)?.close).toBe(2);
  });

  it.each(['1', '60'] as const)(
    'keeps two fresh pushes on %s when neither market returns new closed minutes',
    async (resolution) => {
      const { p, push, seed, reconnect, work, quote, original, start } = firstPair(
        'SPREAD',
        resolution,
      );
      const initial = p.reload();
      reconnect();
      push('GBPUSD', 3, 200);
      push('EURUSD', 12, 100);
      seed();
      await initial;
      const read = p.session.syncFormingBars();
      work.forEach((w) => w.resolve([]));
      await read;
      expect(p.session.bars().at(-1)).toMatchObject({
        time: resolution === '1' ? start + 600_000 : start,
        open: 9,
        high: 9,
        low: 9,
        close: 9,
      });
      expect(quote()).toBe(original);
      expect(work).toHaveLength(2);
    },
  );

  it.each(['EURUSD', 'GBPUSD'])(
    'recomputes the whole tick-only M1 range when %s survives the first join',
    async (survivor) => {
      const { p, push, seed, reconnect, finish } = firstPair('RATIO', '1');
      const initial = p.reload();
      reconnect();
      const numerator = survivor === 'EURUSD';
      push(numerator ? 'GBPUSD' : 'EURUSD', 1, 600);
      seed();
      await initial;
      for (const [i, price] of [4, 5, 2, 10 / 3].entries())
        push(survivor, numerator ? price * 4 : 10 / price, 400 - i * 50);
      await finish();
      expect(p.session.bars().at(-1)).toMatchObject({ open: 4, high: 5, low: 2, close: 10 / 3 });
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

  it.each([
    'reader',
    'reader round trip',
    'reader replacement',
    'permission',
    'forbidden',
    'entitlement',
    'busy retry',
    'history timer',
    'layout replacement',
    'offline',
    'account list',
  ])('isolates main Pine work across a candle history read (%s)', async (change) => {
    vi.useFakeTimers();
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const { p, identity, account, pending, feed } = controlled();
    const initial = p.reload();
    pending[0].resolve({ bars });
    await initial;
    const run: ChartScriptRun = {
      item: {
        key: 'mine:9',
        source: 'mine',
        kind: 'indicator',
        name: 'Length',
        description: '',
        pineSource: 'plot(close)',
      },
      symbol: p.symbol(),
      resolution: p.resolution(),
      reader: identity(),
      requestedBars: 1500,
      values: { len: 14 },
      display: { precision: 3 },
      result: {
        kind: 'indicator',
        title: 'old',
        error: null,
        inputs: [],
        run: {
          bars: [{ t: bars[0].time, o: 1, h: 3, l: 1, c: 2, v: 1 }],
          outputs: normalizeOutputs({
            bars: { firstIndex: 0, times: [bars[0].time] },
            plots: [{ id: 'p', values: [2] }],
          }),
          compile: null,
          report: null,
          trace: [],
          profile: [],
          runtimeError: null,
          elapsedMs: null,
        },
        overlay: true,
        compile: null,
        diagnostics: [],
        errorAt: null,
        errorUnit: null,
        errorStack: [],
        strategy: null,
      },
    };
    const response = new Subject();
    const runOnChart = vi
      .fn()
      .mockReturnValueOnce(response)
      .mockReturnValue(of({ ...run.result, title: 'fresh' }));
    const endSession = vi.fn(() => of(undefined));
    const unsubscribe = vi.fn();
    const forget = vi.fn();
    const resync = new Subject();
    Object.assign(p, {
      ...realtimePageState(),
      scriptHub: { usable: () => true, unsubscribe, forget },
      scriptingApi: { endSession, sessionFrame: () => resync },
      ...seedScriptAttachments(p, [run]),

      replacedNotice: signal(null),
      chartBasis: () => 'standard',
      replayingTrade: () => false,
      bars: p.session.bars,
      barsFor: p.session.barsFor,
      diagnostics: true,
      serverClock: { now: () => Date.now() },
      chartScripts: { runOnChart, savedScripts: () => [] },
      runReader: p['engineHost']().runReader,
      sessionReader: p['engineHost']().sessionReader,
      destroyRef: { destroyed: false, onDestroy: () => () => undefined },
    });
    const { engine } = attachScriptEngine(p);
    Object.assign(p, {
      runsInFlight: engine.runsInFlight,
      runScheduler: engine.runScheduler,
      scriptFailures: engine.scriptFailures,
      scriptsUnavailable: () => null,
      replayLimited: () => false,
    });
    const plots = () => p['pineLayers']().map((layer) => layer.result);
    const originalPlots = plots();
    const before = JSON.stringify(originalPlots);
    expect(originalPlots).toEqual([run.result]);
    const layout = p['workspaceScripts']();
    engine.warmSessions.attach(
      run.item.key,
      {
        warm: true,
        id: 'old',
        delta: false,
        fromBar: 0,
        seq: 2,
        barIndex: 1,
        lastBarForming: true,
      },
      Date.now(),
      null,
      run.reader ?? undefined,
    );
    engine.resyncWarm(run.item.key);
    expect(resync.observed).toBe(true);
    const timer = change === 'history timer';
    if (timer) {
      p.session.bars.set(Array.from({ length: 1700 }, (_, i) => ({ ...bars[0], time: i * 1000 })));
      TestBed.runInInjectionContext(() => p['watchScriptHistory']());
      TestBed.tick();
      vi.advanceTimersByTime(599);
    } else {
      engine.runScript(run.item, run.values, true);
      expect(response.observed).toBe(true);
      if (change === 'busy retry')
        response.error(new ScriptingApiError('Script runs are busy.', '-429', null, 200, 1500));
    }
    const older = p.loadOlder();
    if (change.startsWith('reader') || change === 'account list') {
      if (change === 'account list') account.set('7,9');
      else identity.set('org2');
      p['followCandleScope']();
      if (change === 'reader round trip') {
        identity.set('org1');
        p['followCandleScope']();
      }
      pending[1].resolve({ bars: [] });
    } else if (change === 'permission') {
      Object.assign(p, {
        displayAuth: { isAuthenticated: () => true, hasPermission: () => false },
      });
      p['revokeCandleAccess']();
      pending[1].resolve({ bars: [] });
    } else
      pending[1].reject(
        change === 'offline'
          ? new Error('offline')
          : change === 'forbidden'
            ? { status: 403 }
            : new ScriptingApiError('No licence', '-403-entitlement'),
      );
    await older;
    const keep = change === 'offline' || change === 'account list';
    expect.soft(response.observed).toBe(keep);
    expect.soft(resync.observed).toBe(keep);
    expect.soft(engine.warmSessions.all()).toHaveLength(keep ? 1 : 0);
    expect.soft(engine.runsInFlight.size).toBe(keep ? 1 : 0);
    expect.soft(p.scriptRuns()).toEqual(keep ? [run] : []);
    expect(p['workspaceScripts']()).toEqual(layout);
    // An older-page entitlement refusal keeps already painted output
    // on the held candles. An identity change or a plain 403 does not.
    const retained = ['entitlement', 'busy retry', 'history timer', 'layout replacement'].includes(
      change,
    );
    expect.soft(plots()).toEqual(keep || retained ? originalPlots : []);
    const paused = 'Length · Paused; reload to update';
    const otherReader = 'Scripts paused. Return to the original reader and select Reload.';
    if (retained)
      expect
        .soft(p['pineLayers']()[0])
        .toMatchObject({ note: 'Paused; reload to update', suspended: null });
    if (!keep)
      expect
        .soft(p['pinePauseRows']())
        .toEqual([change === 'reader' || change === 'reader replacement' ? otherReader : paused]);
    if (retained) {
      expect(JSON.stringify(plots())).toBe(before);
      expect.soft(plots()[0]).toBe(run.result);
      identity.set('other');
      expect(plots()).toEqual([]);
      identity.set('org1');
      Object.assign(p, {
        displayAuth: { isAuthenticated: () => true, hasPermission: () => false },
      });
      expect(plots()).toEqual([]);
      Object.assign(p, { displayAuth: { isAuthenticated: () => true, hasPermission: () => true } });
    }
    TestBed.tick();
    vi.advanceTimersByTime(10_000);
    expect.soft(runOnChart).toHaveBeenCalledTimes(timer ? 0 : 1);
    expect(feed.getBars).toHaveBeenCalledTimes(2);
    expect(endSession).not.toHaveBeenCalled();
    expect(unsubscribe).not.toHaveBeenCalled();
    if (!keep) {
      Object.assign(p, { displayAuth: { isAuthenticated: () => true, hasPermission: () => true } });
      if (change === 'reader replacement') {
        const next = [
          { ...layout[0], key: 'mine:11', pineSource: 'plot(high)', values: { len: 32 } },
        ];
        p['restorePine'](next);
        const retry = p.reload();
        expect(runOnChart).toHaveBeenCalledOnce();
        pending.at(-1)!.resolve({ bars });
        await retry;
        expect(runOnChart).toHaveBeenCalledTimes(2);
        expect(p.scriptRuns()[0]).toMatchObject({
          reader: 'org2',
          item: { key: 'mine:11', pineSource: 'plot(high)' },
          values: { len: 32 },
        });
        engine.disposeRuns();
        expect.soft(endSession).not.toHaveBeenCalled();
        expect.soft(unsubscribe).not.toHaveBeenCalled();
        expect.soft(forget).toHaveBeenCalledExactlyOnceWith('old');
        expect(p['pinePauseRows']()).toEqual([]);
        return;
      }
      if (change === 'layout replacement') {
        const next = [{ ...layout[0], key: 'mine:10', values: { len: 25 } }];
        p['restorePine'](next);
        expect(p['workspaceScripts']()).toEqual(next);
        expect(plots()).toEqual([]);
        const failed = p.reload();
        pending.at(-1)!.reject({ status: 500 });
        await failed;
        expect(runOnChart).toHaveBeenCalledOnce();
        const accepted = p.reload();
        pending.at(-1)!.resolve({ bars });
        await accepted;
        expect(runOnChart).toHaveBeenCalledTimes(2);
        expect(p['workspaceScripts']()).toEqual(next);
        expect(p['pinePauseRows']()).toEqual([]);
        expect(p.scriptRuns()[0]).toMatchObject({
          reader: 'org1',
          item: { key: 'mine:10' },
          values: { len: 25 },
        });
        engine.disposeRuns();
        return;
      }
      const retry = p.reload();
      const sends = timer ? 0 : 1;
      expect(plots()).toEqual([]);
      expect(p['heldPinePlots']()).toEqual([]);
      expect.soft(runOnChart).toHaveBeenCalledTimes(sends);
      pending.at(-1)!.resolve({ bars });
      await retry;
      const resume = change !== 'reader';
      expect(p['pinePauseRows']()).toEqual(resume ? [] : [otherReader]);
      expect.soft(runOnChart).toHaveBeenCalledTimes(sends + Number(resume));
      if (timer && resume) response.next({ ...run.result, title: 'fresh' });
      else response.next({ ...run.result, title: 'late' });
      response.complete();
      expect.soft(p.scriptRuns().map((r) => r.result.title)).toEqual(resume ? ['fresh'] : []);
      if (resume) expect(p['pineLayers']()[0].note).toBeNull();
      expect(p['workspaceScripts']()).toEqual(layout);
      if (resume)
        expect(p.scriptRuns()[0]).toMatchObject({
          reader: 'org1',
          values: { len: 14 },
          display: run.display,
        });
    } else {
      response.next({ ...run.result, title: 'valid' });
      response.complete();
      expect(p.scriptRuns()[0].result.title).toBe('valid');
    }
    engine.disposeRuns();
  });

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

  it.each(['refusal', 'discarded candles', 'changed reader'])(
    'keeps only the same reader’s definitions for Reload when Focus cannot restore candles (%s)',
    async (stage) => {
      const { p, identity, pending } = controlled();
      prepareFocus(p);
      const keyOrder = ['editor:trend', 'editor:average'];
      const properties = { initialCapital: 1234, pyramiding: 2 };
      const entries = () => p['attachments'].rows().map(({ key, attachment }) => [key, attachment]);
      const load = async () => {
        const request = p.reload();
        pending.at(-1)!.resolve({ bars });
        await request;
      };
      const result = (kind: ChartScriptRun['item']['kind']): ChartScriptRun['result'] => ({
        kind,
        title: kind,
        overlay: true,
        compile: null,
        inputs: [],
        diagnostics: [],
        error: null,
        errorAt: null,
        errorUnit: null,
        errorStack: [],
        strategy: null,
        run: null,
      });
      const runScript = vi.fn((item: ChartScriptRun['item'], values: ChartScriptRun['values']) => {
        const display = p['attachments'].find(item.key)?.definition?.workspace.display;
        const row = {
          item,
          values,
          display,
          reader: identity(),
          symbol: p.symbol(),
          resolution: p.resolution(),
          requestedBars: 1500,
          result: result(item.kind),
        };
        p['attachments'].setRuns([...p.scriptRuns(), row]);
      });
      Object.assign(p, {
        runScript,
        chartScripts: { savedScripts: () => [] },
        scriptAccess: signal({ reader: identity(), allowed: true }),
        holdCurrentRanges: vi.fn(),
      });
      await load();
      seedScriptAttachments(
        p,
        keyOrder.map((key, index): ChartScriptRun => ({
          reader: identity(),
          symbol: p.symbol(),
          resolution: p.resolution(),
          requestedBars: 1500,
          item: {
            key,
            kind: index ? 'indicator' : 'strategy',
            name: key,
            source: 'mine',
            description: '',
            pineSource: 'plot(close)',
            ...(!index ? { strategyProperties: properties } : {}),
          },
          values: { len: 15 + index },
          display: { precision: 3 + index },
          result: result(index ? 'indicator' : 'strategy'),
        })),
      );
      const original = entries();
      const saved = p['workspaceScripts']();
      p.enterFocus();
      if (stage === 'refusal') {
        const older = p.loadOlder();
        pending.at(-1)!.reject({ status: 403 });
        await older;
        expect(p.error()).toMatch(/access/i);
        expect(p.scriptRuns()).toEqual([]);
      }
      p.symbol.set('USDJPY');
      await load();
      expect(p.scriptRuns()).toHaveLength(2);
      if (stage === 'discarded candles') p['session'].discardFocus();
      if (stage === 'changed reader') identity.set('org2');
      runScript.mockClear();
      p.returnFromFocus();
      TestBed.tick();
      expect(p['session'].bars()).toEqual([]);
      expect(p.scriptRuns()).toEqual([]);
      expect(p['heldPinePlots']()).toEqual([]);
      const same = stage !== 'changed reader';
      expect.soft(entries()).toEqual(same ? original : []);
      expect.soft(p['workspaceScripts']()).toEqual(same ? saved : []);
      expect.soft(p['restoringScripts']().map((w) => w.key)).toEqual(same ? keyOrder : []);
      expect(runScript).not.toHaveBeenCalled();
      const reload = p.reload();
      expect(runScript).not.toHaveBeenCalled();
      pending.at(-1)!.resolve({ bars });
      await reload;
      TestBed.tick();
      expect(runScript.mock.calls.map(([item]) => item.key)).toEqual(same ? keyOrder : []);
      expect(entries()).toEqual(same ? original : []);
      expect(p['workspaceScripts']()).toEqual(same ? saved : []);
      if (same) expect(p.scriptRuns()[0].item.strategyProperties).toEqual(properties);
    },
  );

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
    for (const reader of ['org2', 'org3']) {
      identity.set(reader);
      p['followCandleScope']();
      expect(review()).toBeNull();
    }
    const fresh = p.reload();
    expect(review()).toBeNull();
    pending.at(-1)!.resolve({ bars });
    await fresh;
    expect(review()?.context.symbol).toBe(p.symbol());
    market.set(false);
    expect(review()).toBeNull();
  });

  function prepareFocus(p: Page) {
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
        holdDisplayRange: vi.fn(),
        applyViewState: vi.fn(),
        restoreMark: vi.fn(),
      }),
      panelHosts: () => [],
      linked: { activePaneChosen: () => false, restoreActivePane: vi.fn() },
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
      compareState: { ...hold, deny: vi.fn() },
      split: { holdForFocus: () => resumeSplit, deny: vi.fn() },
      fundamentalPanes: hold,
      captureState: () => ({}),
      activeMode: () => null,
      modeTarget: () => null,
      syntheticTicks: new SyntheticTicks(),
      synthetic: () => parseSynthetic(p.symbol()),
      holdDisplayRanges: vi.fn(),
      applyChartSettings: vi.fn(),
      applyModeTarget: vi.fn(),
      abortAllRuns: vi.fn(),
      engine: { retireForFocus: vi.fn(), suspendForAccess: vi.fn() },
    });
    const signals = { layoutMenuOpen: false, comparePanels: [], splitLayout: '1', mainLink: 0 };
    for (const [name, value] of Object.entries({
      ...signals,
      ...{ chartSync: {}, watchlistOpen: false, focusMode: null },
      ...{ dockWidth: 300, calendarAll: false, calendarMinImpact: 'Low', sidePane: 'none' },
    }))
      Object.assign(p, { [name]: signal<unknown>(value) });
    return resumeSplit;
  }

  it.each([
    ['15', 'before switch'],
    ['60', 'before switch'],
    ['15', 'after Return'],
    ['60', 'after Return'],
  ] as const)(
    'returns to the latest %sm spread when the slower leg ticks %s',
    async (res, when) => {
      const { p, feed, pending, start, bar, clock, work, quote, seed, push } = firstPair(
        'SPREAD',
        res,
      );
      prepareFocus(p);
      const width = Number(res) * 60_000;
      const next = start + width;
      const initial = p.reload();
      seed(0, start - width);
      await initial;
      const read = p.session.syncFormingBars();
      p.enterFocus();
      clock.now = next + 60_500;
      work[0].resolve([bar(start, 10), bar(next - 60_000, 10), bar(next, 14)]);
      work[1].resolve([bar(start, 4), bar(next - 60_000, 4)]);
      await read;
      if (when === 'before switch') push('GBPUSD', 3, 15_500);
      const shown = p.session.bars();
      const retired = p.session.syncFormingBars(true);
      p.symbol.set('USDJPY');
      p.resolution.set('240');
      const other = p.reload();
      pending[1].resolve({ bars: [bar(next, 80)] });
      await other;
      expect(work.slice(2).map((w) => w.signal.aborted)).toEqual([true, true]);
      const lastQuote = quote();
      p.returnFromFocus();
      work[2].resolve([bar(next, 70)]);
      work[3].resolve([bar(next, 15)]);
      await retired;
      expect(feed.getBars).toHaveBeenCalledTimes(2);
      expect(feed.learnSession).not.toHaveBeenCalled();
      expect(work).toHaveLength(4);
      expect(quote()).toBe(lastQuote);
      expect(p.session.bars()).toBe(shown);
      expect(p.session.lastStoredBarTime).toBe(start);
      expect(p.session.waitingForLeg()).toContain('GBPUSD');
      push('EURUSD', 100, 15_500);
      expect(quote()).toBe(lastQuote);
      if (when === 'after Return') {
        expect(p['syntheticTicks'].value()).toBeNull();
        push('GBPUSD', 3, 15_500);
      }
      expect(p['syntheticTicks'].value()).toBe(11);
      expect(p.session.bars().at(-1)).toMatchObject({ time: next, close: 11 });
      push('GBPUSD', 100, 15_501);
      expect(p.session.bars().at(-1)?.close).toBe(11);
      push('EURUSD', 15, 100);
      expect(p.session.bars().at(-1)?.close).toBe(12);
      expect(work).toHaveLength(4);
    },
  );

  it.each(['1', '120'] as const)(
    'keeps the latest %sm ratio and both print clocks across Focus',
    async (res) => {
      const { p, feed, pending, start, bar, clock, work, quote, seed, push, finish, reconnect } =
        firstPair('RATIO', res);
      prepareFocus(p);
      const initial = p.reload();
      reconnect();
      seed();
      await initial;
      p.enterFocus();
      await finish();
      push('GBPUSD', 5, 350);
      push('EURUSD', 15, 100);
      const latest = p.session.bars();
      expect(latest.at(-1)?.close).toBe(3);
      p.symbol.set('USDJPY');
      p.resolution.set('240');
      const other = p.reload();
      pending[1].resolve({ bars: [bar(start, 80)] });
      await other;
      p.feedAge.reset();
      const lastQuote = quote();
      p.returnFromFocus();
      expect(p.session.bars()).toBe(latest);
      expect(p['syntheticTicks'].value()).toBe(3);
      expect(p.feedAge.olderLeg).toBe('GBPUSD');
      expect(p.feedAge.ageMs(clock.now)).toBe(350);
      push('EURUSD', 20, 101);
      push('GBPUSD', 1, 351);
      expect(quote()).toBe(lastQuote);
      push('GBPUSD', 3, 50);
      expect(p.session.bars().at(-1)?.close).toBe(5);
      expect(feed.getBars).toHaveBeenCalledTimes(2);
      expect(work).toHaveLength(2);
    },
  );

  it.each(['account', 'reader'])(
    'rechecks the %s before resuming a spread after Focus',
    async (change) => {
      const { p, feed, pending, start, bar, work, quote, seed, push, finish, account, identity } =
        firstPair();
      prepareFocus(p);
      const initial = p.reload();
      seed();
      await initial;
      p.enterFocus();
      await finish();
      push('EURUSD', 13, 300);
      const latest = p.session.bars();
      expect(latest.at(-1)?.close).toBe(9);
      if (change === 'account') account.set('8');
      else identity.set('org2');
      feed.selectReader.mockReturnValueOnce(true);
      p.symbol.set('USDJPY');
      p.resolution.set('240');
      const other = p.reload();
      pending[1].resolve({ bars: [bar(start, 80)] });
      await other;
      const lastQuote = quote();
      p.returnFromFocus();
      expect(p['syntheticTicks'].value()).toBeNull();
      expect(p['legPrints']).toBeUndefined();
      push('GBPUSD', 3, 200);
      expect(quote()).toBe(lastQuote);
      if (change === 'account') {
        expect(p.session.bars()).toBe(latest);
        push('EURUSD', 15, 100);
        expect(p.session.bars().at(-1)?.close).toBe(12);
      } else {
        expect(p.session.bars()).toEqual([]);
        expect(p['recoveryScope']()).toBeNull();
      }
      expect(feed.getBars).toHaveBeenCalledTimes(2);
      expect(work).toHaveLength(2);
    },
  );

  for (const kind of ['SPREAD', 'RATIO'] as const)
    it.each(['accepted', 'first leg', 'second leg', 'both legs'])(
      `keeps only authorised ${kind} leg prices and clocks through Focus Return and Reload (%s)`,
      async (stage) => {
        const { p, feed, pending, start, clock, seed, finish, push, bar, cached } = firstPair(kind);
        prepareFocus(p);
        const price = (a: number, b: number) => (kind === 'SPREAD' ? a - b : a / b);
        const initial = p.reload();
        seed();
        await initial;
        await finish();
        push('EURUSD', 15, 400);
        push('GBPUSD', 5, 300);
        const before = clock.now;
        const held = p.session.bars();
        expect(held.at(-1)?.close).toBe(price(15, 5));
        expect(p.feedAge.ageMs(before)).toBe(400);
        p.enterFocus();
        p.symbol.set('USDJPY');
        p.resolution.set('240');
        const away = async () => {
          const load = p.reload();
          pending.at(-1)!.resolve({ bars: [bar(start, 80)] });
          await load;
        };
        await away();
        if (stage !== 'accepted') {
          let allowed = false;
          Object.assign(p, { canReadCandles: () => allowed });
          await p.reload();
          allowed = true;
          await away();
        }
        clock.now += 10_000;
        p.returnFromFocus();
        expect(p.symbol()).toBe(kind + '(EURUSD,GBPUSD)');
        expect(p.resolution()).toBe('60');
        if (stage === 'accepted') {
          expect(p.session.bars()).toBe(held);
          expect(p['syntheticTicks']).toMatchObject({ a: 15, b: 5 });
          expect(p['legPrints']?.get('EURUSD')?.quotedAt).toBe(before - 400);
          expect(p['legPrints']?.get('GBPUSD')?.quotedAt).toBe(before - 300);
          expect(p.feedAge.ageMs(clock.now)).toBe(10_400);
          expect(p.feedAge.olderLeg).toBe('EURUSD');
          expect(feed.getBars).toHaveBeenCalledTimes(2);
          return;
        }

        const empty = () => {
          expect(p.session.bars()).toEqual([]);
          expect(p['syntheticTicks']).toMatchObject({ a: null, b: null });
          expect(p['legPrints']).toBeUndefined();
          expect(p.feedAge.ageMs(clock.now)).toBeNull();
          expect(p.feedAge.olderLeg).toBeNull();
        };
        empty();
        push('EURUSD', 90, 500);
        push('GBPUSD', 30, 450);
        empty();

        // During Reload the two pushes can arrive independently. A missing
        // leg must come from the new page (10 and 2), with no quote time.
        const reload = p.reload();
        const first = stage !== 'second leg';
        const second = stage !== 'first leg';
        if (first) push('EURUSD', 24, 100);
        if (second) push('GBPUSD', 4, 200);
        empty();
        seed(3);
        await reload;
        expect(feed.getBars).toHaveBeenCalledTimes(4);
        expect(cached).not.toHaveBeenCalled();
        expect(p['syntheticTicks'].value()).toBe(price(first ? 24 : 10, second ? 4 : 2));
        expect(p['legPrints']?.get('EURUSD')?.quotedAt).toBe(first ? clock.now - 100 : undefined);
        expect(p['legPrints']?.get('GBPUSD')?.quotedAt).toBe(second ? clock.now - 200 : undefined);
        expect(p.feedAge.ageMs(clock.now)).toBe(first && second ? 200 : null);
        expect(p.session.bars().at(-1)?.close).toBe(first && second ? price(24, 4) : price(10, 2));
        if (!first) push('EURUSD', 24, 100);
        if (!second) push('GBPUSD', 4, 200);
        await finish();
        expect(p.session.bars().at(-1)?.close).toBe(price(24, 4));
        expect(p.feedAge.olderLeg).toBe('GBPUSD');
        expect(p.feedAge.ageMs(clock.now)).toBe(200);
      },
    );

  it('keeps the displayed spread on Return if its refresh had already failed', async () => {
    const { p, feed, pending, start, bar, work, seed, finish } = firstPair();
    prepareFocus(p);
    const initial = p.reload();
    seed();
    await initial;
    await finish();
    const latest = p.session.bars();
    const refresh = p.reload();
    pending[1].reject(new Error('Offline'));
    await refresh;
    expect(p.error()).toBe('Could not load candles: Offline');
    p.enterFocus();
    p.symbol.set('USDJPY');
    p.resolution.set('240');
    const other = p.reload();
    pending[2].resolve({ bars: [bar(start, 80)] });
    await other;
    p.returnFromFocus();
    expect(p.session.barsFor()).toEqual({ symbol: 'SPREAD(EURUSD,GBPUSD)', resolution: '60' });
    expect(p.session.bars()).toBe(latest);
    expect(feed.getBars).toHaveBeenCalledTimes(3);
    expect(work).toHaveLength(2);
  });

  describe('C39 refreshing the original chart inside Focus', () => {
    describe.each(['1', '60', '240'] as const)('%s minute candles', (resolution) => {
      it.each(['accepted', 'failed', 'pending'])(
        'restores the last accepted candles, cursor and print (refresh %s)',
        async (state) => {
          const { p, feed, pending, candle, sessionTail } = interruptedLoad(resolution);
          prepareFocus(p);
          const minutes = vi.fn<ChartSessionFeed['minuteBarsSince']>().mockResolvedValue([]);
          Object.assign(feed, { minuteBarsSince: minutes });
          const page = (i: number) =>
            resolution === '240'
              ? [{ ...candle(i), closeTime: candle(i + 1).time, forming: true }]
              : [candle(i)];
          const printAt = (i: number) => candle(resolution === '240' ? i : i + 1).time + 500;
          const first = p.reload();
          pending[0].resolve({ bars: page(0) });
          await first;
          p.session.applyPrice(11.5, printAt(0));
          expect(p.session.bars().at(-1)?.close).toBe(11.5);
          p.enterFocus();
          const refresh = p.reload();
          if (state === 'accepted') {
            pending[1].resolve({ bars: page(1) });
            await refresh;
            p.session.applyPrice(13.25, printAt(1));
            p.session.historyStart.set(p.session.dataKey());
          } else {
            p.session.applyPrice(99, printAt(1));
            if (state === 'failed') {
              pending[1].reject({ status: 500 });
              await refresh;
              expect(p.error()).toMatch(/could not load candles/i);
            }
          }
          const latest = p.session.bars();
          const i = state === 'accepted' ? 1 : 0;
          expect(latest.at(-1)?.close).toBe(i ? 13.25 : 11.5);
          const reads = minutes.mock.calls.length;
          p.symbol.set('USDJPY');
          p.resolution.set('240');
          const other = p.reload();
          pending[2].resolve({ bars: [candle(90)] });
          await other;
          p.returnFromFocus();
          if (state === 'pending') {
            pending[1].resolve({ bars: page(2) });
            await refresh;
          }
          expect(p.session.barsFor()).toEqual({ symbol: 'EURUSD', resolution });
          expect(p.session.bars()).toBe(latest);
          expect(p.session.historyComplete()).toBe(state === 'accepted');
          expect(p.session.lastStoredBarTime).toBe(resolution === '240' ? null : candle(i).time);
          expect(p.loading()).toBe(false);
          expect(p.error()).toBeNull();
          expect(feed.getBars).toHaveBeenCalledTimes(3);
          expect(minutes).toHaveBeenCalledTimes(reads);
          expect(sessionTail).not.toHaveBeenCalled();
          p.session.applyPrice(80, printAt(i) - 1);
          expect(p.session.bars()).toBe(latest);
          p.session.applyPrice(13.5, printAt(i) + 1);
          expect(p.session.bars().at(-1)?.close).toBe(13.5);
        },
      );
    });

    it.each(['accepted', 'failed', 'pending'])(
      'restores both spread legs and their independent clocks (refresh %s)',
      async (state) => {
        const { p, feed, pending, start, clock, work, seed, finish, push, bar, quote } =
          firstPair();
        prepareFocus(p);
        const first = p.reload();
        seed();
        await first;
        await finish();
        push('EURUSD', 13, 400);
        push('GBPUSD', 3, 300);
        expect(p.session.bars().at(-1)?.close).toBe(10);
        p.enterFocus();
        const refresh = p.reload();
        const accepted = state === 'accepted';
        if (accepted) {
          const next = start + 3_600_000;
          clock.now += 3_600_000;
          seed(1, start);
          await refresh;
          const read = p.session.syncFormingBars();
          work[2].resolve([bar(next, 14), bar(next + 540_000, 14)]);
          work[3].resolve([bar(next, 5), bar(next + 540_000, 5)]);
          await read;
          push('EURUSD', 17, 400);
          push('GBPUSD', 6, 300);
        } else {
          push('EURUSD', 90, 100);
          if (state === 'failed') {
            pending[1].reject({ status: 500 });
            await refresh;
          }
        }
        const latest = p.session.bars();
        const heldQuote = quote();
        expect(latest.at(-1)?.close).toBe(accepted ? 11 : 10);
        p.symbol.set('USDJPY');
        p.resolution.set('240');
        const other = p.reload();
        pending[2].resolve({ bars: [bar(clock.now, 100)] });
        await other;
        p.returnFromFocus();
        if (state === 'pending') {
          seed(1, start);
          await refresh;
        }
        expect(p.session.bars()).toBe(latest);
        expect(p.session.lastStoredBarTime).toBe(accepted ? start : start - 3_600_000);
        expect(p['syntheticTicks'].value()).toBe(accepted ? 11 : 10);
        expect(quote()).toBe(heldQuote);
        expect(feed.getBars).toHaveBeenCalledTimes(3);
        expect(work).toHaveLength(accepted ? 4 : 2);
        push('EURUSD', 90, 401);
        push('GBPUSD', 90, 301);
        expect(p.session.bars()).toBe(latest);
        push('EURUSD', 20, 200);
        expect(p.session.bars().at(-1)?.close).toBe(accepted ? 14 : 17);
      },
    );
  });

  describe('C39 scheduled 1m recovery after Focus Return', () => {
    const minute = 60_000;
    const start = Date.UTC(2026, 8, 14, 8);
    const advance = (ms: number) => vi.advanceTimersByTimeAsync(ms);
    function row(i: number, symbol = 'EURUSD'): CandleDto {
      const price = 1 + i / 100_000;
      return {
        id: i + 1,
        symbol,
        timeframe: 'M1',
        timestamp: new Date(start + i * minute).toISOString(),
        open: price,
        high: price + 0.002,
        low: price - 0.001,
        close: price + 0.001,
        volume: i + 0.375,
        spreadPoints: i % 5,
        isClosed: true,
      };
    }
    const answer = (data: CandleDto[], totalItemCount = data.length) => ({
      status: true,
      data: { data, pager: { totalItemCount } },
    });

    async function returned() {
      const fixture = controlled();
      const { p } = fixture;
      prepareFocus(p);
      p.resolution.set('1');
      vi.useFakeTimers();
      vi.setSystemTime(start + minute);
      onTestFinished(() => {
        vi.useRealTimers();
      });

      // Only the transports are mocked. Each recovery page can be held
      // across a visibility change, a second Return or a permission change.
      const pages: Subject<unknown>[] = [];
      const listCandles = vi.fn((_request: PagerRequest) => {
        const page = new Subject<unknown>();
        pages.push(page);
        return page.asObservable();
      });
      const chartBars = vi.fn(({ symbol }: { symbol: string }) =>
        of({ symbol, session: '0000-0000', timeZone: 'Etc/UTC', bars: [] }),
      );
      const injector = Injector.create({
        providers: [
          { provide: MarketDataService, useValue: { listCandles } },
          { provide: ScriptingService, useValue: { chartBars } },
          { provide: CandleFeedService, useClass: CandleFeedService },
        ],
      });
      const feed = injector.get(CandleFeedService);
      const minutes = vi.spyOn(feed, 'minuteBarsSince');
      Object.assign(p, { feed, warmSessions: { all: () => [] } });
      Object.assign(p['tradeLayers'], { loadPaper: vi.fn() });
      const deps = p.session['deps'];
      deps.feed = feed;
      listCandles.mockReturnValueOnce(of(answer([row(0)])));
      await p.reload();
      expect(p.session.bars()).toEqual([toBar(row(0))]);
      vi.setSystemTime(start + 5003 * minute);
      const switchAndReturn = async () => {
        const held = p.session.bars();
        p.enterFocus();
        p.symbol.set('USDJPY');
        listCandles.mockReturnValueOnce(of(answer([row(5002, 'USDJPY')])));
        await p.reload();
        expect(p.session.barsFor()?.symbol).toBe('USDJPY');
        const count = listCandles.mock.calls.length;
        p.returnFromFocus();
        expect(p.session.bars()).toBe(held);
        expect(listCandles).toHaveBeenCalledTimes(count);
      };
      await switchAndReturn();
      expect(listCandles).toHaveBeenCalledTimes(2);
      expect(chartBars).toHaveBeenCalledTimes(2);
      expect(minutes).not.toHaveBeenCalled();

      // Match page construction order. The scheduler receives visibility
      // first and can run an overdue job before the catch-up listener.
      const tab = new EventTarget();
      let hidden = false;
      const visibility = {
        hidden: () => hidden,
        onVisibility(fn: () => void) {
          tab.addEventListener('visibilitychange', fn);
          return () => tab.removeEventListener('visibilitychange', fn);
        },
      };
      const scheduler = new ChartScheduler({ ...browserSchedulerEnv(), ...visibility });
      const hub = p['createCatchUp'](vi.fn(), { ...browserCatchUpEnv(), ...visibility });
      deps.recovery!.live = () => !hidden && !p.replayActive();
      deps.recovery!.settling = () => hub.settling;
      scheduler.every('forming-resync', minute, () => void p.session.syncFormingBars());
      onTestFinished(() => {
        scheduler.dispose();
        hub.dispose();
        p.session.cancelRecovery();
        injector.destroy();
      });
      const hide = (value: boolean) => {
        hidden = value;
        tab.dispatchEvent(new Event('visibilitychange'));
      };
      return { ...fixture, minutes, listCandles, pages, hub, hide, switchAndReturn };
    }

    it.each(['show', 'show and both hubs', 'trading', 'scripting'] as const)(
      'waits for one settled read when the minute poll coincides with %s',
      async (wake) => {
        const { p, hub, hide, minutes, pages, listCandles } = await returned();
        const show = wake.startsWith('show');
        if (show) {
          hide(true);
          await advance(2 * minute);
          expect(minutes).not.toHaveBeenCalled();
          hide(false);
          if (wake === 'show and both hubs') {
            hub.reconnected('trading');
            hub.reconnected('scripting');
          }
        } else {
          await advance(minute - 100);
          hub.reconnected(wake === 'trading' ? 'trading' : 'scripting');
        }
        await advance(CATCH_UP_SETTLE_MS - 1);
        expect(minutes).not.toHaveBeenCalled();
        expect(listCandles).toHaveBeenCalledTimes(2);
        await advance(1);
        expect(minutes).toHaveBeenCalledExactlyOnceWith(
          'EURUSD',
          start + 1,
          expect.any(AbortSignal),
          expect.any(Function),
        );
        pages[0].next(answer([row(5002), row(1), row(0)]));
        await advance(minute);
        expect(p.session.bars()).toEqual([0, 1, 5002].map((i) => toBar(row(i))));
        expect(p.session.lastStoredBarTime).toBe(start + 5002 * minute);
        expect(listCandles).toHaveBeenCalledTimes(3);
      },
    );

    // One full page, then the boundary row again and two older minutes.
    const firstPage = () =>
      answer(
        Array.from({ length: 5000 }, (_, i) => row(5002 - i)),
        5003,
      );
    const lastPage = () => answer([row(3), row(2), row(1), row(0)]);
    const denied = { status: false, responseCode: '-403-entitlement', message: 'No licence' };

    it('retries from the held cursor if a settled continuation fails', async () => {
      const { p, hide, minutes, pages } = await returned();
      const held = p.session.bars();
      hide(true);
      await advance(minute);
      hide(false);
      await advance(CATCH_UP_SETTLE_MS);
      expect(minutes).toHaveBeenCalledOnce();
      pages[0].next(firstPage());
      await advance(0);
      pages[1].error({ status: 500 });
      await advance(minute - CATCH_UP_SETTLE_MS - 1);
      expect(p.error()).toBeNull();
      expect(p.session.bars()).toBe(held);
      expect(p.session.lastStoredBarTime).toBe(start);
      expect(minutes).toHaveBeenCalledOnce();
      await advance(1);
      expect(minutes.mock.calls.map((args) => args[1])).toEqual([start + 1, start + 1]);
      pages[2].next(firstPage());
      await advance(0);
      pages[3].next(lastPage());
      await advance(minute);
      expect(p.session.bars()).toHaveLength(5003);
      expect(p.session.lastStoredBarTime).toBe(start + 5002 * minute);
      expect(minutes).toHaveBeenCalledTimes(2);
    });

    it.each(['hide', 'reconnect', 'second Return'] as const)(
      'retires an unfinished second page on %s and lets the replacement finish once',
      async (why) => {
        const { p, hide, hub, minutes, pages, switchAndReturn } = await returned();
        const held = p.session.bars();
        await advance(minute);
        pages[0].next(firstPage());
        await advance(0);
        expect(pages[1].observed).toBe(true);
        if (why === 'second Return') {
          TestBed.tick();
          await switchAndReturn();
        } else if (why === 'hide') {
          hide(true);
          hub.reconnected('trading');
          await advance(2 * minute);
          hide(false);
        } else hub.reconnected('scripting');
        expect(pages[1].observed).toBe(false);
        expect(minutes.mock.calls[0][2]?.aborted).toBe(true);
        expect(minutes).toHaveBeenCalledOnce();
        pages[1].next(denied);
        await advance(why === 'second Return' ? minute : CATCH_UP_SETTLE_MS);
        expect(p.error()).toBeNull();
        expect(p.session.bars()).toBe(held);
        expect(minutes.mock.calls.map((args) => args[1])).toEqual([start + 1, start + 1]);
        pages[2].next(firstPage());
        await advance(0);
        pages[3].next(lastPage());
        await advance(minute);
        expect(p.session.bars()).toHaveLength(5003);
        expect(p.session.lastStoredBarTime).toBe(start + 5002 * minute);
        expect(pages).toHaveLength(4);
      },
    );

    it('holds a delayed second page through a poll and keeps newer live prices', async () => {
      const { p, minutes, pages, listCandles, account } = await returned();
      const held = p.session.bars();
      await advance(minute);
      pages[0].next(firstPage());
      await advance(0);
      expect(pages[1].observed).toBe(true);
      expect(listCandles.mock.calls.slice(2).map(([req]) => req.filter.to)).toEqual([
        row(5004).timestamp,
        row(3).timestamp,
      ]);
      account.set('7,8');
      p['followCandleScope']();
      await advance(minute + 500);
      expect(minutes).toHaveBeenCalledOnce();
      expect(p.session.bars()).toBe(held);
      p.session.applyPrice(1.255, Date.now());
      pages[1].next(lastPage());
      await advance(minute);
      const bars = p.session.bars();
      expect(bars.slice(0, -1)).toEqual(Array.from({ length: 5003 }, (_, i) => toBar(row(i))));
      expect(bars.at(-1)).toMatchObject({ time: start + 5005 * minute, close: 1.255 });
      expect(p.session.lastStoredBarTime).toBe(start + 5002 * minute);
      expect(minutes).toHaveBeenCalledOnce();
      expect(pages).toHaveLength(2);
    });

    it.each(['entitlement', 'HTTP 403'])(
      'blocks further polls and export after a current second-page %s refusal',
      async (kind) => {
        const { p, refusal, minutes, pages, hub } = await returned();
        const held = p.session.bars();
        await advance(minute);
        pages[0].next(firstPage());
        await advance(0);
        if (kind === 'entitlement') pages[1].next(denied);
        else pages[1].error({ status: 403 });
        await advance(0);
        expect(refusal()).toBe(kind === 'entitlement' ? denied.message : null);
        expect(p.error()).toMatch(kind === 'entitlement' ? /No licence/ : /access/i);
        expect(p['exportReader']()).toBe('');
        expect(p['recoveryScope']()).toBeNull();
        hub.reconnected('scripting');
        await advance(minute);
        expect(p.session.bars()).toBe(held);
        expect(p.session.lastStoredBarTime).toBe(start);
        expect(minutes).toHaveBeenCalledOnce();
        expect(pages).toHaveLength(2);
      },
    );

    it.each(['reader', 'permission', 'destroy', 'replay', 'symbol', 'interval'] as const)(
      'sends no second minute page if %s changes before the cancellation effect runs',
      async (change) => {
        const { p, identity, pages, listCandles } = await returned();
        const held = p.session.bars();
        await advance(minute);
        expect(pages).toHaveLength(1);
        pages[0].next(firstPage());
        // The response is on its way to the feed. No effect has yet
        // changed the reader version or aborted this load.
        if (change === 'reader') identity.set('org2');
        if (change === 'permission') p['displayAuth'].hasPermission = () => false;
        if (change === 'destroy') Object.assign(p['destroyRef'], { destroyed: true });
        if (change === 'replay') p.replay.start(0);
        if (change === 'symbol') p.symbol.set('GBPUSD');
        if (change === 'interval') p.resolution.set('60');
        await advance(0);
        expect(listCandles).toHaveBeenCalledTimes(3);
        expect(pages).toHaveLength(1);
        expect(p.session.bars()).toBe(held);
        expect(p.session.lastStoredBarTime).toBe(start);
      },
    );

    it('finishes both pages when the account list fills before effects run', async () => {
      const { p, account, pages, minutes } = await returned();
      await advance(minute);
      pages[0].next(firstPage());
      account.set('7,8');
      await advance(0);
      expect(pages).toHaveLength(2);
      p['followCandleScope']();
      pages[1].next(lastPage());
      await advance(minute);
      expect(p.session.lastStoredBarTime).toBe(start + 5002 * minute);
      expect(p.session.bars()).toHaveLength(5003);
      expect(minutes).toHaveBeenCalledOnce();
    });

    async function delayedClose() {
      const fixture = await returned();
      const { p, pages, minutes } = fixture;
      p.session.applyPrice(1.28, start + 5001 * minute + 100);
      p.session.applyPrice(1.29, start + 5003 * minute + 100);
      await advance(minute);
      expect(minutes).toHaveBeenCalledOnce();
      // The read is successful, but 5001 only has a price so far.
      pages[0].next(answer([row(5002), row(5000), row(0)]));
      await advance(0);
      expect(p.session.lastStoredBarTime).toBe(start + 5000 * minute);
      expect(p.session.bars().slice(-3)).toEqual([
        expect.objectContaining({ time: start + 5001 * minute, close: 1.28 }),
        toBar(row(5002)),
        expect.objectContaining({ time: start + 5003 * minute, close: 1.29 }),
      ]);
      return fixture;
    }

    it.each(['timer', 'replay', 'empty response', 'older response', 'reconnect'] as const)(
      'recovers a missing tick-only minute after a later close arrived first (%s)',
      async (when) => {
        const { p, minutes, pages, hub } = await delayedClose();
        if (when === 'replay') {
          p.replay.start(1);
          p.session.cancelLiveRecovery();
          await advance(2 * minute);
          expect(minutes).toHaveBeenCalledOnce();
          p.replay.exit();
        }
        if (when === 'reconnect') {
          await advance(minute - 100);
          hub.reconnected('trading');
          await advance(CATCH_UP_SETTLE_MS - 1);
          expect(minutes).toHaveBeenCalledOnce();
          await advance(1);
        } else await advance(minute);
        expect(minutes).toHaveBeenCalledTimes(2);
        const cursor = start + 5000 * minute + 1;
        expect(minutes.mock.calls[1][1]).toBe(cursor);
        if (when === 'empty response' || when === 'older response' || when === 'reconnect') {
          const rows = when === 'empty response' ? [] : [row(when === 'reconnect' ? 5002 : 5001)];
          pages[1].next(answer(rows));
          await advance(minute);
          expect(p.session.lastStoredBarTime).toBe(start + 5000 * minute);
          expect(minutes).toHaveBeenCalledTimes(3);
          expect(minutes.mock.calls[2][1]).toBe(cursor);
        }
        p.session.applyPrice(1.31, Date.now());
        const live = p.session.bars().at(-1);
        expect(live?.close).toBe(1.31);
        const count = minutes.mock.calls.length;
        pages.at(-1)!.next(answer([row(5003), row(5002), row(5001), row(5000)]));
        await advance(2 * minute);
        expect(minutes).toHaveBeenCalledTimes(count);
        expect(p.session.lastStoredBarTime).toBe(start + 5003 * minute);
        expect(p.session.bars()).toEqual([
          ...[0, 5000, 5001, 5002, 5003].map((i) => toBar(row(i))),
          live,
        ]);
      },
    );

    it.each(['reader', 'permission', 'replacement'])(
      'retires a delayed one-minute close on %s change',
      async (why) => {
        const { p, identity, minutes, listCandles } = await delayedClose();
        if (why === 'reader') {
          identity.set('org2');
          p['followCandleScope']();
        } else if (why === 'permission') p['revokeCandleAccess']();
        else {
          listCandles.mockReturnValueOnce(of(answer([row(5003)])));
          await p.reload();
        }
        await advance(2 * minute);
        expect(minutes).toHaveBeenCalledOnce();
      },
    );

    async function stalledPoll(
      { minutes, pages }: Awaited<ReturnType<typeof delayedClose>>,
      result: number[] | 'failed' | 'null' = [5002],
      wait = minute,
    ) {
      const count = minutes.mock.calls.length;
      await advance(wait);
      expect(minutes).toHaveBeenCalledTimes(count + 1);
      const page = pages[count];
      if (result === 'failed') page.error({ status: 500 });
      else if (result === 'null') page.next(null);
      else page.next(answer(result.map((i) => row(i))));
      await advance(0);
    }

    it('stops after three unchanged reads without confirming 5001, then recovers on reconnect', async () => {
      const fixture = await delayedClose();
      const { p, hub, minutes, listCandles } = fixture;
      const provisional = p.session.bars().at(-3);
      for (const i of [5003, 5004, 5005]) {
        p.session.applyPrice(1.31, start + (i + 1) * minute + 100);
        await stalledPoll(
          fixture,
          Array.from({ length: i - 5001 }, (_, j) => i - j),
        );
        expect(p.session.bars().at(-1)?.close).toBe(1.31);
      }
      expect(minutes.mock.calls.slice(1).map((args) => args[1])).toEqual(
        Array(3).fill(start + 5000 * minute + 1),
      );
      await advance(8 * 60 * minute);
      expect(minutes).toHaveBeenCalledTimes(4);
      expect(listCandles).toHaveBeenCalledTimes(6);
      p.session.applyPrice(1.32, Date.now());
      expect(p.session.lastStoredBarTime).toBe(start + 5000 * minute);
      expect(p.session.bars()).toEqual([
        toBar(row(0)),
        toBar(row(5000)),
        provisional,
        ...[5002, 5003, 5004, 5005].map((i) => toBar(row(i))),
        expect.objectContaining({ time: start + 5006 * minute, close: 1.31 }),
        expect.objectContaining({ time: Date.now(), close: 1.32 }),
      ]);
      hub.reconnected('trading');
      await stalledPoll(fixture, [5006, 5005, 5004, 5003, 5002, 5001], CATCH_UP_SETTLE_MS);
      expect(minutes.mock.calls[4][1]).toBe(start + 5000 * minute + 1);
      expect(p.session.lastStoredBarTime).toBe(start + 5006 * minute);
      expect(p.session.bars()[2]).toEqual(toBar(row(5001)));
      expect(p.session.bars().at(-1)?.close).toBe(1.32);
      await advance(2 * minute);
      expect(minutes).toHaveBeenCalledTimes(5);
    });

    it.each(['arrives', 'stays missing'])(
      'counts only successful reads when 5001 %s on the third',
      async (outcome) => {
        const fixture = await delayedClose();
        const { p, minutes } = fixture;
        await stalledPoll(fixture);
        await stalledPoll(fixture, 'failed');
        await stalledPoll(fixture, []);
        await stalledPoll(fixture, 'null');
        const arrives = outcome === 'arrives';
        await stalledPoll(fixture, arrives ? [5003, 5002, 5001] : [5003, 5002]);
        await advance(3 * minute);
        expect(minutes).toHaveBeenCalledTimes(6);
        expect(p.session.lastStoredBarTime).toBe(start + (arrives ? 5003 : 5000) * minute);
        expect(p.session.bars()[2]).toEqual(
          arrives
            ? toBar(row(5001))
            : expect.objectContaining({ time: start + 5001 * minute, close: 1.28 }),
        );
        expect(p.session.bars().at(-1)).toEqual(toBar(row(5003)));
      },
    );

    it.each(['progress', 'Return', 'show', 'trading', 'scripting'] as const)(
      'allows three more unchanged reads after %s',
      async (reset) => {
        const fixture = await delayedClose();
        const { p, hide, hub, minutes, switchAndReturn } = fixture;
        await stalledPoll(fixture);
        await stalledPoll(fixture);
        let wait = minute;
        if (reset === 'progress') {
          // Close the first gap but leave the live 5003 provisional.
          await stalledPoll(fixture, [5004, 5002, 5001]);
        } else if (reset === 'Return') {
          TestBed.tick();
          await switchAndReturn();
          expect(minutes).toHaveBeenCalledTimes(3);
        } else {
          if (reset === 'show') {
            hide(true);
            await advance(2 * minute);
            hide(false);
          } else hub.reconnected(reset);
          wait = CATCH_UP_SETTLE_MS;
        }
        const cursor = start + (reset === 'progress' ? 5002 : 5000) * minute;
        const rows = reset === 'progress' ? [5004] : [5002];
        for (const delay of [wait, minute, minute]) {
          await stalledPoll(fixture, rows, delay);
          expect(minutes.mock.calls.at(-1)?.[1]).toBe(cursor + 1);
        }
        await advance(3 * minute);
        expect(minutes).toHaveBeenCalledTimes(reset === 'progress' ? 7 : 6);
        expect(p.session.lastStoredBarTime).toBe(cursor);
      },
    );

    it('captures the tab return in the page before the settle delay crosses a minute', async () => {
      const { p, hide, minutes, pages } = await returned();
      const capture = vi.spyOn(p.session, 'captureWakeMinute');
      hide(true);
      await advance(2 * minute + 59900);
      expect(capture).not.toHaveBeenCalled();
      hide(false);
      expect(capture).toHaveBeenCalledOnce();
      expect(minutes).not.toHaveBeenCalled();
      await advance(CATCH_UP_SETTLE_MS);
      expect(capture).toHaveBeenCalledOnce();
      expect(minutes).toHaveBeenCalledOnce();
      pages[0].next(answer([row(5005), row(5004), row(5003), row(0)]));
      await advance(2 * minute);
      expect(p.session.lastStoredBarTime).toBe(start + 5005 * minute);
      expect(minutes).toHaveBeenCalledOnce();
    });

    async function wakeInMinute(
      wake: 'show' | 'trading' | 'scripting' | 'show and both hubs' | 'hubs while hidden',
      elapsed: number,
      delay = 0,
      withTick = true,
    ) {
      const fixture = await returned();
      const { p, hub, hide, pages, minutes } = fixture;
      await advance(minute);
      pages[0].next(answer([row(5003), row(0)]));
      await advance(0);
      const feedNow = () => Date.now() - delay * minute;
      p.session['deps'].recovery!.feedNow = feedNow;
      const show = wake !== 'trading' && wake !== 'scripting';
      if (show) hide(true);
      await advance((2 + delay) * minute + elapsed);
      expect(minutes).toHaveBeenCalledOnce();
      const reconnectBoth = () => {
        hub.reconnected('trading');
        hub.reconnected('scripting');
      };
      if (wake === 'hubs while hidden') reconnectBoth();
      if (show) hide(false);
      else hub.reconnected(wake);
      if (wake === 'show and both hubs') reconnectBoth();
      // The stored high predates the return. Only a later, lower
      // price is visible from the resumed tick stream.
      if (withTick) p.session.applyPrice(1.051, feedNow());
      await advance(CATCH_UP_SETTLE_MS - 1);
      expect(minutes).toHaveBeenCalledOnce();
      await advance(1);
      expect(minutes).toHaveBeenCalledTimes(2);
      expect(minutes.mock.calls[1][1]).toBe(start + 5003 * minute + 1);
      expect(fixture.listCandles).toHaveBeenCalledTimes(4);
      pages[1].next(answer([row(5005), row(5004), row(5003)]));
      await advance(0);
      expect(p.session.lastStoredBarTime).toBe(start + 5005 * minute);
      if (withTick)
        expect(p.session.bars().at(-1)).toMatchObject({ time: start + 5006 * minute, high: 1.051 });
      return { ...fixture, feedNow };
    }

    it.each([
      ['show', 30000, 0],
      ['trading', 30000, 0],
      ['scripting', 30000, 0],
      ['show', 59900, 0],
      ['show', 30000, 3],
      ['trading', 30000, 3],
      ['scripting', 30000, 3],
      ['trading', 59900, 3],
      ['scripting', 59900, 3],
      ['show and both hubs', 59900, 3],
      ['hubs while hidden', 59900, 3],
    ] as const)(
      'recovers the minute open on %s at %i ms with %i minutes of feed delay',
      async (wake, elapsed, delay) => {
        const { p, pages, minutes, feedNow, listCandles } = await wakeInMinute(
          wake,
          elapsed,
          delay,
        );
        // The settle interval can cross into 5007. Send the new price
        // in that minute in every case, before answering the next poll.
        const toPrint = start + 5007 * minute + 500 - feedNow();
        await advance(toPrint);
        p.session.applyPrice(1.37, feedNow());
        const live = p.session.bars().at(-1);
        await advance(minute - toPrint);
        expect(minutes).toHaveBeenCalledTimes(3);
        expect(minutes.mock.calls[2][1]).toBe(start + 5005 * minute + 1);
        pages[2].next(answer([row(5006), row(5005)]));
        await advance(3 * minute);
        expect(p.session.bars().slice(-2)).toEqual([toBar(row(5006)), live]);
        expect(live).toMatchObject({ time: start + 5007 * minute, close: 1.37 });
        expect(p.session.lastStoredBarTime).toBe(start + 5006 * minute);
        expect(minutes).toHaveBeenCalledTimes(3);
        expect(listCandles).toHaveBeenCalledTimes(5);
      },
    );
    it.each([true, false])(
      'bounds an unstored wake minute even with later closes (tick %s)',
      async (withTick) => {
        const fixture = await wakeInMinute('show', 30000, 0, withTick);
        const { p, minutes } = fixture;
        await stalledPoll(fixture, []);
        await stalledPoll(fixture, [5007]);
        await stalledPoll(fixture, [5008, 5007]);
        await advance(5 * minute);
        expect(minutes).toHaveBeenCalledTimes(5);
        expect(p.session.lastStoredBarTime).toBe(start + 5005 * minute);
        expect(p.session.bars().slice(-2)).toEqual([toBar(row(5007)), toBar(row(5008))]);
        const provisional = p.session.bars().find((b) => b.time === start + 5006 * minute);
        if (withTick) expect(provisional?.close).toBe(1.051);
        else expect(provisional).toBeUndefined();
      },
    );

    it.each([
      'visible',
      'trading',
      'scripting',
      'second read',
      'first stored',
      'both stored',
      'account list',
      'account list after reconnect',
      'missing',
    ])('recovers both delayed minutes across staggered wake events (%s)', async (state) => {
      const { p, pages, minutes, hide, hub, account } = await returned();
      await advance(minute);
      pages[0].next(answer([row(5003), row(0)]));
      await advance(0);
      const now = () => Date.now() - 3 * minute;
      p.session['deps'].recovery!.feedNow = now;
      const show = state !== 'trading' && state !== 'scripting';
      if (show) hide(true);
      await advance(5 * minute + 59_900);
      expect(now()).toBe(start + 5007 * minute - 100);
      if (show) hide(false);
      else hub.reconnected(state);
      // No push arrives in 5006. Only the wake tells the chart that
      // the cursor must not skip this minute if 5007 is stored first.
      const separate = state === 'second read';
      const stagger = separate ? 450 : 150;
      await advance(stagger);
      expect(minutes).toHaveBeenCalledTimes(separate ? 2 : 1);
      const updateAccounts = () => {
        account.set('7,9');
        p['followCandleScope']();
      };
      if (state === 'account list') updateAccounts();
      hub.reconnected(state === 'trading' ? 'scripting' : 'trading');
      if (show) hub.reconnected('scripting');
      if (state === 'account list after reconnect') updateAccounts();
      if (separate) expect(pages[1].observed).toBe(false);
      await advance(CATCH_UP_SETTLE_MS - (separate ? 0 : stagger));
      const settled = separate ? 2 : 1;
      expect(minutes).toHaveBeenCalledTimes(settled + 1);
      pages[settled].next(answer([row(5005), row(5004), row(5003)]));
      await advance(minute);
      expect(minutes).toHaveBeenCalledTimes(settled + 2);
      const reply =
        state === 'first stored' ? [5006] : state === 'both stored' ? [5007, 5006] : [5007];
      p.session.applyPrice(1.37, now());
      const live = p.session.bars().at(-1);
      expect(live).toMatchObject({ time: start + 5008 * minute, close: 1.37 });
      pages[settled + 1].next(answer(reply.map((i) => row(i))));
      await advance(0);
      const cursor = state === 'both stored' ? 5007 : state === 'first stored' ? 5006 : 5005;
      expect(p.session.lastStoredBarTime).toBe(start + cursor * minute);
      const retries = state === 'missing' ? 2 : state === 'both stored' ? 0 : 1;
      for (let n = 0; n < retries; n++) {
        await advance(minute);
        expect(minutes.mock.calls.at(-1)?.[1]).toBe(start + cursor * minute + 1);
        pages[settled + 2 + n].next(
          answer(state === 'missing' ? [row(5007)] : [row(5007), row(5006)]),
        );
      }
      await advance(4 * minute);
      expect(minutes).toHaveBeenCalledTimes(settled + 2 + retries);
      expect(p.session.lastStoredBarTime).toBe(
        start + (state === 'missing' ? 5005 : 5007) * minute,
      );
      if (state !== 'missing') {
        expect(p.session.bars().slice(-3)).toEqual([toBar(row(5006)), toBar(row(5007)), live]);
      }
    });

    it.each(['reader', 'reader round trip', 'permission', 'refusal', 'retry rejected'])(
      'drops delayed recovery when access changes between visibility and reconnect (%s)',
      async (change) => {
        const { p, pages, identity, hide, hub, listCandles, minutes } = await returned();
        await advance(minute);
        pages[0].next(answer([row(5003), row(0)]));
        await advance(0);
        const held = p.session.bars();
        p.session['deps'].recovery!.feedNow = () => Date.now() - 3 * minute;
        hide(true);
        await advance(5 * minute + 59_900);
        hide(false);
        await advance(150);
        if (change === 'permission') p['revokeCandleAccess']();
        else if (change === 'refusal') p['recoveryFailed']({ status: 403 });
        else {
          identity.set('org2');
          p['followCandleScope']();
          if (change !== 'reader') {
            identity.set('org1');
            p['followCandleScope']();
          }
        }
        hub.reconnected('trading');
        hub.reconnected('scripting');
        await advance(CATCH_UP_SETTLE_MS);
        if (change === 'retry rejected') {
          listCandles.mockReturnValueOnce(of(denied));
          await p.reload();
        }
        await advance(4 * minute);
        expect.soft(minutes).toHaveBeenCalledOnce();
        expect.soft(listCandles).toHaveBeenCalledTimes(change === 'retry rejected' ? 4 : 3);
        expect.soft(p['recoveryReader']()).toBeNull();
        expect.soft(p['navigationReader']()).toBeNull();
        expect.soft(p['engineHost']().runReader?.()).toBeNull();
        expect(p.session.bars()).toBe(held);
        expect(p.session.lastStoredBarTime).toBe(start + 5003 * minute);
        listCandles.mockReturnValueOnce(of(answer([row(5012)])));
        await p.reload();
        expect(p['recoveryReader']()).toBe(identity());
        expect(p['engineHost']().runReader?.()).toBe(identity());
        expect(p.session.lastStoredBarTime).toBe(start + 5012 * minute);
      },
    );

    async function nextInterruption(wake: 'show' | 'trading' | 'scripting') {
      const fixture = await returned();
      const { p, pages, minutes, hide, hub } = fixture;
      await advance(minute);
      pages[0].next(answer([row(5003), row(0)]));
      await advance(0);
      expect(p.session.lastStoredBarTime).toBe(start + 5003 * minute);
      if (wake === 'show') hide(true);
      await advance(2 * minute);
      // The Focus read succeeded. The following polls have nothing due.
      expect(minutes).toHaveBeenCalledOnce();
      if (wake === 'show') hide(false);
      else hub.reconnected(wake);
      await advance(CATCH_UP_SETTLE_MS);
      expect(minutes.mock.calls[1][1]).toBe(start + 5003 * minute + 1);
      p.session.applyPrice(1.27, Date.now());
      return fixture;
    }

    it.each(['show', 'trading', 'scripting'] as const)(
      'retries a failed %s catch-up after the original Focus gap was already filled',
      async (wake) => {
        const { p, pages, minutes } = await nextInterruption(wake);
        const held = p.session.bars();
        pages[1].error({ status: 500 });
        await advance(minute - CATCH_UP_SETTLE_MS - 1);
        expect(p.session.bars()).toBe(held);
        expect(minutes).toHaveBeenCalledTimes(2);
        await advance(1);
        expect(minutes).toHaveBeenCalledTimes(3);
        expect(minutes.mock.calls[2][1]).toBe(start + 5003 * minute + 1);
        pages[2].next(answer([row(5005), row(5004), row(5003)]));
        await advance(minute);
        expect(p.session.bars().slice(-3)).toEqual([
          toBar(row(5004)),
          toBar(row(5005)),
          held.at(-1),
        ]);
        expect(p.session.lastStoredBarTime).toBe(start + 5005 * minute);
        expect(minutes).toHaveBeenCalledTimes(3);
      },
    );

    it('keeps a reconnect read across an account update after the Focus gap was filled', async () => {
      const { p, pages, minutes, account } = await nextInterruption('trading');
      account.set('7,8');
      p['followCandleScope']();
      expect(pages[1].observed).toBe(true);
      pages[1].next(answer([row(5005), row(5004), row(5003)]));
      await advance(minute);
      expect(p.session.lastStoredBarTime).toBe(start + 5005 * minute);
      expect(p.session.bars().at(-1)?.close).toBe(1.27);
      expect(minutes).toHaveBeenCalledTimes(2);
    });

    it.each(['quiet', 'denied', 'reload', 'reader'] as const)(
      'does not retry a reconnect after %s',
      async (reason) => {
        const { p, identity, pages, minutes, listCandles } = await nextInterruption('scripting');
        if (reason === 'quiet') pages[1].next(answer([]));
        else if (reason === 'denied') pages[1].next(denied);
        else {
          pages[1].error({ status: 500 });
          await advance(0);
          if (reason === 'reload') {
            listCandles.mockReturnValueOnce(of(answer([row(5005)])));
            await p.reload();
          } else {
            identity.set('org2');
            p['followCandleScope']();
          }
        }
        await advance(2 * minute);
        expect(minutes).toHaveBeenCalledTimes(2);
        expect(p.error()).toBe(reason === 'denied' ? denied.message : null);
      },
    );
  });

  it.each(['before', 'after'])(
    'retries an incomplete 1m catch-up that began %s initial history without Focus',
    async (when) => {
      const { p, pending, feed, candle } = interruptedLoad('1');
      const minutes = vi
        .fn<ChartSessionFeed['minuteBarsSince']>()
        .mockResolvedValueOnce(null)
        .mockResolvedValue([candle(1), candle(2)]);
      Object.assign(feed, { minuteBarsSince: minutes });
      const initial = p.reload();
      if (when === 'before') await p.session.syncFormingBars(true);
      pending[0].resolve({ bars: [candle(0)] });
      await initial;
      if (when === 'after') {
        await p.session.syncFormingBars();
        expect(minutes).not.toHaveBeenCalled();
        await p.session.syncFormingBars(true);
      }
      await p.session['tailInFlight']?.done;
      expect(minutes).toHaveBeenCalledOnce();
      expect(p.session.lastStoredBarTime).toBe(candle(0).time);
      await p.session.syncFormingBars();
      expect(minutes).toHaveBeenCalledTimes(2);
      expect(p.session.lastStoredBarTime).toBe(candle(2).time);
      await p.session.syncFormingBars();
      expect(minutes).toHaveBeenCalledTimes(2);
    },
  );

  describe('C39 one-minute recovery on the poll after Return', () => {
    async function away() {
      const fixture = interruptedLoad('1');
      const { p, feed, pending, candle } = fixture;
      prepareFocus(p);
      const rows = [candle(1), { ...candle(2), volume: 7.5, spreadPoints: 2 }, candle(3)];
      const minutes = vi.fn<ChartSessionFeed['minuteBarsSince']>().mockResolvedValue(rows);
      Object.assign(feed, { minuteBarsSince: minutes });
      const initial = p.reload();
      pending[0].resolve({ bars: [candle(0)] });
      await initial;
      // The next minute has opened but has not been confirmed by history.
      p.session.applyPrice(11.25, candle(1).time + 500);
      const held = p.session.bars();
      p.enterFocus();
      p.symbol.set('USDJPY');
      const other = p.reload();
      pending[1].resolve({ bars: [candle(90)] });
      await other;
      p.returnFromFocus();
      expect(p.session.bars()).toBe(held);
      expect(p.session.lastStoredBarTime).toBe(candle(0).time);
      expect(feed.getBars).toHaveBeenCalledTimes(2);
      expect(minutes).not.toHaveBeenCalled();
      return { ...fixture, rows, minutes };
    }

    it('fills the three missed minutes from the confirmed cursor once and keeps the newer live close', async () => {
      const { p, feed, candle, minutes, rows } = await away();
      const now = candle(4).time + 500;
      Object.assign(p, {
        serverClock: { now: () => now, skewMs: () => 0 },
        liveAt: signal(null),
        liveSourceId: signal(null),
        liveQuote: signal(null),
        quoteDelay: signal(null),
      });
      p['applyTick']({ symbol: 'EURUSD', bid: 14.25, timeUtc: now });
      const live = p.session.bars().at(-1);
      expect(live).toMatchObject({ time: candle(4).time, close: 14.25 });
      await p.session.syncFormingBars();
      expect(minutes).toHaveBeenCalledExactlyOnceWith(
        'EURUSD',
        candle(0).time + 1,
        expect.any(AbortSignal),
        expect.any(Function),
      );
      expect(p.session.bars()).toEqual([candle(0), ...rows, live]);
      expect(p.session.lastStoredBarTime).toBe(candle(3).time);
      p.session.applyPrice(80, now - 1);
      expect(p.session.bars().at(-1)?.close).toBe(14.25);
      await p.session.syncFormingBars();
      expect(minutes).toHaveBeenCalledOnce();
      expect(feed.getBars).toHaveBeenCalledTimes(2);
    });

    it('retries failed and incomplete reads at the same cursor and shares overlapping polls', async () => {
      const { p, candle, minutes } = await away();
      const held = p.session.bars();
      minutes.mockRejectedValueOnce(new Error('Offline')).mockResolvedValueOnce(null);
      await p.session.syncFormingBars();
      await p.session.syncFormingBars();
      expect(p.session.bars()).toBe(held);
      expect(minutes).toHaveBeenCalledTimes(2);
      await Promise.all([p.session.syncFormingBars(), p.session.syncFormingBars()]);
      expect(p.session.lastStoredBarTime).toBe(candle(3).time);
      await p.session.syncFormingBars();
      expect(minutes.mock.calls.map((args) => args[1])).toEqual(Array(3).fill(candle(0).time + 1));
    });

    it('waits through replay and lets a successful reconnect satisfy the pending poll', async () => {
      const { p, minutes, candle } = await away();
      p.replay.start(1);
      p.session.cancelLiveRecovery();
      await p.session.syncFormingBars();
      expect(minutes).not.toHaveBeenCalled();
      p.replay.exit();
      await p.session.syncFormingBars(true);
      await p.session.syncFormingBars();
      expect(minutes).toHaveBeenCalledOnce();
      expect(p.session.lastStoredBarTime).toBe(candle(3).time);
    });

    it.each(['refresh', 'symbol', 'reader round trip', 'permission loss'])(
      'retires the pending read on %s',
      async (change) => {
        const { p, pending, identity, candle, minutes } = await away();
        if (change === 'reader round trip') {
          for (const reader of ['org2', 'org1']) {
            identity.set(reader);
            p['followCandleScope']();
          }
        } else if (change === 'permission loss') {
          p['revokeCandleAccess']();
        } else {
          if (change === 'symbol') p.symbol.set('GBPUSD');
          const next = p.reload();
          pending[2].resolve({ bars: [candle(8)] });
          await next;
        }
        await p.session.syncFormingBars();
        expect(minutes).not.toHaveBeenCalled();
      },
    );

    it.each(['before the poll', 'during the poll', 'before effects flush'])(
      'keeps the same reader’s minutes when the account list fills %s',
      async (when) => {
        const { p, minutes, account, candle } = await away();
        const read = when === 'before the poll' ? null : p.session.syncFormingBars();
        account.set('7,8');
        if (when !== 'before effects flush') p['followCandleScope']();
        await (read ?? p.session.syncFormingBars());
        if (when === 'before effects flush') p['followCandleScope']();
        expect(minutes).toHaveBeenCalledOnce();
        expect(minutes.mock.calls[0][2]?.aborted).toBe(false);
        expect(p.session.lastStoredBarTime).toBe(candle(3).time);
        await p.session.syncFormingBars();
        expect(minutes).toHaveBeenCalledOnce();
      },
    );

    it.each(['reader', 'permission', 'destroy'])(
      'drops a minute answer on %s change before effects flush',
      async (change) => {
        const { p, identity, minutes } = await away();
        const before = p.session.bars();
        const read = p.session.syncFormingBars();
        if (change === 'reader') identity.set('org2');
        if (change === 'permission') p['displayAuth'].hasPermission = () => false;
        if (change === 'destroy') Object.assign(p['destroyRef'], { destroyed: true });
        await read;
        expect(minutes).toHaveBeenCalledOnce();
        expect(p.session.bars()).toBe(before);
      },
    );

    it('finishes after a successful empty minute read on a quiet market', async () => {
      const { p, minutes } = await away();
      const before = p.session.bars();
      minutes.mockResolvedValueOnce([]);
      await p.session.syncFormingBars();
      await p.session.syncFormingBars();
      expect(minutes).toHaveBeenCalledOnce();
      expect(p.session.bars()).toBe(before);
    });

    it('ignores an interrupted poll even after a second Return to the same symbol', async () => {
      const { p, pending, candle, minutes } = await away();
      let finish!: (bars: Bar[]) => void;
      minutes.mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)));
      const old = p.session.syncFormingBars();
      expect(minutes).toHaveBeenCalledOnce();
      TestBed.tick();
      p.enterFocus();
      p.symbol.set('USDJPY');
      const next = p.reload();
      pending[2].resolve({ bars: [candle(90)] });
      await next;
      p.returnFromFocus();
      expect(minutes.mock.calls[0][2]?.aborted).toBe(true);
      finish([candle(50)]);
      await old;
      expect(p.session.lastStoredBarTime).toBe(candle(0).time);
      await p.session.syncFormingBars();
      expect(minutes).toHaveBeenCalledTimes(2);
      expect(p.session.lastStoredBarTime).toBe(candle(3).time);
      expect(p.session.bars().at(-1)).toEqual(candle(3));
    });
  });

  it.each(['1', '15', '60'] as const)(
    'keeps the last %sm candles, confirmed cursor and print received before leaving the Focus symbol',
    async (resolution) => {
      const { p, feed, pending, candle, sessionTail } = interruptedLoad(resolution);
      prepareFocus(p);
      const minutes = vi.fn<ChartSessionFeed['minuteBarsSince']>().mockResolvedValue([]);
      Object.assign(feed, { minuteBarsSince: minutes });
      const at = candle(2).time + 61_000;
      const quote = signal<unknown>(null);
      Object.assign(p, {
        serverClock: { now: () => at, skewMs: () => 0 },
        liveAt: signal(null),
        liveSourceId: signal(null),
        liveQuote: quote,
        quoteDelay: signal(null),
      });
      const initial = p.reload();
      pending[0].resolve({ bars: [candle(0)] });
      await initial;
      await p.session.syncFormingBars();
      p.enterFocus();
      const rows = [candle(1), candle(2)];
      if (resolution !== '1') rows.splice(1, 0, { ...candle(1), time: candle(2).time - 60_000 });
      minutes.mockResolvedValueOnce(rows);
      await p.session.syncFormingBars(true);
      const confirmed = resolution === '1' ? candle(2).time : candle(1).time;
      expect(p.session.lastStoredBarTime).toBe(confirmed);
      p['applyTick']({ symbol: 'EURUSD', bid: 13.25, timeUtc: at });
      const latest = p.session.bars();
      expect(latest.at(-1)?.close).toBe(13.25);

      let finish!: (rows: Bar[]) => void;
      minutes.mockReturnValueOnce(new Promise<Bar[]>((resolve) => (finish = resolve)));
      const stale = p.session.syncFormingBars(true);
      const reads = minutes.mock.calls.length;
      p.symbol.set('USDJPY');
      p.resolution.set('240');
      const other = p.reload();
      pending[1].resolve({ bars: [{ ...candle(2), close: 100, high: 100 }] });
      await other;
      expect(minutes.mock.calls.at(-1)?.[2]?.aborted).toBe(true);
      quote.set(null);
      p['latestPrint'] = undefined;
      p.returnFromFocus();
      finish([{ ...candle(2), close: 99, high: 99 }]);
      await stale;
      expect(feed.getBars).toHaveBeenCalledTimes(2);
      expect(minutes).toHaveBeenCalledTimes(reads);
      expect(sessionTail).not.toHaveBeenCalled();
      expect(quote()).toBeNull();
      expect(p.session.barsFor()).toEqual({ symbol: 'EURUSD', resolution });
      expect(p.session.bars()).toBe(latest);
      expect(p.session.lastStoredBarTime).toBe(confirmed);
      p.session.applyPrice(80, at - 1);
      expect(p.session.bars()).toBe(latest);
      p.session.applyPrice(13.5, at + 1);
      expect(p.session.bars().at(-1)?.close).toBe(13.5);
      await p.session.syncFormingBars(true);
      expect(minutes.mock.calls.at(-1)?.slice(0, 2)).toEqual(['EURUSD', confirmed + 1]);
    },
  );

  describe('C39 date and replay navigation during candle loads', () => {
    const day = Date.UTC(2026, 8, 18);
    const hour = 3_600_000;
    const candle = (at: number) => ({
      ...bars[0],
      time: day + at * hour,
      closeTime: day + (at + 4) * hour,
    });
    const series = [-248, -4, 0, 4, 8].map(candle);

    function jumping(tickData?: ReplayDeps['tickData']) {
      const fixture = controlled(true, tickData);
      const { p } = fixture;
      const timezone = signal('UTC');
      const host = {
        historyLoaded: vi.fn(),
        fitContent: vi.fn(),
        pickPoint: vi.fn(),
        setVisibleRange: vi.fn(),
        cancelPick: vi.fn(),
      };
      Object.assign(p, { host: () => host });
      const warning = vi.fn();
      const nav = new ChartTimeNavigator({
        bars: p.session.bars,
        historyComplete: p.session.historyComplete,
        resolution: p.resolution,
        timezone,
        host: () => host,
        loadOlder: (current) => p.session.loadOlder(current),
        captureHistoryScope: () => p.session.captureHistoryScope(),
        historyReady: () =>
          p.session.barsFor()?.symbol === p.symbol() &&
          p.session.barsFor()?.resolution === p.resolution(),
        selectResolution: vi.fn(),
        replay: p.replay,
        stopReplayRuns: vi.fn(),
        barTimeLabel: (bar) => String(bar.time),
        formatTime: String,
        notify: { warning },
      });
      Object.assign(p, { timeNav: nav });
      const jump = (action: string) =>
        action === 'date' ? nav.goToDate('2026-09-18') : nav.startReplayAtMs(day);
      return { ...fixture, host, warning, nav, jump, timezone };
    }

    const at = (h: number, m = 0) => day + h * hour + m * 60_000;
    const stored = (...times: number[]) => times.map((time) => ({ ...bars[0], time }));
    async function changeInterval(mode: string, shorter = false) {
      const history = vi.fn(async () => ({ sources: [], message: null, truncated: false }));
      const fixture = jumping({
        history,
        now: () => at(14),
        symbol: () => 'EURUSD',
        sourceId: () => null,
      });
      const { p, pending } = fixture;
      const replay = p.replay;
      p.resolution.set(shorter ? '60' : '15');
      const initial = p.reload();
      pending[0].resolve({
        bars: shorter ? stored(at(8), at(9), at(10)) : stored(at(10), at(10, 15), at(10, 30)),
      });
      await initial;
      replay.start(2);
      if (mode === 'ticks') {
        replay.setTickMode(true);
        await replay.tick!.seek(at(10, 30));
      }
      const clock = replay.status()!.clockMs!;
      p.resolution.set(shorter ? '15' : '60');
      const loading = p.reload();
      return { ...fixture, loading, clock, replay, history };
    }

    it.each(['pending', 'failed', 'flag off'])(
      'prices a paper trade from the held candles during a symbol switch (%s)',
      async (state) => {
        const { p, pending, feed } = controlled(state !== 'flag off');
        Object.assign(feed, { minuteBarsSince: vi.fn(async () => []) });
        const jpy = { precision: 3, distanceUnit: 0.01, valuePerPrice: 100_000 };
        const eur = { precision: 5, distanceUnit: 0.0001, valuePerPrice: 100_000 };
        const facts = () => (p.symbol() === 'EURUSD' ? eur : jpy);
        Object.assign(p, {
          bars: p.session.bars,
          facts,
          precision: () => facts().precision,
          symbols: () => [],
        });
        const replay = p['createReplay']();
        Object.assign(p, {
          replay,
          replayActive: replay.active,
          replayHead: () => replay.closedHead()?.time ?? null,
        });
        p.resolution.set('60');
        const initial = p.reload();
        pending[0].resolve({
          bars: stored(at(9), at(10)).map((bar) => ({ ...bar, close: 1.25, spreadPoints: 12 })),
        });
        await initial;
        replay.intrabar.set(false);
        replay.start(1);
        expect(replay.place('buy', 1, 10, 20)).toBeNull();
        const first = replay.openRows()[0];
        expect(first.entry).toBeCloseTo(1.25012, 8);
        p.symbol.set('USDJPY');
        const loading = p.reload();
        if (state === 'failed') {
          pending[1].reject({ status: 500 });
          await loading;
        }
        expect(p.session.barsFor()?.symbol).toBe('EURUSD');
        expect(replay.place('buy', 1, 10, 20)).toBeNull();
        const [existing, placed] = replay.openRows();
        if (state === 'flag off') {
          expect(placed.entry).toBeCloseTo(1.262, 8);
          expect(placed.stop).toBeCloseTo(1.162, 8);
        } else {
          expect.soft(existing).toEqual(first);
          expect.soft(placed.entry).toBeCloseTo(1.25012, 8);
          expect.soft(placed.stop).toBeCloseTo(1.24912, 8);
          expect.soft(placed.target).toBeCloseTo(1.25212, 8);
          expect.soft(placed.pips).toBeCloseTo(-1.2, 8);
          expect.soft(placed.money).toBeCloseTo(-12, 8);
        }
        expect(feed.getBars).toHaveBeenCalledTimes(2);
      },
    );

    it.each([
      ['minutes', 'pending'],
      ['minutes', 'failed'],
      ['ticks', 'pending'],
      ['ticks', 'failed'],
    ] as const)('reads %s for the held symbol while the replacement is %s', async (kind, state) => {
      const { p, pending, feed } = controlled();
      const history = vi.fn(async ({ symbol, from }: { symbol: string; from: number }) => {
        const bid = symbol === 'EURUSD' ? 1.25 : 150;
        return {
          sources: [
            {
              sourceId: 'spot',
              ticks: { t: [from, from + 1], b: [bid, bid + 0.01], a: [bid + 0.001, bid + 0.011] },
            },
          ],
          message: null,
          truncated: false,
        };
      });
      Object.assign(p, {
        bars: p.session.bars,
        mdApi: { history },
        serverClock: { now: () => at(14) },
        orderFlow: () => ({ sourceId: 'spot' }),
        orderFlowFeed: { mdSources: () => [{ sourceId: 'spot', symbolMap: { EURUSD: {} } }] },
        precision: () => 5,
      });
      // Use the page's own replay callbacks for both market data sources.
      const replay = p['createReplay']();
      Object.assign(p, {
        replay,
        replayActive: replay.active,
        replayHead: () => replay.closedHead()?.time ?? null,
      });
      p.resolution.set('60');
      const initial = p.reload();
      const original = stored(at(9), at(10), at(11));
      pending[0].resolve({ bars: original });
      await initial;
      replay.intrabar.set(false);
      replay.start(1);
      p.symbol.set('USDJPY');
      const next = p.reload();
      if (state === 'failed') {
        pending[1].reject({ status: 500 });
        await next;
      }
      expect(p.session.barsFor()?.symbol).toBe('EURUSD');
      if (kind === 'minutes') {
        replay.intrabar.set(true);
        const step = replay.step(1);
        const [symbol, interval] = feed.getBars.mock.calls[2] as unknown as string[];
        expect.soft([symbol, interval]).toEqual(['EURUSD', '1']);
        const price = symbol === 'EURUSD' ? 1.25 : 150;
        pending[2].resolve({
          bars: stored(at(10), at(10, 1)).map((bar) => ({ ...bar, close: price })),
        });
        await step;
        expect(history).not.toHaveBeenCalled();
      } else {
        replay.setTickMode(true);
        await vi.waitFor(() => expect(replay.tick!.loading()).toBe(false));
        expect.soft(history.mock.calls.map(([r]) => r.symbol)).toEqual(['EURUSD']);
        expect.soft(history).toHaveBeenCalledWith(expect.objectContaining({ sourceIds: ['spot'] }));
        expect(feed.getBars).toHaveBeenCalledTimes(2);
      }
      expect.soft(replay.view().at(-1)).toMatchObject({ time: at(10), close: 1.25 });
      if (kind === 'ticks') {
        await replay.step(1);
        expect(replay.tickHead()).toBe(at(10) + 1);
        expect.soft(replay.view().at(-1)).toMatchObject({ time: at(10), open: 1.25, close: 1.26 });
      }
      if (state === 'pending') {
        pending[1].reject({ status: 500 });
        await next;
      }
      expect(p.session.bars()).toBe(original);
      expect(replay.closedHead()).toBe(original[0]);
      expect(replay.view().at(-1)?.close).toBe(kind === 'ticks' ? 1.26 : 1.25);
    });

    it.each(['bars', 'ticks'])(
      'honours a rewind in %s while the replacement candles are loading',
      async (mode) => {
        const { p, replay, pending, loading, feed } = await changeInterval(mode, true);
        if (mode === 'ticks') await replay.tick!.seek(at(9));
        else await replay.step(-1);
        expect(replay.closedHead()?.time).toBe(at(8));
        const replacement = stored(
          at(8),
          at(8, 15),
          at(8, 30),
          at(8, 45),
          at(9),
          at(9, 15),
          at(10),
        );
        pending[1].resolve({ bars: replacement });
        await loading;
        expect.soft(p.replayHead()).toBe(at(8, 45));
        expect.soft(replay.view()).toEqual(replacement.slice(0, 4));
        expect(replay.cut()).toEqual({ basis: 'bar', until: at(9) });
        expect(feed.getBars).toHaveBeenCalledTimes(2);
      },
    );

    it.each(['ready', 'pending'])(
      'drops the %s recording when replay starts during a symbol load',
      async (state) => {
        const tape = {
          sources: [{ sourceId: 'spot', ticks: { t: [at(10)], b: [1.25], a: [1.26] } }],
          message: null,
          truncated: false,
        };
        let settle!: () => void;
        const answer = new Promise<typeof tape>((resolve) => {
          settle = () => resolve(tape);
        });
        const history = vi.fn(() => answer);
        const { p, pending, feed } = jumping({
          history,
          now: () => at(14),
          symbol: () => 'EURUSD',
          sourceId: () => null,
        });
        p.resolution.set('60');
        const initial = p.reload();
        pending[0].resolve({ bars: stored(at(9), at(10), at(11)) });
        await initial;
        p.symbol.set('USDJPY');
        const next = p.reload();
        // Replay was off at dispatch. The held recording can arrive
        // on either side of the symbol change.
        const replay = p.replay;
        replay.start(1);
        replay.setTickMode(true);
        if (state === 'ready') {
          settle();
          await vi.waitFor(() => expect(replay.tick!.loading()).toBe(false));
          expect(replay.view().at(-1)?.close).toBe(1.25);
        }
        const replacement = stored(at(8), at(9), at(10)).map((bar) => ({
          ...bar,
          open: 150,
          high: 151,
          low: 149,
          close: 150,
        }));
        pending[1].resolve({ bars: replacement });
        await next;
        settle();
        await vi.waitFor(() => expect(replay.tick!.loading()).toBe(false));
        expect(p.session.barsFor()?.symbol).toBe('USDJPY');
        expect.soft(replay.view()).toEqual(replacement.slice(0, 2));
        expect.soft(replay.tick!.tape).toBeNull();
        expect(replay.cut()).toEqual({ basis: 'bar', until: at(10) });
        expect(history).toHaveBeenCalledOnce();
        expect(feed.getBars).toHaveBeenCalledTimes(2);
      },
    );

    it.each(['bars', 'ticks'])('selects a closed hour on a longer interval in %s', async (mode) => {
      const { p, replay, pending, loading, clock, feed } = await changeInterval(mode);
      expect(clock).toBe(at(10, 30));
      const replacement = stored(at(8), at(9), at(10), at(11));
      pending[1].resolve({ bars: replacement });
      await loading;
      expect.soft(replay.closedHead()).toBe(replacement[1]);
      expect.soft(replay.view()).toEqual(replacement.slice(0, 2));
      expect.soft(p.replayHead()).toBe(at(9));
      expect(replay.cut()).toEqual({ basis: 'bar', until: at(10) });
      expect(feed.getBars).toHaveBeenCalledTimes(2);
    });

    it.each([
      ['15', '60'],
      ['60', '15'],
    ] as const)(
      'keeps the %sm Tester cutoff while %sm candles load or fail',
      async (held, other) => {
        const { p, pending, feed } = jumping({
          history: async () => ({ sources: [], message: null, truncated: false }),
          now: () => at(14),
          symbol: () => 'EURUSD',
          sourceId: () => null,
        });
        p.resolution.set(held);
        const initial = p.reload();
        pending[0].resolve({ bars: stored(at(9), at(10), at(11)) });
        await initial;
        const replay = p.replay;
        replay.start(1);
        replay.setTickMode(true);
        await replay.tick!.seek(at(10, 20));
        const strategy = (resolution: string, time: number) => ({
          symbol: 'EURUSD',
          resolution,
          until: time,
          result: {
            kind: 'strategy',
            run: { bars: [{ t: time }] },
            strategy: {
              report: {
                equityCurve: [{ time }],
                trades: [{ entryTime: time, exitTime: time, isOpen: false }],
              },
            },
          },
        });
        const old = strategy(held, held === '15' ? at(10) : at(9));
        const replacement = strategy(other, old.until);
        const run = signal(old);
        Object.assign(p, {
          strategyRun: run,
          replayingTrade: () => false,
          replayLimited: () => true,
          informationCut: replay.cut,
        });
        expect(p['testerSuspension']()).toBeNull();
        p.resolution.set(other);
        const next = p.reload();
        // Even a report whose trades and equity use the opening can
        // contain the entire replacement candle's final price.
        run.set(replacement);
        expect.soft(p['testerSuspension']()).not.toBeNull();
        pending[1].reject({ status: 500 });
        await next;
        expect.soft(p['testerSuspension']()).not.toBeNull();
        run.set(old);
        expect(p['testerSuspension']()).toBeNull();
        expect(feed.getBars).toHaveBeenCalledTimes(2);
      },
    );

    it.each(['bars', 'ticks'])(
      'selects the latest closed quarter hour when switching to a shorter interval in %s',
      async (mode) => {
        const { p, replay, pending, loading, feed, clock } = await changeInterval(mode, true);
        const quarters = stored(
          at(8),
          at(9),
          at(9, 15),
          at(9, 30),
          at(9, 45),
          at(10),
          at(10, 15),
          at(10, 30),
        );
        pending[1].resolve({ bars: quarters });
        await loading;
        expect(clock).toBe(mode === 'bars' ? at(10) : at(10, 30));
        expect.soft(p.replayHead()).toBe(clock - 15 * 60_000);
        expect.soft(replay.view()).toEqual(quarters.filter((bar) => bar.time < clock));
        expect(replay.cut()).toEqual({ basis: 'bar', until: clock });
        expect(feed.getBars).toHaveBeenCalledTimes(2);
      },
    );

    it('keeps the 10:00 close across repeated 1h and 15m switches', async () => {
      const { p, replay, pending, loading, feed } = await changeInterval('bars', true);
      // No earlier quarters are needed when the new page already contains the last close.
      const quarters = stored(at(9, 45), at(10), at(10, 15));
      pending[1].resolve({ bars: quarters });
      await loading;
      expect.soft(p.replayHead()).toBe(at(9, 45));
      expect.soft(replay.cut()).toEqual({ basis: 'bar', until: at(10) });
      expect(feed.getBars).toHaveBeenCalledTimes(2);
      p.resolution.set('60');
      const back = p.reload();
      pending[2].resolve({ bars: stored(at(8), at(9), at(10)) });
      await back;
      expect(p.replayHead()).toBe(at(9));
      expect(replay.cut()).toEqual({ basis: 'bar', until: at(10) });
      expect(feed.getBars).toHaveBeenCalledTimes(3);
    });

    it.each(['older', 'exhausted', 'failed', 'exit', 'reader'])(
      'withholds the unfinished first hour until older bars arrive (%s)',
      async (outcome) => {
        const { p, replay, pending, loading, feed, identity, history, fetchIntrabar } =
          await changeInterval('bars');
        pending[1].resolve({ bars: stored(at(10), at(11)) });
        await loading;
        expect.soft(replay.view()).toEqual([]);
        expect.soft(p.replayHead()).toBeNull();
        expect(feed.getBars).toHaveBeenCalledTimes(3);
        if (outcome === 'exit') replay.exit();
        if (outcome === 'reader') identity.set('other');
        if (outcome === 'failed') pending[2].reject({ status: 500 });
        else pending[2].resolve({ bars: outcome === 'exhausted' ? [] : stored(at(8), at(9)) });
        await vi.waitFor(() => expect(p.loading()).toBe(false));
        if (outcome === 'older') {
          expect(p.replayHead()).toBe(at(9));
          expect(replay.view()).toEqual(stored(at(8), at(9)));
          expect(replay.cut()).toEqual({ basis: 'bar', until: at(10) });
        } else if (outcome === 'exit') expect(replay.active()).toBe(false);
        else {
          expect(replay.view()).toEqual([]);
          expect(p.replayHead()).toBeNull();
          expect(replay.tickHead()).toBe(at(10, 30));
        }
        expect(history).not.toHaveBeenCalled();
        expect(fetchIntrabar).not.toHaveBeenCalled();
        expect(feed.getBars).toHaveBeenCalledTimes(3);
      },
    );

    it.each(['date', 'replay'])(
      'keeps the requested UTC instant when the chart clock changes before a queued %s',
      async (action) => {
        const { p, nav, host, pending, feed, timezone } = jumping();
        timezone.set('America/New_York');
        const first = p.reload();
        if (action === 'date') await nav.goToDate('2026-09-18');
        else await nav.startReplayAt('2026-09-18T00:00');
        timezone.set('UTC');
        nav.flushPendingRange();
        expect(host.setVisibleRange).not.toHaveBeenCalled();
        pending[0].resolve({ bars: series });
        await first;
        nav.flushPendingRange();
        await Promise.resolve();
        const midnight = day + 4 * hour;
        const left = action === 'date' ? 240 : 384;
        expect(host.setVisibleRange).toHaveBeenCalledExactlyOnceWith(
          midnight - left * hour,
          midnight + (480 - left) * hour,
        );
        if (action === 'replay') expect(p.replayHead()).toBe(midnight);
        expect(feed.getBars).toHaveBeenCalledOnce();
      },
    );

    it.each(['date', 'replay'])(
      'uses retained candles for %s after a 500 refresh',
      async (action) => {
        const { p, pending, feed, host, warning, jump } = jumping();
        const first = p.reload();
        pending[0].resolve({ bars: series });
        await first;
        const refresh = p.reload();
        pending[1].reject({ status: 500 });
        await refresh;
        expect(p.error()).toMatch(/could not load/i);
        expect(p['recoveryScope']()).toBeNull();
        await jump(action);
        expect(host.setVisibleRange).toHaveBeenCalledOnce();
        expect(p.replay.closedHead()).toBe(action === 'replay' ? series[2] : null);
        expect(feed.getBars).toHaveBeenCalledTimes(2);
        expect(warning).not.toHaveBeenCalled();
        expect(p['recoveryScope']()).toBeNull();
      },
    );

    it.each(['date', 'replay'])(
      'applies a queued %s once the first candles arrive',
      async (action) => {
        const { p, nav, jump, host, feed, pending } = jumping();
        const first = p.reload();
        await jump(action);
        expect(host.setVisibleRange).not.toHaveBeenCalled();
        pending[0].resolve({ bars: series });
        await first;
        nav.flushPendingRange();
        await Promise.resolve();
        nav.flushPendingRange();
        expect(host.setVisibleRange).toHaveBeenCalledOnce();
        expect(p.replay.closedHead()).toBe(action === 'replay' ? series[2] : null);
        expect(feed.getBars).toHaveBeenCalledOnce();
      },
    );

    it.each(['before load', 'account retry'])('keeps the first date across %s', async (when) => {
      const { p, nav, jump, account, host, pending } = jumping();
      if (when === 'before load') await jump('date');
      const first = p.reload();
      if (when === 'account retry') {
        await jump('date');
        account.set('7,8');
        expect(p['followCandleScope']()).toBe(true);
        pending[0].resolve({ bars: [candle(4)] });
        await first;
        nav.flushPendingRange();
        expect(host.setVisibleRange).not.toHaveBeenCalled();
      }
      pending.at(-1)!.resolve({ bars: series });
      await first;
      nav.flushPendingRange();
      expect(host.setVisibleRange).toHaveBeenCalledExactlyOnceWith(
        day - 240 * hour,
        day + 240 * hour,
      );
    });

    it.each(['date', 'replay'])(
      'continues %s paging when the account list fills and warns at the oldest bar',
      async (action) => {
        const { p, feed, pending, account, jump, host, warning } = jumping();
        const first = p.reload();
        pending[0].resolve({ bars: [candle(600)] });
        await first;
        const job = jump(action);
        expect(pending).toHaveLength(2);
        account.set('7,8');
        expect(p['followCandleScope']()).toBe(false);
        expect(p.loading()).toBe(true);
        feed.getBars.mockResolvedValue({ bars: [] });
        pending[1].resolve({ bars: [candle(500)] });
        await job;
        expect(feed.getBars).toHaveBeenCalledTimes(3);
        expect(p.session.historyComplete()).toBe(true);
        expect(p.session.bars()[0]).toEqual(candle(500));
        expect(host.setVisibleRange).toHaveBeenCalledOnce();
        const [left, right] = host.setVisibleRange.mock.calls[0];
        expect(left).toBeLessThanOrEqual(candle(500).time);
        expect(right).toBeGreaterThanOrEqual(candle(500).time);
        expect(warning).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/oldest/i));
        if (action === 'replay') expect(p.replay.closedHead()).toEqual(candle(500));
      },
    );

    it.each(['date', 'replay'])(
      'does not use the previous symbol while %s waits',
      async (action) => {
        const { p, pending, nav, jump, host, feed } = jumping();
        const first = p.reload();
        pending[0].resolve({ bars: series });
        await first;
        p.symbol.set('USDJPY');
        const next = p.reload();
        await jump(action);
        nav.flushPendingRange();
        expect(host.setVisibleRange).not.toHaveBeenCalled();
        expect(p.replay.active()).toBe(false);
        const replacement = [candle(-4), candle(0), candle(4)];
        pending[1].resolve({ bars: replacement });
        await next;
        nav.flushPendingRange();
        await Promise.resolve();
        expect(host.setVisibleRange).toHaveBeenCalledOnce();
        expect(p.replay.closedHead()).toBe(action === 'replay' ? replacement[1] : null);
        expect(feed.getBars).toHaveBeenCalledTimes(2);
      },
    );

    it.each(['reader', 'permission', 'refusal'])(
      'stops paging on %s loss despite an account update',
      async (reason) => {
        const { p, pending, identity, account, jump, host, feed, warning } = jumping();
        const first = p.reload();
        const held = [candle(600)];
        pending[0].resolve({ bars: held });
        await first;
        const job = jump('replay');
        account.set('7,8');
        p['followCandleScope']();
        if (reason === 'reader') identity.set('org2');
        if (reason === 'permission') p['displayAuth'].hasPermission = () => false;
        if (reason === 'refusal') pending[1].reject({ status: 403 });
        else pending[1].resolve({ bars: series });
        await job;
        expect(p.session.bars()).toBe(held);
        expect(p.replay.active()).toBe(false);
        expect(host.setVisibleRange).not.toHaveBeenCalled();
        expect(warning).not.toHaveBeenCalled();
        expect(feed.getBars).toHaveBeenCalledTimes(2);
        if (reason === 'refusal') expect(p.error()).toMatch(/access/i);
      },
    );

    it.each(['replacement', 'reader', 'permission', 'denial', 'destroy'])(
      'discards a deferred date after %s before the view is ready',
      async (change) => {
        const { p, pending, nav, host, jump, identity } = jumping();
        const first = p.reload();
        await jump('date');
        pending[0].resolve({ bars: series });
        await first;
        if (change === 'replacement') {
          const next = p.reload();
          pending[1].resolve({ bars: series });
          await next;
        }
        if (change === 'reader') identity.set('org2');
        if (change === 'permission') p['displayAuth'].hasPermission = () => false;
        if (change === 'denial') p['revokeCandleAccess']();
        if (change === 'destroy') Object.assign(p['destroyRef'], { destroyed: true });
        nav.flushPendingRange();
        expect(host.setVisibleRange).not.toHaveBeenCalled();
      },
    );
  });

  it('keeps the last accepted spread note with the candles after a failed Focus refresh', async () => {
    const { p, feed, pending, seed, start, bar } = firstPair('SPREAD', '120');
    prepareFocus(p);
    const first = p.reload();
    seed();
    await first;
    p.enterFocus();
    const refresh = p.reload();
    const updated = [bar(start - 7_200_000, 8), bar(start, 9)];
    const synthetic = { bars: updated, lastA: 11, lastB: 2, carriedA: 0, carriedB: 1, dropped: 0 };
    pending[1].resolve({ bars: updated, synthetic });
    await refresh;
    const note = p.syntheticNote();
    expect(note).toContain('GBPUSD on 1 bar');
    const failed = p.reload();
    pending[2].reject({ status: 500 });
    await failed;
    p.symbol.set('USDJPY');
    const other = p.reload();
    pending[3].resolve({ bars: [bar(start, 90)] });
    await other;
    expect(p.syntheticNote()).toBeNull();
    p.returnFromFocus();
    expect(p.session.bars()).toBe(updated);
    expect(p.syntheticNote()).toBe(note);
    expect(feed.getBars).toHaveBeenCalledTimes(4);
  });

  it.each([
    ['loading', '60', '15'],
    ['failed', '60', '15'],
    ['loading', '15', '60'],
    ['failed', '15', '60'],
  ] as const)(
    'with the recording %s restores only closed bars from %sm after visiting %sm',
    async (state, held, other) => {
      const at = (hour: number, minute = 0) => Date.UTC(2026, 8, 18, hour, minute);
      const candle = (time: number) => ({ ...bars[0], time });
      // No closeTime on stored bars. Only the held interval can say
      // whether the last 10:00 candle was finished at 10:40.
      const original = [at(8), at(9), at(10), at(11)].map(candle);
      const expected = original.slice(0, held === '60' ? 2 : 3);
      let fail!: () => void;
      const recording = new Promise<never>((_, reject) => {
        fail = () => reject(new Error('Recording unavailable'));
      });
      const history = vi.fn(() => recording);
      const { p, pending, feed, fetchIntrabar } = controlled(true, {
        history,
        now: () => at(14),
        symbol: () => 'EURUSD',
        sourceId: () => null,
      });
      prepareFocus(p);
      const replay = p.replay;
      Object.assign(p, {
        timeNav: { reanchorReplay: (anchor: number) => replay.reanchor(anchor) },
      });
      p.resolution.set(held);
      const first = p.reload();
      pending[0].resolve({ bars: original });
      await first;
      replay.start(2);
      replay.setTickMode(true);
      const seek = replay.tick!.seek(at(10, 40));
      if (state === 'failed') {
        fail();
        await seek;
        expect(replay.tick!.note()).toMatch(/could not be read/);
      }
      expect(replay.tick!.loading()).toBe(state === 'loading');
      expect(replay.tick!.tape).toBeNull();
      expect(replay.tickHead()).toBe(at(10, 40));
      expect(replay.view()).toEqual(expected);
      p.enterFocus();
      p.resolution.set(other);
      const next = p.reload();
      const temporary = [at(8), at(9), at(10), at(10, 15), at(10, 30)].map(candle);
      pending[1].resolve({ bars: temporary });
      await next;
      expect(p.session.bars()).toBe(temporary);
      p.returnFromFocus();
      expect(p.session.bars()).toBe(original);
      expect(p.resolution()).toBe(held);
      expect(replay.view()).toEqual(expected);
      expect(replay.closedHead()).toBe(expected.at(-1));
      expect(replay.cut().until).toBe(at(10, held === '60' ? 0 : 15));
      fail();
      await seek;
      expect(replay.view()).toEqual(expected);
      expect(replay.tick!.note()).toBeNull();
      expect(feed.getBars).toHaveBeenCalledTimes(2);
      expect(history).toHaveBeenCalledTimes(2);
      expect(fetchIntrabar).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['60', '15', 2],
    ['15', '60', 3],
  ] as const)(
    'keeps the %sm replay head and reload anchor through pending and failed %sm loads',
    async (held, other, closed) => {
      const at = (hour: number, minute = 0) => Date.UTC(2026, 8, 18, hour, minute);
      const head = at(10, 40);
      // Sparse stored bars, no closeTime. The 10:00 bar only closed by
      // 10:40 on the 15m chart. Neither neighbour supplies the answer.
      const original = [8, 9, 10, 11].map((hour) => ({ ...bars[0], time: at(hour) }));
      const expected = original.slice(0, closed);
      const last = original[closed - 1];
      const history = vi.fn(async () => {
        throw new Error('No recording');
      });
      const { p, pending, feed, fetchIntrabar } = controlled(true, {
        history,
        now: () => at(14),
        symbol: () => 'EURUSD',
        sourceId: () => null,
      });
      const replay = p.replay;
      const reanchorReplay = vi.fn((anchor: number) => replay.reanchor(anchor));
      Object.assign(p, {
        timeNav: { reanchorReplay },
        informationCut: replay.cut,
        replayLimited: () => true,
      });
      p.resolution.set(held);
      const initial = p.reload();
      pending[0].resolve({ bars: original });
      await initial;
      replay.start(2);
      replay.setTickMode(true);
      await replay.tick!.seek(head);
      expect(replay.tick!.tape).toBeNull();
      const check = () => {
        expect(p.session.bars()).toBe(original);
        expect(p.session.barsFor()?.resolution).toBe(held);
        expect.soft(replay.view()).toEqual(expected);
        expect.soft(replay.cursor()).toEqual({ index: closed, sub: null });
        expect.soft(replay.closedHead()).toBe(last);
        expect.soft(p.replayHead()).toBe(last.time);
        expect
          .soft(p['knownRun']({ run: { bars: [{ t: at(10) }] } } as ChartScriptRun['result']))
          .toBe(held === '15');
        expect.soft(replay.status()).toMatchObject({ lastClosedMs: last.time, clockMs: head });
        expect(replay.cut()).toEqual({ until: head + 1, basis: 'tick' });
      };
      check();
      p.resolution.set(other);
      const next = p.reload();
      check();
      pending[1].reject({ status: 500 });
      await next;
      check();
      expect(reanchorReplay).not.toHaveBeenCalled();
      const retry = p.reload();
      pending[2].resolve({ bars: original.map((b) => ({ ...b })) });
      await retry;
      expect(p.session.barsFor()?.resolution).toBe(other);
      expect(reanchorReplay).toHaveBeenCalledExactlyOnceWith(last.time, false, head);
      expect(feed.getBars).toHaveBeenCalledTimes(3);
      expect(history).toHaveBeenCalledTimes(2);
      expect(fetchIntrabar).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['60', '15'],
    ['15', '60'],
  ] as const)(
    'uses the held %sm bar ends for bar mode and tick seeks during a %sm load',
    async (held, other) => {
      const at = (hour: number, minute = 0) => Date.UTC(2026, 8, 18, hour, minute);
      const original = [8, 9, 10, 11].map((hour) => ({ ...bars[0], time: at(hour) }));
      const end = at(10, Number(held));
      const { p, pending } = controlled(true, {
        history: async () => ({ sources: [], message: null, truncated: false }),
        now: () => at(14),
        symbol: () => 'EURUSD',
        sourceId: () => null,
      });
      const replay = p.replay;
      p.resolution.set(held);
      const initial = p.reload();
      pending[0].resolve({ bars: original });
      await initial;
      replay.start(3);
      p.resolution.set(other);
      const next = p.reload();
      expect.soft(replay.cut()).toEqual({ until: end, basis: 'bar' });
      replay.setTickMode(true);
      expect.soft(replay.tickHead()).toBe(end);
      pending[1].reject({ status: 500 });
      await next;
      replay.setIndex(2);
      expect(replay.tickHead()).toBe(at(9, Number(held)));
      replay.setTickMode(false);
      expect(replay.cut()).toEqual({ until: at(9, Number(held)), basis: 'bar' });
    },
  );

  it.each([true, false])(
    'chooses the intrabar source during a switch with readability %s',
    async (readable) => {
      const { p, fetchIntrabar } = controlled(readable);
      const original = [0, 1, 2].map((i) => ({ ...bars[0], time: Date.UTC(2026, 8, 18, 10, i) }));
      p.resolution.set('1');
      p.session.acceptBars('EURUSD', '1', original);
      const replay = p.replay;
      replay.intrabar.set(true);
      replay.start(1);
      p.resolution.set('60');
      expect(replay.intrabarSource()).toBe(readable ? null : '1');
      expect(replay.status()?.source).toBe(readable ? 'bars' : 'reconstructed');
      if (readable) {
        await replay.step(1);
        expect(replay.closedHead()).toBe(original[1]);
        expect(replay.cut().until).toBe(original[2].time);
      }
      expect(fetchIntrabar).not.toHaveBeenCalled();
    },
  );

  for (const mode of ['bar', 'tick'])
    it.each(['refused', 'refused during load', 'accepted'])(
      `keeps ${mode} replay and Pine within the original close across Focus Return (%s)`,
      async (stage) => {
        const at = (minute: number) => Date.UTC(2026, 8, 18, 8, minute);
        const clock = at(125);
        const { p, pending } = controlled(true, {
          history: async () => ({
            sources: [{ sourceId: 'spot', ticks: { t: [clock], b: [1.23], a: [1.24] } }],
            message: null,
            truncated: false,
          }),
          now: () => at(480),
          symbol: () => 'EURUSD',
          sourceId: () => null,
        });
        prepareFocus(p);
        const replay = p.replay;
        Object.assign(p, {
          timeNav: { reanchorReplay: (anchor: number) => replay.reanchor(anchor) },
        });
        const load = async (minutes: number, count: number) => {
          const request = p.reload();
          const rows = Array.from({ length: count }, (_, i) => ({
            ...bars[0],
            time: at(i * minutes),
          }));
          pending.at(-1)!.resolve({ bars: rows });
          await request;
        };
        p.resolution.set('60');
        await load(60, 7);
        replay.start(2);
        if (mode === 'tick') {
          replay.setTickMode(true);
          await replay.tick!.seek(clock);
          expect(replay.tick!.tape).not.toBeNull();
        }
        const cut = replay.cut();
        const visible = replay.view();
        expect(p.replayHead()).toBe(at(60));
        p.enterFocus();
        p.symbol.set('USDJPY');
        p.resolution.set('15');
        await load(15, 28);
        expect(replay.index()).toBeGreaterThan(2);
        if (stage !== 'accepted') {
          let allowed = false;
          Object.assign(p, { canReadCandles: () => allowed });
          await p.reload();
          allowed = true;
          await load(15, 28);
        }
        const open = stage === 'refused during load' ? p.reload() : null;
        p.returnFromFocus();
        expect(p.symbol()).toBe('EURUSD');
        expect(p.resolution()).toBe('60');
        if (open) {
          pending.at(-1)!.resolve({ bars: [{ ...bars[0], time: at(300) }] });
          await open;
        }
        if (stage === 'accepted') {
          expect(replay.cut()).toEqual(cut);
          expect(replay.tickHead()).toBe(mode === 'tick' ? clock : null);
          expect(p.replayHead()).toBe(at(60));
        } else {
          expect(replay.view()).toEqual([]);
          expect(replay.tick!.tape).toBeNull();
          expect(p.replayHead()).toBeNull();
          await load(60, 7);
        }
        expect(replay.active()).toBe(true);
        expect.soft(p.replayHead()).toBeLessThanOrEqual(at(60));
        expect.soft(replay.cut().until).toBeLessThanOrEqual(cut.until!);
        expect.soft(replay.view()).toEqual(visible.slice(0, replay.view().length));

        // Exercise the engine's actual upper bound on the recovered series.
        const runOnChart = vi.fn<ChartScriptService['runOnChart']>(
          () => new Subject<ChartScriptRun['result']>(),
        );
        Object.assign(p, {
          ...realtimePageState(),
          chartBasis: () => 'standard',
          bars: p.session.bars,
          replayClosedHead: replay.closedHead,
          chartScripts: { runOnChart },
          destroyRef: { destroyed: false, onDestroy: () => () => undefined },
        });
        const { engine } = attachScriptEngine(p);
        engine.runScript(
          {
            key: 'editor:test',
            source: 'mine',
            kind: 'indicator',
            name: 'Test',
            description: '',
            pineSource: 'plot(close)',
          },
          {},
        );
        expect(runOnChart).toHaveBeenCalledOnce();
        const options = runOnChart.mock.calls[0][5]!;
        expect(options.liveBar).toBeNull();
        expect.soft(options.toMs).toBeLessThanOrEqual(at(120));
        expect(options.toMs).toBe(p.replayHead()! + 3_600_000);
        engine.disposeRuns();
      },
    );

  describe('C24 tick replay before the first candle closes', () => {
    const at = (hour: number, minute = 0) => Date.UTC(2026, 8, 18, hour, minute);
    const head = at(10, 40);
    const first = at(10);
    const candle = (time: number, price: number) => ({
      time,
      open: price,
      high: price,
      low: price,
      close: price,
      volume: 99,
    });
    const partial = { time: first, open: 1.23, high: 1.23, low: 1.23, close: 1.23, volume: 1 };
    const recording = (future: number, atHead: boolean) => ({
      sources: [
        {
          sourceId: 'spot',
          ticks: {
            t: [atHead ? head : head + 1, head + 2],
            b: [1.23, future],
            a: [1.24, future + 1],
          },
        },
      ],
      message: null,
      truncated: false,
    });

    async function inFirst(state: string, future = 90, readable = true) {
      let finish!: () => void;
      const pendingTape = new Promise<ReturnType<typeof recording>>((resolve) => {
        finish = () => resolve(recording(future, true));
      });
      const history = vi.fn(async ({ from }: { from: number }) => {
        if (from === head && state === 'pending') return pendingTape;
        if (from === head && state === 'failed') throw new Error('No recording');
        if (from === head && state === 'empty')
          return { sources: [], message: null, truncated: false };
        return recording(future, state === 'tick');
      });
      const fixture = controlled(readable, {
        history,
        now: () => at(13),
        symbol: () => 'EURUSD',
        sourceId: () => null,
      });
      const { p, pending } = fixture;
      const replay = p.replay;
      prepareFocus(p);
      Object.assign(fixture.feed, { minuteBarsSince: vi.fn(async () => []) });
      Object.assign(p, {
        informationCut: replay.cut,
        replayLimited: () => readable && replay.active(),
        timeNav: new ChartTimeNavigator({
          replay,
          bars: p.session.bars,
          historyComplete: p.session.historyComplete,
          resolution: p.resolution,
          timezone: () => 'UTC',
          host: () => p['host'](),
          loadOlder: () => p.session.loadOlder(),
          selectResolution: vi.fn(),
          stopReplayRuns: vi.fn(),
          barTimeLabel: (bar) => String(bar.time),
          formatTime: String,
          notify: { warning: vi.fn() },
        }),
      });
      p.resolution.set('60');
      const original = [candle(first, future), candle(at(11), future + 1)];
      const initial = p.reload();
      pending[0].resolve({ bars: original });
      await initial;
      replay.start(1);
      replay.setTickMode(true);
      const seek = replay.tick!.seek(head);
      if (state !== 'pending') await seek;
      const switchAway = async (change: string) => {
        p.enterFocus();
        if (change === 'symbol') p.symbol.set('USDJPY');
        else p.resolution.set('15');
        const next = p.reload();
        const temporary = [at(9), at(10), at(10, 15), at(10, 30), at(11)].map((t) => candle(t, 70));
        pending[1].resolve({ bars: temporary });
        await next;
        expect(p.session.bars()).toBe(temporary);
      };
      return {
        ...fixture,
        replay,
        original,
        history,
        switchAway,
        settle: async () => {
          finish();
          await seek;
        },
      };
    }

    it.each(['pending', 'failed', 'empty', 'future', 'tick'])(
      'keeps the first hour provisional through a failed 15m switch with the recording %s',
      async (state) => {
        const { p, replay, pending, settle, history, fetchIntrabar, feed } = await inFirst(state);
        const expected = state === 'tick' ? [partial] : [];
        p.resolution.set('15');
        const next = p.reload();
        expect.soft(replay.view()).toEqual(expected);
        expect.soft(replay.cursor()).toEqual({ index: 0, sub: null });
        expect.soft(p.replayHead()).toBeNull();
        pending[1].reject({ status: 500 });
        await next;
        expect.soft(replay.view()).toEqual(expected);
        expect.soft(replay.closedHead()).toBeNull();
        replay.setTickMode(false);
        expect(replay.tickHead()).toBe(head);
        expect(replay.jumpNote()).toMatch(/closed bar/i);
        expect(p['knownRun']({ run: { bars: [{ t: first }] } } as ChartScriptRun['result'])).toBe(
          false,
        );
        await settle();
        expect(replay.view()).toEqual(state === 'pending' ? [partial] : expected);
        expect(p.replayHead()).toBeNull();
        await replay.step(1);
        expect(replay.cut()).toEqual({ until: at(11), basis: 'bar' });
        expect(p.replayHead()).toBe(first);
        expect(feed.getBars).toHaveBeenCalledTimes(2);
        expect(history).toHaveBeenCalledTimes(2);
        expect(fetchIntrabar).not.toHaveBeenCalled();
      },
    );

    it.each(['pending', 'failed', 'empty', 'future', 'tick'])(
      'ignores the stored first bar and future ticks with the recording %s',
      async (state) => {
        for (const future of [90, 900]) {
          const { p, replay, settle, original } = await inFirst(state, future);
          expect(replay.view()).toEqual(state === 'tick' ? [partial] : []);
          expect(replay.cursor()).toEqual({ index: 0, sub: null });
          expect(replay.closedHead()).toBeNull();
          expect(p.replayHead()).toBeNull();
          expect(replay.cut()).toEqual({ until: head + 1, basis: 'tick' });
          expect(replay.status()).toMatchObject({
            lastClosedMs: null,
            clockMs: head,
            badge: 'SIMULATION',
          });
          const run = { run: { bars: [{ t: first }] } } as ChartScriptRun['result'];
          expect(p['knownRun'](run)).toBe(false);
          await settle();
          if (state === 'pending') expect(replay.view()).toEqual([partial]);
          await replay.tick!.seek(at(11));
          expect(replay.closedHead()).toBe(original[0]);
          expect(p.replayHead()).toBe(first);
          expect(p['knownRun'](run)).toBe(true);
        }
      },
    );

    it.each(['pending', 'failed', 'empty', 'future', 'tick'])(
      'requires a forward step to leave Ticks before the first close (%s)',
      async (state) => {
        const { p, replay, settle, history } = await inFirst(state);
        replay.setTickMode(false);
        expect(replay.closedHead()).toBeNull();
        expect(replay.cut().until).toBe(head + 1);
        expect(replay.view()).toEqual(state === 'tick' ? [partial] : []);
        expect(p.replayHead()).toBeNull();
        expect(replay.jumpNote()).toMatch(/closed bar/i);
        expect(history).toHaveBeenCalledTimes(2);
        await settle();
        expect(replay.closedHead()).toBeNull();
        await replay.step(1);
        expect(replay.tickMode()).toBe(false);
        expect(replay.jumpNote()).toBeNull();
        expect(replay.cursor().index).toBe(1);
        expect(p.replayHead()).toBe(first);
        expect(replay.cut()).toEqual({ until: at(11), basis: 'bar' });
        expect(history).toHaveBeenCalledTimes(2);
      },
    );

    it.each(['second press', 'back step'])(
      'cancels the pending switch with a %s',
      async (action) => {
        const { replay } = await inFirst('tick');
        replay.setTickMode(false);
        expect(replay.jumpNote()).toMatch(/closed bar/i);
        if (action === 'second press') replay.setTickMode(false);
        else await replay.step(-1);
        expect(replay.jumpNote()).toBeNull();
        expect(replay.view()).toEqual([partial]);
        await replay.step(1);
        expect(replay.tickMode()).toBe(true);
        expect(replay.tickHead()).toBe(head + 2);
        expect(replay.closedHead()).toBeNull();
      },
    );

    it('ignores a late recording after a forward step confirmed the switch to bars', async () => {
      const { replay, settle, original } = await inFirst('pending');
      replay.setTickMode(false);
      await replay.step(1);
      await settle();
      expect(replay.tickMode()).toBe(false);
      expect(replay.tick!.tape).toBeNull();
      expect(replay.view()).toEqual([original[0]]);
      expect(replay.closedHead()).toBe(original[0]);
    });

    it.each(['pending', 'failed', 'empty', 'tick'])(
      'limits selections, results and overlays to the first tick clock (%s)',
      async (state) => {
        const { p, replay, settle } = await inFirst(state);
        Object.assign(p['overlaySettings'], { paperStrategyIds: () => [] });
        const port = p['createLabPort']();
        const window = { fromMs: first, toMs: head + 1 };
        const trial = (fromMs: number) =>
          resultsTrialOf({
            symbol: 'EURUSD',
            fromUtc: new Date(fromMs).toISOString(),
            toUtc: new Date(at(11)).toISOString(),
          });
        const marks = () =>
          resultMarks({
            attribution: null,
            trials: [trial(first), trial(head + 1)],
            chartSymbol: port.symbol(),
            cutMs: cutOf(port.replayHeadMs(), null, false),
          });
        expect
          .soft(buildSelection(port, window, at(13)))
          .toMatchObject({ ok: false, problem: expect.stringContaining('information cut') });
        expect
          .soft(buildSelection(port, { ...window, toMs: head }, at(13)))
          .toMatchObject({ ok: true, draft: { clockCutoffMs: head } });
        expect.soft(marks().trialBands.map((b) => b.toMs)).toEqual([head]);
        expect.soft(readWindow(window, port.replayHeadMs())).toEqual({ ...window, toMs: head });
        expect.soft(readWindow({ fromMs: head + 1, toMs: at(11) }, port.replayHeadMs())).toBeNull();
        expect(p.replayHead()).toBeNull();
        await settle();
        expect.soft(port.replayHeadMs()).toBe(head);
        await replay.tick!.seek(at(11));
        expect(port.replayHeadMs()).toBe(first);
        replay.exit();
        expect(port.replayHeadMs()).toBeNull();
        expect(buildSelection(port, window, at(13))).toMatchObject({
          ok: true,
          draft: { clockCutoffMs: at(13) },
        });
        expect(marks().trialBands.map((b) => b.toMs)).toEqual([at(11), at(11)]);
        expect(readWindow(window, port.replayHeadMs())).toEqual(window);
      },
    );

    it('withholds editor error and Tester trade jumps until their first bar closes', async () => {
      const { p, replay } = await inFirst('tick');
      const result = {
        diagnostics: [],
        run: { runtimeError: { line: 1, barIndex: 0 }, bars: [{ t: first }] },
      } as unknown as ChartScriptRun['result'];
      const trade = { number: 1, entryTime: first / 1000, isOpen: true } as Parameters<
        typeof tradeJump
      >[0];
      const jumps = () => [
        editorErrorBar(result, 1, p.replayBarLimitMs())?.state,
        tradeJump(trade, result, p.replayBarLimitMs()).entry.state,
      ];
      expect.soft(jumps()).toEqual(['after-head', 'after-head']);
      await replay.tick!.seek(at(11));
      expect(p.replayBarLimitMs()).toBe(first);
      expect(jumps()).toEqual(['ok', 'ok']);
      replay.exit();
      expect(p.replayBarLimitMs()).toBeNull();
      expect(jumps()).toEqual(['ok', 'ok']);
    });

    it('keeps the port closed to future windows when the replay series is empty', async () => {
      const { p, replay } = await inFirst('empty');
      const port = p['createLabPort']();
      replay.exit();
      p.session.acceptBars('EURUSD', '60', []);
      replay.start(0);
      expect(Number.isFinite(port.replayHeadMs())).toBe(true);
      expect(buildSelection(port, { fromMs: first, toMs: head }, at(13))).toMatchObject({
        ok: false,
        problem: expect.stringContaining('information cut'),
      });
      replay.exit();
      expect(port.replayHeadMs()).toBeNull();
    });

    it('refuses multi-bar assistant steps without filling an open tick trade from a future bar', async () => {
      const { p, replay, history, fetchIntrabar } = await inFirst('tick');
      expect(replay.place('buy', 1, null, 100)).toBeNull();
      const trade = { ...replay.trades()[0] };
      expect(trade.closedAt).toBeUndefined();
      const before = replay.cut();
      const clock = replay.tickHead();
      const reason = p.timeNav.stepReplay(2);
      expect.soft(replay.trades()).toEqual([trade]);
      expect.soft(replay.openRows()).toHaveLength(1);
      expect.soft(reason).toMatch(/one tick/i);
      expect.soft(p.timeNav.stepReplay(-2)).toMatch(/one tick/i);
      expect(replay.cut()).toEqual(before);
      expect(replay.tickHead()).toBe(clock);
      expect(replay.trades()).toEqual([trade]);
      expect(fetchIntrabar).not.toHaveBeenCalled();
      expect(history).toHaveBeenCalledTimes(2);
      p.timeNav.stepReplay(1);
      expect(replay.tickHead()).toBe(head + 2);
      expect(replay.trades()[0].closedAt).toBe(head + 2);
    });

    it('keeps the ordinary minimum of one closed bar outside tick mode', async () => {
      const { replay, original } = await inFirst('empty');
      replay.exit();
      replay.start(0);
      await replay.step(-1);
      expect(replay.cursor()).toEqual({ index: 1, sub: null });
      expect(replay.view()).toEqual([original[0]]);
      expect(replay.closedHead()).toBe(original[0]);
    });

    it('keeps the flag-off one-bar fallback and original Pine head', async () => {
      const { p, replay, original } = await inFirst('failed', 90, false);
      expect(replay.cursor().index).toBe(1);
      expect(replay.view()).toEqual([original[0]]);
      expect(p.replayHead()).toBe(first);
    });

    it.each(['bookmark', 'decision', 'fill'])(
      'a %s jump to the first opening cancels a pending switch to bars',
      async (via) => {
        const { replay } = await inFirst('tick');
        replay.setTickMode(false);
        if (via === 'bookmark') expect(replay.jumpToTime(first)).toBe('moved');
        else
          expect(
            replay.jump(via === 'decision' ? 'decision' : 'fill', -1, {
              decisions: [first],
              fills: [first],
            }),
          ).toBe(first);
        expect(replay.tickHead()).toBe(first);
        expect(replay.jumpNote()).toBeNull();
        expect(replay.closedHead()).toBeNull();
        expect(replay.view()).toEqual([]);
        await replay.step(1);
        expect(replay.tickMode()).toBe(true);
        expect(replay.closedHead()).toBeNull();
      },
    );

    async function refusedClock(mode: 'first' | 'bar' | 'tick', change = 'symbol') {
      const fixture = await inFirst('tick');
      const { p, replay, original, switchAway, pending } = fixture;
      const longer = [candle(at(8), 12), candle(at(9), 13), ...original];
      if (mode !== 'first') {
        p.session.acceptBars('EURUSD', '60', longer);
        replay.start(2);
        if (mode === 'tick') {
          replay.setTickMode(true);
          await replay.tick!.seek(head);
        }
      }
      const before = replay.cut();
      await switchAway(change);
      p['revokeCandleAccess']();
      const reads = fixture.history.mock.calls.length;
      p.returnFromFocus();
      expect(fixture.history).toHaveBeenCalledTimes(reads);
      expect(replay.view()).toEqual([]);
      expect(replay.tick!.tape).toBeNull();
      expect(replay.headTick()).toBeNull();
      const reload = async (rows: Bar[]) => {
        const request = p.reload();
        pending.at(-1)!.resolve({ bars: rows });
        await request;
      };
      return { ...fixture, before, longer, reload };
    }

    function pineRequest(p: Page) {
      const runOnChart = vi.fn<ChartScriptService['runOnChart']>(
        () => new Subject<ChartScriptRun['result']>(),
      );
      Object.assign(p, {
        ...realtimePageState(),
        chartBasis: () => 'standard',
        bars: p.session.bars,
        replayClosedHead: p.replay.closedHead,
        chartScripts: { runOnChart },
        destroyRef: { destroyed: false, onDestroy: () => () => undefined },
      });
      const { engine } = attachScriptEngine(p);
      engine.runScript(
        {
          key: 'editor:clock',
          source: 'mine',
          kind: 'indicator',
          name: 'Test',
          description: '',
          pineSource: 'plot(close)',
        },
        {},
      );
      engine.disposeRuns();
      return runOnChart;
    }

    async function focusAgain(mode: 'first' | 'bar' | 'tick', change: string, accepted: boolean) {
      const fixture = await refusedClock(mode);
      const { p, replay, reload } = fixture;
      Object.assign(p.engine, { restoreSeries: vi.fn() });
      TestBed.tick();
      // An accepted empty retry restores access but still has no candle to anchor.
      if (accepted) {
        Object.assign(p, { catalogueRow: () => null, resolutionLabel: () => '1 hour' });
        await reload([]);
      }
      expect(replay.status()?.clockMs).toBe(mode === 'bar' ? at(10) : head);
      p.enterFocus();
      expect(p.focusSession.active()).toBe(true);
      if (change !== 'same') {
        if (change === 'symbol') p.symbol.set('USDJPY');
        else p.resolution.set('15');
        const times =
          change === 'symbol' ? [at(9), at(10), at(11)] : [at(10), at(10, 15), at(10, 30)];
        const rows = times.map((time) => candle(time, 70));
        await reload(rows);
        expect(p.session.bars()).toBe(rows);
      }
      if (!accepted) p['revokeCandleAccess']();
      return fixture;
    }

    describe.each(['first', 'bar', 'tick'] as const)(
      'second Focus with a pending %s clock',
      (mode) => {
        it.each([
          ['symbol', 'refused'],
          ['symbol', 'accepted'],
          ['interval', 'refused'],
          ['interval', 'accepted'],
          ['same', 'refused'],
          ['same', 'accepted'],
        ])('keeps the original time across %s with Return %s', async (change, result) => {
          const accepted = result === 'accepted';
          const { p, replay, identity, history, reload, before, original, longer } =
            await focusAgain(mode, change, accepted);
          const reads = history.mock.calls.length;
          p.returnFromFocus();
          expect(p['exportReader']()).toBe(accepted ? identity() : '');
          expect(p.session.bars()).toEqual([]);
          expect(replay.cut().until).toBe(Number.MIN_SAFE_INTEGER);
          expect.soft(replay.status()?.clockMs).toBe(mode === 'bar' ? at(10) : head);
          await reload(mode === 'first' ? original : longer);
          expect.soft(replay.cut()).toEqual(before);
          expect.soft(replay.view()).toEqual(mode === 'first' ? [] : longer.slice(0, 2));
          expect(replay.headTick()).toBeNull();
          expect(replay.tick!.tape).toBeNull();
          expect(history).toHaveBeenCalledTimes(reads);
          const run = pineRequest(p);
          if (mode === 'first') expect(run).not.toHaveBeenCalled();
          else {
            expect(run).toHaveBeenCalledOnce();
            expect(run.mock.calls[0][5]).toMatchObject({ liveBar: null, toMs: at(10) });
          }
        });
      },
    );

    it.each([
      'exit',
      'restart',
      'new layout',
      'empty layout',
      'new reader',
      'reader round trip',
      'reader on same chart',
    ])('cannot revive a pending clock on %s during the second Focus', async (change) => {
      const same = change === 'empty layout' || change === 'reader on same chart';
      const { p, identity, replay, reload, original } = await focusAgain(
        'first',
        same ? 'same' : 'symbol',
        false,
      );
      // Give the new layout a closed candle. With only later candles the
      // navigator has to pause on a tick even for an ordinary series change.
      const rows = change === 'new layout' ? [candle(at(9), 16), ...original] : original;
      if (change === 'exit') replay.exit();
      if (change === 'restart') replay.start(1);
      if (change.endsWith('layout')) {
        Object.assign(p.split, { discardFocus: vi.fn() });
        Object.assign(p['compareState'], { discardFocus: vi.fn() });
        p['retireLayoutWork']();
        p.symbol.set('EURUSD');
      }
      if (change === 'new reader' || change === 'reader on same chart') identity.set('org2');
      if (change === 'reader round trip') {
        identity.set('org2');
        p['followCandleScope']();
        identity.set('org1');
      }
      p.returnFromFocus();
      expect(replay.reloadClock()).toBeNull();
      await reload(rows);
      expect(replay.tickHead()).toBeNull();
      expect(replay.view()).toEqual(change === 'exit' ? rows : rows.slice(0, 1));
      expect(replay.status()?.clockMs).not.toBe(head);
    });

    it('keeps the active cutoff when the replacement layout has no eligible close', async () => {
      const { p, replay, reload, original, before } = await focusAgain('first', 'symbol', false);
      Object.assign(p.split, { discardFocus: vi.fn() });
      Object.assign(p['compareState'], { discardFocus: vi.fn() });
      p['retireLayoutWork']();
      p.symbol.set('EURUSD');
      p.returnFromFocus();
      expect(replay.reloadClock()).toBeNull();
      const anchor = vi.spyOn(p.timeNav, 'reanchorReplay');
      await reload(original);
      expect(anchor).toHaveBeenCalledExactlyOnceWith(at(9), false, head);
      expect(replay.cut()).toEqual(before);
      expect(replay.view()).toEqual([]);
      expect(pineRequest(p)).not.toHaveBeenCalled();
    });

    it.each(['first', 'bar', 'tick'] as const)(
      'keeps only the %s clock until fresh candles arrive',
      async (mode) => {
        const { replay } = await refusedClock(mode);
        expect(replay.headBar()).toBeNull();
        expect(replay.cut().until).toBe(Number.MIN_SAFE_INTEGER);
        expect(replay.status()?.clockMs).toBe(mode === 'bar' ? at(10) : head);
      },
    );

    it.each(['symbol', 'interval', 'failed load', 'empty load', 'future only'])(
      'retains only the first tick clock after refusal and Reload (%s)',
      async (stage) => {
        const { p, replay, history, pending, reload, original, before } = await refusedClock(
          'first',
          stage === 'interval' ? 'interval' : 'symbol',
        );
        const reanchor = vi.spyOn(p.timeNav, 'reanchorReplay');
        if (stage === 'failed load') {
          const failed = p.reload();
          pending.at(-1)!.reject({ status: 500 });
          await failed;
        }
        if (stage === 'empty load') {
          Object.assign(p, { catalogueRow: () => null, resolutionLabel: () => '1 hour' });
          await reload([]);
        }
        await reload(stage === 'future only' ? [candle(at(12), 93)] : original);
        expect.soft(reanchor).toHaveBeenCalledExactlyOnceWith(head, true);
        expect.soft(replay.cut()).toEqual(before);
        expect.soft(replay.status()?.clockMs).toBe(head);
        expect.soft(replay.view()).toEqual([]);
        expect.soft(replay.closedHead()).toBeNull();
        expect(replay.headTick()).toBeNull();
        expect(replay.tick!.tape).toBeNull();
        expect(history).toHaveBeenCalledTimes(2);
        expect(pineRequest(p)).not.toHaveBeenCalled();
      },
    );

    describe.each(['bar', 'tick'] as const)('after a close in %s replay', (mode) => {
      it.each(['same', 'more candles', 'only later candles', 'only earlier candles'])(
        'resumes at the original time using only fresh closed candles (%s)',
        async (range) => {
          const { p, replay, reload, before } = await refusedClock(mode);
          const times =
            range === 'same'
              ? [8, 9, 10, 11]
              : range === 'more candles'
                ? [6, 7, 8, 9, 10, 11]
                : range === 'only earlier candles'
                  ? [6, 7]
                  : [11, 12];
          const rows = times.map((h) => candle(at(h), 40 + h));
          const closed = rows.filter((row) => row.time + 3600000 <= at(10));
          vi.spyOn(p.session, 'loadOlder').mockResolvedValue(undefined);
          await reload(rows);
          expect.soft(replay.view()).toEqual(closed);
          expect.soft(replay.closedHead()).toEqual(closed.at(-1) ?? null);
          expect(replay.headTick()).toBeNull();
          expect(replay.tick!.tape).toBeNull();
          if (range === 'same' || range === 'more candles') {
            expect.soft(replay.cut()).toEqual(before);
            expect.soft(replay.status()?.clockMs).toBe(mode === 'bar' ? at(10) : head);
          }
          const run = pineRequest(p);
          if (!closed.length) expect(run).not.toHaveBeenCalled();
          else {
            expect(run).toHaveBeenCalledOnce();
            expect(run.mock.calls[0][5]).toMatchObject({
              liveBar: null,
              toMs: closed.at(-1)!.time + 3600000,
            });
          }
        },
      );
    });

    it.each(['restart', 'reader change', 'reader round trip', 'live'])(
      'cannot bring the original clock across %s in Focus',
      async (stage) => {
        const { p, identity, switchAway, replay, pending, original } = await inFirst('tick');
        if (stage === 'live') replay.exit();
        await switchAway('symbol');
        if (stage === 'restart') replay.start(1);
        if (stage.startsWith('reader')) {
          identity.set('org2');
          if (stage === 'reader round trip') {
            p['selectCandleReader']();
            identity.set('org1');
          }
        }
        p['revokeCandleAccess']();
        p.returnFromFocus();
        const request = p.reload();
        pending.at(-1)!.resolve({ bars: original });
        await request;
        expect(replay.tickHead()).toBeNull();
        expect(replay.view()).toEqual(stage === 'live' ? original : original.slice(0, 1));
      },
    );

    it.each(['in Focus', 'after Return'])(
      'drops the clock when the reader changes without a current candle request (%s)',
      async (stage) => {
        const { p, identity, switchAway, replay, pending, original } = await inFirst('tick');
        await switchAway('symbol');
        // Distinguish the temporary chart's own time from the original clock.
        await replay.tick!.seek(at(10, 50));
        p['revokeCandleAccess']();
        if (stage === 'after Return') {
          p.returnFromFocus();
          p['revokeCandleAccess']();
        }
        expect(p['candleRequests']?.current).toBeNull();
        identity.set('org2');
        p['followCandleScope']();
        expect.soft(replay.status()?.clockMs).not.toBe(head);
        identity.set('org1');
        p['followCandleScope']();
        if (stage === 'in Focus') p.returnFromFocus();
        expect.soft(replay.status()?.clockMs).toBeNull();
        const request = p.reload();
        pending.at(-1)!.resolve({ bars: original });
        await request;
        expect(replay.tickHead()).toBeNull();
        expect(replay.view()).toEqual(original.slice(0, 1));
      },
    );

    it.each(['exit', 'restart', 'new layout', 'new reader', 'reader round trip'])(
      'retires the refused first tick before Reload on %s',
      async (change) => {
        const { p, identity, reload, original, replay } = await refusedClock('first');
        const reanchor = vi.spyOn(p.timeNav, 'reanchorReplay');
        if (change === 'exit') replay.exit();
        if (change === 'restart') replay.start(1);
        if (change === 'new layout') p['retireLayoutWork']();
        if (change === 'new reader') identity.set('org2');
        if (change === 'reader round trip') {
          identity.set('org2');
          p['selectCandleReader']();
          identity.set('org1');
        }
        await reload(original);
        expect(reanchor).not.toHaveBeenCalled();
        expect(replay.tickHead()).toBeNull();
        expect(replay.view()).toEqual(change === 'exit' ? original : original.slice(0, 1));
      },
    );

    describe.each(['symbol', 'interval'])('Focus %s switch', (change) => {
      it.each(['pending', 'failed', 'empty', 'future', 'tick'])(
        'restores the first tick clock without revealing the full bar or rereading history (%s)',
        async (state) => {
          const { p, replay, original, feed, fetchIntrabar, history, settle, switchAway } =
            await inFirst(state);
          const tape = replay.tick!.tape;
          await switchAway(change);
          expect(replay.tick!.tape).toBeNull();
          expect(replay.cut()).toEqual({ until: head + 1, basis: 'tick' });
          p.returnFromFocus();
          expect(p.session.bars()).toBe(original);
          expect(replay.cut()).toEqual({ until: head + 1, basis: 'tick' });
          expect(replay.view()).toEqual(state === 'tick' ? [partial] : []);
          expect(p.replayHead()).toBeNull();
          expect(p['knownRun']({ run: { bars: [{ t: first }] } } as ChartScriptRun['result'])).toBe(
            false,
          );
          expect(replay.status()?.lastClosedMs).toBeNull();
          expect(replay.tick!.tape).toBe(tape);
          expect(replay.tick!.loading()).toBe(false);
          if (state === 'pending') expect(replay.tick!.note()).toMatch(/interrupted/i);
          if (state === 'failed') expect(replay.tick!.note()).toMatch(/could not be read/);
          await settle();
          expect(replay.tick!.tape).toBe(tape);
          expect(replay.view()).toEqual(state === 'tick' ? [partial] : []);
          expect(history).toHaveBeenCalledTimes(2);
          expect(feed.getBars).toHaveBeenCalledTimes(2);
          expect(fetchIntrabar).not.toHaveBeenCalled();
        },
      );

      it('discards the held tape if candle permission is lost', async () => {
        const { p, replay, switchAway, history } = await inFirst('tick');
        await switchAway(change);
        p['revokeCandleAccess']();
        p.returnFromFocus();
        expect(replay.tick!.tape).toBeNull();
        expect(replay.view()).toEqual([]);
        expect(replay.closedHead()).toBeNull();
        expect(history).toHaveBeenCalledTimes(2);
      });
    });
  });

  describe.each(['symbol', 'interval'])('C39 scroll-back across a Focus %s switch', (change) => {
    const start = Date.UTC(2026, 8, 18);
    const candle = (hour: number, width = 2) => ({
      ...bars[0],
      time: start + hour * 3_600_000,
      closeTime: start + (hour + width) * 3_600_000,
    });
    const original = [2, 4, 6, 8, 10].map((hour) => candle(hour));
    const temporary =
      change === 'symbol'
        ? [-2, 0, 2, 4, 6, 8].map((hour) => candle(hour))
        : [0, 4, 8].map((hour) => candle(hour, 4));

    async function focused(beforeFocus?: (p: Page) => void) {
      const fixture = controlled();
      const { p, pending, feed } = fixture;
      prepareFocus(p);
      const host = {
        ...p['host']()!,
        historyLoaded: vi.fn(),
        fitContent: vi.fn(),
        pickPoint: vi.fn(),
        setVisibleRange: vi.fn(),
        cancelPick: vi.fn(),
      };
      Object.assign(p, { host: () => host });
      p.resolution.set('120');
      const first = p.reload();
      pending[0].resolve({ bars: original });
      await first;
      beforeFocus?.(p);
      p.enterFocus();
      const switchSeries = async () => {
        if (change === 'symbol') p.symbol.set('USDJPY');
        else p.resolution.set('240');
        const other = p.reload();
        pending.at(-1)!.resolve({ bars: temporary });
        await other;
        expect(p.session.bars()).toBe(temporary);
        host.historyLoaded.mockClear();
      };
      const lastRequest = () =>
        feed.getBars.mock.calls.at(-1) as unknown as [
          string,
          string,
          number,
          number,
          number,
          AbortSignal,
          () => boolean,
        ];
      return { ...fixture, host, switchSeries, lastRequest };
    }

    function navigation({ p, host, fetchIntrabar }: Awaited<ReturnType<typeof focused>>) {
      const replay = p.replay;
      const warning = vi.fn();
      const nav = new ChartTimeNavigator({
        bars: p.session.bars,
        historyComplete: p.session.historyComplete,
        resolution: p.resolution,
        timezone: () => 'UTC',
        host: () => host,
        loadOlder: (current) => p.session.loadOlder(current),
        captureHistoryScope: () => p.session.captureHistoryScope(),
        historyReady: () =>
          p.session.barsFor()?.symbol === p.symbol() &&
          p.session.barsFor()?.resolution === p.resolution(),
        selectResolution: vi.fn(),
        replay,
        stopReplayRuns: vi.fn(),
        barTimeLabel: (bar) => String(bar.time),
        formatTime: String,
        notify: { warning },
      });
      Object.assign(p, { timeNav: nav });
      return { nav, replay, warning, fetchIntrabar };
    }

    function pineAtHead(p: Page) {
      const until = p.replayHead() ?? undefined;
      return [
        {
          symbol: p.symbol(),
          resolution: p.resolution(),
          item: { key: 'average' },
          values: {},
          requestedBars: original.length,
          result: { kind: 'indicator', run: { bars: [{ t: until }] } },
          until,
        } as ChartScriptRun,
      ];
    }

    it.each(['forward', 'back', 'start', 'reselect'])(
      'restores the Pine result at the held replay head after %s inside Focus',
      async (action) => {
        const fixture = await focused((p) => {
          if (action !== 'start') p.replay.start(3);
          seedScriptAttachments(p, pineAtHead(p));
        });
        const { p, feed, pending, switchSeries } = fixture;
        const { replay, fetchIntrabar } = navigation(fixture);
        const request = vi.fn(),
          runOnChart = vi.fn();
        Object.assign(p, { runScheduler: { request }, scriptingApi: { runOnChart } });
        if (action === 'start') replay.start(3);
        else await replay.step(action === 'back' ? -1 : 1);
        const cut = replay.cut();
        const landed = pineAtHead(p);
        seedScriptAttachments(p, landed);
        expect(landed[0].until).toBe(
          candle(action === 'back' ? 4 : action === 'start' ? 6 : 8).time,
        );
        await switchSeries();
        seedScriptAttachments(p, pineAtHead(p));
        if (action === 'reselect') {
          p.symbol.set(landed[0].symbol);
          p.resolution.set(landed[0].resolution);
          const failed = p.reload();
          pending.at(-1)!.reject({ status: 500 });
          await failed;
        }
        const reads = feed.getBars.mock.calls.length;
        p.returnFromFocus();
        expect(replay.cut()).toEqual(cut);
        expect(p.scriptRuns()[0].until).toBe(p.replayHead());
        expect(p.scriptRuns()).toEqual(landed);
        expect(p.scriptRuns()[0].result).toBe(landed[0].result);
        expect(request).not.toHaveBeenCalled();
        expect(runOnChart).not.toHaveBeenCalled();
        expect(fetchIntrabar).not.toHaveBeenCalled();
        expect(feed.getBars).toHaveBeenCalledTimes(reads);
      },
    );

    it.each([
      'queued',
      'opening',
      'stepping',
      'reselected',
      'failed reselect',
      'warm',
      'warm reselect',
      'warm landed',
      'warm failed reload',
    ])('retires temporary Pine work locally on Return (%s)', async (stage) => {
      vi.useFakeTimers();
      onTestFinished(() => {
        vi.useRealTimers();
      });
      const warm = stage.startsWith('warm');
      const landed = stage === 'warm landed' || stage === 'warm failed reload';
      const fixture = await focused((p) => {
        if (!warm) p.replay.start(3);
        seedScriptAttachments(p, pineAtHead(p));
      });
      const { p, pending, feed, switchSeries } = fixture;
      const { replay } = navigation(fixture);
      const saved = p.scriptRuns();
      const series = { symbol: p.symbol(), resolution: p.resolution() };
      await switchSeries();
      const frame = (first: number, end: number): PineReplayFrame => {
        const bars = temporary.slice(first, end).map(({ time }) => ({
          t: time,
          o: 1,
          h: 1,
          l: 1,
          c: 1,
          v: 1,
        }));
        return {
          bars,
          barIndex: end - 1,
          outputsDelta: normalizeOutputs({
            bars: { firstIndex: first, times: bars.map((b) => b.t) },
            plots: [{ id: 'p', values: bars.map((b) => b.c) }],
          }),
        };
      };
      const n = replay.cursor().index;
      const base = frame(0, Math.max(n - 1, 1));
      const opening = new Subject<PineReplayStartResponse>();
      const stepping = new Subject<PineReplayFrame>();
      const opened = { sessionId: 'temporary', frame: base };
      const api = {
        startReplay: vi.fn(() => (stage === 'opening' ? opening : of(opened))),
        stepReplay: vi.fn(() => stepping),
        stopReplay: vi.fn(() => of(true)),
      };
      const response = new Subject();
      const runOnChart = vi.fn(() => response);
      const resync = new Subject();
      const sessionFrame = vi.fn(() => resync);
      const endSession = vi.fn(() => of(undefined));
      const unsubscribe = vi.fn(async () => undefined);
      Object.assign(p, {
        ...realtimePageState(),
        chartBasis: () => 'standard',
        replayingTrade: () => false,
        bars: p.session.bars,
        serverClock: { now: () => candle(16).time },
        replayClosedHead: replay.closedHead,
        replayScripts: new ReplayScriptSessions(api),
        chartScripts: { runOnChart },
        scriptingApi: { endSession, sessionFrame },
        scriptHub: { unsubscribe, usable: () => true, subscribe: async () => ({ seq: 2 }) },

        destroyRef: { destroyed: false, onDestroy: () => () => undefined },
      });
      const { engine } = attachScriptEngine(p);
      const scheduler = engine.runScheduler;
      Object.assign(p, {
        runScheduler: scheduler,
        abortAllRuns: (why: string) => engine.abortAllRuns(why),
      });
      const key = 'average';
      seedScriptAttachments(p, [
        {
          ...pineAtHead(p)[0],
          item: {
            key,
            kind: 'indicator',
            pineSource: 'plot(close)',
            source: 'mine',
            name: 'Average',
            description: '',
          },
          values: { len: 12 },
          until: base.bars.at(-1)!.t,
          result: {
            kind: 'indicator',
            title: 'Average',
            overlay: true,
            compile: null,
            inputs: [],
            diagnostics: [],
            error: null,
            errorAt: null,
            errorUnit: null,
            errorStack: [],
            strategy: null,
            run: {
              bars: base.bars,
              outputs: base.outputsDelta,
              compile: null,
              report: null,
              trace: [],
              profile: [],
              runtimeError: null,
              elapsedMs: null,
            },
          },
        },
      ]);
      const session = {
        warm: true,
        id: 'temporary',
        delta: false,
        fromBar: 0,
        seq: 2,
        barIndex: 1,
        lastBarForming: true,
      };
      if (warm) {
        if (!landed) engine.warmSessions.attach(key, session, Date.now());
      } else if (stage === 'queued') {
        scheduler.settle(key, scheduler.begin(key));
        scheduler.request(key);
      } else {
        engine.rerunQuietly(key, scheduler.begin(key));
        await vi.advanceTimersByTimeAsync(0);
        expect(stage === 'opening' ? opening.observed : stepping.observed).toBe(true);
      }
      if (landed || ['queued', 'reselected', 'failed reselect', 'warm reselect'].includes(stage)) {
        p.symbol.set(series.symbol);
        p.resolution.set(series.resolution);
        const reload = p.reload();
        if (stage === 'failed reselect' || stage === 'warm failed reload') {
          pending.at(-1)!.reject({ status: 500 });
          await reload;
        }
        if (landed) {
          // The recalculation beat the candle reload. Its frames are
          // relative to the new inputs, even on the original symbol.
          const run = p.scriptRuns()[0];
          engine.runScript(run.item, run.values, true);
          response.next({ ...run.result, session });
          response.complete();
          expect(p.scriptRuns()[0]).toMatchObject({ ...series, values: { len: 12 } });
          expect(saved[0].values).toEqual({});
          engine.resyncWarm(key);
          expect(resync.observed).toBe(true);
          runOnChart.mockClear();
        }
        if (stage === 'warm reselect') {
          // The new request is for the restored series, but the warm
          // session still belongs to the temporary one.
          engine.runScript(p.scriptRuns()[0].item, {}, true);
          expect(response.observed).toBe(true);
          runOnChart.mockClear();
        }
      }
      const before = p.scriptRuns()[0];
      const restart = !landed && stage !== 'warm reselect';
      TestBed.runInInjectionContext(() => p['watchScriptSeries']());
      const checkReturn = () => {
        if (landed) {
          expect(p.scriptRuns()).toEqual([before]);
          expect(p.scriptRuns()[0].result).toBe(before.result);
        } else {
          expect(p.scriptRuns()).toEqual([]);
          expect(p['workspaceScripts']()).toMatchObject([
            { key, values: { len: 12 }, pineSource: 'plot(close)' },
          ]);
        }
      };
      const reads = feed.getBars.mock.calls.length;
      const starts = api.startReplay.mock.calls.length;
      const steps = api.stepReplay.mock.calls.length;
      p.returnFromFocus();
      expect(runOnChart).not.toHaveBeenCalled();
      TestBed.tick();
      TestBed.tick();
      expect(p.session.bars()).toBe(original);
      checkReturn();
      if (landed) {
        expect.soft(resync.observed).toBe(false);
        resync.next({ sessionId: 'temporary', reset: true, seq: 3 });
        resync.complete();
        engine.resyncWarm(key);
        expect(sessionFrame).toHaveBeenCalledOnce();
      }
      if (stage === 'opening') opening.next(opened);
      if (stepping.observed) stepping.next(frame(n - 1, n));
      await vi.advanceTimersByTimeAsync(10000);
      expect.soft(runOnChart).toHaveBeenCalledTimes(restart ? 1 : 0);
      if (restart)
        expect((runOnChart.mock.calls[0] as unknown[]).slice(0, 4)).toEqual([
          before.item,
          series.symbol,
          series.resolution,
          { len: 12 },
        ]);
      expect.soft(api.startReplay).toHaveBeenCalledTimes(starts);
      expect.soft(api.stepReplay).toHaveBeenCalledTimes(steps);
      expect.soft(api.stopReplay).not.toHaveBeenCalled();
      expect.soft(endSession).not.toHaveBeenCalled();
      expect.soft(unsubscribe).not.toHaveBeenCalled();
      if (stage === 'warm reselect') expect(response.observed).toBe(true);
      checkReturn();
      expect(engine.warmSessions.all()).toEqual([]);
      expect(feed.getBars).toHaveBeenCalledTimes(reads);
      if (stage === 'warm' || stage === 'stepping') {
        // A subsequent explicit run can release the detached session.
        engine.runScript(before.item, {}, true);
        expect(runOnChart).toHaveBeenCalledTimes(2);
        expect(api.stopReplay).toHaveBeenCalledTimes(starts);
        expect(endSession).toHaveBeenCalledTimes(warm ? 1 : 0);
      }
      engine.disposeRuns();
      engine.replayRuns.stopAll();
      expect(api.stopReplay).toHaveBeenCalledTimes(starts);
      expect(endSession).toHaveBeenCalledTimes(warm ? 1 : 0);
      expect(unsubscribe).toHaveBeenCalledTimes(warm ? 1 : 0);
    });

    it.each([
      'reader changed',
      'licence refused',
      'busy reader changed',
      'busy licence refused',
      'busy same reader',
      'busy account list changed',
      'other series',
      'busy other series',
      'busy other series first run',
    ])('keeps only an authorised Pine request on Focus reselection (%s)', async (state) => {
      vi.useFakeTimers();
      onTestFinished(() => {
        vi.useRealTimers();
      });
      const { p, feed, identity, account, pending, switchSeries } = await focused((p) => {
        seedScriptAttachments(p, pineAtHead(p));
      });
      const saved = p.scriptRuns();
      await switchSeries();
      const response = new Subject();
      const retry = new Subject();
      const runOnChart = vi.fn().mockReturnValueOnce(response).mockReturnValue(retry);
      Object.assign(p, {
        ...realtimePageState(),
        chartBasis: () => 'standard',
        replayingTrade: () => false,
        bars: p.session.bars,
        serverClock: { now: () => candle(16).time },
        chartScripts: { runOnChart },
        destroyRef: { destroyed: false, onDestroy: () => () => undefined },
      });
      const { engine } = attachScriptEngine(p);
      const run = pineAtHead(p)[0];
      const other = state.includes('other series');
      seedScriptAttachments(p, state.endsWith('first run') ? [] : [run]);
      const reselect = () => {
        p.symbol.set(saved[0].symbol);
        p.resolution.set(saved[0].resolution);
        return p.reload();
      };
      // Return can precede the series effect that normally supersedes
      // the old request, including a first run with no plot yet.
      const reload = other ? null : reselect();
      engine.runScript(run.item, {}, true);
      expect(response.observed).toBe(true);
      if (other) void reselect();
      if (state.startsWith('busy')) {
        response.error(new ScriptingApiError('Script runs are busy.', '-429', null, 200, 1500));
        expect(engine.waitingScripts().size).toBe(1);
      }

      if (state.endsWith('reader changed')) identity.set('org2');
      if (state.endsWith('account list changed')) account.set('7,9');
      if (state.endsWith('licence refused')) {
        pending.at(-1)!.reject(new ScriptingApiError('No venue licence', '-403-entitlement'));
        await reload;
      }
      const authorised =
        other || state === 'busy same reader' || state === 'busy account list changed';
      const keep = authorised && !other;
      p.returnFromFocus();
      TestBed.tick();
      expect(p.session.bars()).toEqual(authorised ? original : []);
      expect(p.scriptRuns()).toEqual(authorised ? saved : []);
      expect.soft(response.observed).toBe(false);
      expect.soft(engine.runsInFlight.size).toBe(keep ? 1 : 0);
      expect.soft(engine.pendingScripts().size).toBe(0);
      expect.soft(engine.waitingScripts().size).toBe(keep ? 1 : 0);
      await vi.advanceTimersByTimeAsync(10_000);
      expect.soft(runOnChart).toHaveBeenCalledTimes(keep ? 2 : 1);
      expect.soft(retry.observed).toBe(keep);
      if (keep)
        expect(runOnChart.mock.calls[1].slice(1, 3)).toEqual([
          saved[0].symbol,
          saved[0].resolution,
        ]);
      expect(feed.getBars).toHaveBeenCalledTimes(3);
      expect(p.scriptRuns()).toEqual(authorised ? saved : []);
      engine.disposeRuns();
    });

    it.each(['queued', 'waiting for a run'])(
      'drops a temporary history extension on Focus Return (%s)',
      async (state) => {
        vi.useFakeTimers();
        onTestFinished(() => {
          vi.useRealTimers();
        });
        const { p, feed, switchSeries } = await focused((p) => {
          seedScriptAttachments(p, pineAtHead(p));
        });
        const saved = p.scriptRuns();
        const runScript = vi.fn();
        const inFlight = new Map();
        Object.assign(p, {
          bars: p.session.bars,
          runScript,
          runsInFlight: inFlight,
          destroyRef: { onDestroy: () => () => undefined },
          replayingTrade: () => false,
        });
        TestBed.runInInjectionContext(() => p['watchScriptHistory']());
        TestBed.tick();
        await switchSeries();
        const run = pineAtHead(p)[0];
        seedScriptAttachments(p, [{ ...run, requestedBars: 1 }]);
        TestBed.tick();
        if (state === 'waiting for a run') {
          inFlight.set(run.item.key, {});
          await vi.advanceTimersByTimeAsync(600);
          inFlight.clear();
        }
        await vi.advanceTimersByTimeAsync(599);
        const reads = feed.getBars.mock.calls.length;
        p.returnFromFocus();
        TestBed.tick();
        await vi.advanceTimersByTimeAsync(5000);
        expect(runScript).not.toHaveBeenCalled();
        expect(feed.getBars).toHaveBeenCalledTimes(reads);
        expect(p.scriptRuns()).toEqual(saved);
        expect(p.scriptRuns()[0].result).toBe(saved[0].result);
        expect(p.session.bars()).toBe(original);
        p.session.bars.set([candle(0), ...original]);
        TestBed.tick();
        await vi.advanceTimersByTimeAsync(600);
        expect(runScript).toHaveBeenCalledExactlyOnceWith(saved[0].item, saved[0].values, true);
      },
    );

    it('holds the latest replay head and history boundary through repeated refreshes and a final 500', async () => {
      const fixture = await focused();
      const { p, pending, feed, switchSeries } = fixture;
      const { replay, fetchIntrabar } = navigation(fixture);
      replay.start(2);
      const refreshed = [candle(-2), candle(0), ...original];
      for (const bars of [refreshed.slice(1), refreshed]) {
        const load = p.reload();
        pending.at(-1)!.resolve({ bars });
        await load;
        await replay.step(1);
      }
      expect(replay.closedHead()?.time).toBe(candle(8).time);
      const cut = replay.cut();
      const end = p.loadOlder();
      pending[3].resolve({ bars: [] });
      await end;
      expect(p.session.historyComplete()).toBe(true);
      const failed = p.reload();
      pending[4].reject({ status: 500 });
      await failed;
      await switchSeries();
      p.returnFromFocus();
      expect(replay.cut()).toEqual(cut);
      expect(p.session.bars()).toBe(refreshed);
      expect(p.session.historyComplete()).toBe(true);
      expect(feed.getBars).toHaveBeenCalledTimes(6);
      expect(fetchIntrabar).not.toHaveBeenCalled();
    });

    it('restores the completed history and replay cut by UTC after both charts prepend bars', async () => {
      const fixture = await focused();
      const { p, pending, feed, switchSeries, lastRequest } = fixture;
      const { replay, fetchIntrabar } = navigation(fixture);
      replay.start(2);
      const cut = replay.cut();
      const page = p.loadOlder();
      pending[1].resolve({ bars: [candle(0), candle(0), candle(2)] });
      await page;
      expect(replay.closedHead()).toBe(original[1]);
      expect(replay.index()).toBe(3);
      const end = p.loadOlder();
      expect(lastRequest()[3]).toBe(start - 1);
      pending[2].resolve({ bars: [] });
      await end;
      expect(p.session.historyComplete()).toBe(true);
      const held = p.session.bars();
      await switchSeries();
      const older = p.loadOlder();
      pending[4].resolve({ bars: [candle(-8, 4), candle(-4, 4)] });
      await older;
      expect(p.session.historyComplete()).toBe(false);
      replay.intrabar.set(true);
      p.returnFromFocus();
      expect(p.session.bars()).toBe(held);
      expect(held[0].time).toBe(start);
      expect(p.session.historyComplete()).toBe(true);
      expect(p.loading()).toBe(false);
      expect(replay.closedHead()).toBe(original[1]);
      expect(replay.cut()).toEqual(cut);
      expect(replay.view()).toEqual([candle(0), ...original.slice(0, 2)]);
      expect(feed.getBars).toHaveBeenCalledTimes(5);
      expect(fetchIntrabar).not.toHaveBeenCalled();
    });

    it('restores the partial replay bar held at departure without a finer read', async () => {
      const fixture = await focused();
      const { p, feed, switchSeries } = fixture;
      const { replay, fetchIntrabar } = navigation(fixture);
      replay.intrabar.set(true);
      const minutes = [0, 1].map((minute) => ({
        ...bars[0],
        time: candle(6).time + minute * 60_000,
        close: 1.5 + minute,
      }));
      fetchIntrabar.mockResolvedValueOnce(minutes);
      replay.start(2);
      await replay.step(1);
      const cut = replay.cut();
      const shown = replay.view();
      expect(cut.basis).toBe('intrabar');
      await switchSeries();
      fetchIntrabar.mockClear();
      p.returnFromFocus();
      expect(replay.cut()).toEqual(cut);
      expect(replay.view()).toEqual(shown);
      expect(replay.closedHead()).toBe(original[1]);
      expect(fetchIntrabar).not.toHaveBeenCalled();
      expect(feed.getBars).toHaveBeenCalledTimes(2);
    });

    it.each(['exit', 'reader change', 'no switch'])(
      'keeps partial bars with their original replay and reader (%s)',
      async (action) => {
        const fixture = await focused();
        const { p, feed, switchSeries, identity } = fixture;
        const { replay, fetchIntrabar } = navigation(fixture);
        replay.intrabar.set(true);
        const first = candle(6).time;
        fetchIntrabar.mockResolvedValueOnce(
          [0, 1].map((minute) => ({
            ...bars[0],
            time: first + minute * 60_000,
          })),
        );
        replay.start(2);
        await replay.step(1);
        expect(replay.cut().basis).toBe('intrabar');
        if (action !== 'no switch') await switchSeries();
        if (action === 'exit') replay.exit();
        if (action === 'reader change') identity.set('org2');
        fetchIntrabar.mockClear();
        p.returnFromFocus();
        expect(replay.active()).toBe(action !== 'exit');
        if (action === 'no switch') expect(replay.cut().basis).toBe('intrabar');
        else expect(replay.lookup(first)).toBeNull();
        if (action === 'reader change') {
          expect(replay.view()).toEqual([]);
          expect(replay.closedHead()).toBeNull();
          expect(p['recoveryScope']()).toBeNull();
        }
        expect(fetchIntrabar).not.toHaveBeenCalled();
        expect(feed.getBars).toHaveBeenCalledTimes(action === 'no switch' ? 1 : 2);
      },
    );

    it('retires a step waiting for temporary minutes before it can advance the returned chart', async () => {
      const fixture = await focused();
      const { p, switchSeries, feed } = fixture;
      const { replay, fetchIntrabar } = navigation(fixture);
      replay.start(2);
      const cut = replay.cut();
      await switchSeries();
      let finish!: (rows: Bar[]) => void;
      fetchIntrabar.mockImplementationOnce(
        () => new Promise<Bar[]>((resolve) => (finish = resolve)),
      );
      replay.intrabar.set(true);
      const step = replay.step(1);
      expect(replay.loadingIntrabar()).toBe(true);
      p.returnFromFocus();
      expect(replay.loadingIntrabar()).toBe(false);
      expect(replay.cut()).toEqual(cut);
      finish([]);
      await step;
      expect(replay.cut()).toEqual(cut);
      expect(replay.closedHead()).toBe(original[1]);
      expect(fetchIntrabar).toHaveBeenCalledOnce();
      expect(feed.getBars).toHaveBeenCalledTimes(2);
    });

    it('allows a fresh step before the cancelled Focus step finishes', async () => {
      const fixture = await focused();
      const { p, switchSeries } = fixture;
      const { replay, fetchIntrabar } = navigation(fixture);
      replay.start(2);
      await switchSeries();
      let finish!: (rows: Bar[]) => void;
      fetchIntrabar.mockImplementationOnce(
        () => new Promise<Bar[]>((resolve) => (finish = resolve)),
      );
      replay.intrabar.set(true);
      const old = replay.step(1);
      p.returnFromFocus();
      replay.intrabar.set(false);
      await replay.step(1);
      expect(replay.closedHead()).toBe(original[2]);
      finish([]);
      await old;
      expect(replay.closedHead()).toBe(original[2]);
      expect(fetchIntrabar).toHaveBeenCalledOnce();
    });

    it('keeps a new minute request registered when the retired request has the same opening', async () => {
      const fixture = await focused();
      const { p, switchSeries } = fixture;
      const { replay, fetchIntrabar } = navigation(fixture);
      replay.start(2);
      await switchSeries();
      const jobs: ((rows: Bar[]) => void)[] = [];
      fetchIntrabar.mockImplementation(() => new Promise<Bar[]>((resolve) => jobs.push(resolve)));
      const time = candle(4).time;
      const old = replay.ensureIntrabar(temporary.findIndex((bar) => bar.time === time));
      p.returnFromFocus();
      const fresh = replay.ensureIntrabar(1);
      jobs[0]([candle(4)]);
      await old;
      expect(replay.lookup(time)).toBeNull();
      const same = replay.ensureIntrabar(1);
      expect(fetchIntrabar).toHaveBeenCalledTimes(2);
      expect(replay.loadingIntrabar()).toBe(true);
      jobs[1]([]);
      await Promise.all([fresh, same]);
      expect(replay.lookup(time)).toEqual([]);
      expect(replay.loadingIntrabar()).toBe(false);
    });

    it('stops the temporary play timer before it can read minutes after Return', async () => {
      const fixture = await focused();
      const { p, switchSeries } = fixture;
      const { replay, fetchIntrabar } = navigation(fixture);
      replay.start(2);
      const cut = replay.cut();
      await switchSeries();
      replay.intrabar.set(true);
      vi.useFakeTimers();
      try {
        replay.play();
        expect(replay.playing()).toBe(true);
        p.returnFromFocus();
        await vi.advanceTimersByTimeAsync(1000);
        expect(fetchIntrabar).not.toHaveBeenCalled();
        expect(replay.playing()).toBe(false);
        expect(replay.cut()).toEqual(cut);
      } finally {
        replay.pause();
        vi.useRealTimers();
      }
    });

    it.each(['go to date', 'start replay', 'reanchor replay'])(
      'abandons %s and its follow-up reads when Return cancels the temporary page',
      async (action) => {
        const fixture = await focused();
        const { p, feed, pending, host, switchSeries } = fixture;
        const { nav, replay, warning } = navigation(fixture);
        await switchSeries();
        const before = candle(-24).time;
        if (action === 'reanchor replay') replay.start(2);
        const job =
          action === 'go to date'
            ? nav.goToDate('2026-09-17')
            : action === 'start replay'
              ? nav.startReplayAtMs(before)
              : nav.reanchorReplay(before);
        expect(p.loading()).toBe(true);
        p.returnFromFocus();
        const head = p.replayHead();
        feed.getBars.mockResolvedValue({ bars: [] });
        pending[2].resolve({ bars: [candle(-24)] });
        await job;
        expect(feed.getBars).toHaveBeenCalledTimes(3);
        expect(p.session.bars()).toBe(original);
        expect(p.session.historyComplete()).toBe(false);
        expect(p.replayHead()).toBe(head);
        expect(replay.active()).toBe(action === 'reanchor replay');
        expect(host.setVisibleRange).not.toHaveBeenCalled();
        expect(warning).not.toHaveBeenCalled();
        expect(p.loading()).toBe(false);
      },
    );

    it('ignores a pending replay start after the same selection and reader come back', async () => {
      const fixture = await focused();
      const { p, feed, pending, host, switchSeries } = fixture;
      const { nav, replay, warning } = navigation(fixture);
      const job = nav.startReplayAtMs(start);
      await switchSeries();
      p.returnFromFocus();
      pending[1].resolve({ bars: [candle(0)] });
      await job;
      expect(replay.active()).toBe(false);
      expect(host.setVisibleRange).not.toHaveBeenCalled();
      expect(warning).not.toHaveBeenCalled();
      expect(feed.getBars).toHaveBeenCalledTimes(3);
    });

    it('abandons a date on reader loss even before the next load', async () => {
      const fixture = await focused();
      const { pending, identity, host } = fixture;
      const { nav, warning } = navigation(fixture);
      const job = nav.goToDate('2026-09-17');
      identity.set('org2');
      pending[1].resolve({ bars: [candle(-24)] });
      await job;
      expect(host.setVisibleRange).not.toHaveBeenCalled();
      expect(warning).not.toHaveBeenCalled();
    });

    it('continues to the requested replay bar over two pages on the same chart', async () => {
      const fixture = await focused();
      const { feed, pending, host } = fixture;
      const { nav, replay, warning } = navigation(fixture);
      const job = nav.startReplayAtMs(candle(-2).time);
      pending[1].resolve({ bars: [candle(0)] });
      await vi.waitFor(() => expect(pending).toHaveLength(3));
      pending[2].resolve({ bars: [candle(-2)] });
      await job;
      expect(feed.getBars).toHaveBeenCalledTimes(3);
      expect(replay.closedHead()).toEqual(candle(-2));
      expect(host.setVisibleRange).toHaveBeenCalledOnce();
      expect(warning).not.toHaveBeenCalled();
    });

    it.each(['same', 'different'])(
      'releases the host on Return during a temporary history page (%s reader)',
      async (reader) => {
        const { p, feed, pending, host, identity, switchSeries, lastRequest } = await focused();
        await switchSeries();
        const old = p.loadOlder();
        const [, , , , , signal, current] = lastRequest();
        expect(current()).toBe(true);
        expect(p.loading()).toBe(true);
        if (reader === 'different') identity.set('org2');
        p.returnFromFocus();
        expect(signal.aborted).toBe(true);
        expect(current()).toBe(false);
        expect(p.loading()).toBe(false);
        expect(host.historyLoaded).toHaveBeenCalledOnce();
        expect(feed.getBars).toHaveBeenCalledTimes(3);
        pending[2].resolve({ bars: [candle(-8)] });
        await old;
        expect(host.historyLoaded).toHaveBeenCalledOnce();
        expect(p.session.dataKey()).toBe('EURUSD|120');
        expect(p.session.historyComplete()).toBe(false);
        if (reader === 'different') {
          expect(p.session.bars()).toEqual([]);
          expect(p['recoveryScope']()).toBeNull();
          expect(p.error()).toContain('Candle access changed');
          await p.loadOlder();
          expect(feed.getBars).toHaveBeenCalledTimes(3);
        } else {
          expect(p.session.bars()).toBe(original);
          const next = p.loadOlder();
          expect(lastRequest().slice(0, 4)).toEqual(['EURUSD', '120', 0, original[0].time - 1]);
          pending[3].resolve({ bars: [candle(0)] });
          await next;
          expect(p.session.bars()).toEqual([candle(0), ...original]);
          expect(host.historyLoaded).toHaveBeenCalledTimes(2);
        }
      },
    );

    it('retires a pending original page even when it answers during the next scroll after Return', async () => {
      const { p, feed, pending, host, switchSeries, lastRequest } = await focused();
      const old = p.loadOlder();
      const [, , , , , signal, current] = lastRequest();
      await switchSeries();
      expect(signal.aborted).toBe(true);
      p.returnFromFocus();
      expect(feed.getBars).toHaveBeenCalledTimes(3);
      expect(current()).toBe(false);
      expect(p.session.bars()).toBe(original);
      expect(p.loading()).toBe(false);
      host.historyLoaded.mockClear();
      const next = p.loadOlder();
      expect(lastRequest()[3]).toBe(original[0].time - 1);
      pending[1].resolve({ bars: [] });
      await old;
      expect(p.session.historyComplete()).toBe(false);
      expect(p.loading()).toBe(true);
      expect(host.historyLoaded).not.toHaveBeenCalled();
      pending[3].resolve({ bars: [candle(0)] });
      await next;
      expect(host.historyLoaded).toHaveBeenCalledOnce();
      expect(p.loading()).toBe(false);
      expect(p.session.bars()).toEqual([candle(0), ...original]);
    });
  });

  describe('C39 main session opening on Return', () => {
    async function away(resolution: '120' | '240' = '240', delayedMinutes = 0, open = false) {
      const fixture = controlled();
      const { p, feed, pending } = fixture;
      const start = Date.UTC(2026, 8, 18, 8);
      const width = Number(resolution) * 60_000;
      p.resolution.set(resolution);
      const opening = { ...bars[0], time: start, closeTime: start + width, forming: true };
      const held = open
        ? [opening]
        : [{ ...opening, time: start - width, closeTime: start, forming: false }];
      let finish!: (rows: SessionBar[]) => void;
      const obsolete = new Promise<SessionBar[]>((resolve) => (finish = resolve));
      const tail = vi
        .fn<ChartSessionFeed['sessionTail']>()
        .mockReturnValueOnce(obsolete)
        .mockResolvedValue([opening]);
      Object.assign(feed, { sessionTail: tail });
      const clock = { now: start + 500 + delayedMinutes * 60_000 };
      const quote = signal<{ bid: number; ask: number; at: number } | null>(null);
      const delay = signal<number | null>(null);
      Object.assign(p, {
        serverClock: { now: () => clock.now, skewMs: () => 0 },
        liveAt: signal(null),
        liveSourceId: signal(null),
        liveQuote: quote,
        quoteDelay: delay,
      });
      Object.assign(p.session['deps'].recovery!, {
        delayMinutes: () => delay() ?? 0,
        feedNow: (minutes = delay() ?? 0) => clock.now - minutes * 60_000,
      });
      prepareFocus(p);
      const first = p.reload();
      pending[0].resolve({ bars: held });
      await first;
      const original = p.symbol();
      p['applyTick']({ symbol: original, bid: 3.125, timeUtc: start + 200, delayedMinutes });
      expect(quote()?.bid).toBe(3.125);
      expect(delay()).toBe(delayedMinutes);
      const read = p.session.syncFormingBars();
      p.enterFocus();
      p.symbol.set('USDJPY');
      // The page's symbol effects clear quote state before the next load.
      quote.set(null);
      delay.set(null);
      p['latestPrint'] = undefined;
      const other = p.reload();
      pending[1].resolve({ bars: [{ ...opening, high: 100, close: 100 }] });
      await other;
      expect(tail.mock.calls[0][3]?.aborted).toBe(true);
      const back = async () => {
        p.returnFromFocus();
        expect(p.symbol()).toBe(original);
        expect(p.loading()).toBe(false);
        finish([{ ...opening, high: 42, close: 42 }]);
        await read;
        expect(feed.getBars).toHaveBeenCalledTimes(2);
        expect(feed.learnSession).not.toHaveBeenCalled();
        expect(tail).toHaveBeenCalledOnce();
      };
      return { ...fixture, back, held, tail, opening, clock, quote, delay };
    }

    describe.each(['120', '240'] as const)('refresh on the %s session', (resolution) => {
      it.each(['before', 'inside'])(
        'returns to the original candles without reading again after a 500 %s Focus',
        async (when) => {
          const { p, feed, pending } = controlled();
          prepareFocus(p);
          p.resolution.set(resolution);
          const series = { symbol: p.symbol(), resolution };
          const start = Date.UTC(2026, 8, 18, 8);
          const opening = {
            ...bars[0],
            time: start,
            closeTime: start + Number(resolution) * 60_000,
            forming: true,
          };
          const original = [opening];
          const tail = vi.fn<ChartSessionFeed['sessionTail']>().mockResolvedValue(original);
          Object.assign(feed, { sessionTail: tail });
          const first = p.reload();
          pending[0].resolve({ bars: original });
          await first;
          p.session.historyStart.set(p.session.dataKey());
          if (when === 'inside') p.enterFocus();
          const refresh = p.reload();
          // A buffered print belongs to this failed request, never to
          // the previously accepted series saved at Focus entry.
          p.session.applyPrice(7, start + 500);
          pending[1].reject({ status: 500 });
          await refresh;
          expect(p.error()).toMatch(/could not load candles/i);
          expect(p.loading()).toBe(false);
          expect(p.session.bars()).toBe(original);
          if (when === 'before') p.enterFocus();
          expect(p.focusSession.active()).toBe(true);

          p.symbol.set('USDJPY');
          p.resolution.set(resolution === '120' ? '240' : '120');
          const other = p.reload();
          pending[2].resolve({ bars: [{ ...opening, close: 100, high: 100 }] });
          await other;
          expect(p.session.barsFor()?.symbol).toBe('USDJPY');
          expect(p.session.bars().at(-1)?.close).toBe(100);

          p.returnFromFocus();
          expect(p.symbol()).toBe(series.symbol);
          expect(p.resolution()).toBe(series.resolution);
          expect(p.session.barsFor()).toEqual(series);
          expect(p.session.requested).toEqual(series);
          expect(p.session.bars()).toBe(original);
          expect(p.session.historyComplete()).toBe(true);
          expect(p.loading()).toBe(false);
          expect(p.error()).toBeNull();
          expect(p['recoveryScope']()).toBe(p['candleScope']());
          expect(feed.getBars).toHaveBeenCalledTimes(3);
          expect(feed.learnSession).not.toHaveBeenCalled();
          expect(tail).not.toHaveBeenCalled();

          await p.session.syncFormingBars();
          expect(tail).toHaveBeenCalledOnce();
          expect(tail.mock.calls[0].slice(0, 2)).toEqual([series.symbol, resolution]);
          expect(p.session.bars().at(-1)).toMatchObject({
            high: opening.high,
            close: opening.close,
          });
          p.session.applyPrice(2.25, start + 600);
          expect(p.session.bars().at(-1)?.close).toBe(2.25);
        },
      );

      it('clears foreign candles and asks for a reload if the return point was discarded', async () => {
        const { p, back, tail } = await away(resolution);
        p.session.discardFocus();
        await back();
        expect(p.session.barsFor()).toEqual({ symbol: 'EURUSD', resolution });
        expect(p.session.bars()).toEqual([]);
        expect(p.error()).toMatch(/reload/i);
        expect(p['exportReader']()).toBe('');
        expect(p['recoveryScope']()).toBeNull();
        await p.session.syncFormingBars(true);
        expect(tail).toHaveBeenCalledOnce();
      });
    });

    describe.each(['symbol', 'interval'])('reselecting the original %s before Return', (change) => {
      it.each(['failed', 'pending', 'denied', 'complete'])(
        'checks the displayed series when the second load is %s',
        async (outcome) => {
          const { p, feed, pending } = controlled();
          prepareFocus(p);
          const resumeBook = vi.fn();
          Object.assign(p, { tradeLayers: { holdForFocus: () => resumeBook } });
          const tail = vi.fn<ChartSessionFeed['sessionTail']>().mockResolvedValue([]);
          Object.assign(feed, { sessionTail: tail });
          const series = { symbol: p.symbol(), resolution: p.resolution() };
          const first = p.reload();
          pending[0].resolve({ bars });
          await first;
          p.enterFocus();
          if (change === 'symbol') p.symbol.set('USDJPY');
          else p.resolution.set('120');
          const other = p.reload();
          pending[1].resolve({ bars: [{ ...bars[0], close: 100, high: 100 }] });
          await other;
          expect(p.session.bars().at(-1)?.close).toBe(100);

          p.symbol.set(series.symbol);
          p.resolution.set(series.resolution);
          const again = p.reload();
          const fresh = [{ ...bars[0], close: 4, high: 4 }];
          if (outcome === 'complete') pending[2].resolve({ bars: fresh });
          if (outcome === 'failed') pending[2].reject({ status: 500 });
          if (outcome === 'denied') pending[2].reject({ status: 403 });
          if (outcome !== 'pending') await again;
          p.returnFromFocus();
          expect(p.session.barsFor()).toEqual(series);
          expect(p.loading()).toBe(false);
          if (outcome === 'pending') {
            expect(p.session.bars()).toBe(bars);
            // Simulate a transport ignoring the abort with a matching key.
            pending[2].resolve({ bars: fresh });
            await again;
          }
          expect(feed.getBars).toHaveBeenCalledTimes(3);
          expect(feed.learnSession).not.toHaveBeenCalled();
          expect(tail).not.toHaveBeenCalled();
          expect(resumeBook).not.toHaveBeenCalled();
          expect(p['abortAllRuns']).not.toHaveBeenCalled();
          if (outcome === 'denied') {
            expect(p.session.bars()).toEqual([]);
            expect(p.error()).toMatch(/reload/i);
            expect(p['recoveryScope']()).toBeNull();
          } else {
            expect(p.session.bars()).toBe(outcome === 'complete' ? fresh : bars);
            expect(p.error()).toBeNull();
            expect(p['recoveryScope']()).toBe(p['candleScope']());
          }
        },
      );
    });

    describe.each(['120', '240'] as const)('delayed %s session', (resolution) => {
      it.each([false, true])(
        'keeps the price on the feed clock across Return (already open = %s)',
        async (open) => {
          const { p, tail, back, clock, opening, quote, delay } = await away(resolution, 15, open);
          await back();
          expect(quote()).toBeNull();
          expect(delay()).toBeNull();
          if (open) expect(p.session.bars().at(-1)?.close).toBe(3.125);
          await p.session.syncFormingBars();
          expect(p.session.bars().at(-1)).toMatchObject({
            time: opening.time,
            high: 3.125,
            close: 3.125,
          });
          await p.session.syncFormingBars(true);
          expect(p.session.bars().at(-1)?.close).toBe(3.125);
          expect(tail).toHaveBeenCalledTimes(3);
          expect(quote()).toBeNull();
          expect(delay()).toBeNull();
          // The next undelayed print owns its own clock. A stale saved
          // offset would give it another 15 minutes of priority.
          p['applyTick']({ symbol: p.symbol(), bid: 3.25, timeUtc: clock.now });
          expect(p.session.bars().at(-1)?.close).toBe(3.25);
          clock.now += 60_001;
          await p.session.syncFormingBars();
          expect(p.session.bars().at(-1)).toMatchObject({
            time: opening.time,
            high: 3.25,
            close: opening.close,
          });
        },
      );

      it('ignores an older delivery with a different delay while the opening is still pending', async () => {
        const { p, back, clock, opening, quote, tail } = await away(resolution, 15);
        await back();
        p['applyTick']({
          symbol: p.symbol(),
          bid: 8,
          timeUtc: opening.time + 100,
          delayedMinutes: 5,
        });
        await p.session.syncFormingBars();
        expect(tail).toHaveBeenCalledTimes(2);
        expect(quote()?.bid).toBe(8);
        expect(p.session.bars().at(-1)).toMatchObject({
          time: opening.time,
          high: 3.125,
          close: 3.125,
        });
        clock.now += 1_000;
        await p.session.syncFormingBars();
        expect(p.session.bars().at(-1)?.close).toBe(3.125);
      });

      it('expires the pending price by elapsed feed time while away', async () => {
        const { p, back, clock, opening, quote } = await away(resolution, 15);
        clock.now += 60_001;
        await back();
        await p.session.syncFormingBars();
        expect(p.session.bars().at(-1)).toMatchObject({
          time: opening.time,
          high: opening.high,
          close: opening.close,
        });
        expect(quote()).toBeNull();
      });
    });

    it.each(['reader', 'reader round trip', 'permission', 're-granted', 'refusal'])(
      'does not restore a different or revoked reader’s candles after %s',
      async (change) => {
        const { p, identity, refusal, back, tail, feed, pending, opening } = await away();
        if (change === 'reader') identity.set('org2');
        if (change === 'reader round trip') {
          for (const id of ['org2', 'org1']) {
            identity.set(id);
            p['followCandleScope']();
          }
        }
        if (change === 'permission') p['displayAuth'].hasPermission = () => false;
        if (change === 're-granted') p['revokeCandleAccess']();
        if (change === 'refusal') p['revokeCandleAccess']('No venue licence');
        await back();
        expect(p['exportReader']()).toBe('');
        expect(p['recoveryScope']()).toBeNull();
        expect(p.session.bars()).toEqual([]);
        expect(refusal()).toBe(change === 'refusal' ? 'No venue licence' : null);
        if (change === 'refusal') expect(p.error()).toBe('No venue licence');
        else expect(p.error()).toMatch(/reload/i);
        await p.session.syncFormingBars(true);
        expect(tail).toHaveBeenCalledOnce();
        p['displayAuth'].hasPermission = () => true;
        const retry = p.reload();
        expect(feed.getBars).toHaveBeenCalledTimes(3);
        pending[2].resolve({ bars: [opening] });
        await retry;
        expect(p['exportReader']()).toBe(identity());
        expect(p['recoveryScope']()).toBe(p['candleScope']());
        expect(p.session.bars()).toEqual([opening]);
      },
    );

    it('keeps the market opening through an account-only change without reading on Return', async () => {
      const { p, account, back, held, tail } = await away();
      account.set('7,8');
      expect(p['followCandleScope']()).toBe(false);
      await back();
      expect(p.session.bars()).toBe(held);
      expect(p['recoveryScope']()).toBe(p['candleScope']());
      await p.session.syncFormingBars();
      expect(p.session.bars().at(-1)).toMatchObject({ high: 3.125, low: 1, close: 3.125 });
      expect(tail).toHaveBeenCalledTimes(2);
    });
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

    it('keeps the reselected symbol’s hours lookup but drops its pending candles on Return', async () => {
      const { p, feed, pending, chartBars, answer } = await opened();
      prepareFocus(p);
      p.enterFocus();
      p.symbol.set('USDJPY');
      p.resolution.set('240');
      const other = p.reload();
      pending[1].resolve({ bars: [{ ...bars[0], close: 100, high: 100 }] });
      await other;

      p.symbol.set('EURUSD');
      p.resolution.set('60');
      const again = p.reload();
      expect(chartBars).toHaveBeenCalledTimes(2);
      p.returnFromFocus();
      expect(p.session.bars()).toBe(bars);
      expect(p.session.barsFor()).toEqual({ symbol: 'EURUSD', resolution: '60' });
      expect(await answer(1)).toBe('America/New_York');
      pending[2].reject({ status: 500 });
      await again;
      expect(p.error()).toBeNull();
      expect(p.session.bars()).toBe(bars);
      expect(feed.getBars).toHaveBeenCalledTimes(3);
      expect(chartBars).toHaveBeenCalledTimes(2);
    });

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
      const resumeSplit = prepareFocus(p);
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
