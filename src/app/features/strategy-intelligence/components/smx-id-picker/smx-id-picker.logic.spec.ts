import { describe, expect, it } from 'vitest';

import { PICKER_KINDS, pickerFilter, pickerOptionOf, positivePickerId } from './smx-id-picker.logic';

describe('smx-id-picker logic', () => {
  it('a positive whole id, with or without #; anything else is not an id', () => {
    expect(positivePickerId('42')).toBe(42);
    expect(positivePickerId(' #42 ')).toBe(42);
    expect(positivePickerId(42)).toBe(42);
    for (const v of ['', '0', '-1', '4.2', '042', 'EUR', '#', null, undefined, 0, 1.5])
      expect(positivePickerId(v)).toBeNull();
  });

  it('each kind names the list read’s own permission', () => {
    expect(PICKER_KINDS.strategy.permission).toBe('strategies');
    expect(PICKER_KINDS.backtest.permission).toBe('strategies');
    expect(PICKER_KINDS.portfolioBacktest.permission).toBe('strategies');
    expect(PICKER_KINDS.account.permission).toBe('accounts');
  });

  it('options come from the row only: unknown fields are left out, a missing name says so', () => {
    const s = pickerOptionOf('strategy', { id: 42, name: 'EURUSD breakout', symbol: 'EURUSD', timeframe: 'H1', lifecycleStage: 'Live', status: 'Active' });
    expect(s).toMatchObject({ id: 42, name: 'EURUSD breakout', detail: 'EURUSD H1 · Live · Active' });
    expect(pickerOptionOf('strategy', { id: 5 }).name).toBe('Strategy #5 (no name)');
    expect(pickerOptionOf('strategy', { id: 5 }).detail).toBeNull();
    const b = pickerOptionOf('backtest', { id: 880, strategyId: 42, symbol: 'EURUSD', timeframe: 'H1', fromDate: '2026-01-01T00:00:00Z', toDate: '2026-06-30T00:00:00Z', status: 'Completed', evidenceInvalidatedReason: 'rate 1' });
    expect(b.name).toBe('Backtest run #880 of strategy #42');
    expect(b.detail).toBe('EURUSD H1 · 2026-01-01 – 2026-06-30 (UTC) · Completed · excluded from evidence');
    const p = pickerOptionOf('portfolioBacktest', { id: 12, name: 'Majors', memberCount: 4, status: 'Completed' });
    expect(p.detail).toBe('4 members · Completed');
    const a = pickerOptionOf('account', { id: 7, accountName: 'Exness Real9', accountId: '5551', brokerName: 'Exness', accountType: 'Real', currency: 'USD' });
    expect(a.detail).toBe('login 5551 · Exness · Real · USD');
  });

  it('the filter matches every typed word against id, name and details (case-insensitive)', () => {
    const opts = [
      pickerOptionOf('account', { id: 7, accountName: 'Exness Real9', accountType: 'Real' }),
      pickerOptionOf('account', { id: 9, accountName: 'Exness Trial9', accountType: 'Demo' }),
    ];
    expect(pickerFilter(opts, '').map((o) => o.id)).toEqual([7, 9]);
    expect(pickerFilter(opts, 'exness demo').map((o) => o.id)).toEqual([9]);
    expect(pickerFilter(opts, '#7').map((o) => o.id)).toEqual([7]);
    expect(pickerFilter(opts, 'nothing')).toEqual([]);
  });
});
