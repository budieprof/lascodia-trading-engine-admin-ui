import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';
import {
  setupPi,
  teardown,
  type PiSetup,
} from '@features/portfolio-intelligence/testing/pi-testbed';

import { DiscoveryReportViewComponent } from './discovery-report-view.component';
import { dqReport } from '../../testing/discovery-fixtures';

describe('DiscoveryReportViewComponent', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<DiscoveryReportViewComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  it('zero admissions is a valid outcome; every section is shown', async () => {
    s = setupPi(DiscoveryReportViewComponent, { inputs: { report: dqReport() } });
    await s.render();
    expect(s.q('dq-rep-admissions')!.textContent).toContain('a valid outcome');
    expect(s.q('dq-rep-queue-Explore')!.textContent).toContain('would not help');
    expect(s.q('dq-rep-ruled-out')!.textContent).toContain('cost ×2');
    expect(s.q('dq-rep-uncertainty')!.textContent).toContain('20 more decisions');
    expect(s.q('dq-rep-refused')!.textContent).toContain('admission #21');
    expect(s.q('dq-rep-preserved')!.textContent).toContain('1 negative');
    expect(s.q('dq-rep-limits')!.textContent).toContain('research agents');
  });

  it('the month to date says it is not stored', async () => {
    s = setupPi(DiscoveryReportViewComponent, { inputs: { report: dqReport({ stored: false }) } });
    await s.render();
    expect(s.q('dq-rep-meta')!.textContent).toContain('NOT stored');
  });
});
