import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';
import { ok, paged, refused } from '@features/portfolio-intelligence/testing/pi-fixtures';
import { teardown, type PiSetup } from '@features/portfolio-intelligence/testing/pi-testbed';

import { MiRecordsPageComponent } from './mi-records.component';
import {
  MI_URL,
  miConsumers,
  miRecords,
  miStatus,
  miStatusOff,
} from '../../testing/market-fixtures';
import { setupMi } from '../../testing/market-testbed';

describe('MiRecordsPageComponent (SX-2 regime history)', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<MiRecordsPageComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  it('filters from the URL go to the engine; rows show regime, freshness (stale), version link and later views', async () => {
    s = await setupMi(MiRecordsPageComponent, {
      status: miStatus(),
      query: {
        consumer: 'signal.archetype-gate',
        symbol: 'EURUSD',
        timeframe: 'H1',
        asOf: '2026-12-22T15:00:00.000Z',
      },
    });
    s.http.expectOne((r) => r.url.startsWith(`${MI_URL}/consumers`)).flush(ok(miConsumers()));
    const req = s.http.expectOne((r) => r.url.startsWith(`${MI_URL}/regime-records/list`));
    expect(req.request.url).toContain('consumer=signal.archetype-gate');
    expect(req.request.url).toContain('symbol=EURUSD');
    expect(req.request.url).toContain('timeframe=H1');
    expect(req.request.url).toContain('asOf=2026-12-22T15%3A00%3A00.000Z');
    req.flush(ok(paged(miRecords(), 3, 1, 50)));
    await s.render();
    expect(s.q('mi-rec-link-9')!.getAttribute('href')).toContain(
      '/strategy-intelligence/market/records/9?asOf=',
    );
    expect(s.q('mi-rec-row-10')!.textContent).toContain('no classification');
    expect(s.q('mi-rec-fresh-11')!.textContent).toContain('Stale');
    expect(s.q('mi-rec-views-9')!.textContent).toContain('2 disagree');
    expect(s.q('mi-rec-views-10')!.textContent).toContain('none yet');
    expect(s.q('mi-rec-band-chart')).not.toBeNull();
    expect(s.q('mi-asof-active')!.textContent).toContain('Viewing as known at');
  });

  it('the G3 filters (classification, account, signal, regime) go to the engine; names are the engine’s', async () => {
    s = await setupMi(MiRecordsPageComponent, {
      status: miStatus(),
      query: {
        classificationKey: 'EURUSD|H1|7781',
        tradingAccountId: '7',
        tradeSignalId: '3301',
        regime: 'Trending',
      },
    });
    s.http.expectOne((r) => r.url.startsWith(`${MI_URL}/consumers`)).flush(ok(miConsumers()));
    const req = s.http.expectOne((r) => r.url.startsWith(`${MI_URL}/regime-records/list`));
    expect(req.request.url).toContain('classificationKey=EURUSD%7CH1%7C7781');
    expect(req.request.url).toContain('tradingAccountId=7');
    expect(req.request.url).toContain('tradeSignalId=3301');
    expect(req.request.url).toContain('regime=Trending');
    expect(req.request.url).not.toContain('from=');
    req.flush(ok(paged(miRecords(), 3, 1, 50)));
    await s.render();
    expect(s.q('mi-rec-strategy-9')!.textContent).toContain('EURUSD breakout (#42)');
    expect(s.el.textContent).not.toContain('Strategy #');
  });

  it('without one symbol + timeframe the bands say how to see them', async () => {
    s = await setupMi(MiRecordsPageComponent, { status: miStatus() });
    s.http.expectOne((r) => r.url.startsWith(`${MI_URL}/consumers`)).flush(ok(miConsumers()));
    s.http
      .expectOne((r) => r.url.startsWith(`${MI_URL}/regime-records/list`))
      .flush(ok(paged(miRecords())));
    await s.render();
    expect(s.q('mi-rec-bands-hint')!.textContent).toContain('Pick a symbol and timeframe');
  });

  it('module off: the empty list says switched off; -11 shows the engine’s words, never an empty list', async () => {
    s = await setupMi(MiRecordsPageComponent, { status: miStatusOff() });
    s.http.expectOne((r) => r.url.startsWith(`${MI_URL}/consumers`)).flush(ok(miConsumers()));
    s.http.expectOne((r) => r.url.startsWith(`${MI_URL}/regime-records/list`)).flush(ok(paged([])));
    await s.render();
    expect(s.q('mi-off')).not.toBeNull();
    expect(s.q('mi-rec-empty')!.textContent).toContain('Switched off by an operator');
    teardown(s);
    s = await setupMi(MiRecordsPageComponent, { status: miStatus(), query: { consumer: 'nope' } });
    s.http.expectOne((r) => r.url.startsWith(`${MI_URL}/consumers`)).flush(ok(miConsumers()));
    s.http
      .expectOne((r) => r.url.startsWith(`${MI_URL}/regime-records/list`))
      .flush(refused('Unknown consumer key.', '-11'));
    await s.render();
    expect(s.el.textContent).toContain('Unknown consumer key.');
    expect(s.q('mi-rec-empty')).toBeNull();
  });
});
