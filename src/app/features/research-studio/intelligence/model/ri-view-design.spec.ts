import { describe, expect, it } from 'vitest';

import {
  agreementState,
  checkOutcome,
  dispositionState,
  independenceWords,
  objectRows,
  passTitle,
  passWords,
  stringsOf,
  targetText,
} from './ri-view-design';

describe('ri-view-design — design and critique words', () => {
  it('names passes the way the page reads them', () => {
    expect(passWords('Blind')).toBe('Blind (pass 1)');
    expect(passTitle('Challenge')).toBe('Pass 2 — challenge');
    expect(independenceWords('DifferentModel')).toBe('Different model');
    expect(independenceWords(null)).toBe('not recorded');
  });

  it('a blocking disposition carries its consequence', () => {
    expect(dispositionState('Withheld')).toEqual(
      expect.objectContaining({
        tone: 'bad',
        label: 'Withheld',
        hint: 'Blocks the recommendation.',
      }),
    );
    expect(dispositionState('Cleared').tone).toBe('ok');
    expect(agreementState(null).tone).toBe('neutral');
    expect(agreementState(false).tone).toBe('warn');
  });

  it('a check outcome separates not run, invalidates, demonstrated', () => {
    expect(checkOutcome({ ran: false }).label).toBe('not run');
    expect(checkOutcome({ ran: true, invalidates: true }).tone).toBe('bad');
    expect(checkOutcome({ ran: true, demonstrated: false }).label).toBe('not demonstrated');
    expect(checkOutcome({ ran: true, demonstrated: true }).tone).toBe('ok');
  });

  it('reads documents without dropping anything', () => {
    expect(objectRows({ data: 'available', n: 2, o: { a: 1 }, x: null })).toEqual([
      { key: 'Data', value: 'available' },
      { key: 'N', value: '2' },
      { key: 'O', value: '{"a":1}' },
      { key: 'X', value: 'not recorded' },
    ]);
    expect(stringsOf(['a', 1])).toEqual(['a', '1']);
    expect(stringsOf(null)).toEqual([]);
    expect(targetText(0.9)).toBe('90 %');
    expect(targetText(null)).toBe('not sent');
  });
});
