import { describe, expect, it } from 'vitest';
import { BADGE_TITLE, replayStatus, type ReplayStatusInput } from './replay-status';

const base: ReplayStatusInput = {
  tickMode: false,
  tickSourceId: null,
  resolution: '60',
  intrabarSource: '1',
  intrabarOn: true,
  intrabarNote: null,
  forming: false,
  playing: false,
  speed: 4,
  clockMs: 1_000,
  lastClosedMs: 0,
};

describe('replayStatus', () => {
  it('always carries the simulation badge, the clock and the last closed bar', () => {
    const s = replayStatus(base);
    expect(s.badge).toBe('SIMULATION');
    expect(s.badgeTitle).toBe(BADGE_TITLE);
    expect([s.clockMs, s.lastClosedMs]).toEqual([1_000, 0]);
    expect(s.speedText).toBe('Paused · 4 steps/s');
  });

  it('calls intrabar steps a reconstruction, never ticks', () => {
    const s = replayStatus({ ...base, forming: true, playing: true });
    expect(s.source).toBe('reconstructed');
    expect(s.sourceText).toBe('1h rebuilt from 1-minute bars · bar forming');
    expect(s.sourceTitle).toContain('not recorded ticks');
    expect(s.speedText).toBe('Playing · 4 steps/s');
    expect(replayStatus({ ...base, resolution: 'D', intrabarSource: '60' }).sourceText).toBe(
      'D rebuilt from 1-hour bars',
    );
  });

  it('names recorded ticks and their source', () => {
    const s = replayStatus({ ...base, tickMode: true, tickSourceId: 'mt5-exness', speed: 10 });
    expect(s.source).toBe('ticks');
    expect(s.sourceText).toBe('Recorded ticks · mt5-exness');
    expect(s.speedText).toBe('Paused · 10× real time');
    expect(replayStatus({ ...base, tickMode: true }).sourceText).toBe(
      'Recorded ticks · source not known yet',
    );
  });

  it('says whole bars, and why', () => {
    expect(replayStatus({ ...base, intrabarOn: false }).sourceTitle).toContain(
      'intrabar steps are off',
    );
    expect(replayStatus({ ...base, intrabarSource: null, resolution: '1' }).sourceText).toBe(
      'Whole 1m bars',
    );
    const noted = replayStatus({
      ...base,
      intrabarNote: 'No intrabar bars are stored for these bars',
    });
    expect(noted.source).toBe('bars');
    expect(noted.sourceTitle).toContain('No intrabar bars are stored');
  });
});
