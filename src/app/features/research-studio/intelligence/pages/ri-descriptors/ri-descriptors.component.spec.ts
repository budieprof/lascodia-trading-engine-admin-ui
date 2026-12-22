import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { RiDescriptorsPageComponent } from './ri-descriptors.component';
import { RI_URL, ok, paged, refused, typeInto } from '../../testing/ri-fixtures';
import { routedPage, type RoutedPage } from '../../testing/ri-fixtures-f4';
import { riDescriptorSummary } from '../../testing/ri-fixtures-judgment';

const LIST = (extra = '', page = 1) =>
  `${RI_URL}/descriptors/list?${extra}currentOnly=true&currentPage=${page}&itemCountPerPage=20`;

const button = (p: RoutedPage, text: string) =>
  [...p.el().ownerDocument.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)!;

describe('RiDescriptorsPageComponent (GET descriptors/list, POST descriptors/backfill)', () => {
  beforeAll(async () => resolveJitResources());
  let p: RoutedPage;

  afterEach(() => {
    p?.http.verify();
    TestBed.resetTestingModule();
  });

  async function open(perms = ['intel.read'], url = '/ri/descriptors'): Promise<void> {
    p = await routedPage(RiDescriptorsPageComponent, 'descriptors', url, perms);
  }

  it('lists descriptors: executed implementation, known/unknown facts, the Ambiguous flag; total from the engine', async () => {
    await open();
    expect(p.q('rs-panel-loading')).not.toBeNull();
    p.http.expectOne(LIST()).flush(
      ok(
        paged(
          [
            riDescriptorSummary(),
            riDescriptorSummary({
              id: 32,
              status: 'Ambiguous',
              title: 'Prose ledger unit',
              unknownFacts: 30,
            }),
          ],
          41,
        ),
      ),
    );
    await p.render();
    const row = p.q('ri-descriptors-row-31')!;
    expect(row.textContent).toContain('local symmetric gradient boosting');
    expect(row.textContent).toContain('30 known');
    expect(row.textContent).toContain('12 unknown');
    expect(row.querySelector('a')!.getAttribute('href')).toBe(
      '/research-studio/intelligence/descriptors/31',
    );
    expect(
      p.q('ri-descriptors-row-32')!.querySelector('[data-testid="ri-descriptors-ambiguous"]'),
    ).not.toBeNull();
    expect(p.q('ri-descriptors-total')!.textContent).toContain('41 descriptors');
    expect(p.q('ri-descriptors-total')!.textContent).toContain('Page 1 of 3');
    // Readable source kind, the denominator of the facts, UTC time, the question and a related-work shortcut.
    expect(row.textContent).toContain('Ledger unit');
    expect(row.textContent).toContain('30 known of 42');
    expect(row.textContent).toContain('UTC');
    const hrefs = [...row.querySelectorAll('a')].map((a) => a.getAttribute('href'));
    expect(hrefs).toContain('/research-studio/intelligence/questions/41');
    expect(hrefs).toContain(
      '/research-studio/intelligence/related?subjectKind=descriptor&subjectId=31',
    );
    // no backfill without intel.admin
    expect(p.q('ri-descriptors-backfill')).toBeNull();
  });

  it('filters are flat query parameters (enum names); paging', async () => {
    await open();
    p.http.expectOne(LIST()).flush(ok(paged([riDescriptorSummary()], 45)));
    await p.render();
    typeInto(p.q('ri-descriptors-status'), 'Ambiguous');
    await p.render();
    p.http.expectOne(LIST('status=Ambiguous&')).flush(ok(paged([riDescriptorSummary()], 45)));
    await p.render();
    typeInto(p.q('ri-descriptors-source'), 'StudioRun');
    await p.render();
    p.http
      .expectOne(LIST('sourceKind=StudioRun&status=Ambiguous&'))
      .flush(ok(paged([riDescriptorSummary()], 45)));
    await p.render();
    typeInto(p.q('ri-descriptors-search'), 'T33');
    p.q('ri-descriptors-apply')!.click();
    p.http
      .expectOne(LIST('sourceKind=StudioRun&status=Ambiguous&search=T33&'))
      .flush(ok(paged([riDescriptorSummary()], 45)));
    await p.render();
    p.q('ri-descriptors-next')!.click();
    p.http
      .expectOne(LIST('sourceKind=StudioRun&status=Ambiguous&search=T33&', 2))
      .flush(ok(paged([riDescriptorSummary()], 45, 2)));
    await p.render();
  });

  it('?status= deep-links a filter', async () => {
    await open(['intel.read'], '/ri/descriptors?status=Ambiguous');
    p.http.expectOne(LIST('status=Ambiguous&')).flush(ok(paged([])));
    await p.render();
    expect(p.q('rs-panel-empty')!.textContent).toContain('No descriptors match');
  });

  it('a refusal, a forbidden read and an empty answer are distinct states', async () => {
    await open();
    p.http.expectOne(LIST()).flush(refused('status is Pending, Accepted or Ambiguous.', '-11'));
    await p.render();
    expect(p.q('rs-panel-error')!.textContent).toContain(
      'status is Pending, Accepted or Ambiguous.',
    );
    TestBed.resetTestingModule();
    await open();
    p.http.expectOne(LIST()).flush(refused('no', '-403'), { status: 403, statusText: 'Forbidden' });
    await p.render();
    expect(p.q('rs-panel-forbidden')).not.toBeNull();
  });

  it('LEAK CHECK: sealed rows are marked for intel.admin, and never rendered for anyone else', async () => {
    await open(['intel.read', 'intel.admin']);
    p.http.expectOne(LIST()).flush(
      ok(
        paged(
          [
            riDescriptorSummary(),
            riDescriptorSummary({
              id: 33,
              title: 'SEALED-DESCRIPTOR-TITLE',
              sealedForEvaluation: true,
            }),
          ],
          2,
        ),
      ),
    );
    await p.render();
    expect(
      p.q('ri-descriptors-row-33')!.querySelector('[data-testid="ri-sealed-badge"]'),
    ).not.toBeNull();
    TestBed.resetTestingModule();
    // Without intel.admin the engine removes sealed rows BEFORE paging (total 1); even if one slipped through it is dropped.
    await open();
    p.http.expectOne(LIST()).flush(
      ok(
        paged(
          [
            riDescriptorSummary(),
            riDescriptorSummary({
              id: 33,
              title: 'SEALED-DESCRIPTOR-TITLE',
              sealedForEvaluation: true,
            }),
          ],
          1,
        ),
      ),
    );
    await p.render();
    expect(p.q('ri-descriptors-row-33')).toBeNull();
    expect(p.el().textContent).not.toContain('SEALED-DESCRIPTOR-TITLE');
    expect(p.q('ri-descriptors-total')!.textContent).toContain('1 descriptors');
    expect(p.el().textContent).not.toMatch(/withheld|hidden|sealed/i);
  });

  it('intel.admin: the optional backfill is confirmed first and reports the engine’s counts', async () => {
    await open(['intel.read', 'intel.admin']);
    p.http.expectOne(LIST()).flush(ok(paged([riDescriptorSummary()])));
    await p.render();
    p.q('ri-descriptors-backfill')!.click();
    await p.render();
    p.http.expectNone(`${RI_URL}/descriptors/backfill`);
    button(p, 'Run backfill').click();
    await p.render();
    const req = p.http.expectOne(`${RI_URL}/descriptors/backfill`);
    expect(req.request.method).toBe('POST');
    req.flush(
      ok(
        {
          studioRuns: 3,
          registrations: 1,
          ledgerUnits: 9,
          programmeStudies: 0,
          written: 4,
          unchanged: 9,
        },
        'Descriptors backfilled.',
      ),
    );
    await p.render();
    p.http.expectOne(LIST()).flush(ok(paged([riDescriptorSummary()])));
    await p.render();
    expect(p.q('ri-descriptors-backfilled')!.textContent).toContain('4 written, 9 unchanged');
  });

  it('a refused backfill is shown in place; a parked one is pending, not failed', async () => {
    await open(['intel.read', 'intel.admin']);
    p.http.expectOne(LIST()).flush(ok(paged([])));
    await p.render();
    p.q('ri-descriptors-backfill')!.click();
    await p.render();
    button(p, 'Run backfill').click();
    p.http.expectOne(`${RI_URL}/descriptors/backfill`).flush(refused('Sealing is busy.', '-11'));
    await p.render();
    expect(p.q('ri-descriptors-notice')!.textContent).toContain('Sealing is busy.');
    p.q('ri-descriptors-backfill')!.click();
    await p.render();
    button(p, 'Run backfill').click();
    p.http
      .expectOne(`${RI_URL}/descriptors/backfill`)
      .flush(refused('Parked for a second approver.', '-202-approval'));
    await p.render();
    expect(p.q('ri-descriptors-notice')!.className).toContain('notice--warn');
  });
});
