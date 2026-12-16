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
});
