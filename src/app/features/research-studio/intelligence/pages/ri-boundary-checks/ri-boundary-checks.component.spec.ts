import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { RiBoundaryChecksPageComponent } from './ri-boundary-checks.component';
import { RI_URL, ok, paged, refused, typeInto } from '../../testing/ri-fixtures';
import { routedPage, type RoutedPage } from '../../testing/ri-fixtures-f4';
import { riBoundaryCrossed, riBoundaryStopped } from '../../testing/ri-fixtures-method';

const LIST = (r: { urlWithParams: string }) =>
  r.urlWithParams.startsWith(`${RI_URL}/boundary-checks/list?`);

describe('RiBoundaryChecksPageComponent (RI-12 list)', () => {
  beforeAll(async () => resolveJitResources());
  let p: RoutedPage;

  afterEach(() => {
    p?.http.verify();
    TestBed.resetTestingModule();
  });

  it('lists Crossed / Stopped with their verdicts; filters by outcome and agent run (deep link too)', async () => {
    p = await routedPage(
      RiBoundaryChecksPageComponent,
      'boundary-checks',
      '/ri/boundary-checks?agentRunId=77',
      ['intel.read'],
    );
    const first = p.http.expectOne(LIST);
    expect(first.request.urlWithParams).toContain('agentRunId=77');
    first.flush(ok(paged([riBoundaryStopped(), riBoundaryCrossed()])));
    await p.render();
    expect(p.q('ri-bc-row-71')!.textContent).toContain('Stopped at objections');
    expect(p.q('ri-bc-row-70')!.textContent).toContain('Crossed');
    const sel = p.q('ri-bc-outcome') as HTMLSelectElement;
    sel.value = 'Stopped';
    sel.dispatchEvent(new Event('change'));
    await p.render();
    (p.el().querySelector('form.filters button[type="submit"]') as HTMLButtonElement).click();
    const next = p.http.expectOne(LIST);
    expect(next.request.urlWithParams).toContain('outcome=Stopped');
    next.flush(ok(paged([riBoundaryStopped()])));
    await p.render();
  });

  it('KPIs are the engine totals over every check, not the rows on the page', async () => {
    p = await routedPage(RiBoundaryChecksPageComponent, 'boundary-checks', '/ri/boundary-checks', [
      'intel.read',
    ]);
    p.http.expectOne(LIST).flush(
      ok({
        ...paged([riBoundaryStopped(), riBoundaryCrossed()], 60),
        totals: {
          total: 60,
          byBoundary: { Confirmation: 40, Handoff: 20 },
          byOutcome: { Crossed: 45, Stopped: 12, Replayed: 3 },
          byStopCheck: { objections: 9, mandate: 3 },
          computedAtUtc: '2026-12-23T10:00:00Z',
        },
      }),
    );
    await p.render();
    expect(p.q('ri-bc-kpi-crossed')!.textContent).toContain('45');
    expect(p.q('ri-bc-kpi-stopped')!.textContent).toContain('12');
    expect(p.q('ri-bc-kpi-replayed')!.textContent).toContain('3');
    expect(p.q('ri-bc-kpi-top-stop')!.closest('li')!.textContent).toContain('objections');
    expect(p.q('ri-bc-kpi-top-stop')!.closest('li')!.textContent).toContain('9 of the 12');
  });

  it('filters by question and investigation on the engine (deep links too)', async () => {
    p = await routedPage(
      RiBoundaryChecksPageComponent,
      'boundary-checks',
      '/ri/boundary-checks?investigationId=21&questionId=41',
      ['intel.read'],
    );
    const req = p.http.expectOne(LIST);
    expect(req.request.urlWithParams).toContain('investigationId=21');
    expect(req.request.urlWithParams).toContain('questionId=41');
    req.flush(ok(paged([riBoundaryStopped()])));
    await p.render();
    expect((p.q('ri-bc-question') as HTMLInputElement).value).toBe('41');
    // the stop premise is its own column; subject, run, question and mandate are links; times say UTC
    const row = p.q('ri-bc-row-71')!;
    const hrefs = [...row.querySelectorAll('a')].map((a) => a.getAttribute('href'));
    expect(hrefs[0]).toBe('/research-studio/intelligence/boundary-checks/71');
    expect(hrefs).toContain('/research-studio/intelligence/agents/77');
    expect(hrefs).toContain('/research-studio/intelligence/questions/41');
    expect(hrefs).toContain('/research-studio/intelligence/mandates/12');
    expect(row.textContent).toContain('UTC');
    expect(p.q('ri-bc-table')!.querySelector('caption')!.textContent).not.toContain('times in UTC');
    expect(p.q('ri-bc-pager')!.textContent).toContain('Showing 1–1 of 1');
    expect(p.el().textContent).toContain('Most common stop');
  });

  it('a malformed id is refused without a call; the engine -11 is shown', async () => {
    p = await routedPage(RiBoundaryChecksPageComponent, 'boundary-checks', '/ri/boundary-checks', [
      'intel.read',
    ]);
    p.http.expectOne(LIST).flush(refused('Unknown outcome (Crossed | Stopped | Replayed).', '-11'));
    await p.render();
    expect(p.el().textContent).toContain('Unknown outcome');
    typeInto(p.q('ri-bc-run'), 'x');
    await p.render();
    (p.el().querySelector('form.filters button[type="submit"]') as HTMLButtonElement).click();
    await p.render();
    expect(p.el().textContent).toContain('positive whole number');
  });
});
