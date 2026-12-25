import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { PiWhatAddedComponent } from './pi-what-added.component';
import {
  PI_URL,
  listPage,
  ok,
  paged,
  piComparison,
  piCostModel,
  refused,
  typeInto,
} from '../../testing/pi-fixtures';
import { setupPi, teardown, type PiSetup } from '../../testing/pi-testbed';

const LIST = `${PI_URL}/comparisons/list`;
const isList = (r: { url: string }) => r.url.startsWith(LIST);
const ACCOUNTS = 'http://test/api/v1/lascodia-trading-engine/trading-account/list';

describe('PiWhatAddedComponent ("What did this strategy add?" entry point, FR-P05)', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<PiWhatAddedComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  it('renders nothing and calls nothing without portfolio.read', async () => {
    s = setupPi(PiWhatAddedComponent, {
      permissions: [],
      inputs: { ctx: { kind: 'strategy', strategyId: 3 } },
    });
    await s.render();
    expect(s.q('pi-what-added')).toBeNull();
    s.http.expectNone(isList);
  });

  it('until the engine serves comparisons (plain 404) it says "not available yet" — then becomes the real view', async () => {
    s = setupPi(PiWhatAddedComponent, { inputs: { ctx: { kind: 'strategy', strategyId: 3 } } });
    const req = s.http.expectOne(isList);
    expect(req.request.urlWithParams).toContain('strategyId=3');
    req.flush(null, { status: 404, statusText: 'Not Found' });
    await s.render();
    expect(s.q('pi-what-added-unavailable')!.textContent).toContain('Not available yet');
    expect(s.q('rs-panel-notFound')).toBeNull();
    // The re-probe (timer / tickle / retry) finds the route served: the real list appears.
    s.fixture.componentInstance.load();
    s.http.expectOne(isList).flush(ok(paged([piComparison()])));
    await s.render();
    expect(s.q('pi-what-added-unavailable')).toBeNull();
    expect(s.q('pi-what-added-list')!.textContent).toContain('#91');
    expect(s.q('pi-what-added-list')!.textContent).toContain('Keep the incumbent');
  });

  it("the engine's totals over the filtered list, and a multi-status filter (In progress = Queued,Running)", async () => {
    s = setupPi(PiWhatAddedComponent, { inputs: { ctx: { kind: 'account', accountId: 7 } } });
    s.http
      .expectOne(isList)
      .flush(
        ok(
          listPage(
            [piComparison()],
            { byStatus: { Queued: 1, Running: 2, Completed: 9 }, flags: { stale: 1 } },
            12,
          ),
        ),
      );
    await s.render();
    expect(s.q('pi-what-added-totals')!.textContent).toContain(
      '3 in progress · 1 stale of 12 in the filtered list',
    );
    expect(s.q('pi-what-added-count')!.textContent).toContain('of 12 comparisons');
    s.fixture.componentInstance.setStatus('Queued,Running');
    const req = s.http.expectOne(isList);
    expect(req.request.urlWithParams).toContain('accountId=7');
    expect(req.request.urlWithParams).toContain('status=Queued%2CRunning');
    expect(req.request.urlWithParams).toContain('currentPage=1');
    req.flush(ok(listPage([], { byStatus: { Queued: 0, Running: 0 }, flags: { stale: 0 } }, 0)));
    await s.render();
    expect(s.q('rs-panel-empty')!.textContent).toContain('with that status');
    // The filter stays reachable while the filtered list is empty.
    expect(s.q('pi-what-added-status')).not.toBeNull();
  });

  it('a served route answering -14 is not-found, not unavailable; empty is empty', async () => {
    s = setupPi(PiWhatAddedComponent, { inputs: { ctx: { kind: 'account', accountId: 7 } } });
    s.http.expectOne(isList).flush(ok(paged([])));
    await s.render();
    expect(s.q('rs-panel-empty')).not.toBeNull();
    s.fixture.componentInstance.load();
    s.http
      .expectOne(isList)
      .flush(refused('Trading account not found', '-14'), { status: 404, statusText: 'Not Found' });
    await s.render();
    expect(s.q('rs-panel-notFound')).not.toBeNull();
    expect(s.q('pi-what-added-unavailable')).toBeNull();
  });

  it('queueing needs portfolio.manage, an account and a confirmation; the request is the engine contract', async () => {
    s = setupPi(PiWhatAddedComponent, {
      permissions: ['portfolio.read', 'portfolio.manage'],
      inputs: { ctx: { kind: 'strategy', strategyId: 3 } },
    });
    s.http.expectOne(isList).flush(ok(paged([])));
    await s.render();
    s.q('pi-what-added-open')!.click();
    s.http.expectOne(ACCOUNTS).flush(
      ok(
        paged([
          { id: 7, accountName: 'Exness Real9' },
          { id: 8, accountName: 'Trial9' },
        ]),
      ),
    );
    await s.render();
    const queue = s.q('pi-what-added-queue') as HTMLButtonElement;
    expect(queue.disabled).toBe(true);
    const sel = s.q('pi-what-added-account') as HTMLSelectElement;
    sel.selectedIndex = 1;
    sel.dispatchEvent(new Event('change'));
    await s.render();
    expect(queue.disabled).toBe(false);
    queue.click();
    await s.render();
    s.http.expectNone((r) => r.method === 'POST' && r.url.endsWith('/comparisons'));
    const confirm = [...s.el.querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === 'Queue comparison',
    )!;
    confirm.click();
    await s.render();
    const post = s.http.expectOne((r) => r.method === 'POST' && r.url === `${PI_URL}/comparisons`);
    expect(post.request.body).toMatchObject({
      kind: 'WhatDidThisAdd',
      entryPoint: 'Strategy',
      tradingAccountId: 7,
      subjectStrategyIds: [3],
      purpose: 'Exploratory',
    });
    expect(post.request.body.idempotencyKey).toMatch(/^console:what-added:acct7:s3:/);
    post.flush(ok(92, 'Comparison queued.'));
    await s.render();
    s.http
      .expectOne(isList)
      .flush(ok(paged([piComparison({ id: 92, status: 'Queued', decisionJson: null })])));
    await s.render();
    expect(s.q('pi-what-added-notice')!.textContent).toContain('Comparison queued.');
    expect(s.q('pi-what-added-notice')!.textContent).toContain('Open comparison #92');
  });

  it('an engine refusal (PI not enabled) is shown in place', async () => {
    s = setupPi(PiWhatAddedComponent, {
      permissions: ['portfolio.read', 'portfolio.manage'],
      inputs: { ctx: { kind: 'account', accountId: 7 } },
    });
    s.http.expectOne(isList).flush(ok(paged([])));
    await s.render();
    s.q('pi-what-added-open')!.click();
    s.http.expectOne(`${PI_URL}/accounts/7/cost-model`).flush(ok(piCostModel()));
    await s.render();
    (s.q('pi-what-added-subject-1300') as HTMLInputElement).click();
    await s.render();
    s.q('pi-what-added-queue')!.click();
    await s.render();
    [...s.el.querySelectorAll('button')]
      .find((b) => b.textContent?.trim() === 'Queue comparison')!
      .click();
    await s.render();
    const post = s.http.expectOne((r) => r.method === 'POST');
    expect(post.request.body).toMatchObject({
      entryPoint: 'Account',
      tradingAccountId: 7,
      subjectStrategyIds: [1300],
    });
    post.flush(
      refused(
        'Portfolio Intelligence is not enabled for this organisation (PortfolioIntelligence:Enabled).',
        '-11',
      ),
    );
    await s.render();
    expect(s.q('pi-what-added-notice')!.textContent).toContain('not enabled');
  });

  it('a portfolio backtest entry offers its members and filters its own run', async () => {
    s = setupPi(PiWhatAddedComponent, {
      permissions: ['portfolio.read', 'portfolio.manage'],
      inputs: { ctx: { kind: 'portfolioBacktest', runId: 12 }, strategyIds: [5, 2] },
    });
    s.http
      .expectOne(isList)
      .flush(
        ok(
          paged([
            piComparison({ id: 1, portfolioBacktestRunId: 12 }),
            piComparison({ id: 2, portfolioBacktestRunId: 13 }),
          ]),
        ),
      );
    await s.render();
    expect(s.q('pi-what-added-list')!.textContent).toContain('#1');
    expect(s.q('pi-what-added-list')!.textContent).not.toContain('#2 ');
    s.q('pi-what-added-open')!.click();
    await s.render();
    expect(s.q('pi-what-added-subject-2')).not.toBeNull();
    expect(s.q('pi-what-added-subject-5')).not.toBeNull();
    typeInto(s.q('pi-what-added-from'), '2026-01-01');
    await s.render();
  });

  it('each row names its subject strategy (a link), verdict, status, stale state and times; the total is never a silent cap', async () => {
    s = setupPi(PiWhatAddedComponent, { inputs: { ctx: { kind: 'account', accountId: 7 } } });
    const first = s.http.expectOne(isList);
    expect(first.request.urlWithParams).toContain('itemCountPerPage=10');
    first.flush(
      ok(
        paged(
          [
            piComparison(),
            piComparison({
              id: 92,
              invalidatedAtUtc: '2026-12-20T00:00:00Z',
              invalidationReason: 'policy v3 changed caps',
            }),
          ],
          14,
        ),
      ),
    );
    await s.render();
    const row = s.q('pi-what-added-row-91')!;
    expect(row.querySelector('a[href="/strategies/3"]')!.textContent).toContain('Strategy #3');
    expect(row.textContent).toContain('Keep');
    expect(row.textContent).toContain('Completed');
    expect(row.textContent).toContain('2026-12-16 10:00 UTC');
    expect(s.q('pi-what-added-row-92')!.textContent).toContain('Stale');
    expect(s.q('pi-what-added-count')!.textContent).toContain('Showing 1–2 of 14 comparisons');
    s.q('pi-what-added-next')!.click();
    const next = s.http.expectOne(isList);
    expect(next.request.urlWithParams).toContain('currentPage=2');
    next.flush(ok(paged([piComparison({ id: 93 })], 14, 2, 10)));
    await s.render();
    expect(s.q('pi-what-added-count')!.textContent).toContain('Showing 11–11 of 14');
  });
});
