import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { Component, signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';

import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { provideAuthWithPermissions } from '@core/testing/auth-test-double';
import { resolveJitResources } from '@shared/testing/jit-resources';

import { RI_URL, ok, riSearch, settle } from '../../testing/ri-fixtures';
import {
  RiStrategyProvenanceComponent,
  isResearchIntelligenceSource,
} from './ri-strategy-provenance.component';

@Component({
  standalone: true,
  imports: [RiStrategyProvenanceComponent],
  template: `<app-ri-strategy-provenance [generationSource]="source()" [backtestId]="bt()" />`,
})
class HostComponent {
  readonly source = signal<string | number | null>('ResearchIntelligence');
  readonly bt = signal<number | null>(812);
}

describe('isResearchIntelligenceSource', () => {
  it('matches the name only (the engine enum has no numeric value for it yet)', () => {
    expect(isResearchIntelligenceSource('ResearchIntelligence')).toBe(true);
    expect(isResearchIntelligenceSource('researchintelligence')).toBe(true);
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

  it('an RI strategy shows the pending provenance and its evidence backtest research', async () => {
    setup(['intel.read']);
    await settle();
    fixture.detectChanges();
    expect(q('ri-entry-provenance')).not.toBeNull();
    expect(q('ri-pending')!.textContent).toContain('feat/ri-c');
    http.expectOne(`${RI_URL}/search?q=backtest%3A812&take=10`).flush(ok(riSearch({ hits: [] })));
    http.expectOne(`${RI_URL}/links?kind=Backtest&id=812`).flush(ok([]));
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
