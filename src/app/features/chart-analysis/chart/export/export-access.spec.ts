import { describe, expect, it } from 'vitest';
import { LIVE_CUT, cutAt } from '../../replay/cut/information-cut';
import { exportSource, exportAccessKey, type ExportAccess } from './export-access';

const access: ExportAccess = {
  reader: '[1,"u7"]',
  loadedBy: '[1,"u7"]',
  accounts: '71',
  signedIn: true,
  marketData: true,
  permissions: ['orders.read', 'marketdata.read'],
  loading: false,
  refused: false,
  seriesMatches: true,
  replay: false,
  cut: LIVE_CUT,
};

describe('C39 · chart export access', () => {
  it.each([
    { reader: '' },
    { reader: '[2,"u7"]' },
    { reader: '[1,"u8"]' },
    { loadedBy: '' },
    { signedIn: false },
    { marketData: false },
    { loading: true },
    { refused: true },
    { seriesMatches: false },
    { replay: true },
    { cut: cutAt(42, 'tick') },
    { replay: true, cut: cutAt(Number.MIN_SAFE_INTEGER, 'bar') },
  ])('refuses the frame before capture for %j', (changed) => {
    expect(exportAccessKey({ ...access, ...changed })).toBeNull();
  });

  it('distinguishes account, permission, organisation, user and replay changes without reacting to permission order', () => {
    const keys = [
      access,
      { ...access, accounts: '72' },
      { ...access, permissions: ['marketdata.read'] },
      { ...access, reader: '[2,"u7"]', loadedBy: '[2,"u7"]' },
      { ...access, reader: '[1,"u8"]', loadedBy: '[1,"u8"]' },
      { ...access, replay: true, cut: cutAt(10, 'bar') },
      { ...access, replay: true, cut: cutAt(11, 'bar') },
      { ...access, replay: true, cut: cutAt(11, 'tick') },
    ].map(exportAccessKey);
    expect(keys.every(Boolean)).toBe(true);
    expect(new Set(keys).size).toBe(keys.length);
    expect(exportAccessKey({ ...access, permissions: [...access.permissions].reverse() })).toBe(
      keys[0],
    );
  });

  it('names unknown, mixed and recorded sources without referring to current ticks in replay', () => {
    const source = { id: 'venue', label: 'Market feed', kind: 'venue' };
    expect(exportSource(LIVE_CUT, undefined, null, null)).toBe('Candle source unknown');
    expect(exportSource(LIVE_CUT, source, 'venue', 'tape')).toBe('Market feed');
    expect(exportSource(LIVE_CUT, source, 'fallback', 'tape')).toBe('Market feed · Live fallback');
    expect(exportSource(cutAt(10, 'bar'), source, 'fallback', 'tape')).toBe('Market feed');
    expect(exportSource(cutAt(10, 'tick'), source, 'fallback', 'tape')).toBe(
      'Market feed · Recording tape',
    );
  });
});
