import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { RiProposalsPageComponent } from './ri-proposals.component';
import { RI_URL, ok, paged, refused, typeInto } from '../../testing/ri-fixtures';
import {
  ROUTE_MISSING,
  routedPage,
  studioProposal,
  studySummary,
  type RoutedPage,
} from '../../testing/ri-fixtures-f4';

const RI_LIST = `${RI_URL}/proposals/list?source=agent&currentPage=1&itemCountPerPage=50`;
const STUDIES = 'http://test/api/v1/lascodia-trading-engine/research-studio/studies/list';
const PROPOSALS = 'http://test/api/v1/lascodia-trading-engine/research-studio/studies/7/proposals';

describe('RiProposalsPageComponent', () => {
  beforeAll(async () => resolveJitResources());
  let p: RoutedPage;

  afterEach(() => {
    p?.http.verify();
    TestBed.resetTestingModule();
  });

  async function open(): Promise<void> {
    p = await routedPage(RiProposalsPageComponent, 'proposals', '/ri/proposals', [
      'intel.read',
      'studio.read',
    ]);
  }

  it('an unpublished RI route is pending and falls back to one study with the agent filter', async () => {
    await open();
    p.http.expectOne(RI_LIST).flush('', ROUTE_MISSING);
    await p.render();
    expect(p.q('ri-pending')!.textContent).toContain('proposals/list?source=agent');
    expect(p.q('rs-panel-error')).toBeNull();
    const list = p.http.expectOne(STUDIES);
    expect(list.request.body).toMatchObject({ sortBy: 'UpdatedAtUtc', sortDirection: 'desc' });
    list.flush(ok(paged([studySummary()])));
    await p.render();
    const select = p.q('ri-proposals-study') as HTMLSelectElement;
    select.value = select.options[1].value;
    select.dispatchEvent(new Event('change'));
    await p.render();
    p.http.expectOne(PROPOSALS).flush(
      ok([
        studioProposal(),
        studioProposal({
          id: 62,
          initiatedBy: 'person:3',
          origin: 'Person',
          reason: 'Mine',
          runId: 9,
        }),
      ]),
    );
    await p.render();
    // Agents by default; the agent's text is marked untrusted.
    expect(p.q('ri-proposals-row-61')).not.toBeNull();
    expect(p.q('ri-proposals-row-62')).toBeNull();
    expect(
      p.q('ri-proposals-row-61')!.querySelector('[data-testid="ri-untrusted"]'),
    ).not.toBeNull();
    typeInto(p.q('ri-proposals-source'), 'other');
    await p.render();
    expect(p.q('ri-proposals-row-61')).toBeNull();
    expect(p.q('ri-proposals-row-62')!.textContent).toContain('run #9');
    typeInto(p.q('ri-proposals-source'), 'all');
    await p.render();
    expect(p.el().querySelectorAll('[data-testid^="ri-proposals-row-"]')).toHaveLength(2);
    expect(p.q('ri-proposals-open')!.getAttribute('href')).toContain(
      '/research-studio/7?tab=sharing',
    );
  });

  it('when the engine publishes the route its rows are shown (untyped, said so)', async () => {
    await open();
    p.http.expectOne(RI_LIST).flush(
      ok(
        paged([
          {
            id: 61,
            studyId: 7,
            status: 'Proposed',
            initiatedBy: 'agent:ri-agent-designer',
            reason: 'x',
          },
        ]),
      ),
    );
    await p.render();
    expect(p.q('ri-proposals-ri')!.textContent).toContain('#61');
    expect(p.q('ri-proposals-untyped')).not.toBeNull();
    expect(p.q('ri-proposals-fallback')).toBeNull();
  });

  it('a refusal of the RI route is an error, and a study without agent proposals says so', async () => {
    await open();
    p.http.expectOne(RI_LIST).flush(refused('boom', '-500'));
    await p.render();
    expect(p.q('rs-panel-error')!.textContent).toContain('boom');
    TestBed.resetTestingModule();
    await open();
    p.http.expectOne(RI_LIST).flush('', ROUTE_MISSING);
    await p.render();
    p.http.expectOne(STUDIES).flush(ok(paged([studySummary()])));
    await p.render();
    const select = p.q('ri-proposals-study') as HTMLSelectElement;
    select.value = select.options[1].value;
    select.dispatchEvent(new Event('change'));
    await p.render();
    p.http.expectOne(PROPOSALS).flush(ok([studioProposal({ initiatedBy: 'person:3' })]));
    await p.render();
    expect(p.q('ri-proposals-none')!.textContent).toContain('No proposals from this source');
  });
});
