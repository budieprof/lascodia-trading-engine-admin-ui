import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';

import { utcStamp } from '@shared/components/research-kit';

/**
 * "Could not refresh" bar (research-ui-kit §9 "Error"): a QUIET refresh (push, poll, Refresh) that fails keeps the rows
 * on screen and says so here, with the engine's words, when the shown data was read, and Retry. A failure never looks
 * like current data.
 */
@Component({
  selector: 'app-ri-stale',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (message()) {
      <p class="stale" role="status" [attr.data-testid]="testId()">
        <span class="g" aria-hidden="true">▲</span>
        <span
          ><strong>Could not refresh.</strong> {{ message() }}
          @if (readAt()) {
            Showing what was read {{ stamp(readAt()) }}.
          }</span
        >
        <button type="button" class="btn btn-sm" (click)="retry.emit()">Retry</button>
      </p>
    }
  `,
  styles: [
    `
      .stale {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 6px 10px;
        margin: 0 0 8px;
        padding: 6px 10px;
        border-radius: 8px;
        border-left: 3px solid var(--rk-tone-warn);
        background: color-mix(in srgb, var(--rk-tone-warn) var(--rk-tint, 11%), transparent);
        font-size: 12.5px;
      }
      .stale > span:nth-child(2) {
        flex: 1 1 240px;
        min-width: 0;
      }
      .g {
        color: var(--rk-tone-warn);
        font-size: 10px;
      }
    `,
  ],
})
export class RiStaleComponent {
  readonly message = input<string | null>(null);
  readonly readAt = input<string | null | undefined>(null);
  readonly testId = input('ri-stale');
  readonly retry = output<void>();

  stamp(iso: string | null | undefined): string {
    return utcStamp(iso);
  }
}
