import { describe, expect, it } from 'vitest';

import { executionComparison } from './execution-comparison';
import { ACCOUNT_SUBJECT, CHAIN, ORDER, fullEvidence } from './trade-inspector.fixtures';
import { ok, unavailable, type InspectorSection } from './trade-inspector.types';

const fields = (s: readonly InspectorSection[], id: string) =>
  Object.fromEntries(s.find((x) => x.id === id)!.fields.map((f) => [f.label, f]));

describe('intended against actual execution (C18)', () => {
  const c = executionComparison(ACCOUNT_SUBJECT, fullEvidence());
  const ia = fields(c.sections, 'intended-actual');

  it('compares the requested and the filled price with the quotes and spread around them', () => {
    expect(ia['Signal entry']).toMatchObject({ value: '1.10000', kind: 'intended' });
    expect(ia['Requested price']).toMatchObject({
      value: '1.10000',
      note: 'at the decision (SX-5)',
    });
    expect(ia['Filled price']).toMatchObject({
      value: '1.10020',
      kind: 'realised',
      note: 'fill stage (SX-5)',
    });
    expect(ia['Bid / ask at decision'].value).toBe('1.09990 / 1.10010');
    expect(ia['Spread at decision'].value).toBe('0.00020');
    expect(ia['Bid / ask at fill'].value).toBe('1.10000 / 1.10030');
    expect(ia['Slippage']).toMatchObject({
      value: '+0.00010 per unit',
      note: 'SX-5 realised, cost-positive',
    });
  });

  it('gives the elapsed times, the partial-fill picture and every deal', () => {
    expect(ia['Decision → fill'].value).toBe('3s');
    expect(ia['Submit → fill'].value).toBe('2s');
    expect(ia['Quote age at decision'].value).toBe('120 ms');
    expect(ia['Filled / requested'].value).toBe('0.5 / 0.5 lots · 2 fills');
    expect(ia['Deal 1'].value).toBe('0.3 lots at 1.10010 · 2026-10-08 10:00:02 UTC');
  });

  it('never shows a missing cost as zero', () => {
    // The chain has no commission and one deal has none recorded either.
    expect(ia['Commission']).toMatchObject({
      value: 'not recorded for 1 of 2 deals',
      missing: true,
    });
    expect(ia['Unknown to the engine'].value).toBe('commission: no deal history');
    expect(ia['Financing (swap)']).toMatchObject({ value: '−0.42' });
    const bare = executionComparison(
      ACCOUNT_SUBJECT,
      fullEvidence({
        chain: unavailable('not-on-engine', 'Execution chain: unavailable on this engine'),
        lifecycle: ok([]),
        order: ok({ ...ORDER, entryDeals: null }),
      }),
    );
    const b = fields(bare.sections, 'intended-actual');
    for (const label of [
      'Commission',
      'Financing (swap)',
      'Spread cost',
      'Delay cost',
      'Bid / ask at fill',
    ])
      expect(b[label]).toMatchObject({ missing: true });
    expect(b['Bid / ask at decision'].value).toBe('Execution chain: unavailable on this engine');
    expect(JSON.stringify(b['Commission'])).not.toMatch(/\b0\.00\b/);
    // Without a chain the order's own timing and a computed slippage stand in, each said so.
    expect(b['Signal → order'].value).toBe('1s');
    expect(b['Order → fill'].value).toBe('2s');
    expect(b['Slippage']).toMatchObject({
      value: '+0.00020 per unit',
      note: 'computed: filled − requested, positive = worse',
    });
    expect(fields(bare.sections, 'stages')['Stages'].value).toBe(
      'Execution chain: unavailable on this engine',
    );
  });

  it('lists every stage in order, an absent one as not recorded', () => {
    const st = c.sections.find((x) => x.id === 'stages')!.fields;
    expect(st.map((f) => f.label)).toEqual([
      'decision',
      'quote',
      'claim',
      'submission',
      'acknowledgement',
      'fill',
    ]);
    expect(st[1]).toMatchObject({ value: 'not recorded', missing: true });
    expect(st[5].value).toBe('2026-10-08 10:00:03 UTC · 1.10020 · 1.10000 / 1.10030');
  });

  it('finds the first divergence across sources and the effect on later trades', () => {
    const tl = fields(c.sections, 'timeline');
    expect(tl['BT entry'].value).toBe('1.10000 · 2026-10-08 10:00:00 UTC');
    expect(tl['Acct entry'].value).toBe('1.10020 · 2026-10-08 10:00:03 UTC');
    expect(tl['First divergence'].value).toBe('Acct entry +2.0p against BT');
    expect(tl['Later in this trade'].value).toBe('no further divergence');
    expect(tl['Later trades in the window'].value).toBe('1 divergence');
    // The host navigates to the recorded bar of the mismatched fill.
    expect(c.firstDivergence!.candleMs).toBe(Date.parse('2026-10-08T10:00:00Z'));
  });

  it('flags a partial fill in words', () => {
    const partial = executionComparison(
      ACCOUNT_SUBJECT,
      fullEvidence({
        chain: ok({ chain: { ...CHAIN, filledLots: 0.3, fillCount: 1 }, revisions: [] }),
      }),
    );
    expect(fields(partial.sections, 'intended-actual')['Filled / requested']).toMatchObject({
      value: '0.3 / 0.5 lots · 1 fill',
      note: 'partial fill',
    });
  });

  it('shows nothing of a fill at or after the replay head', () => {
    const cut = executionComparison(
      { ...ACCOUNT_SUBJECT, cutMs: Date.parse('2026-10-08T10:00:02Z') },
      fullEvidence(),
    );
    expect(cut.sections[0].notice).toBe('The fill is after the replay head.');
    expect(cut.firstDivergence).toBeNull();
  });

  it('explains that replay and simulated trades have no execution to compare', () => {
    const r = executionComparison({ source: 'replay', symbol: 'EURUSD' }, fullEvidence());
    expect(r.sections[0].notice).toContain('no execution to compare');
    expect(r.firstDivergence).toBeNull();
  });
});
