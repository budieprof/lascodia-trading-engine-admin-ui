import { describe, expect, it, vi } from 'vitest';
import { signal } from '@angular/core';
import type { Bar } from '../../datafeed/candle-feed.service';

import type { ScaleMode } from '../../chart/chart-host.component';
import type { CompareSeriesSpec } from '../../compare/compare-series';
import { ChartCompareState } from './chart-compare-state';

describe('C39 comparison history', () => {
  const H = 3_600_000;
  const bar = (i: number) => ({ time: i * H, open: i, high: i, low: i, close: i, volume: 1 });
  function guarded(enabled = true) {
    const access = { key: 'reader:a', allowed: true, main: 'EURUSD', interval: '60' };
    const work: {
      resolve: (answer: { bars: Bar[] }) => void;
      reject: (e: unknown) => void;
      signal?: AbortSignal;
      current?: () => boolean;
    }[] = [];
    const getBars = vi.fn(
      (
        _s: string,
        _r: string,
        _f: number,
        _t: number,
        _n: number,
        signal?: AbortSignal,
        current?: () => boolean,
      ) =>
        new Promise<{ bars: Bar[] }>((resolve, reject) =>
          work.push({ resolve, reject, signal, current }),
        ),
    );
    const invalidate = vi.fn();
    const refused = vi.fn();
    const deps = {
      readScope: enabled ? () => (access.allowed ? access.key : null) : undefined,
      selection: enabled ? () => access.main : undefined,
      refused,
      feed: { getBars, invalidate },
      resolution: () => access.interval,
      oldestBarTime: () => undefined,
      now: () => 11 * H - 1,
      calendarOf: () => null,
      scaleMode: () => signal<ScaleMode>('normal'),
      notify: vi.fn(),
    };
    const state = new ChartCompareState(deps);
    async function loaded() {
      const p = state.loadBars(['ABC', 'DEF'], '60');
      work[0].resolve({ bars: [bar(10)] });
      work[1].resolve({ bars: [bar(10)] });
      await p;
    }
    return { access, work, getBars, state, loaded, invalidate, refused };
  }
  it.each(['reader', 'permission', 'main', 'interval'])(
    'checks %s again before publishing the entire group',
    async (change) => {
      const { access, work, state } = guarded();
      const p = state.loadBars(['ABC', 'DEF'], '60');
      work[0].resolve({ bars: [bar(1)] });
      await Promise.resolve();
      if (change === 'reader') access.key = 'reader:b';
      if (change === 'permission') access.allowed = false;
      if (change === 'main') access.main = 'GBPUSD';
      if (change === 'interval') access.interval = '120';
      work[1].resolve({ bars: [bar(1)] });
      await p;
      expect(state.bars()).toEqual({});
      expect(work[0].current?.()).toBe(false);
    },
  );
  it('cancels all previous pages before loading another interval or selection', async () => {
    const { state, work, loaded } = guarded();
    await loaded();
    const old = state.extendBars(8 * H);
    const replacement = state.loadBars(['ABC'], '60');
    expect(state.bars()).toEqual({});
    work[2].reject({ status: 403 });
    work[3].resolve({ bars: [bar(11)] });
    await Promise.all([old, replacement]);
    expect(work[2].signal?.aborted).toBe(true);
    expect(work).toHaveLength(4);
    expect(state.bars()).toEqual({ ABC: [bar(11)] });
  });
  it('rejects stale and out-of-order comparison ticks including their wicks across scrollback', async () => {
    const { state, work } = guarded();
    const p = state.loadBars(['ABC'], '60');
    work[0].resolve({ bars: [bar(10)] });
    await p;
    const now = 11 * H - 1;
    state.applyTick({ symbol: 'ABC', bid: 20, high: 21, low: 1, timeUtc: now - 61_000 });
    expect(state.bars()['ABC']).toEqual([bar(10)]);
    state.applyTick({ symbol: 'ABC', bid: 12, timeUtc: now - 100 });
    const older = state.extendBars(9 * H);
    work[1].resolve({ bars: [bar(9)] });
    await older;
    state.applyTick({ symbol: 'ABC', bid: 11, high: 30, low: 2, timeUtc: now - 200 });
    expect(state.bars()['ABC']).toEqual([bar(9), { ...bar(10), close: 12, high: 12 }]);
  });
  it('stops after a stale history failure without asking for another symbol', async () => {
    const { state, work, access, loaded } = guarded();
    await loaded();
    const old = state.extendBars(8 * H);
    access.key = 'reader:b';
    work[2].reject({ status: 403 });
    await Promise.resolve();
    expect(work).toHaveLength(3);
    await old;
  });
  it('shares overlapping pages, preserves the latest tick and reaches the older requested edge', async () => {
    const { state, work } = guarded();
    const p = state.loadBars(['ABC'], '60');
    work[0].resolve({ bars: [bar(10)] });
    await p;
    const first = state.extendBars(9 * H),
      second = state.extendBars(8 * H);
    expect(work).toHaveLength(2);
    state.applyTick({ symbol: 'ABC', bid: 12 });
    work[1].resolve({ bars: [bar(9)] });
    await vi.waitFor(() => expect(work).toHaveLength(3));
    work[2].resolve({ bars: [bar(8)] });
    await Promise.all([first, second]);
    expect(state.bars()['ABC']).toEqual([bar(8), bar(9), { ...bar(10), high: 12, close: 12 }]);
  });
  it('extends the first comparison again when the target moves during the second read', async () => {
    const { state, work, loaded } = guarded();
    await loaded();
    const first = state.extendBars(9 * H);
    work[2].resolve({ bars: [bar(9)] });
    await vi.waitFor(() => expect(work).toHaveLength(4));
    const second = state.extendBars(8 * H);
    work[3].resolve({ bars: [bar(8), bar(9)] });
    await vi.waitFor(() => expect(work).toHaveLength(5));
    work[4].resolve({ bars: [bar(8)] });
    await Promise.all([first, second]);
    expect(state.bars()['ABC']).toEqual(state.bars()['DEF']);
  });

  it('does not restore a refused first leg when a second leg replies late', async () => {
    const { state, work } = guarded();
    const p = state.loadBars(['ABC', 'DEF'], '60');
    work[0].resolve({ bars: [bar(1)] });
    await Promise.resolve();
    state.deny('ABC');
    work[1].resolve({ bars: [bar(2)] });
    await p;
    expect(state.bars()).toEqual({ DEF: [bar(2)] });
    expect(state.issue()).toContain('ABC');
  });
  it('withdraws only the refused comparison on scroll, preserving the other chart', async () => {
    const { state, work, loaded, invalidate, refused } = guarded();
    await loaded();
    const p = state.extendBars(9 * H);
    work[2].reject({ status: 403 });
    await vi.waitFor(() => expect(work).toHaveLength(4));
    work[3].resolve({ bars: [bar(9)] });
    await p;
    expect(state.bars()).toEqual({ DEF: [bar(9), bar(10)] });
    expect(invalidate).toHaveBeenCalledWith('ABC');
    expect(refused).toHaveBeenCalledWith('ABC');
    expect(state.issue()).toContain('ABC');
  });
  it('names the interrupted comparisons on Return after a symbol switch without starting a display read', async () => {
    const { state, access, work, getBars } = guarded();
    const start = state.loadBars(['ABC', 'DEF'], '60');
    work[0].resolve({ bars: [bar(8)] });
    await Promise.resolve();
    const resume = state.holdForFocus();
    access.main = 'GBPUSD';
    const temp = state.loadBars(['XYZ'], '60');
    access.main = 'EURUSD';
    resume();
    work[1].resolve({ bars: [bar(9)] });
    work[2].resolve({ bars: [bar(10)] });
    await Promise.all([start, temp]);
    expect(state.bars()).toEqual({});
    expect(getBars).toHaveBeenCalledTimes(3);
    expect(state.issue()).toMatch(/ABC.*Focus.*DEF.*Focus/);
    expect(state.issue()).not.toContain('XYZ');
    const retry = state.loadBars(['ABC', 'DEF'], '60');
    work[3].resolve({ bars: [bar(11)] });
    work[4].resolve({ bars: [bar(11)] });
    await retry;
    expect(state.issue()).toBe('');
    expect(state.bars()['DEF']).toEqual([bar(11)]);
  });
  it('keeps a still current comparison request through Focus without a warning', async () => {
    const { state, work } = guarded();
    const start = state.loadBars(['ABC'], '60');
    state.holdForFocus()();
    work[0].resolve({ bars: [bar(11)] });
    await start;
    expect(state.bars()['ABC']).toEqual([bar(11)]);
    expect(state.issue()).toBe('');
  });

  it('keeps a refusal during Focus out of the restored study and ignores new replies from Focus', async () => {
    const { state, work, loaded } = guarded();
    await loaded();
    const resume = state.holdForFocus();
    const temp = state.loadBars(['ABC'], '60');
    work[2].reject({ status: 403 });
    await temp;
    const pending = state.loadBars(['DEF'], '60');
    resume();
    work[3].resolve({ bars: [bar(11)] });
    await pending;
    expect(state.bars()).toEqual({ DEF: [bar(10)] });
    expect(state.issue()).toContain('ABC');
    expect(work[3].signal?.aborted).toBe(true);
  });
  it('discards prior data across reader changes during Focus and never starts without permission', async () => {
    const { state, work, access, loaded } = guarded();
    await loaded();
    const resume = state.holdForFocus();
    access.key = 'reader:b';
    state.syncScope();
    access.key = 'reader:a';
    state.syncScope();
    resume();
    expect(state.bars()).toEqual({});
    access.allowed = false;
    void state.loadBars(['ABC'], '60');
    expect(work).toHaveLength(2);
    expect(state.issue()).toContain('marketdata.read');
  });
  it('preserves the unguarded initial and history argument lists', async () => {
    const { state, getBars, work } = guarded(false);
    const p = state.loadBars(['ABC'], '60');
    work[0].resolve({ bars: [bar(10)] });
    await p;
    expect(getBars).toHaveBeenCalledExactlyOnceWith('ABC', '60', 0, expect.any(Number), 1500);
    const h = state.extendBars(9 * H);
    expect(getBars).toHaveBeenLastCalledWith('ABC', '60', 0, 10 * H - 1, 1500);
    work[1].resolve({ bars: [] });
    await h;
  });
});

// Compare overlays (CC-I12) — U13: moved from the page into ChartCompareState, cases unchanged.

function setup(mode: ScaleMode = 'normal') {
  const scaleMode = signal(mode);
  const notify = { info: vi.fn() };
  const state = new ChartCompareState({
    feed: { getBars: vi.fn() },
    resolution: () => '60',
    oldestBarTime: () => undefined,
    now: () => 0,
    calendarOf: () => null,
    scaleMode: () => scaleMode,
    notify: (text) => notify.info(text),
  });
  // The page's member names the cases were written against.
  return {
    addCompare: (spec: CompareSeriesSpec) => state.add(spec),
    removeCompare: (id: string) => state.remove(id),
    compareSeries: state.series,
    scaleMode,
    notify,
  };
}

describe('chart page — compare overlays (CC-I12)', () => {
  it('a compare symbol turns the scale to Percent and says so', () => {
    const p = setup();
    p.addCompare({ id: 'a', kind: 'compare', symbols: ['GBPUSD'], color: '#FF6D00' });
    expect(p.compareSeries()).toHaveLength(1);
    expect(p.scaleMode()).toBe('percent');
    expect(p['notify'].info).toHaveBeenCalled();
  });

  it('indexed to 100 already compares; a ratio in its own pane leaves the scale alone', () => {
    const p = setup('indexed');
    p.addCompare({ id: 'a', kind: 'compare', symbols: ['GBPUSD'], color: '#FF6D00' });
    expect(p.scaleMode()).toBe('indexed');
    const q = setup('log');
    q.addCompare({ id: 'b', kind: 'ratio', symbols: ['EURUSD', 'GBPUSD'], color: '#FF6D00' });
    expect(q.scaleMode()).toBe('log');
    q.removeCompare('b');
    expect(q.compareSeries()).toEqual([]);
  });
});

describe('ChartCompareState — other symbols’ bars (CC-13, moved with the state)', () => {
  const H = 3_600_000;
  const bar = (i: number) => ({ time: i * H, open: 1, high: 1, low: 1, close: 1, volume: 1 });

  it('keeps new live prices on Return and discards a delayed read from a temporary series', async () => {
    const getBars = vi.fn(async () => ({ bars: [bar(10)] }));
    const state = new ChartCompareState({
      feed: { getBars },
      resolution: () => '60',
      oldestBarTime: () => undefined,
      now: () => 10 * H,
      calendarOf: () => null,
      scaleMode: () => signal<ScaleMode>('normal'),
      notify: vi.fn(),
    });
    await state.loadBars(['GBPUSD'], '60');
    const resume = state.holdForFocus();
    state.bars.set({ GBPUSD: [{ ...bar(10), high: 2, close: 2 }] });
    const updated = state.bars();
    resume();
    expect(state.bars()).toBe(updated);
    const restore = state.holdForFocus();
    const pending = state.loadBars(['USDJPY'], '60');
    restore();
    await pending;
    expect(state.bars()).toBe(updated);
    expect(getBars).toHaveBeenCalledTimes(2);
  });

  it('loads each symbol, then extends it back to the chart’s oldest bar', async () => {
    const getBars = vi.fn((_s: string, _r: string, _f: number, to: number) =>
      Promise.resolve({
        bars: to > 150 * H ? [bar(150), bar(151)] : [bar(120), bar(149)],
      }),
    );
    const state = new ChartCompareState({
      feed: { getBars },
      resolution: () => '60',
      oldestBarTime: () => 100 * H,
      now: () => 200 * H,
      calendarOf: () => null,
      scaleMode: () => signal<ScaleMode>('normal'),
      notify: vi.fn(),
    });
    await state.loadBars(['GBPUSD'], '60');
    await new Promise((r) => setTimeout(r, 0));
    expect(state.bars()['GBPUSD'].map((b) => b.time / H)).toEqual([120, 149, 150, 151]);
  });
});
