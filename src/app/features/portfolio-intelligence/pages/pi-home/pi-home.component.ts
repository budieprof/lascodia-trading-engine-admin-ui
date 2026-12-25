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
import { LOADING } from '@features/research-studio/model/panel-state';

import { PiStateComponent } from '../../components/pi-state/pi-state.component';
import { PiStatisticsListComponent } from '../../components/pi-statistics-list/pi-statistics-list.component';
import { piEnvelope, piFailure, type PiState } from '../../model/pi-availability';
import { decisionOf, isTerminal } from '../../model/pi-compare';
import { positiveId, reconciliationTone, utcDate } from '../../model/pi-logic';
import { piAccountRoute, tradingRoute } from '../../model/pi-routes';
import { filteredCaption, totalIn, totalOf, totalsEntries } from '../../model/pi-totals';
import { PiActivityService } from '../../services/pi-activity.service';
import { PiApiService, PiCompareApiService } from '../../services/pi-api.service';
import type { PortfolioComparisonDto } from '../../types/pi-compare.types';
import type { PortfolioAccountSummaryDto, PortfolioListPage } from '../../types/pi.types';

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
 * Portfolio Intelligence landing (brief A2): the organisation's accounts as PI knows them (`GET accounts/summary`,
 * portfolio.read — objective version, reconciliation, open comparisons / decisions, allocation, authority per account;
 * the KPIs are the engine's totals), the organisation's newest statistics (`GET statistics/list`) and its newest
 * comparisons (PI-2; their KPIs are the engine's totals over the whole list). "Open by id" stays in the header. Nothing
 * here waits for the reader: objectives are derived, timelines and comparisons are built by workers.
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
    PiStatisticsListComponent,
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
      source="accounts summary · newest comparisons"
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
          hint="Each account has an objective (derived from its risk profile until a person changes it), a timeline on one declared clock, its opportunity stream, its own cost model and a reconciliation against the reference ledger. Balances are the broker's, as last synced; the other columns are what Portfolio Intelligence recorded for the account."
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
            unavailableTestId="pi-home-accounts-unavailable"
            unavailableText="This engine does not serve the accounts summary yet — open an account by its id in the header."
            (retry)="loadAccounts()"
          />
          @if (accountRows().length) {
            <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Accounts table">
              <table class="rk-table" data-testid="pi-home-accounts">
                <caption class="sr-only">
                  Trading accounts · balances in each account's currency · times in UTC
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Account</th>
                    <th scope="col">Broker</th>
                    <th scope="col">Currency</th>
                    <th scope="col" class="num">Balance</th>
                    <th scope="col" class="num">Equity</th>
                    <th scope="col">Last synced (UTC)</th>
                    <th scope="col">Objective</th>
                    <th scope="col">Reconciliation</th>
                    <th scope="col" class="num">Comparisons open</th>
                    <th scope="col" class="num">Decisions open</th>
                    <th scope="col">Allocation</th>
                    <th scope="col">Authority</th>
                    <th scope="col">Views</th>
                  </tr>
                </thead>
                <tbody>
                  @for (a of accountRows(); track a.tradingAccountId) {
                    <tr [attr.data-testid]="'pi-home-account-row-' + a.tradingAccountId">
                      <td>
                        <span class="acct">
                          <a
                            [routerLink]="['accounts', a.tradingAccountId, 'timeline']"
                            [attr.data-testid]="'pi-home-account-' + a.tradingAccountId"
                            >#{{ a.tradingAccountId }} {{ a.accountName ?? '' }}</a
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
                      <td class="muted-cell">{{
                        a.lastSyncedAtUtc ? stamp(a.lastSyncedAtUtc) : 'never'
                      }}</td>
                      <td [attr.data-testid]="'pi-home-objective-' + a.tradingAccountId">
                        <a [routerLink]="['accounts', a.tradingAccountId, 'objective']">{{
                          a.objectiveVersion === null ? 'Derived default' : 'v' + a.objectiveVersion
                        }}</a>
                        @if (a.objectiveVersion === null) {
                          <span class="muted-cell"> (not stored yet)</span>
                        }
                      </td>
                      <td [attr.data-testid]="'pi-home-recon-' + a.tradingAccountId">
                        @if (a.reconciliationStatus) {
                          <rk-chip
                            [tone]="reconTone(a.reconciliationStatus)"
                            [label]="a.reconciliationStatus"
                            size="sm"
                            [hint]="
                              a.reconciliationComputedAtUtc
                                ? 'computed ' + stamp(a.reconciliationComputedAtUtc)
                                : null
                            "
                          />
                        } @else {
                          <span class="muted-cell">not recorded</span>
                        }
                      </td>
                      <td class="num" [attr.data-testid]="'pi-home-cmp-' + a.tradingAccountId">
                        <a [routerLink]="['accounts', a.tradingAccountId, 'comparisons']">{{
                          ofText(a.comparisonsOpen, a.comparisonsTotal)
                        }}</a>
                        @if (a.comparisonsStale > 0) {
                          <span class="muted-cell"> · {{ a.comparisonsStale }} stale</span>
                        }
                      </td>
                      <td class="num" [attr.data-testid]="'pi-home-dec-' + a.tradingAccountId">
                        <a
                          [routerLink]="['decisions']"
                          [queryParams]="{ accountId: a.tradingAccountId }"
                          >{{ ofText(a.decisionsOpen, a.decisionsTotal) }}</a
                        >
                        @if (a.applicationsOpen > 0) {
                          <span class="muted-cell">
                            · {{ a.applicationsOpen }} proposed application{{
                              a.applicationsOpen === 1 ? '' : 's'
                            }}</span
                          >
                        }
                      </td>
                      <td [attr.data-testid]="'pi-home-alloc-' + a.tradingAccountId">
                        <a [routerLink]="['accounts', a.tradingAccountId, 'allocation']">
                          <rk-chip
                            [tone]="a.allocationManaged ? 'info' : 'neutral'"
                            [label]="a.allocationManaged ? 'Managed (live)' : 'Not managed'"
                            size="sm"
                          />
                        </a>
                      </td>
                      <td [attr.data-testid]="'pi-home-authority-' + a.tradingAccountId">
                        @if (a.authorityLevel) {
                          <a [routerLink]="['accounts', a.tradingAccountId, 'authority']">{{
                            a.authorityLevel
                          }}</a>
                          @if (a.authorityEvaluatedAtUtc) {
                            <span class="muted-cell"> · {{ day(a.authorityEvaluatedAtUtc) }}</span>
                          }
                        } @else {
                          <span class="muted-cell">not evaluated</span>
                        }
                      </td>
                      <td>
                        <ul
                          class="views"
                          [attr.aria-label]="'Views of account #' + a.tradingAccountId"
                        >
                          @for (v of views; track v.path) {
                            <li>
                              <a [routerLink]="['accounts', a.tradingAccountId, v.path]">{{
                                v.label
                              }}</a>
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
                ▲ The first {{ cap }} of {{ accountsTotal() }} accounts are shown — open any other
                by its id in the header.
              </p>
            }
          }
        </rk-section>

        <rk-section
          title="Newest statistics"
          [level]="3"
          hint="The organisation's statistics as the engine stores them, newest computed first — each with its units, clock and the account or comparison it belongs to. An account's and a comparison's own statistics are listed on their pages."
          [flush]="true"
          testId="pi-home-recent"
        >
          <app-pi-statistics-list
            label="Newest statistics"
            testId="pi-home-recent-statistics"
            linkPrefix="pi-home-recent-"
            emptyText="No statistic is stored yet — the timeline and comparison workers compute them."
          />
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
            <div
              class="rk-table-wrap"
              tabindex="0"
              role="region"
              aria-label="Newest comparisons table"
            >
              <table class="rk-table" data-testid="pi-home-comparisons">
                <caption class="sr-only"> Newest comparisons · times in UTC </caption>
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
                                [hint]="
                                  c.invalidationReason ??
                                  'A later policy revision changed a stage this result ran on.'
                                "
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
  private readonly pi = inject(PiApiService);
  private readonly compare = inject(PiCompareApiService);
  private readonly router = inject(Router);
  private readonly activity = inject(PiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly views = VIEWS;
  readonly cap = HOME_ACCOUNT_CAP;
  readonly newestCount = HOME_COMPARISON_COUNT;

  readonly accounts = signal<PiState<PortfolioListPage<PortfolioAccountSummaryDto>>>(LOADING);
  readonly accountsLoading = signal(false);
  readonly comparisons = signal<PiState<PortfolioListPage<PortfolioComparisonDto>>>(LOADING);
  readonly comparisonsLoading = signal(false);
  /** When the page last read its lists (the kit's read-time as-of, §13.5: neither list sends an engine time). */
  readonly readAt = signal<string | null | undefined>(undefined);

  readonly accountRows = computed(() => {
    const s = this.accounts();
    return s.status === 'ready' ? (s.data?.data ?? []) : [];
  });
  readonly accountsTotal = computed(() => {
    const s = this.accounts();
    const d = s.status === 'ready' ? s.data : null;
    return totalOf(d?.totals) ?? d?.pager?.totalItemCount ?? d?.data?.length ?? 0;
  });
  readonly accountsCapped = computed(() => this.accountsTotal() > this.accountRows().length);
  readonly comparisonRows = computed(() => {
    const s = this.comparisons();
    return s.status === 'ready' ? (s.data?.data ?? []) : [];
  });

  /**
   * The engine's totals (contract §2 / §15: counted over every account and every comparison, withheld rows never
   * counted) — nothing counted over the rows shown. An engine without totals leaves the figure "not sent".
   */
  readonly kpis = computed<RkKpi[]>(() => {
    const out: RkKpi[] = [];
    const acc = this.accounts();
    if (acc.status === 'ready') {
      const t = acc.data?.totals;
      const total = totalOf(t);
      const broker = totalIn(t, 'byKind', 'broker');
      const paper = totalIn(t, 'byKind', 'paper');
      const inactive = totalIn(t, 'flags', 'inactive');
      const currencies = totalsEntries(t, 'byCurrency');
      out.push(
        {
          label: 'Accounts',
          value: num(total),
          unit: total === 1 ? 'account' : 'accounts',
          caption: total === null ? 'totals not sent by this engine' : 'in this organisation',
          testId: 'pi-home-kpi-accounts',
        },
        {
          label: 'Broker accounts',
          value: num(broker),
          unit: total === null ? undefined : 'of ' + num(total),
          caption: 'not engine paper (Demo or Real at the broker)',
          testId: 'pi-home-kpi-broker',
        },
        {
          label: 'Engine paper',
          value: num(paper),
          unit: total === null ? undefined : 'of ' + num(total),
          caption: 'simulated by the engine',
          testId: 'pi-home-kpi-paper',
        },
        {
          label: 'Currencies',
          value: currencies.length
            ? currencies.map((c) => `${c.key} ${num(c.count)}`).join(' · ')
            : null,
          caption: currencies.length
            ? 'accounts per currency'
            : t
              ? 'no currency sent'
              : 'totals not sent by this engine',
          testId: 'pi-home-kpi-currencies',
        },
        {
          label: 'Inactive',
          value: num(inactive),
          unit: total === null ? undefined : 'of ' + num(total),
          caption: 'accounts switched inactive',
          tone: inactive ? 'warn' : undefined,
          testId: 'pi-home-kpi-inactive',
        },
      );
    }
    const cmp = this.comparisons();
    if (cmp.status === 'ready') {
      const t = cmp.data?.totals;
      const open = totalIn(t, 'byStatus', 'Queued', 'Running');
      const stale = totalIn(t, 'flags', 'stale');
      out.push(
        {
          label: 'Comparisons in progress',
          value: num(open),
          caption: `queued or running, ${filteredCaption(t)}`,
          tone: open ? 'info' : undefined,
          testId: 'pi-home-kpi-comparisons-open',
        },
        {
          label: 'Stale comparisons',
          value: num(stale),
          caption: `a later policy revision changed a stage they ran on, ${filteredCaption(t)}`,
          tone: stale ? 'warn' : undefined,
          testId: 'pi-home-kpi-comparisons-stale',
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
    this.loadAccounts();
    this.loadComparisons();
    if (this.activity) {
      const sub = this.activity.changes('comparisons').subscribe(() => this.loadComparisons());
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  /** `GET accounts/summary` (portfolio.read — no accounts.read needed), ordered by account id. */
  loadAccounts(): void {
    this.accountsLoading.set(true);
    this.pi.accountsSummary({ currentPage: 1, itemCountPerPage: HOME_ACCOUNT_CAP }).subscribe({
      next: (r) => {
        this.accountsLoading.set(false);
        this.readAt.set(new Date().toISOString());
        this.accounts.set(
          piEnvelope(r, 'The engine refused the accounts summary.', (d) => !d?.data?.length),
        );
      },
      error: (e) => {
        this.accountsLoading.set(false);
        this.accounts.set(
          piFailure(e, 'Could not load the accounts — open one by id in the header.'),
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

  typeState(a: PortfolioAccountSummaryDto): RkState {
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

  reconTone(status: string) {
    return reconciliationTone(status);
  }

  /** "1 of 4" — open of total. */
  ofText(open: number | null | undefined, total: number | null | undefined): string {
    if (open == null || total == null) return 'not recorded';
    return total === 0 ? 'none' : `${num(open)} of ${num(total)}`;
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
