import { HttpErrorResponse } from '@angular/common/http';
import { describe, expect, it } from 'vitest';

import {
  agreementOf,
  allowedRows,
  comparisonSubject,
  confusionMatrix,
  consumerLabel,
  declineState,
  effectiveState,
  emptyWords,
  errorRateText,
  isActive,
  isMarketKind,
  labelSourceText,
  marketViewsOf,
  newIdempotencyKey,
  offReason,
  parseDetails,
  parseDimensions,
  parseInputs,
  ppDelta,
  queueBody,
  queueFailure,
  regimeColor,
  regimeLabel,
  regimeSlot,
  shortVersion,
  stalenessText,
  strategyLabel,
  validateQueue,
  verdictText,
  type QueueForm,
} from './market-logic';
import { episodeBars, errorRateBars, intervalForest, recordBands } from './market-charts';
import {
  MI_V2,
  miComparison,
  miComparisonFailed,
  miComparisonResult,
  miInterpretation,
  miRecord,
  miRecordNull,
  miRecordStale,
  miStatus,
  miStatusCaptureOff,
  miStatusOff,
  miStatusOrgOff,
  miVersion,
  miVersions,
} from '../testing/market-fixtures';

const form = (p: Partial<QueueForm> = {}): QueueForm => ({
  source: 'account',
  tradingAccountId: '7',
  portfolioBacktestRunId: '',
  strategyId: '',
  fromUtc: '2026-12-01T00:00',
  toUtc: '2026-12-21T00:00',
  policyKind: 'archetype',
  allowed: [],
  recognitionDelayBars: '0',
  mode: 'EntryGate',
  switchCostPerSwitch: '',
  unknownAllows: false,
  minConfidence: '',
  ...p,
});

describe('SX-2 market logic', () => {
  it('a null regime is "no classification" — never blank, never Ranging; slots follow the enum order', () => {
    expect(regimeLabel(null)).toBe('no classification');
    expect(regimeLabel(undefined)).toBe('no classification');
    expect(regimeLabel('HighVolatility')).toBe('High volatility');
    expect(regimeSlot('Trending')).toBe(0);
    expect(regimeSlot('Breakout')).toBe(5);
    expect(regimeSlot(null)).toBe(-1);
    expect(regimeColor(null, false)).toBeNull();
    expect(regimeColor('Ranging', false)).toBe('#f47230');
  });

  it('consumer keys read in plain words; an unknown key is shown verbatim', () => {
    expect(consumerLabel('signal.archetype-gate')).toBe('Archetype gate');
    expect(consumerLabel('new.thing')).toBe('new.thing');
  });

  it('error rates always carry their denominator; 0 scorable is "—", never 0 %', () => {
    expect(errorRateText(6, 50, 0.12)).toBe('12 % (6 of 50 scorable)');
    expect(errorRateText(0, 0, null)).toBe('— (none scorable)');
    expect(errorRateText(null, null)).toBe('—');
    expect(ppDelta(0.18, 0.42)).toBe('+24 pp');
  });

  it('staleness: duration, stale flagged, a missing classification said so', () => {
    expect(stalenessText(miRecord())).toBe('5 min 00 s old');
    expect(stalenessText(miRecordStale())).toContain('stale');
    expect(stalenessText(miRecordNull())).toBe('no classification');
  });

  it('agreement: disagreement is info (a later view), all-agree is ok, none is neutral', () => {
    const a = agreementOf(miRecord().interpretations);
    expect(a.state.tone).toBe('info');
    expect(a.disagree).toBe(2);
    expect(a.byMethod.map((m) => m.method)).toEqual(['Hindsight', 'Reclassified', 'Operator']);
    expect(agreementOf([miInterpretation({ agreesWithRecord: true })]).state.tone).toBe('ok');
    expect(agreementOf([]).state.label).toBe('none yet');
    expect(agreementOf([miInterpretation({ agreesWithRecord: null })]).state.label).toBe(
      'not compared',
    );
  });

  it('string payloads are parsed tolerantly: malformed JSON is "not sent", never guessed', () => {
    expect(parseInputs(miRecord().inputsJson)?.adx).toBe(31.2);
    expect(parseInputs('{not json')).toBeNull();
    expect(parseDetails(miInterpretation().detailsJson)?.efficiencyRatio).toBe(0.18);
    expect(parseDimensions('[1,2]')).toBeNull();
    expect(parseDimensions('garbage')).toBeNull();
    const dims = parseDimensions(miRecord().dimensionsJson)!;
    expect(dims.map((d) => d.key)).toEqual([
      'direction',
      'volatility',
      'liquidity',
      'crossMarket',
      'events',
    ]);
    expect(dims.find((d) => d.key === 'crossMarket')!.valueText).toBe(
      'unknown: fewer than three symbols classified within coverage',
    );
    expect(dims.find((d) => d.key === 'liquidity')!.sourceText).toBe('rebuilt as-of');
    expect(dims.find((d) => d.key === 'direction')!.sourceText).toBe('captured');
    // a dimension the record lacks reads "not sent"
    expect(
      parseDimensions(miRecordNull().dimensionsJson)!.find((d) => d.key === 'events')!.valueText,
    ).toBe('not sent');
  });

  it('confusion: a 6 × 6 matrix, rows predicted, unknown keys kept as other', () => {
    const m = confusionMatrix({ ...miVersion().confusion, 'Foo->Trending': 2, odd: 1 });
    expect(m.cells[0][0]).toBe(20);
    expect(m.cells[0][1]).toBe(4);
    expect(m.cells[1][0]).toBe(2);
    expect(m.diagonal).toBe(44);
    expect(m.total).toBe(53);
    expect(m.other.map((o) => o.key).sort()).toEqual(['Foo->Trending', 'odd']);
    expect(confusionMatrix({}).total).toBe(0);
  });

  it('decline diagnoses are never red; DetectorError is info', () => {
    expect(declineState('DetectorError').tone).toBe('info');
    expect(declineState('StrategyFailure').tone).toBe('warn');
    expect(declineState('Indeterminate').label).toBe('Insufficient evidence');
    for (const d of ['DetectorError', 'StrategyFailure', 'Both', 'Indeterminate', 'NoDecline'])
      expect(declineState(d).tone).not.toBe('bad');
  });

  it('verdicts: BlindBetter is info (a result), EpisodeDependent warn, AwareBetter ok', () => {
    expect(verdictText('AwareBetter').tone).toBe('ok');
    expect(verdictText('BlindBetter').tone).toBe('info');
    expect(verdictText('EpisodeDependent').tone).toBe('warn');
    expect(verdictText(null).label).toBe('No verdict yet');
    expect(isActive('Queued')).toBe(true);
    expect(isActive('Completed')).toBe(false);
  });

  it('a comparison subject is the account, or the portfolio backtest run the engine sends as its own field (gap G7)', () => {
    expect(comparisonSubject(miComparison()).route).toEqual(['/trading-accounts', 7]);
    expect(comparisonSubject(miComparisonFailed()).route).toEqual(['/portfolio-backtests', 31]);
    expect(comparisonSubject({ tradingAccountId: null, portfolioBacktestRunId: null }).kind).toBe(
      'none',
    );
    // The policy is never parsed for the run any more.
    expect(comparisonSubject({ ...miComparisonFailed(), portfolioBacktestRunId: null }).kind).toBe(
      'none',
    );
    expect(allowedRows({ s42: ['Trending'] })).toEqual([
      { member: 's42', strategyId: 42, regimes: ['Trending'] },
    ]);
    expect(labelSourceText('point-in-time:Configurable/3#a')).toContain('reclassification');
  });

  it('the queue validator mirrors the engine: exactly one source, ≤ 400 days, ranges', () => {
    expect(validateQueue(form())).toEqual({});
    expect(validateQueue(form({ tradingAccountId: '' })).tradingAccountId).toBeTruthy();
    expect(validateQueue(form({ source: 'backtest' })).portfolioBacktestRunId).toBeTruthy();
    expect(validateQueue(form({ toUtc: '2026-11-30T00:00' })).window).toContain('after its start');
    expect(
      validateQueue(form({ fromUtc: '2025-01-01T00:00', toUtc: '2026-03-01T00:00' })).window,
    ).toContain('400 days');
    expect(validateQueue(form({ recognitionDelayBars: '101' })).recognitionDelayBars).toBeTruthy();
    expect(validateQueue(form({ minConfidence: '1.5' })).minConfidence).toBeTruthy();
    expect(validateQueue(form({ switchCostPerSwitch: '-1' })).switchCostPerSwitch).toBeTruthy();
    expect(validateQueue(form({ policyKind: 'explicit' })).allowed).toBeTruthy();
    expect(
      validateQueue(form({ policyKind: 'explicit', allowed: [{ member: '42', regimes: [] }] }))
        .allowed,
    ).toContain('s{strategyId}');
    // exactly one source is sent
    const body = queueBody(form({ tradingAccountId: '7', portfolioBacktestRunId: '31' }));
    expect(body.tradingAccountId).toBe(7);
    expect(body.portfolioBacktestRunId).toBeNull();
    expect(body.allowed).toBeNull();
    expect(body.fromUtc).toBe('2026-12-01T00:00:00.000Z');
    expect(
      queueBody(
        form({ policyKind: 'explicit', allowed: [{ member: 's42', regimes: ['Trending'] }] }),
      ).allowed,
    ).toEqual({ s42: ['Trending'] });
  });

  it('switched off is HTTP 503 / -503 (disabled, gap G5); -403 and HTTP 403 are refusals', () => {
    const off = queueFailure({
      data: null,
      status: false,
      message:
        'Market Intelligence is switched off for the organisation (Smx:MarketIntelligence:Enabled).',
      responseCode: '-503',
    });
    expect(off.status).toBe('disabled');
    expect(off.message).toContain('Smx:MarketIntelligence:Enabled');
    expect(
      queueFailure(
        new HttpErrorResponse({
          status: 503,
          error: { data: null, status: false, message: 'switched off', responseCode: '-503' },
        }),
      ).status,
    ).toBe('disabled');
    expect(
      queueFailure({ data: null, status: false, message: 'no', responseCode: '-403' }).status,
    ).toBe('forbidden');
    expect(
      queueFailure({
        data: null,
        status: false,
        message: 'Trading account not found',
        responseCode: '-14',
      }).status,
    ).toBe('notFound');
    expect(
      queueFailure({
        data: null,
        status: false,
        message: 'The window may span at most 400 days.',
        responseCode: '-11',
      }),
    ).toEqual({
      status: 'error',
      message: 'The window may span at most 400 days.',
    });
    expect(
      queueFailure(new HttpErrorResponse({ status: 403, statusText: 'Forbidden' })).status,
    ).toBe('forbidden');
  });

  it('strategy names come from the engine (gap G6): named, withheld, not found', () => {
    expect(strategyLabel(42, 'Breakout', 'named')).toBe('Breakout (#42)');
    expect(strategyLabel(42, null, 'withheld')).toBe('#42 · name withheld');
    expect(strategyLabel(42, null, 'notFound')).toBe('#42 · strategy not found');
    expect(strategyLabel(null, null, null)).toBeNull();
  });

  it('smxMarketActivity kinds map to the views they concern (gap G1); other kinds are not market kinds', () => {
    expect(isMarketKind('market.declineFlagged')).toBe(true);
    expect(isMarketKind('execution.routed')).toBe(false);
    expect(marketViewsOf('market.declineFlagged')).toEqual(['status', 'declines']);
    expect(marketViewsOf('market.comparisonCompleted')).toEqual(['status', 'comparisons']);
    expect(marketViewsOf('market.detectorErrorsJudged')).toContain('errors');
    expect(marketViewsOf('market.somethingNew')).toEqual([
      'status',
      'records',
      'errors',
      'declines',
      'comparisons',
    ]);
  });

  it('an idempotency key is made per open and bounded by the engine limit (gap G4)', () => {
    const a = newIdempotencyKey('mi-queue');
    const b = newIdempotencyKey('mi-queue');
    expect(a).not.toBe(b);
    expect(a.startsWith('mi-queue:')).toBe(true);
    expect(a.length).toBeLessThanOrEqual(120);
  });

  it('module off: which switch, the sentence, and unknown is not off', () => {
    expect(offReason(miStatus())!.off).toBe(false);
    expect(offReason(miStatusOff())!.switches).toEqual(['organisation', 'platform', 'capture']);
    expect(offReason(miStatusOrgOff())!.sentence).toContain('Smx:MarketIntelligence:Enabled');
    expect(offReason(miStatusCaptureOff())!.switches).toEqual(['capture']);
    expect(offReason(null)).toBeNull();
    expect(effectiveState(miStatus()).label).toBe('Recording');
    expect(effectiveState(miStatusOff()).label).toContain('Switched off by an operator');
    expect(effectiveState(null, true).label).toBe('Switch state unknown');
    expect(emptyWords(offReason(miStatusOff()), 'x').title).toBe('Switched off by an operator');
    expect(emptyWords(offReason(miStatus()), 'Who fills it.').message).toBe('Who fills it.');
    expect(emptyWords(null, 'Who fills it.').message).toContain('could not be read');
  });

  it('short versions keep kind and code version', () => {
    expect(shortVersion(MI_V2)).toBe(MI_V2);
    expect(shortVersion('Configurable/3#a1b2c3d4e5f6a7b8')).toBe('Configurable/3#a1b2c3d4…');
    expect(shortVersion(null)).toBe('—');
  });
});

describe('SX-2 charts', () => {
  it('error-rate bars label "6 of 50" and keep a not-scorable version out of 0 %', () => {
    const c = errorRateBars(miVersions(), false);
    expect(c.table.rows.find((r) => r[0] === MI_V2)![1]).toBe('12 % (6 of 50 scorable)');
    expect(c.table.rows.find((r) => r[0] === 'unversioned')![1]).toBe('— (none scorable)');
  });

  it('the interval is never drawn zero-width; a null interval draws nothing', () => {
    const r = miComparisonResult();
    expect(intervalForest(r.episodeInterval, r.leaveOneOut, 'USD', false)).not.toBeNull();
    expect(intervalForest(null, r.leaveOneOut, 'USD', false)).toBeNull();
    expect(intervalForest({ low: 1, high: 1, estimate: 1 }, null, 'USD', false)).toBeNull();
  });

  it('episodes in time order with the flipping one named; record bands one lane per consumer', () => {
    const e = episodeBars(miComparisonResult().episodes, 'EURUSD|H1|1', 'USD', false);
    expect(e.table.rows[0][2]).toContain('flips the sign');
    const b = recordBands([miRecord(), miRecordNull(), miRecordStale()], false);
    expect(b.table.rows.map((r) => r[2])).toContain('no classification');
    expect(b.table.rows.map((r) => r[3])).toContain('stale');
  });
});
