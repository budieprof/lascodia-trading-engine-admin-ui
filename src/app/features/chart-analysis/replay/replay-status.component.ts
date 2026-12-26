import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { utcStamp, type ReplayStatus } from './replay-status';

/**
 * The replay strip (C23): the SIMULATION badge, the replay clock, the last closed bar, the speed and where the head's
 * prices come from. Shown first in the replay panel, and small enough to sit over the chart pane (no controls, so it
 * can never be mistaken for a trading control).
 */
@Component({
  selector: 'app-replay-status',
  host: { '[class.overlay]': 'overlay()' },
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (status(); as s) {
      <div
        class="rs"
        role="status"
        aria-live="off"
        aria-label="Replay status"
        data-testid="replay-status"
      >
        <span class="rs-badge" [title]="s.badgeTitle" data-testid="replay-badge">{{
          s.badge
        }}</span>
        <span class="rs-item" title="The replay clock: nothing after this instant is shown">
          <span class="rs-k">Clock</span>
          <span class="rs-v" data-testid="replay-clock">{{ clockText() }}</span>
        </span>
        <span class="rs-item" title="Open time of the last closed bar in this pane">
          <span class="rs-k">Last closed</span>
          <span class="rs-v" data-testid="replay-last-closed">{{ lastClosedText() }}</span>
        </span>
        <span class="rs-item">
          <span class="rs-k">Speed</span>
          <span class="rs-v" data-testid="replay-speed">{{ s.speedText }}</span>
        </span>
        <span
          class="rs-item rs-src"
          [class.rs-recon]="!linkedResolution() && s.source === 'reconstructed'"
          [class.rs-ticks]="!linkedResolution() && s.source === 'ticks'"
          [title]="
            linkedResolution()
              ? 'Only completed bars through the shared replay clock are shown'
              : s.sourceTitle
          "
        >
          <span class="rs-k">Source</span>
          <span class="rs-v" data-testid="replay-source">{{
            linkedResolution() ? 'Whole ' + linkedResolution() + ' bars · linked' : s.sourceText
          }}</span>
        </span>
      </div>
    }
  `,
  styles: `
    :host {
      display: block;
    }
    :host(.overlay) {
      grid-area: 2 / 1;
      min-width: 0;
      position: relative;
      z-index: 6;
      pointer-events: none;
      color: var(--text-primary);
      background: var(--rk-surface);
      border-top: 1px solid var(--rk-hairline);
    }
    :host(.overlay) .rs {
      gap: 2px 8px;
      padding: 3px 6px;
      overflow-wrap: anywhere;
    }
    .rs {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 4px 12px;
      padding: 3px 10px;
      font-size: 12px;
      font-variant-numeric: tabular-nums;
    }
    .rs-badge {
      padding: 1px 7px;
      border-radius: 4px;
      background: var(--warning, #f57c00);
      color: var(--rk-surface);
      font-weight: 700;
      letter-spacing: 0.06em;
    }
    .rs-item {
      display: inline-flex;
      gap: 4px;
      align-items: baseline;
    }
    .rs-k {
      color: var(--text-secondary);
    }
    .rs-v {
      font-weight: 600;
    }
    .rs-recon .rs-v {
      border-bottom: 1px dashed currentColor;
    }
    .rs-ticks .rs-v {
      border-bottom: 1px solid currentColor;
    }
  `,
})
export class ReplayStatusComponent {
  readonly status = input<ReplayStatus | null>(null);
  readonly overlay = input(false);
  /** Linked panes share the replay clock but only render their own closed bars. */
  readonly linkedResolution = input<string | null>(null);
  readonly linkedClosedMs = input<number | null>(null);
  /** How the page prints an instant on the chart's clock; default UTC. `precise`: to the millisecond (ticks). */
  readonly formatTime = input<((ms: number, precise: boolean) => string) | null>(null);

  readonly clockText = computed(() =>
    this.stamp(this.status()?.clockMs ?? null, this.status()?.source === 'ticks'),
  );
  readonly lastClosedText = computed(() =>
    this.stamp(
      this.linkedResolution() ? this.linkedClosedMs() : (this.status()?.lastClosedMs ?? null),
      false,
    ),
  );

  private stamp(ms: number | null, precise: boolean): string {
    if (ms === null) return 'not known';
    return (this.formatTime() ?? utcStamp)(ms, precise);
  }
}
