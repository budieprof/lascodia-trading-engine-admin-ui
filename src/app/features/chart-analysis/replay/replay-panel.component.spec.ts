import { beforeEach, describe, expect, it, vi } from 'vitest';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { appStorage } from '@core/storage/app-storage';
import type { Bar } from '../datafeed/candle-feed.service';
import { ReplayController } from './replay-controller';
import { ReplayPanelComponent } from './replay-panel.component';
import { BOOKMARKS_KEY } from './replay-bookmarks';

const H = 3_600_000;
const T0 = Date.parse('2026-09-14T00:00:00Z');
const hour = (i: number): Bar => ({
  time: T0 + i * H,
  open: 1.1,
  high: 1.101,
  low: 1.099,
  close: 1.1,
  volume: 60,
  spreadPoints: 10,
});

function render(enhanced = true) {
  const bars = signal<Bar[]>(Array.from({ length: 10 }, (_, i) => hour(i)));
  const replay = new ReplayController({
    bars,
    resolution: () => '60',
    digits: () => 5,
    symbolFacts: () => ({ pipSize: 0.0001, unitLabel: 'pips', valuePerPrice: 100_000 }),
    fetchIntrabar: vi.fn(() => Promise.resolve([])),
  });
  replay.intrabar.set(false);
  replay.start(3);
  const fixture = TestBed.createComponent(ReplayPanelComponent);
  fixture.componentRef.setInput('replay', replay);
  fixture.componentRef.setInput('total', 10);
  fixture.componentRef.setInput('enhanced', enhanced);
  fixture.componentRef.setInput('symbol', 'EURUSD');
  fixture.componentRef.setInput('jumpTargets', { decisions: [], fills: [T0 + 6 * H + 5] });
  const loads: number[] = [];
  fixture.componentInstance.loadBackTo.subscribe((t) => loads.push(t));
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  const q = <E extends Element = HTMLElement>(id: string) =>
    el.querySelector<E>(`[data-testid="${id}"]`) as E | null;
  const click = (id: string) => {
    q<HTMLButtonElement>(id)!.click();
    fixture.detectChanges();
  };
  return { fixture, el, q, click, replay, loads };
}

describe('ReplayPanelComponent (C23)', () => {
  beforeEach(() => appStorage.removeItem(BOOKMARKS_KEY));

  it('adds nothing while the page leaves C23 off (chart-readability off)', () => {
    const { q } = render(false);
    expect(q('replay-badge')).toBeNull();
    expect(q('replay-next-fill')).toBeNull();
    expect(q('replay-bookmarks')).toBeNull();
  });

  it('always shows the simulation strip with the clock and the source', () => {
    const { q } = render();
    expect(q('replay-badge')!.textContent!.trim()).toBe('SIMULATION');
    expect(q('replay-clock')!.textContent!.trim()).toBe('2026-09-14 03:00 UTC');
    expect(q('replay-source')!.textContent!.trim()).toBe('Whole 1h bars');
  });

  it('jumps to the next fill, then says there is none later', () => {
    const { click, q, replay } = render();
    click('replay-next-fill');
    expect(replay.closedHead()?.time).toBe(T0 + 6 * H);
    expect(q('replay-jump-note')).toBeNull();
    click('replay-next-fill');
    expect(q('replay-jump-note')!.textContent!.trim()).toBe(
      'No later fill among the records on this chart.',
    );
  });

  it('bookmarks the head and goes back to it', () => {
    const { click, q, replay, fixture } = render();
    click('replay-bookmark-add');
    const select = q<HTMLSelectElement>('replay-bookmarks')!;
    expect(select.options).toHaveLength(2);
    expect(select.options[1].textContent!.trim()).toBe('2026-09-14 02:00 UTC');
    replay.setIndex(8);
    select.value = select.options[1].value;
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(replay.closedHead()?.time).toBe(T0 + 2 * H);
    expect(select.value).toBe('');
    click('replay-bookmark-remove');
    expect(q<HTMLSelectElement>('replay-bookmarks')!.options).toHaveLength(1);
  });

  it('asks the page to load history for a bookmark before it', () => {
    appStorage.setItem(
      BOOKMARKS_KEY,
      JSON.stringify({
        v: 1,
        bySymbol: {
          EURUSD: [
            {
              id: 'old',
              symbol: 'EURUSD',
              timeMs: T0 - 5 * H,
              basis: 'bar',
              label: 'Old',
              createdAt: 1,
            },
          ],
        },
      }),
    );
    const { fixture, q, loads } = render();
    expect(q<HTMLSelectElement>('replay-bookmarks')!.options[1].textContent!.trim()).toBe(
      'Old · 2026-09-13 19:00 UTC',
    );
    fixture.componentInstance.goToBookmark('old');
    fixture.detectChanges();
    expect(loads).toEqual([T0 - 5 * H]);
    expect(q('replay-jump-note')!.textContent).toMatch(/before the loaded history/);

    fixture.componentInstance
      .replay()
      .replayTrade({ label: 'Trade #4', openedAt: T0 + 6 * H, closedAt: null });
    fixture.componentInstance.goToBookmark('old');
    fixture.detectChanges();
    expect(loads).toEqual([T0 - 5 * H]);
    expect(q('replay-jump-note')!.textContent).toContain('Exit trade replay');
  });

  it('keeps the same pre-exit wording for open and closed trades', () => {
    const { replay, fixture, q } = render();
    const trade = { label: 'Trade #4', openedAt: T0 + 6 * H, closedAt: null };
    replay.replayTrade(trade, 2);
    fixture.detectChanges();
    const openText = q('replay-trade-focus')!.textContent;
    replay.replayTrade({ ...trade, closedAt: T0 + 8 * H + 123 }, 2);
    fixture.detectChanges();
    expect(q('replay-trade-focus')!.textContent).toBe(openText);
    expect(q('replay-ticks')).toBeNull();
  });

  it('names the trade being replayed without showing its exit', () => {
    const { replay, fixture, q } = render();
    replay.replayTrade({ label: 'Trade #4 long', openedAt: T0 + 6 * H, closedAt: T0 + 8 * H }, 2);
    fixture.detectChanges();
    const text = q('replay-trade-focus')!.textContent!;
    expect(text).toContain('Trade #4 long');
    expect(text).toContain('play pauses once its exit is behind the head');
    expect(text).not.toContain('08:00');
  });

  it('shows the speed the replay plays at', () => {
    const { fixture, replay } = render();
    const box = (fixture.nativeElement as HTMLElement).querySelector<HTMLSelectElement>(
      '[aria-label="Steps per second"]',
    )!;
    expect(replay.speed()).toBe(4);
    expect(box.value).toBe('4');
  });
});
