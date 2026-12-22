import { beforeEach, describe, expect, it } from 'vitest';
import { ɵresolveComponentResources as resolveComponentResources } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { PreviewInputsComponent } from './preview-inputs.component';
import { s1Inputs } from '../../testing/s1-fixtures';

describe('PreviewInputsComponent (roadmap S1: diagnose a missing feed in the preview)', () => {
  beforeEach(() => resolveComponentResources(() => Promise.resolve('')));

  it('names the missing feed, lists its longest gaps by date and flags the stale context feed', () => {
    TestBed.configureTestingModule({ imports: [PreviewInputsComponent] });
    const f = TestBed.createComponent(PreviewInputsComponent);
    f.componentRef.setInput('inputs', s1Inputs());
    f.detectChanges();
    const el = f.nativeElement as HTMLElement;
    expect(el.querySelector('[data-testid="rs-pi-verdict"]')!.textContent).toContain(
      'missing 120 open-market slot(s)',
    );
    const gaps = el.querySelector('[data-testid="rs-pi-missing-synthetic:demo"]')!;
    expect(gaps.textContent).toContain('2 Mar 2026');
    expect(gaps.textContent).toContain('120');
    expect(el.querySelector('[data-testid="rs-pi-context"] tr.warn')!.textContent).toContain('dxy');
    TestBed.resetTestingModule();
  });
});
