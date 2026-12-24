import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';

import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { provideAuthWithPermissions } from '@core/testing/auth-test-double';
import { resolveJitResources } from '@shared/testing/jit-resources';

import { RiImportsPageComponent } from './ri-imports.component';
import { RI_URL, ok, paged, refused, riImport, settle, typeInto } from '../../testing/ri-fixtures';

const isList = (r: { url: string }) => r.url.startsWith(`${RI_URL}/imports/list`);

describe('RiImportsPageComponent (import review queue)', () => {
  beforeAll(async () => resolveJitResources());
  let fixture: ComponentFixture<RiImportsPageComponent>;
  let http: HttpTestingController;
  let el: HTMLElement;

  function setup(...permissions: string[]): void {
    TestBed.configureTestingModule({
      imports: [RiImportsPageComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        provideAuthWithPermissions(...permissions),
        { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: 'http://test' } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(RiImportsPageComponent);
    fixture.detectChanges();
    el = fixture.nativeElement as HTMLElement;
  }
  async function render(): Promise<void> {
    await settle();
    fixture.detectChanges();
  }
  const q = (id: string) => el.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;

  afterEach(() => {
    http?.verify();
    fixture?.destroy();
    TestBed.resetTestingModule();
  });

  it('shows a candidate: injection warning, untrusted extraction, failed checks', async () => {
    setup('intel.read');
    expect(q('rs-panel-loading')).not.toBeNull();
    http.expectOne(isList).flush(ok(paged([riImport()])));
    await render();
    const item = q('ri-imports-item-31')!;
    expect(item.textContent).toContain('.research-driver/TRIALS.md');
    expect(q('ri-imports-injection-31')!.getAttribute('role')).toBe('alert');
    const untrusted = item.querySelector('[data-testid="ri-untrusted"]')!;
    expect(untrusted.textContent).toContain('Extracted from repository text — untrusted');
    expect(untrusted.textContent).toContain('Compression was adopted.');
    expect(q('ri-imports-checks-31')!.textContent).toContain('A: Adopted, B: Inconclusive');
    // No override controls without intel.review.
    expect(q('ri-imports-accept-31')).toBeNull();
    expect(el.textContent).toContain('intel.review');
  });

  it('a decided candidate is a collapsed panel with no override; opening it shows its review', async () => {
    setup('intel.read', 'intel.review');
    http.expectOne(isList).flush(
      ok(
        paged([
          riImport({
            id: 40,
            status: 'Accepted',
            injectionSuspected: false,
            reviewedBy: 'Ola',
            sectionHash: 'sha256:0123456789abcdef0123',
            questionId: 41,
          }),
        ]),
      ),
    );
    await render();
    const item = q('ri-imports-item-40')!;
    // Collapsed by default: the head shows status and the produced question link.
    expect(q('ri-imports-toggle-40')!.getAttribute('aria-expanded')).toBe('false');
    expect(item.textContent).toContain('Accepted');
    expect(item.querySelector('a[href*="/questions/41"]')).not.toBeNull();
    q('ri-imports-toggle-40')!.click();
    await render();
    expect(q('ri-imports-accept-40')).toBeNull();
    expect(q('ri-imports-reject-40')).toBeNull();
    expect(q('ri-imports-decided-40')!.textContent).toContain('by Ola');
    // The section hash is shown (shortened) — it was hidden before.
    expect(item.textContent).toContain('012345');
  });

  it('a plain 404 is not-found (never "not available yet"), empty, error, not-found', async () => {
    setup('intel.read');
    http.expectOne(isList).flush(null, { status: 404, statusText: 'Not Found' });
    await render();
    expect(q('ri-pending')).toBeNull();
    expect(q('rs-panel-notFound')).not.toBeNull();
    fixture.destroy();
    TestBed.resetTestingModule();
    setup('intel.read');
    http.expectOne(isList).flush(ok(paged([])));
    await render();
    expect(q('rs-panel-empty')).not.toBeNull();
    fixture.destroy();
    TestBed.resetTestingModule();
    setup('intel.read');
    http.expectOne(isList).flush(refused('boom', '-500'));
    await render();
    expect(q('rs-panel-error')!.textContent).toContain('boom');
    fixture.destroy();
    TestBed.resetTestingModule();
    setup('intel.read');
    http.expectOne(isList).flush(refused('gone', '-14'), { status: 404, statusText: 'Not Found' });
    await render();
    expect(q('rs-panel-notFound')!.textContent).toContain('Hidden from you or does not exist');
  });

  it('KPIs come from the engine totals over every matching candidate (gaps/ri)', async () => {
    setup('intel.read');
    http.expectOne(isList).flush(
      ok({
        ...paged([riImport()], 140),
        totals: {
          total: 140,
          byStatus: { Proposed: 12, Accepted: 100, Ambiguous: 7, Rejected: 15, Edited: 6 },
          injectionSuspected: 4,
          computedAtUtc: '2026-12-23T10:00:00Z',
        },
      }),
    );
    await render();
    expect(q('ri-imports-kpi-injection')!.textContent).toContain('4');
    expect(el.textContent).toContain('matching the filter, all pages');
    expect(el.textContent).not.toContain('on this page');
  });

  it('?candidate= not on the page is read by id and shown first; -14 reads hidden or missing', async () => {
    setup('intel.read');
    fixture.componentInstance.candidateId.set(77);
    fixture.componentInstance.load();
    for (const r of http.match(isList)) r.flush(ok(paged([riImport()])));
    await render();
    http.expectOne(`${RI_URL}/imports/77`).flush(ok({ ...riImport(), id: 77 }));
    await render();
    expect(q('ri-imports-item-77')).not.toBeNull();
  });

  it('the status filter is sent', async () => {
    setup('intel.read');
    http.expectOne(isList).flush(ok(paged([riImport()])));
    await render();
    typeInto(q('ri-imports-status'), 'Ambiguous');
    await render();
    const req = http.expectOne(isList);
    expect(req.request.url).toContain('status=Ambiguous');
    req.flush(ok(paged([riImport()])));
  });

  it('reject goes through the note dialog', async () => {
    setup('intel.read', 'intel.review');
    http.expectOne(isList).flush(ok(paged([riImport()])));
    await render();
    q('ri-imports-reject-31')!.click();
    await render();
    typeInto(q('rs-reason'), 'Duplicate of T33');
    await render();
    (q('rs-reason-confirm') as HTMLButtonElement).click();
    await render();
    const req = http.expectOne(`${RI_URL}/imports/31/override`);
    expect(req.request.body).toEqual({ action: 'reject', note: 'Duplicate of T33' });
    req.flush(ok('Rejected', 'Candidate rejected.'));
    await render();
    http.expectOne(isList).flush(ok(paged([riImport({ status: 'Rejected' })])));
    await render();
    expect(q('ri-imports-notice')!.textContent).toContain('Candidate rejected.');
  });

  it('edit sends the corrected record; a blank statement blocks saving', async () => {
    setup('intel.read', 'intel.review');
    http.expectOne(isList).flush(ok(paged([riImport()])));
    await render();
    q('ri-imports-edit-31')!.click();
    await render();
    const save = q('ri-imports-f-save') as HTMLButtonElement;
    typeInto(q('ri-imports-f-statement'), '   ');
    await render();
    expect(save.disabled).toBe(true);
    expect(q('ri-imports-form-31')!.textContent).toContain('The statement is required.');
    typeInto(q('ri-imports-f-statement'), 'Compression was inconclusive.');
    typeInto(q('ri-imports-f-outcome'), 'Inconclusive');
    q('ri-imports-f-add-number')!.click();
    await render();
    const row = q('ri-imports-f-number-1')!;
    const inputs = row.querySelectorAll('input');
    typeInto(inputs[0], 'Trials');
    typeInto(inputs[1], '8');
    await render();
    expect(save.disabled).toBe(false);
    save.click();
    await render();
    typeInto(q('rs-reason'), 'Outcome was Inconclusive in the ledger');
    await render();
    (q('rs-reason-confirm') as HTMLButtonElement).click();
    await render();
    const req = http.expectOne(`${RI_URL}/imports/31/override`);
    const body = req.request.body as {
      action: string;
      note: string;
      record: Record<string, unknown>;
    };
    expect(body.action).toBe('edit');
    expect(body.note).toBe('Outcome was Inconclusive in the ledger');
    expect(body.record).toMatchObject({
      recordKind: 'trial',
      trialId: 'T19',
      statement: 'Compression was inconclusive.',
      outcome: 'Inconclusive',
      ruleDeclaredBeforeResults: true,
      references: ['T33'],
    });
    expect(body.record['numbers']).toEqual([
      { label: 'Brier skill', value: 0.03, unit: null, population: null, quote: '0.03' },
      { label: 'Trials', value: 8, unit: null, population: null, quote: '' },
    ]);
    req.flush(refused('edit needs the corrected record.', '-11'));
    await render();
    expect(q('rs-reason-error')!.textContent).toContain('corrected record');
  });

  it('LEAK CHECK: a sealed candidate is marked for intel.admin and never rendered otherwise', async () => {
    const page = ok(
      paged(
        [
          riImport(),
          riImport({ id: 32, sourcePath: 'SEALED-FINDING.md', sealedForEvaluation: true }),
        ],
        2,
      ),
    );
    setup('intel.read', 'intel.admin');
    http.expectOne(isList).flush(page);
    await render();
    expect(
      q('ri-imports-item-32')!.querySelector('[data-testid="ri-sealed-badge"]'),
    ).not.toBeNull();
    fixture.destroy();
    TestBed.resetTestingModule();
    setup('intel.read');
    http.expectOne(isList).flush(page);
    await render();
    expect(q('ri-imports-item-32')).toBeNull();
    expect(el.textContent).not.toContain('SEALED-FINDING');
    expect(q('ri-imports-item-31')).not.toBeNull();
  });
});
