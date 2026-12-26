import { HttpErrorResponse } from '@angular/common/http';
import { describe, expect, it } from 'vitest';

import { ApiError } from '@core/api/api.types';
import {
  flattenCardOutcome,
  flattenFailure,
  flattenOutcome,
  flattenQueued,
  flattenTone,
  isFlattenPath,
} from './flatten-outcome';

const LIST =
  'Emergency flatten of trading account 17 ran but is INCOMPLETE: 1 position close(s) QUEUED. NOT QUEUED (1): account 17 (login 123456) EURUSD position 6724: no usable ticket';
const env = (status: boolean, responseCode: string, message: string | null) => ({
  data: status,
  status,
  responseCode,
  message,
});
const PATH = '/api/v1/lascodia-trading-engine/admin/emergency-flatten/account/17';

describe('flatten outcome', () => {
  it('a success asks the person to check MT5 and never claims closure', () => {
    // An engine without -206 may word its own success as closed: that text is not repeated.
    const o = flattenOutcome('the organisation', env(true, '00', '3 positions closed.'));
    expect(o).toEqual(flattenQueued('the organisation'));
    expect(o.kind).toBe('queued');
    expect(o.message).toContain('close requests sent');
    expect(o.message).toContain('check in MT5 that the account is flat');
    expect(o.message).not.toMatch(/positions? (are |were )?closed/i);
  });

  it('a success whose kill switch failed is an error', () => {
    const said =
      'Emergency flatten of trading account 17 executed: 2 position close(s) QUEUED — queued, not confirmed closed: check MT5. Its kill switch could not be engaged, engage it by hand.';
    const o = flattenOutcome('account 17', env(true, '00', said));
    expect(o.kind).toBe('notHalted');
    expect(flattenTone(o)).toBe('error');
    expect(o.message).toContain('KILL SWITCH IS NOT ENGAGED');
    expect(o.message).toContain(said);
    // The same words in an incomplete answer reach the person too.
    expect(flattenOutcome('account 17', env(false, '-206', said)).message).toContain(said);
    expect(flattenTone(flattenOutcome('x', env(true, '00', 'Done.')))).toBe('warning');
    const fine = said.replace(' Its kill switch could not be engaged, engage it by hand.', '');
    expect(flattenOutcome('account 17', env(true, '00', fine))).toMatchObject({ kind: 'queued' });
    expect(flattenOutcome('account 17', env(true, '00', fine)).message).toContain('2 position');
  });

  it('-206 is incomplete and shows the engine’s list as sent', () => {
    for (const e of [
      env(false, '-206', LIST),
      new ApiError('-206', LIST, env(false, '-206', LIST)),
    ]) {
      const o = flattenFailure('account 17', e);
      expect(o.kind).toBe('incomplete');
      expect(o.message).toContain('Close by hand in MT5');
      expect(o.message).toContain(LIST);
    }
    expect(flattenFailure('account 17', env(false, '-206', null)).message).toContain(
      'check every position',
    );
  });

  it.each([
    ['no connection', new HttpErrorResponse({ status: 0 })],
    ['a gateway timeout', new HttpErrorResponse({ status: 504, error: '<html>' })],
    [
      'a server fault with an envelope',
      new HttpErrorResponse({ status: 500, error: env(false, '-99', 'Boom') }),
    ],
    ['an empty answer', new ApiError('UNKNOWN', 'Request failed', env(false, '', null))],
    ['nothing at all', null],
  ])('%s is unknown, never "not started"', (_, err) => {
    const o = flattenFailure('account 17', err);
    expect(o.kind).toBe('unknown');
    expect(o.message).toContain('may have run in part');
  });

  it('another refusal is a clear error in the engine’s words', () => {
    const http = new HttpErrorResponse({ status: 403, error: env(false, '-403', 'Not yours.') });
    expect(flattenFailure('account 17', http)).toEqual({
      kind: 'refused',
      message: 'Flatten of account 17 was refused: Not yours.',
    });
    expect(flattenFailure('x', env(false, '-14', 'Account not found.')).kind).toBe('refused');
    expect(flattenFailure('x', new HttpErrorResponse({ status: 404 })).message).toContain(
      'HTTP 404',
    );
  });
});

describe('assistant cards that ran a flatten', () => {
  const card = (status: string, result: unknown, path = PATH) =>
    flattenCardOutcome(path, status, typeof result === 'string' ? result : JSON.stringify(result));

  it('knows a flatten by path or operation id', () => {
    expect(isFlattenPath(PATH)).toBe(true);
    expect(isFlattenPath('/admin/ea/all/flatten')).toBe(true);
    expect(isFlattenPath('EmergencyFlatten · FlattenTenant')).toBe(true);
    expect(isFlattenPath('/position/7/close')).toBe(false);
    expect(isFlattenPath(null)).toBe(false);
  });

  it('reads the envelope inside the recorded result', () => {
    expect(card('Confirmed', { httpStatus: 200, body: env(true, '00', 'ok') })?.kind).toBe(
      'queued',
    );
    const o = card('Failed', { httpStatus: 200, body: env(false, '-206', LIST) });
    expect(o?.kind).toBe('incomplete');
    expect(o?.message).toContain(LIST);
    expect(card('Failed', { httpStatus: 403, body: env(false, '-403', 'No.') })?.kind).toBe(
      'refused',
    );
    expect(card('Failed', { httpStatus: 0, body: null })?.kind).toBe('unknown');
    expect(card('Unknown', { message: 'No receipt.' })?.kind).toBe('unknown');
  });

  it('a result cut short still tells an incomplete flatten from an unknown one', () => {
    expect(card('Failed', '{"httpStatus":200,"body":{"responseCode":"-206","mess')?.kind).toBe(
      'incomplete',
    );
    expect(card('Confirmed', '{"httpStatus":200,"bo')?.kind).toBe('unknown');
  });

  it('a card refused before it was sent says so', () => {
    expect(card('Failed', { error: 'proposal had no path' })).toEqual({
      kind: 'refused',
      message: 'The flatten was not sent: proposal had no path',
    });
  });

  it('says nothing for other cards, or while nothing ran', () => {
    expect(
      card('Confirmed', { httpStatus: 200, body: env(true, '00', 'ok') }, '/order/1/cancel'),
    ).toBeNull();
    for (const s of ['Pending', 'Dismissed', 'Executing', 'SentForApproval'])
      expect(card(s, { message: 'x' })).toBeNull();
    expect(flattenCardOutcome(PATH, 'Confirmed', null)).toBeNull();
  });
});
