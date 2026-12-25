import { describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';

import { LayoutPreviewComponent } from './layout-preview.component';
import type { LayoutPreview } from './layout-preview';

function render(preview: LayoutPreview | null) {
  const fixture = TestBed.createComponent(LayoutPreviewComponent);
  fixture.componentRef.setInput('preview', preview);
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  return { el, q: (id: string) => el.querySelector(`[data-testid="${id}"]`) };
}

describe('LayoutPreviewComponent (C15)', () => {
  it('says it is loading rather than showing a blank', () => {
    expect(render(null).q('layout-preview-loading')!.textContent).toContain('Reading the layout');
  });

  it('lists the preview lines', () => {
    const { el } = render({
      state: 'ready',
      id: 1,
      name: 'Main',
      saved: 'Saved 25 Dec 2026, 14:05 UTC',
      lines: [{ label: 'Symbol', value: 'EURUSD' }],
      notes: ['Saved by a newer console'],
    });
    expect(el.querySelector('dt')!.textContent).toBe('Symbol');
    expect(el.querySelector('dd')!.textContent).toBe('EURUSD');
    expect(el.textContent).toContain('Saved by a newer console');
  });

  it('words an unavailable preview', () => {
    const { q } = render({
      state: 'unavailable',
      id: 1,
      name: 'Main',
      reason: 'The engine could not be reached.',
    });
    expect(q('layout-preview-unavailable')!.textContent).toBe(
      'Preview unavailable: The engine could not be reached.',
    );
  });
});
