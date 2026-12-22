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
    expect(el.querySelectorAll('[data-testid="ci-tl-entries"] tbody tr')).toHaveLength(9);
    (el.querySelector('[data-testid="ci-tl-area-execution"]') as HTMLButtonElement).click();
    f.detectChanges();
    const rows = el.querySelectorAll('[data-testid="ci-tl-entries"] tbody tr');
    expect(rows).toHaveLength(1);
    expect(rows[0].querySelector('a')!.getAttribute('href')).toBe(
      '/strategy-intelligence/execution/divergences/61',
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
});
