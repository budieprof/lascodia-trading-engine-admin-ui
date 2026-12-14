import { ChangeDetectionStrategy, Component, OnInit, inject } from '@angular/core';
import { PaperTradingService } from '@core/services/paper-trading.service';
import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
import { LucideFlaskConical } from '@lucide/angular';

@Component({
  selector: 'app-paper-mode-banner',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [LucideFlaskConical],
  template: `
    @if (service.isPaperMode()) {
      <div class="banner" role="status" aria-live="polite">
        <svg lucideFlaskConical [size]="16" [strokeWidth]="2"></svg>
        <span
          ><strong>Paper Trading mode is active.</strong> Orders route to a simulated broker; no
          real money is at risk.</span
        >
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
        border-bottom: 1px solid rgba(255, 149, 0, 0.2);
      }
      strong {
        font-weight: var(--font-semibold);
        margin-right: 4px;
      }
    `,
  ],
})
export class PaperModeBannerComponent implements OnInit {
  protected readonly service = inject(PaperTradingService);

  private readonly auth = inject(AuthService);

  ngOnInit(): void {
    // GET paper-trading/status needs access.viewer; without it the call is only a refusal on every page (A08 F2).
    if (!this.auth.hasPermission(Permission.AccessViewer)) return;
    this.service.getStatus().subscribe({
      error: () => {
        /* status banner silent on error */
      },
    });
  }
}
