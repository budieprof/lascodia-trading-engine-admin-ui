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
import { ActivatedRoute, Router, RouterLink } from '@angular/router';

import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import {
  RkChipComponent,
  RkPageShellComponent,
  RkSectionComponent,
  num,
  utcStamp,
  verdictState,
  type RkKpi,
  type RkState,
} from '@shared/components/research-kit';
import { LOADING } from '@features/research-studio/model/panel-state';

import { PiAccountPickerComponent } from '../../components/pi-account-picker/pi-account-picker.component';
import { PiStateComponent } from '../../components/pi-state/pi-state.component';
import { piEnvelope, piFailure, type PiState } from '../../model/pi-availability';
import {
  COMMISSION_STATUS_LABEL,
  OBSERVATION_KIND_LABEL,
  commissionOutcomeState,
  COMMISSION_OPEN_STATUSES,
  COMMISSION_REFUSED_STATUSES,
  kindLabel,
  preRegistrationState,
  preRegistrationView,
  returnVerdictOf,
} from '../../model/pi-investigate';
import { piAccountRoute, piRoute, riRoute, tradingRoute } from '../../model/pi-routes';
import { filteredCaption, totalIn, totalOf, totalsEntries } from '../../model/pi-totals';
import { queryId, queryPage, queryText, writeQuery } from '../../model/pi-url';
import { PiActivityService } from '../../services/pi-activity.service';
import { PiInvestigateApiService } from '../../services/pi-investigate-api.service';
import { COMMISSION_STATUSES, type PortfolioCommissionDto } from '../../types/pi-investigate.types';
import type { PortfolioListPage } from '../../types/pi.types';

const KINDS = [
  'ContributionFell',
  'DrawdownImprovedAfterAdmission',
  'DeteriorateTogether',
  'LittleCapital',
  'AllocationKeepsChanging',
  'SharedExposureConcentration',
  'InsufficientEvidence',
];
const PAGE = 20;

/**
 * PI-4 commissions (FR-P17): every bounded question the portfolio sent to research, with its outcome kind and status
 * (ONE chip), the research it opened, the comparison it returned with that comparison's verdict, and the decision fixed
 * in advance. Filters (account, status, observation kind, page) live in the URL.
 */
@Component({
  selector: 'app-pi-commissions',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    RefreshButtonComponent,
    RkChipComponent,
    RkPageShellComponent,
    RkSectionComponent,
    PiAccountPickerComponent,
    PiStateComponent,
  ],
  styleUrls: ['../../../research-studio/styles/rs-ops.scss', '../../styles/pi.scss'],
  styles: [
    `
      .q {
        display: -webkit-box;
        -webkit-line-clamp: 2;
        -webkit-box-orient: vertical;
        overflow: hidden;
        min-width: 14rem;
        max-width: 28rem;
        font-size: 12px;
        color: var(--text-secondary);
      }
      .prereg {
        max-width: 18rem;
        overflow-wrap: anywhere;
      }
      .problem {
        color: var(--loss);
        font-size: 12px;
        margin: 4px 0 0;
      }
    `,
  ],
  template: `
    <rk-page-shell
      title="Commissions"
      eyebrow="Portfolio Intelligence · Investigate"
      lede="Each commission is an RI question with a queued investigation the Research Director ranks and funds with everything else. Portfolio Intelligence runs nothing itself, applies nothing to an account, and nothing here waits for you."
      [kpis]="kpis()"
      kpiLabel="Commissions"
      [asOf]="readAt()"
      source="engine commissions list"
      testId="pi-cms-page"
    >
      <ng-container rkActions>
        <a class="btn btn-sm" routerLink="/portfolio-intelligence/observations">Observations</a>
        <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
      </ng-container>

      <rk-section
        title="Bounded questions sent to research"
        [count]="total()"
        countNoun="commissions"
        hint="Newest first. One chip carries the outcome kind and the status; the returned comparison carries its verdict."
        [flush]="rows().length > 0"
      >
        <form rkToolbar class="pi-toolbar" (ngSubmit)="apply()" aria-label="Filter commissions">
          <app-pi-account-picker
            [value]="accountId()"
            (valueChange)="accountId.set($event)"
            (invalidText)="badFilter.set('“' + $event + '” is not an account id.')"
            testId="pi-cms-account"
          />
          <label>
            Status
            <select class="input" name="status" [(ngModel)]="status" data-testid="pi-cms-status">
              <option value="">Any status</option>
              @for (s of statuses; track s) {
                <option [value]="s">{{ statusLabel[s] ?? s }}</option>
              }
            </select>
          </label>
          <label>
            Observation
            <select class="input" name="kind" [(ngModel)]="kind" data-testid="pi-cms-kind">
              <option value="">Any observation</option>
              @for (k of kinds; track k) {
                <option [value]="k">{{ kindLabels[k] ?? k }}</option>
              }
            </select>
          </label>
          <button type="submit" class="btn btn-sm" data-testid="pi-cms-filter">Filter</button>
        </form>
        @if (badFilter(); as b) {
          <p class="problem" role="alert" data-testid="pi-cms-bad-filter">{{ b }}</p>
        }

        <app-pi-state
          [state]="state()"
          shape="table"
          unavailableTestId="pi-cms-unavailable"
          emptyText="No commission yet. The commission worker sends an observation to research on its own once its evidence supports a bounded question."
          (retry)="load()"
        />

        @if (rows().length) {
          <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Commissions table">
            <table class="rk-table" data-testid="pi-cms-table">
              <caption class="sr-only"> Commissions, newest first · times in UTC </caption>
              <thead>
                <tr>
                  <th scope="col">Commission</th>
                  <th scope="col">Account</th>
                  <th scope="col">Observation</th>
                  <th scope="col">Outcome · status</th>
                  <th scope="col">Research</th>
                  <th scope="col">Returned verdict</th>
                  <th scope="col">Decision fixed in advance</th>
                  <th scope="col">Created (UTC)</th>
                </tr>
              </thead>
              <tbody>
                @for (c of rows(); track c.id) {
                  <tr [attr.data-testid]="'pi-cms-row-' + c.id">
                    <td>
                      <a [routerLink]="piRoute.commission(c.id)">#{{ c.id }}</a>
                      <div class="q" [attr.title]="c.question">{{ c.question }}</div>
                    </td>
                    <td>
                      @if (accountRoute(c.tradingAccountId); as r) {
                        <a [routerLink]="r">Account #{{ c.tradingAccountId }}</a>
                      } @else if (c.portfolioBacktestRunId) {
                        <a [routerLink]="tradingRoute.portfolioBacktest(c.portfolioBacktestRunId)"
                          >Backtest #{{ c.portfolioBacktestRunId }}</a
                        >
                      } @else {
                        <span class="muted">none</span>
                      }
                    </td>
                    <td class="small">
                      {{ kindLabel(c.observationKind) }}
                      <div class="muted">evidence {{ num(c.evidenceVolume) }}</div>
                    </td>
                    <td>
                      <rk-chip [state]="outcomeState(c)" size="sm" />
                      @if (c.replayCount > 0) {
                        <div class="small muted">replayed {{ c.replayCount }}×</div>
                      }
                    </td>
                    <td class="small">
                      @if (c.investigationId) {
                        <a [routerLink]="riRoute.investigation(c.investigationId)"
                          >investigation #{{ c.investigationId }}</a
                        >
                      } @else {
                        <span class="muted">none</span>
                      }
                    </td>
                    <td class="small" [attr.data-testid]="'pi-cms-verdict-' + c.id">
                      @if (c.returnComparisonId) {
                        <a [routerLink]="piRoute.comparison(c.returnComparisonId)"
                          >comparison #{{ c.returnComparisonId }}</a
                        >
                        @if (verdictChip(c); as v) {
                          <div><rk-chip [state]="v" size="sm" /></div>
                        }
                      } @else {
                        <span class="muted">not returned yet</span>
                      }
                    </td>
                    <td class="small prereg" [attr.data-testid]="'pi-cms-prereg-' + c.id">
                      @let pr = preReg(c);
                      <rk-chip [state]="preRegState(pr)" size="sm" />
                      <div>{{ pr.state === 'available' ? pr.decision : pr.text }}</div>
                    </td>
                    <td class="small">{{ stamp(c.createdAtUtc) }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
        <div rkFooter class="pager" data-testid="pi-cms-pager">
          @if (total() > 0) {
            <button
              type="button"
              class="btn btn-sm"
              [disabled]="page() <= 1"
              (click)="go(page() - 1)"
            >
              Previous
            </button>
            <span class="small"
              >Showing {{ from() }}–{{ to() }} of {{ num(total()) }} · page {{ page() }} of
              {{ pages() }}</span
            >
            <button
              type="button"
              class="btn btn-sm"
              [disabled]="page() >= pages()"
              (click)="go(page() + 1)"
            >
              Next
            </button>
          }
        </div>
      </rk-section>
    </rk-page-shell>
  `,
})
export class PiCommissionsPageComponent implements OnInit {
  private readonly api = inject(PiInvestigateApiService);
  private readonly route = inject(ActivatedRoute, { optional: true });
  private readonly router = inject(Router);
  private readonly activity = inject(PiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly statuses = COMMISSION_STATUSES;
  readonly statusLabel = COMMISSION_STATUS_LABEL;
  readonly kinds = KINDS;
  readonly kindLabels = OBSERVATION_KIND_LABEL;
  readonly kindLabel = kindLabel;
  readonly outcomeState = commissionOutcomeState;
  readonly preReg = preRegistrationView;
  readonly preRegState = preRegistrationState;
  readonly piRoute = piRoute;
  readonly riRoute = riRoute;
  readonly tradingRoute = tradingRoute;
  readonly num = num;
  readonly accountId = signal<number | null>(null);
  status = '';
  kind = '';
  readonly badFilter = signal<string | null>(null);
  readonly page = signal(1);
  readonly loading = signal(false);
  readonly readAt = signal<string | null | undefined>(undefined);
  readonly state = signal<PiState<PortfolioListPage<PortfolioCommissionDto>>>(LOADING);
  readonly rows = computed(() =>
    this.state().status === 'ready' ? (this.state().data?.data ?? []) : [],
  );
  readonly total = computed(() =>
    this.state().status === 'ready'
      ? (totalOf(this.state().data?.totals) ??
        this.state().data?.pager?.totalItemCount ??
        this.rows().length)
      : 0,
  );
  readonly pages = computed(() => Math.max(1, Math.ceil(this.total() / PAGE)));
  readonly from = computed(() => (this.total() === 0 ? 0 : (this.page() - 1) * PAGE + 1));
  readonly to = computed(() => (this.page() - 1) * PAGE + this.rows().length);

  /** The engine's totals over the whole filtered list (`totals.byStatus` / `byKind`, contract §12) — never the page. */
  readonly kpis = computed<RkKpi[]>(() => {
    if (this.state().status !== 'ready') return [];
    const t = this.state().data?.totals;
    const of = filteredCaption(t);
    const kinds = totalsEntries(t, 'byKind').filter((k) => k.count > 0);
    return [
      {
        label: 'Commissions',
        value: num(this.total()),
        unit: 'in all',
        caption: 'matching the filters',
        testId: 'pi-cms-kpi-total',
      },
      {
        label: 'Open',
        value: num(totalIn(t, 'byStatus', ...COMMISSION_OPEN_STATUSES)),
        unit: 'research running',
        caption: of,
        testId: 'pi-cms-kpi-open',
      },
      {
        label: 'Settled',
        value: num(totalIn(t, 'byStatus', 'Settled')),
        unit: 'research returned',
        caption: of,
        testId: 'pi-cms-kpi-settled',
      },
      {
        label: 'Refused / from memory',
        value: num(totalIn(t, 'byStatus', ...COMMISSION_REFUSED_STATUSES)),
        unit: 'no new research',
        caption: of,
        testId: 'pi-cms-kpi-refused',
      },
      {
        label: 'Most common kind',
        value: kinds.length ? kinds[0].key : null,
        unit: kinds.length ? `${num(kinds[0].count)} commissions` : undefined,
        caption: kinds.length
          ? `observation kind, ${of}`
          : t
            ? 'none'
            : 'totals not sent by this engine',
        testId: 'pi-cms-kpi-kind',
      },
    ];
  });

  ngOnInit(): void {
    if (this.route) {
      this.accountId.set(queryId(this.route, 'accountId'));
      this.status = queryText(this.route, 'status');
      this.kind = queryText(this.route, 'kind');
      this.page.set(queryPage(this.route));
    }
    this.load();
    if (this.activity) {
      const sub = this.activity.changes('commissions').subscribe(() => this.load(true));
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  accountRoute(id: number | null): (string | number)[] | null {
    return piAccountRoute(id);
  }

  verdictChip(c: PortfolioCommissionDto): RkState | null {
    const v = returnVerdictOf(c);
    return v?.disposition ? verdictState(v.disposition) : null;
  }

  stamp(iso: string | null): string {
    return utcStamp(iso);
  }

  apply(): void {
    this.badFilter.set(null);
    this.page.set(1);
    this.syncUrl();
    this.load();
  }

  go(p: number): void {
    this.page.set(p);
    this.syncUrl();
    this.load();
  }

  private syncUrl(): void {
    if (!this.route) return;
    try {
      writeQuery(this.router, this.route, {
        accountId: this.accountId(),
        status: this.status,
        kind: this.kind,
        page: this.page(),
      });
    } catch {
      /* a host without a routed ActivatedRoute (specs): the filter still applies */
    }
  }

  load(quiet = false): void {
    this.loading.set(true);
    if (!quiet || this.state().status !== 'ready') this.state.set(LOADING);
    this.api
      .commissions({
        accountId: this.accountId(),
        status: this.status || null,
        kind: this.kind || null,
        currentPage: this.page(),
        itemCountPerPage: PAGE,
      })
      .subscribe({
        next: (r) => {
          this.loading.set(false);
          this.readAt.set(new Date().toISOString());
          this.state.set(
            piEnvelope(r, 'The engine refused the commissions.', (d) => !d?.data?.length),
          );
        },
        error: (e) => {
          this.loading.set(false);
          this.state.set(piFailure(e, 'Could not load the commissions.'));
        },
      });
  }
}
