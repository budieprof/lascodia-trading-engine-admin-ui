import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';
import { RkMiniChartComponent } from '@shared/components/research-kit';
import {
  setupPiAsync,
  teardown,
  type PiSetup,
} from '@features/portfolio-intelligence/testing/pi-testbed';

import { DiscoveryReportViewComponent } from './discovery-report-view.component';
import { dqReport, dqReportContent } from '../../testing/discovery-fixtures';

/** The kit's mini-chart wraps the chart card: stub it there (no canvas in jsdom). */
const KIT_CHARTS = [RkMiniChartComponent];

describe('DiscoveryReportViewComponent', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<DiscoveryReportViewComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  it('zero admissions is a valid outcome; every section is shown', async () => {
    s = await setupPiAsync(
      DiscoveryReportViewComponent,
      { inputs: { report: dqReport() }, stubCharts: true },
      KIT_CHARTS,
    );
    await s.render();
    expect(s.q('dq-rep-admissions')!.textContent).toContain('a valid outcome');
    expect(s.q('dq-rep-queue-Explore')!.textContent).toContain('Would not help');
    expect(s.q('dq-rep-ruled-out')!.textContent).toContain('cost ×2');
    expect(s.q('dq-rep-uncertainty')!.textContent).toContain('20 more decisions');
    expect(s.q('dq-rep-refused')!.textContent).toContain('Admission #21');
    expect(s.q('dq-rep-preserved')!.textContent).toContain('1 negative');
    expect(s.q('dq-rep-limits')!.textContent).toContain('research agents');
    expect(s.q('dq-rep-summary')!.textContent).toContain('one idea ruled out');
    // the title is the month's name, not "Report #61"
    expect(s.el.querySelector('h2')!.textContent).toContain('November 2026');
  });

  it('shows what was hidden before: finding, evidence state, the prior investigation, units on fresh history', async () => {
    s = await setupPiAsync(
      DiscoveryReportViewComponent,
      { inputs: { report: dqReport() }, stubCharts: true },
      KIT_CHARTS,
    );
    await s.render();
    const ruled = s.q('dq-rep-ruled-out')!;
    expect(ruled.querySelector('a[href*="findings/899"]')).not.toBeNull();
    expect(ruled.textContent).toContain('Rejected in scope');
    expect(s.q('dq-rep-uncertainty')!.textContent).toContain('Inconclusive');
    expect(s.q('dq-rep-refused')!.querySelector('a[href*="investigations/801"]')).not.toBeNull();
    expect(s.q('dq-rep-fresh')!.textContent).toContain('month buckets');
    // outcomes per queue as count chips with friendly labels
    expect(s.q('dq-rep-queue-Explore')!.textContent).toContain('Ruled out 1');
    // the queue links to that month's lists
    // (compared as text: jsdom's selector engine does not match `?` / `&` inside an [href*=…] value)
    const queueLinks = [...s.q('dq-rep-queue-Explore')!.querySelectorAll('a')].map((a) =>
      a.getAttribute('href'),
    );
    expect(queueLinks).toContain(
      '/strategy-intelligence/discovery/admissions?queue=Explore&period=2026-11',
    );
    // budget by queue: one chart per resource
    expect(s.q('dq-rep-budget-chart-llmTokens')).not.toBeNull();
    expect(s.q('dq-rep-spending')!.textContent).toContain('Would not help');
  });

  it('admitted strategies link to the SX-4 dossier first, the strategy page second; every reopen id is a link', async () => {
    const content = dqReportContent({
      admissions: 1,
      noAdmissions: false,
      admittedStrategies: [
        {
          handoffId: 7,
          strategyId: 42,
          queue: 'Explore',
          investigationId: 802,
          atUtc: '2026-11-20T00:00:00Z',
        },
      ],
      reopens: [
        {
          priorInvestigationId: 799,
          correctionKey: 'flag:301',
          decision: 'Reopened',
          reopenedInvestigationId: 805,
          reason: 'material',
        },
      ],
    });
    s = await setupPiAsync(
      DiscoveryReportViewComponent,
      { inputs: { report: dqReport({ content }) }, stubCharts: true },
      KIT_CHARTS,
    );
    await s.render();
    const links = [...s.q('dq-rep-admitted')!.querySelectorAll('a')].map((a) =>
      a.getAttribute('href'),
    );
    expect(links[0]).toContain('/strategy-intelligence/dossier/strategies/42');
    expect(links[1]).toContain('/strategies/42');
    expect(links).toContainEqual(expect.stringContaining('investigations/802'));
    const reopens = s.q('dq-rep-reopens')!;
    expect(reopens.querySelector('a[href*="investigations/799"]')).not.toBeNull();
    expect(reopens.querySelector('a[href*="investigations/805"]')).not.toBeNull();
  });

  it('the month to date says it is not stored', async () => {
    s = await setupPiAsync(
      DiscoveryReportViewComponent,
      { inputs: { report: dqReport({ stored: false }), mode: 'current' }, stubCharts: true },
      KIT_CHARTS,
    );
    await s.render();
    expect(s.q('dq-rep-meta')!.textContent).toContain('NOT stored');
  });

  it('the month view echoes the as-of it answered', async () => {
    s = await setupPiAsync(
      DiscoveryReportViewComponent,
      {
        inputs: { report: dqReport(), mode: 'month', asOf: '2026-12-05T00:00:00.000Z' },
        stubCharts: true,
      },
      KIT_CHARTS,
    );
    await s.render();
    expect(s.q('dq-rep-read-asof')!.textContent).toContain('5 Dec 2026, 00:00 UTC');
  });
});
