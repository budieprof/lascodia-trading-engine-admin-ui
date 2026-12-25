import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';

import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import {
  RkChipComponent,
  RkPageShellComponent,
  RkSectionComponent,
  count,
  num,
  shortSha,
  utcStamp,
  type RkKpi,
} from '@shared/components/research-kit';
import {
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '@features/research-studio/model/panel-state';

import { PiAccountPickerComponent } from '../../components/pi-account-picker/pi-account-picker.component';
import { PiStateComponent } from '../../components/pi-state/pi-state.component';
import { SAVE_NEVER_LIVE, policyStatusState } from '../../model/pi-author';
import { piAccountRoute, piRoute, tradingRoute } from '../../model/pi-routes';
import { filteredCaption, totalIn, totalOf } from '../../model/pi-totals';
import { queryId, queryPage, queryText, writeQuery } from '../../model/pi-url';
import { PiActivityService } from '../../services/pi-activity.service';
import { PiAuthorApiService } from '../../services/pi-author-api.service';
import type { PortfolioPolicyDto } from '../../types/pi-author.types';
import type { PortfolioListPage } from '../../types/pi.types';

const STATUSES = ['', 'Draft', 'Frozen', 'Shadow', 'Applied', 'Retired'];
const PAGE = 20;

/**
 * The organisation's portfolio policies (FR-P15), most recently changed first, with their saved and stale comparison
 * counts. Filter by account (picker) and status (chips) — both live in the URL (`?accountId=&status=&page=`), so Back keeps
 * them and a link shares them. Open one to edit its source / visual model, revisions and diffs. "New policy" needs
 * `portfolio.manage`. Re-read on `policy.saved` / `policy.statusChanged` / `comparison.invalidated`.
 */
@Component({
  selector: 'app-pi-policies',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    RefreshButtonComponent,
    RkChipComponent,
    RkPageShellComponent,
    RkSectionComponent,
    PiAccountPickerComponent,
    PiStateComponent,
  ],
  styleUrls: ['../../../research-studio/styles/rs-ops.scss', '../../styles/pi.scss'],
  styles: `
    .chips {
      display: inline-flex;
      flex-wrap: wrap;
      gap: 2px;
      padding: 2px;
      border: 1px solid var(--rk-hairline);
      border-radius: 8px;
      background: var(--rk-surface-sunken);
    }
    .chips button {
      min-height: 24px;
      padding: 0 8px;
      border: 0;
      border-radius: 6px;
      background: transparent;
      font-size: 12px;
      color: var(--text-secondary);
      cursor: pointer;
    }
    .chips button[aria-pressed='true'] {
      background: var(--rk-surface);
      color: var(--text-primary);
      font-weight: 600;
      box-shadow: 0 0 0 1px var(--rk-hairline);
    }
    .ver {
      white-space: nowrap;
    }
    .muted-line {
      display: block;
      font-size: 11.5px;
      color: var(--text-secondary);
    }
  `,
  template: `
    <rk-page-shell
      title="Policies"
      eyebrow="Portfolio Intelligence · Author"
      [lede]="neverLive"
      [kpis]="kpis()"
      kpiLabel="Policies in the filtered list"
      [asOf]="readAt()"
      source="engine policies"
      testId="pi-pols"
    >
      <ng-container rkActions>
        @if (canManage) {
          <a
            class="btn btn-sm btn-primary"
            routerLink="/portfolio-intelligence/policies/new"
            [queryParams]="{ accountId: accountId ?? null }"
            data-testid="pi-pol-new"
            >New policy</a
          >
        }
        <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
      </ng-container>

      <rk-section
        title="All policies"
        [count]="total()"
        countNoun="policies"
        hint="Most recently changed first. A stale comparison was saved from an earlier version and no longer describes this policy."
        [flush]="rows().length > 0"
      >
        <form
          rkToolbar
          class="pi-toolbar"
          (submit)="$event.preventDefault(); apply()"
          aria-label="Filter policies"
        >
          <app-pi-account-picker
            [value]="accountId"
            testId="pi-pols-account"
            (valueChange)="pickAccount($event)"
            (invalidText)="filterProblem.set('The account id is a positive whole number.')"
          />
          <div class="chips" role="group" aria-label="Status" data-testid="pi-pols-status">
            @for (s of statuses; track s) {
              <button
                type="button"
                [attr.aria-pressed]="status === s"
                (click)="pickStatus(s)"
                [attr.data-testid]="'pi-pols-status-' + (s || 'any')"
              >
                {{ s || 'Any status' }}
              </button>
            }
          </div>
          @if (filterProblem()) {
            <span class="small bad" role="alert" data-testid="pi-pols-filter-problem">{{
              filterProblem()
            }}</span>
          }
        </form>

        <app-pi-state
          [state]="state()"
          shape="table"
          (retry)="load()"
          emptyText="No policy matches. A policy is a bounded definition the replay runs; create one to compare alternatives."
        />
        @if (rows().length) {
          <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Policies table">
            <table class="rk-table" data-testid="pi-pols-table">
              <caption class="sr-only">
                Portfolio policies, most recently changed first · times in UTC
              </caption>
              <thead>
                <tr>
                  <th scope="col">Policy</th>
                  <th scope="col">Status</th>
                  <th scope="col">Scope</th>
                  <th scope="col">Version · hash</th>
                  <th scope="col" class="num">Comparisons</th>
                  <th scope="col">Stale</th>
                  <th scope="col">Forked from</th>
                  <th scope="col">Updated (UTC)</th>
                </tr>
              </thead>
              <tbody>
                @for (p of rows(); track p.id) {
                  <tr [attr.data-testid]="'pi-pols-row-' + p.id">
                    <td>
                      <a [routerLink]="policyRoute(p.id)">#{{ p.id }} {{ p.name }}</a>
                      <span class="muted-line">by {{ p.createdBy || 'unknown' }}</span>
                    </td>
                    <td>
                      <rk-chip [state]="statusState(p.status)" size="sm" />
                      @if (p.frozenAtUtc || p.retiredAtUtc) {
                        <span class="muted-line">{{ utc(p.retiredAtUtc ?? p.frozenAtUtc) }}</span>
                      }
                    </td>
                    <td>
                      @if (p.tradingAccountId) {
                        <a [routerLink]="accountRoute(p.tradingAccountId)"
                          >Account #{{ p.tradingAccountId }}</a
                        >
                      } @else if (p.portfolioBacktestRunId) {
                        <a [routerLink]="backtestRoute(p.portfolioBacktestRunId)"
                          >Portfolio backtest #{{ p.portfolioBacktestRunId }}</a
                        >
                      } @else {
                        <span class="muted">not scoped</span>
                      }
                      @if (p.objectiveVersion !== null) {
                        <span class="muted-line">objective v{{ p.objectiveVersion }}</span>
                      }
                    </td>
                    <td class="ver">
                      v{{ p.version }}
                      <rk-chip
                        kind="fact"
                        [label]="sha(p.hash)"
                        [mono]="true"
                        size="sm"
                        [hint]="p.hash"
                      />
                    </td>
                    <td class="num">{{ p.savedComparisons }} ({{ p.staleComparisons }} stale)</td>
                    <td>
                      @if (p.staleComparisons > 0) {
                        <rk-chip
                          tone="warn"
                          [label]="countOf(p.staleComparisons, 'stale comparison')"
                          size="sm"
                          [route]="policyRoute(p.id)"
                        />
                      } @else {
                        <span class="muted">none</span>
                      }
                    </td>
                    <td>
                      @if (p.forkOfPolicyId) {
                        <a
                          [routerLink]="policyRoute(p.forkOfPolicyId)"
                          [queryParams]="{ version: p.forkOfVersion }"
                          >#{{ p.forkOfPolicyId
                          }}{{ p.forkOfVersion ? ' v' + p.forkOfVersion : '' }}</a
                        >
                      } @else {
                        <span class="muted">—</span>
                      }
                    </td>
                    <td>{{ utc(p.updatedAtUtc) }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
        <div rkFooter class="pager" data-testid="pi-pols-pager" [hidden]="!rows().length">
          <button
            type="button"
            class="btn btn-sm"
            [disabled]="page() <= 1"
            (click)="go(page() - 1)"
          >
            Previous
          </button>
          <span class="small"
            >Showing {{ firstShown() }}–{{ lastShown() }} of {{ total() }} policies · page
            {{ page() }} of {{ pages() }}</span
          >
          <button
            type="button"
            class="btn btn-sm"
            [disabled]="page() >= pages()"
            (click)="go(page() + 1)"
          >
            Next
          </button>
        </div>
      </rk-section>
    </rk-page-shell>
  `,
})
export class PiPoliciesPageComponent implements OnInit {
  private readonly api = inject(PiAuthorApiService);
  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute, { optional: true });
  private readonly router = inject(Router);
  private readonly activity = inject(PiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly canManage = this.auth.hasPermission(Permission.PortfolioManage);
  readonly neverLive = SAVE_NEVER_LIVE;
  readonly statuses = STATUSES;
  readonly statusState = policyStatusState;
  readonly policyRoute = piRoute.policy;
  readonly accountRoute = (id: number) => piAccountRoute(id);
  readonly backtestRoute = tradingRoute.portfolioBacktest;
  readonly sha = (h: string) => shortSha(h);
  readonly countOf = count;
  utc(iso: string | null | undefined): string {
    return utcStamp(iso);
  }

  status = '';
  accountId: number | null = null;
  readonly filterProblem = signal<string | null>(null);
  readonly page = signal(1);
  readonly loading = signal(false);
  readonly readAt = signal<string | null | undefined>(undefined);
  readonly state = signal<PanelState<PortfolioListPage<PortfolioPolicyDto>>>(LOADING);
  readonly rows = computed(() => this.state().data?.data ?? []);
  readonly total = computed(
    () =>
      totalOf(this.state().data?.totals) ??
      this.state().data?.pager?.totalItemCount ??
      this.rows().length,
  );
  readonly pages = computed(() => Math.max(1, Math.ceil(this.total() / PAGE)));
  readonly firstShown = computed(() => (this.rows().length ? (this.page() - 1) * PAGE + 1 : 0));
  readonly lastShown = computed(() => (this.page() - 1) * PAGE + this.rows().length);

  /**
   * The engine's totals over the whole filtered list (`totals.byStatus`, `flags.withStaleComparisons`, contract §11) —
   * never counted over the page shown. Per-row comparison counts stay on each row.
   */
  readonly kpis = computed<RkKpi[]>(() => {
    if (this.state().status !== 'ready') return [];
    const t = this.state().data?.totals;
    const of = filteredCaption(t);
    const stale = totalIn(t, 'flags', 'withStaleComparisons');
    return [
      {
        label: 'Policies',
        value: num(this.total()),
        caption: 'matching the filters, every page',
        testId: 'pi-pols-total',
      },
      {
        label: 'Drafts',
        value: num(totalIn(t, 'byStatus', 'Draft')),
        caption: of,
        testId: 'pi-pols-drafts',
      },
      {
        label: 'Frozen',
        value: num(totalIn(t, 'byStatus', 'Frozen')),
        caption: of,
        testId: 'pi-pols-frozen',
      },
      {
        label: 'Retired',
        value: num(totalIn(t, 'byStatus', 'Retired')),
        caption: of,
        testId: 'pi-pols-retired',
      },
      {
        label: 'With stale comparisons',
        value: num(stale),
        unit: 'policies',
        caption: `a comparison saved from an earlier version, ${of}`,
        tone: stale ? 'warn' : undefined,
        testId: 'pi-pols-stale-total',
      },
    ];
  });

  ngOnInit(): void {
    if (this.route) {
      const raw = queryText(this.route, 'accountId');
      this.accountId = queryId(this.route, 'accountId');
      if (raw && this.accountId === null)
        this.filterProblem.set(`“${raw}” is not an account id — showing every account.`);
      const st = queryText(this.route, 'status');
      this.status = STATUSES.includes(st) ? st : '';
      this.page.set(queryPage(this.route));
    }
    this.load();
    if (this.activity) {
      const sub = this.activity.changes('policies').subscribe(() => this.load(true));
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  pickAccount(id: number | null): void {
    this.filterProblem.set(null);
    this.accountId = id;
    this.apply();
  }

  pickStatus(s: string): void {
    this.status = s;
    this.apply();
  }

  apply(): void {
    this.page.set(1);
    this.sync();
    this.load();
  }

  go(p: number): void {
    this.page.set(p);
    this.sync();
    this.load();
  }

  private sync(): void {
    if (this.route)
      writeQuery(this.router, this.route, {
        accountId: this.accountId,
        status: this.status,
        page: this.page(),
      });
  }

  load(quiet = false): void {
    this.loading.set(true);
    if (!quiet || this.state().status !== 'ready') this.state.set(LOADING);
    this.api
      .policies({
        accountId: this.accountId,
        status: this.status || null,
        currentPage: this.page(),
        itemCountPerPage: PAGE,
      })
      .subscribe({
        next: (r) => {
          this.loading.set(false);
          this.readAt.set(new Date().toISOString());
          this.state.set(
            envelopeState(r, 'The engine refused the policies.', (d) => !d?.data?.length),
          );
        },
        error: (e) => {
          this.loading.set(false);
          this.state.set(failureState(e, 'Could not load the policies.'));
        },
      });
  }
}
