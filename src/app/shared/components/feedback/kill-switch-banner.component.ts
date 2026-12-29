import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { catchError, EMPTY, exhaustMap, filter, timer } from 'rxjs';
import { RouterLink } from '@angular/router';
import { LucidePower } from '@lucide/angular';
import { KillSwitchService } from '@core/services/kill-switch.service';
import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';

@Component({
  selector: 'app-kill-switch-banner',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [LucidePower, RouterLink],
  template: `
    @let failure = service.globalReadFailure();
    @if (service.isGlobalEngaged()) {
      <div class="banner" [class.open]="open()" role="alert" aria-live="assertive">
        <svg lucidePower [size]="16" [strokeWidth]="2"></svg>
        <span>
          <strong>Global Kill Switch is engaged.</strong>
          No new signals or orders will be generated until disengaged.
          @if (failure) {
            <span class="stale">
              Last known state: it could not be read since {{ sinceLabel(failure.since) }} ({{
                failure.message
              }}).
            </span>
          }
        </span>
        <button
          type="button"
          class="more"
          [attr.aria-expanded]="open()"
          (click)="open.set(!open())"
        >
          {{ open() ? 'Less' : 'Full text' }}
        </button>
        <a routerLink="/kill-switches" class="action">Manage</a>
      </div>
    } @else if (failure) {
      <div
        class="banner unknown"
        [class.open]="open()"
        role="status"
        aria-live="polite"
        data-testid="kill-switch-unknown"
      >
        <svg lucidePower [size]="16" [strokeWidth]="2"></svg>
        <span>
          <strong>Global Kill Switch state is unknown.</strong>
          It could not be read since {{ sinceLabel(failure.since) }}: {{ failure.message }}
          Check it before relying on it.
        </span>
        <button
          type="button"
          class="more"
          [attr.aria-expanded]="open()"
          (click)="open.set(!open())"
        >
          {{ open() ? 'Less' : 'Full text' }}
        </button>
        <a routerLink="/kill-switches" class="action">Check</a>
      </div>
    }
  `,
  styles: [
    `
      .banner {
        display: flex;
        align-items: center;
        gap: var(--space-2);
        padding: 10px var(--space-5);
        background: rgba(255, 59, 48, 0.12);
        color: var(--loss);
        font-size: var(--text-sm);
        border-bottom: 1px solid rgba(255, 59, 48, 0.2);
      }
      .banner.unknown {
        background: rgba(255, 159, 10, 0.12);
        color: var(--warning, #b25e00);
        border-bottom-color: rgba(255, 159, 10, 0.25);
      }
      .banner.unknown .action {
        background: var(--warning, #b25e00);
      }
      .stale {
        display: block;
        opacity: 0.85;
      }
      strong {
        font-weight: var(--font-semibold);
        margin-right: 4px;
      }
      .action {
        margin-left: auto;
        padding: 4px 12px;
        border-radius: var(--radius-full);
        background: var(--loss);
        color: white;
        font-size: var(--text-xs);
        font-weight: var(--font-semibold);
      }
      .action:hover {
        opacity: 0.9;
      }
      .more {
        display: none;
      }

      /* Beside the breadcrumbs of the chart page (LayoutComponent): one line, the full text on request. */
      :host-context(.notices-beside) .banner {
        padding: 2px 4px 2px 10px;
        border: 1px solid currentColor;
        border-radius: var(--radius-sm);
        font-size: var(--text-xs);
        line-height: 18px;
      }
      :host-context(.notices-beside) .banner > svg {
        flex: none;
      }
      :host-context(.notices-beside) .banner > span {
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      :host-context(.notices-beside) .stale {
        display: inline;
      }
      :host-context(.notices-beside) .more {
        display: block;
        flex: none;
        border: 0;
        background: none;
        color: inherit;
        font: inherit;
        text-decoration: underline;
        cursor: pointer;
      }
      :host-context(.notices-beside) .action {
        flex: none;
        margin-left: 0;
        padding: 1px 8px;
      }
      /* Two lines of notices must fit the 50px band of a narrow window: 24px each. */
      @media (max-width: 768px) {
        :host-context(.notices-beside) .more,
        :host-context(.notices-beside) .action {
          padding-block: 0;
        }
      }
      :host-context(.notices-beside) .banner.open {
        background: color-mix(in srgb, currentColor 12%, var(--bg-primary));
      }
      :host-context(.notices-beside) .banner.open > span {
        overflow: visible;
        white-space: normal;
      }
    `,
  ],
})
export class KillSwitchBannerComponent implements OnInit {
  private static readonly POLL_MS = 30_000;

  protected readonly service = inject(KillSwitchService);
  protected readonly open = signal(false);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);

  /** Local wall-clock time of the first failed read, e.g. "14:05". */
  protected sinceLabel(epochMs: number): string {
    return new Date(epochMs).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  }

  ngOnInit(): void {
    // `/admin/kill-switch/global` needs `engine.killswitch` (catalog v2; `access.operator` before,
    // which implies it). Only fetch when the person holds it — otherwise the engine answers 403 on
    // every page load and the browser logs the failure regardless of our `catchError`. A session
    // without permissions holds nothing (there is no "no roles = full access" fallback any more).
    if (!this.auth.hasPermission(Permission.EngineKillswitch)) return;

    // Re-check on a cadence: no realtime event carries the switch, so a switch engaged by
    // another operator (or the engine) used to stay invisible here until a full reload.
    timer(0, KillSwitchBannerComponent.POLL_MS)
      .pipe(
        filter(() => typeof document === 'undefined' || document.visibilityState !== 'hidden'),
        // The service records a failed read (globalReadFailure, shown above); keep polling.
        exhaustMap(() => this.service.getGlobal().pipe(catchError(() => EMPTY))),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe();
  }
}
