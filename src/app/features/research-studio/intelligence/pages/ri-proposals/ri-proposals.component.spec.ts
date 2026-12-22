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
    expect(links).toContain('/ri/agents/77');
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
    typeInto(p.q('ri-proposals-study'), '7');
    await p.render();
    p.q('ri-proposals-apply')!.click();
    p.http
      .expectOne(
        `${RI_URL}/proposals/list?source=agent&status=Accepted&studyId=7&currentPage=1&itemCountPerPage=20`,
      )
      .flush(ok(paged([riAgentProposal({ status: 'Accepted' })], 45)));
    await p.render();
    p.q('ri-proposals-next')!.click();
    p.http
      .expectOne(
        `${RI_URL}/proposals/list?source=agent&status=Accepted&studyId=7&currentPage=2&itemCountPerPage=20`,
      )
      .flush(ok(paged([], 45, 2)));
    await p.render();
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
