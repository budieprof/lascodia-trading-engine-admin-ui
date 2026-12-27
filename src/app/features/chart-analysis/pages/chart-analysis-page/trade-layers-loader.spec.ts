import { describe, expect, it, vi } from 'vitest';
import { signal } from '@angular/core';
import { Subject, of } from 'rxjs';
import { TradeLayersLoader, type TradeLayersDeps } from './trade-layers-loader';
import { DENSE_PAPER } from '../../overlays/__fixtures__/eurusd-h1-dense';
import { paperTradeLinks } from '../../overlays/trade-layer';
import { chartRecords } from '../../display/inspector/chart-records';
import { inspectorPage } from '../../display/inspector/inspector-model';
import { strategyCandidates, strategyChip } from '../../display/strategy-filter/strategy-filter';
import { subjectFromRecord } from '../../display/trade-inspector/trade-inspector-subject';

function setup() {
  const symbol = signal('EURUSD');
  const positionsReply = new Subject<unknown>();
  const deps = {
    symbol: () => symbol(),
    accountScope: { accountIds: () => [7], accountIdsKey: () => '7' },
    showPositions: () => true,
    showOrders: () => false,
    showClosedTrades: () => false,
    showOverlays: () => false,
    inTradeScope: () => () => true,
    positions: { list: vi.fn(() => positionsReply.asObservable()) },
    orders: { list: vi.fn(() => of(null)) },
    signals: { list: vi.fn(() => of(null)) },
    martingale: { getOverview: vi.fn(() => of(null)) },
    destroyRef: { onDestroy: () => () => undefined, destroyed: false },
  } as unknown as TradeLayersDeps;
  return { loader: new TradeLayersLoader(deps), deps, symbol, positionsReply };
}

describe('US02 TradeLayersLoader (moved from the page, behaviour unchanged)', () => {
  it("asks for the symbol's open positions in the account scope, nested filter", () => {
    const { loader, deps, positionsReply } = setup();
    loader.load();
    expect(deps.positions.list).toHaveBeenCalledWith({
      currentPage: 1,
      itemCountPerPage: 50,
      // Closing too: a position waiting for the EA's close is still live at the broker.
      filter: {
        symbol: 'EURUSD',
        status: 'Open',
        statuses: ['Open', 'Closing'],
        tradingAccountIds: [7],
      },
    });
    positionsReply.next({ status: true, data: { data: [{ id: 1, symbol: 'EURUSD' }] } });
    expect(loader.openPositions()).toHaveLength(1);
  });

  it('asks for working orders by `search` (OrderQueryFilter has no symbol), one query per working status', () => {
    const { deps } = setup();
    const orderReply = (status: string) =>
      of({
        status: true,
        data: {
          data: [
            { id: status.length, symbol: 'EURUSD', status },
            { id: 100 + status.length, symbol: 'EURUSDX', status },
          ],
        },
      });
    (deps as unknown as { showOrders: () => boolean }).showOrders = () => true;
    (deps.orders.list as ReturnType<typeof vi.fn>).mockImplementation(
      (req: { filter: { status: string } }) => orderReply(req.filter.status),
    );
    const loader = new TradeLayersLoader(deps);
    loader.load();
    const calls = (deps.orders.list as ReturnType<typeof vi.fn>).mock.calls.map((c) => c[0]);
    expect(calls.map((c) => c.filter.status)).toEqual(['Pending', 'Submitted', 'PartialFill']);
    for (const c of calls) {
      expect(c.filter).toMatchObject({ search: 'EURUSD', tradingAccountIds: [7] });
      expect(c.filter).not.toHaveProperty('symbol');
    }
    // Only the exact symbol is drawn (search is a contains-match).
    expect(loader.workingOrders().map((o) => o.symbol)).toEqual(['EURUSD', 'EURUSD', 'EURUSD']);
  });

  it('asks for trade signals by `search`, not the ignored `symbol`', () => {
    const { deps } = setup();
    (deps as unknown as { showOverlays: () => boolean }).showOverlays = () => true;
    new TradeLayersLoader(deps).load();
    expect(deps.signals.list).toHaveBeenCalledWith(
      expect.objectContaining({ filter: { search: 'EURUSD' } }),
    );
  });

  it('drops a reply for a symbol the chart has left (CC-09); a toggle off clears its layer', () => {
    const { loader, symbol, positionsReply } = setup();
    loader.load();
    symbol.set('GBPUSD');
    positionsReply.next({ status: true, data: { data: [{ id: 1, symbol: 'EURUSD' }] } });
    expect(loader.openPositions()).toEqual([]);
    loader.workingOrders.set([{ id: 3 } as never]);
    loader.load();
    expect(loader.workingOrders()).toEqual([]);
  });
});

describe('readability data independent of chart visibility', () => {
  function readable(deferOrders = false, deferClosed = false) {
    const { deps, symbol } = setup();
    const account = signal(7);
    const identity = signal('u1');
    const resolution = signal('60');
    const allowed = signal(true);
    const strategies = signal(true);
    const orderRequests: Subject<unknown>[] = [],
      open: Subject<unknown>[] = [],
      closed: Subject<unknown>[] = [],
      paper: Subject<unknown>[] = [];
    const make = (requests: Subject<unknown>[]) => {
      const req = new Subject<unknown>();
      requests.push(req);
      return req;
    };
    const positions = vi.fn((req) =>
      req.filter.status === 'Open'
        ? make(open)
        : deferClosed
          ? make(closed)
          : of({ status: true, data: { data: [] } }),
    );
    const orders = vi.fn((req) =>
      deferOrders
        ? make(orderRequests)
        : of({
            status: true,
            data: {
              data: [
                {
                  id: req.filter.status,
                  status: req.filter.status,
                  symbol: 'EURUSD',
                  tradingAccountId: 7,
                },
                { id: 999, symbol: 'EURUSD', tradingAccountId: 8 },
              ],
            },
          }),
    );
    const getChartTrades = vi.fn(() => make(paper));
    const options = {
      ...deps,
      accountScope: { accountIdsKey: () => String(account()), accountIds: () => [account()] },
      showPositions: () => false,
      showOrders: () => false,
      readability: {
        identity,
        resolution,
        orders: allowed,
        paper: () => allowed() && strategies(),
      },
      positions: { list: positions },
      orders: { list: orders },
      paper: { getChartTrades },
    };
    const loader = new TradeLayersLoader(options as unknown as TradeLayersDeps);
    return {
      loader,
      account,
      resolution,
      symbol,
      identity,
      open,
      closed,
      paper,
      allowed,
      strategies,
      positions,
      orders,
      orderRequests,
      getChartTrades,
    };
  }
  const response = {
    status: true,
    data: {
      data: [
        { id: 1, symbol: 'EURUSD', tradingAccountId: 7 },
        { id: 2, symbol: 'EURUSD', tradingAccountId: 8 },
        { id: 3, symbol: 'GBPUSD', tradingAccountId: 7 },
      ],
      pager: { totalItemCount: 80 },
    },
  };
  it('counts only in-scope exposure with the chart layers hidden and discloses a capped book', () => {
    const { loader, open } = readable();
    loader.load();
    expect(loader.positionFeed().kind).toBe('loading');
    open[0].next(response);
    expect(loader.positionFeed()).toMatchObject({ kind: 'ready', capped: true, rows: [{ id: 1 }] });
    expect(loader.workingOrders().map((o) => o.status)).toEqual([
      'Pending',
      'Submitted',
      'PartialFill',
    ]);
    expect(loader.orderFeed().kind).toBe('ready');
  });

  it('cancels and clears on account, symbol, tenant and replay changes, including scheduled paper reads', () => {
    const { loader, symbol, account, identity, open, paper, orderRequests } = readable(true);
    loader.load();
    for (const change of [
      () => account.set(8),
      () => symbol.set('GBPUSD'),
      () => identity.set('other'),
      () => identity.set(''),
    ]) {
      const prev = open.at(-1)!,
        oldPaper = paper.at(-1)!;
      const previousOrders = orderRequests.slice(-3);
      expect(previousOrders).toHaveLength(3);
      expect(previousOrders.every((r) => r.observed)).toBe(true);
      prev.next(response);
      oldPaper.next({ status: true, data: [{ symbol: symbol(), id: 12 }] });
      expect(loader.paperTrades()).toHaveLength(1);
      change();
      loader.load();
      expect(prev.observed).toBe(false);
      expect(oldPaper.observed).toBe(false);
      for (const request of previousOrders) {
        expect(request.observed).toBe(false);
        request.next({
          status: true,
          data: { data: [{ id: 999, symbol: symbol(), tradingAccountId: account() }] },
        });
        request.complete();
      }
      prev.next(response);
      expect(loader.openPositions()).toEqual([]);
      expect(loader.paperTrades()).toEqual([]);
      expect(loader.workingOrders()).toEqual([]);
    }
    loader.loadPaper();
    expect(paper).toHaveLength(4);
  });

  it.each(['account', 'symbol', 'identity', 'permission', 'replay'])(
    'withdraws the previous book on a %s change before the reload effect runs',
    (change) => {
      const { loader, account, symbol, identity, allowed, open, paper, orders } = readable();
      loader.load();
      open[0].next(response);
      paper[0].next({ status: true, data: [{ symbol: 'EURUSD', id: 12 }] });
      expect(loader.positionFeed().kind).toBe('ready');
      expect(loader.orderFeed().kind).toBe('ready');
      expect(loader.paperTrades()).toHaveLength(1);
      if (change === 'account') account.set(8);
      if (change === 'symbol') symbol.set('GBPUSD');
      if (change === 'identity') identity.set('other');
      if (change === 'permission') allowed.set(false);
      if (change === 'replay') identity.set('');

      // Reactive consumers can read between the selection and the page's next load.
      expect(loader.positionFeed()).toEqual({ kind: 'loading' });
      expect(loader.orderFeed()).toEqual({ kind: 'loading' });
      expect(loader.openPositions()).toEqual([]);
      expect(loader.workingOrders()).toEqual([]);
      expect(loader.paperTrades()).toEqual([]);
      open[0].next(response);
      expect(loader.openPositions()).toEqual([]);
      expect(orders).toHaveBeenCalledTimes(3);
      expect(loader.positionsReadSeq()).toBe(1);
      expect(loader.ordersReadSeq()).toBe(1);
    },
  );

  it('keeps authorised exposure through a paper permission change and a failed refresh', () => {
    const { loader, strategies, paper, open, orderRequests } = readable(true);
    loader.load();
    open[0].next(response);
    paper[0].next({ status: true, data: [{ id: 12, symbol: 'EURUSD' }] });
    for (const request of orderRequests) {
      request.next(response);
      request.complete();
    }
    expect(loader.paperTrades()).toHaveLength(1);
    strategies.set(false);
    expect(loader.paperTrades()).toEqual([]);
    expect(loader.positionFeed().kind).toBe('ready');
    expect(loader.orderFeed().kind).toBe('ready');
    loader.load();
    expect(paper[0].observed).toBe(false);
    expect(paper).toHaveLength(1);
    expect(loader.paperNotice()).toContain('needs strategies.read');
    open[1].error({ status: 500 });
    orderRequests[4].error({ status: 503 });
    for (const feed of [loader.positionFeed(), loader.orderFeed()])
      expect(feed).toMatchObject({ kind: 'unavailable', previous: [{ id: 1 }] });
    strategies.set(true);
    loader.load();
    expect(loader.openPositions().map((row) => row.id)).toEqual([1]);
    expect(loader.workingOrders().map((row) => row.id)).toEqual([1]);
    expect(loader.paperTrades()).toEqual([]);
    expect(paper).toHaveLength(2);
  });

  it('accepts the new account’s own synchronous order even when the previous request also contained it', () => {
    const { loader, account } = readable();
    loader.load();
    expect(loader.workingOrders().every((order) => order.tradingAccountId === 7)).toBe(true);
    account.set(8);
    loader.load();
    expect(loader.workingOrders()).toEqual([{ id: 999, symbol: 'EURUSD', tradingAccountId: 8 }]);
  });

  it('P1-E: counts completed positions reads only (a failure is not a read)', () => {
    const { loader, open } = readable();
    expect(loader.positionsReadSeq()).toBe(0);
    loader.load();
    open[0].next(response);
    expect(loader.positionsReadSeq()).toBe(1);
    loader.load();
    open[1].error({ status: 500 });
    expect(loader.positionsReadSeq()).toBe(1);
    loader.load();
    open[2].next(response);
    expect(loader.positionsReadSeq()).toBe(2);
  });

  it('retains same-scope rows on transient failure then removes them on denial', () => {
    const { loader, open, paper } = readable();
    loader.load();
    open[0].next(response);
    loader.load();
    open[1].error({ status: 500 });
    expect(loader.positionFeed()).toMatchObject({ kind: 'unavailable', previous: [{ id: 1 }] });
    expect(loader.openPositions()).toHaveLength(1);
    loader.load();
    open[2].error({ status: 403 });
    paper[2].next({ status: false, responseCode: '-403' });
    expect(loader.positionFeed().kind).toBe('hidden');
    expect(loader.openPositions()).toEqual([]);
    expect(loader.paperNotice()).toContain('strategies.read');
  });

  it('withdraws working orders on one denied status without waiting for pending siblings', () => {
    const { loader, orderRequests } = readable(true);
    loader.load();
    for (const request of orderRequests) {
      request.next(response);
      request.complete();
    }
    expect(loader.workingOrders()).toHaveLength(1);
    loader.load();
    orderRequests[4].next({ status: false, responseCode: '-403' });
    expect(loader.orderFeed()).toEqual({ kind: 'hidden' });
    expect(loader.workingOrders()).toEqual([]);
    expect(orderRequests.slice(3).every((request) => !request.observed)).toBe(true);
    orderRequests[3].error({ status: 503 });
    expect(loader.orderFeed().kind).toBe('hidden');
    expect(loader.ordersReadSeq()).toBe(1);
    loader.load();
    for (const request of orderRequests.slice(6)) {
      request.next(response);
      request.complete();
    }
    expect(loader.orderFeed()).toMatchObject({ kind: 'ready', rows: [{ id: 1 }] });
    expect(loader.ordersReadSeq()).toBe(2);
  });

  it.each(['-14', '-401', '401', '403', 'HTTP 401'])(
    'removes denied positions, orders and both paper pages without fallback on %s',
    (responseCode) => {
      const { loader, open, closed, orderRequests, paper, getChartTrades } = readable(true, true);
      loader.load();
      open[0].next(response);
      closed[0].next(response);
      for (const request of orderRequests) {
        request.next(response);
        request.complete();
      }
      const trades = { status: true, data: [{ symbol: 'EURUSD', id: 21, strategyId: 42 }] };
      paper[0].next(trades);
      loader.selectPaper([42]);
      paper[1].next(trades);
      loader.load();
      expect(loader.openPositions()).toHaveLength(1);
      expect(loader.closedPositions()).toHaveLength(1);
      expect(loader.workingOrders()).toHaveLength(1);
      expect(loader.paperTrades()).toHaveLength(1);
      expect(loader.isolatedPaper()?.rows).toHaveLength(1);
      for (const request of [open[1], closed[1], orderRequests[3], paper[2]]) {
        if (responseCode === 'HTTP 401') request.error({ status: 401 });
        else request.next({ status: false, responseCode });
      }
      expect(loader.positionFeed()).toEqual({ kind: 'hidden' });
      expect(loader.orderFeed()).toEqual({ kind: 'hidden' });
      expect(loader.openPositions()).toEqual([]);
      expect(loader.workingOrders()).toEqual([]);
      expect(loader.closedPositions()).toEqual([]);
      expect(loader.paperTrades()).toEqual([]);
      expect(loader.isolatedPaper()).toBeNull();
      expect(loader.paperNotice()).toContain('hidden');
      expect(loader.closedNotice()).toContain('hidden');
      expect(getChartTrades).toHaveBeenCalledTimes(3);
      expect(loader.positionsReadSeq()).toBe(1);
      expect(loader.ordersReadSeq()).toBe(1);
    },
  );

  it('retires pending interval reads without dropping the last confirmed exposure', () => {
    const { loader, open, paper, resolution, orderRequests } = readable(true);
    loader.load();
    open[0].next(response);
    resolution.set('15');
    open[0].error({ status: 403 });
    expect(loader.positionFeed().kind).toBe('ready');
    loader.load();
    expect(paper[0].observed).toBe(false);
    expect(orderRequests.slice(0, 3).every((r) => !r.observed)).toBe(true);
    expect(loader.openPositions().map((row) => row.id)).toEqual([1]);
    resolution.set('60');
    loader.load();
    expect(open[1].observed).toBe(false);
    expect(paper[1].observed).toBe(false);
    open[2].next({ ...response, data: { ...response.data, data: [] } });
    expect(loader.openPositions()).toEqual([]);
  });

  it('aborts rung and signal channels on scope changes and releases them on destroy', () => {
    const { deps, symbol } = setup();
    const signals: Subject<unknown>[] = [];
    const rungs: Subject<unknown>[] = [];
    let destroy!: () => void;
    const next = (list: Subject<unknown>[]) => {
      const s = new Subject<unknown>();
      list.push(s);
      return s;
    };
    const loader = new TradeLayersLoader({
      ...deps,
      readability: { identity: () => 'user', orders: () => false, paper: () => false },
      showOverlays: () => true,
      signals: { list: () => next(signals) },
      martingale: { getOverview: () => next(rungs) },
      destroyRef: { onDestroy: (fn: () => void) => (destroy = fn) },
    } as unknown as TradeLayersDeps);
    loader.load();
    expect(signals[0].observed && rungs[0].observed).toBe(true);
    symbol.set('GBPUSD');
    loader.load();
    expect(signals[0].observed || rungs[0].observed).toBe(false);
    symbol.set('EURUSD');
    loader.load();
    loader.loadSignals();
    const reply = (id: number) => ({
      status: true,
      data: { data: [{ id, symbol: 'EURUSD', generatedAt: '2026-10-02T12:00:00Z' }] },
    });
    signals[3].next(reply(42));
    signals[2].next(reply(11));
    expect(loader.signalMarkers().map((m) => m.recordId)).toEqual([42]);
    destroy();
    expect([...signals, ...rungs].every((s) => !s.observed)).toBe(true);
  });

  it('coalesces book events while a read is pending and drops the queue on a scope switch', () => {
    const { loader, account, open, orders, paper } = readable();
    loader.load();
    loader.refreshBook();
    loader.refreshBook();
    expect(open[0].observed).toBe(true);
    expect(open).toHaveLength(1);
    open[0].next(response);
    open[0].complete();
    expect(open).toHaveLength(2);
    expect(orders).toHaveBeenCalledTimes(6);
    expect(paper).toHaveLength(1);
    loader.refreshBook();
    account.set(8);
    loader.load();
    expect(open).toHaveLength(3);
    expect(open[1].observed).toBe(false);
    open[2].complete();
    expect(open).toHaveLength(3);
  });

  const recordsFor = (loader: TradeLayersLoader) =>
    chartRecords({
      symbol: 'EURUSD',
      paper: loader.isolatedPaper()?.rows ?? loader.paperTrades(),
      closed: loader.closedPositions(),
      timeline: null,
      replay: null,
      units: { distanceUnit: 0.0001, distanceLabel: 'pips', quantityDecimals: 2 },
      inScope: (id) => id === 7,
      currencyOf: () => 'USD',
    });
  it.each([false, true])(
    'uses one complete paper correction per ID and keeps distinct fills (isolated %s)',
    (isolated) => {
      const { loader, paper } = readable();
      loader.load();
      if (isolated) loader.selectPaper([1208]);
      const original = DENSE_PAPER[0];
      const partial = { ...original, id: 7088 };
      const correction = {
        ...original,
        lotSize: 0.73,
        entryPrice: 1.14127,
        status: 'Open',
        closedAt: null,
        exitPrice: null,
        exitReason: null,
        netPnl: null,
      };
      const data = [original, partial, { ...partial }, correction];
      const before = structuredClone(data);
      paper.at(-1)!.next({ status: true, data });
      const rows = loader.isolatedPaper()?.rows ?? loader.paperTrades();
      expect(strategyCandidates('EURUSD', rows, null)[0].paperTrades).toBe(2);
      expect(rows).toEqual([correction, partial]);
      expect(paperTradeLinks(rows, 'EURUSD', true).map((l) => l.recordId)).toEqual([7088]);
      const records = recordsFor(loader);
      const id = 'paper:paper:7001:entry';
      expect(records.has('paper:paper:7001:exit')).toBe(false);
      expect(records.size).toBe(3);
      const page = inspectorPage([...records.keys()], records, {
        nowMs: 0,
        zone: 'UTC',
        strategiesReadable: true,
      });
      expect(page.rows.find((r) => r.id === id)?.summary).toContain('0.73');
      expect(records.get(id)?.entry).toEqual({
        price: 1.14127,
        timeMs: Date.parse(original.entryAt),
      });
      expect(subjectFromRecord(records.get(id)!, { paper: rows })?.paper).toBe(correction);
      expect(data).toEqual(before);
    },
  );

  it('uses the raw received count for the cap on an overlapping paper page', () => {
    const { loader, paper } = readable();
    loader.load();
    const data = Array.from({ length: 300 }, (_, i) => ({ ...DENSE_PAPER[0], id: (i % 299) + 1 }));
    paper[0].next({ status: true, data });
    expect(loader.paperTrades()).toHaveLength(299);
    expect(loader.paperReceived()).toBe(300);
    expect(strategyChip({ ids: [1208] }, [], loader.paperReceived())).toContain(
      'capped at newest 300',
    );
    loader.selectPaper([1208]);
    paper[1].next({ status: true, data });
    expect(loader.isolatedPaper()?.rows).toHaveLength(299);
    expect(loader.isolatedPaper()?.received).toBe(300);
  });

  it('keeps an isolated correction on restore without adding older fills to the original page', () => {
    const { loader, paper, orders } = readable();
    const [original, other] = DENSE_PAPER;
    const correction = { ...original, lotSize: 0.73, entryPrice: 1.14038 };
    const older = { ...original, id: 117 };
    loader.load();
    paper[0].next({ status: true, data: [original, other] });
    loader.selectPaper([1208]);
    paper[1].next({ status: true, data: [original, correction, older] });
    expect(loader.isolatedPaper()?.rows).toEqual([correction, older]);
    loader.selectPaper([]);
    expect(loader.paperTrades()).toEqual([correction, other]);
    expect(recordsFor(loader).get('paper:paper:7001:entry')?.mark.quantity).toBe(0.73);
    paper[1].next({ status: true, data: [original] });
    paper[2].error({ status: 503 });
    expect(loader.paperTrades()).toEqual([correction, other]);
    expect(loader.paperReceived()).toBe(2);
    expect(loader.paperNotice()).toContain('unavailable');
    expect(orders).toHaveBeenCalledTimes(3);
  });

  it('keeps the original page for restore and isolates locally when the engine ignores IDs', () => {
    const { loader, paper, getChartTrades, orders } = readable();
    loader.load();
    const data = Array.from({ length: 300 }, (_, i) => ({
      id: i,
      symbol: 'EURUSD',
      strategyId: i ? 42 : 1208,
    }));
    paper[0].next({ status: true, data });
    loader.selectPaper([1208, 1208]);
    expect(getChartTrades).toHaveBeenLastCalledWith('EURUSD', 30, [1208]);
    expect(paper[0].observed).toBe(false);
    paper[1].next({ status: true, data });
    expect(loader.isolatedPaper()).toEqual({ rows: [data[0]], received: 300 });
    loader.selectPaper([9999]);
    expect(paper[1].observed).toBe(false);
    paper[2].next({ status: true, data });
    expect(loader.isolatedPaper()).toEqual({ rows: [], received: 300 });
    loader.selectPaper([]);
    expect(getChartTrades).toHaveBeenLastCalledWith('EURUSD', 30);
    expect(loader.isolatedPaper()).toBeNull();
    expect(loader.paperTrades()).toEqual(data);
    expect(orders).toHaveBeenCalledTimes(3);
  });

  it('can read older isolated trades and rechecks IDs on a 404 fallback, never on denial', () => {
    const { loader, paper, getChartTrades } = readable();
    const trade = { id: 2, strategyId: 1208, symbol: 'EURUSD' };
    loader.load();
    loader.selectPaper([1208]);
    paper[1].next({ status: true, data: [trade] });
    expect(loader.isolatedPaper()?.rows).toEqual([trade]);
    loader.loadPaper();
    paper[2].error({ status: 404 });
    expect(getChartTrades).toHaveBeenLastCalledWith('EURUSD', 30);
    paper[3].next({ status: true, data: [trade, { ...trade, strategyId: 42 }] });
    expect(loader.isolatedPaper()?.rows).toEqual([trade]);
    loader.loadPaper();
    paper[4].error({ status: 403 });
    expect(getChartTrades).toHaveBeenCalledTimes(5);
    expect(loader.isolatedPaper()).toBeNull();
    expect(loader.paperNotice()).toContain('needs strategies.read');
  });

  it('keeps legacy paper responses unchanged when readability is off', () => {
    const { deps } = setup();
    const data = [DENSE_PAPER[0], { ...DENSE_PAPER[0] }];
    const loader = new TradeLayersLoader({
      ...deps,
      paper: {
        getChartTrades: () => of({ status: true, data, responseCode: '00', message: null }),
      },
    });
    loader.loadPaper();
    expect(loader.paperTrades()).toBe(data);
  });

  it('makes no event or selection reads on the legacy path', () => {
    const { loader, deps } = setup();
    loader.refreshBook();
    loader.selectPaper([1208]);
    expect(deps.positions.list).not.toHaveBeenCalled();
    expect(deps.orders.list).not.toHaveBeenCalled();
  });

  it('performs no reads without permission', () => {
    const { loader, allowed, positions, orders, getChartTrades } = readable();
    allowed.set(false);
    loader.load();
    for (const method of [positions, orders, getChartTrades]) expect(method).not.toHaveBeenCalled();
    expect(loader.orderFeed().kind).toBe('hidden');
    expect(loader.positionFeed().kind).toBe('hidden');
  });
});
