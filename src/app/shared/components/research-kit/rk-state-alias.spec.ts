import { describe, expect, it } from 'vitest';

import { RK_HIDDEN_OR_MISSING, rkHiddenMessage, rkStatusOf, rkWithHidden } from './rk-state-alias';

describe('rk-state-alias (kit v4: one copy of the panel ↔ rk-state aliases)', () => {
  it('words a not-found as hidden-or-missing, and only a not-found', () => {
    expect(rkHiddenMessage('investigation')).toBe(
      `This investigation is ${RK_HIDDEN_OR_MISSING}.`,
    );
    expect(rkWithHidden({ status: 'notFound', data: null, message: 'x' }, 'stop').message).toBe(
      'This stop is hidden from you or does not exist.',
    );
    const err = { status: 'error', data: null, message: 'boom' };
    expect(rkWithHidden(err, 'stop')).toBe(err);
  });

  it('maps a panel state to an rk-state status: idle/ready render nothing, not-found reads hidden', () => {
    expect(rkStatusOf(null)).toBeNull();
    expect(rkStatusOf({ status: 'idle' })).toBeNull();
    expect(rkStatusOf({ status: 'ready' })).toBeNull();
    expect(rkStatusOf({ status: 'notFound' })).toBe('hidden');
    expect(rkStatusOf({ status: 'notFound' }, { notFoundAs: 'notFound' })).toBe('notFound');
    expect(rkStatusOf({ status: 'disabled' })).toBe('disabled');
  });
});
