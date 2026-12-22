import { describe, expect, it } from 'vitest';

import {
  bodyFrom,
  detectParamsError,
  detectionOutcomeText,
  draftChanges,
  draftError,
  draftFrom,
  evidenceTotals,
  overrideText,
  overridesSummary,
  policyLabel,
  policyOptions,
  utcText,
  verdictTone,
  type PolicyDraft,
} from './swap-policy.logic';
import type { AccountSwapPolicy, SwapEvidenceRow } from './swap-policy.types';

const account = (over: Partial<AccountSwapPolicy> = {}): AccountSwapPolicy => ({
  tradingAccountId: 7,
  accountName: 'Exness Real9',
  accountLogin: '123',
  brokerServer: 'Exness-MT5Real9',
  brokerName: 'Exness',
  accountType: 'Real',
  isActive: true,
  policy: 'Standard',
  isDefault: true,
  overrides: [],
  note: null,
  sourceSuggestionId: null,
  updatedAtUtc: null,
  updatedBy: null,
  pendingSuggestion: null,
  policyOptions: ['Standard', 'SwapFree', 'Custom'],
  ...over,
});

const custom = (overrides: PolicyDraft['overrides'], note = ''): PolicyDraft => ({
  policy: 'Custom',
  overrides,
  note,
});

describe('swap-policy logic (engine AccountSwapPolicies mirror)', () => {
  it('labels policies and offers the engine options', () => {
    expect(policyLabel('SwapFree')).toBe('Swap-free');
    expect(policyLabel('Weird')).toBe('Weird');
    expect(policyOptions(account({ policyOptions: ['Standard', 'SwapFree'] }))).toEqual([
      'Standard',
      'SwapFree',
    ]);
    expect(policyOptions(account({ policyOptions: [] }))).toEqual([
      'Standard',
      'SwapFree',
      'Custom',
    ]);
  });

  it('validates a draft as the engine does', () => {
    expect(draftError({ policy: 'SwapFree', overrides: [], note: '' })).toBeNull();
    expect(draftError(custom([]))).toMatch(/at least one/);
    expect(draftError(custom([{ symbol: ' ', swapLong: '0', swapShort: '0' }]))).toMatch(/symbol/);
    expect(draftError(custom([{ symbol: 'EURUSD', swapLong: 'x', swapShort: '0' }]))).toMatch(
      /long and a short/,
    );
    expect(draftError(custom([{ symbol: 'EURUSD', swapLong: '2000000', swapShort: '0' }]))).toMatch(
      /±/,
    );
    expect(
      draftError(
        custom([
          { symbol: 'eurusd', swapLong: '1', swapShort: '0' },
          { symbol: 'EURUSD ', swapLong: '1', swapShort: '0' },
        ]),
      ),
    ).toMatch(/once/);
    expect(
      draftError(custom([{ symbol: 'EURUSD', swapLong: '-2.5', swapShort: '0.8' }])),
    ).toBeNull();
    expect(draftError({ policy: 'Standard', overrides: [], note: 'x'.repeat(1001) })).toMatch(
      /1000/,
    );
  });

  it('builds the PUT body: overrides only for Custom', () => {
    expect(
      bodyFrom({
        policy: 'SwapFree',
        overrides: [{ symbol: 'A', swapLong: '1', swapShort: '1' }],
        note: ' ',
      }),
    ).toEqual({
      policy: 'SwapFree',
      overrides: null,
      note: null,
    });
    expect(
      bodyFrom(custom([{ symbol: ' eurusd ', swapLong: '-2.5', swapShort: '0' }], ' why ')),
    ).toEqual({
      policy: 'Custom',
      overrides: [{ symbol: 'EURUSD', swapLong: -2.5, swapShort: 0 }],
      note: 'why',
    });
  });

  it('knows when a draft changes something', () => {
    const row = account({
      policy: 'Custom',
      isDefault: false,
      overrides: [{ symbol: 'EURUSD', swapLong: -2.5, swapShort: 0 }],
    });
    expect(draftChanges(row, draftFrom(row))).toBe(false);
    expect(draftChanges(row, { ...draftFrom(row), note: 'reason' })).toBe(true);
    expect(draftChanges(row, { ...draftFrom(row), policy: 'SwapFree' })).toBe(true);
    expect(draftChanges(row, custom([{ symbol: 'EURUSD', swapLong: '-3', swapShort: '0' }]))).toBe(
      true,
    );
    expect(draftChanges(account(), draftFrom(account()))).toBe(false);
  });

  it('words overrides, outcomes and evidence', () => {
    expect(overrideText({ symbol: 'EURUSD', swapLong: -2.5, swapShort: 0.8 })).toBe(
      '−2.5 long · +0.8 short',
    );
    expect(
      overridesSummary(
        ['A', 'B', 'C', 'D', 'E'].map((symbol) => ({ symbol, swapLong: 0, swapShort: 0 })),
      ),
    ).toBe('5 symbols: A, B, C, D, …');
    expect(detectionOutcomeText('NoChange', null)).toMatch(/agrees/);
    expect(detectionOutcomeText('Stored', 'engine says')).toBe('engine says');
    expect(verdictTone('SwapFree')).toBe('ok');
    expect(verdictTone('Mixed')).toBe('warn');
    expect(verdictTone('Uninformative')).toBe('');
    const ev = [
      { positions: 3, rolloverNights: 7 },
      { positions: 2, rolloverNights: 3 },
    ] as SwapEvidenceRow[];
    expect(evidenceTotals(ev)).toEqual({ positions: 5, nights: 10 });
  });

  it("checks the detect form's bounds", () => {
    expect(detectParamsError(null, null)).toBeNull();
    expect(detectParamsError(0, null)).toMatch(/Lookback/);
    expect(detectParamsError(3651, null)).toMatch(/Lookback/);
    expect(detectParamsError(90, 1001)).toMatch(/Minimum/);
    expect(detectParamsError(90.5, null)).toMatch(/whole/);
  });

  it('formats engine times as UTC', () => {
    expect(utcText('2026-12-16T07:44:10')).toBe('2026-12-16 07:44 UTC');
    expect(utcText('2026-12-16T07:44:10Z')).toBe('2026-12-16 07:44 UTC');
    expect(utcText(null)).toBe('—');
  });
});
