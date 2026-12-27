import type { Page } from '@playwright/test';
import { signIn } from './console-session';
import {
  DENSE_CANDLES,
  DENSE_EVENTS,
  DENSE_EXTERNAL,
  DENSE_LAYOUT,
  DENSE_NOW,
  DENSE_ORDER,
  DENSE_PAPER,
  DENSE_POSITION,
  DENSE_SYMBOL,
} from '../../src/app/features/chart-analysis/overlays/__fixtures__/eurusd-h1-dense';
import type { ChartWorkspaceState } from '../../src/app/features/chart-analysis/workspace/workspace-state';

// Independent synthetic M15 input for the rotating feed and linked gap fixture. Four quarters
// reconstruct each recorded hour, retaining the full paper trade window.
const quarters = DENSE_CANDLES.slice(-128).flatMap((bar, i) =>
  [0, 1, 2, 3].map((part) => ({
    ...bar,
    id: 4 * i + part + 1,
    timeframe: 'M15',
    timestamp: new Date(Date.parse(bar.timestamp) + part * 900000).toISOString(),
    high: part === 3 ? bar.high : bar.open,
    low: part === 3 ? bar.low : bar.open,
    close: part === 3 ? bar.close : bar.open,
    volume: part === 3 ? bar.volume : 0,
  })),
);
const scriptBars = (candles: typeof DENSE_CANDLES) =>
  candles.map((c) => ({
    t: Date.parse(c.timestamp),
    o: c.open,
    h: c.high,
    l: c.low,
    c: c.close,
    v: c.volume,
  }));
const hourlyBars = scriptBars(DENSE_CANDLES);
const quarterBars = scriptBars(quarters);

/** Fixed mock outputs on the fixture clock. No engine run or Pine evaluation is required. */
export function denseRun(boxes: boolean, timeframe = '60') {
  const bars = timeframe === '15' ? quarterBars : hourlyBars;
  const x = (index: number) => ({ barIndex: index, time: bars[index].t, value: index });
  const title = boxes ? 'Risk boxes' : 'H1 levels';
  const common = {
    id: 1,
    xloc: 'bar_index',
    forceOverlay: false,
    createdBar: 360,
    fontFamily: 'default',
    bold: false,
    italic: false,
    textColor: '#FFFFFFFF',
  };
  return {
    compile: {
      success: true,
      diagnostics: [],
      inputs: [],
      declaration: {
        kind: 'indicator',
        title,
        overlay: true,
        behindChart: true,
        languageVersion: 6,
      },
    },
    bars,
    outputs: {
      schemaVersion: 1,
      bars: { firstIndex: 0, times: bars.map((b) => b.t), timeframe },
      plots: boxes
        ? []
        : [
            {
              id: 0,
              title: 'High',
              plotNumber: 0,
              style: 'line',
              lineStyle: 'solid',
              lineWidth: 1,
              color: '#2962FFFF',
              values: bars.map((b) => b.h),
              offset: 0,
              display: ['all'],
              editable: true,
            },
          ],
      boxes: boxes
        ? [
            {
              ...common,
              left: x(360),
              right: x(371),
              top: 1.151,
              bottom: 1.149,
              extend: 'none',
              borderColor: '#7E57C2FF',
              borderWidth: 1,
              borderStyle: 'solid',
              bgColor: '#7E57C22A',
              text: '',
              textSizePoints: 10,
              textHAlign: 'center',
              textVAlign: 'center',
              textWrap: 'none',
            },
          ]
        : [],
      labels: boxes
        ? [
            {
              ...common,
              x: x(360),
              y: 1.151,
              yloc: 'price',
              style: 'label_down',
              text: 'Plan A',
              color: '#7E57C2FF',
              sizePoints: 10,
              textAlign: 'center',
            },
          ]
        : [],
      markers: [],
      candles: [],
      backgrounds: [],
      barColors: [],
      hlines: [],
      fills: [],
      lines: [],
      polylines: [],
      linefills: [],
      tables: [],
      alerts: [],
      alertConditions: [],
      logs: [],
    },
  };
}

/** Separate strategy run for the real Pine arrow → inspector → Tester journey. */
function testerRun() {
  const run = denseRun(false);
  run.compile.declaration.kind = 'strategy';
  return {
    ...run,
    report: {
      meta: { symbol: DENSE_SYMBOL, accountCurrency: 'USD' },
      trades: [
        {
          number: 7,
          direction: 'long',
          isOpen: false,
          qty: 1000,
          profit: 12,
          entryId: 'Fixture',
          entrySignal: 'Fixture',
          entryBarIndex: 346,
          entryTime: hourlyBars[346].t + 123,
          entryPrice: hourlyBars[346].o,
          exitId: 'Exit',
          exitSignal: 'Exit',
          exitBarIndex: 352,
          exitTime: hourlyBars[352].t + 456,
          exitPrice: hourlyBars[352].c,
        },
      ],
    },
  };
}

interface DenseOptions {
  strategySearch?: 'current' | 'legacy';
  filteredHistory?: boolean;
  orderedScripts?: boolean;
  syntheticFeed?: boolean;
  missingQuarter?: number;
  /** A linked fixture can synchronise its viewport on load with either flag. */
  acknowledgeLayout?: boolean;
  emptyControl?: boolean;
  tester?: boolean;
  enabled?: boolean;
  state?: ChartWorkspaceState;
  stale?: boolean;
  switchSymbols?: boolean;
}

export async function chartDenseEngine(page: Page, baseURL: string, options: DenseOptions = {}) {
  const local = new URL(baseURL);
  if (!['localhost', '127.0.0.1'].includes(local.hostname) || local.port === '8080')
    throw new Error('A local test server is required');
  const requests: string[] = [];
  const paperQueries: string[][] = [];
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  // Chromium inherits the laptop's online status. Keep the offline warning
  // visible on both builds so a network change cannot resize the price pane.
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
  });
  const started = Date.now();
  // Run wall-clock timers inside the last H1 bar for the sustained test.
  const epoch = DENSE_NOW - 35 * 60000;
  if (options.syntheticFeed) await page.clock.install({ time: new Date(epoch) });
  else await page.clock.setFixedTime(new Date(DENSE_NOW));
  let publish: ((body: string) => void) | undefined;
  // Only local static GETs can leave Chromium. Install before signIn, whose routes
  // handle the entire mocked engine origin, including the session and sockets.
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (
      url.origin !== local.origin ||
      route.request().method() !== 'GET' ||
      /^\/(api|bff|scim|health)(\/|$)/.test(url.pathname)
    )
      return route.abort();
    return route.continue();
  });
  const denied: string[] = [];
  await signIn(page, denied);
  if (options.enabled || options.syntheticFeed) {
    // Finish the local SignalR handshake so its retry loop doesn't mask a
    // display-triggered POST. The socket has no upstream connection.
    const hub = options.emptyControl
      ? 'ws://' + local.host + '/chart-empty/hub'
      : /^ws:\/\/localhost:5081\/api\/hubs\/trading/;
    await page.routeWebSocket(hub, (ws) => {
      ws.onMessage((message) => {
        if (String(message).includes('"protocol"')) {
          ws.send('{}\x1e');
          if (options.syntheticFeed) publish = (body) => ws.send(body);
        } else if (options.syntheticFeed) {
          for (const frame of String(message).split('\x1e').filter(Boolean)) {
            const { invocationId } = JSON.parse(frame);
            if (invocationId) ws.send(JSON.stringify({ type: 3, invocationId }) + '\x1e');
          }
        }
      });
    });
  }
  const candidates = DENSE_PAPER.slice(0, 6).map((row) => ({
    id: row.strategyId,
    name: row.strategyName,
    symbol: row.symbol,
  }));
  await page.route('**/config.json', (route) =>
    route.fulfill({
      json: {
        apiBaseUrl: 'http://localhost:5081',
        featureFlags: { bffAuth: true, 'chart-readability': { enabled: options.enabled ?? false } },
      },
    }),
  );
  let layout = {
    id: 81,
    name: 'EURUSD dense',
    version: 11,
    isActive: true,
    state: options.state ?? DENSE_LAYOUT,
  };
  let rotating = false;
  const account = {
    id: 71,
    accountName: 'Fixture account',
    accountId: '71',
    currency: 'USD',
    accountType: 'Demo',
    brokerServer: 'Mock',
    balance: 10000,
    equity: 10003.3,
    isActive: true,
    isPaper: false,
    lastSyncedAt: new Date(DENSE_NOW).toISOString(),
    externalExposure: options.stale
      ? { ...DENSE_EXTERNAL, asOfMs: DENSE_NOW - 74_000, isStale: true }
      : DENSE_EXTERNAL,
  };
  await page.route('http://localhost:5081/**', (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname.replace(/^\/api\/v1\/lascodia-trading-engine\//, '');
    const key = req.method() + ' ' + path;
    requests.push(key);
    const ok = (data: unknown) =>
      route.fulfill({ json: { status: true, responseCode: '00', data } });
    const list = (data: unknown[], total = data.length) =>
      ok({
        data,
        pager: {
          totalItemCount: total,
          filter: {},
          currentPage: 1,
          itemCountPerPage: 500,
          pageNo: 1,
          pageSize: 500,
        },
        totalRecords: total,
        currentPage: 1,
        totalPages: 1,
        itemCountPerPage: 500,
      });
    if ((options.enabled || options.syntheticFeed) && key === 'POST /bff/ws-ticket')
      return route.fulfill({ json: { ticket: 'dense-fixture' } });
    // A 30-minute feed exercises background polls the fixed-clock visual
    // fixture never needs. Give them real fixture replies. Repeated 404s
    // otherwise populate Chromium's console throughout the heap observation.
    if (options.syntheticFeed) {
      // Restoring a different interval also restores saved drawings.
      if (rotating && key === 'POST chart-drawings/list') return ok([]);
      // Complete the restored viewport save so a failed request does not leave
      // the workspace dirty. The browser guard still records every request.
      if ((!options.enabled || options.acknowledgeLayout) && key === 'PUT chart/layouts/' + layout.id) {
        const body = req.postDataJSON();
        if (body.expectedVersion !== layout.version || !body.state)
          return route.fulfill({ status: 409 });
        layout = { ...layout, state: body.state, version: layout.version + 1 };
        return ok(layout);
      }
      switch (key) {
        case 'GET instruments/EURUSD/session-state':
          return ok({
            open: true,
            sessionKind: 'Regular',
            nextOpen: null,
            nextClose: null,
            tradingDay: new Date(epoch).toISOString().slice(0, 10),
            calendarCode: 'fx-24x5',
          });
        case 'GET order/oco':
        case 'GET market-data/watchlist-quotes':
        case 'GET chart-watchlist':
        case 'GET chart-alert':
        case 'GET news-intel/articles':
          return ok([]);
        case 'GET news-intel/focus':
          return ok({
            context: null,
            includedInPrompt: false,
            omissionReason: 'No news in the fixture',
            baseCurrency: 'EUR',
            quoteCurrency: 'USD',
          });
        case 'GET market-data/analysis-monitors/chart':
          return ok({
            symbol: DENSE_SYMBOL,
            monitors: [],
            events: [],
            monitorsTruncated: false,
            eventsTruncated: false,
          });
        case 'GET economic-event/news-blackout':
          return ok({ active: false, minutesBefore: 0, minutesAfter: 0 });
        case 'GET health/status':
          return ok({
            isRunning: true,
            activeStrategies: 6,
            openPositions: 1,
            pendingOrders: 1,
            paperMode: null,
            checkedAt: new Date(epoch + Date.now() - started).toISOString(),
          });
        case 'GET admin/notifications/feed':
          return ok({ items: [], unreadCount: 0, lastReadAtUtc: null, activeMutes: [] });
        case 'GET admin/kill-switch/global':
        case 'GET paper-trading/status':
          return ok(false);
      }
    }
    if (/^GET strategy\/\d+$/.test(key)) {
      const row = candidates.find((c) => c.id === Number(path.split('/')[1]));
      return row ? ok(row) : route.fulfill({ json: { status: false, responseCode: '-14' } });
    }
    switch (key) {
      case 'POST strategy/list': {
        const { symbol, search } = req.postDataJSON().filter;
        const scoped = candidates.filter((c) => c.symbol === symbol);
        if (!options.strategySearch) return list(scoped.filter((c) => c.name?.includes(search)));
        // The seventh strategy is beyond the initial page and has no loaded fills.
        if (!search) return list(scoped, scoped.length + 1);
        const all = [...scoped, { id: 8001, name: 'ORBIT', symbol: 'EURUSD' }];
        return list(
          all.filter(
            (c) =>
              c.symbol === symbol &&
              (options.strategySearch === 'legacy'
                ? c.name?.includes(search)
                : c.name?.toUpperCase().includes(search.toUpperCase()) ||
                  String(c.id).includes(search)),
          ),
        );
      }
      case 'POST currency-pair/list':
        if (!options.switchSymbols) return route.fallback();
        return list(
          ['EURUSD', 'GBPUSD'].map((symbol, i) => ({
            id: i + 1,
            symbol,
            baseCurrency: symbol.slice(0, 3),
            quoteCurrency: 'USD',
            isActive: true,
          })),
        );
      case 'GET chart/layouts/81':
      case 'GET chart/layouts/active':
        return ok(layout);
      case 'GET chart/layouts':
        return ok([{ ...layout, state: undefined }]);
      case 'GET chart/preferences':
      case 'GET scripting/indicators':
        return ok([]);
      case 'GET ea/instances':
        return ok([{ id: 91, tradingAccountId: account.id, status: 'Active' }]);
      case 'POST trading-account/list':
        return list([account]);
      case 'GET trading-account/71':
        return ok(account);
      case 'POST position/list':
        return list(req.postDataJSON().filter?.status === 'Open' ? [DENSE_POSITION] : []);
      case 'POST order/list':
        return list(req.postDataJSON().filter?.status === 'Pending' ? [DENSE_ORDER] : []);
      case 'GET paper-trading/executions/chart': {
        const params = new URL(req.url()).searchParams;
        const ids = params.getAll('strategyIds');
        paperQueries.push(ids);
        if (params.get('symbol') !== DENSE_SYMBOL) return ok([]);
        if (!ids.length || !options.filteredHistory) return ok(DENSE_PAPER);
        // The filtered result can include a fill older than the unfiltered page.
        const older = { ...DENSE_PAPER[0], id: 6000, entryAt: DENSE_PAPER[14].entryAt };
        return ok([...DENSE_PAPER, older].filter((row) => ids.includes(String(row.strategyId))));
      }
      case 'POST economic-event/list':
        return list(DENSE_EVENTS);
      case 'POST market-data/candle/list': {
        const { filter, itemCountPerPage } = req.postDataJSON();
        if (filter.symbol !== DENSE_SYMBOL) return list([]);
        const data = filter.timeframe === 'M15' && options.missingQuarter !== undefined
          ? quarters.filter(c => Date.parse(c.timestamp) !== options.missingQuarter)
          : rotating && filter.timeframe === 'M15' ? quarters : DENSE_CANDLES;
        return list(
          data
            .filter((c) => !filter.to || c.timestamp <= filter.to)
            .reverse()
            .slice(0, itemCountPerPage),
        );
      }
      case 'POST scripting/chart-bars':
        return ok({
          symbol: DENSE_SYMBOL,
          timeframe: req.postDataJSON().timeframe,
          session: '1700-1700:23456',
          timeZone: 'America/New_York',
          assetClass: 'Fx',
          calendarCode: 'fx-24x5',
          source: { id: 'mock', kind: 'mt5', label: 'Fixture MT5' },
          volumeKind: 'tick',
          firstBarMs: hourlyBars[0].t,
          bars: [],
        });
      case 'POST scripting/run': {
        if (options.tester) return ok(testerRun());
        const boxes = req.postDataJSON().source?.includes('Risk boxes');
        // Layout restore starts both requests concurrently. Give the visual
        // fixture a fixed response order so the legend and dock use the same
        // stacking order on every run, without touching either script output.
        if (options.orderedScripts && boxes)
          return page
            .locator('app-chart-legend')
            .getByText('H1 levels', { exact: true })
            .first()
            .waitFor({ state: 'visible', timeout: 10000 })
            .then(() => ok(denseRun(true)));
        return ok(denseRun(boxes, rotating ? req.postDataJSON().timeframe : '60'));
      }
      default:
        return route.fallback();
    }
  });
  return {
    requests,
    paperQueries,
    errors,
    denyPermission: (key: string) => denied.push(key),
    pushEvent: (target: string, payload: unknown) => {
      if (!publish) throw new Error('The local feed has not connected');
      publish(JSON.stringify({ type: 1, target, arguments: [payload] }) + '\x1e');
    },
    pushQuote: (bid: number, age = 0) => {
      if (!publish) return false;
      const serverUtc = epoch + Date.now() - started;
      publish(
        JSON.stringify({
          type: 1,
          target: 'priceUpdated',
          arguments: [
            {
              symbol: DENSE_SYMBOL,
              bid,
              ask: bid + 0.00012,
              timeUtc: serverUtc - age,
              serverUtc,
            },
          ],
        }) + '\x1e',
      );
      return true;
    },
    // Another device saved the same layout while this tab was away.
    reviseLayout: (changes: Partial<ChartWorkspaceState>) => {
      layout = { ...layout, state: { ...layout.state, ...changes }, version: layout.version + 1 };
      return layout.version;
    },
    nextLayout: (alternate: boolean, firstScriptId?: number, resolution?: '15' | '60') => {
      layout = {
        ...layout,
        id: alternate ? 82 : 81,
        name: alternate ? 'Alternate' : 'EURUSD dense',
        state: alternate
          ? { ...DENSE_LAYOUT, v: 3, display: { fit: 'orders', density: { paper: 'markers' } } }
          : DENSE_LAYOUT,
      };
      if (firstScriptId !== undefined) {
        layout.state = {
          ...layout.state,
          scripts: DENSE_LAYOUT.scripts!.map((script, i) => ({
            ...script,
            key: 'mine:' + (firstScriptId + i),
          })),
        };
      }
      if (resolution) {
        rotating = true;
        layout.state = { ...layout.state, resolution };
      }
      return layout.id;
    },
    setExternalSnapshot: (snapshot: typeof DENSE_EXTERNAL) => {
      account.externalExposure = snapshot;
    },
    staleSnapshot: () => {
      account.externalExposure = { ...DENSE_EXTERNAL, asOfMs: DENSE_NOW - 74_000, isStale: true };
    },
  };
}
