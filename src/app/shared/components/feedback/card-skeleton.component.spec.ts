import { describe, it, expect } from 'vitest';
import { TestBed } from '@angular/core/testing';

import { CardSkeletonComponent } from './card-skeleton.component';

describe('CardSkeletonComponent', () => {
  function create(inputs: { lines?: number; showHeader?: boolean } = {}) {
    const fixture = TestBed.createComponent(CardSkeletonComponent);
    for (const [name, value] of Object.entries(inputs)) fixture.componentRef.setInput(name, value);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('renders the default four-line body', () => {
    expect(create().querySelectorAll('.body ui-skeleton')).toHaveLength(4);
  });

  it('renders a header block by default', () => {
    expect(create().querySelector('.header')).not.toBeNull();
  });

  it('sets an aria-label for screen readers', () => {
    const card = create().querySelector('.card')!;
    expect(card.getAttribute('aria-label')).toBe('Loading');
    expect(card.getAttribute('role')).toBe('status');
  });

  it('passes the repeating widths to the rendered lines', () => {
    const lines = create({ lines: 7 }).querySelectorAll<HTMLElement>('.body .skeleton');
    expect(lines[0].style.width).toBe('100%');
    expect(lines[1].style.width).toBe('88%');
    expect(lines[6].style.width).toBe('100%');
  });

  it('omits the header when showHeader is false', () => {
    expect(create({ showHeader: false }).querySelector('.header')).toBeNull();
  });

  it('honours a custom line count', () => {
    expect(create({ lines: 2 }).querySelectorAll('.body ui-skeleton')).toHaveLength(2);
  });
});
