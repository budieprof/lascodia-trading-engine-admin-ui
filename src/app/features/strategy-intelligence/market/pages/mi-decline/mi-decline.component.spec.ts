import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';
import { ok, refused } from '@features/portfolio-intelligence/testing/pi-fixtures';
import { teardown, type PiSetup } from '@features/portfolio-intelligence/testing/pi-testbed';

import { MiDeclinePageComponent } from './mi-decline.component';
import { MI_URL, miDecline, miStatus } from '../../testing/market-fixtures';
import { setupMi } from '../../testing/market-testbed';

describe('MiDeclinePageComponent (SX-2 one decline flag)', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<MiDeclinePageComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  it('the diagnosis in words, every count, the thresholds, the version change and the related records', async () => {
    s = await setupMi(MiDeclinePageComponent, { status: miStatus(), params: { id: '3' } });
    s.http.expectOne(`${MI_URL}/decline-flags/3`).flush(ok(miDecline()));
    await s.render();
    expect(s.q('mi-decline-title')!.textContent).toContain('The detector, not the strategy');
    expect(s.q('mi-decline-kpi-err')!.textContent).toContain('18 % → 42 %');
    expect(s.q('mi-decline-count-trades')!.textContent).toContain('64');
    expect(s.q('mi-decline-count-rate')!.textContent).toContain('18 % of 58 scorable');
    expect(s.q('mi-decline-thresholds')!.textContent).toContain('−0.25');
    expect(s.q('mi-decline-version')!.textContent).toContain('Configurable/2#9f2c11aa');
    expect(s.q('mi-decline-dossier')!.getAttribute('href')).toBe(
      '/strategy-intelligence/dossier/strategies/42',
    );
    expect(s.q('mi-decline-records')!.getAttribute('href')).toContain('strategyId=42');
    expect(s.q('mi-decline-hints')!.textContent).toContain('treat the detector');
    expect(s.el.textContent).not.toContain('as known now');
    expect(s.el.textContent).toContain('EURUSD breakout (#42)');
  });

  it('as of a time: the as-of goes to the engine; a flag written later reads hidden', async () => {
    s = await setupMi(MiDeclinePageComponent, {
      status: miStatus(),
      params: { id: '3' },
      query: { asOf: '2026-12-01T00:00:00.000Z' },
    });
    s.http
      .expectOne(`${MI_URL}/decline-flags/3?asOf=2026-12-01T00%3A00%3A00.000Z`)
      .flush(refused('Decline flag not found', '-14'));
    await s.render();
    expect(s.q('mi-dec-hidden')!.textContent).toContain('written after the as-of you chose');
  });

  it('-14 is hidden from you or does not exist', async () => {
    s = await setupMi(MiDeclinePageComponent, { status: miStatus(), params: { id: '99' } });
    s.http.expectOne(`${MI_URL}/decline-flags/99`).flush(refused('Decline flag not found', '-14'));
    await s.render();
    expect(s.q('mi-dec-hidden')!.textContent).toContain('Hidden from you or does not exist');
  });
});
