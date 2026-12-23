import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { ActivatedRoute, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';

import { ApiService } from '@core/api/api.service';
import { AuthService } from '@core/auth/auth.service';
import {
  RkChipComponent,
  RkPageShellComponent,
  num,
  utcStamp,
  type RkCrumb,
  type RkFact,
} from '@shared/components/research-kit';
import type { ResponseData, TradingAccountDto } from '@core/api/api.types';

import { positiveId } from '../../model/pi-logic';
import { PiAccountContext } from '../../services/pi-account-context';
import { MiRelatedLinksComponent } from '@features/strategy-intelligence/market/components/mi-related-links/mi-related-links.component';
import { accountMarketLinks } from '@features/strategy-intelligence/market/model/market-links';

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
  imports: [
    RouterOutlet,
    RouterLink,
    RouterLinkActive,
    RkPageShellComponent,
    RkChipComponent,
    MiRelatedLinksComponent,
  ],
  providers: [PiAccountContext],
  styleUrls: ['../../../research-studio/styles/rs-ops.scss', '../../styles/pi.scss'],
  styles: [
    `
      .sub {
        display: flex;
        flex-wrap: wrap;
        gap: 2px;
        margin: 0;
        padding: 3px;
        list-style: none;
        background: var(--rk-surface-sunken);
        border: 1px solid var(--rk-hairline);
        border-radius: 10px;
      }
      .sub a {
        display: inline-block;
        padding: 4px 10px;
        border-radius: 7px;
        font-size: 12.5px;
        color: var(--text-secondary);
        text-decoration: none;
        white-space: nowrap;
      }
      .sub a:hover {
        color: var(--text-primary);
        background: var(--rk-surface-hover);
      }
      .sub a.active {
        color: var(--text-primary, inherit);
        background: var(--rk-surface);
        box-shadow:
          0 1px 2px rgba(0, 0, 0, 0.08),
          0 0 0 1px var(--rk-hairline);
        font-weight: 600;
      }
      .sub a:focus-visible {
        outline: 2px solid var(--accent);
        outline-offset: 1px;
      }
      .sub .live {
        margin-left: 4px;
        font-size: 10px;
        font-weight: 700;
        color: var(--rk-tone-warn);
      }
      .zt {
        margin: 0;
        font-size: 12px;
        color: var(--text-secondary);
      }
    `,
  ],
  template: `
    @if (ctx.accountId(); as id) {
      <rk-page-shell
        eyebrow="Portfolio Intelligence · Account"
        [title]="(ctx.accountName() ? ctx.accountName() + ' · ' : '') + 'Account #' + id"
        titleTestId="pi-account-title"
        [trail]="trail()"
        [facts]="facts()"
        [factColumns]="6"
        lede="What Portfolio Intelligence knows about this account: built by workers on their own schedule — every view here is for an optional observer. Only the Allocation tab acts on the live account."
      >
        <ng-container rkStatus>
          @if (account(); as a) {
            <rk-chip
              [tone]="a.isPaper ? 'neutral' : 'info'"
              [label]="a.isPaper ? 'Engine paper' : 'Broker ' + a.accountType"
            />
            @if (a.isActive === false) {
              <rk-chip tone="warn" label="Inactive" />
            }
          }
        </ng-container>
        <ng-container rkActions>
          @if (canSeeAccount()) {
            <a
              class="btn btn-sm"
              [routerLink]="['/trading-accounts', id]"
              data-testid="pi-account-trading-link"
              >Trading account</a
            >
          }
          <a class="btn btn-sm" routerLink="/portfolio-intelligence">All accounts</a>
        </ng-container>
        <!-- Follow-ups 2026-12-23: SX-2 regime history and comparisons of this account (smx.read; nothing without it). -->
        <app-mi-related-links [links]="marketLinks()" testId="pi-account-market-links" />
        <nav aria-label="Account views">
          <ul class="sub">
            @for (t of tabs; track t.path) {
              <li>
                <a
                  [routerLink]="t.path"
                  routerLinkActive="active"
                  ariaCurrentWhenActive="page"
                  [attr.data-testid]="'pi-acct-tab-' + t.path"
                  >{{ t.label }}
                  @if (t.path === 'allocation') {
                    <span class="live" aria-hidden="true">●</span>
                  }
                </a>
              </li>
            }
          </ul>
        </nav>
        <router-outlet />
      </rk-page-shell>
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
  private readonly auth = inject(AuthService);
  readonly tabs = TABS;
  raw = '';
  /** The trading-account read the shell already makes (advisory: refused for a `portfolio.read`-only person). */
  readonly account = signal<TradingAccountDto | null>(null);

  canSeeAccount(): boolean {
    return this.auth.canSeePath('/trading-accounts');
  }

  /** SX-2: the regime labels behind this account's signals and its aware-vs-blind comparisons (`tradingAccountId`). */
  readonly marketLinks = computed(() =>
    accountMarketLinks({ tradingAccountId: this.ctx.accountId() }, 'pi-account-market'),
  );

  readonly trail = computed<RkCrumb[]>(() => [
    { label: 'Portfolio Intelligence', route: '/portfolio-intelligence' },
    { kind: 'Account', label: `#${this.ctx.accountId()}` },
  ]);

  /** Facts from the trading-account read only; nothing when it was refused (the name is advisory too). */
  readonly facts = computed<RkFact[]>(() => {
    const a = this.account();
    if (!a) return [];
    // A field the answer did not carry (an older or narrower read) is left out rather than shown as "not sent".
    const sent = (k: keyof TradingAccountDto) => a[k] !== undefined;
    return [
      { label: 'Broker', value: a.brokerName, aside: a.brokerServer ?? undefined },
      { label: 'Login', value: a.accountId, mono: true },
      { label: 'Currency', value: a.currency },
      { label: 'Leverage', value: a.leverage ? `1:${num(a.leverage)}` : null },
      { label: 'Margin mode', value: a.marginMode ?? null },
      {
        label: 'Last synced',
        value: a.lastSyncedAt ? utcStamp(a.lastSyncedAt) : null,
        empty: 'never',
      },
    ].filter((_, k) =>
      sent(
        (
          ['brokerName', 'accountId', 'currency', 'leverage', 'marginMode', 'lastSyncedAt'] as const
        )[k],
      ),
    );
  });

  ngOnInit(): void {
    this.raw = this.route.snapshot.paramMap.get('accountId') ?? '';
    const id = positiveId(this.raw);
    this.ctx.accountId.set(id);
    if (id === null) return;
    this.api
      .get<ResponseData<TradingAccountDto>>(`/trading-account/${id}`, { silent: true })
      .subscribe({
        next: (r) => {
          this.ctx.accountName.set(r?.status && r.data?.accountName ? r.data.accountName : null);
          this.account.set(r?.status && r.data ? r.data : null);
          this.ctx.currency.set(r?.status && r.data?.currency ? r.data.currency : null);
        },
        error: () => undefined,
      });
  }
}
