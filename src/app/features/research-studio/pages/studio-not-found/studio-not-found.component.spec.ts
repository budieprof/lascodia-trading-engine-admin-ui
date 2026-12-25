import { describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';

import { provideAuthWithPermissions } from '@core/testing/auth-test-double';

import { STUDIO_PAGES, StudioNotFoundComponent, suggestPage } from './studio-not-found.component';

describe('suggestPage', () => {
  it('matches the last segment to a Studio page', () => {
    expect(suggestPage('/research-studio/operations')?.label).toBe('Studio operations');
    expect(suggestPage('/research-studio/quarantine')?.label).toBe('Research governance');
    expect(suggestPage('/research-studio/findings')?.label).toBe('Research Intelligence');
    expect(suggestPage('/research-studio/NaN')).toBeNull();
  });

  it('lists Research Intelligence with the other Studio pages', () => {
    expect(STUDIO_PAGES.map((p) => p.path)).toEqual([
      '/research-studio',
      '/research-studio/bindings',
      '/research-studio/governance',
      '/research-studio/ops',
      '/research-studio/usability',
      '/research-studio/intelligence',
      '/research-studio/lab',
    ]);
  });
});

describe('StudioNotFoundComponent', () => {
  it('names the address asked for inside the kit shell, with every Studio page linked', async () => {
    TestBed.configureTestingModule({
      imports: [StudioNotFoundComponent],
      providers: [
        provideRouter([{ path: '**', component: StudioNotFoundComponent }]),
        provideAuthWithPermissions('studio.read'),
      ],
    });
    await TestBed.inject(Router).navigateByUrl('/research-studio/operations');
    const f = TestBed.createComponent(StudioNotFoundComponent);
    f.detectChanges();
    const el = f.nativeElement as HTMLElement;
    expect(el.querySelector('[data-testid="rs-not-found"]')).not.toBeNull();
    expect(el.querySelector('h1')?.textContent).toContain('No such Research Studio page');
    expect(el.querySelector('[data-testid="rs-not-found-path"]')?.textContent?.trim()).toBe(
      '/research-studio/operations',
    );
    expect(el.querySelector('[data-testid="rs-not-found-suggestion"]')?.textContent).toContain(
      'Studio operations',
    );
    expect(el.querySelectorAll('.pages a').length).toBe(STUDIO_PAGES.length);
    // Nothing to retry: nothing was read.
    expect([...el.querySelectorAll('button')].some((b) => b.textContent?.includes('Retry'))).toBe(
      false,
    );
  });
});
