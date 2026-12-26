import { describe, expect, it } from 'vitest';

import {
  buildRule,
  outcomeColumns,
  parseParameters,
  replayRefusal,
  replayRequest,
  replayableTrade,
  signed,
} from './exit-replay.logic';

describe('C19 exit replay logic', () => {
  it('builds a lab-exit-rule/1 from allowed blocks', () => {
    const r = buildRule({
      stop: { catalogueKey: 'invalidation.fixed-distance@1', parametersText: '{"pips": 15}' },
      exits: [{ catalogueKey: 'exit.trailing@1', parametersText: '' }],
      keepTarget: false,
    });
    expect(r).toEqual({
      rule: {
        stop: { catalogueKey: 'invalidation.fixed-distance@1', parameters: { pips: 15 } },
        exits: [{ catalogueKey: 'exit.trailing@1', parameters: {} }],
        keepTarget: false,
      },
    });
  });

  it('refuses the blocks the engine refuses, unknown blocks, bad parameters and a rule that changes nothing', () => {
    const r = buildRule({
      stop: { catalogueKey: 'invalidation.bounded-loss@1', parametersText: '{}' },
      exits: [
        { catalogueKey: 'exit.opposite-signal@1', parametersText: '{}' },
        { catalogueKey: 'exit.magic@1', parametersText: '{}' },
        { catalogueKey: 'exit.time@1', parametersText: '[1]' },
      ],
      keepTarget: true,
    });
    expect('problems' in r && r.problems).toEqual([
      expect.stringContaining('invalidation.bounded-loss@1 is refused'),
      expect.stringContaining('exit.opposite-signal@1 is refused'),
      'exit.magic@1 is not an allowed exit block.',
      expect.stringContaining('must be a JSON object'),
    ]);
    expect(buildRule({ stop: null, exits: [], keepTarget: true })).toEqual({
      problems: [expect.stringContaining('changes nothing')],
    });
    expect(parseParameters('{oops')).toBe('Parameters are not valid JSON.');
  });

  it('asks for exactly one trade', () => {
    const rule = { stop: null, exits: [], keepTarget: false };
    expect(replayRequest({ positionId: 42 }, rule, null)).toEqual({
      positionId: 42,
      proposedRule: rule,
    });
    expect(replayRequest({ paperExecutionId: 7 }, rule, 3)).toEqual({
      paperExecutionId: 7,
      proposedRule: rule,
      investigationId: 3,
    });
    expect(replayRequest({ positionId: 1, paperExecutionId: 2 }, rule, null)).toMatch(
      /exactly one/,
    );
    expect(replayRequest({}, rule, null)).toMatch(/exactly one/);
    expect(replayableTrade({ positionId: null, paperExecutionId: null })).toBe(false);
    expect(replayableTrade({ paperExecutionId: 9 })).toBe(true);
  });

  it('words -503 as switched off, -403 as a permission, -14 as hidden', () => {
    expect(replayRefusal({ status: false, responseCode: '-503', message: 'x' })).toEqual({
      kind: 'off',
      text: 'Exit replays are switched off.',
    });
    expect(replayRefusal({ status: 503, error: { responseCode: '-503' } }).kind).toBe('off');
    expect(replayRefusal({ status: 403, error: {} }).kind).toBe('forbidden');
    expect(replayRefusal({ status: false, responseCode: '-14' }).kind).toBe('hidden');
    expect(replayRefusal({ status: false, responseCode: '-11', message: 'Rule refused' })).toEqual({
      kind: 'refused',
      text: 'Rule refused',
    });
    expect(replayRefusal(null).kind).toBe('unavailable');
    // A network failure (status 0) is an error, not "not available".
    expect(replayRefusal({ status: 0, error: null }).kind).toBe('error');
  });

  it('reads an engine without the route as not available yet', () => {
    expect(replayRefusal({ status: 404, error: null })).toEqual({
      kind: 'unavailable',
      text: 'Exit replays aren’t available on this engine yet.',
    });
    expect(replayRefusal('<!doctype html>').kind).toBe('unavailable');
    expect(replayRefusal({ data: [] }).kind).toBe('unavailable');
    // A 404 that carries the engine's envelope is the engine speaking: -14 = hidden.
    expect(replayRefusal({ status: 404, error: { responseCode: '-14' } }).kind).toBe('hidden');
  });

  it('labels the control as the baseline and both replays as hypothetical', () => {
    const cols = outcomeColumns({ original: null, control: null, proposed: null });
    expect(cols.map((c) => [c.id, c.hypothetical])).toEqual([
      ['original', false],
      ['control', true],
      ['proposed', true],
    ]);
    expect(cols[1].note).toContain('baseline');
    expect(signed(1.5)).toBe('+1.50');
    expect(signed(-2)).toBe('−2.00');
    expect(signed(null)).toBe('—');
  });
});
