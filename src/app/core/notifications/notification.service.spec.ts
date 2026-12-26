import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { NotificationService } from './notification.service';

describe('NotificationService.stickyError', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('stays until dismissed, while an ordinary error times out', () => {
    const n = new NotificationService();
    n.error('gone soon');
    n.stickyError('close these by hand');
    n.stickyError('close these by hand');
    vi.advanceTimersByTime(3_600_000);
    expect(n.toasts().map((t) => t.message)).toEqual(['close these by hand']);
    n.dismiss(n.toasts()[0].id);
    expect(n.toasts()).toEqual([]);
  });
});
