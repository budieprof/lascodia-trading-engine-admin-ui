import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';

import { ApiService } from '@core/api/api.service';
import type { PagedData, ResponseData, TradingAccountDto } from '@core/api/api.types';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import {
  RkChipComponent,
  RkPageShellComponent,
  RkSectionComponent,
  money,
  num,
  progressState,
  utcStamp,
  verdictState,
  type RkKpi,
  type RkState,
} from '@shared/components/research-kit';
import {
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '@features/research-studio/model/panel-state';

import { PiStateComponent } from '../../components/pi-state/pi-state.component';
import { piEnvelope, piFailure, type PiState } from '../../model/pi-availability';
import { decisionOf, isTerminal } from '../../model/pi-compare';
import { positiveId, utcDate } from '../../model/pi-logic';
import { readRecentStatistics, type RecentStatistic } from '../../model/pi-recent';
import { piAccountRoute, tradingRoute } from '../../model/pi-routes';
import { PiActivityService } from '../../services/pi-activity.service';
import { PiCompareApiService } from '../../services/pi-api.service';
import type { PortfolioComparisonDto } from '../../types/pi-compare.types';

/** The account list read is one page of this size; more accounts than that is SAID, never silently dropped. */
export const HOME_ACCOUNT_CAP = 100;
/** The newest comparisons shown on the landing page. */
export const HOME_COMPARISON_COUNT = 20;

/** Every account view, in the account shell's order, with the label its breadcrumb uses. */
const VIEWS: { path: Parameters<typeof piAccountRoute>[1]; label: string }[] = [
  { path: 'timeline', label: 'Timeline' },
  { path: 'objective', label: 'Objective' },
  { path: 'opportunities', label: 'Opportunities' },
  { path: 'cost-model', label: 'Cost model' },
  { path: 'reconciliation', label: 'Reconciliation' },
  { path: 'comparisons', label: 'What did it add?' },
  { path: 'dependencies', label: 'Dependencies' },
  { path: 'capacity', label: 'Capacity' },
  { path: 'scorecard', label: 'Scorecard' },
  { path: 'allocation', label: 'Allocation (live)' },
  { path: 'authority', label: 'Authority (P3)' },
];

/**
 * Portfolio Intelligence landing (brief A2): the organisation's accounts (that list needs `accounts.read`; without it,
 * open one by id from the header), the statistics this person opened recently (the engine has no statistic list), and
 * the organisation's newest comparisons (PI-2; "not available yet" until the engine serves them). Nothing here waits for
 * the reader: objectives are derived, timelines and comparisons are built by workers.
 */
@Component({
  selector: 'app-pi-home',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    RefreshButtonComponent,
    RkChipComponent,
    RkPageShellComponent,
    RkSectionComponent,
    PiStateComponent,
  ],
  styleUrls: ['../../../research-studio/styles/rs-ops.scss', '../../styles/pi.scss'],
  styles: [
    `
      .open {
        display: flex;
        flex-wrap: wrap;
        align-items: flex-end;
        gap: 6px;
        margin: 0;
      }
      .open label {
        display: flex;
        flex-direction: column;
        gap: 2px;
        font-size: 11px;
        color: var(--text-secondary);
      }
      .open .input {
        height: 28px;
        padding: 0 6px;
        font-size: 12.5px;
      }
      .open input.input {
        width: 6.5rem;
      }
      .views {
        display: flex;
        flex-wrap: wrap;
        gap: 2px 8px;
        margin: 0;
        padding: 0;
        list-style: none;
        font-size: 12px;
      }
      .acct {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 4px 6px;
      }
      .cap {
        margin: 8px 14px;
        font-size: 12px;
        color: var(--rk-tone-warn);
      }
      .muted-cell {
        color: var(--text-secondary);
      }
      .clip {
        max-width: 28rem;
      }
      .recent {
        display: flex;
        flex-wrap: wrap;
        gap: 6px 14px;
        margin: 0;
        padding: 0;
        list-style: none;
        font-size: 12.5px;
      }
      .recent .muted {
        font-size: 11.5px;
      }
    `,
  ],
  template: `
    <rk-page-shell
      title="Accounts"
      eyebrow="Portfolio Intelligence · Organisation"
      lede="The account is the unit of decision. These are optional observer views: objectives are derived, timelines, reconciliations and comparisons are built by workers on their own schedule — nothing waits for you."
      [kpis]="kpis()"
      kpiLabel="Organisation at a glance"
      [asOf]="readAt()"
      source="trading-account list · newest comparisons"
      testId="pi-home"
    >
      <form
        rkActions
        class="open"
        (submit)="$event.preventDefault(); open()"
        data-testid="pi-home-open-form"
        aria-label="Open a record by id"
      >
        <label>
          What
          <select
            class="input"
            name="kind"
            [ngModel]="openKind()"
            (ngModelChange)="openKind.set($event)"
          >
            <option value="accounts">Account</option>
            <option value="statistics">Statistic</option>
            <option value="comparisons">Comparison</option>
          </select>
        </label>
        <label>
          Id
          <input
            class="input"
            name="id"
            inputmode="numeric"
            autocomplete="off"
            placeholder="e.g. 7"
            [ngModel]="openId()"
            (ngModelChange)="openId.set($event ?? '')"
            data-testid="pi-home-open-id"
          />
        </label>
        <button
          type="submit"
          class="btn btn-sm"
          [disabled]="!openTarget()"
          data-testid="pi-home-open-go"
        >
          Open
        </button>
      </form>

      <div class="pi-stack">
        <rk-section
          title="Accounts"
          [count]="accountRows().length || null"
          countNoun="accounts"
          [level]="3"
          hint="Each account has an objective (derived from its risk profile until a person changes it), a timeline on one declared clock, its opportunity stream, its own cost model and a reconciliation against the reference ledger. Balances are the broker's, as last synced."
          [flush]="accountRows().length > 0"
          testId="pi-home-accounts-section"
        >
          <app-refresh-button
            rkToolbar
            [refreshing]="accountsLoading()"
            (refresh)="loadAccounts()"
          />
          <app-pi-state
            [state]="accounts()"
            shape="table"
            [count]="4"
            loadingLabel="Loading the accounts…"
            emptyText="This organisation has no trading accounts."
            why="Reading the account list needs accounts.read — open an account by its id in the header instead"
            (retry)="loadAccounts()"
          />
          @if (accountRows().length) {
            <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Accounts table">
              <table class="rk-table" data-testid="pi-home-accounts">
                <caption class="sr-only">
                  Trading accounts · balances in each account's currency · last synced in UTC
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Account</th>
                    <th scope="col">Broker</th>
                    <th scope="col">Currency</th>
                    <th scope="col" class="num">Balance</th>
                    <th scope="col" class="num">Equity</th>
                    <th scope="col">Last synced (UTC)</th>
                    <th scope="col">Views</th>
                  </tr>
                </thead>
                <tbody>
                  @for (a of accountRows(); track a.id) {
                    <tr>
                      <td>
                        <span class="acct">
                          <a
                            [routerLink]="['accounts', a.id, 'timeline']"
                            [attr.data-testid]="'pi-home-account-' + a.id"
                            >#{{ a.id }} {{ a.accountName ?? '' }}</a
                          >
                          <rk-chip [state]="typeState(a)" size="sm" />
                          @if (a.isActive === false) {
                            <rk-chip tone="warn" label="Inactive" size="sm" />
                          }
                        </span>
                      </td>
                      <td>{{ a.brokerName ?? a.brokerServer ?? '—' }}</td>
                      <td>{{ a.currency ?? 'not sent' }}</td>
                      <td class="num">{{ amount(a.balance, a.currency) }}</td>
                      <td class="num">{{ amount(a.equity, a.currency) }}</td>
                      <td class="muted-cell">{{ a.lastSyncedAt ? stamp(a.lastSyncedAt) : 'never' }}</td>
                      <td>
                        <ul class="views" [attr.aria-label]="'Views of account #' + a.id">
                          @for (v of views; track v.path) {
                            <li>
                              <a [routerLink]="['accounts', a.id, v.path]">{{ v.label }}</a>
                            </li>
                          }
                        </ul>
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
            @if (accountsCapped()) {
              <p class="cap" role="note" data-testid="pi-home-accounts-cap">
                ▲ The first {{ cap }} of {{ accountsTotal() }} accounts are shown — open any other by its id in
                the header.
              </p>
            }
          }
        </rk-section>

        <rk-section
          title="Recently opened statistics"
          [count]="recent().length || null"
          countNoun="statistics"
          [level]="3"
          hint="The statistics you opened in this browser, newest first. The engine keeps no list of statistics, so a statistic you have not opened is reached from its comparison or by id."
          testId="pi-home-recent"
        >
          @if (recent().length) {
            <ul class="recent" data-testid="pi-home-recent-statistics">
              @for (r of recent(); track r.id) {
                <li>
                  <a [routerLink]="['statistics', r.id]" [attr.data-testid]="'pi-home-recent-' + r.id"
                    >{{ r.name }}</a
                  >
                  <span class="muted">
                    #{{ r.id }}
                    @if (r.tradingAccountId) {
                      · account #{{ r.tradingAccountId }}
                    }
                    @if (r.comparisonId) {
                      · comparison #{{ r.comparisonId }}
                    }
                    @if (r.openedAtUtc) {
                      · opened {{ stamp(r.openedAtUtc) }}
                    }
                  </span>
                </li>
              }
            </ul>
          } @else {
            <p class="small muted" data-testid="pi-home-recent-none">
              None yet — a statistic you open (from a comparison, or by id in the header) is listed here.
            </p>
          }
        </rk-section>

        <rk-section
          title="Newest comparisons"
          [count]="comparisonRows().length || null"
          countNoun="comparisons"
          [level]="3"
          [hint]="
            'The ' +
            newestCount +
            ' most recently queued comparisons of the organisation, built by the comparison worker. A stale one ran on a policy stage that a later revision changed.'
          "
          [flush]="comparisonRows().length > 0"
          testId="pi-home-comparisons-section"
        >
          <app-refresh-button
            rkToolbar
            [refreshing]="comparisonsLoading()"
            (refresh)="loadComparisons()"
          />
          <app-pi-state
            [state]="comparisons()"
            shape="table"
            [count]="4"
            loadingLabel="Loading the newest comparisons…"
            unavailableTestId="pi-home-comparisons-unavailable"
            emptyText="No comparison has been queued in this organisation yet — the pipeline queues one when a strategy joins or leaves an account."
            (retry)="loadComparisons()"
          />
          @if (comparisonRows().length) {
            <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Newest comparisons table">
              <table class="rk-table" data-testid="pi-home-comparisons">
                <caption class="sr-only">
                  Newest comparisons · times in UTC
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Comparison</th>
                    <th scope="col">Status</th>
                    <th scope="col">Account / backtest</th>
                    <th scope="col">Subject strategy</th>
                    <th scope="col">Window (UTC)</th>
                    <th scope="col">Queued (UTC)</th>
                    <th scope="col">Finished (UTC)</th>
                    <th scope="col">Decision</th>
                  </tr>
                </thead>
                <tbody>
                  @for (c of comparisonRows(); track c.id) {
                    <tr>
                      <td>
                        <a [routerLink]="['comparisons', c.id]">#{{ c.id }}</a>
                        <span class="muted-cell"> {{ c.kind }} · {{ c.entryPoint }}</span>
                      </td>
                      <td>
                        <span class="acct">
                          <rk-chip [state]="statusState(c.status)" size="sm" />
                          @if (c.invalidatedAtUtc) {
                            <span [attr.data-testid]="'pi-home-stale-' + c.id">
                              <rk-chip
                                tone="warn"
                                label="Stale"
                                size="sm"
                                [hint]="c.invalidationReason ?? 'A later policy revision changed a stage this result ran on.'"
                              />
                            </span>
                          }
                        </span>
                      </td>
                      <td>
                        @if (c.tradingAccountId) {
                          <a [routerLink]="['accounts', c.tradingAccountId, 'timeline']"
                            >Account #{{ c.tradingAccountId }}</a
                          >
                        } @else if (c.portfolioBacktestRunId) {
                          <a [routerLink]="backtestRoute(c.portfolioBacktestRunId)"
                            >Backtest #{{ c.portfolioBacktestRunId }}</a
                          >
                        } @else {
                          —
                        }
                      </td>
                      <td>
                        @if (c.subjectStrategyId) {
                          <a
                            [routerLink]="strategyRoute(c.subjectStrategyId)"
                            [attr.data-testid]="'pi-home-subject-' + c.id"
                            >Strategy #{{ c.subjectStrategyId }}</a
                          >
                        } @else {
                          <span class="muted-cell">none</span>
                        }
                      </td>
                      <td>{{ day(c.windowFromUtc) }} → {{ day(c.windowToUtc) }}</td>
                      <td class="muted-cell">{{ stamp(c.queuedAtUtc) }}</td>
                      <td class="muted-cell">
                        {{ c.completedAtUtc ? stamp(c.completedAtUtc) : finishedText(c) }}
                      </td>
                      <td class="small clip">
                        @if (verdictOf(c); as v) {
                          <rk-chip [state]="v" size="sm" />
                        }
                        {{ summary(c) }}
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }
        </rk-section>
      </div>
    </rk-page-shell>
  `,
})
export class PiHomePageComponent implements OnInit {
  private readonly api = inject(ApiService);
  private readonly compare = inject(PiCompareApiService);
  private readonly router = inject(Router);
  private readonly activity = inject(PiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly views = VIEWS;
  readonly cap = HOME_ACCOUNT_CAP;
  readonly newestCount = HOME_COMPARISON_COUNT;

  readonly accounts = signal<PanelState<PagedData<TradingAccountDto>>>(LOADING);
  readonly accountsLoading = signal(false);
  readonly comparisons = signal<PiState<PagedData<PortfolioComparisonDto>>>(LOADING);
  readonly comparisonsLoading = signal(false);
  /** When the page last read its lists (the browser's clock at the answer). */
  readonly readAt = signal<string | null | undefined>(undefined);
  readonly recent = signal<RecentStatistic[]>([]);

  readonly accountRows = computed(() => {
    const s = this.accounts();
    return s.status === 'ready' ? (s.data?.data ?? []) : [];
  });
  readonly accountsTotal = computed(() => {
    const s = this.accounts();
    const d = s.status === 'ready' ? s.data : null;
    return d?.pager?.totalItemCount ?? d?.data?.length ?? 0;
  });
  readonly accountsCapped = computed(() => this.accountsTotal() > this.accountRows().length);
  readonly comparisonRows = computed(() => {
    const s = this.comparisons();
    return s.status === 'ready' ? (s.data?.data ?? []) : [];
  });

  /** Every figure counted from the rows the engine sent (never from what it withholds). */
  readonly kpis = computed<RkKpi[]>(() => {
    const out: RkKpi[] = [];
    if (this.accounts().status === 'ready') {
      const rows = this.accountRows();
      const paper = rows.filter((a) => a.isPaper).length;
      const currencies = [...new Set(rows.map((a) => a.currency).filter((c): c is string => !!c))];
      out.push(
        {
          label: 'Accounts',
          value: num(rows.length),
          unit: rows.length === 1 ? 'account' : 'accounts',
          caption: this.accountsCapped()
            ? `first ${rows.length} of ${num(this.accountsTotal())}`
            : 'in this organisation',
          testId: 'pi-home-kpi-accounts',
        },
        {
          label: 'Broker accounts',
          value: num(rows.length - paper),
          unit: 'of ' + num(rows.length),
          caption: 'not engine paper (Demo or Real at the broker)',
        },
        {
          label: 'Engine paper',
          value: num(paper),
          unit: 'of ' + num(rows.length),
          caption: 'simulated by the engine',
        },
        {
          label: 'Currencies',
          value: currencies.length ? currencies.join(' · ') : null,
          caption: currencies.length ? 'account currencies' : 'no currency sent',
        },
      );
    }
    if (this.comparisons().status === 'ready') {
      const rows = this.comparisonRows();
      const open = rows.filter((c) => !isTerminal(String(c.status))).length;
      const stale = rows.filter((c) => !!c.invalidatedAtUtc).length;
      out.push(
        {
          label: 'Comparisons in progress',
          value: num(open),
          unit: 'of ' + num(rows.length),
          caption: `queued or running, of the ${rows.length} newest`,
          tone: open > 0 ? 'info' : undefined,
        },
        {
          label: 'Stale comparisons',
          value: num(stale),
          unit: 'of ' + num(rows.length),
          caption: 'a later policy revision changed a stage they ran on',
          tone: stale > 0 ? 'warn' : undefined,
        },
      );
    }
    return out;
  });

  readonly openKind = signal<'accounts' | 'statistics' | 'comparisons'>('accounts');
  readonly openId = signal('');
  readonly openTarget = computed(() => {
    const id = positiveId(String(this.openId()).trim());
    if (id === null) return null;
    const k = this.openKind();
    return k === 'accounts' ? ['accounts', id, 'timeline'] : [k, id];
  });

  ngOnInit(): void {
    this.recent.set(readRecentStatistics());
    this.loadAccounts();
    this.loadComparisons();
    if (this.activity) {
      const sub = this.activity.changes('comparisons').subscribe(() => this.loadComparisons());
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  loadAccounts(): void {
    this.accountsLoading.set(true);
    this.api
      .post<ResponseData<PagedData<TradingAccountDto>>>(
        '/trading-account/list',
        {
          currentPage: 1,
          itemCountPerPage: HOME_ACCOUNT_CAP,
          filter: {},
          sortBy: 'Id',
          sortDirection: 'asc',
        },
        { silent: true },
      )
      .subscribe({
        next: (r) => {
          this.accountsLoading.set(false);
          this.readAt.set(new Date().toISOString());
          this.accounts.set(
            envelopeState(r, 'The engine refused the account list.', (d) => !d?.data?.length),
          );
        },
        error: (e) => {
          this.accountsLoading.set(false);
          this.accounts.set(
            failureState(e, 'Could not load the accounts — open one by id in the header.'),
          );
        },
      });
  }

  loadComparisons(): void {
    this.comparisonsLoading.set(true);
    this.compare.list({ itemCountPerPage: HOME_COMPARISON_COUNT }).subscribe({
      next: (r) => {
        this.comparisonsLoading.set(false);
        this.readAt.set(new Date().toISOString());
        this.comparisons.set(
          piEnvelope(r, 'The engine refused the comparison list.', (d) => !d?.data?.length),
        );
      },
      error: (e) => {
        this.comparisonsLoading.set(false);
        this.comparisons.set(piFailure(e, 'Could not load comparisons.'));
      },
    });
  }

  open(): void {
    const t = this.openTarget();
    if (t) void this.router.navigate(['/portfolio-intelligence', ...t]);
  }

  typeState(a: TradingAccountDto): RkState {
    return a.isPaper
      ? { tone: 'neutral', label: 'Engine paper' }
      : { tone: 'info', label: `Broker ${a.accountType ?? ''}`.trim() };
  }

  statusState(status: string): RkState {
    return progressState(status);
  }

  /** The comparison's verdict chip, from its decision payload (none while it runs or when unparsable). */
  verdictOf(c: PortfolioComparisonDto): RkState | null {
    const v = decisionOf(c)?.disposition ?? null;
    return v ? verdictState(v) : null;
  }

  summary(c: PortfolioComparisonDto): string {
    return (
      decisionOf(c)?.summary ?? c.failureReason ?? (isTerminal(c.status) ? '—' : 'In progress')
    );
  }

  finishedText(c: PortfolioComparisonDto): string {
    return isTerminal(String(c.status)) ? 'not recorded' : 'not yet';
  }

  amount(v: number | null | undefined, ccy: string | null): string {
    return money(v, ccy);
  }

  stamp(iso: string): string {
    return utcStamp(iso);
  }

  day(iso: string): string {
    return utcDate(iso);
  }

  strategyRoute(id: number) {
    return tradingRoute.strategy(id);
  }

  backtestRoute(id: number) {
    return tradingRoute.portfolioBacktest(id);
  }
}
