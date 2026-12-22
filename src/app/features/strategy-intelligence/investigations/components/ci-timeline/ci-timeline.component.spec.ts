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
            ? { ...e, kind: 'regime.decline', ref: 'regime-decline-flag:7', summary: 'Decline flag: DetectorError' }
            : e,
        ),
      }),
    );
    f.detectChanges();
    const el = f.nativeElement as HTMLElement;
    (el.querySelector('[data-testid="ci-tl-area-market"]') as HTMLButtonElement).click();
    f.detectChanges();
    const rows = el.querySelectorAll('[data-testid="ci-tl-entries"] tbody tr');
    expect(rows).toHaveLength(1);
    expect(rows[0].querySelector('a')!.getAttribute('href')).toBe(
      '/strategy-intelligence/market/declines/7',
    );
    TestBed.resetTestingModule();
  });
});
