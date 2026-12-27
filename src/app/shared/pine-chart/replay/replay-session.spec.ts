import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HttpErrorResponse } from '@angular/common/http';
import { Subject, of, throwError } from 'rxjs';
import { normalizeOutputs } from '../model/normalize';
import type { PineReplayFrame, PineRunRequest } from '../model/pine-outputs.types';
import { FixtureReplayApi } from '../testing/fixture-replay-api';
import { overlayStrategyFixture } from '../testing/pine-fixtures';
import { ReplaySession, appendBars, replayPositionText, type ReplayApi } from './replay-session';

const request: PineRunRequest = { source: 'x', symbol: 'EURUSD', timeframe: '60' };
const decl = { kind: 'strategy', title: 'EMA X', overlay: true };
const flush = () => new Promise((r) => setTimeout(r, 0));

function fixtureSession(n = 120) {
  const run = overlayStrategyFixture(n);
  const api = new FixtureReplayApi(run);
  const spy = {
    startReplay: vi.spyOn(api, 'startReplay'),
    stepReplay: vi.spyOn(api, 'stepReplay'),
    stopReplay: vi.spyOn(api, 'stopReplay'),
  };
  return { run, api, spy, session: new ReplaySession(api) };
}

describe('Pine preview replay in the editor and analysis monitors', () => {
  const refusal =
    'Replay is off for scripts that load other data, because the steps could show later prices. Run the script in full instead.';
  const crossSymbol = 'plot(request.security("GBPUSD", "60", close))';
  const blocked = [
    ['another symbol', { source: crossSymbol }],
    ['library', { source: 'import author/library/1 as lib\nplot(lib.value())' }],
    ['unknown source', { source: undefined }],
    ['blank', { source: '  ' }],
    ['by id', { strategyId: 17 }],
    ['raw comment', { source: '// request\nplot(close)' }],
    ['raw string', { source: 'indicator("security")\nplot(close)' }],
  ] as const;

  it.each(blocked)('refuses to start, play or step with %s', async (_, overrides) => {
    const { session, spy } = fixtureSession();
    await session.start({ ...request, ...overrides }, 12, decl);
    session.play();
    expect.soft(await session.step(1)).toBe(false);
    await flush();
    expect.soft(spy.startReplay).not.toHaveBeenCalled();
    expect.soft(spy.stepReplay).not.toHaveBeenCalled();
    expect.soft(spy.stopReplay).not.toHaveBeenCalled();
    expect.soft(session.error()).toBe(refusal);
    expect.soft(session.data()).toBeNull();
    session.stop();
  });

  it.each(blocked)(
    'refuses a replay bookmark with %s before opening a session',
    async (_, overrides) => {
      const { session, spy } = fixtureSession();
      await session.resume(
        { version: 1, start: 5, bar: 12, fingerprint: 'a'.repeat(64) },
        { ...request, ...overrides },
        decl,
      );
      expect.soft(spy.startReplay).not.toHaveBeenCalled();
      expect.soft(spy.stepReplay).not.toHaveBeenCalled();
      expect.soft(spy.stopReplay).not.toHaveBeenCalled();
      expect(session.error()).toBe(refusal);
      expect(session.data()).toBeNull();
    },
  );

  it.each(['playing', 'starting', 'stepping'])(
    'withdraws an old preview locally when the request changes while %s',
    async (phase) => {
      const { session, spy } = fixtureSession();
      const opening = session.start(request, 5, decl);
      if (phase !== 'starting') await opening;
      if (phase === 'playing') session.play();
      const frame = phase === 'stepping' ? session.step(1) : null;
      expect(session.checkSource({ ...request, source: crossSymbol })).toBe(false);
      await opening;
      await frame;
      await flush();
      expect(session.blocked()).toBe(true);
      expect(session.error()).toBe(refusal);
      expect(session.active).toBe(false);
      expect(session.data()).toBeNull();
      expect(session.barIndex()).toBeNull();
      expect(await session.step(1)).toBe(false);
      expect(spy.startReplay).toHaveBeenCalledOnce();
      expect(spy.stepReplay).toHaveBeenCalledTimes(phase === 'stepping' ? 1 : 0);
      expect(spy.stopReplay).not.toHaveBeenCalled();
      expect(session.checkSource(request)).toBe(true);
      expect(session.blocked()).toBe(false);
      expect(session.error()).toBeNull();
      expect(session.status()).toBe('idle');
      expect(spy.stopReplay).not.toHaveBeenCalled();
      await session.start(request, 5, decl);
      expect(spy.stopReplay).toHaveBeenCalledExactlyOnceWith('fixture-1');
      expect(await session.step(1)).toBe(true);
      session.stop();
    },
  );

  it('releases a retired session only on the transport that opened it', async () => {
    const original = fixtureSession();
    const replacement = fixtureSession();
    let transport = original.api;
    const session = new ReplaySession(() => transport);
    await session.start(request, 5, decl);
    transport = replacement.api;
    session.checkSource(null);
    expect(original.spy.stopReplay).not.toHaveBeenCalled();
    expect(replacement.spy.stopReplay).not.toHaveBeenCalled();
    await session.start(request, 6, decl);
    expect(original.spy.stopReplay).toHaveBeenCalledExactlyOnceWith('fixture-1');
    expect(replacement.spy.stopReplay).not.toHaveBeenCalled();
    session.stop();
    expect(replacement.spy.stopReplay).toHaveBeenCalledExactlyOnceWith('fixture-1');
  });

  it('leaves ordinary indicator steps available', async () => {
    const { session, spy } = fixtureSession();
    await session.start({ ...request, source: 'indicator("Test")\nplot(close)' }, 5, null);
    expect(await session.step(5)).toBe(true);
    expect(spy.startReplay).toHaveBeenCalledOnce();
    expect(spy.stepReplay).toHaveBeenCalledOnce();
    expect(session.barIndex()).toBe(10);
    expect(session.error()).toBeNull();
    session.stop();
  });
});

describe('ReplaySession', () => {
  it('starts at a bar with a snapshot of every bar up to it', async () => {
    const { session, spy } = fixtureSession();
    await session.start(request, 60, decl);
    expect(spy.startReplay).toHaveBeenCalledWith({ ...request, startBar: 60 });
    expect(session.status()).toBe('ready');
    expect(session.barIndex()).toBe(60);
    const data = session.data()!;
    expect(data.bars).toHaveLength(61);
    expect(data.outputs!.bars.times).toHaveLength(61);
    expect(data.declaration).toBe(decl);
    // The frame's strategy position is kept for the controls' readout.
    expect(session.position()).toMatchObject({ size: expect.any(Number) });
  });

  it('steps 1, 5 and 20 bars, appending bars and outputs', async () => {
    const { session, run } = fixtureSession();
    await session.start(request, 60, decl);
    expect(await session.step(1)).toBe(true);
    expect(await session.step(5)).toBe(true);
    expect(await session.step(20)).toBe(true);
    expect(session.barIndex()).toBe(86);
    const data = session.data()!;
    expect(data.bars).toHaveLength(87);
    expect(data.bars.map((b) => b.t)).toEqual(run.bars.slice(0, 87).map((b) => b.t));
    const full = normalizeOutputs(run.outputs)!;
    expect(data.outputs!.plots[0].values).toEqual(full.plots[0].values.slice(0, 87));
    // Trades that closed later are reported open as of the replayed bar.
    expect(data.report!.trades.every((t) => t.isOpen || (t.exitBarIndex ?? 0) <= 86)).toBe(true);
  });

  it('ends at the last bar', async () => {
    const { session } = fixtureSession(40);
    await session.start(request, 35, decl);
    expect(await session.step(20)).toBe(true); // 36..39
    expect(session.barIndex()).toBe(39);
    expect(await session.step(1)).toBe(false);
    expect(session.status()).toBe('ended');
  });

  describe('playing', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it('plays one bar per tick at the chosen speed and pauses', async () => {
      const { session } = fixtureSession();
      await session.start(request, 50, decl);
      session.setSpeed(10); // 100 ms per bar
      session.play();
      expect(session.status()).toBe('playing');
      await vi.advanceTimersByTimeAsync(0);
      expect(session.barIndex()).toBe(51);
      await vi.advanceTimersByTimeAsync(300);
      expect(session.barIndex()).toBe(54);
      session.pause();
      expect(session.status()).toBe('ready');
      await vi.advanceTimersByTimeAsync(1000);
      expect(session.barIndex()).toBe(54);
    });

    it('stops playing at the end of the data', async () => {
      const { session } = fixtureSession(60);
      await session.start(request, 57, decl);
      session.setSpeed(20);
      session.play();
      await vi.advanceTimersByTimeAsync(500);
      expect(session.barIndex()).toBe(59);
      expect(session.status()).toBe('ended');
    });
  });

  it('stop deletes the session on the engine and clears the replay', async () => {
    const { session, spy } = fixtureSession();
    await session.start(request, 30, decl);
    session.stop();
    expect(spy.stopReplay).toHaveBeenCalledWith('fixture-1');
    expect(session.status()).toBe('idle');
    expect(session.data()).toBeNull();
    expect(await session.step(1)).toBe(false);
  });

  it('reports an expired session', async () => {
    const api: ReplayApi = {
      startReplay: () =>
        of({ sessionId: 's1', frame: { barIndex: 5, bars: [], outputsDelta: null } }),
      stepReplay: () => throwError(() => new HttpErrorResponse({ status: 404 })),
      stopReplay: vi.fn(() => of(true)),
    };
    const session = new ReplaySession(api);
    await session.start(request, 5, null);
    expect(await session.step(1)).toBe(false);
    expect(session.status()).toBe('error');
    expect(session.error()).toContain('expired');
    session.stop();
    // The engine already dropped it: nothing to delete.
    expect(api.stopReplay).not.toHaveBeenCalled();
  });

  it('ignores a frame that lands after stop', async () => {
    const pending = new Subject<PineReplayFrame>();
    const api: ReplayApi = {
      startReplay: () =>
        of({
          sessionId: 's1',
          frame: {
            barIndex: 5,
            bars: [{ t: 1, o: 1, h: 1, l: 1, c: 1, v: 1 }],
            outputsDelta: null,
          },
        }),
      stepReplay: () => pending,
      stopReplay: () => of(true),
    };
    const session = new ReplaySession(api);
    await session.start(request, 5, null);
    const stepping = session.step(1);
    session.stop();
    pending.next({
      barIndex: 6,
      bars: [{ t: 2, o: 1, h: 1, l: 1, c: 1, v: 1 }],
      outputsDelta: null,
    });
    pending.complete();
    expect(await stepping).toBe(false);
    expect(session.data()).toBeNull();
    expect(session.status()).toBe('idle');
  });

  it('does not overlap step requests', async () => {
    const pending = new Subject<PineReplayFrame>();
    const stepReplay = vi.fn(() => pending);
    const api: ReplayApi = {
      startReplay: () =>
        of({ sessionId: 's1', frame: { barIndex: 5, bars: [], outputsDelta: null } }),
      stepReplay,
      stopReplay: () => of(true),
    };
    const session = new ReplaySession(api);
    await session.start(request, 5, null);
    void session.step(1);
    expect(await session.step(1)).toBe(false);
    expect(stepReplay).toHaveBeenCalledTimes(1);
    pending.next({
      barIndex: 6,
      bars: [{ t: 2, o: 1, h: 1, l: 1, c: 1, v: 1 }],
      outputsDelta: null,
    });
    pending.complete();
    await flush();
    expect(session.barIndex()).toBe(6);
  });
});

describe('appendBars', () => {
  const bar = (t: number, c = 1) => ({ t, o: c, h: c, l: c, c, v: 0 });
  it('appends new bars and replaces a re-sent tail', () => {
    expect(appendBars([bar(1), bar(2)], [bar(3)]).map((b) => b.t)).toEqual([1, 2, 3]);
    const replaced = appendBars([bar(1), bar(2, 5)], [bar(2, 9), bar(3)]);
    expect(replaced.map((b) => [b.t, b.c])).toEqual([
      [1, 1],
      [2, 9],
      [3, 1],
    ]);
  });
});

describe('replayPositionText', () => {
  it('reads the emulator position in Pine units', () => {
    expect(replayPositionText({ size: 100_000, avgPrice: 1.17012, openProfit: 12.4 })).toBe(
      'long 100,000 units @ 1.17012 P/L +12.40',
    );
    expect(replayPositionText({ size: -1, avgPrice: 1.2, openProfit: -3 })).toBe(
      'short 1 unit @ 1.2 P/L -3.00',
    );
    expect(replayPositionText({ size: 2500.5 })).toBe('long 2,500.5 units');
  });

  it('is flat at zero and silent without a size', () => {
    expect(replayPositionText({ size: 0, avgPrice: null })).toBe('flat');
    expect(replayPositionText({ avgPrice: 1.1 })).toBeNull();
    expect(replayPositionText(null)).toBeNull();
  });
});

describe('A06 replay bookmarks', () => {
  it('replays from the same historical boundary and checks inputs and new output', async () => {
    const { session } = fixtureSession();
    await session.start(request, 20, decl);
    await session.step(5);
    const saved = await session.bookmark();
    expect(saved.bar).toBe(25);
    expect(saved.start).toBe(20);
    expect(saved.fingerprint).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(saved)).not.toContain('source');
    session.stop();
    await session.resume(saved, request, decl);
    expect(session.status()).toBe('ready');
    expect(session.barIndex()).toBe(25);
    await session.resume(saved, { ...request, source: 'changed' }, decl);
    expect(session.error()).toContain('changed');
    expect(session.data()).toBeNull();
  });

  it('rejects invalid offsets without contacting the API', async () => {
    const { session, spy } = fixtureSession();
    await session.resume(
      { version: 1, start: 10, bar: 0, fingerprint: 'a'.repeat(64) },
      request,
      decl,
    );
    expect(spy.startReplay).not.toHaveBeenCalled();
    expect(session.error()).toContain('bookmark');
  });
});

it('A09 describes a replay candle and position in text', async () => {
  const { session } = fixtureSession();
  await session.start(request, 30, decl);
  const summary = session.describeBar();
  expect(summary).toContain('Bar 30');
  expect(summary).toContain('Position');
  const now = session.data()!;
  const trade = {
    number: 1,
    isOpen: false,
    direction: 'long',
    entryId: 'x',
    entrySignal: 'x',
    entryTime: 1,
    entryBarIndex: 28,
    entryPrice: 1,
    exitBarIndex: 30,
    exitPrice: 1.3,
    exitLeg: 'TakeProfit',
    qty: 50,
    profit: 15,
  };
  session.data.set({
    ...now,
    report: {
      ...now.report!,
      trades: [trade, { ...trade, number: 2, entryBarIndex: 31, exitBarIndex: 35 }],
    },
  });
  expect(session.describeBar()).toContain('Exit long 50 at 1.3');
  expect(session.describeBar()).toContain('TakeProfit');
  expect(summary).toContain(new Date(now.bars.at(-1)!.t).toISOString());
  expect(session.describeBar()).toContain('Trade #1');
  expect(session.describeBar()).not.toContain('Trade #2');
  expect(session.describeBar()).not.toContain('Entry long');
  for (const label of ['Open', 'High', 'Low', 'Close', 'Volume']) expect(summary).toContain(label);
});
