import { describe, expect, it } from 'vitest';
import { cloneDefaultName } from './clone-strategy-dialog.component';

describe('cloneDefaultName', () => {
  it('drops the engine-reserved Auto- prefix (any case, leading spaces)', () => {
    expect(cloneDefaultName('Auto-CompositeML-EURUSD-H1')).toBe('CompositeML-EURUSD-H1 (copy)');
    expect(cloneDefaultName('  auto-Breakout')).toBe('Breakout (copy)');
  });
  it('keeps ordinary names and falls back to Strategy', () => {
    expect(cloneDefaultName('EURUSD momentum')).toBe('EURUSD momentum (copy)');
    expect(cloneDefaultName(null)).toBe('Strategy (copy)');
    expect(cloneDefaultName('Auto-')).toBe('Strategy (copy)');
  });
});
