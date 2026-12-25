import { describe, expect, it } from 'vitest';

import {
  aggregationCaption,
  basisCaption,
  captionRows,
  captionState,
  delayedWords,
  durationWord,
  flowCaption,
  isEstimated,
  limitationsOf,
  measureMeaning,
  measureName,
  rollPhrase,
  sourcePhrase,
  stateBadge,
  stateCaption,
  stateTone,
  type FlowMeasure,
  type FlowSourceKind,
  type FlowState,
  type FlowStateKind,
} from './flow-captions';

const when = (ms: number) => new Date(ms).toISOString().slice(11, 16) + ' UTC';
const MEASURES: FlowMeasure[] = [
  'tickVolume',
  'exchangeTrades',
  'bookDepth',
  'brokerDom',
  'consolidatedDepth',
  'estimatedDeltaQuotes',
  'estimatedDeltaTrades',
  'aggressorDelta',
];
const SOURCES: FlowSourceKind[] = ['mt5', 'venue', 'cme', 'crypto', 'consolidated'];

describe('flow-captions: measures (C27)', () => {
  it('names the four kinds of data apart', () => {
    expect(measureName('tickVolume')).toBe('tick volume');
    expect(measureName('exchangeTrades')).toBe('exchange trades');
    expect(measureName('bookDepth')).toBe('actual book depth');
    expect(measureName('brokerDom')).toBe('broker DOM depth');
    expect(new Set(MEASURES.map(measureName)).size).toBe(7); // the two estimated deltas share a name
  });

  it('an estimated delta is never "delta" alone and never exchange aggressor data', () => {
    for (const m of ['estimatedDeltaQuotes', 'estimatedDeltaTrades'] as const) {
      expect(isEstimated(m)).toBe(true);
      expect(measureName(m)).toBe('estimated delta');
      expect(measureMeaning(m)).toContain('tick rule');
      expect(measureMeaning(m)).toContain('not exchange aggressor data');
    }
    expect(isEstimated('aggressorDelta')).toBe(false);
    expect(measureMeaning('aggressorDelta')).toContain("venue's own aggressor flag");
    expect(measureMeaning('tickVolume')).toBe('quote updates counted, not traded size');
    expect(measureMeaning('brokerDom')).toContain("not the market's book");
  });

  it('limitations per measure and source', () => {
    expect(limitationsOf('tickVolume', 'mt5')).toEqual([
      'counts quote updates, not traded size',
      'spot FX has no consolidated tape',
    ]);
    expect(limitationsOf('estimatedDeltaQuotes', 'venue')).toEqual([
      'estimated from the tick rule over quotes',
    ]);
    expect(limitationsOf('estimatedDeltaTrades', 'crypto')[0]).toContain(
      'estimated from the tick rule',
    );
    expect(limitationsOf('bookDepth', 'cme')).toEqual([
      'MBP-10: top 10 levels by price; hidden size not provable',
    ]);
    expect(limitationsOf('bookDepth', 'crypto')[0]).toContain('no order ids');
    expect(limitationsOf('bookDepth', 'venue')).toEqual([]);
    expect(limitationsOf('brokerDom', 'mt5')).toEqual(["one broker's book: not exchange depth"]);
    expect(limitationsOf('consolidatedDepth', 'consolidated')).toEqual([
      'a source silent for 15 s is left out',
    ]);
    expect(limitationsOf('exchangeTrades', 'cme')).toEqual([]);
    expect(limitationsOf('aggressorDelta', 'crypto')).toEqual([]);
  });

  it('nothing says "iceberg" without "-like"', () => {
    for (const m of MEASURES)
      for (const s of SOURCES)
        for (const t of [measureMeaning(m), ...limitationsOf(m, s)])
          expect(t).not.toMatch(/iceberg(?!-like)/i);
  });
});

describe('flow-captions: sources, basis, aggregation', () => {
  it('source phrases', () => {
    expect(sourcePhrase('mt5')).toBe('MT5 broker');
    expect(sourcePhrase('crypto', 'Coinbase')).toBe('Coinbase (crypto exchange)');
    expect(sourcePhrase('cme', 'CME futures 6E')).toBe('CME futures 6E');
    expect(sourcePhrase('consolidated', '  ')).toBe('consolidated (Multibook)');
    expect(sourcePhrase('venue', 'LMAX')).toBe('LMAX (venue)');
  });

  it('spot and consolidated basis', () => {
    expect(basisCaption({ kind: 'spot' })).toBe('spot prices');
    expect(basisCaption({ kind: 'consolidated' })).toBe(
      'spot prices (CME sources basis-adjusted before combining)',
    );
  });

  it('futures basis-adjusted vs not, with contract, inversion and roll', () => {
    expect(
      basisCaption({ kind: 'futures', root: '6E', contract: '6EZ6', basisAdjusted: true }),
    ).toBe(
      "CME 6E 6EZ6 futures, basis-adjusted to spot (each minute's futures–spot basis subtracted)",
    );
    expect(
      basisCaption({ kind: 'futures', root: '6E', contract: '6EZ6', basisAdjusted: false }),
    ).toBe('CME 6E 6EZ6 futures, not basis-adjusted: prices include the futures premium to spot');
    expect(basisCaption({ kind: 'futures', root: '6J', basisAdjusted: true, inverted: true })).toBe(
      "CME 6J (contract not reported) futures, basis-adjusted to spot (each minute's futures–spot basis subtracted), inverted (1 / futures) with buy and sell sides swapped",
    );
    expect(
      basisCaption({
        kind: 'futures',
        root: '6E',
        contracts: ['6EZ6', '6EH7'],
        basisAdjusted: true,
      }),
    ).toBe(
      "CME 6E 6EH7 futures, basis-adjusted to spot (each minute's futures–spot basis subtracted), rolled 6EZ6 → 6EH7 in this window",
    );
  });

  it('roll phrase only with more than one distinct contract', () => {
    expect(rollPhrase(null)).toBeNull();
    expect(rollPhrase(['6EZ6'])).toBeNull();
    expect(rollPhrase(['6EZ6', '6EZ6'])).toBeNull();
    expect(rollPhrase(['6EZ6', '', '6EH7', '6EH7'])).toBe('rolled 6EZ6 → 6EH7 in this window');
  });

  it('aggregation words', () => {
    expect(durationWord(30_000)).toBe('30 s');
    expect(durationWord(300_000)).toBe('5 min');
    expect(durationWord(5_400_000)).toBe('1.5 h');
    expect(aggregationCaption({ kind: 'event' })).toBe('every event, unaggregated');
    expect(aggregationCaption({ kind: 'bucket', ms: 300_000 })).toBe('last snapshot in each 5 min');
    expect(aggregationCaption({ kind: 'bar', bar: '1h' })).toBe('per 1h bar');
    expect(aggregationCaption({ kind: 'rows', rows: '0.2 pip', auto: true })).toBe(
      'rows of 0.2 pip (auto)',
    );
    expect(aggregationCaption({ kind: 'rows', rows: '5 ticks' })).toBe('rows of 5 ticks');
  });
});

describe('flow-captions: one caption per layer × source', () => {
  it('MT5 footprint: estimated, broker, rows, spot, limits', () => {
    expect(
      flowCaption({
        layer: 'Footprint',
        measure: 'estimatedDeltaQuotes',
        source: 'mt5',
        basis: { kind: 'spot' },
        aggregation: { kind: 'rows', rows: '1 pip', auto: true },
      }),
    ).toBe(
      'Footprint — estimated delta (up-ticks minus down-ticks of the quotes (tick rule), not exchange aggressor data) · MT5 broker · rows of 1 pip (auto) · spot prices · estimated from the tick rule over quotes; spot FX has no consolidated tape',
    );
  });

  it('CME depth: actual book depth, basis, MBP-10 limit', () => {
    const c = flowCaption({
      layer: 'Depth',
      measure: 'bookDepth',
      source: 'cme',
      sourceName: 'CME futures 6E',
      basis: { kind: 'futures', root: '6E', contract: '6EZ6', basisAdjusted: false },
      aggregation: { kind: 'event' },
      unit: 'contracts',
    });
    expect(c).toContain('Depth — actual book depth');
    expect(c).toContain('every event, unaggregated');
    expect(c).toContain('sizes in contracts');
    expect(c).toContain('not basis-adjusted');
    expect(c).toContain('hidden size not provable');
  });

  it('crypto trades and aggressor CVD carry no estimate wording', () => {
    for (const measure of ['exchangeTrades', 'aggressorDelta'] as const) {
      const c = flowCaption({
        layer: 'CVD',
        measure,
        source: 'crypto',
        sourceName: 'Coinbase',
        basis: { kind: 'spot' },
        aggregation: { kind: 'bar', bar: '15m' },
        unit: 'BTC',
      });
      expect(c).not.toContain('estimated');
      expect(c).toContain('Coinbase (crypto exchange)');
      expect(c).toContain('per 15m bar');
    }
  });

  it('every measure × source makes a caption that names the measure, source and basis', () => {
    for (const measure of MEASURES)
      for (const source of SOURCES) {
        const c = flowCaption({
          layer: 'L',
          measure,
          source,
          basis: { kind: 'spot' },
          extraLimits: ['x'],
        });
        expect(c.startsWith(`L — ${measureName(measure)} (`)).toBe(true);
        expect(c).toContain(sourcePhrase(source));
        expect(c).toContain('spot prices');
        expect(c.endsWith('x')).toBe(true);
        if (isEstimated(measure)) expect(c).toContain('estimated delta');
      }
  });
});

const STATES: FlowState[] = [
  { kind: 'loading' },
  { kind: 'waiting' },
  { kind: 'missing', reason: 'none stored for EURUSD' },
  { kind: 'partial', reason: 'ticks are kept 14 days' },
  { kind: 'delayed', minutes: 15 },
  { kind: 'notEntitled', feeds: ['cme-l2'] },
  { kind: 'stale', lastUtc: Date.parse('2026-12-25T08:00:00Z'), ageMs: 120_000 },
  { kind: 'unavailable', message: 'HTTP 500' },
  { kind: 'unadjusted' },
  { kind: 'capped', reason: 'newest 200 only' },
  { kind: 'limited', reason: 'zoom in to see the footprint' },
  { kind: 'unknown' },
];

describe('flow-captions: states (C27)', () => {
  it('each state has its own words', () => {
    expect(stateCaption('Depth', { kind: 'loading' }, when)).toBe(
      'Depth: loading… (not known yet)',
    );
    expect(stateCaption('Depth', { kind: 'loading', what: 'every book event' }, when)).toBe(
      'Depth: loading every book event… (not known yet)',
    );
    expect(stateCaption('Depth', { kind: 'waiting' }, when)).toBe(
      'Depth: waiting for the chart (nothing asked yet)',
    );
    expect(stateCaption('Depth', { kind: 'missing' }, when)).toBe(
      'Depth: no data (not a zero reading)',
    );
    expect(stateCaption('Depth', { kind: 'missing', reason: 'no EA streams its book' }, when)).toBe(
      'Depth: no data — no EA streams its book (not a zero reading)',
    );
    expect(stateCaption('Trades', { kind: 'delayed', minutes: 15 }, when)).toBe(
      'Trades: Delayed 15 min (delayed-only licence; not real time)',
    );
    expect(
      stateCaption(
        'Trades',
        { kind: 'notEntitled', feeds: ['cme-trades', 'cme-trades', 'cme-l2'] },
        when,
      ),
    ).toBe(
      "Trades: not entitled to cme-trades, cme-l2 — your organisation's licence does not cover this feed (nothing is drawn; not an empty book)",
    );
    expect(
      stateCaption('Trades', { kind: 'notEntitled', reason: "Not entitled to 'cme-l2'." }, when),
    ).toBe(
      "Trades: not entitled — Not entitled to 'cme-l2'. (nothing is drawn; not an empty book)",
    );
    expect(stateCaption('Depth', STATES[6], when)).toBe(
      'Depth: stale — last update 08:00 UTC, 2 min ago; not live',
    );
    expect(stateCaption('Depth', { kind: 'stale', lastUtc: null }, when)).toBe(
      'Depth: stale — no update received yet; not live',
    );
    expect(stateCaption('Depth', { kind: 'unavailable' }, when)).toBe(
      'Depth unavailable — the engine did not answer',
    );
    expect(stateCaption('Depth', { kind: 'unadjusted' }, when)).toBe(
      'Depth: not basis-adjusted — futures prices include their premium to spot',
    );
    expect(stateCaption('Fills', { kind: 'capped', reason: 'newest 200 only' }, when)).toBe(
      'Fills: capped — newest 200 only',
    );
    expect(stateCaption('Footprint', { kind: 'limited', reason: 'zoom in' }, when)).toBe(
      'Footprint: not shown — zoom in',
    );
    expect(stateCaption('CVD', { kind: 'unknown' }, when)).toContain('state unknown');
  });

  it('no state reads as empty or zero', () => {
    for (const s of STATES) {
      const c = stateCaption('Layer', s, when);
      expect(c.trim().length).toBeGreaterThan('Layer: '.length);
      expect(c).not.toMatch(/(^|\s)0(\s|$)/);
    }
  });

  it('the states are all distinct, in words and in badges', () => {
    const captions = STATES.map((s) => stateCaption('Layer', s, when));
    expect(new Set(captions).size).toBe(STATES.length);
    const badges = STATES.map((s) => stateBadge(s.kind));
    expect(new Set(badges).size).toBe(STATES.length);
    expect(stateBadge('notEntitled')).toBe('NOT ENTITLED');
    expect(stateBadge('delayed')).toBe('DELAYED');
    expect(stateBadge('missing')).toBe('NO DATA');
    expect(stateBadge('stale')).toBe('STALE');
    expect(stateBadge('loading')).toBe('LOADING');
  });

  it('every state caption reads back as its own state', () => {
    for (const s of STATES) expect(captionState(stateCaption('Layer', s, when))).toBe(s.kind);
  });

  it('tones', () => {
    expect(stateTone('notEntitled')).toBe('stop');
    expect(stateTone('unavailable')).toBe('stop');
    for (const k of [
      'delayed',
      'stale',
      'partial',
      'missing',
      'unadjusted',
      'capped',
      'unknown',
    ] as FlowStateKind[])
      expect(stateTone(k)).toBe('warn');
    for (const k of ['loading', 'waiting', 'limited'] as FlowStateKind[])
      expect(stateTone(k)).toBe('quiet');
  });

  it('delayed words follow the hub ("Delayed 15 min"), none for real time', () => {
    expect(delayedWords(15)).toBe('Delayed 15 min');
    expect(delayedWords(0)).toBeNull();
    expect(delayedWords(-3)).toBeNull();
    expect(delayedWords(null)).toBeNull();
    expect(delayedWords(Number.NaN)).toBeNull();
  });
});

describe('flow-captions: reading the feed’s own captions', () => {
  const cases: [string, FlowStateKind | null][] = [
    // descriptive lines: no badge
    ['Broker DOM depth — LASC-MULTI…849480, sampled every 5 min · live', null],
    [
      'Trades — CME 6E 6EZ6 (futures, basis-adjusted), each print: size = area (contracts), green buyer- / red seller-initiated',
      null,
    ],
    [
      'Trades — CME 6E 6EZ6 (futures, not basis-adjusted), each print: size = area (contracts)',
      null,
    ],
    [
      'Iceberg-like = traded beyond what the level showed while refilling; MBP-10 cannot prove a hidden order (MBO can)',
      null,
    ],
    [
      'Spot prices (CME basis-adjusted); sizes in base-currency units summed across sources; a source silent for 15 s is left out',
      null,
    ],
    ['● liquidity pulled: spread ≥ 2× median while ticks spike', null],
    ['Cells in BTC; Coinbase trades are read for the last 24 h', null],
    ['', null],
    // not entitled wins over unavailable
    [
      "Trades unavailable — not entitled. Your organisation is not entitled to the 'cme-trades' feed.",
      'notEntitled',
    ],
    [
      'unavailable — not entitled. Your organisation is not entitled to this market-data feed.',
      'notEntitled',
    ],
    ['Broker DOM depth unavailable — HTTP 500', 'unavailable'],
    ['tick flow unavailable — the engine did not answer', 'unavailable'],
    ['Delayed 15 min', 'delayed'],
    ['Broker DOM depth: loading…', 'loading'],
    ['CME order flow: loading sources…', 'loading'],
    ['Venue depth — Coinbase, every book event (event-level, WebGL) · loading…', 'loading'],
    ['Depth: waiting for the chart', 'waiting'],
    ['Broker DOM depth — none stored for EURUSD (no EA streams its book)', 'missing'],
    [
      'Depth — no book stored for BTCUSD: no MT5 broker streams it and no venue book was found',
      'missing',
    ],
    ['No broker depth captured in this window', 'missing'],
    ['No Coinbase book in this window', 'missing'],
    ['no ticks retained for this symbol', 'missing'],
    ['no Coinbase trades or quotes stored for this window', 'missing'],
    [
      'CME order flow: no CME source you are entitled to carries EURUSD (needs cme-trades / cme-l2 and an enabled CME feed)',
      'missing',
    ],
    [
      'Trades: no source you are entitled to publishes trades for EURUSD (spot FX brokers have no tape; CME / venue feeds do)',
      'missing',
    ],
    ['Depth history starts 16 Oct 08:00 UTC (order books are kept 7 days)', 'partial'],
    ['no ticks before 16 Oct 08:00 UTC (ticks are kept 14 days)', 'partial'],
    ['ticks from 16 Oct 08:00 UTC (kept 14 days); older bars: candle spread only', 'partial'],
    ['Coinbase data from 16 Oct 08:00 UTC (the last 24 h are read)', 'partial'],
    ['3 bars without retained ticks: no footprint', 'partial'],
    [
      'Read from 16 Oct 08:00 UTC only (venue books are read 2 h at a time): earlier buckets were not read — zoom in or pan to see them',
      'partial',
    ],
    [
      'CME order flow — CME 6E: ◆ large lots ≥ 50 contracts (3), ↗ sweeps ≥ 3 levels (1) · book not analysed (window > 2 h)',
      'partial',
    ],
    [
      'CME basis not estimated yet for this window: futures prices sit at their premium to spot',
      'unadjusted',
    ],
    [
      'Fills & slippage — 200 fills (execution quality log, accounts in scope) · newest 200 only',
      'capped',
    ],
    ['Zoom in to see the footprint', 'limited'],
    ['Trades: zoom in to 2 h or less to see each trade', 'limited'],
    [
      'Footprint needs a window of 3 days and 500 bars at most — use a shorter timeframe',
      'limited',
    ],
    ['Footprint: not available on price-based styles', 'limited'],
    ['Fills & slippage need the operator permission (execution quality log)', 'limited'],
    ['Fills & slippage: no account selected in the header', 'limited'],
  ];
  it.each(cases)('%s → %s', (line, kind) => expect(captionState(line)).toBe(kind));

  it('rows: badge + tone for states, none for descriptions; a blank line still says something', () => {
    const rows = captionRows([
      'Broker DOM depth — EA1, sampled every 5 min',
      'Broker DOM depth: loading…',
      '',
    ]);
    expect(rows[0]).toEqual({
      text: 'Broker DOM depth — EA1, sampled every 5 min',
      badge: null,
      tone: null,
    });
    expect(rows[1]).toEqual({
      text: 'Broker DOM depth: loading…',
      badge: 'LOADING',
      tone: 'quiet',
    });
    expect(rows[2].text).toBe('no caption from this layer (state unknown)');
    expect(rows[2].badge).toBe('UNKNOWN');
  });

  it('rows of a pane: the title gets no badge, its notes do', () => {
    const rows = captionRows(
      ['Tick delta (CVD) — estimated (tick rule)', 'unavailable — HTTP 502'],
      { title: true },
    );
    expect(rows[0].badge).toBeNull();
    expect(rows[1]).toEqual({ text: 'unavailable — HTTP 502', badge: 'UNAVAILABLE', tone: 'stop' });
    expect(captionRows(['loading…'], { title: true })[0].badge).toBeNull();
    expect(captionRows([''], { title: true })[0].badge).toBe('UNKNOWN');
  });

  it('rows keep the feed’s text exactly', () => {
    const lines = cases.map(([l]) => l).filter((l) => l);
    expect(captionRows(lines).map((r) => r.text)).toEqual(lines);
  });
});
