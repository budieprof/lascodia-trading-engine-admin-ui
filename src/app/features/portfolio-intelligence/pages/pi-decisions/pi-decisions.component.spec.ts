import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { PiDecisionsPageComponent } from './pi-decisions.component';
import { PI_URL, ok, paged, refused, typeInto } from '../../testing/pi-fixtures';
import { piDecision, piScore } from '../../testing/pi-observe-fixtures';
import { setupPi, teardown, type PiSetup } from '../../testing/pi-testbed';

const isList = (r: { url: string }) => r.url.startsWith(`${PI_URL}/decisions/list`);
const isAccounts = (r: { url: string }) => r.url.includes('/trading-account/list');

describe('PiDecisionsPageComponent (PI-5 list: which decisions changed a live account)', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<PiDecisionsPageComponent> | null = null;
  /** The account picker reads the trading-account list once; answered refused (→ the id box) unless a test answers it. */
  function answerAccounts(): void {
    for (const r of s?.http.match(isAccounts) ?? [])
      r.flush(refused('accounts.read is required', '-403'));
  }
  afterEach(() => {
    answerAccounts();
    teardown(s);
    s = null;
  });

  it('says in words whether and when each decision was applied to the live account', async () => {
    s = setupPi(PiDecisionsPageComponent);
    s.http
      .expectOne(isList)
      .flush(
        ok(
          paged([
            piDecision({ id: 41 }),
            piDecision({ id: 42, appliedAtUtc: '2026-12-22T09:00:00Z' }),
            piDecision({ id: 43, status: 'Halted', haltedAtUtc: '2026-12-21T08:30:00Z' }),
          ]),
        ),
      );
    await s.render();
    expect(s.q('pi-dec-table')!.textContent).toContain('Live account');
    expect(s.q('pi-dec-live-41')!.textContent).toContain('Not applied (observe only)');
    const applied = s.q('pi-dec-live-42')!.textContent!;
    expect(applied).toContain('Applied to the live account');
    expect(applied).toContain('2026-12-22 09:00 UTC');
    expect(s.q('pi-dec-live-42')!.querySelector('strong')).not.toBeNull();
    expect(s.q('pi-dec-live-42')!.querySelector('strong.live-chip')).not.toBeNull();
    expect(s.q('pi-dec-row-42')!.classList.contains('live-row')).toBe(true);
    expect(s.q('pi-dec-live-43')!.textContent).toContain('Halted — not applied');
    expect(s.q('pi-dec-live-43')!.textContent).toContain('2026-12-21 08:30 UTC');
  });

  it('one job per cell: decision, account, comparison and proposal are separate links; KPIs count the rows shown', async () => {
    s = setupPi(PiDecisionsPageComponent);
    s.http
      .expectOne(isList)
      .flush(
        ok(
          paged(
            [
              piDecision({ id: 41, proposalId: 601, proposalLink: 'linked' }),
              piDecision({ id: 42, appliedAtUtc: '2026-12-22T09:00:00Z', proposalLink: 'none' }),
              piDecision({ id: 44, status: 'Scored', score: piScore() }),
            ],
            47,
          ),
        ),
      );
    await s.render();
    const row = s.q('pi-dec-row-41')!;
    const hrefs = [...row.querySelectorAll('a')].map((a) => a.getAttribute('href'));
    expect(hrefs).toEqual([
      '/portfolio-intelligence/decisions/41',
      '/portfolio-intelligence/accounts/7/timeline',
      '/portfolio-intelligence/comparisons/91',
      '/portfolio-intelligence/proposals/601',
    ]);
    expect(s.q('pi-dec-row-42')!.textContent).toContain('none');
    expect(s.q('pi-dec-row-44')!.textContent).toContain('Keeping was right');
    expect(s.q('pi-dec-row-41')!.textContent).toContain('20 trading days');
    expect(s.q('pi-dec-k-total')!.textContent).toContain('47');
    expect(s.q('pi-dec-k-applied')!.textContent).toContain('1');
    expect(s.q('pi-dec-range')!.textContent).toContain('Showing 1–3 of 47 decisions');
  });

  it('reads its filters from the URL and refuses a bad account id visibly, with no read', async () => {
    s = setupPi(PiDecisionsPageComponent, {
      query: { accountId: 'x7', status: 'Shadowing' },
    });
    await s.render();
    expect(s.q('pi-dec-problem')!.textContent).toContain('“x7” is not an account id');
    expect(s.http.match(isList)).toHaveLength(0);
  });

  it('a filter from the URL is sent as the same request the page always made', async () => {
    s = setupPi(PiDecisionsPageComponent, {
      query: { accountId: '7', disposition: 'Shadow', proposed: 'true', page: '2' },
    });
    const req = s.http.expectOne(isList);
    expect(req.request.url).toContain('accountId=7');
    expect(req.request.url).toContain('disposition=Shadow');
    expect(req.request.url).toContain('proposed=true');
    expect(req.request.url).toContain('currentPage=2');
    req.flush(ok(paged([])));
    await s.render();
    expect(s.q('rs-panel-empty')).not.toBeNull();
  });

  it('without the account list (refused) the account filter is the id box it always was', async () => {
    s = setupPi(PiDecisionsPageComponent);
    s.http.expectOne(isList).flush(ok(paged([piDecision()])));
    answerAccounts();
    await s.render();
    const box = s.q('pi-dec-account') as HTMLInputElement;
    expect(box.tagName).toBe('INPUT');
    typeInto(box, '8');
    await s.render();
    const req = s.http.expectOne(isList);
    expect(req.request.url).toContain('accountId=8');
    req.flush(ok(paged([])));
  });

  it('a plain 404 is "not available yet", never an error', async () => {
    s = setupPi(PiDecisionsPageComponent);
    s.http.expectOne(isList).flush(null, { status: 404, statusText: 'Not Found' });
    await s.render();
    expect(s.q('pi-dec-unavailable')).not.toBeNull();
    expect(s.q('rs-panel-error')).toBeNull();
  });
});
