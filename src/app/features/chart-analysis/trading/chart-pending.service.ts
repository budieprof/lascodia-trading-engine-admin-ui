import { Injectable, signal } from '@angular/core';

import type { PendingChange } from './position-lines';

/**
 * The changes the chart sent and has not settled (waiting for the EA, timed out, or held after an unknown outcome),
 * published by the chart's trading layer so the price ladder does not send a second change for the same order.
 */
@Injectable({ providedIn: 'root' })
export class ChartPendingService {
  readonly pending = signal<readonly PendingChange[]>([]);
}
