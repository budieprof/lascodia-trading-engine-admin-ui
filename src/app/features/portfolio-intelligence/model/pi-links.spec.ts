import { describe, expect, it } from 'vitest';

import { WITHHELD, linkStateOf } from './pi-availability';

describe('link states beside an id (engine 5381633de, ResearchLinkStates)', () => {
  it('the engine state decides: linked / withheld / none', () => {
    expect(linkStateOf(12, 'linked')).toBe('linked');
    expect(linkStateOf(null, 'withheld')).toBe('withheld');
    expect(linkStateOf(null, 'none')).toBe('none');
    expect(WITHHELD).toBe('hidden from you');
  });

  it('an older engine without the field: an id is linked, a null id cannot be told apart (unknown)', () => {
    expect(linkStateOf(12, undefined)).toBe('linked');
    expect(linkStateOf(null, undefined)).toBe('unknown');
    expect(linkStateOf(null, 'gibberish')).toBe('unknown');
  });

  it('"linked" without an id is inconsistent and is never drawn as a link', () => {
    expect(linkStateOf(null, 'linked')).toBe('unknown');
  });
});
