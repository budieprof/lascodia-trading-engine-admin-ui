import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { Component, signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';

import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { provideAuthWithPermissions } from '@core/testing/auth-test-double';
import { resolveJitResources } from '@shared/testing/jit-resources';

import { RI_URL, ok, paged, riSearch, settle } from '../../testing/ri-fixtures';
import { riAccountability, riHandoff } from '../../testing/ri-fixtures-c';
import {
  RiStrategyProvenanceComponent,
  isResearchIntelligenceSource,
} from './ri-strategy-provenance.component';

@Component({
  standalone: true,
  imports: [RiStrategyProvenanceComponent],
  template: `<app-ri-strategy-provenance
    [generationSource]="source()"
    [strategyId]="901"
    [backtestId]="bt()"
  />`,
})
class HostComponent {
  readonly source = signal<string | number | null>('ResearchIntelligence');
  readonly bt = signal<number | null>(812);
}

describe('isResearchIntelligenceSource', () => {
  it('matches the name or the enum value 10 (StrategyGenerationSource.ResearchIntelligence on feat/ri-c)', () => {
    expect(isResearchIntelligenceSource('ResearchIntelligence')).toBe(true);
    expect(isResearchIntelligenceSource('researchintelligence')).toBe(true);
    expect(isResearchIntelligenceSource(10)).toBe(true);
    expect(isResearchIntelligenceSource('LlmProposal')).toBe(false);
    expect(isResearchIntelligenceSource(9)).toBe(false);
    expect(isResearchIntelligenceSource(null)).toBe(false);
  });
});

describe('RiStrategyProvenanceComponent', () => {
  beforeAll(async () => resolveJitResources());
  let fixture: ComponentFixture<HostComponent>;
  let http: HttpTestingController;
  let el: HTMLElement;

  function setup(
    permissions: string[],
    source: string | number | null = 'ResearchIntelligence',
  ): void {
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
    fixture.componentInstance.source.set(source);
    fixture.detectChanges();
    el = fixture.nativeElement as HTMLElement;
  }
  const q = (id: string) => el.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;

  afterEach(() => {
    try {
      http?.verify();
    } finally {
      fixture?.destroy();
      TestBed.resetTestingModule();
    }
  });

  function flushEntry(): void {
    http.expectOne(`${RI_URL}/search?q=backtest%3A812&take=10`).flush(ok(riSearch({ hits: [] })));
    http.expectOne(`${RI_URL}/links?kind=Backtest&id=812`).flush(ok([]));
  }

  it('an RI strategy shows its handoff provenance, latest accountability verdict and evidence research', async () => {
    setup(['intel.read']);
    http
      .expectOne(`${RI_URL}/handoffs/list?currentPage=1&itemCountPerPage=200`)
      .flush(ok(paged([riHandoff({ id: 6, strategyId: 5 }), riHandoff()])));
    http
      .expectOne(`${RI_URL}/handoffs/7`)
      .flush(ok(riHandoff({ accountability: [riAccountability()] })));
    await settle();
    fixture.detectChanges();
    const h = q('ri-provenance-handoff')!;
    expect(h.textContent).toContain('a1b2c3d4e5f60718293a');
    expect(h.textContent).toContain('finding #101');
    expect(h.textContent).toContain('Diverged');
    flushEntry();
  });

  it('no handoff for this strategy, and a route the engine lacks, each say so', async () => {
    setup(['intel.read']);
    http
      .expectOne(`${RI_URL}/handoffs/list?currentPage=1&itemCountPerPage=200`)
      .flush(ok(paged([riHandoff({ strategyId: 5 })])));
    await settle();
    fixture.detectChanges();
    expect(q('ri-provenance-none')).not.toBeNull();
    flushEntry();
    fixture.destroy();
    TestBed.resetTestingModule();
    setup(['intel.read']);
    http
      .expectOne(`${RI_URL}/handoffs/list?currentPage=1&itemCountPerPage=200`)
      .flush(null, { status: 404, statusText: 'Not Found' });
    await settle();
    fixture.detectChanges();
    expect(q('ri-pending')!.textContent).toContain('feat/ri-c');
    flushEntry();
  });

  it('renders nothing for other strategies or without intel.read', async () => {
    setup(['intel.read'], 'LlmProposal');
    await settle();
    expect(q('ri-entry-provenance')).toBeNull();
    http.expectNone(() => true);
    fixture.destroy();
    TestBed.resetTestingModule();
    setup(['strategies.read']);
    await settle();
    expect(q('ri-entry-provenance')).toBeNull();
  });
});
