import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';

/**
 * The state family (docs/design/research-ui-kit.md §9): every non-ready state of a panel, each distinct, each saying
 * what happened, why, and what the reader can do. Never "empty" on a failure; never a silent redirect on a refusal.
 *
 *  - loading     polite status line (use `rk-skeleton` for a first paint with a known shape)
 *  - empty       a successful read with nothing in it — says WHO fills it and when
 *  - hidden      the engine withheld it ("hidden from you or does not exist" — the same words for both, on purpose)
 *  - notFound    as hidden (a `-14`); kept apart so the testid follows the panel state
 *  - noPermission names the permission key that would allow it and why it is needed
 *  - disabled    an operator switched the capability off (503)
 *  - error       the engine's own words + Retry
 *
 * Give `status` directly, or a Studio `PanelState` through `[panel]` (its message becomes the detail). The testid is
 * `rs-panel-<status>` for the panel statuses, so specs written against `app-rs-panel-state` keep working.
 */
export type RkStatus =
  | 'loading'
  | 'empty'
  | 'hidden'
  | 'notFound'
  | 'noPermission'
  | 'forbidden'
  | 'disabled'
  | 'error'
  /** Kit v3: the engine does not serve this yet (a plain 404 with no envelope); re-probed by the page. */
  | 'unavailable'
  /** Kit v3: the engine read the request and refused it (a validation or rule refusal, in its own words). */
  | 'refused';

interface PanelLike {
  readonly status: string;
  readonly message: string | null;
}

const HEAD: Record<RkStatus, string> = {
  loading: 'Loading…',
  empty: 'Nothing here yet',
  hidden: 'Hidden from you or does not exist',
  notFound: 'Hidden from you or does not exist',
  noPermission: 'You do not have access to this',
  forbidden: 'You do not have access to this',
  disabled: 'Switched off by an operator',
  error: 'Could not load',
  unavailable: 'Not available yet',
  refused: 'Refused',
};

const GLYPH: Record<RkStatus, string> = {
  loading: '',
  empty: '◌',
  hidden: '⊘',
  notFound: '⊘',
  noPermission: '🔒',
  forbidden: '🔒',
  disabled: '⏻',
  error: '!',
  unavailable: '…',
  refused: '✕',
};

@Component({
  selector: 'rk-state',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (resolved(); as s) {
      @if (s === 'loading') {
        <p
          class="st st--loading"
          role="status"
          aria-live="polite"
          [attr.data-testid]="resolvedTestId()"
        >
          <span class="spin" aria-hidden="true"></span>{{ title() ?? head[s] }}
        </p>
      } @else {
        <div
          class="st"
          [class]="'st st--' + s + (compact() ? ' st--compact' : '')"
          [attr.role]="s === 'empty' ? 'status' : 'alert'"
          [attr.data-testid]="resolvedTestId()"
        >
          <span class="glyph" aria-hidden="true">{{ glyph[s] }}</span>
          <div class="text">
            <strong class="head">{{ title() ?? head[s] }}</strong>
            @if (detail(); as d) {
              <span class="detail">{{ d }}</span>
            }
            @if (permission() && (s === 'noPermission' || s === 'forbidden')) {
              <span class="perm">
                Needs the permission <code>{{ permission() }}</code>{{
                  why() ? ' — ' + why() : ''
                }}. Ask an organisation administrator to grant it.
              </span>
            } @else if (why()) {
              <span class="why">{{ why() }}</span>
            }
            <div class="actions">
              @if (retryable()) {
                <button type="button" class="btn btn-sm" (click)="retry.emit()">Retry</button>
              }
              <ng-content />
            </div>
          </div>
        </div>
      }
    }
  `,
  styles: [
    `
      :host {
        display: block;
      }
      .st {
        display: flex;
        gap: 10px;
        align-items: flex-start;
        margin: 6px 0;
        padding: 10px 12px;
        border-radius: 8px;
        border: 1px solid var(--rk-hairline, var(--border));
        background: var(--rk-surface-sunken, var(--bg-secondary));
        font-size: 13px;
        color: var(--text-primary);
      }
      .st--compact {
        padding: 6px 10px;
      }
      .st--empty {
        border-style: dashed;
        color: var(--text-secondary);
      }
      .st--hidden,
      .st--notFound {
        border-style: dashed;
        border-color: color-mix(in srgb, var(--rk-tone-hidden) 45%, transparent);
      }
      .st--noPermission,
      .st--forbidden,
      .st--disabled {
        border-color: color-mix(in srgb, var(--rk-tone-warn) 55%, transparent);
        background: color-mix(in srgb, var(--rk-tone-warn) 6%, var(--rk-surface-sunken));
      }
      .st--unavailable {
        border-style: dashed;
        color: var(--text-secondary);
      }
      .st--refused {
        border-color: color-mix(in srgb, var(--rk-tone-warn) 55%, transparent);
        border-left-width: 3px;
      }
      .st--error {
        border-color: color-mix(in srgb, var(--rk-tone-bad) 55%, transparent);
        background: color-mix(in srgb, var(--rk-tone-bad) 6%, var(--rk-surface-sunken));
      }
      .glyph {
        flex: 0 0 auto;
        width: 22px;
        height: 22px;
        border-radius: 50%;
        display: grid;
        place-items: center;
        font-size: 12px;
        font-weight: 700;
        color: var(--text-secondary);
        background: var(--rk-surface, var(--bg-primary));
        border: 1px solid var(--rk-hairline, var(--border));
      }
      .st--error .glyph {
        color: var(--rk-tone-bad);
      }
      .st--noPermission .glyph,
      .st--forbidden .glyph,
      .st--disabled .glyph {
        color: var(--rk-tone-warn);
      }
      .text {
        display: flex;
        flex-direction: column;
        gap: 2px;
        min-width: 0;
      }
      .head {
        font-weight: 600;
      }
      .detail,
      .why,
      .perm {
        color: var(--text-secondary);
        overflow-wrap: anywhere;
      }
      code {
        font-family: var(--font-mono, ui-monospace, monospace);
        font-size: 12px;
        color: var(--text-primary);
      }
      .actions {
        display: flex;
        gap: 6px;
        flex-wrap: wrap;
        margin-top: 4px;
      }
      .actions:empty {
        display: none;
      }
      .st--loading {
        display: flex;
        align-items: center;
        gap: 8px;
        color: var(--text-secondary);
        background: transparent;
        border: 0;
        padding: 6px 0;
      }
      .spin {
        width: 12px;
        height: 12px;
        border: 2px solid currentColor;
        border-right-color: transparent;
        border-radius: 50%;
        animation: rk-spin 0.8s linear infinite;
      }
      @keyframes rk-spin {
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
export class RkStateComponent {
  readonly status = input<RkStatus | null>(null);
  /** A Studio `PanelState`: idle / ready render nothing; its message is the detail. */
  readonly panel = input<PanelLike | null>(null);
  readonly title = input<string | null>(null);
  readonly message = input<string | null>(null);
  /** Words for `empty`: who fills this and when ("The timeline worker builds a day after its 17:00 close."). */
  readonly emptyText = input<string | null>(null);
  /** The permission key that would allow it (noPermission). */
  readonly permission = input<string | null>(null);
  /** Why the permission or the state matters, in one clause. */
  readonly why = input<string | null>(null);
  readonly compact = input(false);
  /**
   * Kit v3: show Retry or not. Default: only where a retry can help — error and disabled. Not on hidden / not found
   * (nothing was read), refused (the engine answered), unavailable (the page re-probes on its own) or no permission.
   */
  readonly showRetry = input<boolean | null>(null);
  /** Kit v3: an explicit test id (default `rs-panel-<status>` / `rk-state-<status>`). */
  readonly testId = input<string | null>(null);
  readonly retry = output<void>();

  readonly head = HEAD;
  readonly glyph = GLYPH;

  readonly resolved = computed<RkStatus | null>(() => {
    const direct = this.status();
    if (direct) return direct;
    const p = this.panel();
    if (!p || p.status === 'idle' || p.status === 'ready') return null;
    return p.status as RkStatus;
  });

  readonly detail = computed(() => {
    const s = this.resolved();
    if (s === 'empty') return this.emptyText() ?? this.message() ?? this.panel()?.message ?? null;
    return this.message() ?? this.panel()?.message ?? null;
  });

  readonly retryable = computed(() => {
    const forced = this.showRetry();
    if (forced !== null) return forced;
    const s = this.resolved();
    return s === 'error' || s === 'disabled';
  });

  /** `rs-panel-<status>` for the panel statuses (spec compatibility), `rk-state-<status>` for the kit's own. */
  readonly resolvedTestId = computed(() => {
    const s = this.resolved();
    if (!s) return null;
    if (this.testId()) return this.testId();
    const panel = ['loading', 'empty', 'error', 'forbidden', 'notFound', 'disabled'];
    return panel.includes(s) ? `rs-panel-${s}` : `rk-state-${s}`;
  });
}
