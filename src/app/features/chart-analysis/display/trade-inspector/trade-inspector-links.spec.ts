import { describe, expect, it } from 'vitest';

import type { AccessSubject } from '@core/auth/route-access';

import { inspectorLinks } from './trade-inspector-links';
import { ACCOUNT_SUBJECT, fullEvidence } from './trade-inspector.fixtures';
import { unavailable } from './trade-inspector.types';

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

  it('offers nothing for simulated or replay trades', () => {
    expect(inspectorLinks({ source: 'replay', symbol: 'EURUSD' }, fullEvidence(), ALL)).toEqual([]);
  });
});
