import { describe, expect, it } from 'vitest';

import {
  RK_TONES,
  healthState,
  linkState,
  progressState,
  requirementState,
  spaced,
  switchState,
  verdictState,
} from './rk-states';

describe('rk-states (one tone per meaning, glyph + word, never colour alone)', () => {
  it('every tone has a glyph and a spoken word', () => {
    for (const t of Object.values(RK_TONES)) {
      expect(t.glyph.length).toBeGreaterThan(0);
      expect(t.aria.length).toBeGreaterThan(0);
    }
  });

  it('a rejection is a result (info), an invalidation a problem (bad)', () => {
    expect(verdictState('SupportedInScope')).toMatchObject({
      tone: 'ok',
      label: 'Supported in scope',
    });
    expect(verdictState('RejectedInScope').tone).toBe('info');
    expect(verdictState('InsufficientEvidence').tone).toBe('warn');
    expect(verdictState('Invalidated').tone).toBe('bad');
    expect(verdictState(null)).toMatchObject({ tone: 'neutral', label: 'No verdict' });
  });

  it('met / open / external', () => {
    expect(requirementState('met').tone).toBe('ok');
    expect(requirementState('open').tone).toBe('warn');
    expect(requirementState('external').tone).toBe('external');
    expect(requirementState(undefined).label).toBe('Not assessed');
  });

  it('healthy / stale / failed', () => {
    expect(healthState('Observed')).toMatchObject({ tone: 'ok', label: 'Observed' });
    expect(healthState('stale').tone).toBe('warn');
    expect(healthState('FeedUnavailable')).toMatchObject({
      tone: 'bad',
      label: 'Feed unavailable',
    });
    expect(healthState(null).label).toBe('Unknown');
  });

  it("the engine's link states: withheld reads hidden-or-missing, none is no record, routed is a link", () => {
    expect(linkState('withheld')).toMatchObject({
      tone: 'hidden',
      label: 'Hidden from you or does not exist',
    });
    expect(linkState('none')).toMatchObject({ tone: 'neutral', label: 'None' });
    expect(linkState('routed')).toMatchObject({ tone: 'info', label: 'Linked' });
  });

  it('loop and run progress', () => {
    expect(progressState('Analysing').tone).toBe('info');
    expect(progressState('Queued').tone).toBe('warn');
    expect(progressState('Completed').tone).toBe('ok');
    expect(progressState('Failed').tone).toBe('bad');
    expect(spaced('AwaitingAutonomy')).toBe('Awaiting autonomy');
  });

  it('kit v3: a switch that is off is its own tone, not a failure', () => {
    expect(switchState(false)).toMatchObject({ tone: 'off', label: 'Switched off' });
    expect(switchState(true).tone).toBe('ok');
    expect(switchState(null).label).toBe('Unknown');
    expect(RK_TONES.off.glyph).toBe('⏻');
  });
});
