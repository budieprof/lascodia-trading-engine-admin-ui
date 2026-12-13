import { TestBed } from '@angular/core/testing';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { RealtimeService } from '@core/realtime/realtime.service';
import { AccountScopeService } from '@core/scope/account-scope.service';
import { EconomicCalendarService } from '@core/services/economic-calendar.service';
import { NewsIntelService } from '@core/services/news-intel.service';
import { PositionsService } from '@core/services/positions.service';
import { ScriptDialogService } from '@features/scripting/shared/script-dialog.service';
import { resolveJitResources } from '@shared/testing/jit-resources';
import { ChartAlertsService } from '../alerts/chart-alerts.service';
import { MarketSessionService } from '../datafeed/market-session.service';
import { DailyBarsService } from '../panels/daily-bars.service';
import { ChartPrefsService } from '../workspace/chart-prefs.service';
import { WatchlistPanelComponent } from './watchlist-panel.component';
import type { ChartWatchlist } from './watchlist.model';
import { WatchlistService } from './watchlist.service';

const template = readFileSync(
  resolve(
    process.cwd(),
    'src/app/features/chart-analysis/watchlist/watchlist-panel.component.html',
  ),
  'utf8',
);

async function render() {
  await resolveJitResources({ 'watchlist-panel.component.html': template });
  const items = ['EURUSD', 'GBPUSD', 'USDJPY'].map((symbol) => ({ symbol, flag: null }));
  const list: ChartWatchlist = {
    id: 1,
    name: 'FX',
    isActive: true,
    sortOrder: 0,
    sections: [{ id: 'fx', name: 'FX', collapsed: false, items }],
    settings: { columns: ['last'], sort: null },
  };
  const store = {
    active: () => list,
    lists: () => [list],
    load: vi.fn(),
    loaded: () => true,
    saving: () => false,
    error: () => null,
    flush: vi.fn(),
    quotes: async () => [],
    update: vi.fn(),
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
  fixture.componentRef.setInput('current', 'EURUSD');
  const selected = vi.fn();
  fixture.componentInstance.selected.subscribe(selected);
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  return { rows: el.querySelectorAll<HTMLElement>('.wl-row'), selected, store };
}

function press(el: HTMLElement, key: string) {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
  el.dispatchEvent(event);
  return event.defaultPrevented;
}

describe('Watchlist row keyboard navigation', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('activates the focused symbol but leaves flag and remove buttons independent', async () => {
    const { rows, selected, store } = await render();
    const row = rows[1];
    expect(row.tabIndex).toBe(0);
    for (const selector of ['.wl-flag', '.wl-remove']) {
      const button = row.querySelector<HTMLButtonElement>(selector)!;
      button.focus();
      for (const key of ['Enter', ' ', 'ArrowDown', 'Delete']) {
        expect(press(button, key)).toBe(false);
      }
    }
    expect(store.update).not.toHaveBeenCalled();
    expect(selected).not.toHaveBeenCalled();
    row.focus();
    expect(press(row, 'Enter')).toBe(true);
    expect(press(row, ' ')).toBe(true);
    expect(selected.mock.calls).toEqual([['GBPUSD'], ['GBPUSD']]);
  });

  it('moves from the tabbed row rather than the charted symbol and follows with focus', async () => {
    const { rows, selected } = await render();
    vi.stubGlobal('CSS', { escape: (value: string) => value });
    rows[2].scrollIntoView = vi.fn();
    rows[1].focus();
    expect(press(rows[1], 'ArrowDown')).toBe(true);
    await Promise.resolve();
    expect(selected).toHaveBeenCalledExactlyOnceWith('USDJPY');
    expect(document.activeElement).toBe(rows[2]);
  });

  it('does not delete the charted symbol when a different row has focus', async () => {
    const { rows, store } = await render();
    rows[1].focus();
    expect(press(rows[1], 'Delete')).toBe(true);
    expect(store.update).toHaveBeenCalledTimes(1);
    const updated: ChartWatchlist = store.update.mock.calls[0][0];
    expect(updated.sections[0].items.map((item) => item.symbol)).toEqual(['EURUSD', 'USDJPY']);
  });
});
