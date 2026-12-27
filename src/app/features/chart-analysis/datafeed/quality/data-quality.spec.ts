import { describe, expect, it } from 'vitest';

import type { InstrumentDto } from '@core/instruments/instrument.types';
import type { MarketView } from '../market-status';
import {
  dataQuality,
  qualityAgeLabel,
  formatInZone,
  priceBasedName,
  summarise,
  type DataQualityInputs,
  type QualityFacts,
  type QualityRow,
} from './data-quality';
import type { MissingIntervalsResult } from './missing-intervals';

const NOW = Date.parse('2026-12-02T12:00:00Z');

const FX_FACTS: QualityFacts = {
  origin: 'pair',
  resolving: false,
  precision: 5,
  tickSize: 0.00001,
  distanceLabel: 'pips',
  quantityUnit: 'Lots',
  quantityStep: 0.01,
  minQuantity: 0.01,
  maxQuantity: 100,
  instrument: { baseCurrency: 'EUR' } as InstrumentDto,
};

const OPEN: MarketView = {
  kind: 'regular',
  label: 'Market open',
  nextAt: NOW + 2 * 3_600_000 + 5 * 60_000,
  nextVerb: 'closes',
  title: 'Engine session state (fx-24x5 calendar)',
  tone: 'open',
};

const NO_GAPS: MissingIntervalsResult = {
  judged: true,
  count: 0,
  longCount: 0,
  missingBars: 0,
  longestBars: 0,
  recent: [],
  unexplained: 0,
  scanned: 500,
};

function inputs(patch: Partial<DataQualityInputs> = {}): DataQualityInputs {
  return {
    symbol: 'eurusd',
    resolution: '60',
    intervalLabel: '1 hour',
    source: { id: 'mt5', kind: 'mt5', label: 'MT5 broker feed' },
    onFallback: false,
    market: OPEN,
    feedAgeMs: 300,
    gaps: NO_GAPS,
    formingBars: 1,
    backfilledBars: 0,
    chartTimezone: 'UTC',
    chartTimezoneLabel: 'UTC',
    session: { session: '1700-1700:23456', timeZone: 'America/New_York' },
    facts: FX_FACTS,
    volumeKind: 'tick',
    style: 'candles',
    nowMs: NOW,
    ...patch,
  };
}

const row = (q: { rows: QualityRow[] }, id: string) => q.rows.find((r) => r.id === id)!;

describe('dataQuality — a healthy FX chart', () => {
  const q = dataQuality(inputs());

  it('reads "Data OK" with every row worded', () => {
    expect(q.chipText).toBe('Data OK');
    expect(q.tone).toBe('ok');
    expect(q.symbol).toBe('EURUSD');
    for (const r of q.rows) {
      expect(r.value.trim()).not.toBe('');
      expect(r.value).not.toBe('0');
    }
    expect(q.ariaLabel).toBe('Data quality of EURUSD: Data OK (fine). Show details');
  });

  it('says the feed, the session with its countdown, the quote age and the units', () => {
    expect(row(q, 'feed').value).toBe('MT5 broker feed');
    expect(row(q, 'session').value).toBe('Market open · closes in 2h 05m');
    expect(row(q, 'quote').value).toBe('Last price 0.3 s ago');
    expect(row(q, 'precision').value).toBe('5 decimals · tick 0.00001 · distances in pips');
    expect(row(q, 'quantity').value).toBe('lots · step 0.01 · 0.01 to 100');
    expect(row(q, 'volume').value).toBe('Tick volume');
    expect(row(q, 'timezone').value).toBe('Axis UTC · session America/New_York (1700-1700:23456)');
    expect(row(q, 'timezone').detail).toContain('daylight saving');
    expect(row(q, 'timeaxis').value).toBe('Time-based · one bar per 1 hour');
    expect(row(q, 'bars').value).toBe('Stored bars · newest bar still forming');
    expect(row(q, 'gaps').value).toBe('None in 500 loaded bars');
  });

  it('has no scripts row without scripts', () => {
    expect(q.rows.find((r) => r.id === 'scripts')).toBeUndefined();
  });
});

describe('dataQuality — feed states', () => {
  it('preserves candle provenance alongside mapped order flow and live metadata before source discovery', () => {
    const cmeLabel = 'CME 6E 6EZ6 (futures, basis-adjusted)';
    const mixed = row(dataQuality(inputs({ cmeLabel, liveSourceId: 'trial' })), 'feed');
    expect(mixed.value).toBe('MT5 broker feed');
    expect(mixed.detail).toContain(cmeLabel);
    expect(mixed.detail).toContain('Live prices from trial');
    const pending = row(
      dataQuality(inputs({ source: undefined, liveSourceId: 'trial', delayedMinutes: 15 })),
      'feed',
    );
    expect(pending.value).toContain('Delayed 15 min');
    expect(pending.detail).toContain('Live prices from trial');
    expect(pending.tone).toBe('warn');
  });

  it('does not project live price metadata or an axis age into replay', () => {
    const q = dataQuality(
      inputs({ replay: true, liveSourceId: 'trial', delayedMinutes: 15, onFallback: true }),
    );
    expect(row(q, 'feed').value).toBe('MT5 broker feed');
    expect(row(q, 'feed').detail).toBeNull();
    expect(qualityAgeLabel(50000, q.quoteState!)).toBeNull();
  });

  it('not entitled is a problem, in the console words', () => {
    const q = dataQuality(
      inputs({ notEntitled: "Your organisation is not entitled to the 'cme-l2' feed." }),
    );
    expect(row(q, 'feed')).toMatchObject({ value: 'Not entitled', tone: 'bad' });
    expect(q.chipText).toBe('Not entitled');
    expect(q.tone).toBe('bad');
  });

  it('an unknown source says whether it is pending or not reported', () => {
    expect(row(dataQuality(inputs({ source: undefined })), 'feed')).toMatchObject({
      value: 'Not known yet',
      tone: 'unknown',
    });
    expect(row(dataQuality(inputs({ source: null })), 'feed').value).toBe(
      'Not reported by the engine',
    );
  });

  it('delayed and on fallback are worded and counted', () => {
    const q = dataQuality(inputs({ delayedMinutes: 15, onFallback: true }));
    expect(row(q, 'feed').value).toBe('MT5 broker feed · Delayed 15 min · On fallback');
    expect(row(q, 'feed').tone).toBe('warn');
  });

  it('an unknown fallback state is said in the detail, not as a problem', () => {
    const r = row(dataQuality(inputs({ onFallback: null })), 'feed');
    expect(r.tone).toBe('ok');
    expect(r.detail).toContain('fallback source is not known');
  });

  it('names a live source other than the candle source, and a CME legend', () => {
    expect(row(dataQuality(inputs({ liveSourceId: 'mt5-trial9' })), 'feed').detail).toContain(
      'Live prices from mt5-trial9.',
    );
    const cme = 'CME 6E 6EZ6 (futures, basis-adjusted)';
    expect(row(dataQuality(inputs({ cmeLabel: cme, source: undefined })), 'feed').value).toBe(cme);
  });
});

describe('dataQuality — quote age', () => {
  it('names the slower leg at the same thresholds on the axis, in details and on the chip', () => {
    const olderLeg = 'EURUSD';
    expect(qualityAgeLabel(2999, 'live', olderLeg)?.text).toBe('3.0 s ago');
    for (const [feedAgeMs, age, tone] of [
      [3000, '3.0 s ago', 'warn'],
      [15000, '15 s ago', 'bad'],
    ] as const) {
      const q = dataQuality(inputs({ feedAgeMs, olderLeg }));
      expect(qualityAgeLabel(feedAgeMs, 'live', olderLeg)?.text).toBe('EURUSD ' + age);
      expect(row(q, 'quote')).toMatchObject({ tone, value: 'EURUSD ' + age });
      expect(q.chipText).toBe('EURUSD ' + age);
    }
    const waiting = dataQuality(inputs({ feedAgeMs: null, olderLeg }));
    expect(row(waiting, 'quote')).toMatchObject({ tone: 'unknown', value: 'Waiting for EURUSD' });
    expect(qualityAgeLabel(null, 'live', olderLeg)?.text).toBe('Waiting for EURUSD');
    expect(qualityAgeLabel(15000, 'replay', olderLeg)).toBeNull();
    expect(qualityAgeLabel(15000, 'closed', olderLeg)).toEqual({
      tone: 'closed',
      text: 'market closed',
    });
    expect(
      row(dataQuality(inputs({ feedAgeMs: 15000, olderLeg, replay: true })), 'quote').value,
    ).not.toContain(olderLeg);
  });
  it('evaluates the model on the fast axis clock without inheriting the worst row', () => {
    const quality = dataQuality(inputs({ notEntitled: 'Denied', feedAgeMs: 10 }));
    expect(quality.tone).toBe('bad');
    expect(qualityAgeLabel(10, quality.quoteState!)?.tone).toBe('fresh');
    expect(qualityAgeLabel(3000, quality.quoteState!)?.tone).toBe('amber');
    expect(qualityAgeLabel(15000, quality.quoteState!)?.tone).toBe('red');
    const closed = dataQuality(inputs({ market: { ...OPEN, kind: 'closed', tone: 'closed' } }));
    expect(qualityAgeLabel(15000, closed.quoteState!)).toEqual({
      tone: 'closed',
      text: 'market closed',
    });
  });
  it('is amber at 3 s and red at 15 s', () => {
    expect(row(dataQuality(inputs({ feedAgeMs: 3_000 })), 'quote').tone).toBe('warn');
    const red = dataQuality(inputs({ feedAgeMs: 15_000 }));
    expect(row(red, 'quote')).toMatchObject({ tone: 'bad', value: 'Last price 15 s ago' });
    expect(red.chipText).toBe('Quote 15 s ago');
  });

  it('is neutral while the market is closed', () => {
    const closed: MarketView = { ...OPEN, kind: 'closed', label: 'Market closed', tone: 'closed' };
    expect(row(dataQuality(inputs({ market: closed, feedAgeMs: 60_000 })), 'quote')).toMatchObject({
      tone: 'neutral',
      value: 'Last price 1 min ago · market closed',
    });
    expect(row(dataQuality(inputs({ market: closed, feedAgeMs: null })), 'quote').value).toBe(
      'No live price · market closed',
    );
  });

  it('says there is no live price yet, and that replay shows none', () => {
    expect(row(dataQuality(inputs({ feedAgeMs: null })), 'quote')).toMatchObject({
      tone: 'unknown',
      value: 'No live price since the chart opened',
    });
    expect(row(dataQuality(inputs({ replay: true })), 'quote').value).toBe(
      'Bar Replay: live prices not shown',
    );
  });
});

describe('dataQuality — session', () => {
  it('stale is a warning in Session and noted (not counted twice) in the bars row', () => {
    const stale: MarketView = {
      kind: 'stale',
      label: 'Feed stale',
      nextAt: null,
      nextVerb: null,
      title: 'The market is open but nothing has arrived for 12m 00s',
      tone: 'stale',
    };
    const q = dataQuality(inputs({ market: stale }));
    expect(row(q, 'session')).toMatchObject({ value: 'Feed stale', tone: 'warn' });
    expect(row(q, 'bars').value).toContain('feed stale');
    expect(row(q, 'bars').tone).toBe('info');
    expect(q.issues).toBe(1);
    expect(q.chipText).toBe('Feed stale');
  });

  it('an unbuilt market view is unknown', () => {
    expect(row(dataQuality(inputs({ market: null })), 'session')).toMatchObject({
      tone: 'unknown',
      value: 'Market status unknown',
    });
  });
});

describe('dataQuality — missing intervals', () => {
  it('lists the newest gaps in the chart time zone and warns on long ones', () => {
    const from = Date.parse('2026-12-02T05:00:00Z');
    const q = dataQuality(
      inputs({
        chartTimezone: 'America/New_York',
        chartTimezoneLabel: 'New York',
        gaps: {
          ...NO_GAPS,
          count: 2,
          longCount: 1,
          missingBars: 5,
          longestBars: 4,
          recent: [{ fromMs: from, toMs: from + 4 * 3_600_000, bars: 4 }],
        },
      }),
    );
    const r = row(q, 'gaps');
    expect(r).toMatchObject({ tone: 'warn', value: '2 gaps · 5 bars missing · longest 4 bars' });
    expect(r.items).toEqual(['2026-12-02 00:00 → 2026-12-02 04:00 · 4 bars missing']);
  });

  it('short gaps are neutral and explained', () => {
    const r = row(
      dataQuality(inputs({ gaps: { ...NO_GAPS, count: 3, missingBars: 3, longestBars: 1 } })),
      'gaps',
    );
    expect(r.tone).toBe('neutral');
    expect(r.value).toBe('3 short gaps (2 bars or fewer)');
    expect(r.detail).toContain('without a tick');
  });

  it('without a session, breaks are unknown; not scanned is unknown', () => {
    expect(
      row(dataQuality(inputs({ gaps: { ...NO_GAPS, judged: false, unexplained: 2 } })), 'gaps'),
    ).toMatchObject({ tone: 'unknown', value: '2 breaks in the bars, cause unknown' });
    expect(row(dataQuality(inputs({ gaps: null })), 'gaps').value).toBe('Not checked yet');
  });
});

describe('dataQuality — bars, timezone, precision, units', () => {
  it('says the engine does not mark backfilled bars when it sends nothing', () => {
    const r = row(dataQuality(inputs({ backfilledBars: undefined })), 'bars');
    expect(r.detail).toContain('does not mark which stored bars were backfilled');
    const filled = row(dataQuality(inputs({ backfilledBars: 3, formingBars: 4 })), 'bars');
    expect(filled.value).toBe('Stored bars · newest 4 bars still forming · 3 bars backfilled');
    expect(filled.tone).toBe('info');
  });

  it('an unreported session leaves the time zone unknown', () => {
    expect(row(dataQuality(inputs({ session: null })), 'timezone')).toMatchObject({
      tone: 'unknown',
      value: 'Axis UTC · session time zone not reported',
    });
  });

  it('a guessed instrument warns, a resolving one is unknown, an unknown step is unknown', () => {
    expect(
      row(
        dataQuality(inputs({ facts: { ...FX_FACTS, origin: 'guess', precision: 2 } })),
        'precision',
      ),
    ).toMatchObject({ tone: 'warn', value: '2 decimals (guessed from the symbol)' });
    expect(
      row(dataQuality(inputs({ facts: { ...FX_FACTS, resolving: true } })), 'precision').value,
    ).toBe('Resolving instrument…');
    expect(
      row(dataQuality(inputs({ facts: { ...FX_FACTS, quantityStep: null } })), 'quantity'),
    ).toMatchObject({ tone: 'unknown', value: 'lots, step unknown' });
  });

  it('keeps an instrument unit: contracts on a 0.25 tick', () => {
    const es: QualityFacts = {
      ...FX_FACTS,
      origin: 'catalogue',
      precision: 2,
      tickSize: 0.25,
      distanceLabel: 'ticks',
      quantityUnit: 'Contracts',
      quantityStep: 1,
      minQuantity: 1,
      maxQuantity: null,
    };
    const q = dataQuality(inputs({ facts: es, volumeKind: 'contracts' }));
    expect(row(q, 'precision').value).toBe('2 decimals · tick 0.25 · distances in ticks');
    expect(row(q, 'quantity').value).toBe('contracts · step 1 · from 1');
    expect(row(q, 'volume').value).toBe('Volume (contracts)');
  });

  it('an unknown volume unit is unknown', () => {
    expect(row(dataQuality(inputs({ volumeKind: null })), 'volume')).toMatchObject({
      tone: 'unknown',
      value: 'Volume (unit unknown)',
    });
  });
});

describe('dataQuality — chart types and scripts', () => {
  it('explains the times on price-based charts', () => {
    for (const style of ['renko', 'kagi', 'pnf', 'line-break', 'range']) {
      const r = row(dataQuality(inputs({ style })), 'timeaxis');
      expect(r.tone).toBe('info');
      expect(r.value).toBe(`${priceBasedName(style)}: times are indicative`);
      expect(r.detail).toContain('a second apart');
    }
  });

  it('says scripts are not drawn on Renko, run on Heikin-Ashi bars, or on the standard bars', () => {
    const renko = dataQuality(inputs({ style: 'renko', scriptsOnChart: 2 }));
    expect(row(renko, 'scripts')).toMatchObject({ tone: 'warn', value: '2 scripts not drawn' });
    expect(row(renko, 'scripts').detail).toContain('Not available on Renko charts');
    expect(
      row(dataQuality(inputs({ style: 'heikin-ashi', scriptsOnChart: 1 })), 'scripts').value,
    ).toBe('1 script on the Heikin-Ashi bars');
    expect(row(dataQuality(inputs({ scriptsOnChart: 1 })), 'scripts').tone).toBe('ok');
  });
});

describe('summarise', () => {
  const r = (tone: QualityRow['tone'], short: string): QualityRow => ({
    id: 'feed',
    label: 'x',
    value: short,
    tone,
    detail: null,
    short,
  });

  it('leads with the worst issue and counts the rest', () => {
    const q = summarise('x', [
      r('warn', 'Delayed 15 min'),
      r('bad', 'Not entitled'),
      r('warn', 'b'),
    ]);
    expect(q.chipText).toBe('Not entitled +2');
    expect(q.tone).toBe('bad');
  });

  it('counts unknowns when nothing is wrong', () => {
    const q = summarise('x', [r('ok', 'a'), r('unknown', 'b'), r('unknown', 'c'), r('info', 'd')]);
    expect(q.chipText).toBe('Data: 2 unknown');
    expect(q.tone).toBe('unknown');
  });
});

describe('formatInZone', () => {
  it('prints the wall clock of a zone, and UTC', () => {
    const t = Date.parse('2026-07-01T12:30:00Z');
    expect(formatInZone(t, 'UTC')).toBe('2026-07-01 12:30');
    expect(formatInZone(t, 'America/New_York')).toBe('2026-07-01 08:30');
    expect(formatInZone(Number.NaN, 'UTC')).toBe('unknown time');
  });
});
