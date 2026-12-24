import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';
import { ok, refused, typeInto } from '@features/portfolio-intelligence/testing/pi-fixtures';
import { teardown, type PiSetup } from '@features/portfolio-intelligence/testing/pi-testbed';

import { MiQueuePageComponent } from './mi-queue.component';
import { MI_URL, miStatus, miStatusOrgOff } from '../../testing/market-fixtures';
import { dialogButton, setupMi } from '../../testing/market-testbed';

const perms = ['smx.read', 'smx.manage'];
const API = 'http://test/api/v1/lascodia-trading-engine';

async function fill(s: PiSetup<MiQueuePageComponent>) {
  typeInto(s.q('mi-queue-account'), '7');
  typeInto(s.q('mi-queue-from'), '2026-12-01T00:00');
  typeInto(s.q('mi-queue-to'), '2026-12-21T00:00');
  await s.render();
}

describe('MiQueuePageComponent (SX-2 queue a comparison)', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<MiQueuePageComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  it('switched off BEFORE submit: the form is read-only behind the disabled state; nothing is sent', async () => {
    s = await setupMi(MiQueuePageComponent, { status: miStatusOrgOff(), permissions: perms });
    await s.render();
    expect(s.q('mi-queue-off')!.textContent).toContain('Smx:MarketIntelligence:Enabled');
    expect((s.q('mi-queue-submit') as HTMLButtonElement).disabled).toBe(true);
  });

  it('on: no error before typing; the 400-day check inline; one POST, then the comparison page', async () => {
    s = await setupMi(MiQueuePageComponent, { status: miStatus(), permissions: perms });
    await s.render();
    expect(s.el.querySelector('.err')).toBeNull();
    typeInto(s.q('mi-queue-account'), '7');
    typeInto(s.q('mi-queue-from'), '2025-01-01T00:00');
    typeInto(s.q('mi-queue-to'), '2026-12-21T00:00');
    await s.render();
    expect(s.q('mi-queue-window')!.textContent).toContain('400 days');
    await fill(s);
    const submit = s.q('mi-queue-submit') as HTMLButtonElement;
    expect(submit.disabled).toBe(false);
    submit.click();
    await s.render();
    dialogButton(s.el, 'Queue it')!.click();
    await s.render();
    const post = s.http.expectOne(`${MI_URL}/regime-comparisons`);
    expect(post.request.method).toBe('POST');
    expect(post.request.body.tradingAccountId).toBe(7);
    expect(post.request.body.portfolioBacktestRunId).toBeNull();
    expect(post.request.body.allowed).toBeNull();
    // Gap G4: one idempotency key per form open.
    expect(post.request.body.idempotencyKey).toMatch(/^mi-queue:/);
    post.flush(ok(41));
    await s.render();
  });

  it('a retried submit of the same form sends the same idempotency key; a changed body gets a new one', async () => {
    s = await setupMi(MiQueuePageComponent, { status: miStatus(), permissions: perms });
    await fill(s);
    const send = async () => {
      (s!.q('mi-queue-submit') as HTMLButtonElement).click();
      await s!.render();
      dialogButton(s!.el, 'Queue it')!.click();
      await s!.render();
      return s!.http.expectOne(`${MI_URL}/regime-comparisons`);
    };
    const first = await send();
    const key = first.request.body.idempotencyKey;
    first.flush(refused('The engine is busy.', '-11'));
    await s.render();
    const retry = await send();
    expect(retry.request.body.idempotencyKey).toBe(key);
    retry.flush(refused('The engine is busy.', '-11'));
    await s.render();
    typeInto(s.q('mi-queue-account'), '8');
    await s.render();
    const changed = await send();
    expect(changed.request.body.idempotencyKey).not.toBe(key);
    changed.flush(ok(42));
    await s.render();
  });

  it('HTTP 503 -503 is "switched off" (gap G5), not a missing permission', async () => {
    s = await setupMi(MiQueuePageComponent, { status: miStatus(), permissions: perms });
    await fill(s);
    (s.q('mi-queue-submit') as HTMLButtonElement).click();
    await s.render();
    dialogButton(s.el, 'Queue it')!.click();
    await s.render();
    s.http
      .expectOne(`${MI_URL}/regime-comparisons`)
      .flush(
        refused(
          'Market Intelligence is switched off for the organisation (Smx:MarketIntelligence:Enabled).',
          '-503',
        ),
        {
          status: 503,
          statusText: 'Service Unavailable',
        },
      );
    await s.render();
    const f = s.q('mi-queue-failure')!;
    expect(f.textContent).toContain('Switched off by an operator');
    expect(f.textContent).not.toContain('You do not have access');
    // the store re-reads the status after a switched-off answer
    s.http.expectOne(`${MI_URL}/status`).flush(ok(miStatusOrgOff()));
    await s.render();
    expect(s.q('mi-queue-off')).not.toBeNull();
  });

  it('pickers: a portfolio backtest from GET portfolio-backtest/list, a strategy from POST strategy/list; the body keeps the ids', async () => {
    s = await setupMi(MiQueuePageComponent, {
      status: miStatus(),
      permissions: [...perms, 'strategies.read'],
    });
    await s.render();
    (s.q('mi-queue-src-backtest') as HTMLInputElement).click();
    await s.render();
    const run = s.q('mi-queue-run') as HTMLInputElement;
    expect(run.getAttribute('role')).toBe('combobox');
    run.dispatchEvent(new Event('focus'));
    await s.render();
    // Gaps round 2: the paged, engine-searched list (not the newest-50 GET portfolio-backtest?limit=50).
    s.http
      .expectOne(
        (r) => r.url === `${API}/portfolio-backtest/list?currentPage=1&itemCountPerPage=50`,
      )
      .flush(
        ok({
          data: [
            {
              id: 12,
              name: 'Majors basket',
              status: 'Completed',
              fromDate: '2026-01-01T00:00:00Z',
              toDate: '2026-11-30T00:00:00Z',
              memberCount: 4,
            },
            {
              id: 13,
              name: 'Gold pair',
              status: 'Failed',
              fromDate: '2026-01-01T00:00:00Z',
              toDate: '2026-11-30T00:00:00Z',
              memberCount: 2,
            },
          ],
          pager: { currentPage: 1, itemCountPerPage: 50, totalItemCount: 2 },
        }),
      );
    await s.render();
    expect(s.q('mi-queue-run-option-12')!.textContent).toContain('Majors basket');
    expect(s.q('mi-queue-run-option-12')!.textContent).toContain('4 members');
    s.q('mi-queue-run-option-12')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    await s.render();
    expect(run.value).toBe('12');

    const sid = s.q('mi-queue-strategy') as HTMLInputElement;
    sid.dispatchEvent(new Event('focus'));
    await s.render();
    const list = s.http.expectOne((r) => r.url === `${API}/strategy/list`);
    expect(list.request.body).toMatchObject({ filter: {}, sortBy: 'Id', sortDirection: 'desc' });
    list.flush(
      ok({
        data: [
          {
            id: 42,
            name: 'EURUSD breakout',
            symbol: 'EURUSD',
            timeframe: 'H1',
            status: 'Active',
            lifecycleStage: 'Live',
          },
        ],
        pager: {
          totalItemCount: 1,
          currentPage: 1,
          itemCountPerPage: 20,
          pageNo: 1,
          pageSize: 20,
          filter: null,
        },
      }),
    );
    await s.render();
    s.q('mi-queue-strategy-option-42')!.dispatchEvent(
      new MouseEvent('mousedown', { bubbles: true }),
    );
    await s.render();
    expect(s.q('mi-queue-strategy-note')!.textContent).toContain('EURUSD breakout · #42');

    typeInto(s.q('mi-queue-from'), '2026-12-01T00:00');
    typeInto(s.q('mi-queue-to'), '2026-12-21T00:00');
    await s.render();
    (s.q('mi-queue-submit') as HTMLButtonElement).click();
    await s.render();
    dialogButton(s.el, 'Queue it')!.click();
    await s.render();
    const post = s.http.expectOne(`${MI_URL}/regime-comparisons`);
    expect(post.request.body.portfolioBacktestRunId).toBe(12);
    expect(post.request.body.tradingAccountId).toBeNull();
    expect(post.request.body.strategyId).toBe(42);
    post.flush(ok(41));
    await s.render();
  });

  it('a forbidden list read (HTTP 403) names the permission; the typed id still works', async () => {
    s = await setupMi(MiQueuePageComponent, {
      status: miStatus(),
      permissions: [...perms, 'accounts.read'],
    });
    await s.render();
    const acct = s.q('mi-queue-account') as HTMLInputElement;
    acct.dispatchEvent(new Event('focus'));
    await s.render();
    s.http
      .expectOne((r) => r.url === `${API}/trading-account/list`)
      .flush(
        { status: false, responseCode: '-403', message: 'Forbidden', data: null },
        { status: 403, statusText: 'Forbidden' },
      );
    await s.render();
    expect(s.q('mi-queue-account-note')!.textContent).toContain('accounts.read');
    await fill(s);
    expect((s.q('mi-queue-submit') as HTMLButtonElement).disabled).toBe(false);
  });
});
