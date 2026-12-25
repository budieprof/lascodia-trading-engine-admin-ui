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

  it('all five diagnoses, never red; engine totals (not the page); engine names; the as-of sent to the engine', async () => {
    s = await setupMi(MiDeclinesPageComponent, {
      status: miStatus(),
      query: { strategyId: '42', asOf: '2026-12-01T00:00:00.000Z' },
    });
    const totals = s.http.expectOne((r) => r.url.startsWith(`${MI_URL}/decline-flags/totals`));
    expect(totals.request.url).toContain('strategyId=42');
    expect(totals.request.url).toContain('asOf=2026-12-01T00%3A00%3A00.000Z');
    totals.flush(
      ok({
        total: 57,
        byDiagnosis: {
          DetectorError: 21,
          StrategyFailure: 14,
          Both: 9,
          Indeterminate: 8,
          NoDecline: 5,
        },
        withVersionChange: 6,
        asOfUtc: '2026-12-01T00:00:00Z',
      }),
    );
    const req = s.http.expectOne((r) => r.url.startsWith(`${MI_URL}/decline-flags/list`));
    expect(req.request.url).toContain('strategyId=42');
    expect(req.request.url).toContain('asOf=2026-12-01T00%3A00%3A00.000Z');
    req.flush(ok(paged(miDeclines(), 57, 1, 20)));
    await s.render();
    expect(s.q('mi-dec-diag-3')!.textContent).toContain('The detector, not the strategy');
    expect(s.q('mi-dec-diag-3')!.querySelector('.t-bad')).toBeNull();
    expect(s.el.querySelectorAll('[data-testid="mi-dec-table"] .t-bad')).toHaveLength(0);
    expect(s.q('mi-dec-row-3')!.textContent).toContain('version change');
    // The KPI strip is the engine's totals over every flag, never a count of the five rows shown.
    expect(s.q('mi-dec-kpi-detector')!.textContent).toContain('21');
    expect(s.q('mi-dec-kpi-detector')!.closest('li')!.textContent).toContain('of 57 flags');
    expect(s.q('mi-dec-kpi-version')!.textContent).toContain('6');
    expect(s.el.textContent).not.toContain('on this page');
    // Strategy names come from the engine: named, withheld and not found are told apart; no "Strategy #id" fallback.
    expect(s.q('mi-dec-strategy-3')!.textContent).toContain('EURUSD breakout (#42)');
    expect(s.q('mi-dec-strategy-4')!.textContent).toContain('#43 · name withheld');
    expect(s.q('mi-dec-strategy-6')!.textContent).toContain('#45 · strategy not found');
    expect(s.el.textContent).not.toContain('Strategy #');
    expect(s.q('mi-asof-active')!.textContent).toContain('Viewing as known at');
    expect(s.el.textContent).not.toContain('not applied here');
    expect(s.q('mi-dec-link-3')!.getAttribute('href')).toBe(
      '/strategy-intelligence/market/declines/3',
    );
  });
});
