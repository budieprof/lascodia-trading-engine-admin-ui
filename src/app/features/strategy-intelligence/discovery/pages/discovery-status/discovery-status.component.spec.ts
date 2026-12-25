import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';
import { RkMiniChartComponent } from '@shared/components/research-kit';
import { ok, refused } from '@features/portfolio-intelligence/testing/pi-fixtures';
import {
  setupPiAsync,
  teardown,
  type PiSetup,
} from '@features/portfolio-intelligence/testing/pi-testbed';

import { Subject } from 'rxjs';

import { DiscoveryStatusPageComponent } from './discovery-status.component';
import {
  DiscoveryActivityService,
  type DiscoveryTickle,
} from '../../services/discovery-activity.service';
import { DQ_URL, dqBudgets, dqStatus } from '../../testing/discovery-fixtures';

/** The kit's mini-chart wraps the chart card: stub it there (no canvas in jsdom). */
const KIT_CHARTS = [RkMiniChartComponent];

describe('DiscoveryStatusPageComponent', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<DiscoveryStatusPageComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  it('allotment, charges, reservations and headroom per queue and resource; budget rows by policy version', async () => {
    s = await setupPiAsync(
      DiscoveryStatusPageComponent,
      { permissions: ['smx.read'], stubCharts: true },
      KIT_CHARTS,
    );
    s.http.expectOne(`${DQ_URL}/status`).flush(ok(dqStatus()));
    s.http.expectOne(`${DQ_URL}/budgets`).flush(ok(dqBudgets()));
    await s.render();
    expect(s.q('dq-mode')!.textContent).toContain('Enforce');
    expect(s.q('dq-shares')!.textContent).toContain('Explore 20.0 %');
    // which resource is exhausted is named; "computed now" is a neutral chip
    expect(s.q('dq-queue-Revisit')!.textContent).toContain(
      'Headroom exhausted: compute, tokens, trials, buckets',
    );
    expect(s.q('dq-queue-Revisit')!.textContent).toContain('computed now');
    // separate resource rows, whole counts without decimals, compute with its unit
    const explore = s.q('dq-queue-Explore')!.textContent!;
    expect(explore).toContain('200 trials');
    expect(explore).toContain('2,000,000 tokens');
    expect(explore).toContain('5 h 33 min');
    expect(explore).toContain('25 %');
    // the queue name opens its admissions this month
    expect(s.q('dq-queue-link-Explore')!.getAttribute('href')).toContain(
      '/strategy-intelligence/discovery/admissions?queue=Explore&period=2026-12',
    );
    // one chart per resource
    expect(s.q('dq-budget-chart-trials')).not.toBeNull();
    expect(s.q('dq-budget-chart-computeSeconds')).not.toBeNull();
    // KPI: queues exhausted with its denominator
    expect(s.q('dq-kpi-exhausted')!.textContent).toContain('1 of 3');
    expect(s.q('dq-budget-12')!.textContent).toContain('v6');
    // a later policy version of the same month × queue supersedes the older row
    expect(s.q('dq-budget-12')!.textContent).toContain('superseded by v7');
  });

  it('budget rows as of an instant', async () => {
    s = await setupPiAsync(
      DiscoveryStatusPageComponent,
      { permissions: ['smx.read'], stubCharts: true },
      KIT_CHARTS,
    );
    s.http.expectOne(`${DQ_URL}/status`).flush(ok(dqStatus()));
    s.http.expectOne(`${DQ_URL}/budgets`).flush(ok(dqBudgets()));
    await s.render();
    const c = s.fixture.componentInstance;
    c.period = '2026-12';
    c.asOf = '2026-11-15T00:00';
    c.loadBudgets();
    const req = s.http.expectOne((r) => r.url.startsWith(`${DQ_URL}/budgets?`));
    expect(req.request.url).toContain('period=2026-12');
    expect(req.request.url).toContain('asOf=2026-11-15T00%3A00%3A00.000Z');
    req.flush(ok([dqBudgets()[1]]));
    await s.render();
    expect(s.q('dq-budget-12')).not.toBeNull();
  });

  it('reads the budget filter from the URL', async () => {
    s = await setupPiAsync(
      DiscoveryStatusPageComponent,
      { permissions: ['smx.read'], stubCharts: true, query: { period: '2026-11' } },
      KIT_CHARTS,
    );
    s.http.expectOne(`${DQ_URL}/status`).flush(ok(dqStatus()));
    const req = s.http.expectOne((r) => r.url.startsWith(`${DQ_URL}/budgets?`));
    expect(req.request.url).toContain('period=2026-11');
    req.flush(ok(dqBudgets()));
    await s.render();
    expect(s.fixture.componentInstance.period).toBe('2026-11');
  });

  it('discovery.policy.changed re-reads quietly; a failed quiet refresh keeps the figures with a could-not-refresh bar', async () => {
    const tickles = new Subject<DiscoveryTickle>();
    s = await setupPiAsync(
      DiscoveryStatusPageComponent,
      {
        permissions: ['smx.read'],
        stubCharts: true,
        providers: [
          {
            provide: DiscoveryActivityService,
            useValue: { changes: () => tickles.asObservable() },
          },
        ],
      },
      KIT_CHARTS,
    );
    s.http.expectOne(`${DQ_URL}/status`).flush(ok(dqStatus()));
    s.http.expectOne(`${DQ_URL}/budgets`).flush(ok(dqBudgets()));
    await s.render();
    tickles.next({ cause: 'push', kind: 'discovery.policy.changed' });
    await s.render();
    s.http.expectOne(`${DQ_URL}/status`).flush(refused('The engine is busy.', '-1'));
    s.http
      .match((r) => r.url.startsWith(`${DQ_URL}/budgets`))
      .forEach((r) => r.flush(ok(dqBudgets())));
    await s.render();
    expect(s.q('dq-queue-Revisit')).not.toBeNull();
    expect(s.q('dq-stale')!.textContent).toContain('The engine is busy.');
  });

  it('forbidden names smx.read', async () => {
    s = await setupPiAsync(
      DiscoveryStatusPageComponent,
      { permissions: ['smx.read'], stubCharts: true },
      KIT_CHARTS,
    );
    s.http.expectOne(`${DQ_URL}/status`).flush(refused('Forbidden', '-403'));
    s.http.expectOne(`${DQ_URL}/budgets`).flush(ok(dqBudgets()));
    await s.render();
    expect(s.el.textContent).toContain('smx.read');
  });
});
