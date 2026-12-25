import { describe, expect, it } from 'vitest';

import {
  RIBBON_TITLE_MT5,
  coverageNote,
  cvdLimitNote,
  cvdTitle,
  flowMeasure,
  flowOrigin,
  flowUnitWord,
  footprintCaption,
  ribbonTitle,
} from './flow-labels';
import type { TickBarsDto } from './orderflow.types';

type D = Pick<TickBarsDto, 'deltaSource' | 'volumeUnit' | 'source'>;
const mt5: D = {
  deltaSource: 'tickRule',
  volumeUnit: 'ticks',
  source: { id: 'mt5', kind: 'mt5', label: 'MT5 broker ticks' },
};
const legacy: D = {};
const trades: D = {
  deltaSource: 'trades',
  volumeUnit: 'base',
  source: { id: 'crypto-coinbase', kind: 'venue', label: 'Coinbase' },
};
const unsided: D = {
  deltaSource: 'tickRule',
  volumeUnit: 'base',
  source: { id: 'crypto-x', kind: 'venue', label: 'X' },
};
const quotes: D = {
  deltaSource: 'tickRule',
  volumeUnit: 'ticks',
  source: { id: 'venue-y', kind: 'venue', label: 'Y' },
};
const when = (ms: number) => new Date(ms).toISOString().slice(0, 16);

describe('flow-labels (UF02)', () => {
  it('names the origin: trades only with a volume unit and deltaSource trades', () => {
    expect(flowOrigin(mt5)).toBe('tickRuleQuotes');
    expect(flowOrigin(legacy)).toBe('tickRuleQuotes');
    expect(flowOrigin(trades)).toBe('trades');
    expect(flowOrigin(unsided)).toBe('tickRuleTrades');
    expect(flowOrigin(quotes)).toBe('tickRuleQuotes');
  });

  it('unit words', () => {
    expect(flowUnitWord(trades, 'btc')).toBe('BTC');
    expect(flowUnitWord(trades, null)).toBe('base units');
    expect(flowUnitWord({ volumeUnit: 'contracts' })).toBe('contracts');
    expect(flowUnitWord({ volumeUnit: 'shares' })).toBe('shares');
    expect(flowUnitWord(mt5)).toBe('ticks');
  });

  it('CVD titles say estimated everywhere the tick rule made the delta', () => {
    expect(cvdTitle(mt5)).toBe('Tick delta (CVD) — estimated (tick rule)');
    expect(cvdTitle(legacy)).toBe('Tick delta (CVD) — estimated (tick rule)');
    expect(cvdTitle(trades, 'BTC')).toBe(
      'Trade delta (CVD) — Coinbase trades, BTC (aggressor side as reported)',
    );
    expect(cvdTitle(unsided, 'ETH')).toBe(
      'Estimated delta (CVD) — tick rule over X trade prices, ETH',
    );
    expect(cvdTitle(quotes)).toBe('Tick delta (CVD) — estimated (tick rule over Y quotes)');
  });

  it('footprint captions', () => {
    expect(footprintCaption(mt5, 'rows of 1 pip (auto)')).toBe(
      'Footprint — estimated (tick rule on broker quotes): tick counts (down × up), rows of 1 pip (auto); shaded: 3:1 diagonal imbalance',
    );
    expect(footprintCaption(trades, 'rows of 5 ticks', 'BTC')).toContain(
      'Coinbase trades: BTC traded (sell × buy',
    );
    expect(footprintCaption(unsided, 'rows of 1 tick')).toContain(
      'estimated (tick rule over X trade prices',
    );
    expect(footprintCaption(quotes, 'rows of 1 tick')).toContain(
      'estimated (tick rule over Y quotes): tick counts',
    );
  });

  it('coverage: MT5 text unchanged; venues read the last 24 h', () => {
    const c = Date.parse('2026-11-06T00:00:00Z');
    expect(coverageNote(mt5, 'cvd', null, 0, when)).toBe('no ticks retained for this symbol');
    expect(coverageNote(mt5, 'cvd', c, c - 1, when)).toBe(
      'no ticks before 2026-11-06T00:00 (ticks are kept 14 days)',
    );
    expect(coverageNote(mt5, 'ribbon', c, c - 1, when)).toBe(
      'ticks from 2026-11-06T00:00 (kept 14 days); older bars: candle spread only',
    );
    expect(coverageNote(mt5, 'cvd', c, c, when)).toBeNull();
    expect(coverageNote(trades, 'cvd', null, 0, when)).toBe(
      'no Coinbase trades or quotes stored for this window',
    );
    expect(coverageNote(trades, 'cvd', c, c - 1, when)).toContain(
      'the last 24 h are read; older bars: candle trade counts only',
    );
  });

  it('C27: existing captions keep their exact words (unchanged by P1-OF)', () => {
    expect(cvdTitle(unsided)).toBe(
      'Estimated delta (CVD) — tick rule over X trade prices, base units',
    );
    expect(footprintCaption(legacy, 'rows of 1 pip')).toBe(
      'Footprint — estimated (tick rule on broker quotes): tick counts (down × up), rows of 1 pip; shaded: 3:1 diagonal imbalance',
    );
    expect(footprintCaption(trades, 'rows of 5 ticks', 'BTC')).toBe(
      'Footprint — Coinbase trades: BTC traded (sell × buy, aggressor side as reported), rows of 5 ticks; shaded: 3:1 diagonal imbalance',
    );
    const c = Date.parse('2026-11-06T00:00:00Z');
    expect(coverageNote(trades, 'ribbon', c, c - 1, when)).toBe(
      'Coinbase data from 2026-11-06T00:00 (the last 24 h are read)',
    );
    expect(coverageNote(trades, 'cvd', c, c - 1, when)).toBe(
      'no Coinbase data read before 2026-11-06T00:00 (the last 24 h are read; older bars: candle trade counts only)',
    );
  });
});

describe('flow-labels: C27 measures and titles', () => {
  it('flowMeasure: aggressor delta only for real trades', () => {
    expect(flowMeasure(trades, 'cvd')).toBe('aggressorDelta');
    expect(flowMeasure(trades, 'footprint')).toBe('aggressorDelta');
    expect(flowMeasure(unsided, 'cvd')).toBe('estimatedDeltaTrades');
    expect(flowMeasure(quotes, 'footprint')).toBe('estimatedDeltaQuotes');
    expect(flowMeasure(mt5, 'cvd')).toBe('estimatedDeltaQuotes');
    expect(flowMeasure(legacy, 'cvd')).toBe('estimatedDeltaQuotes');
  });

  it('flowMeasure: the ribbon rate is tick volume on quotes, prints on trades', () => {
    expect(flowMeasure(mt5, 'ribbon')).toBe('tickVolume');
    expect(flowMeasure(quotes, 'ribbon')).toBe('tickVolume');
    expect(flowMeasure(trades, 'ribbon')).toBe('exchangeTrades');
    expect(flowMeasure(unsided, 'ribbon')).toBe('exchangeTrades');
  });

  it("ribbonTitle: MT5 and older engines keep today's title; a venue names its quotes and what the rate counts", () => {
    expect(RIBBON_TITLE_MT5).toBe('Spread (points: avg, min–max band) · ticks per minute');
    expect(ribbonTitle(mt5)).toBe(RIBBON_TITLE_MT5);
    expect(ribbonTitle(legacy)).toBe(RIBBON_TITLE_MT5);
    expect(ribbonTitle(quotes)).toBe(
      'Spread (points: avg, min–max band) — Y quotes · quote updates per minute (tick volume)',
    );
    expect(ribbonTitle(trades)).toBe(
      'Spread (points: avg, min–max band) — Coinbase quotes · prints per minute',
    );
  });

  it('cvdLimitNote: every tick-rule delta states it is estimated; real trades need no note', () => {
    expect(cvdLimitNote(trades)).toBeNull();
    for (const d of [mt5, legacy, unsided, quotes]) {
      const n = cvdLimitNote(d) ?? '';
      expect(n).toContain('estimated from the tick rule');
      expect(n).toContain('not');
    }
    expect(cvdLimitNote(mt5)).toContain('spot FX has no consolidated tape');
    expect(cvdLimitNote(quotes)).toContain('not exchange aggressor data');
    expect(cvdLimitNote(unsided)).toContain('the side of each print is inferred');
  });

  it('no tick-rule title calls its delta real or aggressor', () => {
    for (const d of [mt5, legacy, unsided, quotes]) {
      expect(cvdTitle(d)).toMatch(/\bestimated\b/i);
      expect(cvdTitle(d)).not.toMatch(/aggressor|real/i);
    }
  });
});
