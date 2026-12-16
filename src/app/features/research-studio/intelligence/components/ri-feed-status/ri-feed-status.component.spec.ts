import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { RiFeedStatusComponent } from './ri-feed-status.component';

describe('RiFeedStatusComponent', () => {
  beforeAll(async () => resolveJitResources());
  afterEach(() => TestBed.resetTestingModule());

  it.each([
    ['live', 'Live updates', 'tone-ok'],
    ['polling', 'refreshing every 10 s', 'tone-warn'],
    ['offline', 'Offline', 'tone-bad'],
  ] as const)('%s', (mode, text, tone) => {
    TestBed.configureTestingModule({ imports: [RiFeedStatusComponent] });
    const f = TestBed.createComponent(RiFeedStatusComponent);
    f.componentRef.setInput('mode', mode);
    f.detectChanges();
    const s = (f.nativeElement as HTMLElement).querySelector('[data-testid="ri-feed-status"]')!;
    expect(s.textContent).toContain(text);
    expect(s.className).toContain(tone);
    expect(s.getAttribute('role')).toBe('status');
  });
});
