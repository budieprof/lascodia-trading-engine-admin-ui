import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';
import { ok, paged } from '@features/portfolio-intelligence/testing/pi-fixtures';
import { teardown, type PiSetup } from '@features/portfolio-intelligence/testing/pi-testbed';

import { MiComparisonsPageComponent } from './mi-comparisons.component';
import { MI_URL, miComparisonRow, miComparisons, miStatus, miStatusOrgOff } from '../../testing/market-fixtures';
import { setupMi } from '../../testing/market-testbed';

describe('MiComparisonsPageComponent (SX-2 aware vs blind)', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<MiComparisonsPageComponent> | null = null;
  afterEach(() => {
    vi.useRealTimers();
    teardown(s);
    s = null;
  });

  it('rows with status, verdict and figures; NO difference column; a failed row shows its error; no queue without smx.manage', async () => {
    s = await setupMi(MiComparisonsPageComponent, { status: miStatus() });
    s.http.expectOne((r) => r.url.startsWith(`${MI_URL}/regime-comparisons/list`)).flush(ok(paged(miComparisons())));
    await s.render();
    const head = s.q('mi-cmp-table')!.querySelector('thead')!.textContent!;
    expect(head).not.toMatch(/Difference|Δ/);
    expect(s.q('mi-cmp-row-4')!.textContent).toContain('Aware better');
    expect(s.q('mi-cmp-status-8')!.textContent).toContain('stored no opportunities');
    expect(s.q('mi-cmp-row-8')!.textContent).toContain('Portfolio backtest #31');
    expect(s.q('mi-cmp-queue')).toBeNull();
    expect(s.q('mi-cmp-poll')!.textContent).toContain('every 10 s');
    s.fixture.destroy();
  });

  it('polls every 10 s while a row is Queued or Running, then stops when none is', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    s = await setupMi(MiComparisonsPageComponent, { status: miStatus() });
    s.http.expectOne((r) => r.url.startsWith(`${MI_URL}/regime-comparisons/list`)).flush(ok(paged(miComparisons())));
    await s.render();
    vi.advanceTimersByTime(10_000);
    s.http
      .expectOne((r) => r.url.startsWith(`${MI_URL}/regime-comparisons/list`))
      .flush(ok(paged([miComparisonRow()])));
    await s.render();
    vi.advanceTimersByTime(30_000);
    s.http.expectNone((r) => r.url.startsWith(`${MI_URL}/regime-comparisons/list`));
    expect(s.q('mi-cmp-poll')!.textContent).toContain('Read at');
  });

  it('smx.manage with the organisation switch off: queueing is disabled with "Switched off by an operator"', async () => {
    s = await setupMi(MiComparisonsPageComponent, { status: miStatusOrgOff(), permissions: ['smx.read', 'smx.manage'] });
    s.http.expectOne((r) => r.url.startsWith(`${MI_URL}/regime-comparisons/list`)).flush(ok(paged([])));
    await s.render();
    expect((s.q('mi-cmp-queue-off') as HTMLButtonElement).disabled).toBe(true);
    expect(s.el.textContent).toContain('Switched off by an operator');
    expect(s.q('mi-cmp-empty')!.textContent).toContain('Switched off by an operator');
  });
});
