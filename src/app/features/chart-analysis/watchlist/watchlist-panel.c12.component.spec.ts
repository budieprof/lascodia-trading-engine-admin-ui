import { ApplicationRef, signal } from '@angular/core';
import userEvent from '@testing-library/user-event';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RealtimeService } from '@core/realtime/realtime.service';
import { AccountScopeService } from '@core/scope/account-scope.service';
import { EconomicCalendarService } from '@core/services/economic-calendar.service';
import { NewsIntelService } from '@core/services/news-intel.service';
import { PositionsService } from '@core/services/positions.service';
import { appStorage } from '@core/storage/app-storage';
import { ScriptDialogService } from '@features/scripting/shared/script-dialog.service';
import { resolveJitResources } from '@shared/testing/jit-resources';
import { ChartAlertsService } from '../alerts/chart-alerts.service';
import { MarketSessionService } from '../datafeed/market-session.service';
import { DailyBarsService } from '../panels/daily-bars.service';
import { ChartPrefsService } from '../workspace/chart-prefs.service';
import { WatchlistPanelComponent } from './watchlist-panel.component';
import {
  DENSITY_KEY,
  DETAILS_KEY,
  ROW_HEIGHT,
  watchlistScrollMemory,
} from './watchlist-view-prefs';
import type { ChartWatchlist, WatchQuote, WatchSection } from './watchlist.model';
import { WatchlistService } from './watchlist.service';

/** C12: row density, collapsible details sections, scroll and selection kept, the non-colour selection marker. */

const template = readFileSync(
  resolve(
    process.cwd(),
    'src/app/features/chart-analysis/watchlist/watchlist-panel.component.html',
  ),
  'utf8',
);

const SYMBOLS = ['EURUSD', 'GBPUSD', 'USDJPY'];
const COLUMN_HEADER_PX = 26;

function fxList(sections?: WatchSection[]): ChartWatchlist {
  return {
    id: 1,
    name: 'FX',
    isActive: true,
    sortOrder: 0,
    sections: sections ?? [
      {
        id: 'fx',
        name: 'FX',
        collapsed: false,
        items: SYMBOLS.map((symbol) => ({ symbol, flag: null })),
      },
    ],
    settings: { columns: ['last'], sort: null },
  };
}

async function render(opts: { current?: string; list?: ChartWatchlist } = {}) {
  await resolveJitResources({ 'watchlist-panel.component.html': template });
  const list = opts.list ?? fxList();
  const store = {
    active: () => list,
    lists: () => [list],
    load: vi.fn(),
    loaded: () => true,
    saving: () => false,
    actionError: signal<string | null>(null),
    hasUnsaved: vi.fn(() => false),
    retryUnsaved: vi.fn(),
    error: () => null,
    flush: vi.fn(),
    quotes: async () => [],
    update: vi.fn(),
    setSettings: vi.fn(),
  };
  TestBed.configureTestingModule({
    imports: [WatchlistPanelComponent],
    providers: [
      { provide: WatchlistService, useValue: store },
      { provide: MarketSessionService, useValue: { watch: () => vi.fn(), stateOf: () => null } },
      { provide: DailyBarsService, useValue: { daily: async () => [] } },
      { provide: ChartAlertsService, useValue: { ensureLoaded: vi.fn(), quote: () => null } },
      { provide: AccountScopeService, useValue: { accountIds: () => [] } },
      { provide: ChartPrefsService, useValue: {} },
      { provide: RealtimeService, useValue: {} },
      { provide: EconomicCalendarService, useValue: {} },
      { provide: NewsIntelService, useValue: {} },
      { provide: PositionsService, useValue: {} },
      { provide: ScriptDialogService, useValue: {} },
    ],
  });
  const fixture = TestBed.createComponent(WatchlistPanelComponent);
  fixture.componentRef.setInput('current', opts.current ?? 'EURUSD');
  const selected = vi.fn();
  fixture.componentInstance.selected.subscribe(selected);
  settle(fixture);
  const el = fixture.nativeElement as HTMLElement;
  return { fixture, el, cmp: fixture.componentInstance, selected, store };
}

/** Change detection plus the after-render hooks (scroll restore and anchoring run there). */
function settle(fixture: ComponentFixture<unknown>) {
  fixture.detectChanges();
  TestBed.inject(ApplicationRef).tick();
}

function rows(el: HTMLElement) {
  return [...el.querySelectorAll<HTMLElement>('.wl-row')];
}

function body(el: HTMLElement) {
  return el.querySelector<HTMLElement>('[data-testid="watchlist-body"]')!;
}

function toggle(el: HTMLElement, key: string) {
  return el.querySelector<HTMLButtonElement>(`[data-detail-toggle="${key}"]`)!;
}

function press(target: HTMLElement, key: string) {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
  target.dispatchEvent(event);
  return event.defaultPrevented;
}

/** jsdom has no layout: give the scroller a viewport and the rows boxes that follow the density and the scroll. */
function fakeLayout(el: HTMLElement, cmp: WatchlistPanelComponent, viewport: number) {
  const scroller = body(el);
  Object.defineProperty(scroller, 'clientHeight', { configurable: true, value: viewport });
  scroller.getBoundingClientRect = () => ({ top: 0, left: 0, height: viewport }) as DOMRect;
  rows(el).forEach((row, i) => {
    row.getBoundingClientRect = () => {
      const h = ROW_HEIGHT[cmp.density()];
      return { top: COLUMN_HEADER_PX + i * h - scroller.scrollTop, height: h } as DOMRect;
    };
  });
  return scroller;
}

function clearPrefs() {
  appStorage.removeItem(DENSITY_KEY);
  appStorage.removeItem(DETAILS_KEY);
  watchlistScrollMemory.clear();
}

describe('Watchlist column sorting', () => {
  beforeEach(clearPrefs);
  afterEach(clearPrefs);
  it('announces a failed action while the current watchlist is still visible', async () => {
    const { fixture, el, store } = await render();
    fixture.componentRef.setInput('readableGrid', true);
    store.actionError.set('The watchlist could not be deleted. Try again.');
    settle(fixture);
    expect(rows(el)).toHaveLength(3);
    const message = el.querySelector('[data-testid="watchlist-action-error"]');
    expect(message?.textContent?.trim()).toBe('The watchlist could not be deleted. Try again.');
    expect(message?.getAttribute('role')).toBe('status');
    store.actionError.set(null);
    fixture.componentRef.changeDetectorRef.markForCheck();
    settle(fixture);
    expect(el.contains(message)).toBe(false);
  });
  it('reaches the unsaved watchlist message and Try again with Tab and Enter', async () => {
    const user = userEvent.setup();
    const { fixture, el, store } = await render();
    fixture.componentRef.setInput('readableGrid', true);
    store.hasUnsaved.mockReturnValue(true);
    settle(fixture);
    const message = el.querySelector<HTMLElement>('[data-testid="watchlist-unsaved"]')!;
    expect(message?.textContent).toContain('Your watchlist changes have not been saved.');
    expect(message.getAttribute('role')).toBe('status');
    const retry = message.querySelector('button')!;
    expect(retry.textContent?.trim()).toBe('Try again');
    for (let i = 0; i < 20 && document.activeElement !== message; i++) await user.tab();
    expect(document.activeElement).toBe(message);
    await user.tab();
    expect(document.activeElement).toBe(retry);
    await user.keyboard('{Enter}');
    expect(store.retryUnsaved).toHaveBeenCalledOnce();
    store.hasUnsaved.mockReturnValue(false);
    fixture.componentRef.changeDetectorRef.markForCheck();
    settle(fixture);
    expect(el.contains(message)).toBe(false);
  });
  it('gives each row data and action cells while keeping native sort buttons in order', async () => {
    const { fixture, el, store } = await render();
    expect(body(el).hasAttribute('role')).toBe(false);
    expect(el.querySelector('.wl-rows')?.getAttribute('role')).toBe('grid');
    expect(el.querySelectorAll('.wl-columns > button')).toHaveLength(2);
    expect(rows(el)[0].querySelector('[role=gridcell]')).toBeNull();
    fixture.componentRef.setInput('readableGrid', true);
    settle(fixture);
    const grid = el.querySelector('.wl-rows[role=grid]')!;
    expect(grid.contains(rows(el)[0])).toBe(true);
    for (const row of rows(el)) {
      expect(row.querySelectorAll(':scope > [role=gridcell]')).toHaveLength(4);
      expect(row.querySelectorAll(':scope > button')).toHaveLength(0);
    }
    const buttons = Array.from(
      el.querySelectorAll<HTMLButtonElement>('.wl-columns[role=toolbar] button'),
    );
    expect(buttons.map((b) => b.textContent?.trim())).toEqual(['Symbol', 'Last']);
    expect(buttons.map((b) => b.tabIndex)).toEqual([0, 0]);
    expect(store.setSettings).not.toHaveBeenCalled();
    buttons[0].focus();
    for (const direction of ['ascending', 'descending', null]) {
      buttons[0].click();
      settle(fixture);
      expect(buttons[0].textContent?.trim()).toBe(
        direction === 'ascending' ? 'Symbol ▲' : direction === 'descending' ? 'Symbol ▼' : 'Symbol',
      );
      expect(document.activeElement).toBe(buttons[0]);
      expect(rows(el).map((row) => row.dataset['symbol'])).toEqual(
        direction === 'descending' ? [...SYMBOLS].reverse() : SYMBOLS,
      );
    }
    buttons[1].click();
    settle(fixture);
    expect(buttons[1].textContent?.trim()).toBe('Last ▼');
    expect(buttons[0].textContent?.trim()).toBe('Symbol');
    expect(store.setSettings).toHaveBeenLastCalledWith(1, {
      columns: ['last'],
      sort: { key: 'last', dir: -1 },
    });
  });
});

describe('Watchlist C12 · row density', () => {
  beforeEach(clearPrefs);
  afterEach(clearPrefs);

  it('starts comfortable and switches to compact from the header, saved per person', async () => {
    const { fixture, el } = await render();
    const btn = el.querySelector<HTMLButtonElement>('[data-testid="watchlist-density"]')!;
    expect(el.getAttribute('data-density')).toBe('comfortable');
    expect(el.classList.contains('wl-compact')).toBe(false);
    expect(btn.getAttribute('aria-pressed')).toBe('false');
    expect(btn.getAttribute('aria-label')).toBe('Compact rows');

    btn.click();
    settle(fixture);
    expect(el.getAttribute('data-density')).toBe('compact');
    expect(el.classList.contains('wl-compact')).toBe(true);
    expect(btn.getAttribute('aria-pressed')).toBe('true');
    expect(appStorage.getItem(DENSITY_KEY)).toBe('compact');
  });

  it('reads the saved density on the next render', async () => {
    appStorage.setItem(DENSITY_KEY, 'compact');
    const { el } = await render();
    expect(el.getAttribute('data-density')).toBe('compact');
  });

  it('changes only the layout: the same symbols, in the same order, with the same selection', async () => {
    const { fixture, el, cmp } = await render({ current: 'GBPUSD' });
    const before = rows(el);
    cmp.toggleDensity();
    settle(fixture);
    const after = rows(el);
    expect(after.map((r) => r.dataset['symbol'])).toEqual(SYMBOLS);
    after.forEach((r, i) => expect(r).toBe(before[i]));
    expect(el.querySelector('.wl-row.selected')?.getAttribute('data-symbol')).toBe('GBPUSD');
  });

  it('keeps the selected row at the same place on screen while rows change height', async () => {
    const { fixture, el, cmp } = await render({ current: 'USDJPY' });
    const scroller = fakeLayout(el, cmp, 100);
    scroller.scrollTop = 50;
    // USDJPY sits at 26 + 2 × 30 = 86, i.e. 36 px below the top edge.
    cmp.setDensity('compact');
    settle(fixture);
    // Compact: it starts at 26 + 2 × 24 = 74, so the list scrolls to 74 − 36.
    expect(scroller.scrollTop).toBe(38);
  });
});

describe('Watchlist C12 · collapsible details sections', () => {
  beforeEach(clearPrefs);
  afterEach(clearPrefs);

  it('gives each section a real disclosure button that controls its region', async () => {
    const { el } = await render();
    for (const key of ['news', 'performance', 'seasonality', 'technicals']) {
      const btn = toggle(el, key);
      expect(btn.tagName).toBe('BUTTON');
      expect(btn.type).toBe('button');
      expect(btn.getAttribute('aria-expanded')).toBe('true');
      const region = el.querySelector(`#${btn.getAttribute('aria-controls')}`);
      expect(region?.getAttribute('role')).toBe('region');
    }
    expect(el.querySelector('app-performance-tiles')).not.toBeNull();
    expect(el.querySelector('app-seasonals')).not.toBeNull();
    expect(el.querySelector('app-technicals-gauge')).not.toBeNull();
  });

  it('collapses one section on its own, says so in words, and saves the choice', async () => {
    const { fixture, el } = await render();
    const btn = toggle(el, 'performance');
    btn.focus();
    btn.click();
    settle(fixture);

    expect(btn.getAttribute('aria-expanded')).toBe('false');
    expect(btn.hasAttribute('aria-controls')).toBe(false);
    expect(btn.textContent).toContain('Performance');
    expect(btn.textContent).toContain('hidden');
    expect(el.querySelector('app-performance-tiles')).toBeNull();
    // The others stay open.
    expect(el.querySelector('app-seasonals')).not.toBeNull();
    expect(el.querySelector('app-technicals-gauge')).not.toBeNull();
    expect(toggle(el, 'news').getAttribute('aria-expanded')).toBe('true');
    // Same button in both states, so focus stays on it.
    expect(toggle(el, 'performance')).toBe(btn);
    expect(document.activeElement).toBe(btn);
    expect(JSON.parse(appStorage.getItem(DETAILS_KEY)!)).toEqual({
      news: false,
      performance: true,
      seasonality: false,
      technicals: false,
    });

    btn.click();
    settle(fixture);
    expect(btn.getAttribute('aria-expanded')).toBe('true');
    expect(el.querySelector('app-performance-tiles')).not.toBeNull();
  });

  it('restores the saved collapsed sections on the next render', async () => {
    appStorage.setItem(DETAILS_KEY, JSON.stringify({ news: true, technicals: true }));
    const { el } = await render();
    expect(toggle(el, 'news').getAttribute('aria-expanded')).toBe('false');
    expect(toggle(el, 'technicals').getAttribute('aria-expanded')).toBe('false');
    expect(toggle(el, 'performance').getAttribute('aria-expanded')).toBe('true');
    expect(el.querySelector('app-technicals-gauge')).toBeNull();
    expect(el.querySelector('app-seasonals')).not.toBeNull();
  });

  it('says there is no headline rather than showing nothing', async () => {
    const { el } = await render();
    expect(el.querySelector('[data-testid="watchlist-news-empty"]')?.textContent).toContain(
      'No headline to show for EURUSD',
    );
  });

  it('keeps list shortcuts out of the details pane: arrows and Delete on a toggle do nothing to the list', async () => {
    const { el, selected, store } = await render();
    const btn = toggle(el, 'seasonality');
    btn.focus();
    for (const key of ['ArrowDown', 'ArrowUp', 'Delete', 'Backspace']) {
      expect(press(btn, key)).toBe(false);
    }
    expect(selected).not.toHaveBeenCalled();
    expect(store.update).not.toHaveBeenCalled();
  });
});

describe('Watchlist C12 · selection', () => {
  beforeEach(clearPrefs);
  afterEach(clearPrefs);

  it('marks the selected row by class, aria-selected and aria-current, not by colour alone', async () => {
    const { el } = await render({ current: 'eurusd' });
    const [eur, gbp] = rows(el);
    expect(eur.classList.contains('selected')).toBe(true);
    expect(eur.getAttribute('aria-selected')).toBe('true');
    expect(eur.getAttribute('aria-current')).toBe('true');
    expect(gbp.classList.contains('selected')).toBe(false);
    expect(gbp.getAttribute('aria-selected')).toBe('false');
    expect(gbp.hasAttribute('aria-current')).toBe(false);
  });

  it('moves the marker on a symbol change and keeps the row elements', async () => {
    const { fixture, el } = await render();
    const before = rows(el);
    fixture.componentRef.setInput('current', 'USDJPY');
    settle(fixture);
    const after = rows(el);
    after.forEach((r, i) => expect(r).toBe(before[i]));
    expect(after.filter((r) => r.getAttribute('aria-current') === 'true')).toEqual([after[2]]);
  });

  it('keeps the selection and the row elements through a quote refresh', async () => {
    const { fixture, el, cmp } = await render({ current: 'GBPUSD' });
    const before = rows(el);
    const quote: WatchQuote = {
      symbol: 'GBPUSD',
      bid: 1.27,
      ask: 1.2702,
      last: 1.27,
      prevClose: 1.268,
      dayOpen: 1.268,
      dayHigh: 1.272,
      dayLow: 1.266,
      change: 0.002,
      changePct: 0.16,
      digits: 5,
      marketOpen: true,
      asOfUtc: '2026-12-24T12:00:00Z',
    };
    cmp.quotes.set({ GBPUSD: quote });
    settle(fixture);
    rows(el).forEach((r, i) => expect(r).toBe(before[i]));
    expect(el.querySelector('.wl-row.selected')?.getAttribute('data-symbol')).toBe('GBPUSD');
  });

  it('brings a symbol chosen elsewhere into view', async () => {
    const { fixture, el, cmp } = await render();
    const scroller = fakeLayout(el, cmp, 60);
    scroller.scrollTop = 0;
    fixture.componentRef.setInput('current', 'USDJPY');
    settle(fixture);
    // USDJPY spans 86–116; a 60 px viewport shows it fully at 116 − 60.
    expect(scroller.scrollTop).toBe(56);
  });

  it('names a selected symbol that a collapsed section hides', async () => {
    const list = fxList([
      { id: 'a', name: 'Majors', collapsed: false, items: [{ symbol: 'EURUSD', flag: null }] },
      {
        id: 'b',
        name: 'Others',
        collapsed: true,
        items: [
          { symbol: 'GBPUSD', flag: null },
          { symbol: 'USDJPY', flag: null },
        ],
      },
    ]);
    const { el } = await render({ current: 'GBPUSD', list });
    const note = el.querySelectorAll('[data-testid="watchlist-section-hidden-selection"]');
    expect(note.length).toBe(1);
    expect(note[0].textContent).toContain('GBPUSD selected, hidden');
    expect(note[0].closest('[data-section]')?.getAttribute('data-section')).toBe('b');
  });
});

describe('Watchlist C12 · scroll position', () => {
  beforeEach(clearPrefs);
  afterEach(clearPrefs);

  it('puts the saved scroll offset back when the panel is rendered again', async () => {
    watchlistScrollMemory.set('list:1', 90);
    const { el } = await render();
    expect(body(el).scrollTop).toBe(90);
  });

  it('remembers where the person scrolled, per view', async () => {
    const { el } = await render();
    const scroller = body(el);
    scroller.scrollTop = 40;
    scroller.dispatchEvent(new Event('scroll'));
    expect(watchlistScrollMemory.get('list:1')).toBe(40);
    expect(watchlistScrollMemory.get('hot:gainers')).toBeNull();
  });
});
