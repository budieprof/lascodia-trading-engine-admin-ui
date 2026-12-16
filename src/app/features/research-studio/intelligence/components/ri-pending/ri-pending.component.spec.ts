import { afterEach, describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';

import { RiPendingComponent } from './ri-pending.component';

describe('RiPendingComponent (not available yet)', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('names what it waits on, as a status (not an alert)', () => {
    TestBed.configureTestingModule({ imports: [RiPendingComponent] });
    const f = TestBed.createComponent(RiPendingComponent);
    f.componentRef.setInput('waitsOn', 'feat/ri-c');
    f.detectChanges();
    const n = (f.nativeElement as HTMLElement).querySelector('[data-testid="ri-pending"]')!;
    expect(n.getAttribute('role')).toBe('status');
    expect(n.textContent).toContain('Not available yet');
    expect(n.textContent).toContain('Waits on engine feat/ri-c.');
  });

  it('without a branch it only says it is not available', () => {
    TestBed.configureTestingModule({ imports: [RiPendingComponent] });
    const f = TestBed.createComponent(RiPendingComponent);
    f.componentRef.setInput('title', 'Proposals list');
    f.detectChanges();
    const n = (f.nativeElement as HTMLElement).querySelector('[data-testid="ri-pending"]')!;
    expect(n.textContent).toContain('Proposals list');
    expect(n.textContent).not.toContain('Waits on');
  });
});
