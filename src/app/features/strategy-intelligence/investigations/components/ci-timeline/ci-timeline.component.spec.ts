import { beforeAll, describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { CiTimelineComponent } from './ci-timeline.component';
import { ciTimeline } from '../../testing/investigation-fixtures';

describe('CiTimelineComponent (SX-6 stitched timeline)', () => {
  beforeAll(async () => resolveJitResources());

  it('every area with its count, hidden items counted as missing, entries filtered by area', () => {
    TestBed.configureTestingModule({
      imports: [CiTimelineComponent],
      providers: [provideRouter([])],
    });
    const f = TestBed.createComponent(CiTimelineComponent);
    f.componentRef.setInput('timeline', ciTimeline());
    f.detectChanges();
    const el = f.nativeElement as HTMLElement;
    for (const a of [
      'studio',
      'memory',
      'designer',
      'critic',
      'portfolio',
      'risk',
      'execution',
      'market',
    ])
      expect(el.querySelector(`[data-testid="ci-tl-area-${a}"]`), a).not.toBeNull();
    expect(el.querySelector('[data-testid="ci-tl-withheld"]')!.textContent).toContain(
      '1 finding(s) hidden from this viewer',
    );
    expect(el.querySelectorAll('[data-testid="ci-tl-entries"] [data-ref]')).toHaveLength(9);
    // The withheld block is the hidden tone (dashed ⊘ note), never a warning notice.
    expect(el.querySelector('[data-testid="ci-tl-withheld"]')!.getAttribute('role')).toBe('note');
    // An unroutable ref is shown raw, in mono.
    expect(el.querySelector('[data-ref="regime:EURUSD:H1"] code')!.textContent).toBe(
      'regime:EURUSD:H1',
    );
    // A `concerns` ref is linked and labelled by its area.
    expect(el.querySelector('[data-ref="design:4"]')!.textContent).toContain('RI design #3');
    const exec = el.querySelector('[data-testid="ci-tl-area-execution"]') as HTMLButtonElement;
    expect(exec.getAttribute('aria-pressed')).toBe('false');
    expect(exec.classList.contains('btn-primary')).toBe(false);
    exec.click();
    f.detectChanges();
    expect(exec.getAttribute('aria-pressed')).toBe('true');
    const rows = el.querySelectorAll('[data-testid="ci-tl-entries"] [data-ref]');
    expect(rows).toHaveLength(1);
    expect(rows[0].querySelector('a')!.getAttribute('href')).toBe(
      '/strategy-intelligence/execution/divergences/61',
    );
    TestBed.resetTestingModule();
  });

  it('an SX-2 decline flag (regime.decline, area market) links to the market area', () => {
    TestBed.configureTestingModule({
      imports: [CiTimelineComponent],
      providers: [provideRouter([])],
    });
    const base = ciTimeline();
    const f = TestBed.createComponent(CiTimelineComponent);
    f.componentRef.setInput(
      'timeline',
      ciTimeline({
        entries: base.entries.map((e) =>
          e.area === 'market'
            ? {
                ...e,
                kind: 'regime.decline',
                ref: 'regime-decline-flag:7',
                summary: 'Decline flag: DetectorError',
              }
            : e,
        ),
      }),
    );
    f.detectChanges();
    const el = f.nativeElement as HTMLElement;
    (el.querySelector('[data-testid="ci-tl-area-market"]') as HTMLButtonElement).click();
    f.detectChanges();
    const rows = el.querySelectorAll('[data-testid="ci-tl-entries"] [data-ref]');
    expect(rows).toHaveLength(1);
    expect(rows[0].querySelector('a')!.getAttribute('href')).toBe(
      '/strategy-intelligence/market/declines/7',
    );
    TestBed.resetTestingModule();
  });

  it('every link keeps the as-of the timeline was read at; none without one', () => {
    TestBed.configureTestingModule({
      imports: [CiTimelineComponent],
      providers: [provideRouter([])],
    });
    const f = TestBed.createComponent(CiTimelineComponent);
    f.componentRef.setInput('timeline', ciTimeline({ researchInvestigations: [221] }));
    f.componentRef.setInput('asOf', '2026-12-15T09:00:00.000Z');
    f.detectChanges();
    const el = f.nativeElement as HTMLElement;
    const hrefs = [...el.querySelectorAll('a[href]')].map((a) => a.getAttribute('href')!);
    expect(hrefs.length).toBeGreaterThan(1);
    for (const h of hrefs) expect(h, h).toContain('asOf=2026-12-15T09:00:00.000Z');
    f.componentRef.setInput('asOf', null);
    f.detectChanges();
    for (const a of el.querySelectorAll('a[href]'))
      expect(a.getAttribute('href')).not.toContain('asOf');
    TestBed.resetTestingModule();
  });

  it('an execution route ref opens that route (routes?id=N) and keeps the as-of', () => {
    TestBed.configureTestingModule({
      imports: [CiTimelineComponent],
      providers: [provideRouter([])],
    });
    const base = ciTimeline();
    const f = TestBed.createComponent(CiTimelineComponent);
    f.componentRef.setInput(
      'timeline',
      ciTimeline({
        entries: base.entries.map((e) =>
          e.area === 'execution'
            ? { ...e, ref: 'execution-route:12', summary: 'Routed to research' }
            : e,
        ),
      }),
    );
    f.componentRef.setInput('asOf', '2026-12-15T09:00:00.000Z');
    f.detectChanges();
    const el = f.nativeElement as HTMLElement;
    const href = el.querySelector('[data-ref="execution-route:12"] a')!.getAttribute('href')!;
    expect(href).toContain('/strategy-intelligence/execution/routes');
    expect(href).toContain('id=12');
    expect(href).toContain('asOf=2026-12-15T09:00:00.000Z');
    TestBed.resetTestingModule();
  });
});
