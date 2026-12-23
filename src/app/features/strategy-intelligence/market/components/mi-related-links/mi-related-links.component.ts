import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';

import { AuthService } from '@core/auth/auth.service';

import { MARKET_LINK_AREA, type MarketLink } from '../../model/market-links';

/**
 * One related-records line into the SX-2 market pages, for pages OUTSIDE the market area (strategy detail, ML model, PI
 * account): "Market intelligence · Regime history: Regime labels this strategy acted on · …". Renders nothing for a
 * person who cannot open the market area (`canSeePath('/strategy-intelligence/market')`, `smx.read`) or when there is no
 * link — never a dead link. Inline styles (host specs do not resolve `styleUrls`). Links are underlined (a link in text).
 */
@Component({
  selector: 'app-mi-related-links',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink],
  template: `
    @if (visible()) {
      <nav class="line" [attr.aria-label]="label()" [attr.data-testid]="testId()">
        <span class="k">{{ label() }}</span>
        <ul>
          @for (l of links(); track l.testId) {
            <li>
              <span class="kind">{{ l.kind }}</span>
              <a
                [routerLink]="l.route"
                [queryParams]="l.queryParams"
                [attr.data-testid]="l.testId"
                >{{ l.label }}</a
              >
            </li>
          }
        </ul>
      </nav>
    }
  `,
  styles: [
    `
      .line {
        display: flex;
        flex-wrap: wrap;
        align-items: baseline;
        gap: 4px 10px;
        margin: 4px 0 8px;
        font-size: 12.5px;
        min-width: 0;
      }
      .k,
      .kind {
        font-size: 10.5px;
        font-weight: 600;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: var(--text-secondary);
      }
      ul {
        display: flex;
        flex-wrap: wrap;
        gap: 4px 14px;
        margin: 0;
        padding: 0;
        list-style: none;
        min-width: 0;
      }
      li {
        display: inline-flex;
        flex-wrap: wrap;
        align-items: baseline;
        gap: 2px 6px;
        min-width: 0;
      }
      a {
        color: var(--accent);
        text-decoration: underline;
        text-underline-offset: 2px;
        overflow-wrap: anywhere;
      }
      a:focus-visible {
        outline: 2px solid var(--rk-focus, var(--accent));
        outline-offset: 2px;
        border-radius: 3px;
      }
    `,
  ],
})
export class MiRelatedLinksComponent {
  private readonly auth = inject(AuthService);

  readonly links = input<readonly MarketLink[]>([]);
  readonly label = input('Market intelligence');
  readonly testId = input<string | null>('mi-related');

  /** The market area is `smx.read` (route table `strategy-intelligence/market`). */
  readonly visible = computed(
    () => this.links().length > 0 && this.auth.canSeePath(MARKET_LINK_AREA),
  );
}
