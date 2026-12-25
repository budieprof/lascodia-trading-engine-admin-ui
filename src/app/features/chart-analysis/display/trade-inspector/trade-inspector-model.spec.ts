import { describe, expect, it } from 'vitest';

import type { PaperChartTradeDto } from '@core/services/paper-trading.service';

import {
  ACCOUNT_SUBJECT,
  CLOSED_POSITION,
  DOSSIER,
  POSITION,
  fullEvidence,
} from './trade-inspector.fixtures';
import { admissionAt, tradeFacts, tradeSections } from './trade-inspector-model';
import {
  ok,
  unavailable,
  type InspectorSection,
  type TradeInspectorSubject,
} from './trade-inspector.types';

const fields = (sections: InspectorSection[], id: string) =>
  Object.fromEntries(sections.find((s) => s.id === id)!.fields.map((f) => [f.label, f]));
const value = (sections: InspectorSection[], id: string, label: string) =>
  fields(sections, id)[label]?.value;

describe('full trade inspector · the trade (C16)', () => {
  it('names the source, the symbol, the strategy and every recorded id', () => {
    const s = tradeSections(ACCOUNT_SUBJECT, fullEvidence());
    const src = fields(s, 'source');
    expect(src['Source'].value).toBe('Account #17 · broker position');
    expect(src['Symbol'].value).toBe('EURUSD');
    expect(src['Strategy'].value).toBe('#77 · EMA pullback');
    expect(src['Position'].value).toBe('501');
    expect(src['Broker position'].value).toBe('BP-88');
    expect(src['Order'].value).toBe('9001');
    expect(src['Broker order'].value).toBe('BO-1');
    expect(src['Fills (2)'].value).toBe('D1, D2');
    expect(src['Signal'].value).toBe('4401');
  });

  it('shows the admission known at the decision, never a later one', () => {
    const rev = fields(tradeSections(ACCOUNT_SUBJECT, fullEvidence()), 'source')[
      'Revision at entry'
    ];
    expect(rev.value).toBe('admission v2 · config bbbbbbbbbbbb');
    expect(rev.note).toContain('the engine records no strategy revision on the trade');
    expect(admissionAt(DOSSIER.admissions, Date.parse('2026-10-08T10:00:00Z'))!.version).toBe(2);
    expect(admissionAt(DOSSIER.admissions, Date.parse('2026-08-01T00:00:00Z'))).toBeNull();
    const hidden = tradeSections(
      ACCOUNT_SUBJECT,
      fullEvidence({
        dossier: unavailable('hidden', 'Strategy dossier: hidden from you or does not exist'),
      }),
    );
    expect(fields(hidden, 'source')['Revision at entry']).toMatchObject({ missing: true });
    expect(value(hidden, 'source', 'Revision at entry')).toContain('hidden from you');
  });

  it('lists side, quantity, entry, initial and last stop, target, exit and its reason', () => {
    const t = fields(tradeSections(ACCOUNT_SUBJECT, fullEvidence()), 'trade');
    expect(t['Side'].value).toBe('Buy · long');
    expect(t['Quantity'].value).toBe('0.5 lots');
    expect(t['Entry'].value).toBe('1.10020 · 2026-10-08 10:00:03 UTC');
    expect(t['Initial stop'].value).toBe('1.09820');
    expect(t['Last stop'].value).toBe('1.10000');
    expect(t['Target'].value).toBe('1.10620');
    expect(t['Exit'].value).toBe('1.10320 · 2026-10-08 14:00:00 UTC');
    expect(t['Exit reason'].value).toBe('Take profit');
  });

  it('gives the outcome in price units, pips, account currency and initial-risk multiples, all realised', () => {
    const o = fields(tradeSections(ACCOUNT_SUBJECT, fullEvidence()), 'outcome');
    expect(o['Price units']).toMatchObject({ value: '+0.00300', kind: 'realised', tone: 'pos' });
    expect(o['Pips']).toMatchObject({ value: '+30.0', kind: 'realised' });
    expect(o['Account currency']).toMatchObject({ value: '+150.00 USD', kind: 'realised' });
    expect(o['Initial-risk multiple']).toMatchObject({ value: '+1.50R', kind: 'realised' });
  });

  it('says "risk multiple unavailable" without a recorded initial stop — never the current stop', () => {
    const noInitial = { ...CLOSED_POSITION, initialStopLoss: null };
    const o = fields(
      tradeSections(ACCOUNT_SUBJECT, fullEvidence({ position: ok(noInitial) })),
      'outcome',
    );
    expect(o['Initial-risk multiple'].missing).toBe(true);
    expect(o['Initial-risk multiple'].value).toMatch(/^risk multiple unavailable: /);
  });

  it('reads an unreconciled P&L as unknown, never 0', () => {
    const p = { ...CLOSED_POSITION, realizedPnL: 0, pnlUnreconciledAt: '2026-10-09T00:00:00Z' };
    const o = fields(tradeSections(ACCOUNT_SUBJECT, fullEvidence({ position: ok(p) })), 'outcome');
    expect(o['Account currency'].missing).toBe(true);
    expect(o['Account currency'].value).toContain('not reconciled');
    expect(o['Account currency'].value).not.toContain('0.00');
  });

  it('keeps an open position’s outcome unrealised, at the last engine price', () => {
    const open = {
      ...POSITION,
      status: 'Open' as const,
      closedAt: null,
      openLots: 0.5,
      currentPrice: 1.1012,
      unrealizedPnL: 50,
    };
    const s = tradeSections(ACCOUNT_SUBJECT, fullEvidence({ position: ok(open) }));
    const o = fields(s, 'outcome');
    expect(o['Price units']).toMatchObject({
      value: '+0.00100',
      kind: 'unrealised',
      note: 'at 1.10120',
    });
    expect(o['Account currency']).toMatchObject({ value: '+50.00 USD', kind: 'unrealised' });
    expect(o['Initial-risk multiple']).toMatchObject({ value: '+0.50R', kind: 'unrealised' });
    expect(value(s, 'trade', 'Exit')).toBe('still open');
    expect(value(s, 'trade', 'Current stop')).toBe('1.10000');
  });

  it('marks paper results estimated and leaves their risk multiple unavailable', () => {
    const paper: PaperChartTradeDto = {
      id: 88,
      strategyId: 77,
      strategyName: 'EMA pullback',
      symbol: 'EURUSD',
      direction: 'Sell',
      status: 'Closed',
      lotSize: 0.1,
      entryPrice: 1.2,
      entryAt: '2026-10-08T10:00:00Z',
      stopLoss: 1.202,
      takeProfit: 1.196,
      closedAt: '2026-10-08T12:00:00Z',
      exitPrice: 1.198,
      exitReason: 'TakeProfit',
      netPnl: 18.5,
      pipSize: 0.0001,
      isSynthetic: false,
    };
    const subject: TradeInspectorSubject = {
      source: 'paper',
      symbol: 'EURUSD',
      paper,
      paperExecutionId: 88,
      accountCurrency: 'USD',
      pipSize: 0.0001,
    };
    const s = tradeSections(subject, fullEvidence());
    expect(value(s, 'source', 'Source')).toBe('Paper execution · simulated fills (no broker)');
    expect(value(s, 'source', 'Paper execution')).toBe('88');
    const o = fields(s, 'outcome');
    expect(o['Price units']).toMatchObject({ value: '+0.00200', kind: 'estimated' });
    expect(o['Account currency']).toMatchObject({
      value: '+18.50 USD',
      kind: 'estimated',
      note: 'simulated paper fills, net of simulated costs',
    });
    expect(o['Initial-risk multiple'].value).toMatch(/^risk multiple unavailable/);
  });

  it('uses the Strategy Tester’s own R and calls its outcome estimated', () => {
    const subject: TradeInspectorSubject = {
      source: 'simulation',
      symbol: 'EURUSD',
      tester: {
        source: 'simulation',
        number: 4,
        side: 'short',
        isOpen: false,
        qty: 1000,
        entry: { timeMs: Date.parse('2026-10-08T10:00:00Z'), price: 1.2 },
        exit: { timeMs: Date.parse('2026-10-08T11:00:00Z'), price: 1.199 },
        entrySignal: 'Short',
        exitSignal: 'Exit',
        exitLeg: 'take profit',
        profit: 1,
        currency: 'USD',
        initialStop: 1.201,
        rMultiple: 0.98,
        commission: null,
        barsHeld: 1,
        entryBarIndex: 3,
        exitBarIndex: 4,
      },
    };
    const s = tradeSections(subject, fullEvidence());
    expect(value(s, 'source', 'Source')).toContain('Simulation');
    expect(value(s, 'source', 'Revision at entry')).toBe('the script as run on this chart');
    const o = fields(s, 'outcome');
    expect(o['Initial-risk multiple']).toMatchObject({
      value: '+0.98R',
      kind: 'estimated',
      note: 'as the engine computed it',
    });
    expect(o['Account currency']).toMatchObject({ value: '+1.00 USD', kind: 'estimated' });
    expect(value(s, 'trade', 'Exit reason')).toBe('Exit · take profit');
  });

  it('says why pips are unknown instead of showing none', () => {
    const o = fields(
      tradeSections({ ...ACCOUNT_SUBJECT, pipSize: null }, fullEvidence()),
      'outcome',
    );
    expect(o['Pips']).toMatchObject({ value: 'unknown: pip size not known', missing: true });
  });

  it('shows nothing at or after the replay head', () => {
    const cut = Date.parse('2026-10-08T12:00:00Z');
    const s = tradeSections({ ...ACCOUNT_SUBJECT, cutMs: cut }, fullEvidence());
    expect(value(s, 'trade', 'Exit')).toBe('after the replay head');
    expect(value(s, 'trade', 'Exit reason')).toBe('after the replay head');
    expect(fields(s, 'outcome')['Outcome'].value).toBe('after the replay head');
    expect(JSON.stringify(s)).not.toContain('150.00');
    const before = tradeSections(
      { ...ACCOUNT_SUBJECT, cutMs: Date.parse('2026-10-08T09:00:00Z') },
      fullEvidence(),
    );
    expect(before).toHaveLength(1);
    expect(before[0].notice).toContain('after the replay head');
  });

  it('words a position that could not be read', () => {
    const f = tradeFacts(
      ACCOUNT_SUBJECT,
      fullEvidence({ position: unavailable('not-entitled', 'Needs orders.read') }),
    );
    expect(f.moneyUnknown).toBe('the position was not read');
    expect(f.initialStopUnknown).toBe('the position was not read');
  });
});
