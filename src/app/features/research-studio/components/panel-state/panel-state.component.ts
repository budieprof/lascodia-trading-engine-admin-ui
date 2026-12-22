import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';

import { FAILURE_HEADLINE, type PanelState } from '../../model/panel-state';

/**
 * The non-ready states of a Studio panel, each distinct: loading (polite status), empty (a successful read with
 * nothing in it), and the failures — error, forbidden, not found / not visible, disabled by an operator — as an alert
 * with the engine's own words and a Retry button. Renders nothing for `idle` and `ready`: the panel shows its data.
 */
@Component({
  selector: 'app-rs-panel-state',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @switch (state().status) {
      @case ('loading') {
        <p class="ps ps--loading" role="status" aria-live="polite" data-testid="rs-panel-loading">
          <span class="spin" aria-hidden="true"></span>{{ loadingText() }}
        </p>
      }
      @case ('empty') {
        <p class="ps ps--empty" role="status" data-testid="rs-panel-empty">{{ emptyText() }}</p>
      }
      @default {
        @if (failure(); as f) {
          <div
            class="ps ps--fail"
            [class]="'ps ps--fail ps--' + state().status"
            role="alert"
            [attr.data-testid]="'rs-panel-' + state().status"
          >
            <strong>{{ f }}</strong>
            @if (state().message) {
              <span> — {{ state().message }}</span>
            }
            @if (retryable()) {
              <button type="button" class="btn btn-sm" (click)="retry.emit()">Retry</button>
            }
          </div>
        }
      }
    }
  `,
  styles: [
    `
      /* Research kit v2: the same family as rk-state — empty is dashed, refusals carry a tone rule. */
      .ps {
        margin: 6px 0;
        padding: 8px 12px;
        border-radius: 8px;
        font-size: 13px;
        display: flex;
        flex-wrap: wrap;
        gap: 6px 8px;
        align-items: center;
      }
      .ps--loading {
        color: var(--text-secondary);
        padding-left: 0;
      }
      .ps--empty {
        color: var(--text-secondary);
        border: 1px dashed var(--rk-hairline-strong, var(--border));
        background: var(--rk-surface-sunken, transparent);
      }
      .ps--fail {
        border: 1px solid var(--rk-hairline, var(--border));
        border-left-width: 3px;
        background: var(--rk-surface-sunken, var(--bg-secondary));
      }
      .ps--error {
        border-left-color: var(--rk-tone-bad, var(--loss));
        background: color-mix(in srgb, var(--rk-tone-bad, var(--loss)) 6%, transparent);
      }
      .ps--notFound {
        border-style: dashed;
        border-left-style: solid;
        border-left-color: var(--rk-tone-hidden, var(--text-tertiary));
      }
      .ps--forbidden,
      .ps--disabled {
        border-left-color: var(--rk-tone-warn, var(--warning));
        background: color-mix(in srgb, var(--rk-tone-warn, var(--warning)) 6%, transparent);
      }
      .spin {
        width: 0.8rem;
        height: 0.8rem;
        border: 2px solid currentColor;
        border-right-color: transparent;
        border-radius: 50%;
        animation: rs-spin 0.8s linear infinite;
      }
      @keyframes rs-spin {
        to {
          transform: rotate(360deg);
        }
      }
      @media (prefers-reduced-motion: reduce) {
        .spin {
          animation: none;
        }
      }
    `,
  ],
})
export class PanelStateComponent {
  readonly state = input.required<PanelState<unknown>>();
  readonly emptyText = input('Nothing here yet.');
  readonly loadingText = input('Loading…');
  /** Show Retry on failures (not on forbidden: retrying cannot help). */
  readonly retryable = computed(() => this.state().status !== 'forbidden');
  readonly retry = output<void>();

  readonly failure = computed(() => {
    const s = this.state().status;
    return s === 'error' || s === 'forbidden' || s === 'notFound' || s === 'disabled'
      ? FAILURE_HEADLINE[s]
      : null;
  });
}
