import { describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';

import { ModePickerComponent } from './mode-picker.component';
import { EMPTY_LIBRARY, listModes } from './mode-library';
import type { ModeDifference } from './chart-mode';

const DIFF: ModeDifference[] = [
  { key: 'sidePane', label: 'Side pane', mode: 'Closed', current: 'News' },
];

function render(inputs: Record<string, unknown> = {}) {
  const fixture = TestBed.createComponent(ModePickerComponent);
  fixture.componentRef.setInput('modes', listModes(EMPTY_LIBRARY));
  for (const [k, v] of Object.entries(inputs)) fixture.componentRef.setInput(k, v);
  const events: [string, unknown][] = [];
  const c = fixture.componentInstance;
  c.modeSelect.subscribe((v) => events.push(['select', v]));
  c.modeSaveInto.subscribe((v) => events.push(['saveInto', v]));
  c.modeSaveAsNew.subscribe(() => events.push(['saveAsNew', null]));
  c.modeDuplicate.subscribe((v) => events.push(['duplicate', v]));
  c.modeReset.subscribe((v) => events.push(['reset', v]));
  c.modeClear.subscribe(() => events.push(['clear', null]));
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  const q = (id: string) => el.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
  const open = () => {
    q('mode-picker-trigger')!.click();
    fixture.detectChanges();
  };
  return { fixture, el, q, open, events };
}

describe('ModePickerComponent (C09)', () => {
  it('offers temporary Focus and immersive actions and blocks mode edits in Focus', () => {
    const { fixture, q, open } = render({ workspaceActions: true });
    let focus = 0;
    fixture.componentInstance.focusChart.subscribe(() => focus++);
    open();
    expect(q('mode-immersive')).toBeTruthy();
    q('mode-focus')!.click();
    fixture.detectChanges();
    expect(focus).toBe(1);
    expect(q('mode-picker-menu')).toBeNull();
    fixture.componentRef.setInput('focused', true);
    open();
    expect(q('mode-focus')).toBeNull();
    expect(q('mode-save-new')).toBeNull();
    expect(q('mode-duplicate-clean')).toBeNull();
    expect(q('mode-clean')).toBeTruthy();
  });

  it('names the mode, or says there is none', () => {
    expect(render().q('mode-picker-trigger')!.textContent).toContain('No mode');
    const { q } = render({ activeId: 'trading' });
    expect(q('mode-picker-trigger')!.textContent).toContain('Trading');
    expect(q('mode-modified')).toBeNull();
  });

  it('shows "modified" in words with what changed, and offers revert and update', () => {
    const { q, open, events } = render({ activeId: 'clean', differences: DIFF });
    expect(q('mode-modified')!.textContent).toContain('modified');
    expect(q('mode-picker-trigger')!.getAttribute('aria-label')).toContain('modified in 1 ways');
    open();
    expect(q('mode-differences')!.textContent).toContain('Side pane');
    expect(q('mode-differences')!.textContent).toContain('News (mode: Closed)');
    q('mode-save-into')!.click();
    q('mode-revert')!.click();
    expect(events).toEqual([
      ['saveInto', 'clean'],
      ['select', 'clean'],
    ]);
  });

  it('lists the six modes as radio items and picks one', () => {
    const { el, q, open, events } = render({ activeId: 'clean' });
    open();
    const items = [...el.querySelectorAll('[role="menuitemradio"]')];
    expect(items).toHaveLength(6);
    expect(q('mode-clean')!.getAttribute('aria-checked')).toBe('true');
    expect(q('mode-unmodified')!.textContent).toContain('Clean as saved');
    q('mode-research')!.click();
    expect(events).toEqual([['select', 'research']]);
  });

  it('offers reset only for a customised mode, and duplicate for every mode', () => {
    const { q, open, events } = render({ customisedIds: ['trading'] });
    open();
    expect(q('mode-reset-clean')).toBeNull();
    q('mode-reset-trading')!.click();
    q('mode-duplicate-clean')!.click();
    q('mode-save-new')!.click();
    expect(events).toEqual([
      ['reset', 'trading'],
      ['duplicate', 'clean'],
      ['saveAsNew', null],
    ]);
    expect(q('mode-remove-clean')).toBeNull();
  });

  it('says exposure stays visible in every mode', () => {
    const { el, open } = render();
    open();
    expect(el.textContent).toContain('Account and external exposure stay visible in every mode');
  });
});
