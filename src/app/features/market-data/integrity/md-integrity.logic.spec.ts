import { describe, expect, it } from 'vitest';

import {
  capAfter,
  crossFieldProblems,
  differsFromEffective,
  durationText,
  effectiveValue,
  envelopeOf,
  loosensGuard,
  maxOverrideMinutes,
  outcomeLabel,
  parseUtc,
  parseWindows,
  pauseProblems,
  pinProblems,
  planOverrides,
  planSettings,
  reasonProblem,
  runNowProblems,
  saveInterruption,
  settingValueProblem,
  sortStates,
  symbolStatus,
  utcInputToIso,
  utcText,
  windowText,
} from './md-integrity.logic';
import type { FallbackSymbolState, IntegritySetting } from './md-integrity.types';

const F = 'MarketData:LivePriceFallback:';
const R = 'MarketData:Reconciliation:';

const setting = (over: Partial<IntegritySetting>): IntegritySetting => ({
  key: `${F}EnterAfterSeconds`,
  group: 'fallback',
  type: 'int',
  value: null,
  effective: '20',
  layer: 'default',
  default: '20',
  min: 5,
  max: 300,
  description: '',
  ...over,
});

/** The engine's catalog defaults for the keys the cross-field rules read. */
const CATALOG: IntegritySetting[] = [
  setting({ key: `${F}EnterAfterSeconds`, effective: '20', default: '20', min: 5, max: 300 }),
  setting({ key: `${F}ExitAfterSeconds`, effective: '30', default: '30', min: 5, max: 1800 }),
  setting({ key: `${F}ExitMaxGapSeconds`, effective: '10', default: '10', min: 1, max: 60 }),
  setting({ key: `${F}SecondaryMaxAgeSeconds`, effective: '5', default: '5', min: 1, max: 30 }),
  setting({
    key: `${F}DivergenceFloorPips`,
    type: 'decimal',
    effective: '2',
    default: '2',
    min: 0.1,
    max: 1000,
  }),
  setting({
    key: `${F}DivergenceCapPips`,
    type: 'decimal',
    effective: '10',
    default: '10',
    min: 0.1,
    max: 10000,
  }),
  setting({
    key: `${F}ReferenceMaxAgeSeconds`,
    effective: '600',
    default: '600',
    min: 30,
    max: 900,
  }),
  setting({ key: `${F}AlignMaxGapMs`, effective: '2000', default: '2000', min: 100, max: 10000 }),
  setting({
    key: `${F}PreferredSourceIds`,
    type: 'sourceList',
    effective: '',
    default: '',
    min: null,
    max: null,
  }),
  setting({
    key: `${F}ExcludedSourceIds`,
    type: 'sourceList',
    effective: '',
    default: '',
    min: null,
    max: null,
  }),
  setting({
    key: `${F}Enabled`,
    type: 'bool',
    effective: 'true',
    default: 'true',
    min: null,
    max: null,
  }),
  setting({
    key: `${R}IntervalMinutes`,
    group: 'reconciliation',
    effective: '15',
    default: '15',
    min: 5,
    max: 1440,
  }),
  setting({
    key: `${R}MaxWindowMinutes`,
    group: 'reconciliation',
    effective: '60',
    default: '60',
    min: 5,
    max: 1440,
  }),
  setting({
    key: `${R}DivergenceWindows`,
    group: 'reconciliation',
    type: 'windows',
    effective: '5m,1h,1d',
    default: '5m,1h,1d',
    min: null,
    max: null,
  }),
];

describe('times', () => {
  it('reads a time without a zone as UTC and formats in UTC', () => {
    expect(parseUtc('2026-12-14T18:10:39')).toBe(Date.UTC(2026, 11, 14, 18, 10, 39));
    expect(parseUtc('2026-12-14T18:10:39Z')).toBe(Date.UTC(2026, 11, 14, 18, 10, 39));
    expect(parseUtc(null)).toBeNull();
    expect(utcText('2026-12-14T18:10:39.123Z')).toBe('2026-12-14 18:10:39 UTC');
    expect(utcText('2026-12-14T18:10:39Z', false)).toBe('2026-12-14 18:10 UTC');
    expect(utcText(undefined)).toBe('—');
  });

  it('treats datetime-local inputs as UTC', () => {
    expect(utcInputToIso('2026-12-14T10:00')).toBe('2026-12-14T10:00:00.000Z');
    expect(utcInputToIso('')).toBeNull();
    expect(utcInputToIso('14/12/2026')).toBeNull();
  });

  it('words durations and windows', () => {
    expect(durationText(42)).toBe('42 s');
    expect(durationText(192)).toBe('3 min 12 s');
    expect(durationText(3_900)).toBe('1 h 05 min');
    expect(windowText('2026-12-14T17:00:00Z', '2026-12-14T18:00:00Z')).toBe(
      '2026-12-14 17:00 → 18:00 UTC',
    );
  });
});

describe('symbol status', () => {
  const base = {
    symbol: 'EURUSD',
    mode: 'primary',
    isFallback: false,
    enabled: true,
    paused: false,
  } as FallbackSymbolState;

  it('names what the live price is doing', () => {
    expect(symbolStatus(base)).toEqual({ label: 'Primary', tone: 'ok' });
    expect(symbolStatus({ ...base, mode: 'fallback', isFallback: true }).label).toBe('On fallback');
    expect(symbolStatus({ ...base, mode: 'fallback' })).toEqual({
      label: 'Fallback: none eligible',
      tone: 'bad',
    });
    expect(symbolStatus({ ...base, paused: true }).label).toContain('Paused');
    expect(symbolStatus({ ...base, enabled: false }).label).toBe('Fallback off');
  });

  it('puts symbols that need attention first', () => {
    const rows = [
      { ...base, symbol: 'AUDUSD' },
      { ...base, symbol: 'GBPUSD', mode: 'fallback', isFallback: true },
      { ...base, symbol: 'USDJPY', mode: 'fallback' },
    ];
    expect(sortStates(rows).map((r) => r.symbol)).toEqual(['USDJPY', 'GBPUSD', 'AUDUSD']);
  });
});

describe('operator actions mirror the engine validators', () => {
  it('requires a reason of 5-500 characters', () => {
    expect(reasonProblem('    ')).toContain('at least 5');
    expect(reasonProblem('feed late')).toBeNull();
    expect(reasonProblem('x'.repeat(501))).toContain('at most 500');
  });

  it('bounds pause and pin', () => {
    expect(pauseProblems({ symbol: '', minutes: 60 }, 240)).toEqual([]);
    expect(pauseProblems({ symbol: 'eurusd', minutes: 60 }, 240)).toEqual([]);
    expect(pauseProblems({ symbol: 'EUR/USD', minutes: 60 }, 240)[0]).toContain('Symbol');
    expect(pauseProblems({ symbol: '', minutes: 241 }, 240)[0]).toContain('1 to 240');
    expect(pauseProblems({ symbol: '', minutes: 1.5 }, 240)).toHaveLength(1);
    expect(
      pinProblems({ symbol: 'EURUSD', sourceId: 'mt5-exness-mt5real9', minutes: 30 }, 240),
    ).toEqual([]);
    expect(pinProblems({ symbol: 'EURUSD', sourceId: 'cme-6e', minutes: 30 }, 240)[0]).toContain(
      'MT5',
    );
    expect(pinProblems({ symbol: 'EURUSD', sourceId: 'MT5-Upper', minutes: 30 }, 240)[0]).toContain(
      'MT5',
    );
  });

  it('keeps a run-now window within 24 h, in the past, both ends or none', () => {
    const now = Date.UTC(2026, 11, 14, 20, 0);
    expect(runNowProblems({ symbol: '', from: '', to: '' }, now)).toEqual([]);
    expect(runNowProblems({ symbol: '', from: '2026-12-14T10:00', to: '' }, now)[0]).toContain(
      'both ends',
    );
    expect(
      runNowProblems({ symbol: '', from: '2026-12-13T10:00', to: '2026-12-14T10:01' }, now)[0],
    ).toContain('24 hours');
    expect(
      runNowProblems({ symbol: '', from: '2026-12-14T12:00', to: '2026-12-14T11:00' }, now)[0],
    ).toContain('start before');
    expect(
      runNowProblems({ symbol: '', from: '2026-12-14T21:00', to: '2026-12-14T22:00' }, now),
    ).toContain('The window must start in the past.');
    expect(
      runNowProblems({ symbol: 'XAUUSD', from: '2026-12-14T10:00', to: '2026-12-14T12:00' }, now),
    ).toEqual([]);
  });
});

describe('settings values (MarketDataIntegritySettingsCatalog.ValidateValue / Effective)', () => {
  it('checks types and ranges', () => {
    const enter = CATALOG[0];
    expect(settingValueProblem(enter, '20')).toBeNull();
    expect(settingValueProblem(enter, '4')).toBe('EnterAfterSeconds must be between 5 and 300.');
    expect(settingValueProblem(enter, '2.5')).toBe('EnterAfterSeconds must be a whole number.');
    const floor = CATALOG[4];
    expect(settingValueProblem(floor, '0.5')).toBeNull();
    expect(settingValueProblem(floor, 'abc')).toBe('DivergenceFloorPips must be a number.');
    const enabled = CATALOG.find((s) => s.key.endsWith('Enabled'))!;
    expect(settingValueProblem(enabled, 'yes')).toBeNull();
    expect(settingValueProblem(enabled, 'maybe')).toContain('true or false');
    const preferred = CATALOG.find((s) => s.key.endsWith('PreferredSourceIds'))!;
    expect(settingValueProblem(preferred, 'mt5-exness-mt5real9, mt5-a')).toBeNull();
    expect(settingValueProblem(preferred, 'MT5-Bad')).toContain('not a source id: MT5-Bad');
    const windows = CATALOG.find((s) => s.type === 'windows')!;
    expect(settingValueProblem(windows, '5m,1h,1d')).toBeNull();
    expect(settingValueProblem(windows, '5m,5m')).toContain('no duplicates');
    expect(settingValueProblem(windows, '8d')).toContain('7 days');
    expect(parseWindows('5m, 1H ,2x,0m')).toEqual(['5m', '1h']);
  });

  it('computes the effective value like the engine (clamped, canonical)', () => {
    expect(effectiveValue(CATALOG[0], null)).toBe('20');
    expect(effectiveValue(CATALOG[0], '900')).toBe('300');
    expect(effectiveValue(CATALOG[0], 'junk')).toBe('20');
    expect(
      effectiveValue(
        CATALOG.find((s) => s.type === 'bool')!,
        'NO',
      ),
    ).toBe('false');
    expect(
      effectiveValue(
        CATALOG.find((s) => s.type === 'sourceList')!,
        'a;b a',
      ),
    ).toBe('a,b');
  });

  it('compares a draft with the value in force by value', () => {
    expect(differsFromEffective(CATALOG[4], '2.0')).toBe(false);
    expect(differsFromEffective(CATALOG[4], '2.5')).toBe(true);
    expect(
      differsFromEffective(
        CATALOG.find((s) => s.type === 'bool')!,
        'TRUE',
      ),
    ).toBe(false);
  });
});

describe('cross-field rules (MarketDataIntegritySettingsCatalog.CrossFieldProblems)', () => {
  const eff = () => Object.fromEntries(CATALOG.map((s) => [s.key, s.effective]));

  it('passes the shipped defaults', () => {
    expect(crossFieldProblems(eff())).toEqual([]);
  });

  it('flags each rule', () => {
    expect(crossFieldProblems({ ...eff(), [`${F}DivergenceCapPips`]: '1' })).toEqual([
      'DivergenceCapPips must be at least DivergenceFloorPips.',
    ]);
    expect(crossFieldProblems({ ...eff(), [`${F}ExitMaxGapSeconds`]: '30' })[0]).toContain(
      'ExitMaxGapSeconds',
    );
    expect(crossFieldProblems({ ...eff(), [`${F}SecondaryMaxAgeSeconds`]: '20' })[0]).toContain(
      'SecondaryMaxAge',
    );
    expect(
      crossFieldProblems({
        ...eff(),
        [`${F}ReferenceMaxAgeSeconds`]: '1',
        [`${F}AlignMaxGapMs`]: '2000',
      })[0],
    ).toContain('AlignMaxGapMs');
    expect(crossFieldProblems({ ...eff(), [`${R}MaxWindowMinutes`]: '10' })[0]).toContain(
      'MaxWindowMinutes',
    );
    expect(
      crossFieldProblems({
        ...eff(),
        [`${F}PreferredSourceIds`]: 'mt5-a,mt5-b',
        [`${F}ExcludedSourceIds`]: 'MT5-B',
      }),
    ).toEqual(['A source cannot be both preferred and excluded: mt5-b.']);
  });

  it('plans a save: only changed keys, field problems apart, rules over the result', () => {
    const plan = planSettings(CATALOG, {
      [`${F}EnterAfterSeconds`]: '20', // unchanged
      [`${F}ExitAfterSeconds`]: '8', // breaks ExitMaxGap (10) < ExitAfter
      [`${F}DivergenceFloorPips`]: 'x',
    });
    expect(plan.changes).toEqual([{ key: `${F}ExitAfterSeconds`, value: '8' }]);
    expect(Object.keys(plan.fieldProblems)).toEqual([`${F}DivergenceFloorPips`]);
    expect(plan.crossProblems[0]).toContain('ExitMaxGapSeconds');
  });

  it('reads MaxOverrideMinutes (240 until the settings are known)', () => {
    expect(maxOverrideMinutes(null)).toBe(240);
    expect(maxOverrideMinutes([setting({ key: `${F}MaxOverrideMinutes`, effective: '60' })])).toBe(
      60,
    );
  });
});

describe('per-symbol overrides', () => {
  const original = [
    { symbol: 'EURUSD', enabled: false, maxDivergencePips: null },
    { symbol: 'XAUUSD', enabled: null, maxDivergencePips: 25 },
    { symbol: 'GBPUSD', enabled: true, maxDivergencePips: 3 },
  ];
  const d = (symbol: string, enabled: 'inherit' | 'on' | 'off', max = '', extra = {}) => ({
    symbol,
    enabled,
    maxDivergence: max,
    clear: false,
    isNew: false,
    ...extra,
  });

  it('sends only what changed', () => {
    const plan = planOverrides(original, [
      d('EURUSD', 'on'),
      d('XAUUSD', 'inherit', '25'),
      d('GBPUSD', 'on', '3', { clear: true }),
      d('usdjpy', 'off', '', { isNew: true }),
      d('', 'inherit', '', { isNew: true }),
    ]);
    expect(plan.problems).toEqual([]);
    expect(plan.changes).toEqual([
      { symbol: 'EURUSD', enabled: true },
      { symbol: 'USDJPY', enabled: false },
      // Clearing a bound loosens it: sent last.
      { symbol: 'GBPUSD', clear: true },
    ]);
  });

  it('turns both fields back to inherit into a clear', () => {
    expect(planOverrides(original, [d('EURUSD', 'inherit')]).changes).toEqual([
      { symbol: 'EURUSD', clear: true },
    ]);
  });

  it('refuses what the engine cannot express or accept', () => {
    const plan = planOverrides(original, [
      d('GBPUSD', 'inherit', '3'), // one field back to inherit, the other kept
      d('AUDUSD', 'on', '0.05', { isNew: true }),
      d('EUR/USD', 'on', '', { isNew: true }),
      d('NZDUSD', 'on', '', { isNew: true }),
      d('NZDUSD', 'off', '', { isNew: true }),
    ]);
    expect(plan.changes).toEqual([{ symbol: 'NZDUSD', enabled: true }]);
    expect(plan.problems).toHaveLength(4);
    expect(plan.problems[0]).toContain('cannot go back to "inherit"');
  });
});

describe('errors and outcomes', () => {
  it('reads the envelope from an ApiError or an HttpErrorResponse', () => {
    const outcomes = [{ key: 'k', value: 'v', applied: false, outcome: null, message: 'no' }];
    expect(
      envelopeOf({ error: { status: false, data: outcomes, message: 'Some', responseCode: '-11' } })
        ?.data,
    ).toEqual(outcomes);
    expect(
      envelopeOf({ response: { status: false, data: null, message: 'x', responseCode: '-11' } })
        ?.message,
    ).toBe('x');
    expect(envelopeOf(new Error('boom'))).toBeNull();
  });

  it('labels a queued cooling-off change apart from an applied one', () => {
    expect(outcomeLabel({ applied: true, outcome: 'QueuedForCoolingOff' }).label).toBe(
      'Queued for cooling-off',
    );
    expect(outcomeLabel({ applied: true, outcome: 'Applied' }).label).toBe('Applied');
    expect(outcomeLabel({ applied: false, outcome: 'Unchanged' }).label).toBe('Unchanged');
    expect(outcomeLabel({ applied: false, outcome: null }).label).toBe('Refused');
  });
});

describe('risk-sensitive guard keys (engine fix round: riskSensitive + tightness)', () => {
  const cap = setting({
    key: `${F}DivergenceCapPips`,
    type: 'decimal',
    value: '10',
    layer: 'platform',
    effective: '10',
    default: '10',
    min: 0.1,
    max: 25,
    riskSensitive: true,
    tightness: 'LowerIsTighter',
  });
  const pairs = setting({
    key: `${F}MinAlignedPairs`,
    effective: '3',
    default: '3',
    min: 1,
    max: 50,
    riskSensitive: true,
    tightness: 'HigherIsTighter',
  });
  const spec = setting({
    key: `${F}RequireSymbolSpec`,
    type: 'bool',
    effective: 'true',
    default: 'true',
    min: null,
    max: null,
    riskSensitive: true,
    tightness: 'TrueIsTighter',
  });

  it('judges loosening in the key’s direction against the stored value (else the default)', () => {
    expect(loosensGuard(cap, '12')).toBe(true);
    expect(loosensGuard(cap, '8')).toBe(false);
    expect(loosensGuard(cap, '10.0')).toBe(false);
    expect(loosensGuard({ ...cap, value: '20' }, '12')).toBe(false); // tighter than the stored 20
    expect(loosensGuard(pairs, '2')).toBe(true);
    expect(loosensGuard(pairs, '5')).toBe(false);
    expect(loosensGuard(spec, 'false')).toBe(true);
    expect(loosensGuard(spec, 'true')).toBe(false);
    expect(loosensGuard({ ...cap, riskSensitive: false }, '20')).toBe(false);
    expect(loosensGuard({ ...cap, riskSensitive: undefined }, '20')).toBe(false); // an older engine
  });

  it('sends loosening changes last and lists them', () => {
    const plan = planSettings(
      [cap, pairs, ...CATALOG.filter((s) => !s.key.endsWith('DivergenceCapPips'))],
      {
        [`${F}DivergenceCapPips`]: '12',
        [`${F}MinAlignedPairs`]: '5',
        [`${F}EnterAfterSeconds`]: '25',
      },
    );
    expect(plan.changes.map((c) => c.key)).toEqual([
      `${F}MinAlignedPairs`,
      `${F}EnterAfterSeconds`,
      `${F}DivergenceCapPips`,
    ]);
    expect(plan.loosening).toEqual([`${F}DivergenceCapPips`]);
    expect(capAfter(plan.after)).toBe(12);
  });

  it('keeps a per-symbol bound within the cap and treats raising or clearing it as loosening', () => {
    const original = [
      { symbol: 'XAUUSD', enabled: null, maxDivergencePips: 5 },
      { symbol: 'GBPUSD', enabled: null, maxDivergencePips: 3 },
    ];
    const d = (symbol: string, max: string, extra = {}) => ({
      symbol,
      enabled: 'inherit' as const,
      maxDivergence: max,
      clear: false,
      isNew: false,
      ...extra,
    });
    const plan = planOverrides(
      original,
      [d('XAUUSD', '8'), d('GBPUSD', '', { clear: true }), d('EURUSD', '4', { isNew: true })],
      10,
    );
    expect(plan.problems).toEqual([]);
    expect(plan.changes).toEqual([
      { symbol: 'EURUSD', maxDivergencePips: 4 }, // a new bound below the 25-pip baseline tightens
      { symbol: 'XAUUSD', maxDivergencePips: 8 },
      { symbol: 'GBPUSD', clear: true },
    ]);
    expect(plan.loosening).toEqual(['XAUUSD', 'GBPUSD']);
    expect(planOverrides(original, [d('XAUUSD', '11')], 10).problems[0]).toContain(
      '0.1 to 10 pips',
    );
    // An untouched bound above a lowered cap is not this save's problem (the engine caps it).
    expect(planOverrides(original, [d('XAUUSD', '5')], 4)).toEqual({
      changes: [],
      problems: [],
      loosening: [],
    });
    expect(capAfter({})).toBe(25);
  });

  it('reads how an access decision stopped a save', () => {
    expect(
      saveInterruption({
        code: '-202-approval',
        response: { status: false, responseCode: '-202-approval', message: 'Waiting', data: {} },
      }),
    ).toEqual({ kind: 'approval', message: 'Waiting' });
    expect(
      saveInterruption({
        status: 401,
        error: { status: false, responseCode: '-401-stepup', message: 'Sign in again' },
      })?.kind,
    ).toBe('step-up');
    expect(
      saveInterruption({
        status: 403,
        error: { status: false, responseCode: '-403', message: 'risk.loosen needed' },
      }),
    ).toEqual({ kind: 'refused', message: 'risk.loosen needed' });
    expect(
      saveInterruption({
        status: 400,
        error: { status: false, responseCode: '-11', message: 'x' },
      }),
    ).toBeNull();
  });
});
