import { beforeEach, describe, expect, it } from 'vitest';
import { signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';

import { appStorage } from '@core/storage/app-storage';
import { DrawingFavorites } from '../drawing-favorites.service';
import type { DrawingKind } from '../model';
import { RECENT_TOOLS_KEY, RecentDrawingTools } from './recent-tools.service';
import { ToolSearchComponent } from './tool-search.component';

class FakeFavorites {
  readonly list = signal<DrawingKind[]>([]);
  has(k: DrawingKind): boolean {
    return this.list().includes(k);
  }
  toggle(k: DrawingKind): void {
    this.list.set(this.has(k) ? this.list().filter((x) => x !== k) : [...this.list(), k]);
  }
}

describe('ToolSearchComponent (C13 drawing search and recents)', () => {
  let fixture: ComponentFixture<ToolSearchComponent>;
  let picked: DrawingKind[];
  let dismissed: number;
  let favorites: FakeFavorites;

  function mount(recent: DrawingKind[] = []): void {
    appStorage.removeItem(RECENT_TOOLS_KEY);
    if (recent.length) appStorage.setItem(RECENT_TOOLS_KEY, JSON.stringify(recent));
    favorites = new FakeFavorites();
    TestBed.configureTestingModule({
      imports: [ToolSearchComponent],
      providers: [{ provide: DrawingFavorites, useValue: favorites }, RecentDrawingTools],
    });
    fixture = TestBed.createComponent(ToolSearchComponent);
    picked = [];
    dismissed = 0;
    fixture.componentInstance.pick.subscribe((k) => picked.push(k));
    fixture.componentInstance.dismissed.subscribe(() => dismissed++);
    fixture.detectChanges();
  }

  const el = () => fixture.nativeElement as HTMLElement;
  const input = () => el().querySelector<HTMLInputElement>('[data-testid="tool-search-input"]')!;
  const type = (q: string) => {
    input().value = q;
    input().dispatchEvent(new Event('input'));
    fixture.detectChanges();
  };
  const key = (k: string) => {
    input().dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
    fixture.detectChanges();
  };
  const rowKinds = () =>
    [...el().querySelectorAll('[role="option"]')].map((r) =>
      r.getAttribute('data-testid')!.replace('tool-search-', ''),
    );

  beforeEach(() => TestBed.resetTestingModule());

  it('says so in words when there are no recents yet', () => {
    mount();
    expect(rowKinds()).toEqual([]);
    expect(el().querySelector('[data-testid="tool-search-empty"]')!.textContent).toContain(
      'No recent tools yet',
    );
  });

  it('lists the recents, newest first, when nothing is typed', () => {
    mount(['rectangle', 'ray']);
    expect(rowKinds()).toEqual(['rectangle', 'ray']);
  });

  it('finds tools by name and arms the best with Enter, noting it as recent', () => {
    mount(['rectangle']);
    type('fib retr');
    expect(rowKinds()[0]).toBe('fib-retracement');
    key('Enter');
    expect(picked).toEqual(['fib-retracement']);
    expect(JSON.parse(appStorage.getItem(RECENT_TOOLS_KEY)!)).toEqual([
      'fib-retracement',
      'rectangle',
    ]);
  });

  it('moves the active row with the arrow keys and wraps', () => {
    mount();
    type('horizontal');
    const rows = rowKinds();
    expect(rows.length).toBeGreaterThan(1);
    key('ArrowDown');
    key('Enter');
    expect(picked).toEqual([rows[1]]);
    key('ArrowUp');
    key('ArrowUp');
    key('Enter');
    expect(picked[1]).toBe(rows[rows.length - 1]);
  });

  it('says a query found nothing, quoting it', () => {
    mount();
    type('qqqzzz');
    expect(el().querySelector('[data-testid="tool-search-empty"]')!.textContent).toContain(
      'No drawing tool matches “qqqzzz”',
    );
  });

  it('marks the armed tool in words, not colour alone', () => {
    mount(['ray']);
    fixture.componentRef.setInput('tool', 'ray');
    fixture.detectChanges();
    expect(el().querySelector('[data-testid="tool-search-ray"]')!.textContent).toContain('armed');
  });

  it('a star toggles a favourite without arming the tool', () => {
    mount(['ray']);
    const star = el().querySelector<HTMLButtonElement>('[data-testid="tool-star-ray"].ts-star')!;
    expect(star.closest('[role="option"]')).toBeNull();
    expect(star.tabIndex).toBe(0);
    star.click();
    fixture.detectChanges();
    expect(favorites.list()).toEqual(['ray']);
    expect(picked).toEqual([]);
  });

  it('Clear empties the recents', () => {
    mount(['ray']);
    el().querySelector<HTMLButtonElement>('.ts-clear')!.click();
    fixture.detectChanges();
    expect(rowKinds()).toEqual([]);
    expect(appStorage.getItem(RECENT_TOOLS_KEY)).toBeNull();
  });

  it('Escape dismisses it (appModalA11y)', async () => {
    mount();
    await new Promise((r) => setTimeout(r));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(dismissed).toBe(1);
  });
});
