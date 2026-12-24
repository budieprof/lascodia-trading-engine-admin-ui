import { describe, expect, it } from 'vitest';
import {
  DENSE_EXTERNAL,
  DENSE_NOW,
  DENSE_ORDER,
  DENSE_POSITION,
  DENSE_SYMBOL,
} from '../../overlays/__fixtures__/eurusd-h1-dense';
import { exposureSummary, type ExposureInputs } from './exposure-model';

const account = { id: 71, externalExposure: DENSE_EXTERNAL };
const base: ExposureInputs = {
  symbol: DENSE_SYMBOL,
  accountIds: [71],
  nowMs: DENSE_NOW,
  accounts: { kind: 'ready', rows: [account] },
  positions: { kind: 'ready', rows: [DENSE_POSITION] },
  orders: { kind: 'ready', rows: [DENSE_ORDER] },
  tradesVisible: true,
  showPositions: true,
  showOrders: true,
};
const summary = (input: Partial<ExposureInputs>) => exposureSummary({ ...base, ...input });

describe('exposure summary', () => {
  it('counts 100% of external tickets including other symbols and reports lots by side', () => {
    const result = summary({});
    expect(result).toMatchObject({
      positions: 1,
      pending: 1,
      external: 1,
      elsewhere: 1,
      noStop: 0,
      stale: false,
      hiddenPositions: 0,
      hiddenOrders: 0,
      duplicateTickets: 0,
      warnings: [],
    });
    expect(result.externalEntries[0].position).toBe(DENSE_EXTERNAL.positions[0]);
    expect(result.messages).toContain('EXT 1 on EURUSD · 0.15 lots short');
    expect(result.messages).toContain('ACCT 1 position · 0.3 lots long');
    expect(result.messages).toContain('External snapshot 5 s old');
    expect(result.messages).toContain('External protection not reported');
    expect(result.messages).toContain('1 external on other symbols');
  });

  it('marks snapshots stale after 60 s or on the server flag, without dropping entries', () => {
    expect(summary({ nowMs: DENSE_NOW + 55_000 }).stale).toBe(false);
    const old = summary({ nowMs: DENSE_NOW + 69_000 });
    expect(old.warnings).toContain('External snapshot 74 s old · stale');
    expect(old.externalEntries[0].stale).toBe(true);
    const flagged = summary({
      accounts: {
        kind: 'ready',
        rows: [{ id: 71, externalExposure: { ...DENSE_EXTERNAL, isStale: true } }],
      },
    });
    expect(flagged.warnings).toContain('External snapshot 5 s old · stale');
    expect(flagged.external).toBe(1);
  });

  it('retains partial rows and never calls a missing, refused or failed source empty', () => {
    for (const accounts of [
      { kind: 'ready', rows: [{ id: 71, externalExposure: null }] },
      { kind: 'ready', rows: [] },
      { kind: 'unavailable', reason: 'timeout' },
      { kind: 'hidden' },
      { kind: 'loading' },
    ] as const) {
      const result = summary({ accounts });
      expect(result.external).toBeUndefined();
      expect(result.elsewhere).toBeUndefined();
      expect(result.warnings.join(' ')).toMatch(/External exposure (unavailable|hidden|loading)/);
      expect(result.messages.join(' ')).not.toMatch(/EXT 0|no exposure/);
    }
    expect(summary({ accounts: { kind: 'hidden' } }).warnings).toContain(
      'External exposure hidden · needs accounts.read',
    );
    const partial = summary({ accountIds: [71, 72] });
    expect(partial.warnings.join(' ')).toContain('#72');
    expect(partial.external).toBe(1);
    const failed = summary({
      accounts: { kind: 'unavailable', reason: 'timeout', previous: [account] },
    });
    expect(failed.warnings).toContain('External exposure unavailable · timeout · last known');
    expect(failed.external).toBe(1);
  });

  it('counts hidden positions and orders without changing exposure or inventing an external stop', () => {
    const result = summary({
      positions: { kind: 'ready', rows: [{ ...DENSE_POSITION, stopLoss: null }] },
      tradesVisible: false,
    });
    expect(result).toMatchObject({
      positions: 1,
      pending: 1,
      external: 1,
      hiddenPositions: 2,
      hiddenOrders: 1,
      noStop: 1,
    });
    expect(result.warnings).toContain('2 positions hidden on chart');
    expect(result.warnings).toContain('1 NO STOP');
    expect(summary({ showPositions: false })).toMatchObject({
      hiddenPositions: 2,
      hiddenOrders: 0,
    });
    expect(summary({ showOrders: false })).toMatchObject({ hiddenPositions: 0, hiddenOrders: 1 });
  });

  it('de-duplicates only a matching managed broker ticket on its own account', () => {
    const result = summary({
      accountIds: [71, 72],
      accounts: { kind: 'ready', rows: [account, { ...account, id: 72 }, { ...account, id: 73 }] },
      positions: {
        kind: 'ready',
        rows: [
          { ...DENSE_POSITION, brokerPositionId: '9002' },
          { ...DENSE_POSITION, brokerPositionId: '9002', tradingAccountId: 72, isPaper: true },
        ],
      },
    });
    expect(result).toMatchObject({ external: 1, elsewhere: 2, duplicateTickets: 1 });
    expect(result.externalEntries[0].accountId).toBe(72);
  });

  it('never falls back to all accounts, including when no scope is available', () => {
    expect(summary({ accountIds: [] })).toMatchObject({
      positions: undefined,
      pending: undefined,
      external: undefined,
      externalEntries: [],
    });
    const other = summary({ symbol: 'GBPUSD' });
    expect(other).toMatchObject({ positions: 0, pending: 0, external: 1, elsewhere: 1 });
    expect(other.externalEntries[0].position.ticket).toBe(9003);
    const unavailable = summary({
      positions: { kind: 'hidden' },
      orders: { kind: 'unavailable', reason: 'offline' },
    });
    expect(unavailable.positions).toBeUndefined();
    expect(unavailable.pending).toBeUndefined();
    expect(unavailable.noStop).toBeUndefined();
    expect(unavailable.warnings.join(' ')).toContain('needs orders.read');
  });
});
