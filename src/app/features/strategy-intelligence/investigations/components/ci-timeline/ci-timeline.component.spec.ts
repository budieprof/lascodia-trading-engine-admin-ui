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
});
