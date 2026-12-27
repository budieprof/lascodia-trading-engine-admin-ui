import { describe, expect, it } from 'vitest';
import {
  DENSE_EXTERNAL,
  DENSE_NOW,
  DENSE_ORDER,
  DENSE_POSITION,
  DENSE_SYMBOL,
} from '../../overlays/__fixtures__/eurusd-h1-dense';
import { exposureSummary, type ExposureInputs } from './exposure-model';
import { externalLines } from '../../overlays/trade-layer';
import { externalInspectorRow } from '../inspector/inspector-model';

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

  it.each([
    { asOfMs: DENSE_NOW - 61_000, isStale: false },
    { asOfMs: DENSE_NOW, isStale: true },
    { asOfMs: 0, isStale: false },
    { asOfMs: DENSE_NOW + 1000, isStale: false },
  ])('never reports an empty stale or undated snapshot as flat (%j)', (stamp) => {
    const externalExposure = { ...stamp, grossLots: 0, positions: [] };
    const result = summary({ accounts: { kind: 'ready', rows: [{ id: 71, externalExposure }] } });
    expect(result.stale).toBe(true);
    expect(result.external).toBeUndefined();
    expect(result.elsewhere).toBeUndefined();
    expect([...result.messages, ...result.compact].join(' ')).not.toMatch(/EXT 0|0 external/);
    expect(result.warnings.join(' ')).toContain('stale');
    const fresh = summary({
      accounts: {
        kind: 'ready',
        rows: [
          { id: 71, externalExposure: { ...externalExposure, asOfMs: DENSE_NOW, isStale: false } },
        ],
      },
    });
    expect(fresh).toMatchObject({ external: 0, elsewhere: 0, stale: false });
    expect(fresh.messages).toContain('EXT 0 on EURUSD');
    expect(fresh.compact).toContain('EXT 0');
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

  it('counts each external account and ticket once across the strip, entry lines and details', () => {
    const [here, away] = DENSE_EXTERNAL.positions;
    const positions = [here, { ...here, ticket: '9002' }, away, { ...away, ticket: '9003' }];
    const rows = [71, 72].map((id) => ({ id, externalExposure: { ...DENSE_EXTERNAL, positions } }));
    const original = JSON.stringify(rows);
    const result = summary({
      accountIds: [71, 72],
      accounts: { kind: 'ready', rows },
      showPositions: false,
    });
    expect(result).toMatchObject({
      external: 2,
      elsewhere: 2,
      duplicateTickets: 4,
      hiddenPositions: 3,
    });
    expect(result.messages).toContain('EXT 2 on EURUSD · 0.3 lots short');
    expect(result.compact).toContain('EXT 2');
    const lines = externalLines(result.externalEntries, DENSE_SYMBOL, () => true);
    expect(lines.map((l) => l.overlayId)).toEqual(['external:71:9002', 'external:72:9002']);
    for (const line of lines) {
      expect(line.price).toBe(here.entryPrice);
      const row = externalInspectorRow(line.external!, {
        zone: 'UTC',
        nowMs: DENSE_NOW,
        strategiesReadable: false,
      });
      expect(row?.id).toBe(line.overlayId);
      expect(row?.summary).toContain('0.15 lots');
    }
    expect(JSON.stringify(rows)).toBe(original);
  });

  it('keeps distinct long ticket strings and flags conflicting repeats without inventing a fill', () => {
    const [here] = DENSE_EXTERNAL.positions;
    const a = { ...here, ticket: '9007199254740992' };
    const b = { ...here, ticket: '9007199254740993' };
    const positions = [a, b, { ...a, volume: 1, entryPrice: 1.2 }];
    const result = summary({
      accounts: {
        kind: 'ready',
        rows: [{ id: 71, externalExposure: { ...DENSE_EXTERNAL, positions } }],
      },
    });
    expect(result.externalEntries.map((e) => e.position)).toEqual([a, b]);
    expect(result.duplicateTickets).toBe(1);
    expect(result.warnings.join(' ')).toContain('conflicting');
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
