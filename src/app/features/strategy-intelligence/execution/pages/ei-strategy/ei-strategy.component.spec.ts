import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';
import { ok, refused } from '@features/portfolio-intelligence/testing/pi-fixtures';
import {
  setupPi,
  teardown,
  type PiSetup,
} from '@features/portfolio-intelligence/testing/pi-testbed';

import { EiStrategyPageComponent } from './ei-strategy.component';
import { EI_URL, eiAnalysis, eiHealthInput } from '../../testing/execution-fixtures';

describe('EiStrategyPageComponent (decomposition + health input)', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<EiStrategyPageComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  it('nothing is read until a strategy and symbol are chosen', async () => {
    s = setupPi(EiStrategyPageComponent, { permissions: ['smx.read'] });
    await s.render();
    expect(s.q('ei-st-idle')).not.toBeNull();
    s.q('ei-st-load')!.click();
    await s.render();
    expect(s.el.textContent).toContain('symbol is required.');
  });

  it('deep link: decomposition (computed now) with the 95 % interval, exact sum and the health input', async () => {
    s = setupPi(EiStrategyPageComponent, {
      permissions: ['smx.read'],
      query: { strategyId: '42', symbol: 'EURUSD', paper: 'false' },
    });
    const dec = s.http.expectOne((r) => r.url.startsWith(`${EI_URL}/strategies/42/decomposition?`));
    expect(dec.request.url).toContain('symbol=EURUSD');
    expect(dec.request.url).not.toContain('paper=');
    dec.flush(ok(eiAnalysis()));
    s.http.expectOne(`${EI_URL}/strategies/42/health-input`).flush(ok([eiHealthInput()]));
    await s.render();
    expect(s.q('ei-dec-mat-excess')!.textContent).toContain('95 %');
    // the live analysis's own bars (`bars`)
    expect(s.q('ei-dec-mat-fills')!.textContent).toContain('≥ 40 (your organisation)');
    expect(s.q('ei-dec-reconciliation')!.textContent).toContain('add up exactly');
    expect(s.q('ei-st-health-61')!.textContent).toContain('execution deterioration');
  });

  it('#42: the headline never contradicts the evidence table — 34 comparable fills against ≥ 40 is not material', async () => {
    s = setupPi(EiStrategyPageComponent, {
      permissions: ['smx.read'],
      query: { strategyId: '42', symbol: 'EURUSD' },
    });
    s.http
      .expectOne((r) => r.url.startsWith(`${EI_URL}/strategies/42/decomposition?`))
      .flush(ok(eiAnalysis()));
    s.http.expectOne(`${EI_URL}/strategies/42/health-input`).flush(ok([eiHealthInput()]));
    await s.render();
    // the table: fills bar NOT met
    expect(s.q('ei-dec-mat-fills')!.querySelectorAll('td')[2].textContent!.trim()).toBe('no');
    // the headline comes from the same rows: no "material" chip above a missed bar
    expect(s.q('ei-dec-material')!.textContent).toContain('not material on these bars');
    expect(s.q('ei-dec-verdict-source')!.textContent).toContain('comparable fills 34 against ≥ 40');
    // the engine's recorded flag (material: true) is not hidden — the disagreement is said
    expect(s.q('ei-dec-verdict-disagrees')!.textContent).toContain(
      'recorded this analysis as material',
    );
  });

  it('#42 with every bar met: material in the headline and the table alike, no disagreement', async () => {
    s = setupPi(EiStrategyPageComponent, {
      permissions: ['smx.read'],
      query: { strategyId: '42', symbol: 'EURUSD' },
    });
    s.http
      .expectOne((r) => r.url.startsWith(`${EI_URL}/strategies/42/decomposition?`))
      .flush(ok(eiAnalysis({ comparableFills: 45 })));
    s.http.expectOne(`${EI_URL}/strategies/42/health-input`).flush(ok([]));
    await s.render();
    expect(s.q('ei-dec-mat-fills')!.querySelectorAll('td')[2].textContent!.trim()).toBe('yes');
    expect(s.q('ei-dec-material')!.textContent!.trim()).toBe('material');
    expect(s.q('ei-dec-verdict-disagrees')).toBeNull();
  });

  it('a strategy outside the organisation (-14) is not found; the health input is its own panel', async () => {
    s = setupPi(EiStrategyPageComponent, {
      permissions: ['smx.read'],
      query: { strategyId: '7', symbol: 'GBPUSD' },
    });
    s.http
      .expectOne((r) => r.url.startsWith(`${EI_URL}/strategies/7/decomposition?`))
      .flush(refused('Strategy not found', '-14'));
    s.http.expectOne(`${EI_URL}/strategies/7/health-input`).flush(ok([]));
    await s.render();
    expect(s.q('rs-panel-notFound')).not.toBeNull();
    expect(s.q('ei-st-health')!.textContent).toContain('No divergence analysis');
  });
});
