import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';

import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { provideAuthWithPermissions } from '@core/testing/auth-test-double';
import { resolveJitResources } from '@shared/testing/jit-resources';

import { RiAdminPageComponent } from './ri-admin.component';
import { RI_URL, ok, refused, riStatus, settle, typeInto } from '../../testing/ri-fixtures';

const STATUS = `${RI_URL}/admin/status`;

describe('RiAdminPageComponent (kill switches and tools)', () => {
  beforeAll(async () => resolveJitResources());
  let fixture: ComponentFixture<RiAdminPageComponent>;
  let http: HttpTestingController;
  let el: HTMLElement;

  function setup(...permissions: string[]): void {
    TestBed.configureTestingModule({
      imports: [RiAdminPageComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        provideAuthWithPermissions(...permissions),
        { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: 'http://test' } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(RiAdminPageComponent);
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

  it('shows loading, then the status and the tools', async () => {
    setup('intel.admin');
    expect(q('rs-panel-loading')).not.toBeNull();
    http.expectOne(STATUS).flush(ok(riStatus()));
    await render();
    expect(q('ri-admin-state')).not.toBeNull();
    expect(q('ri-admin-active')!.textContent).toContain('1 run(s), 2 mandate(s)');
    expect(q('ri-admin-tool-memory.search')).not.toBeNull();
    expect(q('ri-admin-tool-studio.run.submit')!.textContent).toContain('Disabled');
  });

  it('error, forbidden and disabled are their own states, never empty', async () => {
    setup('intel.admin');
    http.expectOne(STATUS).flush(refused('boom', '-500'));
    await render();
    expect(q('rs-panel-error')!.textContent).toContain('boom');
    expect(q('rs-panel-empty')).toBeNull();
    fixture.destroy();
    TestBed.resetTestingModule();
    setup('intel.admin');
    http.expectOne(STATUS).flush(refused('no', '-403'), { status: 403, statusText: 'Forbidden' });
    await render();
    expect(q('rs-panel-forbidden')).not.toBeNull();
    fixture.destroy();
    TestBed.resetTestingModule();
    setup('intel.admin');
    http
      .expectOne(STATUS)
      .flush(refused('off', '-503'), { status: 503, statusText: 'Unavailable' });
    await render();
    expect(q('rs-panel-disabled')).not.toBeNull();
  });

  it('pausing needs a reason AND the typed word; the body carries the scope', async () => {
    setup('intel.admin');
    http.expectOne(STATUS).flush(ok(riStatus()));
    await render();
    q('ri-admin-tenant-toggle')!.click();
    await render();
    typeInto(q('rs-reason'), 'Investigating a runaway loop');
    await render();
    const confirm = q('rs-reason-confirm') as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    typeInto(q('ri-typed-confirm'), 'PAUSE');
    await render();
    expect(confirm.disabled).toBe(false);
    confirm.click();
    await render();
    const req = http.expectOne(`${RI_URL}/admin/pause`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ scope: 'tenant', reason: 'Investigating a runaway loop' });
    req.flush(
      ok(
        riStatus({ tenantPaused: true, tenantPausedReason: 'Investigating a runaway loop' }),
        'Paused.',
      ),
    );
    await render();
    http.expectOne(STATUS).flush(ok(riStatus({ tenantPaused: true })));
    await render();
    expect(q('ri-admin-notice')!.textContent).toContain('Paused.');
    expect(q('ri-admin-tenant')!.textContent).toContain('PAUSED');
  });

  it('a refusal is shown in the dialog; the dialog stays open', async () => {
    setup('intel.admin');
    http.expectOne(STATUS).flush(ok(riStatus()));
    await render();
    q('ri-admin-tool-toggle-memory.search')!.click();
    await render();
    typeInto(q('rs-reason'), 'Testing the tool switch');
    await render();
    (q('rs-reason-confirm') as HTMLButtonElement).click();
    await render();
    const req = http.expectOne(`${RI_URL}/admin/tools/memory.search`);
    expect(req.request.method).toBe('PUT');
    expect(req.request.body).toEqual({
      enabled: false,
      scope: 'tenant',
      reason: 'Testing the tool switch',
    });
    req.flush(refused('unknown tool', '-11'));
    await render();
    expect(q('rs-reason-error')!.textContent).toContain('unknown tool');
    expect(q('rs-reason-dialog')).not.toBeNull();
  });

  it('the import scan is confirmed first', async () => {
    setup('intel.admin');
    http.expectOne(STATUS).flush(ok(riStatus()));
    await render();
    q('ri-admin-scan')!.click();
    await render();
    http.expectNone(`${RI_URL}/imports/scan`);
    const confirm = [...el.querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === 'Scan',
    )!;
    confirm.click();
    await render();
    http.expectOne(`${RI_URL}/imports/scan`).flush(ok(true, 'Scan queued.'));
    await render();
    expect(q('ri-admin-notice')!.textContent).toContain('Scan queued.');
  });
});
