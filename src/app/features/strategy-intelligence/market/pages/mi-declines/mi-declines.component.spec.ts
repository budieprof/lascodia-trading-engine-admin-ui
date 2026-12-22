import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';
import { ok, paged } from '@features/portfolio-intelligence/testing/pi-fixtures';
import { teardown, type PiSetup } from '@features/portfolio-intelligence/testing/pi-testbed';

import { MiDeclinesPageComponent } from './mi-declines.component';
import { MI_URL, miDeclines, miStatus } from '../../testing/market-fixtures';
import { setupMi } from '../../testing/market-testbed';

describe('MiDeclinesPageComponent (SX-2 decline attribution)', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<MiDeclinesPageComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  it('all five diagnoses, never red; the version change shown; "as known now" with a carried as-of not applied', async () => {
    s = await setupMi(MiDeclinesPageComponent, {
      status: miStatus(),
      query: { strategyId: '42', asOf: '2026-12-01T00:00:00Z' },
    });
    const req = s.http.expectOne((r) => r.url.startsWith(`${MI_URL}/decline-flags/list`));
    expect(req.request.url).toContain('strategyId=42');
    expect(req.request.url).not.toContain('asOf');
    req.flush(ok(paged(miDeclines(), 5, 1, 20)));
    await s.render();
    expect(s.q('mi-dec-diag-3')!.textContent).toContain('The detector, not the strategy');
    expect(s.q('mi-dec-diag-3')!.querySelector('.t-bad')).toBeNull();
    expect(s.el.querySelectorAll('[data-testid="mi-dec-table"] .t-bad')).toHaveLength(0);
    expect(s.q('mi-dec-row-3')!.textContent).toContain('version change');
    expect(s.q('mi-dec-kpi-detector')!.textContent).toContain('1');
    expect(s.q('mi-asof-now-only')!.textContent).toContain('As known now');
    expect(s.q('mi-asof-ignored')!.textContent).toContain('not applied here');
    expect(s.q('mi-dec-link-3')!.getAttribute('href')).toBe('/strategy-intelligence/market/declines/3');
  });
});
