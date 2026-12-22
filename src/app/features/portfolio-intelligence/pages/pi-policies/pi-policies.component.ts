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
import { ActivatedRoute, RouterLink } from '@angular/router';

import type { PagedData } from '@core/api/api.types';
import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import { PanelStateComponent } from '@features/research-studio/components/panel-state/panel-state.component';
import {
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '@features/research-studio/model/panel-state';

import { SAVE_NEVER_LIVE, statusTone } from '../../model/pi-author';
import { positiveId, utc } from '../../model/pi-logic';
import { PiActivityService } from '../../services/pi-activity.service';
import { PiAuthorApiService } from '../../services/pi-author-api.service';
import type { PortfolioPolicyDto } from '../../types/pi-author.types';

const STATUSES = ['', 'Draft', 'Frozen', 'Shadow', 'Applied', 'Retired'];
const PAGE = 20;

/**
 * The organisation's portfolio policies (FR-P15), most recently changed first, with their saved and stale comparison
 * counts. Filter by account and status; open one to edit its source / visual model, revisions and diffs. "New policy"
 * needs `portfolio.manage`. Re-read on `policy.saved` / `policy.statusChanged` / `comparison.invalidated`.
 */
@Component({
  selector: 'app-pi-policies',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, RouterLink, PanelStateComponent, RefreshButtonComponent],
  styleUrls: ['../../../research-studio/styles/rs-ops.scss', '../../styles/pi.scss'],
  template: `
    <div class="panel__head">
      <h2>Policies</h2>
      <span class="row">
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
      </span>
    </div>
    <p class="small muted" role="note">{{ neverLive }}</p>

    <form class="filters" (ngSubmit)="apply()" aria-label="Filter policies">
      <label>
        Account id
        <input
          class="input"
          name="accountId"
          inputmode="numeric"
          [(ngModel)]="accountText"
          data-testid="pi-pols-account"
        />
      </label>
      <label>
        Status
        <select class="input" name="status" [(ngModel)]="status" data-testid="pi-pols-status">
          @for (s of statuses; track s) {
            <option [value]="s">{{ s || 'Any' }}</option>
          }
        </select>
      </label>
      <button type="submit" class="btn btn-sm" data-testid="pi-pols-apply">Apply</button>
      @if (filterProblem()) {
        <span class="small bad" role="alert">{{ filterProblem() }}</span>
      }
    </form>

    <app-rs-panel-state
      [state]="state()"
      (retry)="load()"
      emptyText="No policy matches. A policy is a bounded definition the replay runs; create one to compare alternatives."
    />
    @if (rows().length) {
      <div class="tbl-wrap" tabindex="0" role="region" aria-label="Policies">
        <table class="tbl" data-testid="pi-pols-table">
          <caption class="sr-only">
            Portfolio policies, most recently changed first
          </caption>
          <thead>
            <tr>
              <th scope="col">Policy</th>
              <th scope="col">Status</th>
              <th scope="col">Scope</th>
              <th scope="col">Version</th>
              <th scope="col">Comparisons (stale)</th>
              <th scope="col">Updated (UTC)</th>
            </tr>
          </thead>
          <tbody>
            @for (p of rows(); track p.id) {
              <tr [attr.data-testid]="'pi-pols-row-' + p.id">
                <td>
                  <a [routerLink]="['/portfolio-intelligence/policies', p.id]"
                    >#{{ p.id }} {{ p.name }}</a
                  >
                </td>
                <td>
                  <span class="pill" [class]="'pill tone-' + tone(p.status)">{{ p.status }}</span>
                </td>
                <td>
                  @if (p.tradingAccountId) {
                    <a
                      [routerLink]="[
                        '/portfolio-intelligence/accounts',
                        p.tradingAccountId,
                        'timeline',
                      ]"
                      >Account #{{ p.tradingAccountId }}</a
                    >
                  } @else if (p.portfolioBacktestRunId) {
                    Portfolio backtest #{{ p.portfolioBacktestRunId }}
                  }
                </td>
                <td>
                  v{{ p.version }} <code class="small">{{ p.hash.slice(0, 12) }}</code>
                </td>
                <td>{{ p.savedComparisons }} ({{ p.staleComparisons }} stale)</td>
                <td>{{ utc(p.updatedAtUtc) }}</td>
              </tr>
            }
          </tbody>
        </table>
      </div>
      <div class="pager" data-testid="pi-pols-pager">
        <button type="button" class="btn btn-sm" [disabled]="page() <= 1" (click)="go(page() - 1)">
          Previous
        </button>
        <span class="small">Page {{ page() }} of {{ pages() }} · {{ total() }} policies</span>
        <button
          type="button"
          class="btn btn-sm"
          [disabled]="page() >= pages()"
          (click)="go(page() + 1)"
        >
          Next
        </button>
      </div>
    }
  `,
})
export class PiPoliciesPageComponent implements OnInit {
  private readonly api = inject(PiAuthorApiService);
  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute, { optional: true });
  private readonly activity = inject(PiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly canManage = this.auth.hasPermission(Permission.PortfolioManage);
  readonly neverLive = SAVE_NEVER_LIVE;
  readonly statuses = STATUSES;
  readonly utc = utc;
  readonly tone = statusTone;

  accountText = '';
  status = '';
  accountId: number | null = null;
  readonly filterProblem = signal<string | null>(null);
  readonly page = signal(1);
  readonly loading = signal(false);
  readonly state = signal<PanelState<PagedData<PortfolioPolicyDto>>>(LOADING);
  readonly rows = computed(() => this.state().data?.data ?? []);
  readonly total = computed(() => this.state().data?.pager?.totalItemCount ?? this.rows().length);
  readonly pages = computed(() => Math.max(1, Math.ceil(this.total() / PAGE)));

  ngOnInit(): void {
    const q = this.route?.snapshot.queryParamMap;
    this.accountId = positiveId(q?.get('accountId'));
    this.accountText = this.accountId ? String(this.accountId) : '';
    this.status = STATUSES.includes(q?.get('status') ?? '') ? (q?.get('status') ?? '') : '';
    this.load();
    if (this.activity) {
      const sub = this.activity.changes('policies').subscribe(() => this.load(true));
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  apply(): void {
    const t = this.accountText.trim();
    const id = t ? positiveId(t) : null;
    if (t && id === null) {
      this.filterProblem.set('The account id is a positive whole number.');
      return;
    }
    this.filterProblem.set(null);
    this.accountId = id;
    this.page.set(1);
    this.load();
  }

  go(p: number): void {
    this.page.set(p);
    this.load();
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
