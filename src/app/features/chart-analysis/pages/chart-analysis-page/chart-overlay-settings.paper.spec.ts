import { describe, expect, it } from 'vitest';
import { ChartOverlaySettings, parsePaperStrategyIds } from './chart-overlay-settings';

describe('paper-trade strategy filter (2026-12-03)', () => {
  it('reads what the operator types: ids, # signs, commas or spaces, each once', () => {
    expect(parsePaperStrategyIds('1232')).toEqual([1232]);
    expect(parsePaperStrategyIds('#1232, 1171 1232;x -4 0 1.5')).toEqual([1232, 1171]);
    expect(parsePaperStrategyIds('')).toEqual([]);
    expect(parsePaperStrategyIds([1232, '1171', null])).toEqual([1232, 1171]);
  });

  it('is saved with the layout and restored; a layout without it shows every strategy', () => {
    const a = new ChartOverlaySettings();
    a.paperStrategyIds.set([1232]);
    const saved = a.snapshot();
    expect(saved.paperStrategies).toEqual([1232]);

    const b = new ChartOverlaySettings();
    b.restore(saved, undefined);
    expect(b.paperStrategyIds()).toEqual([1232]);
    b.restore({}, undefined);
    expect(b.paperStrategyIds()).toEqual([]);
  });

  it('isolates one id and restores the previous selection and scope in one action each', () => {
    const settings = new ChartOverlaySettings();
    const filter = { ids: [1208, 9999], scope: { paper: true, account: false, script: false } };
    settings.setStrategyFilter(filter);
    settings.isolateStrategy(1301);
    expect(settings.strategyMode()).toBe('selected');
    expect(settings.strategyFilter()).toEqual({ ...filter, ids: [1301] });
    expect(settings.snapshot().paperStrategies).toEqual([1301]);
    settings.isolateStrategy(1301);
    settings.restoreStrategyFilter();
    expect(settings.strategyFilter()).toEqual(filter);
    expect(settings.previousStrategyFilter()).toBeNull();
    settings.isolateStrategy(9999);
    settings.restore({}, undefined);
    settings.restoreStrategyFilter();
    expect(settings.strategyMode()).toBe('all');
    expect(settings.strategyFilter()).toEqual({ ids: [] });
    expect(settings.snapshot()).not.toHaveProperty('paperStrategies');
  });
});
