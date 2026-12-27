import { beforeEach, describe, expect, it } from 'vitest';
import { TestBed, type ComponentFixture } from '@angular/core/testing';

import type { UndoEntry } from '../undo-history';
import { buildUndoList, type UndoListView } from './undo-list';
import { UndoListComponent } from './undo-list.component';

const chart = (label: string) => ({ kind: 'chart', label }) as unknown as UndoEntry;

describe('UndoListComponent (C13 visible undo history)', () => {
  let fixture: ComponentFixture<UndoListComponent>;
  let jumps: number[];
  let dismissed: number;

  function mount(view: UndoListView): void {
    TestBed.configureTestingModule({ imports: [UndoListComponent] });
    fixture = TestBed.createComponent(UndoListComponent);
    fixture.componentRef.setInput('view', view);
    jumps = [];
    dismissed = 0;
    fixture.componentInstance.jump.subscribe((p) => jumps.push(p));
    fixture.componentInstance.dismissed.subscribe(() => dismissed++);
    fixture.detectChanges();
  }
  const el = () => fixture.nativeElement as HTMLElement;
  const row = (p: number) =>
    el().querySelector<HTMLButtonElement>(`[data-testid="undo-row-${p}"]`)!;

  beforeEach(() => TestBed.resetTestingModule());

  it('presents linked drawing steps newest first with original jump positions', () => {
    const view = buildUndoList({
      done: [
        { kind: 'drawing', symbol: 'EURUSD' },
        { kind: 'drawing', symbol: 'GBPUSD' },
      ],
      undone: [],
      waiting: 0,
    });
    mount({ ...view, newestFirst: true });
    const buttons = [...el().querySelectorAll('ol button')];
    expect(buttons.map((button) => button.getAttribute('data-testid'))).toEqual([
      'undo-row-2',
      'undo-row-1',
      'undo-row-0',
    ]);
    expect(el().querySelector('ol')?.getAttribute('aria-label')).toBe('Steps, newest first');
    expect(row(2).getAttribute('aria-current')).toBe('step');
    row(1).click();
    expect(jumps).toEqual([1]);
  });

  it('says in words that there is nothing yet', () => {
    mount(buildUndoList({ done: [], undone: [], waiting: 0 }));
    expect(el().querySelector('[data-testid="undo-list-empty"]')!.textContent).toContain(
      'Nothing to undo yet',
    );
    expect(el().querySelector('[data-testid="undo-list-count"]')!.textContent).toBe('no steps');
  });

  it('lists the steps oldest first, the current one marked “now”, undone ones marked “undone”', () => {
    mount(
      buildUndoList({
        done: [chart('add RSI'), { kind: 'drawing', symbol: 'EURUSD' }],
        undone: [chart('chart settings')],
        waiting: 0,
      }),
    );
    expect(row(0).textContent).toContain('Start of history');
    expect(row(1).textContent).toContain('Add RSI');
    expect(row(2).textContent).toContain('Drawing on EURUSD');
    expect(row(2).textContent).toContain('now');
    expect(row(2).getAttribute('aria-current')).toBe('step');
    expect(row(3).textContent).toContain('undone');
    expect(row(3).title).toBe('Bring this back (redo once)');
    expect(row(0).title).toBe('Go back here (undo 2 times)');
    expect(el().querySelector('[data-testid="undo-list-count"]')!.textContent).toBe(
      '3 steps · 1 undone',
    );
  });

  it('a click on a row emits its position; the current row emits nothing', () => {
    mount(buildUndoList({ done: [chart('a'), chart('b')], undone: [chart('c')], waiting: 0 }));
    row(0).click();
    row(3).click();
    row(2).click();
    expect(jumps).toEqual([0, 3]);
  });

  it('names the steps of other symbols that wait for their chart', () => {
    mount(buildUndoList({ done: [chart('a')], undone: [], waiting: 2 }));
    expect(el().querySelector('[data-testid="undo-list-waiting"]')!.textContent).toContain(
      '2 steps on other symbols wait for their chart',
    );
  });

  it('a long history keeps the start row and the newest rows', () => {
    const done = Array.from({ length: 10 }, (_, i) => chart(`s${i}`));
    TestBed.configureTestingModule({ imports: [UndoListComponent] });
    fixture = TestBed.createComponent(UndoListComponent);
    fixture.componentRef.setInput('view', buildUndoList({ done, undone: [], waiting: 0 }));
    fixture.componentRef.setInput('limit', 4);
    fixture.detectChanges();
    const shown = [...el().querySelectorAll('[data-testid^="undo-row-"]')].map((b) =>
      b.getAttribute('data-testid'),
    );
    expect(shown).toEqual(['undo-row-0', 'undo-row-8', 'undo-row-9', 'undo-row-10']);
  });

  it('Escape dismisses it (appModalA11y)', async () => {
    mount(buildUndoList({ done: [chart('a')], undone: [], waiting: 0 }));
    await new Promise((r) => setTimeout(r));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(dismissed).toBe(1);
  });
});
