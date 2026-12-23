import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';
import { RkMiniChartComponent } from '@shared/components/research-kit';
import { ok, paged, refused } from '@features/portfolio-intelligence/testing/pi-fixtures';
import {
  setupPiAsync,
  teardown,
  type PiSetup,
  type PiSetupOptions,
} from '@features/portfolio-intelligence/testing/pi-testbed';

import { EiDivergencePageComponent } from './ei-divergence.component';
import { EI_URL, eiDivergence, eiDivergenceDetail } from '../../testing/execution-fixtures';

const KIT_CHARTS = [RkMiniChartComponent];
const isHistory = (r: { url: string }) => r.url.startsWith(`${EI_URL}/divergences/list`);
const setup = (o: PiSetupOptions) => setupPiAsync(EiDivergencePageComponent, o, KIT_CHARTS);

describe('EiDivergencePageComponent (FR-X19 / FR-X20)', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<EiDivergencePageComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  it('materiality against its bars, exact reconciliation, hypothetical rates, the route to the RI question', async () => {
    s = await setup({ permissions: ['smx.read'], params: { id: '61' } });
    s.http.expectOne(`${EI_URL}/divergences/61`).flush(ok(eiDivergenceDetail()));
    const history = s.http.expectOne(isHistory);
    expect(history.request.url).toContain('strategyId=42');
    expect(history.request.url).not.toContain('latestOnly');
    // the same venue, by the engine's filter (UX gaps 2026-12-23)
    expect(history.request.url).toContain('venue=live');
    history.flush(
      ok(
        paged([
          eiDivergence({ id: 58, knownAtUtc: '2026-12-15T00:00:00Z', excessRatio: 0.3 }),
          eiDivergence(),
        ]),
      ),
    );
    await s.render();
    expect(s.q('ei-dec-class')!.textContent).toContain('Economic change');
    expect(s.q('ei-dec-mat-excess')!.textContent).toContain('66.7 %');
    expect(s.q('ei-dec-mat-excess')!.textContent).toContain('> 25 %');
    expect(s.q('ei-dec-mat-fills')!.textContent).toContain('34');
    // the bars THIS analysis used, with their source (the organisation raised fills to 40)
    expect(s.q('ei-dec-mat-excess')!.textContent).toContain('plan default');
    expect(s.q('ei-dec-mat-fills')!.textContent).toContain('≥ 40 (your organisation)');
    expect(s.q('ei-dec-mat-sessions')!.textContent).toContain('≥ 5 (platform setting)');
    expect(s.q('ei-dec-bars-note')!.textContent).not.toContain('predates');
    // every piece of evidence links: order chains and chain revisions as known then
    const orders = [...s.q('ei-dd-chain-orders')!.querySelectorAll('a')].map((a) =>
      a.getAttribute('href'),
    );
    expect(orders[0]).toContain('/strategy-intelligence/execution/chains/9001');
    expect(orders[0]).toContain('asOf=');
    const revisions = [...s.q('ei-dd-chain-revisions')!.querySelectorAll('a')].map((a) =>
      a.getAttribute('href'),
    );
    expect(revisions[0]).toContain('/strategy-intelligence/execution/chains/by-id/501');
    expect(s.q('ei-dec-reconciliation')!.textContent).toContain('add up exactly');
    expect(s.q('ei-dec-reconciliation')!.textContent).toContain('0.0001');
    expect(s.q('ei-dec-rate-Rejection')!.textContent).toContain('hypothetical');
    expect(s.q('ei-dec-rate-PartialFill')!.textContent).toContain('1 of 40');
    // the rates are not cost components
    expect(s.q('ei-dec-components')!.textContent).not.toContain('Rejection');
    const q = s.q('ei-route-question')!.querySelector('a')!;
    expect(q.getAttribute('href')).toBe('/research-studio/intelligence/questions/141');
    // the headline reconciles with its evidence: 34 comparable fills < 40 (your organisation), yet persistent
    expect(s.q('ei-dec-check-persistent')!.textContent).toContain(
      'not explained by the recorded bars',
    );
    expect(s.q('ei-dec-check-persistent')!.textContent).toContain('your organisation');
    // separate labelled counts: all fills from the evidence, comparable fills from the row
    expect(s.q('ei-dd-summary')!.textContent).toContain('all fills in the window');
    expect(s.q('ei-dd-summary')!.textContent).toContain('every component known on both sides');
    // links back to the strategy, the SX-4 dossier and SX-6
    const hrefs = [...s.el.querySelectorAll('a')].map((a) => a.getAttribute('href'));
    expect(hrefs).toContain('/strategies/42');
    expect(hrefs).toContain('/strategy-intelligence/dossier/strategies/42');
    expect(hrefs).toContain('/strategy-intelligence/investigations/strategies/42');
    expect(s.q('ei-dd-replay')!.getAttribute('href')).toContain('/replay?strategyId=42');
    expect(s.q('ei-dd-decompose')!.getAttribute('href')).toContain('from=');
    // the history chart and its table
    expect(s.q('ei-dd-history')).not.toBeNull();
    expect(s.el.querySelectorAll('app-chart-card').length).toBe(2);
  });

  it('the rail links into SX-2 exactly: the regime record by its classification key, filtered by account and signal', async () => {
    s = await setup({ permissions: ['smx.read'], params: { id: '61' } });
    s.http.expectOne(`${EI_URL}/divergences/61`).flush(ok(eiDivergenceDetail()));
    s.http.expectOne(isHistory).flush(ok(paged([eiDivergence()])));
    await s.render();
    const rec = s.q('ei-dv-market-records')!.getAttribute('href')!;
    expect(rec).toContain('/strategy-intelligence/market/records?');
    expect(rec).toContain('strategyId=42');
    // gaps round 2: every chain shares one account, signal and classification key — the link names them
    expect(rec).toContain('tradingAccountId=7');
    expect(rec).toContain('tradeSignalId=3101');
    expect(rec).toContain('classificationKey=EURUSD%7CH1%7C7781');
    expect(rec).toContain('asOf=');
    // an exact link needs no window and no "approximate" note
    expect(rec).not.toContain('from=');
    expect(s.q('ei-dv-market-records')!.textContent).toContain(
      'The regime record its decisions used',
    );
    expect(s.q('ei-dv-market-records-note')).toBeNull();
    expect(s.q('ei-dv-market-declines')!.getAttribute('href')).toContain(
      '/strategy-intelligence/market/declines?strategyId=42',
    );
    expect(s.q('ei-dv-market-comparisons')!.getAttribute('href')).toContain(
      '/strategy-intelligence/market/comparisons?tradingAccountId=7&strategyId=42',
    );
  });

  it('without a single classification key the rail falls back to the window link and says why', async () => {
    s = await setup({ permissions: ['smx.read'], params: { id: '61' } });
    s.http.expectOne(`${EI_URL}/divergences/61`).flush(
      ok(
        eiDivergenceDetail({
          divergence: eiDivergence({
            tradingAccountId: null,
            tradingAccountIds: [7, 9],
            tradeSignalId: null,
            tradeSignalIds: [3101, 3102],
            classificationKey: null,
            classificationKeys: ['EURUSD|H1|7781', 'EURUSD|H1|7790'],
          }),
        }),
      ),
    );
    s.http.expectOne(isHistory).flush(ok(paged([eiDivergence()])));
    await s.render();
    const rec = s.q('ei-dv-market-records')!.getAttribute('href')!;
    expect(rec).toContain('strategyId=42');
    expect(rec).toContain('symbol=EURUSD');
    expect(rec).toContain('from=2026-10-22T00:00:00Z');
    expect(rec).toContain('to=2026-12-21T00:00:00Z');
    // several accounts / signals / keys: none is guessed onto the link
    expect(rec).not.toContain('tradingAccountId');
    expect(rec).not.toContain('tradeSignalId');
    expect(rec).not.toContain('classificationKey');
    const note = s.q('ei-dv-market-records-note')!.textContent!;
    expect(note).toContain('Approximate');
    expect(note).toContain('its chains span 2 classifications');
    expect(note).toContain('its chains span 2 trading accounts');
    expect(note).toContain('its chains span 2 trade signals');
    expect(s.q('ei-dv-market-comparisons')!.getAttribute('href')).not.toContain('tradingAccountId');
    expect(s.q('ei-dv-market-comparisons-note')!.textContent).toContain('Every account');
  });

  it('an older engine that sends no links: the window link, noted as approximate (never guessed)', async () => {
    s = await setup({ permissions: ['smx.read'], params: { id: '61' } });
    const old = eiDivergence();
    for (const k of [
      'tradingAccountId',
      'tradingAccountIds',
      'tradeSignalId',
      'tradeSignalIds',
      'classificationKey',
      'classificationKeys',
    ] as const)
      delete old[k];
    s.http.expectOne(`${EI_URL}/divergences/61`).flush(ok(eiDivergenceDetail({ divergence: old })));
    s.http.expectOne(isHistory).flush(ok(paged([eiDivergence()])));
    await s.render();
    expect(s.q('ei-dv-market-records')!.getAttribute('href')).toContain(
      'from=2026-10-22T00:00:00Z',
    );
    expect(s.q('ei-dv-market-records-note')!.textContent).toContain(
      'the engine sent no classifications for its chains',
    );
  });

  it('a divergence written before the bars field says so and judges nothing itself', async () => {
    s = await setup({ permissions: ['smx.read'], params: { id: '61' } });
    s.http.expectOne(`${EI_URL}/divergences/61`).flush(
      ok(
        eiDivergenceDetail({
          divergence: eiDivergence({ thresholds: null, evidence: { chainIds: [501] } }),
        }),
      ),
    );
    s.http.expectOne(isHistory).flush(ok(paged([])));
    await s.render();
    expect(s.q('ei-dec-mat-fills')!.textContent).toContain('not recorded');
    expect(s.q('ei-dec-mat-fills')!.textContent).toContain('unknown');
    expect(s.q('ei-dec-bars-note')!.textContent).toContain('predates');
  });

  it('components that do not add up are flagged, never hidden', async () => {
    s = await setup({ permissions: ['smx.read'], params: { id: '61' } });
    s.http.expectOne(`${EI_URL}/divergences/61`).flush(
      ok(
        eiDivergenceDetail({
          divergence: eiDivergence({
            realisedCostPerFill: 0.0003,
            classification: 'WithinAssumption',
            routeId: null,
          }),
          route: null,
        }),
      ),
    );
    s.http.expectOne(isHistory).flush(ok(paged([])));
    await s.render();
    expect(s.q('ei-dec-reconciliation')!.textContent).toContain('do NOT add up');
    expect(s.q('ei-dd-route-notRouted')!.textContent).toContain('Not routed');
  });

  it('a routable divergence whose route names hidden research: route withheld → hidden from you or does not exist', async () => {
    s = await setup({ permissions: ['smx.read'], params: { id: '61' } });
    s.http
      .expectOne(`${EI_URL}/divergences/61`)
      .flush(ok(eiDivergenceDetail({ divergence: eiDivergence({ routeId: null }), route: null })));
    s.http.expectOne(isHistory).flush(ok(paged([])));
    await s.render();
    expect(s.q('ei-dd-route-hidden')!.textContent).toContain('hidden from you or does not exist');
    expect(s.q('ei-dd-route-notRouted')).toBeNull();
    expect(s.q('ei-route-question')).toBeNull();
  });

  it('another organisation’s id (-14) reads hidden (no Retry, no history call)', async () => {
    s = await setup({ permissions: ['smx.read'], params: { id: '99' } });
    s.http
      .expectOne(`${EI_URL}/divergences/99`)
      .flush(refused('Execution divergence not found', '-14'));
    await s.render();
    s.http.expectNone(isHistory);
    expect(s.q('rk-state-hidden')!.textContent).toContain('Hidden from you or does not exist');
  });
});
