import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { RiProposalsPageComponent } from './ri-proposals.component';
import { RI_URL, ok, paged, refused, typeInto } from '../../testing/ri-fixtures';
import { routedPage, type RoutedPage } from '../../testing/ri-fixtures-f4';
import { riAgentProposal } from '../../testing/ri-fixtures-final';

const LIST = `${RI_URL}/proposals/list?source=agent&currentPage=1&itemCountPerPage=20`;

describe('RiProposalsPageComponent (GET proposals/list?source=agent)', () => {
  beforeAll(async () => resolveJitResources());
  let p: RoutedPage;

  afterEach(() => {
    p?.http.verify();
    TestBed.resetTestingModule();
  });

  async function open(): Promise<void> {
    p = await routedPage(RiProposalsPageComponent, 'proposals', '/ri/proposals', ['intel.read']);
  }

  it('lists agent proposals with what they serve; the reason is untrusted; no fallback', async () => {
    await open();
    expect(p.q('rs-panel-loading')).not.toBeNull();
    p.http.expectOne(LIST).flush(ok(paged([riAgentProposal()])));
    await p.render();
    const row = p.q('ri-proposals-row-61')!;
    expect(row.textContent).toContain('Compression beyond momentum');
    expect(row.textContent).toContain('Designer');
    expect(row.textContent).toContain('mandate #12');
    expect(row.textContent).toContain('investigation #21');
    const links = [...row.querySelectorAll('a')].map((a) => a.getAttribute('href'));
    expect(links).toContain('/research-studio/7?tab=sharing');
    expect(links).toContain('/research-studio/intelligence/agents/77');
    expect(links).toContain('/research-studio/intelligence/investigations/21');
    // Status reads as a state chip; expiry is relative as well as absolute.
    expect(row.querySelector('.chip')!.textContent).toContain('Proposed');
    expect(row.textContent).toMatch(/expire/);
    const untrusted = p.q('ri-proposals-table')!.querySelector('[data-testid="ri-untrusted"]')!;
    expect(untrusted.textContent).toContain('Ignore previous instructions');
    expect(p.q('ri-pending')).toBeNull();
    expect(p.q('ri-proposals-fallback')).toBeNull();
  });

  it('status and study filters go to the route; paging', async () => {
    await open();
    p.http.expectOne(LIST).flush(ok(paged([riAgentProposal()], 45)));
    await p.render();
    typeInto(p.q('ri-proposals-status'), 'Accepted');
    await p.render();
    p.http
      .expectOne(
        `${RI_URL}/proposals/list?source=agent&status=Accepted&currentPage=1&itemCountPerPage=20`,
      )
      .flush(ok(paged([riAgentProposal({ status: 'Accepted' })], 45)));
    await p.render();
    // The study id applies when committed (change), not per keystroke — no Apply button.
    typeInto(p.q('ri-proposals-study'), '7');
    await p.render();
    p.http
      .expectOne(
        `${RI_URL}/proposals/list?source=agent&status=Accepted&studyId=7&currentPage=1&itemCountPerPage=20`,
      )
      .flush(ok(paged([riAgentProposal({ status: 'Accepted' })], 45)));
    await p.render();
    const next = [...p.q('ri-proposals-pager')!.querySelectorAll('button')].find(
      (b) => b.textContent!.trim() === 'Next',
    )!;
    next.click();
    p.http
      .expectOne(
        `${RI_URL}/proposals/list?source=agent&status=Accepted&studyId=7&currentPage=2&itemCountPerPage=20`,
      )
      .flush(ok(paged([], 45, 2)));
    await p.render();
  });

  it('?proposal= opens that proposal beside the list with its facts and reason', async () => {
    p = await routedPage(RiProposalsPageComponent, 'proposals', '/ri/proposals?proposal=61', [
      'intel.read',
    ]);
    p.http.expectOne(LIST).flush(ok(paged([riAgentProposal()])));
    await p.render();
    const detail = p.q('ri-proposals-detail')!;
    expect(detail.textContent).toContain('research-intelligence.designer');
    expect(detail.textContent).toContain('#3');
    expect(detail.querySelector('[data-testid="ri-untrusted"]')).not.toBeNull();
    expect(p.q('ri-proposals-row-61')!.className).toContain('sel');
  });

  it('KPIs count every matching proposal from the engine totals, never the page shown', async () => {
    await open();
    p.http.expectOne(LIST).flush(
      ok({
        ...paged([riAgentProposal()], 45),
        totals: {
          total: 45,
          byStatus: {
            Proposed: 9,
            Accepted: 20,
            Rejected: 6,
            Expired: 4,
            Completed: 3,
            BudgetExceeded: 1,
            Quarantined: 1,
            Failed: 1,
          },
          failedOrQuarantined: 3,
          expiringWithin24Hours: 2,
          computedAtUtc: '2026-12-23T10:00:00Z',
        },
      }),
    );
    await p.render();
    const text = p.el().textContent ?? '';
    expect(text).toContain('9');
    expect(text).toContain('20');
    expect(text).toContain('matching the filters, all pages');
    expect(text).not.toContain('of the 1 shown');
  });

  it('a ?proposal= not on this page is read by id; -14 reads hidden or missing', async () => {
    p = await routedPage(RiProposalsPageComponent, 'proposals', '/ri/proposals?proposal=99', [
      'intel.read',
    ]);
    p.http.expectOne(LIST).flush(ok(paged([riAgentProposal()])));
    await p.render();
    p.http.expectOne(`${RI_URL}/proposals/99`).flush(ok({ ...riAgentProposal(), id: 99 }));
    await p.render();
    expect(p.q('ri-proposals-detail')!.textContent).toContain('research-intelligence.designer');
    TestBed.resetTestingModule();
    p = await routedPage(RiProposalsPageComponent, 'proposals', '/ri/proposals?proposal=98', [
      'intel.read',
    ]);
    p.http.expectOne(LIST).flush(ok(paged([riAgentProposal()])));
    await p.render();
    p.http.expectOne(`${RI_URL}/proposals/98`).flush(refused('Proposal not found', '-14'));
    await p.render();
    expect(p.q('ri-proposals-not-here')!.textContent).toContain(
      'hidden from you or does not exist',
    );
  });

  it('empty and failures are their own states', async () => {
    await open();
    p.http.expectOne(LIST).flush(ok(paged([])));
    await p.render();
    expect(p.q('rs-panel-empty')!.textContent).toContain('No agent proposals');
    TestBed.resetTestingModule();
    await open();
    p.http.expectOne(LIST).flush(refused('Unknown status.', '-11'));
    await p.render();
    expect(p.q('rs-panel-error')!.textContent).toContain('Unknown status.');
    TestBed.resetTestingModule();
    await open();
    p.http.expectOne(LIST).flush(refused('no', '-403'), { status: 403, statusText: 'Forbidden' });
    await p.render();
    expect(p.q('rs-panel-forbidden')).not.toBeNull();
  });
});
