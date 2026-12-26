import { describe, expect, it } from 'vitest';

import type { ManualTradePreview } from '../trading/manual-trading.types';
import { ocoMayStillWork } from './oco-failure';

const p = (over: Partial<ManualTradePreview> = {}) =>
  ({ canSubmit: true, entryAtMarket: false, ...over }) as ManualTradePreview;
const res = (
  message: string,
  data: { refusedLeg: number | null; previews: ManualTradePreview[] } | null,
  responseCode = '-11',
) => ({ message, responseCode, data: data && { group: null, message, ...data } });
const both = [p(), p()];

describe('ocoMayStillWork', () => {
  it.each([
    ['not valid', res('An OCO pair has exactly two legs.', null)],
    ['switched off', res('OCO pairs are switched off.', { refusedLeg: null, previews: [] })],
    ['leg 1 preview', res('x', { refusedLeg: 1, previews: [p({ canSubmit: false })] })],
    ['leg 2 preview', res('x', { refusedLeg: 2, previews: [p(), p({ canSubmit: false })] })],
    ['leg 2 at market', res('x', { refusedLeg: 2, previews: [p(), p({ entryAtMarket: true })] })],
    ['leg 1 refused when sent', res('x', { refusedLeg: 1, previews: both })],
  ])('nothing can be working: %s', (_, r) => expect(ocoMayStillWork(r)).toBeNull());

  it.each([
    'Leg 2 was refused: spread 2.1. Leg 1 was withdrawn again.',
    'The pair could not be linked; both legs were withdrawn.',
  ])('never repeats that an order was withdrawn: %s', (message) => {
    const text = ocoMayStillWork(res(message, { refusedLeg: null, previews: both }))!;
    expect(text).not.toContain('withdrawn');
    expect(text).toContain('may still be working');
    expect(text).toMatch(/spread 2\.1\.|could not be linked\./);
  });

  it('keeps the words of an engine that says the withdrawal failed', () =>
    expect(
      ocoMayStillWork(
        res('Leg 1 (signal 123) could not be withdrawn and may still be working', {
          refusedLeg: 2,
          previews: both,
        }),
      ),
    ).toContain('signal 123) could not be withdrawn'));

  it('an answer without details and an unexpected code is not taken as "nothing was sent"', () =>
    expect(ocoMayStillWork(res('Something went wrong', null, '-99'))).toContain('or both'));
});
