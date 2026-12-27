import { Injector, runInInjectionContext } from '@angular/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { of, Subject, throwError } from 'rxjs';
import type { CandleDto, PagerRequest } from '@core/api/api.types';
import { MarketDataService } from '@core/services/market-data.service';
import { ScriptingService } from '@core/services/scripting.service';
import { CandleFeedService, toBar } from './candle-feed.service';

const MINUTE = 60_000;
const NOW = Date.parse('2026-12-28T12:00:00Z');
function minute(age: number): CandleDto {
  const price = 1.00000001 + age * 0.00001;
  return {
    id: age,
    symbol: 'EURUSD',
    timeframe: 'M1',
    timestamp: new Date(NOW - age * MINUTE).toISOString(),
    open: price,
    high: price + 0.0003,
    low: price - 0.0002,
    close: price + 0.0001,
    spreadPoints: age % 5,
    volume: age + 0.375,
    isClosed: true,
  };
}
function rows(n: number) {
  return Array.from({ length: n }, (_, i) => minute(i + 1));
}
function reply(data: CandleDto[], total = data.length) {
  return of({ status: true, data: { data, pager: { totalItemCount: total } } });
}

function fixture(data: CandleDto[], override?: (read: number) => unknown) {
  const cutoffs: number[] = [];
  const listCandles = vi.fn((req: PagerRequest) => {
    const to = Date.parse(req.filter.to);
    cutoffs.push(to);
    const available = data.filter((b) => Date.parse(b.timestamp) <= to);
    return (
      override?.(cutoffs.length) ??
      reply(available.slice(0, req.itemCountPerPage), available.length)
    );
  });
  const injector = Injector.create({
    providers: [
      { provide: MarketDataService, useValue: { listCandles } },
      { provide: ScriptingService, useValue: {} },
      { provide: CandleFeedService, useClass: CandleFeedService },
    ],
  });
  const feed = runInInjectionContext(injector, () => injector.get(CandleFeedService));
  const abort = new AbortController();
  const recover = (age: number) => feed.minuteBarsSince('EURUSD', NOW - age * MINUTE, abort.signal);
  return { listCandles, cutoffs, feed, abort, recover };
}

describe('C39 interrupted M1 reads', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });
  afterEach(() => vi.useRealTimers());

  it.each([4998, 4999, 5000, 5001, 10001])(
    'recovers exactly %i closed minutes, newest page first',
    async (count) => {
      const data = rows(count);
      const { recover, cutoffs, listCandles } = fixture(data);
      const recovered = await recover(count);
      expect(recovered?.length).toBe(count);
      expect(recovered).toEqual(data.map(toBar).reverse());
      expect(cutoffs).toEqual(
        count <= 5000
          ? [NOW]
          : count <= 9999
            ? [NOW, NOW - 5000 * MINUTE]
            : [NOW, NOW - 5000 * MINUTE, NOW - 9999 * MINUTE],
      );
      for (const [request] of listCandles.mock.calls) {
        expect(request.currentPage).toBe(1);
        expect(request.itemCountPerPage).toBeLessThanOrEqual(5000);
        expect(request.filter).toMatchObject({ symbol: 'EURUSD', timeframe: 'M1' });
      }
    },
  );

  it('uses one page across a long weekend without synthesising a closed-market minute', async () => {
    const data = [minute(1), minute(2), minute(5302), minute(5303), minute(5400)];
    const { recover, listCandles } = fixture(data);
    expect(await recover(5303)).toEqual(data.slice(0, 4).reverse().map(toBar));
    expect(listCandles).toHaveBeenCalledTimes(1);
  });

  it('counts a duplicate cut across two pages once', async () => {
    const data = rows(5002);
    const { recover } = fixture([...data.slice(0, 5000), minute(5000), ...data.slice(5000)]);
    expect((await recover(5002))?.map((b) => b.volume)).toEqual(
      data.reverse().map((b) => b.volume),
    );
  });

  it('rejects the whole recovery if a duplicate across the page boundary disagrees', async () => {
    const data = rows(5002);
    const { recover, cutoffs } = fixture([
      ...data.slice(0, 5000),
      { ...minute(5000), volume: 19 },
      ...data.slice(5000),
    ]);
    expect(await recover(5002)).toBeNull();
    expect(cutoffs).toHaveLength(2);
  });

  it('rejects the whole recovery when the continuation fails or the overlap is missing', async () => {
    for (const next of [throwError(() => new Error('offline')), reply([minute(5001)])]) {
      const { recover, cutoffs } = fixture(rows(5001), (n) => (n === 2 ? next : undefined));
      expect(await recover(5001)).toBeNull();
      expect(cutoffs).toHaveLength(2);
    }
  });

  it('propagates a refusal on the continuation without exposing a partial window', async () => {
    const refusal = { status: false, responseCode: '-403-entitlement', message: 'No licence' };
    const { recover, cutoffs } = fixture(rows(5001), (n) => (n === 2 ? of(refusal) : undefined));
    await expect(recover(5001)).rejects.toEqual(refusal);
    expect(cutoffs).toHaveLength(2);
  });

  it('does not accept a short result whose pager still reports older rows', async () => {
    const { recover } = fixture(rows(10), () => reply([minute(1)], 10));
    expect(await recover(10)).toBeNull();
  });

  it('does not treat a smaller count than the page itself as evidence of completeness', async () => {
    const { recover } = fixture([], () => reply(rows(2), 0));
    expect(await recover(10)).toBeNull();
  });

  it('stops on a repeated full page instead of looping or accepting a partial open', async () => {
    const repeated = rows(5000);
    const { recover, cutoffs } = fixture([], (n) =>
      n > 2 ? throwError(() => new Error('must stop')) : reply(repeated, 5002),
    );
    expect(await recover(5002)).toBeNull();
    expect(cutoffs).toHaveLength(2);
  });

  it('cancels the second page immediately and publishes no partial result', async () => {
    const page = new Subject<unknown>();
    const { recover, abort, cutoffs } = fixture(rows(5100), (n) => (n === 2 ? page : undefined));
    const work = recover(5100);
    for (let i = 0; i < 10 && !page.observed; i++) await Promise.resolve();
    expect(page.observed).toBe(true);
    abort.abort();
    expect(page.observed).toBe(false);
    expect(await work).toBeNull();
    expect(cutoffs).toHaveLength(2);
  });

  it('does not start a continuation when the first page was cancelled after arrival', async () => {
    const { recover, abort, cutoffs } = fixture(rows(5100));
    const work = recover(5100);
    abort.abort();
    expect(await work).toBeNull();
    expect(cutoffs).toEqual([NOW]);
  });

  it('keeps the original unscoped single-page limit when disabled', async () => {
    const { feed, listCandles } = fixture(rows(4));
    expect(await feed.minuteBarsSince('EURUSD', NOW - 4999 * MINUTE)).toBeNull();
    expect(listCandles).not.toHaveBeenCalled();
  });
});
