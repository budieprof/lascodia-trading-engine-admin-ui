/**
 * Chart live v2 (item 3): the chart catches up AT ONCE after anything that may have made it miss pushes — the trading
 * hub (prices, trade events) or the scripting hub (indicator frames) reconnecting, or the tab showing again after it was
 * hidden (browsers throttle a hidden tab's timers and sockets). Before this, a reconnect re-joined the price rooms but
 * the forming bar kept whatever it had until the minute resync, and a tab shown again re-read it only if a whole minute
 * had passed.
 *
 * Triggers that arrive together (a laptop waking: the tab shows AND both hubs reconnect) collapse into one catch-up
 * after {@link CATCH_UP_SETTLE_MS}; a trigger while the tab is hidden waits until it shows. Plain TypeScript with the
 * browser behind {@link CatchUpEnv}, tested with a fake clock.
 */
export interface CatchUpEnv {
  hidden(): boolean;
  /** Subscribe to visibility changes; returns the unsubscribe. */
  onVisibility(fn: () => void): () => void;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

/** What set a catch-up off (the page does the same work for each; kept for tests and logs). */
export type CatchUpReason = 'trading-reconnected' | 'scripting-reconnected' | 'visible';

export const CATCH_UP_SETTLE_MS = 300;

export function browserCatchUpEnv(): CatchUpEnv {
  return {
    hidden: () => typeof document !== 'undefined' && document.hidden,
    onVisibility: (fn) => {
      if (typeof document === 'undefined') return () => undefined;
      document.addEventListener('visibilitychange', fn);
      return () => document.removeEventListener('visibilitychange', fn);
    },
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
  };
}

export class ChartCatchUp {
  private timer: unknown = null;
  private readonly reasons = new Set<CatchUpReason>();
  private wasHidden: boolean;
  private readonly unsubscribe: () => void;
  private disposed = false;

  constructor(
    private readonly env: CatchUpEnv,
    private readonly run: (reasons: ReadonlySet<CatchUpReason>) => void,
    private readonly interrupt?: () => void,
    /** Capture feed time on the event, before the settle delay can cross a minute. */
    private readonly wake?: () => void,
  ) {
    this.wasHidden = env.hidden();
    this.unsubscribe = env.onVisibility(() => this.onVisibility());
  }

  /** The scheduler can see the tab first on visibilitychange. In that
   * listener the return still counts, even before we arm its timer. */
  get settling(): boolean {
    return !this.disposed && (this.wasHidden || this.timer !== null) && !this.env.hidden();
  }

  /** A hub came back: what it pushed meanwhile is lost. */
  reconnected(hub: 'trading' | 'scripting'): void {
    if (this.disposed) return;
    this.interrupt?.();
    this.request(hub === 'trading' ? 'trading-reconnected' : 'scripting-reconnected');
  }

  dispose(): void {
    this.disposed = true;
    if (this.timer !== null) this.env.clearTimeout(this.timer);
    this.timer = null;
    this.unsubscribe();
  }

  private onVisibility(): void {
    const hidden = this.env.hidden();
    if (hidden) {
      this.interrupt?.();
      this.wasHidden = true;
      return;
    }
    if (this.wasHidden) {
      this.wasHidden = false;
      this.request('visible');
    } else if (this.reasons.size > 0) {
      this.arm();
    }
  }

  private request(reason: CatchUpReason): void {
    if (this.disposed) return;
    this.reasons.add(reason);
    // Hidden: held — showing the tab is a trigger of its own and runs it then.
    if (this.env.hidden()) {
      this.wasHidden = true;
      return;
    }
    this.wake?.();
    this.arm();
  }

  private arm(): void {
    if (this.timer !== null) return;
    this.timer = this.env.setTimeout(() => {
      this.timer = null;
      if (this.disposed || this.env.hidden() || this.reasons.size === 0) return;
      const reasons = new Set(this.reasons);
      this.reasons.clear();
      this.run(reasons);
    }, CATCH_UP_SETTLE_MS);
  }
}
