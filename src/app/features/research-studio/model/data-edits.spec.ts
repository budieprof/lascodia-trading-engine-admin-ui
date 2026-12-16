import { describe, expect, it } from 'vitest';

import {
  REVISION_REFUSAL,
  addContextSeries,
  addCostScenario,
  addSideInput,
  changeSideInputKind,
  contextSecurityCall,
  contextSeriesProblems,
  costProblems,
  costScenarioProblems,
  docParses,
  docValue,
  isStudyIdentifier,
  parseOptionalNumber,
  readContextSeries,
  readCostScenarios,
  readCosts,
  readSideInputs,
  readSource,
  removeItem,
  setCommission,
  setContextFallback,
  setCostField,
  setFinancing,
  setItemField,
  setSourceField,
  sideInputProblems,
  sourceProblems,
  CONTEXT_PATH,
  SIDE_INPUTS_PATH,
  SCENARIOS_PATH,
} from './data-edits';

const DOC = `{
  // keep me: hand-written note
  "name": "x",
  "dataset": { "symbol": "EURUSD", "timeframe": "H1", "fromUtc": "2017-01-01T00:00:00Z", "toExclusiveUtc": "2025-01-01T00:00:00Z" },
  "evaluation": { "decisionThreshold": 0.60, "costs": { "spreadPips": 1.50 } },
}`;

const keepsComment = (t: string) => expect(t).toContain('// keep me: hand-written note');

describe('W3 document edits (byte-preserving)', () => {
  it('reads values of the lenient study text and refuses edits only when it does not parse', () => {
    expect(docParses(DOC)).toBe(true);
    expect(docParses('{ "a": ')).toBe(false);
    expect(docValue(DOC, ['dataset', 'symbol'])).toBe('EURUSD');
    expect(docValue('{', ['x'])).toBeUndefined();
  });

  it('asserts the dataset source and removes the object when the last field is cleared', () => {
    let t = setSourceField(DOC, 'priceBasis', 'bid');
    keepsComment(t);
    expect(readSource(t).priceBasis).toBe('bid');
    expect(t).toContain('"spreadPips": 1.50'); // untouched bytes
    t = setSourceField(t, 'priceBasis', null);
    expect(docValue(t, ['dataset', 'source'])).toBeUndefined();
  });

  it('checks the source assertion like the engine', () => {
    expect(
      sourceProblems({
        feed: 'mt5',
        priceBasis: 'ask',
        assetClass: 'Fx',
        settlementCurrency: 'usd',
        calendar: '',
      }),
    ).toHaveLength(5);
    expect(
      sourceProblems({
        feed: 'engine.candle',
        priceBasis: 'bid',
        assetClass: 'FxMajor',
        settlementCurrency: 'USD',
        calendar: 'FX',
      }),
    ).toEqual([]);
  });

  it('adds, edits and removes context series with unique ids and fallbacks', () => {
    let t = addContextSeries(DOC, 'H1');
    t = setItemField(t, CONTEXT_PATH, 0, 'symbol', 'DXY');
    t = setItemField(t, CONTEXT_PATH, 0, 'timeframe', 'H4');
    t = setContextFallback(t, 0, { reason: 'D1 index closes late', maxAgeMinutes: 1440 });
    keepsComment(t);
    const c = readContextSeries(t);
    expect(c).toEqual([
      {
        id: 'ctx',
        symbol: 'DXY',
        timeframe: 'H4',
        maxAgeMinutes: null,
        fallback: { reason: 'D1 index closes late', maxAgeMinutes: 1440 },
      },
    ]);
    t = addContextSeries(t, 'H1');
    expect(readContextSeries(t).map((x) => x.id)).toEqual(['ctx', 'ctx2']);
    t = removeItem(t, CONTEXT_PATH, 1);
    t = removeItem(t, CONTEXT_PATH, 0);
    expect(docValue(t, CONTEXT_PATH)).toBeUndefined(); // the engine refuses an empty list
  });

  it('refuses intrabar context, the study’s own feed, bad caps and short fallback reasons', () => {
    const study = { symbol: 'EURUSD', timeframe: 'H1' };
    const p = contextSeriesProblems(
      [
        { id: 'a', symbol: 'GBPUSD', timeframe: 'M15', maxAgeMinutes: 60, fallback: null },
        {
          id: 'b',
          symbol: 'EURUSD',
          timeframe: 'H1',
          maxAgeMinutes: 0,
          fallback: { reason: 'short', maxAgeMinutes: null },
        },
        { id: 'a', symbol: '', timeframe: 'H4', maxAgeMinutes: null, fallback: null },
      ],
      study,
    );
    expect(p[0].join(' ')).toContain('below the study timeframe H1');
    expect(p[1].join(' ')).toContain('own feed');
    expect(p[1].join(' ')).toContain('1–43200');
    expect(p[1].join(' ')).toContain('10–300');
    expect(p[1].join(' ')).toContain('age cap is 1–10080');
    expect(p[2].join(' ')).toContain('unique');
    expect(p[2].join(' ')).toContain('names an engine symbol');
    expect(contextSecurityCall({ symbol: 'DXY', timeframe: 'H4' })).toBe(
      'request.security("DXY", "240", close, lookahead = barmerge.lookahead_off)',
    );
  });

  it('adds side inputs and drops members a new kind cannot take', () => {
    let t = addSideInput(DOC, 'economic');
    t = setItemField(t, SIDE_INPUTS_PATH, 0, 'country', 'US');
    t = setItemField(t, SIDE_INPUTS_PATH, 0, 'field', 'NFP');
    expect(readSideInputs(t)[0]).toMatchObject({
      id: 'econ',
      kind: 'economic',
      country: 'US',
      field: 'NFP',
      value: 'actual',
      maxAgeMinutes: 43200,
    });
    t = changeSideInputKind(t, 0, 'orderBook');
    const s = readSideInputs(t)[0];
    expect(s.kind).toBe('orderBook');
    expect(s.country).toBeNull();
    expect(s.value).toBeNull();
    expect(s.field).toBeNull();
    keepsComment(t);
  });

  it('validates side inputs against the catalogue fields and refuses a revised print with the engine’s words', () => {
    const fields = { economic: ['NFP', 'UR'], orderBook: ['imbalance'] };
    const p = sideInputProblems(
      [
        {
          id: 'e',
          kind: 'economic',
          country: 'US',
          field: 'XYZ',
          value: 'actual',
          symbol: 'EURUSD',
          revision: 'latest',
          maxAgeMinutes: 60,
          delayMinutes: 2000,
          availability: null,
        },
        {
          id: 'b',
          kind: 'orderBook',
          country: 'US',
          field: null,
          value: null,
          symbol: 'EURUSD',
          revision: null,
          maxAgeMinutes: null,
          delayMinutes: null,
          availability: 'later',
        },
        {
          id: 'ctx',
          kind: 'tickFlow',
          country: null,
          field: null,
          value: null,
          symbol: null,
          revision: null,
          maxAgeMinutes: 10,
          delayMinutes: null,
          availability: null,
        },
      ],
      fields,
      ['ctx'],
    );
    expect(p[0]).toContain(REVISION_REFUSAL);
    expect(p[0].join(' ')).toContain('economic fields: NFP UR');
    expect(p[0].join(' ')).toContain('delayMinutes must be 0–1440');
    expect(p[0].join(' ')).toContain('minute series');
    expect(p[1].join(' ')).toContain('maxAgeMinutes is required');
    expect(p[1].join(' ')).toContain('orderBook fields: imbalance');
    expect(p[1].join(' ')).toContain('economic inputs only');
    expect(p[1].join(' ')).toContain('eventTime or recordedTime');
    expect(p[2].join(' ')).toContain('equals a context series id');
  });

  it('edits the cost model: slippage, commission per lot, explicit financing only with per-night fields', () => {
    let t = setCostField(DOC, 'slippagePips', 0.3);
    t = setCostField(t, 'spreadSource', 'recorded');
    t = setCommission(t, { perLotRoundTrip: 7, currency: 'USD', contractSize: null });
    t = setFinancing(t, {
      mode: 'engineSwap',
      longPipsPerNight: 1,
      shortPipsPerNight: 2,
      tripleDay: 'Wednesday',
    });
    keepsComment(t);
    expect(t).toContain('"spreadPips": 1.50');
    let c = readCosts(t);
    expect(c.slippagePips).toBe(0.3);
    expect(c.commission).toEqual({ perLotRoundTrip: 7, currency: 'USD', contractSize: null });
    expect(c.financing).toEqual({
      mode: 'engineSwap',
      longPipsPerNight: null,
      shortPipsPerNight: null,
      tripleDay: 'Wednesday',
    });
    t = setFinancing(t, {
      mode: 'explicit',
      longPipsPerNight: -0.4,
      shortPipsPerNight: 0.1,
      tripleDay: null,
    });
    c = readCosts(t);
    expect(c.financing).toEqual({
      mode: 'explicit',
      longPipsPerNight: -0.4,
      shortPipsPerNight: 0.1,
      tripleDay: null,
    });
    t = setCommission(setFinancing(setCostField(t, 'slippagePips', null), null), null);
    expect(readCosts(t)).toMatchObject({ slippagePips: null, commission: null, financing: null });
  });

  it('checks costs like the engine', () => {
    expect(
      costProblems({
        spreadPips: 1,
        commissionPips: 0,
        pipSize: null,
        slippagePips: 2000,
        spreadSource: 'live',
        commission: { perLotRoundTrip: -1, currency: 'usd', contractSize: 0 },
        financing: {
          mode: 'explicit',
          longPipsPerNight: null,
          shortPipsPerNight: 1,
          tripleDay: 'Funday',
        },
      }),
    ).toHaveLength(7);
  });

  it('edits cost scenarios as a list and checks them', () => {
    let t = addCostScenario(DOC);
    t = addCostScenario(t);
    t = setItemField(t, SCENARIOS_PATH, 1, 'slippagePips', 1);
    expect(readCostScenarios(t).map((s) => s.id)).toEqual(['stress', 'stress2']);
    const p = costScenarioProblems([
      {
        id: '1x',
        spreadPips: null,
        slippagePips: null,
        commissionPips: null,
        financingMultiplier: null,
      },
      {
        id: 'w',
        spreadPips: 2000,
        slippagePips: null,
        commissionPips: null,
        financingMultiplier: 500,
      },
    ]);
    expect(p[0].join(' ')).toContain('short identifier');
    expect(p[0].join(' ')).toContain('at least one cost');
    expect(p[1].join(' ')).toContain('0–1000 pips');
    expect(p[1].join(' ')).toContain('0–100');
    keepsComment(t);
  });

  it('reads identifiers and optional numbers like the engine', () => {
    expect(isStudyIdentifier('ctx_1-a')).toBe(true);
    expect(isStudyIdentifier('1ctx')).toBe(false);
    expect(parseOptionalNumber('')).toBeNull();
    expect(parseOptionalNumber(' 2.5 ')).toBe(2.5);
    expect(parseOptionalNumber('x')).toBeNull();
  });
});
