import { DestroyRef } from '@angular/core';

import { MI_POLL_MS } from '../model/market-logic';

/**
 * Pages are kept current by `smxMarketActivity` (gap G1, `market-activity.service.ts`). This poll is the comparison
 * list's and detail's fallback while one is Queued or Running: every 10 s, only while the tab is visible — a missed push
 * then only delays the change.
 */
export class VisiblePoll {
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(
    private readonly tick: () => void,
    destroyRef: DestroyRef,
    private readonly every = MI_POLL_MS,
  ) {
    destroyRef.onDestroy(() => this.stop());
  }

  /** Poll while `active` is true; stop as soon as it is false. */
  set(active: boolean): void {
    if (active && !this.timer) {
      this.timer = setInterval(() => {
        if (typeof document === 'undefined' || document.visibilityState !== 'hidden') this.tick();
      }, this.every);
    } else if (!active) this.stop();
  }

  get running(): boolean {
    return this.timer !== null;
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}
