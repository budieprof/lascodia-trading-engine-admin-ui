import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';
import { ok, paged, refused } from '@features/portfolio-intelligence/testing/pi-fixtures';
import {
  setupPi,
  teardown,
  type PiSetup,
} from '@features/portfolio-intelligence/testing/pi-testbed';

import { DiscoveryReopensPageComponent } from './discovery-reopens.component';
import { DQ_URL, dqReopen } from '../../testing/discovery-fixtures';

const isList = (r: { url: string }) => r.url.startsWith(`${DQ_URL}/reopens/list`);
const rows = () => [
  dqReopen(),
  dqReopen({
    id: 52,
    decision: 'NotMaterial',
    reopenedInvestigationId: null,
    dependencyFlagId: null,
    reason: 'the flag did not touch the deciding finding',
  }),
];

describe('DiscoveryReopensPageComponent', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<DiscoveryReopensPageComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  it('pages through the engine total instead of stopping silently at 100', async () => {
    s = setupPi(DiscoveryReopensPageComponent, { permissions: ['smx.read'] });
    const first = s.http.expectOne(isList);
    expect(first.request.url).toContain('currentPage=1');
    expect(first.request.url).toContain('itemCountPerPage=50');
    first.flush(ok(paged(rows(), 120, 1, 50)));
    await s.render();
    expect(s.q('dq-ro-pager-text')!.textContent).toContain('Page 1 of 3');
    expect(s.q('dq-ro-pager-text')!.textContent).toContain('120 reopen decisions');
    expect((s.q('dq-ro-pager-prev') as HTMLButtonElement).disabled).toBe(true);
    expect((s.q('dq-ro-pager-next') as HTMLButtonElement).disabled).toBe(false);

    (s.q('dq-ro-pager-next') as HTMLButtonElement).click();
    await s.render();
    const second = s.http.expectOne(isList);
    expect(second.request.url).toContain('currentPage=2');
    second.flush(ok(paged(rows(), 120, 2, 50)));
    await s.render();
    expect(s.q('dq-ro-pager-text')!.textContent).toContain('Page 2 of 3');
    // the page is written to the URL; the URL echoing it back does not read the list a second time
    await s.render();
    expect(s.http.match(isList)).toHaveLength(0);

    s.fixture.componentInstance.go(3);
    await s.render();
    const third = s.http.expectOne(isList);
    expect(third.request.url).toContain('currentPage=3');
    third.flush(ok(paged([dqReopen({ id: 99 })], 120, 3, 50)));
    await s.render();
    expect((s.q('dq-ro-pager-next') as HTMLButtonElement).disabled).toBe(true);
    expect(s.q('dq-ro-row-99')).not.toBeNull();
  });

  it('reads the page and the decision from the URL', async () => {
    s = setupPi(DiscoveryReopensPageComponent, {
      permissions: ['smx.read'],
      query: { page: '2', decision: 'Reopened' },
    });
    const req = s.http.expectOne(isList);
    expect(req.request.url).toContain('currentPage=2');
    expect(req.request.url).toContain('decision=Reopened');
    req.flush(ok(paged(rows(), 60, 2, 50)));
    await s.render();
    expect(s.q('dq-ro-pager-text')!.textContent).toContain('Page 2 of 2');
  });

  it('friendly decision labels in kit tones; the dependency flag links to RI dependencies', async () => {
    s = setupPi(DiscoveryReopensPageComponent, { permissions: ['smx.read'] });
    s.http.expectOne(isList).flush(ok(paged(rows())));
    await s.render();
    expect(s.q('dq-ro-row-51')!.textContent).toContain('Reopened');
    expect(s.q('dq-ro-row-52')!.textContent).toContain('Not material');
    expect(s.q('dq-ro-row-52')!.querySelector('.t-info')).not.toBeNull();
    const flag = s.q('dq-ro-row-51')!.querySelector('a[href*="dependencies"]');
    expect(flag!.textContent).toContain('flag #301');
    expect(s.q('dq-ro-row-51')!.textContent).toContain('#805');
  });

  it('a failed quiet refresh keeps the rows and says it could not refresh', async () => {
    s = setupPi(DiscoveryReopensPageComponent, { permissions: ['smx.read'] });
    s.http.expectOne(isList).flush(ok(paged(rows())));
    await s.render();
    s.fixture.componentInstance.load(true);
    s.http.expectOne(isList).flush(refused('Engine busy', '-1'));
    await s.render();
    expect(s.q('dq-ro-row-51')).not.toBeNull();
    expect(s.q('dq-stale')!.textContent).toContain('Engine busy');
  });

  it('an empty answer says who fills it', async () => {
    s = setupPi(DiscoveryReopensPageComponent, { permissions: ['smx.read'] });
    s.http.expectOne(isList).flush(ok(paged([])));
    await s.render();
    expect(s.el.textContent).toContain('No correction has reached an ended investigation');
    expect(s.q('dq-ro-pager')).toBeNull();
  });
});
