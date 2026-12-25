import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';
import { ok, paged } from '@features/portfolio-intelligence/testing/pi-fixtures';
import { teardown, type PiSetup } from '@features/portfolio-intelligence/testing/pi-testbed';

import { MiComparisonsPageComponent } from './mi-comparisons.component';
import {
  MI_URL,
  miComparisonRow,
  miComparisons,
  miStatus,
  miStatusOrgOff,
} from '../../testing/market-fixtures';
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
    s.http
      .expectOne((r) => r.url.startsWith(`${MI_URL}/regime-comparisons/list`))
      .flush(ok(paged(miComparisons())));
    await s.render();
    const head = s.q('mi-cmp-table')!.querySelector('thead')!.textContent!;
    expect(head).not.toMatch(/Difference|Δ/);
    expect(s.q('mi-cmp-row-4')!.textContent).toContain('Aware better');
    expect(s.q('mi-cmp-status-8')!.textContent).toContain('stored no opportunities');
    expect(s.q('mi-cmp-row-8')!.textContent).toContain('Portfolio backtest #31');
    expect(s.q('mi-cmp-queue')).toBeNull();
    expect(s.q('mi-cmp-poll')!.textContent).toContain('every 10 s');
    // Currency per row (sent once completed), engine names, the run as its own field (G7).
    expect(s.q('mi-cmp-currency-4')!.textContent).toContain('USD');
    expect(s.q('mi-cmp-currency-5')!.textContent).toContain('when it completes');
    expect(s.q('mi-cmp-strategy-4')!.textContent).toContain('EURUSD breakout (#42)');
    expect(s.el.textContent).not.toContain('the list does not send it');
    expect(s.el.textContent).not.toContain('Strategy #');
    s.fixture.destroy();
  });

  it('as of a time: the as-of and the run filter go to the engine, and nothing polls', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    s = await setupMi(MiComparisonsPageComponent, {
      status: miStatus(),
      query: { asOf: '2026-12-10T00:00:00.000Z', portfolioBacktestRunId: '31' },
    });
    const req = s.http.expectOne((r) => r.url.startsWith(`${MI_URL}/regime-comparisons/list`));
    expect(req.request.url).toContain('asOf=2026-12-10T00%3A00%3A00.000Z');
    expect(req.request.url).toContain('portfolioBacktestRunId=31');
    req.flush(ok(paged(miComparisons())));
    await s.render();
    expect(s.q('mi-cmp-poll')!.textContent).toContain('As they stood at');
    vi.advanceTimersByTime(30_000);
    s.http.expectNone((r) => r.url.startsWith(`${MI_URL}/regime-comparisons/list`));
  });

  it('polls every 10 s while a row is Queued or Running, then stops when none is', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    s = await setupMi(MiComparisonsPageComponent, { status: miStatus() });
    s.http
      .expectOne((r) => r.url.startsWith(`${MI_URL}/regime-comparisons/list`))
      .flush(ok(paged(miComparisons())));
    await s.render();
    vi.advanceTimersByTime(10_000);
    s.http
      .expectOne((r) => r.url.startsWith(`${MI_URL}/regime-comparisons/list`))
      .flush(ok(paged([miComparisonRow()])));
    await s.render();
    vi.advanceTimersByTime(30_000);
    s.http.expectNone((r) => r.url.startsWith(`${MI_URL}/regime-comparisons/list`));
    expect(s.q('mi-cmp-poll')!.textContent).toContain('re-read on every market change');
  });

  it('smx.manage with the organisation switch off: queueing is disabled with "Switched off by an operator"', async () => {
    s = await setupMi(MiComparisonsPageComponent, {
      status: miStatusOrgOff(),
      permissions: ['smx.read', 'smx.manage'],
    });
    s.http
      .expectOne((r) => r.url.startsWith(`${MI_URL}/regime-comparisons/list`))
      .flush(ok(paged([])));
    await s.render();
    expect((s.q('mi-cmp-queue-off') as HTMLButtonElement).disabled).toBe(true);
    expect(s.el.textContent).toContain('Switched off by an operator');
    expect(s.q('mi-cmp-empty')!.textContent).toContain('Switched off by an operator');
  });
});
