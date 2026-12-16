import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { Component } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';

import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { provideAuthWithPermissions } from '@core/testing/auth-test-double';
import { resolveJitResources } from '@shared/testing/jit-resources';

import { RI_URL, ok, refused, riLink, riSearch, settle } from '../../testing/ri-fixtures';
import { RiEntryComponent } from './ri-entry.component';

@Component({
  standalone: true,
  imports: [RiEntryComponent],
  template: `<app-ri-entry
    key="study:7"
    title="Questions about this study"
    linkKind="Study"
    [linkId]="7"
  />`,
})
class HostComponent {}

describe('RiEntryComponent (entry into Research Intelligence)', () => {
  beforeAll(async () => resolveJitResources());
  let fixture: ComponentFixture<HostComponent>;
  let http: HttpTestingController;
  let el: HTMLElement;

  function setup(...permissions: string[]): void {
    TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        provideAuthWithPermissions(...permissions),
        { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: 'http://test' } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();
    el = fixture.nativeElement as HTMLElement;
  }
  async function render(): Promise<void> {
    await settle();
    fixture.detectChanges();
  }
  const q = (id: string) => el.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
  const SEARCH = `${RI_URL}/search?q=study%3A7&take=10`;
  const LINKS = `${RI_URL}/links?kind=Study&id=7`;

  afterEach(() => {
    try {
      http?.verify();
    } finally {
      fixture?.destroy();
      TestBed.resetTestingModule();
    }
  });

  it('renders nothing and asks nothing without intel.read', async () => {
    setup('studio.read');
    await render();
    expect(q('ri-entry')).toBeNull();
    http.expectNone(() => true);
  });

  it('lists the memory hits with links into the area, and the explicit links', async () => {
    setup('intel.read');
    await render();
    expect(q('rs-panel-loading')).not.toBeNull();
    http.expectOne(SEARCH).flush(ok(riSearch()));
    http.expectOne(LINKS).flush(
      ok([
        riLink({
          fromKind: 'Study',
          fromId: 7,
          toKind: 'Finding',
          toId: 101,
          relation: 'Supports',
        }),
      ]),
    );
    await render();
    const hit = q('ri-entry-hit-finding-101')!;
    expect(hit.textContent).toContain('Rejected in scope');
    expect(hit.querySelector('a')!.getAttribute('href')).toBe(
      '/research-studio/intelligence/findings/101',
    );
    expect(q('ri-entry-hit-question-41')!.querySelector('a')!.getAttribute('href')).toBe(
      '/research-studio/intelligence/questions/41',
    );
    expect(q('ri-entry-links')!.textContent).toContain('Finding #101');
    expect(q('ri-entry-all')!.getAttribute('href')).toContain('q=study:7');
  });

  it('says so when nothing is recorded', async () => {
    setup('intel.read');
    await render();
    http.expectOne(SEARCH).flush(ok(riSearch({ hits: [] })));
    http.expectOne(LINKS).flush(ok([]));
    await render();
    expect(q('rs-panel-empty')!.textContent).toContain('No research recorded about this yet.');
  });

  it('error and forbidden keep their own states', async () => {
    setup('intel.read');
    await render();
    http.expectOne(SEARCH).flush(refused('search failed', '-500'));
    http.expectOne(LINKS).flush(ok([]));
    await render();
    expect(q('rs-panel-error')!.textContent).toContain('search failed');
    fixture.destroy();
    TestBed.resetTestingModule();
    setup('intel.read');
    await render();
    http.expectOne(SEARCH).flush(refused('no', '-403'), { status: 403, statusText: 'Forbidden' });
    http.expectOne(LINKS).flush(refused('no', '-403'), { status: 403, statusText: 'Forbidden' });
    await render();
    expect(q('rs-panel-forbidden')).not.toBeNull();
  });

  it('a route the engine does not publish yet is a pending note, not an error', async () => {
    setup('intel.read');
    await render();
    http.expectOne(SEARCH).flush('', { status: 404, statusText: 'Not Found' });
    http.expectOne(LINKS).flush('', { status: 404, statusText: 'Not Found' });
    await render();
    expect(q('ri-entry-pending')!.textContent).toContain('feat/ri-a2');
    expect(q('rs-panel-error')).toBeNull();
    expect(q('rs-panel-notFound')).toBeNull();
  });
});
