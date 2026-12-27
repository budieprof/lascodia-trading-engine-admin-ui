import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';

import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { setStorageIdentity } from '@core/storage/app-storage';
import { ensureTestBed } from '@core/testing/zoneless-test-bed';

import { ManualTradingService, SubmissionNotSent } from './manual-trading.service';
import type { ManualTradeRequest, OcoCreateRequest } from './manual-trading.types';

ensureTestBed();

const ENDPOINT = 'http://test/api/v1/lascodia-trading-engine/order/oco';
const UUID = /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i;
const WHO = { userKey: 'u8', tenantId: 71 };

const leg = (direction: 'Buy' | 'Sell', entryPrice: number): ManualTradeRequest => ({
  tradingAccountId: 17,
  symbol: 'EURUSD',
  direction,
  mode: 'Live',
  entryPrice,
  stopLoss: direction === 'Buy' ? entryPrice - 0.003 : entryPrice + 0.003,
  takeProfit: null,
});
const pair = (sellAt = 1.1): OcoCreateRequest => ({
  accountId: 17,
  legs: [leg('Buy', 1.095), leg('Sell', sellAt)],
});
const no = (responseCode: string, data: unknown = null) => ({
  status: false,
  responseCode,
  message: 'x',
  data,
});
const made = {
  status: true,
  responseCode: '00',
  message: 'x',
  data: { group: { id: 12 }, refusedLeg: null, previews: [], message: 'OCO 12' },
};

describe('the submission ID of an OCO pair', () => {
  let http: HttpTestingController;
  const error = vi.fn();
  const post = (request = pair()) => {
    TestBed.inject(ManualTradingService).createOco(request).subscribe({ error });
    const req = http.expectOne(ENDPOINT);
    return { req, id: req.request.body.submissionId as string };
  };

  beforeEach(() => {
    localStorage.clear();
    setStorageIdentity(WHO);
    error.mockClear();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: 'http://test' } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => {
    http.verify();
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('is sent with the pair as it was given', () => {
    const { req, id } = post();
    expect(id).toMatch(UUID);
    expect(req.request.body).toEqual({ ...pair(), submissionId: id });
    req.flush(made);
  });

  it.each([
    ['a lost answer', null],
    ['an order not confirmed gone', no('-206', { previews: [] })],
    ['a first attempt still open', no('-409-submission')],
    ['an ID the engine knows for another pair', no('-409-ticket')],
    ['a hold without its approval', no('-202-approval')],
    ['a success that names no pair', { ...made, data: null }],
  ])('is kept after %s: the repeat carries the same one', (_, answer) => {
    const first = post();
    if (answer) first.req.flush(answer);
    else first.req.error(new ProgressEvent('error'));
    const repeat = post();
    expect(first.id).toMatch(UUID);
    expect(repeat.id).toBe(first.id);
    repeat.req.flush(made);
  });

  it.each([
    ['the pair was made', made],
    ['it was refused', no('-11')],
    ['it failed and nothing is left of it', no('-500', { previews: [] })],
    ['it waits for approval', no('-202-approval', { approvalId: 73 })],
  ])('is new once %s', (_, answer) => {
    const first = post();
    first.req.flush(answer);
    const next = post();
    expect(next.id).toMatch(UUID);
    expect(next.id).not.toBe(first.id);
    next.req.flush(made);
  });

  it('stays the same when only the kind of a leg changed: never a second pair', () => {
    const kinds = (kind: 'Limit' | 'Stop'): OcoCreateRequest => ({
      accountId: 17,
      legs: [{ ...leg('Buy', 1.095), expectedEntryType: kind }, leg('Sell', 1.1)],
    });
    const first = post(kinds('Limit'));
    first.req.error(new ProgressEvent('error'));
    const repeat = post(kinds('Stop'));
    expect(repeat.req.request.body.legs[0].expectedEntryType).toBe('Stop');
    expect(repeat.id).toBe(first.id);
    repeat.req.flush(made);
  });

  it('belongs to exactly this pair, person and organisation', () => {
    const first = post();
    const others = [post(pair(1.1001))];
    setStorageIdentity({ ...WHO, tenantId: 72 });
    others.push(post());
    setStorageIdentity({ ...WHO, userKey: 'u9' });
    others.push(post());
    expect(new Set([first.id, ...others.map((o) => o.id)]).size).toBe(4);
    [first, ...others].forEach((o) => o.req.flush(made));
  });

  it('nothing is sent when the browser cannot keep it', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('blocked', 'QuotaExceededError');
    });
    TestBed.inject(ManualTradingService).createOco(pair()).subscribe({ error });
    http.expectNone(ENDPOINT);
    expect(error.mock.calls[0][0]).toBeInstanceOf(SubmissionNotSent);
  });
});
