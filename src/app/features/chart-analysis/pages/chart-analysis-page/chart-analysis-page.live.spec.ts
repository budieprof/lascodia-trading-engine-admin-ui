import { describe, expect, it, vi } from 'vitest';
import { signal } from '@angular/core';

import { FeedAgeClock } from '../../datafeed/feed-age';
import { ChartAnalysisPageComponent } from './chart-analysis-page.component';

// Chart live v2 on the page (built from its prototype, as the other page specs do): what a catch-up re-reads, and
// what a price push feeds (the wick, the feed-age clock).

type Page = any;

function page(opts: { replay?: boolean; overlays?: boolean } = {}) {
  const p = Object.create(ChartAnalysisPageComponent.prototype) as Page;
  const session = { syncFormingBars: vi.fn(() => Promise.resolve()), applyPrice: vi.fn() };
  const engine = { resyncWarm: vi.fn(), warmCovered: vi.fn((key: string) => key === 'warm') };
  const tradeLayers = { loadPaper: vi.fn(), load: vi.fn() };
  Object.assign(p, {
    session,
    engine,
    tradeLayers,
    warmSessions: { all: () => [{ key: 'warm' }] },
    replayActive: () => opts.replay ?? false,
    anyTradeOverlay: () => opts.overlays ?? true,
    showClosedTrades: () => false,
    synthetic: () => null,
    symbol: () => 'EURUSD',
    serverClock: { now: () => Date.now(), skewMs: () => 0 },
    liveAt: signal<number | null>(null),
    liveQuote: signal(null),
    feedAge: new FeedAgeClock(),
  });
  return { p, session, engine, tradeLayers };
}

describe('chart live v2 — catch-up after a reconnect or a hidden tab', () => {
  it('re-reads the forming bar (1m included), resyncs warm sessions, re-runs the rest and the paper trades', () => {
    const { p, session, engine, tradeLayers } = page();
    const rerun = vi.fn();
    p.runCatchUp(new Set(['visible']), rerun);
    expect(session.syncFormingBars).toHaveBeenCalledWith(true);
    expect(engine.resyncWarm).toHaveBeenCalledWith('warm');
    expect(rerun).toHaveBeenCalledTimes(1);
    const filter = rerun.mock.calls[0][0] as (r: unknown) => boolean;
    expect(filter({ item: { key: 'cold' }, result: { kind: 'indicator' } })).toBe(true);
    expect(filter({ item: { key: 'warm' }, result: { kind: 'indicator' } })).toBe(false);
    expect(filter({ item: { key: 'cold' }, result: { kind: 'strategy' } })).toBe(false);
    expect(tradeLayers.loadPaper).toHaveBeenCalled();
    // The trading hub stayed up: its trade events arrived — the trade layers are not re-read.
    expect(tradeLayers.load).not.toHaveBeenCalled();
  });

  it('after the trading hub reconnected, the trade layers are re-read too', () => {
    const { p, tradeLayers } = page();
    p.runCatchUp(new Set(['trading-reconnected']), vi.fn());
    expect(tradeLayers.load).toHaveBeenCalled();
  });

  it('catches up external exposure and the full book once after a trading reconnect with layers hidden', () => {
    const { p, tradeLayers } = page({ overlays: false });
    p.readability = true;
    p.externalAccounts = { refresh: vi.fn() };
    p.runCatchUp(new Set(['trading-reconnected', 'scripting-reconnected']), vi.fn());
    expect(p.externalAccounts.refresh).toHaveBeenCalledOnce();
    expect(tradeLayers.load).toHaveBeenCalledOnce();
    // The full loader already includes the paper GET.
    expect(tradeLayers.loadPaper).not.toHaveBeenCalled();
  });

  it('leaves tab visibility to the external poller and reconnects to the legacy path with readability off', () => {
    const { p, tradeLayers } = page();
    p.externalAccounts = { refresh: vi.fn() };
    p.readability = true;
    p.runCatchUp(new Set(['trading-reconnected', 'visible']), vi.fn());
    expect(p.externalAccounts.refresh).not.toHaveBeenCalled();
    expect(tradeLayers.load).toHaveBeenCalledOnce();
    p.readability = false;
    p.runCatchUp(new Set(['trading-reconnected']), vi.fn());
    expect(p.externalAccounts.refresh).not.toHaveBeenCalled();
    expect(tradeLayers.loadPaper).toHaveBeenCalledOnce();
    expect(tradeLayers.load).toHaveBeenCalledTimes(2);
    p.readability = true;
    p.replayActive = () => true;
    p.runCatchUp(new Set(['trading-reconnected']), vi.fn());
    expect(p.externalAccounts.refresh).not.toHaveBeenCalled();
    expect(tradeLayers.load).toHaveBeenCalledTimes(2);
  });

  it('does nothing in Bar Replay', () => {
    const { p, session, tradeLayers } = page({ replay: true });
    p.runCatchUp(new Set(['visible']), vi.fn());
    expect(session.syncFormingBars).not.toHaveBeenCalled();
    expect(tradeLayers.loadPaper).not.toHaveBeenCalled();
  });
});

describe('chart live v2 — a price push', () => {
  it('passes its wick to the forming bar and feeds the feed-age clock', () => {
    const { p, session } = page();
    const now = Date.now();
    p.applyTick({
      symbol: 'EURUSD',
      bid: 1.1,
      ask: 1.1001,
      high: 1.102,
      low: 1.099,
      timeUtc: now - 400,
      serverUtc: now,
    });
    expect(session.applyPrice).toHaveBeenCalledWith(1.1, expect.any(Number), {
      high: 1.102,
      low: 1.099,
    });
    const age = (p.feedAge as FeedAgeClock).ageMs(Date.now());
    expect(age).not.toBeNull();
    expect(age!).toBeGreaterThanOrEqual(400);
    expect(age!).toBeLessThan(2_000);
  });

  it('a push without a range (older engine) moves the bar as before', () => {
    const { p, session } = page();
    p.applyTick({ symbol: 'EURUSD', bid: 1.1, timeUtc: Date.now() });
    expect(session.applyPrice).toHaveBeenCalledWith(1.1, expect.any(Number), null);
  });
});
