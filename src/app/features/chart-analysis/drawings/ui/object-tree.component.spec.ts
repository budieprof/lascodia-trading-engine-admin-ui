import { beforeEach, describe, expect, it, vi } from 'vitest';
import { computed, signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';

import { appStorage } from '@core/storage/app-storage';
import { DrawingStore } from '../drawing-store.service';
import { DEFAULT_STYLE, type Drawing } from '../model';
import { DRAWING_GROUPS_KEY, DrawingGroups } from './drawing-groups.service';
import { ObjectTreeComponent } from './object-tree.component';

const drawing = (id: string, z: number, over: Partial<Drawing> = {}): Drawing => ({
  id,
  kind: 'trend-line',
  symbol: 'EURUSD',
  resolution: '60',
  points: [],
  style: { ...DEFAULT_STYLE, text: id },
  locked: false,
  createdAt: z,
  z,
  ...over,
});

/** The slice of the drawing store the tree uses. */
function fakeStore(list: Drawing[], readability: boolean) {
  const all = signal(list);
  const selected = signal<string[]>([]);
  return {
    readability,
    scope: signal({ symbol: 'EURUSD', resolution: '60' }),
    symbolDrawings: computed(() => all()),
    selectedIds: computed<ReadonlySet<string>>(() => new Set(selected())),
    selectedId: { set: (id: string | null) => selected.set(id ? [id] : []) },
    toggleSelected: (id: string) =>
      selected.update((l) => (l.includes(id) ? l.filter((x) => x !== id) : [...l, id])),
    selectMany: vi.fn((ids: readonly string[]) => selected.set([...ids])),
    setMany: vi.fn((ids: readonly string[], patch: Partial<Drawing>) =>
      all.update((l) => l.map((d) => (ids.includes(d.id) ? { ...d, ...patch } : d))),
    ),
    setHidden: vi.fn(),
    toggleLock: vi.fn(),
    remove: vi.fn(),
    removeMany: vi.fn(),
    all,
    selected,
  };
}

describe('ObjectTreeComponent — grouping (C13)', () => {
  let fixture: ComponentFixture<ObjectTreeComponent>;
  let store: ReturnType<typeof fakeStore>;

  function mount(list: Drawing[], readability = true): void {
    store = fakeStore(list, readability);
    TestBed.configureTestingModule({
      imports: [ObjectTreeComponent],
      providers: [{ provide: DrawingStore, useValue: store }, DrawingGroups],
    });
    fixture = TestBed.createComponent(ObjectTreeComponent);
    fixture.componentRef.setInput('resolution', '60');
    fixture.detectChanges();
  }
  const el = () => fixture.nativeElement as HTMLElement;
  const labels = () => [...el().querySelectorAll('.ot-label')].map((n) => n.textContent!.trim());
  const click = (sel: string) => {
    el().querySelector<HTMLElement>(sel)!.click();
    fixture.detectChanges();
  };

  beforeEach(() => {
    TestBed.resetTestingModule();
    appStorage.removeItem(DRAWING_GROUPS_KEY);
  });

  it('says so in words when the symbol has no drawings', () => {
    mount([]);
    expect(el().querySelector('.ot-empty')!.textContent).toContain('No drawings on this symbol');
  });

  it('keeps the drawing name with the lock reason and clears the reason on unlock', () => {
    mount([drawing('guide', 1, { locked: true })]);
    const remove = () => el().querySelector<HTMLButtonElement>('button.ot-icon.danger')!;
    expect(remove().disabled).toBe(true);
    expect.soft(remove().title).toBe('Unlock this drawing to remove it');
    expect
      .soft(remove().getAttribute('aria-label'))
      .toBe('Remove Trend Line · guide. Unlock this drawing to remove it');
    store.all.set([drawing('guide', 1)]);
    fixture.detectChanges();
    expect(remove().disabled).toBe(false);
    expect(remove().title).toBe('Remove');
    expect(remove().getAttribute('aria-label')).toBe('Remove Trend Line · guide');
  });

  it('keeps the enabled locked-row Remove control when readability is off', () => {
    mount([drawing('guide', 1, { locked: true })], false);
    const remove = el().querySelector<HTMLButtonElement>('button.ot-icon.danger')!;
    expect(remove.disabled).toBe(false);
    expect(remove.title).toBe('Remove');
    expect(remove.getAttribute('aria-label')).toBe('Remove Trend Line · guide');
    remove.click();
    expect(store.remove).toHaveBeenCalledExactlyOnceWith('guide');
  });

  it('leaves the tree flat with no grouping actions when readability is off', () => {
    mount([drawing('a', 1), drawing('b', 2)], false);
    TestBed.inject(DrawingGroups).group('EURUSD', ['a', 'b']);
    store.selected.set(['a', 'b']);
    fixture.detectChanges();
    expect(labels()).toEqual(['Trend Line · b', 'Trend Line · a']);
    expect(el().querySelector('[data-testid^="ot-group-"]')).toBeNull();
  });

  it('groups the selection under a named header, kept per browser, drawings unchanged', () => {
    const list = [drawing('a', 1), drawing('b', 2), drawing('c', 3)];
    mount(list);
    store.selected.set(['a', 'c']);
    fixture.detectChanges();
    click('[data-testid="ot-group-selected"]');
    const header = el().querySelector('[data-testid^="ot-group-"].ot-group')!;
    expect(header.textContent).toContain('Group 1');
    expect(header.querySelector('.ot-gcount')!.textContent).toBe('2');
    // Tree order: top of the visual order first; the group sits where its first member is.
    expect(labels()).toEqual(['Trend Line · c', 'Trend Line · a', 'Trend Line · b']);
    const kept = JSON.parse(appStorage.getItem(DRAWING_GROUPS_KEY)!);
    expect(kept.EURUSD[0].ids).toEqual(['a', 'c']);
    expect(store.all()).toEqual(list);
  });

  it('a group header folds, selects, hides and locks its members, and ungroups', () => {
    mount([drawing('a', 1), drawing('b', 2), drawing('c', 3)]);
    TestBed.inject(DrawingGroups).group('EURUSD', ['a', 'b'], 'Levels');
    fixture.detectChanges();
    click('.ot-gname');
    expect(store.selectMany).toHaveBeenCalledWith(['b', 'a']);
    click('[aria-label="Hide Levels"]');
    expect(store.setMany).toHaveBeenCalledWith(['b', 'a'], { hidden: true });
    expect(el().querySelector('[aria-label="Show Levels"]')).not.toBeNull();
    click('[aria-label="Lock Levels"]');
    expect(store.setMany).toHaveBeenCalledWith(['b', 'a'], { locked: true });
    click('[aria-label="Collapse Levels"]');
    expect(labels()).toEqual(['Trend Line · c']);
    click('[aria-label="Expand Levels"]');
    expect(labels()).toHaveLength(3);
    click('[aria-label="Ungroup Levels"]');
    expect(el().querySelector('.ot-group')).toBeNull();
    expect(labels()).toHaveLength(3);
  });

  it('renames a group in place; an empty name keeps the old one', async () => {
    mount([drawing('a', 1), drawing('b', 2)]);
    TestBed.inject(DrawingGroups).group('EURUSD', ['a', 'b'], 'Levels');
    fixture.detectChanges();
    click('[aria-label="Rename Levels"]');
    const box = el().querySelector<HTMLInputElement>('.ot-rename')!;
    box.value = 'Swing highs';
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    fixture.detectChanges();
    expect(el().querySelector('.ot-gname')!.textContent!.trim()).toBe('Swing highs');
    click('[aria-label="Rename Swing highs"]');
    const box2 = el().querySelector<HTMLInputElement>('.ot-rename')!;
    box2.value = '   ';
    box2.dispatchEvent(new Event('blur'));
    fixture.detectChanges();
    expect(el().querySelector('.ot-gname')!.textContent!.trim()).toBe('Swing highs');
  });

  it('a drawing that is gone is not listed in its group', () => {
    mount([drawing('a', 1), drawing('b', 2), drawing('c', 3)]);
    TestBed.inject(DrawingGroups).group('EURUSD', ['a', 'b', 'c'], 'All');
    fixture.detectChanges();
    store.all.set([drawing('a', 1), drawing('b', 2)]);
    fixture.detectChanges();
    expect(el().querySelector('.ot-gcount')!.textContent).toBe('2');
  });
});
