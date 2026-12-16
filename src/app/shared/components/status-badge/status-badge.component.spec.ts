import { describe, it, expect } from 'vitest';
import { TestBed } from '@angular/core/testing';

import { StatusBadgeComponent } from './status-badge.component';

describe('StatusBadgeComponent', () => {
  function render(status: string) {
    const fixture = TestBed.createComponent(StatusBadgeComponent);
    fixture.componentRef.setInput('type', 'order');
    fixture.componentRef.setInput('status', status);
    fixture.detectChanges();
    const badge = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('.badge')!;
    return { badge, fixture };
  }

  it('renders the supplied status text', () => {
    expect(render('PartialFill').badge.textContent).toContain('PartialFill');
  });

  it.each([
    ['Filled', 'success', 'green'],
    ['Rejected', 'error', 'red'],
    ['Pending', 'warning', 'amber'],
    ['Submitted', 'info', 'blue'],
    ['Unrecognised', 'neutral', 'grey'],
  ])('maps order %s to %s with the matching theme colour', (status, variant, tone) => {
    const { badge } = render(status);
    expect(badge.getAttribute('aria-label')).toBe(`${variant} status: ${status}`);
    expect(badge.style.color).toBe(`var(--tone-${tone})`);
  });

  it('keeps the accessible name current without announcing the decorative glyph', () => {
    const { fixture, badge } = render('Pending');
    fixture.componentRef.setInput('status', 'Filled');
    fixture.detectChanges();
    expect(badge.getAttribute('aria-label')).toBe('success status: Filled');
    expect(badge.querySelector('.glyph')?.getAttribute('aria-hidden')).toBe('true');
  });
});
