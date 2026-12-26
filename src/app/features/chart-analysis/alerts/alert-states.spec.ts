import { describe, expect, it } from 'vitest';

import {
  FireDeduper,
  alertState,
  alertStateHint,
  alertStateLabel,
  fireFailed,
  latestFires,
} from './alert-states';
import type { ChartAlertDeliveryDto, ChartAlertFireDto } from './chart-alerts.types';

const NOW = Date.parse('2026-12-25T12:00:00Z');
const delivery = (status: ChartAlertDeliveryDto['status']): ChartAlertDeliveryDto => ({
  channel: 'InApp',
  status,
  attempts: 1,
  lastError: null,
  deliveredAt: null,
});
const fire = (
  id: number,
  alertId: number,
  at: string,
  statuses: ChartAlertDeliveryDto['status'][],
) =>
  ({
    id,
    chartAlertId: alertId,
    firedAtUtc: at,
    deliveries: statuses.map(delivery),
  }) as ChartAlertFireDto;

describe('alert states (P1-E / C22)', () => {
  it('maps the engine status and expiry to armed, triggered, muted and expired', () => {
    expect(alertState({ status: 'Active', expiresAtUtc: null }, NOW, null)).toBe('armed');
    expect(alertState({ status: 'Triggered', expiresAtUtc: null }, NOW, null)).toBe('triggered');
    expect(alertState({ status: 'Paused', expiresAtUtc: null }, NOW, null)).toBe('muted');
    expect(alertState({ status: 'Expired', expiresAtUtc: null }, NOW, null)).toBe('expired');
    // Past its expiry before the engine's sweep marks it.
    expect(alertState({ status: 'Active', expiresAtUtc: '2026-12-25T11:59:00Z' }, NOW, null)).toBe(
      'expired',
    );
  });

  it('calls an alert failed when its newest fire reached no channel', () => {
    const failed = fire(1, 9, '2026-12-25T11:00:00Z', ['Failed', 'Skipped']);
    expect(fireFailed(failed)).toBe(true);
    expect(fireFailed(fire(1, 9, 'x', ['Failed', 'Delivered']))).toBe(false);
    expect(fireFailed(fire(1, 9, 'x', ['Skipped']))).toBe(false);
    expect(alertState({ status: 'Active', expiresAtUtc: null }, NOW, failed)).toBe('failed');
    expect(alertStateLabel('failed')).toBe('Failed to deliver');
    expect(alertStateHint('armed')).toBeNull();
    expect(alertStateHint('triggered')).toMatch(/Resume/);
  });

  it('keeps each alert’s newest fire', () => {
    const map = latestFires([
      fire(1, 9, '2026-12-25T10:00:00Z', ['Delivered']),
      fire(2, 9, '2026-12-25T11:00:00Z', ['Failed']),
      fire(3, 8, '2026-12-25T09:00:00Z', ['Delivered']),
    ]);
    expect(map.get(9)?.id).toBe(2);
    expect(map.get(8)?.id).toBe(3);
  });

  it('handles a redelivered fire push once, and forgets the oldest past its capacity', () => {
    const d = new FireDeduper(2);
    const p = (fireId: number) => ({
      source: 'price' as const,
      alertId: 9,
      fireId,
      firedAtUtc: 'x',
    });
    expect(d.first(p(1))).toBe(true);
    expect(d.first(p(1))).toBe(false);
    expect(d.first(p(2))).toBe(true);
    expect(d.first(p(3))).toBe(true);
    expect(d.first(p(1))).toBe(true);
  });
});
