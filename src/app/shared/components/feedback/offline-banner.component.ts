import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { fromEvent, merge } from 'rxjs';
import { LucideWifiOff } from '@lucide/angular';

@Component({
  selector: 'app-offline-banner',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [LucideWifiOff],
  template: `
    @if (offline()) {
      <div class="banner" role="status" aria-live="polite">
        <svg lucideWifiOff [size]="16" [strokeWidth]="2"></svg>
        <span class="long">You are offline. Some features may be unavailable.</span>
        <span class="short" aria-hidden="true">You are offline</span>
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
        background: rgba(255, 149, 0, 0.12);
        color: var(--warning);
        font-size: var(--text-sm);
        font-weight: var(--font-medium);
        border-bottom: 1px solid rgba(255, 149, 0, 0.2);
      }

      /* Beside the breadcrumbs of the chart page (LayoutComponent). */
      :host-context(.notices-beside) .banner {
        padding: 2px 10px;
        border: 1px solid currentColor;
        border-radius: var(--radius-sm);
        font-size: var(--text-xs);
        line-height: 18px;
        white-space: nowrap;
      }
      .short {
        display: none;
      }
      @media (max-width: 1500px) {
        :host-context(.notices-beside) .long {
          position: absolute;
          width: 1px;
          height: 1px;
          overflow: hidden;
          clip-path: inset(50%);
        }
        :host-context(.notices-beside) .short {
          display: inline;
          min-width: 0;
          overflow: hidden;
          text-overflow: ellipsis;
        }
      }
      :host-context(.notices-beside) .banner > svg {
        flex: none;
      }
      @media (max-width: 768px) {
        :host-context(.notices-beside) .banner {
          padding: 2px 6px;
          gap: 4px;
        }
      }
    `,
  ],
})
export class OfflineBannerComponent {
  private readonly destroyRef = inject(DestroyRef);

  readonly offline = signal(typeof navigator !== 'undefined' && !navigator.onLine);

  constructor() {
    merge(fromEvent(window, 'online'), fromEvent(window, 'offline'))
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.offline.set(!navigator.onLine));
  }
}
