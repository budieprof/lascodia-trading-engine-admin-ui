import { describe, expect, it } from 'vitest';
import type { UndoEntry } from '../undo-history';
import { buildUndoList, entryLabel, jumpPlan, sentenceCase } from './undo-list';

const chart = (label: string) => ({ kind: 'chart', label }) as unknown as UndoEntry;
const drawing = (symbol: string): UndoEntry => ({ kind: 'drawing', symbol });

describe('undo list (C13)', () => {
  it('names each step in words', () => {
    expect(sentenceCase('add RSI')).toBe('Add RSI');
    expect(sentenceCase('')).toBe('');
    expect(entryLabel(chart('remove Trend'))).toBe('Remove Trend');
    expect(entryLabel(drawing('EURUSD'))).toBe('Drawing on EURUSD');
  });

  it('row 0 is the start; the last done row is current; undone rows follow', () => {
    const v = buildUndoList({
      done: [chart('add RSI'), drawing('EURUSD')],
      undone: [chart('chart settings')],
      waiting: 2,
    });
    expect(v.current).toBe(2);
    expect(v.waiting).toBe(2);
    expect(v.rows.map((r) => [r.position, r.label, r.state, r.kind])).toEqual([
      [0, 'Start of history', 'done', 'start'],
      [1, 'Add RSI', 'done', 'chart'],
      [2, 'Drawing on EURUSD', 'current', 'drawing'],
      [3, 'Chart settings', 'undone', 'chart'],
    ]);
  });

  it('with nothing done, the start row is current', () => {
    const v = buildUndoList({ done: [], undone: [chart('a')], waiting: 0 }, 'Start');
    expect(v.rows[0]).toMatchObject({ label: 'Start', state: 'current' });
    expect(v.rows[1]).toMatchObject({ position: 1, state: 'undone' });
  });

  it('a jump is Undo or Redo as many times as the row is away', () => {
    expect(jumpPlan(3, 1, 5)).toEqual({ op: 'undo', times: 2 });
    expect(jumpPlan(1, 4, 5)).toEqual({ op: 'redo', times: 3 });
    expect(jumpPlan(2, 2, 5)).toBeNull();
    expect(jumpPlan(2, 5, 5)).toBeNull();
    expect(jumpPlan(2, -1, 5)).toBeNull();
    expect(jumpPlan(2, 1.5, 5)).toBeNull();
  });
});
