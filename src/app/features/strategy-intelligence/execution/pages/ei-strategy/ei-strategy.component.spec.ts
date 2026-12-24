import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';
import { RkMiniChartComponent } from '@shared/components/research-kit';
import { ok, refused, typeInto } from '@features/portfolio-intelligence/testing/pi-fixtures';
import {
  setupPiAsync,
  teardown,
  type PiSetup,
} from '@features/portfolio-intelligence/testing/pi-testbed';

import { EiStrategyPageComponent } from './ei-strategy.component';
import { EI_URL, eiAnalysis, eiHealthInput } from '../../testing/execution-fixtures';

const KIT_CHARTS = [RkMiniChartComponent];
const isDec = (id: number) => (r: { url: string }) =>
  r.url.startsWith(`${EI_URL}/strategies/${id}/decomposition?`);

describe('EiStrategyPageComponent (decomposition + health input; ids ei-sg-*)', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<EiStrategyPageComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  it('nothing is read until a strategy and symbol are chosen', async () => {
    s = await setupPiAsync(EiStrategyPageComponent, { permissions: ['smx.read'] }, KIT_CHARTS);
    await s.render();
    expect(s.q('ei-sg-idle')).not.toBeNull();
    s.q('ei-sg-load')!.click();
    await s.render();
    expect(s.el.textContent).toContain('symbol is required.');
  });

  it('deep link: decomposition (computed now) with the 95 % interval, exact sum, reconciled verdict and the health input', async () => {
    s = await setupPiAsync(
      EiStrategyPageComponent,
      { permissions: ['smx.read'], query: { strategyId: '42', symbol: 'EURUSD', paper: 'false' } },
      KIT_CHARTS,
    );
    const dec = s.http.expectOne(isDec(42));
    expect(dec.request.url).toContain('symbol=EURUSD');
    expect(dec.request.url).not.toContain('paper=');
    dec.flush(ok(eiAnalysis()));
    s.http.expectOne(`${EI_URL}/strategies/42/health-input`).flush(ok([eiHealthInput()]));
    await s.render();
    expect(s.el.querySelector('h2')!.textContent).toContain('Strategy #42 · EURUSD · Live');
    expect(s.q('ei-dec-mat-excess')!.textContent).toContain('95 %');
    // the live analysis's own bars (`bars`)
    expect(s.q('ei-dec-mat-fills')!.textContent).toContain('≥ 40 (your organisation)');
    // the headline is reconciled with the evidence: persistent is NOT explained by the organisation's 40-fill bar
    const persistent = s.q('ei-dec-check-persistent')!.textContent!;
    expect(persistent).toContain('not explained by the recorded bars');
    expect(persistent).toContain('engine floor');
    expect(s.q('ei-dec-check-material')!.textContent).toContain('Decided by the excess bar');
    expect(s.q('ei-dec-reconciliation')!.textContent).toContain('add up exactly');
    // the KPI strip: pips per fill = Σ of the components' pips (0.8 + 0.1 + 0.4 + 1.2)
    expect(s.q('ei-sg-window')!.textContent).toContain('2.50');
    expect(s.q('ei-sg-window')!.textContent).toContain('34 of 37');
    expect(s.q('ei-sg-health-61')!.textContent).toContain('execution deterioration');
    expect(s.q('ei-sg-replay-link')!.getAttribute('href')).toContain('/replay?strategyId=42');
    // two segmented chart views on one chart: never two y-axes
    expect(s.el.querySelectorAll('app-chart-card').length).toBe(1);
  });

  it('the rail links into SX-2 for this strategy: regime labels over the analysed window at the applied as-of', async () => {
    s = await setupPiAsync(
      EiStrategyPageComponent,
      {
        permissions: ['smx.read'],
        query: { strategyId: '42', symbol: 'EURUSD', asOf: '2026-12-20T12:00:00.000Z' },
      },
      KIT_CHARTS,
    );
    s.http.expectOne(isDec(42)).flush(ok(eiAnalysis()));
    s.http
      .expectOne((r) => r.url.startsWith(`${EI_URL}/strategies/42/health-input`))
      .flush(ok([eiHealthInput()]));
    await s.render();
    const rec = s.q('ei-sg-market-records')!.getAttribute('href')!;
    expect(rec).toContain('/strategy-intelligence/market/records?');
    expect(rec).toContain('strategyId=42');
    expect(rec).toContain('symbol=EURUSD');
    expect(rec).toContain('from=');
    expect(rec).toContain('to=');
    expect(rec).toContain('asOf=2026-12-20T12:00:00.000Z');
    expect(s.q('ei-sg-market-declines')!.getAttribute('href')).toContain(
      '/strategy-intelligence/market/declines?strategyId=42',
    );
    expect(s.q('ei-sg-market-comparisons')!.getAttribute('href')).toContain(
      '/strategy-intelligence/market/comparisons?strategyId=42',
    );
  });

  it('the venue control sends paper=true; Decompose writes nothing but the URL', async () => {
    s = await setupPiAsync(EiStrategyPageComponent, { permissions: ['smx.read'] }, KIT_CHARTS);
    await s.render();
    typeInto(s.q('ei-sg-strategy'), '42');
    typeInto(s.q('ei-sg-symbol'), 'eurusd');
    await s.render();
    (s.q('ei-sg-paper-paper') as HTMLButtonElement).click();
    await s.render();
    s.q('ei-sg-load')!.click();
    await s.render();
    const dec = s.http.expectOne(isDec(42));
    expect(dec.request.url).toContain('paper=true');
    expect(dec.request.url).toContain('symbol=EURUSD');
    dec.flush(ok(eiAnalysis({ isPaperAccount: true })));
    s.http.expectOne(`${EI_URL}/strategies/42/health-input`).flush(ok([]));
    await s.render();
  });

  it('#42: the headline never contradicts the evidence table — 34 comparable fills against ≥ 40 is not material', async () => {
    s = await setupPiAsync(
      EiStrategyPageComponent,
      { permissions: ['smx.read'], query: { strategyId: '42', symbol: 'EURUSD' } },
      KIT_CHARTS,
    );
    s.http.expectOne(isDec(42)).flush(ok(eiAnalysis()));
    s.http.expectOne(`${EI_URL}/strategies/42/health-input`).flush(ok([eiHealthInput()]));
    await s.render();
    // the evidence (meters, kit markup): fills bar NOT met
    expect(s.q('ei-dec-mat-fills')!.textContent).toContain('Not met');
    // the headline comes from the same rows: no "material" chip above a missed bar
    expect(s.q('ei-dec-material')!.textContent).toContain('not material on these bars');
    expect(s.q('ei-dec-verdict-source')!.textContent).toContain('comparable fills 34 against ≥ 40');
    // the engine's recorded flag (material: true) is not hidden — the disagreement is said
    expect(s.q('ei-dec-verdict-disagrees')!.textContent).toContain(
      'recorded this analysis as material',
    );
  });

  it('#42 with every bar met: material in the headline and the table alike, no disagreement', async () => {
    s = await setupPiAsync(
      EiStrategyPageComponent,
      { permissions: ['smx.read'], query: { strategyId: '42', symbol: 'EURUSD' } },
      KIT_CHARTS,
    );
    s.http.expectOne(isDec(42)).flush(ok(eiAnalysis({ comparableFills: 45 })));
    s.http.expectOne(`${EI_URL}/strategies/42/health-input`).flush(ok([]));
    await s.render();
    const fills = s.q('ei-dec-mat-fills')!.textContent!;
    expect(fills).toContain('Met');
    expect(fills).not.toContain('Not met');
    // the chip's visible word (rk-chip also carries a glyph and a screen-reader tone word)
    expect(s.q('ei-dec-material')!.querySelector('.v')!.textContent!.trim()).toBe('material');
    expect(s.q('ei-dec-verdict-disagrees')).toBeNull();
  });

  it('a strategy outside the organisation (-14) reads hidden; the health input is its own panel', async () => {
    s = await setupPiAsync(
      EiStrategyPageComponent,
      { permissions: ['smx.read'], query: { strategyId: '7', symbol: 'GBPUSD' } },
      KIT_CHARTS,
    );
    s.http.expectOne(isDec(7)).flush(refused('Strategy not found', '-14'));
    s.http.expectOne(`${EI_URL}/strategies/7/health-input`).flush(ok([]));
    await s.render();
    expect(s.q('rk-state-hidden')).not.toBeNull();
    expect(s.q('ei-sg-health')!.textContent).toContain('No divergence analysis');
  });
});
