import { describe, expect, it, vi } from 'vitest';
import { signal } from '@angular/core';
import type { Bar } from '../datafeed/candle-feed.service';
import { ReplayController } from './replay-controller';
import { LIVE_CUT } from './cut/information-cut';

const H = 3_600_000;
const M = 60_000;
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
const minutesOf = (from: number, to: number): Bar[] => {
  const out: Bar[] = [];
  for (let t = from; t < to; t += H)
    for (let k = 0; k < 3; k++)
      out.push({ time: t + k * M, open: 1.1, high: 1.1, low: 1.1, close: 1.1, volume: 1 });
  return out;
};

function setup(n = 10) {
  const bars = signal<Bar[]>(Array.from({ length: n }, (_, i) => hour(i)));
  const fetchIntrabar = vi.fn((_r: string, from: number, to: number) =>
    Promise.resolve(minutesOf(from, to + 1)),
  );
  const c = new ReplayController({
    bars,
    resolution: () => '60',
    digits: () => 5,
    symbolFacts: () => ({ pipSize: 0.0001, unitLabel: 'pips', valuePerPrice: 100_000 }),
    fetchIntrabar,
  });
  return { c, bars, fetchIntrabar };
}

describe('ReplayController — the information cut (C24)', () => {
  it('shows no clock while the series is empty instead of printing the internal cutoff sentinel', () => {
    const { c } = setup(0);
    c.start(0);
    expect(c.status()).toMatchObject({ clockMs: null, lastClosedMs: null });
    expect(c.cut().basis).toBe('bar');
  });

  it('is live outside replay', () => {
    const { c } = setup();
    expect(c.cut()).toBe(LIVE_CUT);
    expect(c.status()).toBeNull();
  });

  it('stands at the end of the last closed bar, then of the last intrabar bar revealed', async () => {
    const { c } = setup();
    c.start(3);
    expect(c.cut()).toEqual({ basis: 'bar', until: T0 + 3 * H });
    await c.step(1);
    expect(c.cursor()).toEqual({ index: 3, sub: 1 });
    expect(c.cut()).toEqual({ basis: 'intrabar', until: T0 + 3 * H + M });
    await c.step(1);
    await c.step(1);
    expect(c.cut()).toEqual({ basis: 'bar', until: T0 + 4 * H });
  });

  it('reads a bar end from the bar itself, not from the next bar', () => {
    const { c, bars } = setup();
    // The next bar opens early (overlapping data): the cut must not follow it.
    bars.update((b) => b.map((x, i) => (i === 3 ? { ...x, time: T0 + 2 * H + 30 * M } : x)));
    c.start(3);
    expect(c.cut().until).toBe(T0 + 3 * H);
  });
});

describe('ReplayController — always-visible status (C23)', () => {
  it('shows the clock, the last closed bar, speed, a reconstruction source and the badge', async () => {
    const { c } = setup();
    c.start(3);
    await c.step(1);
    const s = c.status()!;
    expect(s.badge).toBe('SIMULATION');
    expect(s.clockMs).toBe(T0 + 3 * H + M);
    expect(s.lastClosedMs).toBe(T0 + 2 * H);
    expect(s.source).toBe('reconstructed');
    expect(s.speedText).toBe('Paused · 4 steps/s');
    c.setIntrabar(false);
    expect(c.status()!.source).toBe('bars');
  });
});

describe('ReplayController — jumps and trade replay (C23)', () => {
  const targets = { decisions: [T0 + 1.5 * H, T0 + 6.2 * H], fills: [T0 + 7 * H + 5] };

  it('jumps to the next fill, showing its bar as the last closed bar', () => {
    const { c } = setup();
    c.start(3);
    expect(c.jump('fill', 1, targets)).toBe(T0 + 7 * H + 5);
    expect(c.closedHead()?.time).toBe(T0 + 7 * H);
    expect(c.jumpNote()).toBeNull();
    expect(c.jump('fill', 1, targets)).toBeNull();
    expect(c.jumpNote()).toBe('No later fill among the records on this chart.');
  });

  it('jumps back to the previous decision and pauses play', () => {
    const { c } = setup();
    c.start(8);
    c.play();
    expect(c.jump('decision', -1, targets)).toBe(T0 + 6.2 * H);
    expect(c.playing()).toBe(false);
    expect(c.closedHead()?.time).toBe(T0 + 6 * H);
    expect(c.jump('decision', -1, targets)).toBe(T0 + 1.5 * H);
  });

  it('says when a moment is before the loaded history', () => {
    const { c } = setup();
    c.start(5);
    expect(c.jumpToTime(T0 - H)).toBe('before-history');
    expect(c.jump('decision', -1, { decisions: [T0 - H], fills: [] })).toBeNull();
    expect(c.jumpNote()).toMatch(/before the loaded history/);
  });

  it('uses only loaded whole bars for a trade and preserves normal replay preferences', async () => {
    const { c, fetchIntrabar } = setup(80);
    expect(c.replayTrade({ label: 'Trade #4', openedAt: T0 + 50 * H + 123, closedAt: null })).toBe(
      'started',
    );
    expect(c.index()).toBe(30);
    expect(c.status()?.source).toBe('bars');
    await c.step(1);
    await c.step(-1);
    expect(fetchIntrabar).not.toHaveBeenCalled();
    c.exit();
    expect(c.intrabar()).toBe(true);
    c.start(20);
    expect(fetchIntrabar).toHaveBeenCalledTimes(1);
    expect(c.status()?.source).toBe('reconstructed');
  });

  it('replays a trade from before its entry and pauses once its exit is behind the head', async () => {
    const { c } = setup();
    c.intrabar.set(false);
    expect(
      c.replayTrade(
        { label: 'Trade #3 long', openedAt: T0 + 5 * H + M, closedAt: T0 + 6 * H + M },
        2,
      ),
    ).toBe('started');
    // Bars 0–2 shown: the entry's bar (5) is not.
    expect(c.cursor().index).toBe(3);
    expect(c.tradeFocus()).toMatchObject({ label: 'Trade #3 long', passed: false });
    c.speed.set(1_000);
    c.play();
    await vi.waitFor(() => expect(c.tradeFocus()?.passed).toBe(true));
    expect(c.playing()).toBe(false);
    expect(c.closedHead()?.time).toBe(T0 + 6 * H);
    expect(c.replayTrade({ label: 'x', openedAt: T0 - 1, closedAt: null })).toBe('before-history');
    c.exit();
    expect(c.tradeFocus()).toBeNull();
  });
});
