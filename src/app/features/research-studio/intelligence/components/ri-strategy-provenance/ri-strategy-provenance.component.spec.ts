import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { Component, signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';

import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { provideAuthWithPermissions } from '@core/testing/auth-test-double';
import { resolveJitResources } from '@shared/testing/jit-resources';

import { RI_URL, ok, refused, riSearch, settle } from '../../testing/ri-fixtures';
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

  const HANDOFF = `${RI_URL}/handoffs?strategyId=901`;
  function flushEntries(): void {
    http.expectOne(`${RI_URL}/search?q=strategy%3A901&take=10`).flush(ok(riSearch({ hits: [] })));
    http.expectOne(`${RI_URL}/links?kind=Strategy&id=901`).flush(ok([]));
    http.expectOne(`${RI_URL}/search?q=backtest%3A812&take=10`).flush(ok(riSearch({ hits: [] })));
    http.expectOne(`${RI_URL}/links?kind=Backtest&id=812`).flush(ok([]));
  }

  it('reads the handoff by strategy (one call, no scan): provenance, accountability, research about it', async () => {
    setup(['intel.read']);
    http.expectOne(HANDOFF).flush(
      ok(
        riHandoff({
          accountability: [
            riAccountability({
              id: 1,
              verdict: 'Within',
              action: 'None',
              atUtc: '2026-12-10T00:00:00Z',
            }),
            riAccountability({ id: 2 }),
          ],
        }),
      ),
    );
    await settle();
    fixture.detectChanges();
    const h = q('ri-provenance-handoff')!;
    // The design hash is shortened (full value in the tooltip); halts, programme and first paper/live are facts now.
    expect(h.textContent).toContain('a1b2c3…293a');
    expect(h.querySelector('a[href*="/deployment"]')!.getAttribute('href')).toContain('handoff=');
    expect(h.textContent).toContain('finding #101');
    expect(h.textContent).toContain('binding #4 (ri-eurusd-h1)');
    const acc = q('ri-provenance-accountability')!;
    const rows = acc.querySelectorAll('tbody tr');
    expect(rows.length).toBe(2);
    // Newest first, divergence marked.
    expect(rows[0].textContent).toContain('Diverged');
    expect(rows[0].querySelector('.t-bad')).not.toBeNull();
    // R multiples carry their unit.
    expect(rows[0].textContent).toContain(' R');
    http.expectNone(`${RI_URL}/handoffs/list?currentPage=1&itemCountPerPage=200`);
    flushEntries();
  });

  it('-14 says research did not create it OR its research is hidden (I3 F-4, the same answer); a refusal is an error', async () => {
    setup(['intel.read']);
    http
      .expectOne(HANDOFF)
      .flush(refused('No Research Intelligence handoff created this strategy', '-14'));
    await settle();
    fixture.detectChanges();
    expect(q('ri-provenance-none')!.textContent).toContain('No Research Intelligence handoff');
    expect(q('ri-provenance-none')!.textContent).toContain('hidden from you');
    expect(q('ri-provenance-error')).toBeNull();
    expect(q('ri-pending')).toBeNull();
    flushEntries();
    fixture.destroy();
    TestBed.resetTestingModule();
    setup(['intel.read'], 10);
    http.expectOne(HANDOFF).flush(refused('no', '-403'), { status: 403, statusText: 'Forbidden' });
    await settle();
    fixture.detectChanges();
    expect(q('ri-provenance-error')).not.toBeNull();
    flushEntries();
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
