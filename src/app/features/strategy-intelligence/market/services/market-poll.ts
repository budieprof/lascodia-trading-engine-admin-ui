import { DestroyRef } from '@angular/core';

import { MI_POLL_MS } from '../model/market-logic';

/**
 * SX-2 has NO realtime event (engine gap G1: no `smxMarketActivity`, no SX-2 history kind) — nothing to add to
 * `REALTIME_EVENTS`. The comparison list and detail poll every 10 s ONLY while a comparison is Queued or Running, and
 * only while the tab is visible; every other page reads on open and on Refresh.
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
