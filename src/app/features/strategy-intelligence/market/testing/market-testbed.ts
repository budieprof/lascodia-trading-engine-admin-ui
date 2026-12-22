import type { Type } from '@angular/core';

import { RkMiniChartComponent } from '@shared/components/research-kit';
import { ok } from '@features/portfolio-intelligence/testing/pi-fixtures';
import {
  setupPiAsync,
  type PiSetup,
  type PiSetupOptions,
} from '@features/portfolio-intelligence/testing/pi-testbed';

import { MarketStatusStore } from '../services/market-status.store';
import type { MarketIntelligenceStatus } from '../types/market.types';

import { MI_URL } from './market-fixtures';

/**
 * One TestBed for every SX-2 page spec: the PI testbed (http, auth with the given permissions, route params / query),
 * the area's status store as the shell provides it, and the real chart card swapped for the stub (no canvas in jsdom).
 * Flush the store's `GET status` with `flushStatus` (or pass `status: null` to leave it unanswered).
 */
export async function setupMi<T>(
  component: Type<T>,
  o: PiSetupOptions & { status?: MarketIntelligenceStatus | null } = {},
): Promise<PiSetup<T>> {
  const s = await setupPiAsync(
    component,
    { permissions: ['smx.read'], ...o, providers: [MarketStatusStore, ...(o.providers ?? [])] },
    [RkMiniChartComponent],
  );
  if (o.status !== null && o.status !== undefined) flushStatus(s, o.status);
  return s;
}

export function flushStatus<T>(s: PiSetup<T>, status: MarketIntelligenceStatus): void {
  s.http.expectOne(`${MI_URL}/status`).flush(ok(status));
}

/** The buttons of the open confirm dialog. */
export const dialogButton = (el: HTMLElement, text: string) =>
  [...el.ownerDocument.querySelectorAll('.dialog button')].find(
    (b) => b.textContent?.trim() === text,
  ) as HTMLButtonElement | undefined;
