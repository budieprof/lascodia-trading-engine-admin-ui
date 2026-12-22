import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';
import { ok, paged, typeInto } from '@features/portfolio-intelligence/testing/pi-fixtures';
import {
  setupPi,
  teardown,
  type PiSetup,
} from '@features/portfolio-intelligence/testing/pi-testbed';

import { EiChainsPageComponent } from './ei-chains.component';
import { EI_URL, eiChain, eiRejectedChain } from '../../testing/execution-fixtures';

describe('EiChainsPageComponent', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<EiChainsPageComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  it('lists chains; a rejection has no fill (no cost), a filled order its realised total', async () => {
    s = setupPi(EiChainsPageComponent, { permissions: ['smx.read'] });
    s.http
      .expectOne((r) => r.url.startsWith(`${EI_URL}/chains/list`))
      .flush(ok(paged([eiChain(), eiRejectedChain()])));
    await s.render();
    expect(s.q('ei-ch-row-9001')!.textContent).toContain('0.00017');
    expect(s.q('ei-ch-row-9002')!.textContent).toContain('no fill');
    expect(s.q('ei-ch-row-9002')!.textContent).toContain('unknown');
    expect(s.q('ei-ch-row-9001')!.querySelector('a')!.getAttribute('href')).toContain(
      '/strategy-intelligence/execution/chains/9001',
    );
  });

  it('filters by strategy (deep link) and outcome; a malformed id is refused without a call', async () => {
    s = setupPi(EiChainsPageComponent, { permissions: ['smx.read'], query: { strategyId: '42' } });
    const first = s.http.expectOne((r) => r.url.startsWith(`${EI_URL}/chains/list`));
    expect(first.request.url).toContain('strategyId=42');
    first.flush(ok(paged([])));
    await s.render();
    expect(s.q('rs-panel-empty')).not.toBeNull();
    typeInto(s.q('ei-ch-strategy'), 'x');
    await s.render();
    s.fixture.componentInstance.apply();
    await s.render();
    expect(s.el.textContent).toContain('positive whole number');
  });

  it('the venue filter sends venue=paper|live; omitted means both', async () => {
    s = setupPi(EiChainsPageComponent, { permissions: ['smx.read'], query: { venue: 'paper' } });
    const first = s.http.expectOne((r) => r.url.startsWith(`${EI_URL}/chains/list`));
    expect(first.request.url).toContain('venue=paper');
    first.flush(ok(paged([])));
    await s.render();
    s.fixture.componentInstance.venue = '';
    s.fixture.componentInstance.apply();
    const both = s.http.expectOne((r) => r.url.startsWith(`${EI_URL}/chains/list`));
    expect(both.request.url).not.toContain('venue=');
    both.flush(ok(paged([])));
    await s.render();
  });
});
