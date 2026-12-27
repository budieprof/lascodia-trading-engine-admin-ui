import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { IChartApi } from 'lightweight-charts';

import { RUNTIME_CONFIG } from '@core/config/runtime-config';

import type { Bar } from '../datafeed/candle-feed.service';
import { ChartHostComponent } from './chart-host.component';

// A linked chart's time range on a real chart host and the real chart library (jsdom has no canvas: its drawing calls
// are swallowed).

const H = 3_600_000;
const LAST = Date.parse('2026-10-07T13:00:00Z');
const bar = (time: number): Bar => ({
  time,
  open: 1.1,
  high: 1.2,
  low: 1,
  close: 1.1,
  volume: 1,
});
/** `n` hourly bars up to LAST, none at a weekend. */
const hourly = (n: number): Bar[] => {
  const out: Bar[] = [];
  for (let t = LAST; out.length < n; t -= H)
    if (![0, 6].includes(new Date(t).getUTCDay())) out.unshift(bar(t));
  return out;
};
const frames = async (n = 4) => {
  for (let i = 0; i < n; i++) await new Promise((r) => requestAnimationFrame(r));
};

describe('a linked chart asks this one for a time range', () => {
  beforeEach(() => {
    const measure = { width: 40, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 };
    const ctx = new Proxy({} as Record<string | symbol, unknown>, {
      get: (own, name) =>
        name in own
          ? own[name]
          : name === 'measureText'
            ? () => measure
            : () => ({ addColorStop: () => undefined }),
      set: (own, name, value) => ((own[name] = value), true),
    });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as never);
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(800);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(400);
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(readonly callback: ResizeObserverCallback) {}
        observe = vi.fn();
        unobserve = vi.fn();
        disconnect = vi.fn();
      },
    );
  });
  afterEach(() => {
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  async function host(bars: Bar[]) {
    TestBed.configureTestingModule({
      imports: [ChartHostComponent],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: 'http://test' } },
      ],
    });
    const fixture = TestBed.createComponent(ChartHostComponent);
    const set = (values: Record<string, unknown>) => {
      for (const [name, value] of Object.entries(values))
        fixture.componentRef.setInput(name, value);
      fixture.detectChanges();
    };
    set({ bars, symbol: 'EURUSD', resolution: '60', dataKey: 'EURUSD|60', linkFeedback: true });
    await frames();
    const c = fixture.componentInstance;
    const chart = (c as unknown as { chart: IChartApi }).chart;
    const older = vi.fn();
    const moved = vi.fn();
    const saved = vi.fn();
    c.loadMore.subscribe(older);
    c.rangeSync.subscribe(moved);
    c.viewChanged.subscribe(saved);
    return { c, set, chart, older, moved, saved, el: fixture.nativeElement as HTMLElement };
  }

  it('rematches a stationary linked cursor when history arrives and when a bar disappears', async () => {
    const all = hourly(150);
    const time = all[40].time;
    const { c, set } = await host(all.slice(50));
    const legend = vi.fn();
    const echo = vi.fn();
    c.legend.subscribe(legend);
    c.crosshairSync.subscribe(echo);
    c.syncCrosshair(time);
    expect(legend).toHaveBeenLastCalledWith(expect.objectContaining({ time: null, close: null }));
    set({ bars: all });
    await frames();
    expect(legend).toHaveBeenLastCalledWith(
      expect.objectContaining({ time, close: all[40].close }),
    );
    set({ bars: all.slice(50) });
    await frames();
    expect(legend).toHaveBeenLastCalledWith(expect.objectContaining({ time: null, close: null }));
    c.syncCrosshair(null);
    set({ bars: all });
    await frames();
    expect(legend).toHaveBeenLastCalledWith(expect.objectContaining({ time: LAST }));
    expect(echo).not.toHaveBeenCalled();
  });

  it('loads the older bars it lacks, and lands on that range once they are here', async () => {
    const all = hourly(900);
    const { c, set, older, moved } = await host(all.slice(600));
    const [from, to] = [all[500].time, all[650].time];
    c.syncRange(from, to);
    await frames();
    expect(older).toHaveBeenCalledOnce();

    // A price comes in before they do.
    set({ bars: [...all.slice(600, -1), { ...all[899], close: 1.15 }] });
    await frames();
    c.historyLoaded();
    set({ bars: all.slice(300) });
    await frames();
    // A weekend lies in between: placed by counting bars, the range was somewhere else before.
    expect(c.visibleRangeMs()).toEqual({ fromMs: from, toMs: to });
    // The chart the operator moved is not moved back.
    expect(moved).not.toHaveBeenCalled();
  });

  it('stops loading after a few pages when the range is far before its first bar', async () => {
    const M5 = 300_000;
    const m5 = (n: number) => Array.from({ length: n }, (_, i) => bar(LAST - (n - 1 - i) * M5));
    const { c, set, chart, older, moved } = await host(m5(300));
    let n = 300;
    older.mockImplementation(() => {
      // Without a limit this would go on to the year asked for: the test gives it only so many.
      if (older.mock.calls.length > 6) return;
      setTimeout(() => {
        c.historyLoaded();
        set({ bars: m5((n += 500)) });
      });
    });
    c.syncRange(LAST - 365 * 24 * H, LAST - 360 * 24 * H);
    for (let i = 0; i < 10; i++) await frames(6);
    expect(older).toHaveBeenCalledTimes(3);
    // Nor later by itself, with prices coming in.
    const next = m5(n);
    set({ bars: [...next.slice(0, -1), { ...next[n - 1], close: 1.15 }] });
    await frames(6);
    set({ bars: [...next, bar(LAST + M5)] });
    await frames(6);
    expect(older).toHaveBeenCalledTimes(3);
    // The chart the operator set was never moved, the last page included.
    expect(moved).not.toHaveBeenCalled();
    // A new span from the linked chart, or the operator's own scroll to the edge, loads again.
    c.syncRange(LAST - 365 * 24 * H, LAST - 360 * 24 * H);
    for (let i = 0; i < 10; i++) await frames(6);
    expect(older).toHaveBeenCalledTimes(6);
    chart.timeScale().setVisibleLogicalRange({ from: 0, to: 100 });
    await frames(6);
    expect(older).toHaveBeenCalledTimes(7);
  }, 20_000);

  it('does not send a short history range back on resize, then reports the next real pan', async () => {
    const all = hourly(1800);
    const { c, chart, set, el, moved, older } = await host(all.slice(1500));
    c.syncRange(all[50].time, all[180].time);
    for (const start of [1200, 900, 600]) {
      await frames(6);
      expect(older).toHaveBeenCalledTimes((1500 - start) / 300);
      c.historyLoaded();
      set({ bars: all.slice(start) });
    }
    await frames(6);
    expect(c.visibleRangeMs()?.fromMs).toBeGreaterThan(all[180].time);
    expect(moved).not.toHaveBeenCalled();
    const target = el.querySelector<HTMLElement>('.chart-host')!;
    const { resizeObserver } = c as unknown as {
      resizeObserver: ResizeObserver & { callback: ResizeObserverCallback };
    };
    const before = chart.timeScale().getVisibleLogicalRange();
    Object.defineProperty(target, 'clientWidth', { configurable: true, value: 510 });
    resizeObserver.callback([{ target } as unknown as ResizeObserverEntry], resizeObserver);
    await frames(6);
    expect(chart.timeScale().getVisibleLogicalRange()).not.toEqual(before);
    expect(older).toHaveBeenCalledTimes(3);
    expect(moved).not.toHaveBeenCalled();
    chart.timeScale().setVisibleLogicalRange({ from: 100.25, to: 199.75 });
    await frames();
    expect(moved).toHaveBeenCalledExactlyOnceWith({ fromMs: all[700].time, toMs: all[800].time });
  });

  it('does not report any step of a linked drag back', async () => {
    const all = hourly(400);
    const { c, moved } = await host(all);
    let step = 0;
    // A step per frame or two: each must be covered until the chart has drawn it, not only the first.
    for (const gap of [1, 1, 2, 1, 2, 2, 1, 1]) {
      step += 3;
      c.syncRange(all[200 - step].time, all[300 - step].time);
      await frames(gap);
    }
    await frames();
    expect(moved).not.toHaveBeenCalled();
  });

  it('reports the operator’s own move, which older bars then leave alone', async () => {
    const all = hourly(900);
    const { c, set, chart, moved } = await host(all.slice(300));
    c.syncRange(all[500].time, all[650].time);
    await frames();
    chart.timeScale().setVisibleLogicalRange({ from: 5, to: 105 });
    await frames();
    expect(moved).toHaveBeenLastCalledWith({ fromMs: all[305].time, toMs: all[405].time });
    set({ bars: all });
    await frames();
    expect(c.visibleRangeMs()).toEqual({ fromMs: all[305].time, toMs: all[405].time });
  });

  it('accepts history after unlinking without restoring the old request or blocking a new one', async () => {
    const all = hourly(900);
    const { c, set, older } = await host(all.slice(600));
    c.syncRange(all[500].time, all[650].time);
    await frames();
    expect(older).toHaveBeenCalledOnce();
    c.clearLinkedRange();
    const reposition = vi.spyOn(c, 'setVisibleRange');
    c.historyLoaded();
    set({ bars: all.slice(300) });
    await frames(6);
    expect(reposition).not.toHaveBeenCalled();
    c.syncRange(all[450].time, all[550].time);
    await frames();
    expect(c.visibleRangeMs()).toEqual({ fromMs: all[450].time, toMs: all[550].time });
    expect(older).toHaveBeenCalledOnce();
  });

  it('keeps the restored live view when older bars requested in replay arrive late', async () => {
    const all = hourly(900);
    const { c, chart, set, older, moved } = await host(all.slice(600));
    chart.timeScale().setVisibleLogicalRange({ from: 150.25, to: 250.75 });
    await frames();
    const live = c.viewState()!;
    const dates = c.visibleRangeMs();
    expect(dates).toEqual({ fromMs: all[750].time, toMs: all[851].time });
    moved.mockClear();
    const requested = new Promise<void>((resolve) => {
      older.mockImplementationOnce(() => resolve());
    });
    c.syncRange(all[500].time, all[650].time);
    await requested;
    // Restore during the linked move, before an ordinary range event could clear it.
    c.holdDisplayRange();
    expect(c.applyViewState(live)).toBe(true);
    const reposition = vi.spyOn(c, 'setVisibleRange');
    c.historyLoaded();
    set({ bars: all.slice(300) });
    await frames(6);
    expect(reposition).not.toHaveBeenCalled();
    expect(c.visibleRangeMs()).toEqual(dates);
    expect(c.viewState()?.barSpacing).toBeCloseTo(live.barSpacing, 6);
    expect(moved).not.toHaveBeenCalled();
    expect(older).toHaveBeenCalledOnce();
  });

  it('saves the view, also one the operator set just before', async () => {
    const all = hourly(400);
    const { c, chart, saved } = await host(all);
    await new Promise((r) => setTimeout(r, 450));
    saved.mockClear();
    chart.timeScale().setVisibleLogicalRange({ from: 100, to: 200 });
    await frames();
    c.syncRange(all[150].time, all[250].time);
    await new Promise((r) => setTimeout(r, 500));
    expect(saved).toHaveBeenCalledOnce();
  });

  describe('too narrow for its zoom', () => {
    async function narrow(barSpacing: number, rightOffset: number, start = 700) {
      const made = await host(hourly(400));
      const scale = made.chart.timeScale();
      let axis = 800 - scale.width();
      const resize = (width: number) => made.chart.resize(width + axis, 400);
      /** The time scale at exactly this width: the price scale takes its part of the chart's. */
      const plot = async (width: number, n = 4) => {
        for (let i = 0; i < 3; i++) {
          resize(width);
          await frames(1);
          // The price labels may need another width at another zoom.
          axis += width - scale.width();
        }
        await frames(n);
        expect(scale.width()).toBe(width);
      };
      await plot(start);
      made.c.applyViewState({ barSpacing, rightOffset, paneHeights: [] });
      await frames();
      return { ...made, scale, plot, resize };
    }
    const spacing = (c: ChartHostComponent) => c.viewState()!.barSpacing;

    it('keeps and saves the zoom through 10, 2, 40 and 400 px', async () => {
      const { c, scale, resize, plot } = await narrow(8, 5);
      const before = c.viewState()!;
      for (const width of [10, 2, 40]) {
        // One frame: as fast as the sidebar slides.
        resize(width);
        await frames(1);
        expect(c.viewState()).toMatchObject({ barSpacing: 8, rightOffset: before.rightOffset });
      }
      expect(scale.width()).toBeLessThan(100);
      await plot(400);
      expect(scale.options().barSpacing).toBeCloseTo(8, 6);
      expect(scale.scrollPosition()).toBeCloseTo(5, 6);
      expect(c.viewState()).toMatchObject({ barSpacing: 8, rightOffset: before.rightOffset });
    });

    // Two frames a width leave time to put the zoom back, but not for the library to draw it before the next width.
    it.each(
      [1, 2, 3].flatMap((every): [number, number, number, number[]][] => [
        [every, 200, 0, [100, 150, 200, 300, 500]],
        [every, 8, 5, [2, 10, 20, 30, 40, 50, 100]],
        [every, 200, 0, [150, 0, 200, 300, 500]],
      ]),
    )(
      'grows every %s frame(s) and keeps %s px a bar and a scroll of %s: %s',
      async (every, barSpacing, rightOffset, widths) => {
        const { c, scale, resize, plot } = await narrow(barSpacing, rightOffset);
        for (const width of widths) {
          // The page sets a new width after the frame's own callbacks, as its resize observer does.
          await frames(every);
          await new Promise((r) => setTimeout(r));
          resize(width);
          expect(c.viewState()).toMatchObject({ barSpacing, rightOffset });
        }
        await frames();
        expect(c.viewState()).toMatchObject({ barSpacing, rightOffset });
        await plot(700);
        expect(scale.options().barSpacing).toBeCloseTo(barSpacing, 6);
        expect(scale.scrollPosition()).toBeCloseTo(rightOffset, 6);
      },
    );

    // Recorded with a turned phone, reason unknown: the library drew every new width before the frame the page had asked
    // for, which each new width put off again. Here a draw asks for the next one at its start, so that one comes first.
    it.each([[[106, 112, 0, 118, 128, 138, 148]]])(
      'keeps the zoom when the library draws every width before the page looks (0: no new width): %s',
      async (widths) => {
        const { c, chart, scale, resize, plot } = await narrow(60, 5);
        const canvas = document.createElement('canvas').getContext('2d')!;
        let asked = 0;
        // The price scale is measured on the canvas before the library reports its new width.
        canvas.save = () => {
          canvas.save = () => undefined;
          asked++;
          chart.applyOptions({});
        };
        const again = canvas.save;
        for (const width of widths) {
          await frames(1);
          await new Promise((r) => setTimeout(r));
          canvas.save = again;
          if (width) resize(width);
          expect(c.viewState()).toMatchObject({ barSpacing: 60, rightOffset: 5 });
        }
        await frames();
        // Without these draws the test would prove nothing.
        expect(asked).toBeGreaterThanOrEqual(widths.length - 1);
        expect(c.viewState()).toMatchObject({ barSpacing: 60, rightOffset: 5 });
        await plot(700);
        expect(scale.options().barSpacing).toBeCloseTo(60, 6);
        expect(scale.scrollPosition()).toBeCloseTo(5, 6);
      },
    );

    it('keeps the zoom when the price scale leaves no width at all', async () => {
      const { c, scale, resize, plot } = await narrow(8, 5);
      for (const width of [10, 0]) {
        resize(width);
        await frames(3);
        expect(spacing(c)).toBeCloseTo(8, 6);
      }
      expect(scale.width()).toBe(0);
      await plot(400);
      expect(scale.options().barSpacing).toBeCloseTo(8, 6);
      expect(scale.scrollPosition()).toBeCloseTo(5, 6);
    });

    it('keeps the widest zoom', async () => {
      const { c, scale, plot } = await narrow(350, 0);
      await plot(182);
      expect(scale.options().barSpacing).toBeCloseTo(91, 6);
      expect(spacing(c)).toBeCloseTo(350, 6);
      await plot(700);
      expect(scale.options().barSpacing).toBeCloseTo(350, 6);
    });

    it('keeps 200 px a bar at 182, 176 and 844 px', async () => {
      const { c, scale, plot } = await narrow(200, 0);
      for (const width of [182, 176]) {
        await plot(width);
        expect(scale.options().barSpacing).toBeCloseTo(width / 2, 6);
        expect(spacing(c)).toBeCloseTo(200, 6);
      }
      await plot(844);
      expect(scale.options().barSpacing).toBeCloseTo(200, 6);
    });

    it('saves a layout as it was, opened where it does not fit', async () => {
      const { c, scale, plot } = await narrow(8, 5, 182);
      c.applyViewState({ barSpacing: 200, rightOffset: 5, paneHeights: [] });
      await new Promise((r) => setTimeout(r, 500));
      expect(scale.options().barSpacing).toBeCloseTo(91, 6);
      expect(c.viewState()).toMatchObject({ barSpacing: 200, rightOffset: 5 });
      await plot(844);
      // Two bars must stay on screen, so here the scroll is cut too; the layout keeps it.
      expect(scale.options().barSpacing).toBeCloseTo(200, 6);
      expect(c.viewState()).toMatchObject({ barSpacing: 200, rightOffset: 5 });
    });

    it('keeps a layout opened while the chart gets another width', async () => {
      const { c, scale, resize, plot } = await narrow(8, 5, 182);
      // Both before the library's next draw, which takes the width first and then the view.
      c.applyViewState({ barSpacing: 200, rightOffset: 5, paneHeights: [] });
      resize(300);
      await frames();
      expect(scale.width()).toBeGreaterThan(200);
      expect(c.viewState()).toMatchObject({ barSpacing: 200, rightOffset: 5 });
      await plot(1500);
      expect(scale.options().barSpacing).toBeCloseTo(200, 6);
      expect(scale.scrollPosition()).toBeCloseTo(5, 6);
    });

    it('takes a scroll, and a zoom, made on the narrow chart', async () => {
      const { c, scale, plot } = await narrow(200, 0);
      await plot(182);
      scale.scrollToPosition(-20, false);
      await frames();
      expect(c.viewState()).toMatchObject({ rightOffset: -20 });
      expect(spacing(c)).toBeCloseTo(200, 6);
      scale.applyOptions({ barSpacing: 12 });
      await frames();
      expect(spacing(c)).toBeCloseTo(12, 6);
      await plot(700);
      expect(scale.options().barSpacing).toBeCloseTo(12, 6);
    });
  });

  it('names its instrument and interval', async () => {
    const { el, set } = await host(hourly(50));
    const chart = el.querySelector('.chart-host')!;
    expect(chart.getAttribute('aria-label')).toContain(
      'Digits, M, / and Alt shortcuts control the main chart.',
    );
    set({ linkFeedback: false });
    expect(chart.hasAttribute('aria-label')).toBe(false);
    set({ linkFeedback: true });
    expect(el.querySelector('.chart-host')?.getAttribute('aria-label')).toMatch(
      /^Comparison chart, EURUSD 1h\. F6/i,
    );
  });
});
