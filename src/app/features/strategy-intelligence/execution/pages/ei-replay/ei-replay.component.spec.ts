import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';
import { RkMiniChartComponent } from '@shared/components/research-kit';
import { ok, refused, typeInto } from '@features/portfolio-intelligence/testing/pi-fixtures';
import {
  setupPiAsync,
  teardown,
  type PiSetup,
} from '@features/portfolio-intelligence/testing/pi-testbed';

import { EiReplayPageComponent } from './ei-replay.component';
import { EI_URL, eiReplay } from '../../testing/execution-fixtures';

describe('EiReplayPageComponent (cost-only replay, writes nothing)', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<EiReplayPageComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  it('says it is a dry run; validates in place; posts the body; checks the decomposition exactly', async () => {
    s = await setupPiAsync(EiReplayPageComponent, { permissions: ['smx.read'] }, [
      RkMiniChartComponent,
    ]);
    await s.render();
    expect(s.q('ei-rp-dry-run')!.textContent).toContain('writes nothing');
    s.q('ei-rp-run')!.click();
    await s.render();
    expect(s.el.textContent).toContain('symbol is required.');
    typeInto(s.q('ei-rp-strategy'), '42');
    typeInto(s.q('ei-rp-symbol'), 'eurusd');
    await s.render();
    s.q('ei-rp-run')!.click();
    await s.render();
    const post = s.http.expectOne(
      (r) => r.method === 'POST' && r.url === `${EI_URL}/replays/cost-assumptions`,
    );
    expect(post.request.body).toEqual({
      strategyId: 42,
      symbol: 'EURUSD',
      from: null,
      to: null,
      earlierBacktestRunId: null,
      updatedBacktestRunId: null,
      asOf: null,
    });
    post.flush(ok(eiReplay()));
    await s.render();
    expect(s.q('ei-rp-sides')!.textContent).toContain('Realised execution costs');
    expect(s.q('ei-rp-delta-Commission')!.textContent).toContain('0.04');
    expect(s.q('ei-rp-check')!.textContent).toContain('decomposed exactly');
    expect(s.q('ei-rp-check')!.textContent).toContain('-0.12');
    // the sides are transposed (figures × earlier / updated / change), units in the headers
    expect(s.q('ei-rp-sides')!.textContent).toContain('Commission');
    expect(s.el.textContent).toContain('The two sides (R)');
    expect(s.el.textContent).toContain('Cost change');
    expect(s.el.querySelectorAll('app-chart-card').length).toBe(1);
    expect(s.el.querySelector('h2')!.textContent).toContain('Strategy #42 · EURUSD');
    expect([...s.el.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toContain(
      '/strategies/42',
    );
  });

  it('nothing to replay (-14) is its own state in the engine’s words; the deep link prefills the window', async () => {
    s = await setupPiAsync(
      EiReplayPageComponent,
      {
        permissions: ['smx.read'],
        query: {
          strategyId: '42',
          symbol: 'EURUSD',
          from: '2026-10-22T00:00:00Z',
          to: '2026-12-21T00:00:00Z',
        },
      },
      [RkMiniChartComponent],
    );
    await s.render();
    s.q('ei-rp-run')!.click();
    await s.render();
    const post = s.http.expectOne((r) => r.method === 'POST');
    // the window came from the deep link
    expect(post.request.body.from).toBe('2026-10-22T00:00:00.000Z');
    post.flush(refused('Nothing to replay', '-14'));
    await s.render();
    expect(s.q('rk-state-hidden')!.textContent).toContain('Nothing to replay');
  });

  it('the cost-model pickers list the picked strategy’s backtest runs; a picked run goes in the body', async () => {
    s = await setupPiAsync(
      EiReplayPageComponent,
      { permissions: ['smx.read', 'strategies.read'] },
      [RkMiniChartComponent],
    );
    await s.render();
    typeInto(s.q('ei-rp-strategy'), '42');
    typeInto(s.q('ei-rp-symbol'), 'EURUSD');
    await s.render();
    expect(s.q('ei-rp-earlier-note')!.textContent).toContain("strategy #42's runs");
    const earlier = s.q('ei-rp-earlier') as HTMLInputElement;
    earlier.dispatchEvent(new Event('focus'));
    await s.render();
    const list = s.http.expectOne(
      (r) => r.url === 'http://test/api/v1/lascodia-trading-engine/backtest/list',
    );
    expect(list.request.body.filter).toEqual({ strategyId: 42 });
    list.flush(
      ok({
        data: [
          {
            id: 880,
            strategyId: 42,
            symbol: 'EURUSD',
            timeframe: 'H1',
            fromDate: '2026-01-01T00:00:00Z',
            toDate: '2026-06-30T00:00:00Z',
            status: 'Completed',
          },
          {
            id: 881,
            strategyId: 42,
            symbol: 'EURUSD',
            timeframe: 'H1',
            fromDate: '2026-07-01T00:00:00Z',
            toDate: '2026-11-30T00:00:00Z',
            status: 'Completed',
          },
        ],
        pager: {
          totalItemCount: 2,
          currentPage: 1,
          itemCountPerPage: 50,
          pageNo: 1,
          pageSize: 50,
          filter: null,
        },
      }),
    );
    await s.render();
    expect(s.q('ei-rp-earlier-option-880')!.textContent).toContain('2026-01-01 – 2026-06-30 (UTC)');
    earlier.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
    earlier.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await s.render();
    expect(earlier.value).toBe('881');
    typeInto(s.q('ei-rp-updated'), '#880');
    await s.render();
    s.q('ei-rp-run')!.click();
    await s.render();
    const post = s.http.expectOne(
      (r) => r.method === 'POST' && r.url === `${EI_URL}/replays/cost-assumptions`,
    );
    expect(post.request.body.earlierBacktestRunId).toBe(881);
    expect(post.request.body.updatedBacktestRunId).toBe(880);
    post.flush(ok(eiReplay()));
    await s.render();
  });
});
