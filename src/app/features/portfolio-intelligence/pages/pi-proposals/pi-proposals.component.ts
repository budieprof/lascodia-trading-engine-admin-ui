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

import { PiStateComponent } from '../../components/pi-state/pi-state.component';
import {
  HIDDEN_OR_MISSING,
  linkStateOf,
  piEnvelope,
  piFailure,
  type PiState,
} from '../../model/pi-availability';
import { PROPOSAL_STATUS_LABEL, blockingCount, proposalState } from '../../model/pi-investigate';
import { positiveId } from '../../model/pi-logic';
import { piAccountRoute, piRoute, riRoute } from '../../model/pi-routes';
import { filteredCaption, totalIn, totalOf } from '../../model/pi-totals';
import { queryPage, queryText, writeQuery } from '../../model/pi-url';
import { PiActivityService } from '../../services/pi-activity.service';
import { PiInvestigateApiService } from '../../services/pi-investigate-api.service';
import { PROPOSAL_STATUSES, type PortfolioProposalDto } from '../../types/pi-investigate.types';
import type { PortfolioListPage } from '../../types/pi.types';

const PAGE = 50;

/**
 * PI-4 proposals: the PortfolioAnalyst's selection of ONE alternative of a completed comparison, its verdict and
 * disposition from the decision rule, and the Critic's coverage (AwaitingCritique → Cleared / Held / Lapsed). A blocking
 * objection holds a proposal at Keep / Defer — the list shows how many hold it. NOTHING here is ever shown as applied:
 * the effective disposition is a recommendation recorded for the decision, never an action on an account. Filters and
 * the page live in the URL.
 */
@Component({
  selector: 'app-pi-proposals',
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
      .pi-toolbar .input[inputmode='numeric'] {
        width: 7.5rem;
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
      title="Proposals"
      eyebrow="Portfolio Intelligence · Investigate"
      lede="The PortfolioAnalyst's choice of one alternative per completed comparison, and the Critic's coverage of it. A proposal is a recommendation recorded for the decision — nothing in this list is applied to an account."
      [kpis]="kpis()"
      kpiLabel="Proposals by status"
      [asOf]="readAt()"
      source="engine proposals list"
      testId="pi-props-page"
    >
      <ng-container rkActions>
        <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
      </ng-container>

      <rk-section
        title="Proposals"
        [count]="total()"
        countNoun="proposals"
        hint="Newest first. Held = a blocking objection keeps the effective disposition at Keep / Defer."
        [flush]="rows().length > 0"
      >
        <form rkToolbar class="pi-toolbar" (ngSubmit)="apply()" aria-label="Filter proposals">
          <label>
            Commission id
            <input
              class="input"
              name="cm"
              inputmode="numeric"
              autocomplete="off"
              [(ngModel)]="commissionText"
              data-testid="pi-props-commission"
            />
          </label>
          <label>
            Comparison id
            <input
              class="input"
              name="cmp"
              inputmode="numeric"
              autocomplete="off"
              [(ngModel)]="comparisonText"
              data-testid="pi-props-comparison"
            />
          </label>
          <label>
            Investigation id
            <input
              class="input"
              name="inv"
              inputmode="numeric"
              autocomplete="off"
              [(ngModel)]="investigationText"
              data-testid="pi-props-investigation"
            />
          </label>
          <label>
            Status
            <select class="input" name="status" [(ngModel)]="status" data-testid="pi-props-status">
              <option value="">Any status</option>
              @for (s of statuses; track s) {
                <option [value]="s">{{ statusLabel[s] ?? s }}</option>
              }
            </select>
          </label>
          <button type="submit" class="btn btn-sm" data-testid="pi-props-filter">Filter</button>
        </form>
        @if (badFilter(); as b) {
          <p class="problem" role="alert" data-testid="pi-props-bad-filter">{{ b }}</p>
        }

        <app-pi-state
          [state]="state()"
          shape="table"
          unavailableTestId="pi-props-unavailable"
          emptyText="No proposal recorded. The PortfolioAnalyst proposes after a commissioned comparison completes."
          (retry)="load()"
        />

        @if (rows().length) {
          <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Proposals table">
            <table class="rk-table" data-testid="pi-props-table">
              <caption class="sr-only"> Proposals, newest first · times in UTC </caption>
              <thead>
                <tr>
                  <th scope="col">Proposal</th>
                  <th scope="col">Status</th>
                  <th scope="col">Verdict → disposition</th>
                  <th scope="col">Effective (not applied)</th>
                  <th scope="col" class="num">Blocking objections</th>
                  <th scope="col">Comparison</th>
                  <th scope="col">Commission · investigation</th>
                  <th scope="col">Account</th>
                  <th scope="col">Updated (UTC)</th>
                </tr>
              </thead>
              <tbody>
                @for (p of rows(); track p.id) {
                  <tr [attr.data-testid]="'pi-props-row-' + p.id">
                    <td>
                      <a [routerLink]="piRoute.proposal(p.id)"
                        >#{{ p.id }} {{ p.alternativeLabel }}</a
                      >
                    </td>
                    <td><rk-chip [state]="state_(p.status)" size="sm" /></td>
                    <td class="small">
                      <rk-chip [state]="verdict(p.computedVerdict)" size="sm" />
                      → {{ p.computedDisposition }}
                    </td>
                    <td>
                      <rk-chip tone="neutral" size="sm" [label]="p.effectiveDisposition" />
                    </td>
                    <td class="num" [attr.data-testid]="'pi-props-blocking-' + p.id">
                      @let b = blocking(p);
                      @if (b === null) {
                        <span class="muted">not reviewed</span>
                      } @else if (b > 0) {
                        <rk-chip tone="bad" kind="count" size="sm" [label]="b" />
                      } @else {
                        0
                      }
                    </td>
                    <td class="small">
                      <a [routerLink]="piRoute.comparison(p.comparisonId)"
                        >comparison #{{ p.comparisonId }}</a
                      >
                      <div class="muted">alternative #{{ p.alternativeId }}</div>
                    </td>
                    <td class="small">
                      <div [attr.data-testid]="'pi-props-commission-' + p.id">
                        @switch (link(p.commissionId, p.commissionLink)) {
                          @case ('linked') {
                            <a [routerLink]="piRoute.commission(p.commissionId)"
                              >commission #{{ p.commissionId }}</a
                            >
                          }
                          @case ('withheld') {
                            <span class="muted">commission: withheld (hidden from you)</span>
                          }
                          @case ('none') {
                            <span class="muted">commission: none</span>
                          }
                          @default {
                            <span class="muted">commission: {{ hidden }}</span>
                          }
                        }
                      </div>
                      <div [attr.data-testid]="'pi-props-investigation-' + p.id">
                        @switch (link(p.investigationId, p.investigationLink)) {
                          @case ('linked') {
                            <a [routerLink]="riRoute.investigation(p.investigationId)"
                              >investigation #{{ p.investigationId }}</a
                            >
                          }
                          @case ('withheld') {
                            <span class="muted">investigation: withheld (hidden from you)</span>
                          }
                          @case ('none') {
                            <span class="muted">investigation: none</span>
                          }
                          @default {
                            <span class="muted">investigation: {{ hidden }}</span>
                          }
                        }
                      </div>
                    </td>
                    <td class="small">
                      @if (accountRoute(p.tradingAccountId); as r) {
                        <a [routerLink]="r">Account #{{ p.tradingAccountId }}</a>
                      } @else {
                        <span class="muted">none</span>
                      }
                    </td>
                    <td class="small">{{ stamp(p.updatedAtUtc) }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
        <div rkFooter class="pager" data-testid="pi-props-pager">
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
export class PiProposalsPageComponent implements OnInit {
  private readonly api = inject(PiInvestigateApiService);
  private readonly route = inject(ActivatedRoute, { optional: true });
  private readonly router = inject(Router);
  private readonly activity = inject(PiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly statuses = PROPOSAL_STATUSES;
  readonly statusLabel = PROPOSAL_STATUS_LABEL;
  readonly state_ = proposalState;
  readonly blocking = blockingCount;
  readonly piRoute = piRoute;
  readonly riRoute = riRoute;
  readonly num = num;
  readonly link = linkStateOf;
  readonly hidden = HIDDEN_OR_MISSING;
  commissionText = '';
  comparisonText = '';
  investigationText = '';
  status = '';
  readonly badFilter = signal<string | null>(null);
  readonly page = signal(1);
  readonly loading = signal(false);
  readonly readAt = signal<string | null | undefined>(undefined);
  readonly state = signal<PiState<PortfolioListPage<PortfolioProposalDto>>>(LOADING);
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

  /** Per status: the engine's `totals.byStatus` over the whole filtered list (contract §12) — never the page shown. */
  readonly kpis = computed<RkKpi[]>(() => {
    if (this.state().status !== 'ready') return [];
    const t = this.state().data?.totals;
    const of = filteredCaption(t);
    const by = (s: string) => totalIn(t, 'byStatus', s);
    const held = by('Held');
    return [
      {
        label: 'Proposals',
        value: num(this.total()),
        unit: 'in all',
        caption: 'matching the filters',
        testId: 'pi-props-kpi-total',
      },
      {
        label: 'Held',
        value: num(held),
        caption: of,
        tone: held ? 'warn' : undefined,
        testId: 'pi-props-kpi-held',
      },
      {
        label: 'Awaiting critique',
        value: num(by('AwaitingCritique')),
        caption: of,
        testId: 'pi-props-kpi-awaiting',
      },
      {
        label: 'Cleared',
        value: num(by('Cleared')),
        caption: `${of} · a recommendation only`,
        testId: 'pi-props-kpi-cleared',
      },
      { label: 'Lapsed', value: num(by('Lapsed')), caption: of, testId: 'pi-props-kpi-lapsed' },
    ];
  });

  ngOnInit(): void {
    if (this.route) {
      this.commissionText = queryText(this.route, 'commissionId');
      this.comparisonText = queryText(this.route, 'comparisonId');
      this.investigationText = queryText(this.route, 'investigationId');
      this.status = queryText(this.route, 'status');
      this.page.set(queryPage(this.route));
      const bad = this.problem();
      if (bad) this.badFilter.set(bad);
    }
    this.load();
    if (this.activity) {
      const sub = this.activity.changes('proposals').subscribe(() => this.load(true));
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  accountRoute(id: number | null): (string | number)[] | null {
    return piAccountRoute(id);
  }

  verdict(v: string): RkState {
    return verdictState(v);
  }

  stamp(iso: string | null): string {
    return utcStamp(iso);
  }

  /** A filter box that holds something other than an id is refused visibly (never silently dropped). */
  private problem(): string | null {
    const boxes: [string, string][] = [
      [this.commissionText, 'commission'],
      [this.comparisonText, 'comparison'],
      [this.investigationText, 'investigation'],
    ];
    for (const [t, what] of boxes) {
      const v = t.trim();
      if (v && positiveId(v) === null) return `“${v}” is not a ${what} id.`;
    }
    return null;
  }

  apply(): void {
    const bad = this.problem();
    this.badFilter.set(bad);
    if (bad) return;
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
        commissionId: positiveId(this.commissionText.trim()),
        comparisonId: positiveId(this.comparisonText.trim()),
        investigationId: positiveId(this.investigationText.trim()),
        status: this.status,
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
      .proposals({
        commissionId: positiveId(this.commissionText.trim()),
        comparisonId: positiveId(this.comparisonText.trim()),
        investigationId: positiveId(this.investigationText.trim()),
        status: this.status || null,
        currentPage: this.page(),
        itemCountPerPage: PAGE,
      })
      .subscribe({
        next: (r) => {
          this.loading.set(false);
          this.readAt.set(new Date().toISOString());
          this.state.set(
            piEnvelope(r, 'The engine refused the proposals.', (d) => !d?.data?.length),
          );
        },
        error: (e) => {
          this.loading.set(false);
          this.state.set(piFailure(e, 'Could not load the proposals.'));
        },
      });
  }
}
