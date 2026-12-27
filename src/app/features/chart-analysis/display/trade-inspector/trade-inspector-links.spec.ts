import { describe, expect, it } from 'vitest';

import type { AccessSubject } from '@core/auth/route-access';

import { inspectorLinks } from './trade-inspector-links';
import { ACCOUNT_SUBJECT, fullEvidence } from './trade-inspector.fixtures';
import { emptyEvidence, unavailable } from './trade-inspector.types';
import { DENSE_PAPER } from '../../overlays/__fixtures__/eurusd-h1-dense';

const who = (...keys: string[]): AccessSubject => ({
  hasPermission: (k) => keys.includes(k),
  bff: false,
  platformStaff: false,
});
const ALL = who('orders.read', 'signals.read', 'access.trader', 'smx.read', 'ml.read');

describe('trade inspector links (C17)', () => {
  it('links every explaining page by a recorded id, the dossier as of the decision', () => {
    const links = inspectorLinks(ACCOUNT_SUBJECT, fullEvidence(), ALL);
    expect(links.map((l) => [l.id, l.url])).toEqual([
      ['dossier', '/strategy-intelligence/dossier/strategies/77'],
      ['signal', '/trade-signals/4401'],
      ['internals', '/trade-signals/internals'],
      ['chain', '/strategy-intelligence/execution/chains/9001'],
      ['order', '/orders/9001'],
      ['position', '/positions/501'],
      ['regime', '/strategy-intelligence/market/records/61'],
      ['model', '/ml-models/31'],
    ]);
    expect(links[0].queryParams).toEqual({ asOf: '2026-10-08T10:00:00.000Z' });
  });

  it('names the key a link needs instead of offering it', () => {
    const links = inspectorLinks(
      ACCOUNT_SUBJECT,
      fullEvidence(),
      who('orders.read', 'signals.read'),
    );
    const chain = links.find((l) => l.id === 'chain')!;
    expect(chain.url).toBeNull();
    expect(chain.blocked).toBe('needs smx.read');
    expect(links.find((l) => l.id === 'internals')!.blocked).toBe('needs access.trader');
    expect(links.find((l) => l.id === 'order')!.url).toBe('/orders/9001');
  });

  it('does not link a record the engine hid', () => {
    const links = inspectorLinks(
      ACCOUNT_SUBJECT,
      fullEvidence({ dossier: unavailable('hidden', 'x') }),
      ALL,
    );
    expect(links[0]).toMatchObject({
      id: 'dossier',
      url: null,
      blocked: 'hidden from you or does not exist',
    });
  });

  it('uses the recorded entry when the decision time is unavailable and never links to the current dossier', () => {
    const subject = { source: 'paper' as const, symbol: 'EURUSD', strategyId: 1208 };
    const ev = emptyEvidence();
    const withEntry = inspectorLinks({ ...subject, paper: DENSE_PAPER[0] }, ev, ALL);
    expect(withEntry[0]).toMatchObject({
      url: '/strategy-intelligence/dossier/strategies/1208',
      queryParams: { asOf: DENSE_PAPER[0].entryAt },
    });
    expect(inspectorLinks(subject, ev, ALL)[0]).toMatchObject({
      url: null,
      blocked: expect.stringContaining('time'),
    });
    const noSignal = fullEvidence({ signal: unavailable('not-linked', 'no signal') });
    expect(inspectorLinks(ACCOUNT_SUBJECT, noSignal, ALL)[0].queryParams).toEqual({
      asOf: '2026-10-08T10:00:03.000Z',
    });
  });

  it('honours explicit read refusals even with route access and drops links at a replay cut', () => {
    const refused = unavailable('not-entitled', 'refused for your access');
    const links = inspectorLinks(
      ACCOUNT_SUBJECT,
      fullEvidence({ order: refused, chain: refused }),
      ALL,
    );
    expect(links.find((l) => l.id === 'chain')?.url).toBeNull();
    expect(links.find((l) => l.id === 'order')?.url).toBeNull();
    expect(inspectorLinks({ ...ACCOUNT_SUBJECT, cutMs: 12345 }, fullEvidence(), ALL)).toEqual([]);
  });

  it('offers nothing for simulated or replay trades', () => {
    expect(inspectorLinks({ source: 'replay', symbol: 'EURUSD' }, fullEvidence(), ALL)).toEqual([]);
  });
});
