import { describe, expect, it } from 'vitest';
import { densityFor, type DensityReading } from './density';
import { MARK_SOURCES } from './mark-model';

describe('per-source density', () => {
  it('chooses the initial levels at 6 and 14, then uses different up and down thresholds', () => {
    const read = (px: number) => densityFor('closed', 'auto', px).level;
    expect([3, 5.99, 6, 13.99, 14, 20].map(read)).toEqual([
      'markers',
      'markers',
      'compact',
      'compact',
      'full',
      'full',
    ]);
    let previous: DensityReading | undefined;
    const levels = [3, 6, 6.91, 14, 16.11, 20, 12, 11.89, 5.1, 5.09, 3].map((px) => {
      previous = densityFor('closed', 'auto', px, previous);
      return previous.level;
    });
    expect(levels).toEqual([
      'markers',
      'markers',
      'compact',
      'compact',
      'full',
      'full',
      'full',
      'compact',
      'compact',
      'markers',
      'markers',
    ]);
  });

  it('never flips in 100 oscillations of ±5% around either boundary from either side', () => {
    for (const threshold of [6, 14]) {
      for (const initial of [0.8, 1.2]) {
        let state = densityFor('timeline', 'auto', threshold * initial);
        const level = state.level;
        for (let i = 0; i < 200; i++) {
          state = densityFor('timeline', 'auto', threshold * (i % 2 ? 1.05 : 0.95), state);
          expect(state.level).toBe(level);
        }
      }
    }
  });

  it('reduces exactly once over 30%, holding until there is room to rise two levels', () => {
    const start = densityFor('paper', 'auto', 9);
    expect(densityFor('paper', 'auto', 9, start, 0.3)).toEqual(start);
    const reduced = densityFor('paper', 'auto', 9, start, 0.35);
    expect(reduced.level).toBe('markers');
    expect(densityFor('paper', 'auto', 10, reduced, 0)).toEqual(reduced);
    const full = densityFor('paper', 'auto', 20, reduced);
    expect(full.level).toBe('full');
    const compact = densityFor('paper', 'auto', 20, full, 0.35);
    expect(compact.level).toBe('compact');
    expect(densityFor('paper', 'auto', 20, compact, 0.35)).toEqual(compact);
  });

  it('defaults and manual choices never hide account or external exposure', () => {
    for (const source of MARK_SOURCES) {
      const active = source === 'account' || source === 'external';
      expect(densityFor(source, undefined, 3).level).toBe(active ? 'full' : 'markers');
      for (const choice of ['off', 'markers', 'compact', 'full'] as const) {
        expect(densityFor(source, choice, 4).level).toBe(
          active && choice === 'off' ? 'markers' : choice,
        );
      }
    }
  });
});
