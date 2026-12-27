import { describe, expect, it } from 'vitest';

import {
  CATCH_UP_SETTLE_MS,
  ChartCatchUp,
  type CatchUpEnv,
  type CatchUpReason,
} from './chart-catch-up';

// Chart live v2 (item 3): a reconnect or the tab showing again catches the chart up at once, once.
function fakeEnv() {
  let now = 0;
  let hidden = false;
  let listener: (() => void) | null = null;
  const timers = new Map<number, { at: number; fn: () => void }>();
  let nextId = 1;
  const env: CatchUpEnv = {
    hidden: () => hidden,
    onVisibility: (fn) => {
      listener = fn;
      return () => (listener = null);
    },
    setTimeout: (fn, ms) => {
      const id = nextId++;
      timers.set(id, { at: now + ms, fn });
      return id;
    },
    clearTimeout: (h) => void timers.delete(h as number),
  };
  return {
    env,
    advance(ms: number) {
      now += ms;
      for (const [id, t] of [...timers]) {
        if (t.at <= now) {
          timers.delete(id);
          t.fn();
        }
      }
    },
    setHidden(h: boolean) {
      hidden = h;
      listener?.();
    },
    get listening() {
      return listener !== null;
    },
  };
}

function setup() {
  const f = fakeEnv();
  const runs: CatchUpReason[][] = [];
  const catchUp = new ChartCatchUp(f.env, (reasons) => runs.push([...reasons].sort()));
  return { f, runs, catchUp };
}

describe('ChartCatchUp', () => {
  it('invalidates pending reads before the settle interval on hide and reconnect', () => {
    const f = fakeEnv();
    const calls: string[] = [];
    const catchUp = new ChartCatchUp(
      f.env,
      () => calls.push('run'),
      () => calls.push('cancel'),
    );
    f.setHidden(true);
    expect(calls).toEqual(['cancel']);
    f.setHidden(false);
    catchUp.reconnected('trading');
    expect(calls).toEqual(['cancel', 'cancel']);
    f.advance(CATCH_UP_SETTLE_MS);
    expect(calls).toEqual(['cancel', 'cancel', 'run']);
    catchUp.dispose();
    catchUp.reconnected('trading');
    expect(calls).toHaveLength(3);
  });

  it('reports settlement only while a visible catch-up is scheduled', () => {
    const { f, catchUp, runs } = setup();
    expect(catchUp.settling).toBe(false);
    catchUp.reconnected('trading');
    expect(catchUp.settling).toBe(true);
    f.setHidden(true);
    expect(catchUp.settling).toBe(false);
    f.advance(CATCH_UP_SETTLE_MS);
    expect(runs).toEqual([]);
    f.setHidden(false);
    expect(catchUp.settling).toBe(true);
    f.advance(CATCH_UP_SETTLE_MS);
    expect(catchUp.settling).toBe(false);
    expect(runs).toEqual([['trading-reconnected', 'visible']]);
    catchUp.reconnected('scripting');
    catchUp.dispose();
    expect(catchUp.settling).toBe(false);
  });

  it('a hub reconnect catches up once things settle', () => {
    const { f, runs, catchUp } = setup();
    catchUp.reconnected('trading');
    f.advance(CATCH_UP_SETTLE_MS - 1);
    expect(runs).toEqual([]);
    f.advance(1);
    expect(runs).toEqual([['trading-reconnected']]);
  });

  it('a wake-up (tab shown, both hubs back) is one catch-up, not three', () => {
    const { f, runs, catchUp } = setup();
    f.setHidden(true);
    f.advance(60_000);
    f.setHidden(false);
    catchUp.reconnected('trading');
    catchUp.reconnected('scripting');
    f.advance(CATCH_UP_SETTLE_MS);
    expect(runs).toEqual([['scripting-reconnected', 'trading-reconnected', 'visible']]);
  });

  it('the tab showing again after it was hidden catches up', () => {
    const { f, runs } = setup();
    f.setHidden(true);
    f.setHidden(false);
    f.advance(CATCH_UP_SETTLE_MS);
    expect(runs).toEqual([['visible']]);
  });

  it('a visibility event that is not a return from hidden does nothing', () => {
    const { f, runs } = setup();
    f.setHidden(false);
    f.advance(CATCH_UP_SETTLE_MS);
    expect(runs).toEqual([]);
  });

  it('a reconnect while hidden waits for the tab to show', () => {
    const { f, runs, catchUp } = setup();
    f.setHidden(true);
    catchUp.reconnected('scripting');
    f.advance(10_000);
    expect(runs).toEqual([]);
    f.setHidden(false);
    f.advance(CATCH_UP_SETTLE_MS);
    expect(runs).toEqual([['scripting-reconnected', 'visible']]);
  });

  it('hidden again before it settled: held until shown', () => {
    const { f, runs, catchUp } = setup();
    catchUp.reconnected('trading');
    f.setHidden(true);
    f.advance(CATCH_UP_SETTLE_MS);
    expect(runs).toEqual([]);
    f.setHidden(false);
    f.advance(CATCH_UP_SETTLE_MS);
    expect(runs).toEqual([['trading-reconnected', 'visible']]);
  });

  it('dispose stops everything and lets go of the visibility listener', () => {
    const { f, runs, catchUp } = setup();
    catchUp.reconnected('trading');
    catchUp.dispose();
    f.advance(CATCH_UP_SETTLE_MS);
    catchUp.reconnected('trading');
    f.advance(CATCH_UP_SETTLE_MS);
    expect(runs).toEqual([]);
    expect(f.listening).toBe(false);
  });
});
