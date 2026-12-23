import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { RiMandateDetailPageComponent } from './ri-mandate-detail.component';
import {
  RI_URL,
  ok,
  paged,
  refused,
  riAction,
  riMandate,
  riPolicy,
  riRun,
  typeInto,
} from '../../testing/ri-fixtures';
import { bootAt, type Harnessed } from '../../testing/ri-fixtures-f2';

const ROUTES = [{ path: 'ri/mandates/:id', component: RiMandateDetailPageComponent }];

describe('RiMandateDetailPageComponent', () => {
  beforeAll(async () => resolveJitResources());
  let h: Harnessed;

  afterEach(() => {
    h?.http.verify();
    TestBed.resetTestingModule();
  });

  const path = (url: string) => url.replace(RI_URL, '').split('?')[0];
  function flushReads(mandate: ReturnType<typeof riMandate> | object = riMandate()): void {
    for (const r of h.http.match(() => true)) {
      const p = path(r.request.url);
      if (p === '/mandates/12') r.flush(mandate);
      else if (p === '/policy') r.flush(ok(riPolicy()));
      else if (p === '/agent-runs/list') r.flush(ok(paged([riRun()])));
      else if (p === '/agent-actions/list')
        r.flush(
          ok(
            paged([
              riAction(),
              riAction({ id: 3002, decision: 'RefusedBudget', reason: 'budget exhausted' }),
            ]),
          ),
        );
      else throw new Error(`unexpected ${r.request.url}`);
    }
  }

  async function boot(...perms: string[]): Promise<void> {
    h = await bootAt(ROUTES, '/ri/mandates/12', perms);
  }

  it('shows loading, then the mandate, budgets, runs and gateway decisions; agent rationale is untrusted', async () => {
    await boot('intel.read');
    expect(h.q('rs-panel-loading')).not.toBeNull();
    flushReads(ok(riMandate()));
    await h.render();
    expect(h.q('ri-mandate-detail')!.textContent).toContain('Compression beyond momentum');
    expect(h.q('ri-mandate-issuer')!.textContent).toContain('agent');
    expect(h.q('ri-untrusted')).not.toBeNull();
    expect(h.q('ri-budget-computeSeconds')!.textContent).toContain('88 %');
    expect(h.q('ri-mandate-runs')!.textContent).toContain('#77');
    expect(h.q('ri-mandate-action-rows')!.textContent).toContain('Refused — budget');
    // Without intel.mandate no controls — and the lede says which key would allow them.
    expect(h.q('ri-mandate-pause')).toBeNull();
    expect(h.q('ri-mandate-detail')!.textContent).toContain('intel.mandate');
    // Kit anatomy: trail to the programme / question, refused calls counted, all-runs link, UTC times.
    expect(h.el().querySelector('nav[aria-label="Related records"]')!.textContent).toContain(
      'Programme',
    );
    expect(h.q('ri-mandate-kpi-refused')!.textContent).toContain('1');
    expect(h.q('ri-mandate-all-runs')!.getAttribute('href')).toContain('mandateId=12');
    expect(h.q('ri-mandate-action-rows')!.textContent).toContain('UTC');
  });

  it('not found and forbidden are their own states', async () => {
    await boot('intel.read');
    flushReads(refused('Mandate not found', '-14'));
    await h.render();
    expect(h.q('rs-panel-notFound')).not.toBeNull();
    TestBed.resetTestingModule();
    await boot('intel.read');
    for (const r of h.http.match(() => true))
      r.flush(refused('no', '-403'), { status: 403, statusText: 'Forbidden' });
    await h.render();
    expect(h.q('rs-panel-forbidden')).not.toBeNull();
  });

  it('narrowing refuses a raise; ONE confirm with the typed word gates the send', async () => {
    await boot('intel.read', 'intel.mandate');
    flushReads(ok(riMandate()));
    await h.render();
    h.q('ri-mandate-narrow-open')!.click();
    await h.render();
    // The form opens in a side drawer titled by its mode; programme and question are kept, not editable.
    const drawer = h.q('ri-mandate-edit-drawer')!;
    expect(drawer.getAttribute('role')).toBe('dialog');
    expect(drawer.textContent).toContain('Narrow (only shrinks)');
    expect(drawer.querySelector('[data-testid="ri-mandate-form-programme"]')).toBeNull();
    expect(h.q('ri-mandate-form-links-kept')!.textContent).toContain(
      'Kept as issued: programme #3',
    );
    typeInto(h.q('ri-mandate-form-trials'), '80');
    await h.render();
    expect(h.q('ri-mandate-problems')!.textContent).toContain(
      'Narrowing cannot raise the trial budget',
    );
    expect((h.q('ri-mandate-edit-send') as HTMLButtonElement).disabled).toBe(true);
    typeInto(h.q('ri-mandate-form-trials'), '20');
    await h.render();
    expect(h.q('ri-mandate-problems')).toBeNull();
    expect((h.q('ri-mandate-edit-send') as HTMLButtonElement).disabled).toBe(false);
    h.q('ri-mandate-edit-send')!.click();
    await h.render();
    // The dialog says what changes, then asks for the typed word; nothing is sent before it.
    const dialog = h.el().ownerDocument.querySelector('app-confirm-dialog [role="dialog"]')!;
    expect(dialog.textContent).toContain('Trials: 40 → 20');
    expect(h.button('Narrow')!.disabled).toBe(true);
    typeInto(h.q('typed-confirm'), 'NARROW');
    await h.render();
    h.button('Narrow')!.click();
    await h.render();
    const put = h.http.expectOne(`${RI_URL}/mandates/12`);
    expect(put.request.method).toBe('PUT');
    expect(put.request.body.mode).toBe('narrow');
    expect(put.request.body.expectedVersion).toBe(4);
    expect(put.request.body.spec.budgetTrials).toBe(20);
    put.flush(
      ok(
        riMandate({ budget: { ...riMandate().budget, trials: 20 }, version: 5 }),
        'Mandate narrowed.',
      ),
    );
    await h.render();
    for (const r of h.http.match(() => true)) r.flush(ok(paged([])));
    await h.render();
    expect(h.q('ri-mandate-notice')!.textContent).toContain('Mandate narrowed.');
    expect(h.q('ri-mandate-edit')).toBeNull();
    expect(h.q('ri-mandate-edit-drawer')).toBeNull();
  });

  it('closing the drawer drops the edit; extend is titled by its mode', async () => {
    await boot('intel.read', 'intel.mandate');
    flushReads(ok(riMandate()));
    await h.render();
    h.q('ri-mandate-extend-open')!.click();
    await h.render();
    const drawer = h.q('ri-mandate-edit-drawer')!;
    expect(drawer.textContent).toContain('Extend (within the standing policy)');
    (drawer.querySelector('button.close') as HTMLButtonElement).click();
    await h.render();
    expect(h.q('ri-mandate-edit-drawer')).toBeNull();
    expect(h.q('ri-mandate-edit')).toBeNull();
  });

  it('a version conflict reloads the mandate and says so', async () => {
    await boot('intel.read', 'intel.mandate');
    const soon = new Date(Date.now() + 10 * 86_400_000).toISOString();
    flushReads(ok(riMandate({ expiresAtUtc: soon })));
    await h.render();
    h.q('ri-mandate-extend-open')!.click();
    await h.render();
    h.q('ri-mandate-edit-send')!.click();
    await h.render();
    typeInto(h.q('typed-confirm'), 'EXTEND');
    await h.render();
    h.button('Extend')!.click();
    await h.render();
    h.http
      .expectOne(`${RI_URL}/mandates/12`)
      .flush(refused('The mandate changed since it was read (version conflict).', '-409'));
    await h.render();
    flushReads(ok(riMandate({ version: 6 })));
    await h.render();
    expect(h.q('ri-mandate-notice')!.textContent).toContain('changed since this page loaded');
  });

  it('revoking needs a reason AND the typed word REVOKE', async () => {
    await boot('intel.read', 'intel.mandate');
    flushReads(ok(riMandate()));
    await h.render();
    h.q('ri-mandate-revoke')!.click();
    await h.render();
    typeInto(h.q('rs-reason'), 'Superseded by a sharper question');
    await h.render();
    const confirm = h.q('rs-reason-confirm') as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    typeInto(h.q('typed-confirm'), 'REVOKE');
    await h.render();
    expect(confirm.disabled).toBe(false);
    confirm.click();
    await h.render();
    const post = h.http.expectOne(`${RI_URL}/mandates/12/revoke`);
    expect(post.request.body).toEqual({
      expectedVersion: 4,
      reason: 'Superseded by a sharper question',
    });
    post.flush(ok(riMandate({ status: 'Revoked', version: 5 })));
    await h.render();
    for (const r of h.http.match(() => true)) r.flush(ok(paged([])));
    await h.render();
    expect(h.q('ri-mandate-status')!.textContent).toContain('Revoked');
    expect(h.q('ri-mandate-terminal')!.textContent).toContain('revoked');
    expect(h.q('ri-mandate-pause')).toBeNull();
  });

  it('pausing needs a reason and the typed word PAUSE', async () => {
    await boot('intel.read', 'intel.mandate');
    flushReads(ok(riMandate()));
    await h.render();
    h.q('ri-mandate-pause')!.click();
    await h.render();
    typeInto(h.q('rs-reason'), 'Budget review first');
    await h.render();
    const confirm = h.q('rs-reason-confirm') as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    typeInto(h.q('typed-confirm'), 'PAUSE');
    await h.render();
    expect(confirm.disabled).toBe(false);
    confirm.click();
    await h.render();
    const post = h.http.expectOne(`${RI_URL}/mandates/12/pause`);
    expect(post.request.body).toEqual({ expectedVersion: 4, reason: 'Budget review first' });
    post.flush(ok(riMandate({ status: 'Paused', version: 5 })));
    await h.render();
    for (const r of h.http.match(() => true)) r.flush(ok(paged([])));
    await h.render();
  });

  it('the revoke dialog starts on Cancel and shows no problem before anything is typed', async () => {
    await boot('intel.read', 'intel.mandate');
    flushReads(ok(riMandate()));
    await h.render();
    h.q('ri-mandate-revoke')!.click();
    await h.render();
    expect(h.q('rs-reason-cancel')!.hasAttribute('data-autofocus')).toBe(true);
    expect(h.el().querySelector('[data-testid="rs-reason-dialog"] .problem')).toBeNull();
    typeInto(h.q('typed-confirm'), 'REV');
    await h.render();
    expect(h.q('rs-reason-dialog')!.textContent).toContain('Type REVOKE to confirm.');
  });

  it('a paused mandate offers resume; an approval-pending answer is not a failure', async () => {
    await boot('intel.read', 'intel.mandate');
    flushReads(ok(riMandate({ status: 'Paused' })));
    await h.render();
    expect(h.q('ri-mandate-pause')).toBeNull();
    h.q('ri-mandate-resume')!.click();
    await h.render();
    typeInto(h.q('rs-reason'), 'Maintenance finished');
    await h.render();
    (h.q('rs-reason-confirm') as HTMLButtonElement).click();
    await h.render();
    h.http.expectOne(`${RI_URL}/mandates/12/resume`).flush({
      data: null,
      status: false,
      message: 'Waiting for a second approver.',
      responseCode: '-202-approval',
    });
    await h.render();
    expect(h.q('ri-mandate-notice')!.textContent).toContain('second approver');
    expect(h.q('rs-reason-dialog')).toBeNull();
  });
});
