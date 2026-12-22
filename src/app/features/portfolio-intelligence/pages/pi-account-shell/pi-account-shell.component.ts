import { ChangeDetectionStrategy, Component, OnInit, inject } from '@angular/core';
import { ActivatedRoute, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';

import { ApiService } from '@core/api/api.service';
import type { ResponseData, TradingAccountDto } from '@core/api/api.types';

import { positiveId } from '../../model/pi-logic';
import { PiAccountContext } from '../../services/pi-account-context';

const TABS = [
  { path: 'timeline', label: 'Timeline' },
  { path: 'objective', label: 'Objective & rules' },
  { path: 'opportunities', label: 'Opportunity stream' },
  { path: 'cost-model', label: 'Cost model' },
  { path: 'reconciliation', label: 'Reconciliation' },
  { path: 'comparisons', label: 'What did it add?' },
  { path: 'dependencies', label: 'Dependencies' },
  { path: 'capacity', label: 'Unused capacity' },
  { path: 'scorecard', label: 'Scorecard' },
  { path: 'allocation', label: 'Allocation (live)' },
  { path: 'authority', label: 'Authority (P3)' },
];

/**
 * One account's Portfolio Intelligence views (PI-1 FR-P01..P04, §5.3, §5.4; PI-2 FR-P05). Sets the account context
 * every child reads; an id that is not a positive integer is the not-found state with no engine call. The account's
 * name is advisory (the trading-account read may be refused to a `portfolio.read`-only person — then only the id shows).
 */
@Component({
  selector: 'app-pi-account-shell',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  providers: [PiAccountContext],
  styleUrls: ['../../../research-studio/styles/rs-ops.scss', '../../styles/pi.scss'],
  styles: [
    `
      .sub {
        display: flex;
        flex-wrap: wrap;
        gap: 4px;
        margin: 0 0 12px;
        padding: 0;
        list-style: none;
      }
      .sub a {
        display: inline-block;
        padding: 4px 10px;
        border: 1px solid var(--border);
        border-radius: 999px;
        color: var(--text-secondary);
        text-decoration: none;
      }
      .sub a.active {
        color: var(--text-primary, inherit);
        border-color: var(--accent, #2563eb);
        font-weight: 600;
      }
    `,
  ],
  template: `
    @if (ctx.accountId(); as id) {
      <div class="panel__head">
        <h2 data-testid="pi-account-title">
          {{ ctx.accountName() ? ctx.accountName() + ' · ' : '' }}Account #{{ id }}
        </h2>
        <a class="small" routerLink="/portfolio-intelligence">All accounts</a>
      </div>
      <nav aria-label="Account views">
        <ul class="sub">
          @for (t of tabs; track t.path) {
            <li>
              <a
                [routerLink]="t.path"
                routerLinkActive="active"
                ariaCurrentWhenActive="page"
                [attr.data-testid]="'pi-acct-tab-' + t.path"
                >{{ t.label }}</a
              >
            </li>
          }
        </ul>
      </nav>
      <router-outlet />
    } @else {
      <div class="ps notice notice--bad" role="alert" data-testid="pi-account-invalid">
        <strong>Not found, or not visible to you</strong> — “{{ raw }}” is not an account id.
        <a routerLink="/portfolio-intelligence">Choose an account</a>
      </div>
    }
  `,
})
export class PiAccountShellComponent implements OnInit {
  readonly ctx = inject(PiAccountContext);
  private readonly route = inject(ActivatedRoute);
  private readonly api = inject(ApiService);
  readonly tabs = TABS;
  raw = '';

  ngOnInit(): void {
    this.raw = this.route.snapshot.paramMap.get('accountId') ?? '';
    const id = positiveId(this.raw);
    this.ctx.accountId.set(id);
    if (id === null) return;
    this.api
      .get<ResponseData<TradingAccountDto>>(`/trading-account/${id}`, { silent: true })
      .subscribe({
        next: (r) =>
          this.ctx.accountName.set(r?.status && r.data?.accountName ? r.data.accountName : null),
        error: () => undefined,
      });
  }
}
