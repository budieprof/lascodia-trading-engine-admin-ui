import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { PiApplicationsPageComponent } from './pi-applications.component';
import { PI_URL, ok, paged, typeInto } from '../../testing/pi-fixtures';
import {
  APPLY_REFUSAL,
  piApplication,
  piProposalRefusal,
  piRefusedApplication,
} from '../../testing/pi-observe-fixtures';
import { setupPi, teardown, type PiSetup } from '../../testing/pi-testbed';

const LIST = `${PI_URL}/applications/list`;
const isList = (r: { url: string }) => r.url.startsWith(LIST);
const isRefusals = (r: { url: string }) => r.url.includes('/applications/refusals');
const isAccounts = (r: { url: string }) => r.url.includes('/trading-account/list');

describe('PiApplicationsPageComponent (PI-6 change history)', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<PiApplicationsPageComponent> | null = null;
  afterEach(() => {
    for (const r of s?.http.match(isRefusals) ?? []) r.flush(ok(paged([])));
    for (const r of s?.http.match(isAccounts) ?? []) r.flush(ok(paged([])));
    teardown(s);
    s = null;
  });

  function open(query?: Record<string, string>) {
    s = setupPi(PiApplicationsPageComponent, { query });
    // the account picker's read is refused here: it falls back to the id box
    for (const r of s.http.match(isAccounts)) r.flush({ data: null, status: false, message: 'no', responseCode: '-11' });
  }

  it('one job per cell: id link, kind, account → allocation, decision, status with the live marker, times, refusal in the engine’s words', async () => {
    open();
    s!.http
      .expectOne(isList)
      .flush(
        ok(
          paged([
            piApplication(),
            piRefusedApplication(),
            piApplication({ id: 82, kind: 'Revert', revertsApplicationId: 81, decisionId: null, status: 'Proposed', appliedAtUtc: null }),
          ], 3),
        ),
      );
    await s!.render();
    const row = s!.q('pi-apps-row-81')!;
    expect(row.querySelector('a[href="/portfolio-intelligence/applications/81"]')).not.toBeNull();
    expect(row.querySelector('a[href="/portfolio-intelligence/accounts/7/allocation"]')).not.toBeNull();
    expect(row.querySelector('a[href="/portfolio-intelligence/decisions/41"]')).not.toBeNull();
    expect(s!.q('pi-apps-live-81')!.textContent).toContain('In effect on the live account');
    expect(s!.q('pi-apps-live-83')).toBeNull();
    expect(s!.q('pi-apps-refusal-83')!.textContent).toContain(APPLY_REFUSAL);
    expect(s!.q('pi-apps-refusal-83')!.textContent).toContain('Not eligible');
    // a revert names what it reverts, and a Proposed row shows its expiry
    expect(s!.q('pi-apps-row-82')!.textContent).toContain('Revert ↺ #81');
    expect(s!.q('pi-apps-row-82')!.textContent).toContain('expires');
    expect(s!.q('pi-apps-pager')!.textContent).toContain('1–3 of 3 applications');
    expect(s!.q('pi-apps-live')!.textContent).toContain('Live accounts');
    expect(s!.q('pi-apps-filter')!.textContent!.trim()).toBe('Filter');
  });

  it('filters are read from the address bar and sent as before; applying writes them back', async () => {
    open({ accountId: '7', status: 'Applied', kind: 'Apply', decisionId: '41' });
    const req = s!.http.expectOne(isList);
    expect(req.request.url).toContain('accountId=7');
    expect(req.request.url).toContain('decisionId=41');
    expect(req.request.url).toContain('status=Applied');
    expect(req.request.url).toContain('kind=Apply');
    req.flush(ok(paged([piApplication()])));
    await s!.render();
    // the propose-time refusals follow the same account / decision filters
    const refusals = s!.http.match(isRefusals);
    expect(refusals.some((r) => r.request.url.includes('accountId=7') && r.request.url.includes('decisionId=41'))).toBe(true);
    for (const r of refusals) r.flush(ok(paged([piProposalRefusal()])));
    await s!.render();
    expect(s!.q('pi-pr-cause-4401')!.textContent).toContain('not ShadowCandidate');
    expect((s!.q('pi-apps-status') as HTMLSelectElement).value).toBe('Applied');
  });

  it('a bad decision id is refused in words and nothing is sent', async () => {
    open();
    s!.http.expectOne(isList).flush(ok(paged([piApplication()])));
    await s!.render();
    typeInto(s!.q('pi-apps-decision'), 'abc');
    await s!.render();
    (s!.q('pi-apps-filter') as HTMLButtonElement).click();
    await s!.render();
    expect(s!.q('pi-apps-problem')!.textContent).toContain('positive whole numbers');
    s!.http.expectNone(isList);
  });

  it('a plain 404 (an engine without PI-6) is "not available yet"', async () => {
    open();
    s!.http.expectOne(isList).flush(null, { status: 404, statusText: 'Not Found' });
    await s!.render();
    expect(s!.q('pi-apps-unavailable')!.textContent).toContain('governed application (PI-6)');
  });
});
