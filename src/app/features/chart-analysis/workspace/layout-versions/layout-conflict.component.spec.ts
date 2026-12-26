import { describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';

import { LayoutConflictComponent } from './layout-conflict.component';
import { makeConflict, type ConflictChoice } from './layout-conflict';

const CONFLICT = makeConflict({
  layoutId: 3,
  name: 'Main',
  mine: { v: 2, symbol: 'EURUSD' },
  theirs: { v: 2, symbol: 'GBPUSD' },
  theirsVersion: 5,
  theirsUpdatedAt: '2026-12-25T14:05:00Z',
});

function render(conflict: unknown = CONFLICT) {
  const fixture = TestBed.createComponent(LayoutConflictComponent);
  fixture.componentRef.setInput('conflict', conflict);
  const chosen: ConflictChoice[] = [];
  let dismissed = 0;
  fixture.componentInstance.resolved.subscribe((c) => chosen.push(c));
  fixture.componentInstance.dismissed.subscribe(() => dismissed++);
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  const q = (id: string) => el.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
  return { fixture, el, q, chosen, dismissed: () => dismissed };
}

describe('LayoutConflictComponent (C15)', () => {
  it('renders nothing without a conflict', () => {
    expect(render(null).q('layout-conflict')).toBeNull();
  });

  it('shows the headline and what differs, side by side', () => {
    const { q } = render();
    const dialog = q('layout-conflict')!;
    expect(dialog.getAttribute('role')).toBe('alertdialog');
    expect(dialog.textContent).toContain(
      'Layout “Main” was changed on another tab or device at 14:05 UTC',
    );
    const rows = q('layout-conflict-differences')!.querySelectorAll('tbody tr');
    expect(rows).toHaveLength(1);
    expect(rows[0].textContent).toContain('EURUSD');
    expect(rows[0].textContent).toContain('GBPUSD');
  });

  it('marks Keep both as the safe default and emits each choice', () => {
    const { q, chosen } = render();
    expect(q('layout-conflict-both')!.hasAttribute('data-autofocus')).toBe(true);
    q('layout-conflict-theirs')!.click();
    q('layout-conflict-mine')!.click();
    q('layout-conflict-both')!.click();
    expect(chosen).toEqual(['theirs', 'mine', 'both']);
  });

  it('announces a pending copy, keeps focus and allows Escape without another choice', () => {
    const { fixture, el, q, chosen, dismissed } = render();
    const keep = q('layout-conflict-both')!;
    keep.focus();
    fixture.componentRef.setInput('copying', true);
    fixture.detectChanges();
    expect(document.activeElement).toBe(keep);
    expect(el.querySelector('[role="status"]')?.textContent).toContain('Saving a copy');
    const buttons = el.querySelectorAll('button[aria-disabled="true"]');
    expect(buttons).toHaveLength(3);
    for (const button of buttons) (button as HTMLButtonElement).click();
    expect(chosen).toEqual([]);
    keep.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(dismissed()).toBe(1);
  });

  it('says so when only unseen fields differ', () => {
    const { q } = render({ ...CONFLICT, differences: [] });
    expect(q('layout-conflict-same')!.textContent).toContain('same settings');
  });

  it('announces a failed recovery copy inside the dialog and still offers Keep both', () => {
    const { fixture, el, q, chosen } = render();
    const message = 'This browser could not keep a recovery copy.';
    expect(el.querySelector('[role="alert"]')).toBeNull();
    fixture.componentRef.setInput('problem', message);
    fixture.detectChanges();
    expect(q('layout-conflict')!.querySelector('[role="alert"]')?.textContent).toContain(message);
    q('layout-conflict-both')!.click();
    expect(chosen).toEqual(['both']);
  });
});
