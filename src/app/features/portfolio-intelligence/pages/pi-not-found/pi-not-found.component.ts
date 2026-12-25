import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';

import { RkStateComponent } from '@shared/components/research-kit';

import { piAccountRoute } from '../../model/pi-routes';
import { PiAccountContext } from '../../services/pi-account-context';

/**
 * Anything else under `/portfolio-intelligence` (a mistyped page) or under an account (`accounts/:id/<unknown>`): no
 * engine call. One not-found look for the whole area (brief A8: the kit's dashed ⊘ state), with a link back to the
 * NEAREST parent — the account's overview when the address is inside an account, else the area.
 */
@Component({
  selector: 'app-pi-not-found',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, RkStateComponent],
  styles: `
    .back {
      display: inline-flex;
      flex-wrap: wrap;
      gap: 6px 12px;
      font-size: 12.5px;
    }
    .back a {
      color: var(--accent);
    }
  `,
  template: `
    <div data-testid="pi-not-found">
      <rk-state
        status="notFound"
        title="Not found"
        [message]="
          accountRoute()
            ? 'This account has no Portfolio Intelligence view at this address.'
            : 'There is no Portfolio Intelligence page at this address.'
        "
      >
        <span class="back">
          @if (accountRoute(); as r) {
            <a [routerLink]="r" data-testid="pi-not-found-account"
              >Back to account #{{ ctx?.accountId() }}</a
            >
          }
          <a routerLink="/portfolio-intelligence">Back to Portfolio Intelligence</a>
        </span>
      </rk-state>
    </div>
  `,
})
export class PiNotFoundComponent {
  readonly ctx = inject(PiAccountContext, { optional: true });
  readonly accountRoute = computed(() => piAccountRoute(this.ctx?.accountId() ?? null));
}
