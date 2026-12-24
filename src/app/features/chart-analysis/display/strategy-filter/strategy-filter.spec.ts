import { describe, expect, it } from 'vitest';
import { DENSE_PAPER } from '../../overlays/__fixtures__/eurusd-h1-dense';
import {
  includesMark,
  searchCandidates,
  strategyCandidates,
  strategyChip,
} from './strategy-filter';

describe('strategy isolation', () => {
  const paper = { open: false, sourceClass: 'paper' as const, strategyId: 1208 };
  const choices = strategyCandidates('EURUSD', DENSE_PAPER, null);
  const filter = { ids: [1208] };

  it('counts only trades of this symbol, merges the catalogue and searches by id and case-insensitive name', () => {
    const items = strategyCandidates(
      'eurusd',
      [
        ...DENSE_PAPER,
        { ...DENSE_PAPER[0], symbol: 'GBPUSD' },
        { ...DENSE_PAPER[0], isSynthetic: true },
      ],
      null,
      [
        { id: 10, name: 'Other' },
        { id: 1208, name: 'Morning Breakout' },
      ],
    );
    expect(items).toHaveLength(7);
    expect(items[0]).toEqual({ id: 1208, name: 'Morning Breakout', paperTrades: 10 });
    expect(items[6].id).toBe(10);
    expect(searchCandidates(items, 'BREAKout')).toEqual([items[0]]);
    expect(searchCandidates(items, '#1208')).toEqual([items[0]]);
  });

  it('unknown, inaccessible and missing strategy ids never expand the requested set', () => {
    const unknown = { ids: [9999] };
    expect(
      DENSE_PAPER.filter((t) => includesMark(unknown, { ...paper, strategyId: t.strategyId })),
    ).toEqual([]);
    expect(includesMark(filter, paper, new Set([1208]))).toBe(false);
    expect(includesMark(filter, { ...paper, strategyId: undefined })).toBe(false);
    expect(includesMark({ ids: [1208, 9999] }, paper)).toBe(true);
    expect(strategyChip(unknown, choices, 0)).toContain('#9999 · not found or hidden');
    expect(unknown.ids).toEqual([9999]);
  });

  it('honours the scope and keeps exposure independent even with account fills selected', () => {
    const other = { ids: [9999] };
    expect(includesMark({ ...other, scope: { paper: false } }, paper)).toBe(true);
    for (const sourceClass of ['backtest', 'script'] as const)
      expect(includesMark(other, { ...paper, sourceClass })).toBe(false);
    const broker = { ...paper, sourceClass: 'broker' as const };
    expect(includesMark(other, broker)).toBe(true);
    const account = { ...other, scope: { account: true } };
    expect(includesMark(account, broker)).toBe(false);
    expect(includesMark(account, { ...broker, open: true })).toBe(true);
    expect(includesMark(account, { ...broker, sourceClass: 'external' })).toBe(true);
    expect(includesMark({ ids: [] }, paper)).toBe(true);
  });

  it('names scope, selection and the absolute paper cap, including when showing all', () => {
    const text = strategyChip(filter, choices, 300);
    for (const word of [
      '#1208',
      'paper fills',
      'backtest fills',
      'script session fills',
      'account fills not filtered',
      'capped at newest 300 paper trades',
    ])
      expect(text).toContain(word);
    expect(strategyChip({ ids: [] }, choices, 300)).toContain('capped');
    expect(strategyChip({ ...filter, scope: { paper: false } }, choices, 299)).not.toMatch(
      /paper|capped/,
    );
  });
});
