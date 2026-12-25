import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';
import { ok, paged } from '@features/portfolio-intelligence/testing/pi-fixtures';
import { teardown, type PiSetup } from '@features/portfolio-intelligence/testing/pi-testbed';

import { MiDetectorErrorsPageComponent } from './mi-detector-errors.component';
import {
  MI_URL,
  MI_V2,
  miDetectorErrors,
  miStatus,
  miVersions,
} from '../../testing/market-fixtures';
import { setupMi } from '../../testing/market-testbed';

describe('MiDetectorErrorsPageComponent (SX-2 detector error history)', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<MiDetectorErrorsPageComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  it('one version: header from its row (exact match), judgements right / wrong / unscorable with the reason', async () => {
    s = await setupMi(MiDetectorErrorsPageComponent, {
      status: miStatus(),
      query: { version: MI_V2, symbol: 'EURUSD' },
    });
    s.http.expectOne(`${MI_URL}/classifier-versions`).flush(ok(miVersions()));
    const req = s.http.expectOne((r) => r.url.startsWith(`${MI_URL}/detector-errors/list`));
    expect(req.request.url).toContain('classifierVersion=Configurable%2F3%23a1b2c3d4');
    expect(req.request.url).toContain('symbol=EURUSD');
    req.flush(ok(paged(miDetectorErrors())));
    await s.render();
    expect(s.q('mi-errors-title')!.textContent).toContain(MI_V2);
    expect(s.q('mi-errors-rate')!.textContent).toContain('6 of 50 scorable');
    expect(s.q('mi-err-row-71')!.textContent).toContain('wrong');
    expect(s.q('mi-err-row-72')!.textContent).toContain('right');
    expect(s.q('mi-err-realised-73')!.textContent).toContain('unscorable');
    expect(s.q('mi-err-realised-73')!.textContent).toContain('fewer than 3 bars');
    // "Used by" opens exactly that classification's records (gap G3), never an approximate window.
    const used = s.q('mi-err-used-by-71')!.getAttribute('href')!;
    expect(used).toContain('/strategy-intelligence/market/records?classificationKey=');
    expect(used).not.toContain('from=');
    expect(s.el.textContent).not.toContain('near this classification');
  });

  it('the G3 filters from the URL reach the engine: classification, predicted / realised, and what an account used', async () => {
    s = await setupMi(MiDetectorErrorsPageComponent, {
      status: miStatus(),
      query: {
        classificationKey: 'k|EURUSD|H1|1',
        regime: 'Trending',
        realised: 'Ranging',
        tradingAccountId: '7',
      },
    });
    const req = s.http.expectOne((r) => r.url.startsWith(`${MI_URL}/detector-errors/list`));
    expect(req.request.url).toContain('classificationKey=k%7CEURUSD%7CH1%7C1');
    expect(req.request.url).toContain('regime=Trending');
    expect(req.request.url).toContain('realised=Ranging');
    expect(req.request.url).toContain('tradingAccountId=7');
    req.flush(ok(paged([])));
  });

  it('no version param: "All versions", no version summary read', async () => {
    s = await setupMi(MiDetectorErrorsPageComponent, { status: miStatus() });
    s.http
      .expectOne((r) => r.url.startsWith(`${MI_URL}/detector-errors/list`))
      .flush(ok(paged([])));
    await s.render();
    expect(s.q('mi-errors-title')!.textContent).toContain('All versions');
    expect(s.q('rs-panel-empty')!.textContent).toContain('No judgements in this window');
  });
});
