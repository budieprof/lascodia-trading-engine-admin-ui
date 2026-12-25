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
  type RkKpi,
} from '@shared/components/research-kit';
import { LOADING } from '@features/research-studio/model/panel-state';

import { PiAccountPickerComponent } from '../../components/pi-account-picker/pi-account-picker.component';
import { PiStateComponent } from '../../components/pi-state/pi-state.component';
import { piEnvelope, piFailure, type PiState } from '../../model/pi-availability';
import { applicationRefusal } from '../../model/pi-govern';
import {
  applicationKindText,
  applicationState,
  failureKindText,
  withUnavailableText,
} from '../../model/pi-govern-view';
import { positiveId, utc } from '../../model/pi-logic';
import { piAccountRoute, piRoute } from '../../model/pi-routes';
import { filteredCaption, totalIn, totalOf } from '../../model/pi-totals';
import { queryId, queryPage, queryText, writeQuery } from '../../model/pi-url';
import { PiActivityService } from '../../services/pi-activity.service';
import { PiGovernApiService } from '../../services/pi-observe-api.service';
import { PiProposalRefusalsComponent } from '../../components/pi-proposal-refusals/pi-proposal-refusals.component';
import {
  APPLICATION_STATUSES,
  FAILURE_KINDS,
  type PortfolioApplication,
} from '../../types/pi-govern.types';
import type { PortfolioListPage } from '../../types/pi.types';

const PAGE = 20;

/**
 * PI-6 applications (FR-P21): every governed change of a LIVE account's allocation — an application of a decision's change,
 * or a revert — with its status, failure kind and claim beside the capacity it was computed against (its unit named).
 * Filters (account, decision, status, kind, failure kind — one or a comma list) live in the URL; the KPIs are the engine's
 * totals over the whole filtered list (contract §9/§15). PI-6 changes allocations, never orders.
 */
@Component({
  selector: 'app-pi-applications',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    PiAccountPickerComponent,
    PiStateComponent,
    RefreshButtonComponent,
    PiProposalRefusalsComponent,
    RkChipComponent,
    RkPageShellComponent,
    RkSectionComponent,
  ],
  styleUrls: ['../../../research-studio/styles/rs-ops.scss', '../../styles/pi.scss'],
  styles: [
    `
      .claim {
        white-space: nowrap;
        font-variant-numeric: tabular-nums;
      }
      .times {
        display: grid;
        grid-template-columns: max-content minmax(0, 1fr);
        gap: 0 6px;
        font-size: 11.5px;
        white-space: nowrap;
      }
      .times dt {
        color: var(--text-secondary);
      }
      .times dd {
        margin: 0;
      }
      .reason {
        max-width: 34ch;
        overflow-wrap: anywhere;
      }
      .problem {
        font-size: 12px;
        color: var(--rk-tone-bad, var(--loss));
      }
    `,
  ],
  template: `
    <rk-page-shell
      title="Applications"
      eyebrow="Portfolio Intelligence · Govern · live accounts"
      [kpis]="kpis()"
      kpiLabel="Applications in the filtered list"
      [asOf]="readAt()"
      [source]="'engine applications list · ' + (total() ?? 0) + ' in all'"
      testId="pi-apps-page"
    >
      <p rkLede class="small" role="note" data-testid="pi-apps-live">
        <span class="live-chip">Live accounts</span> — every change Portfolio Intelligence proposed,
        applied, refused or reverted. An applied change rewrites the account's allocation
        multipliers (never above 1.0) through the allocation service; it never places or closes an
        order, and open positions keep their exits and stops.
      </p>
      <app-refresh-button rkActions [refreshing]="loading()" (refresh)="load()" />

      <div class="pi-stack">
        <rk-section
          title="Change history"
          [count]="total()"
          countNoun="applications"
          hint="Newest first. Filters are kept in the address bar, so Back keeps them and a link shares them."
          [flush]="rows().length > 0"
          testId="pi-apps-history"
        >
          <form rkToolbar class="pi-toolbar" (ngSubmit)="apply()" aria-label="Filter applications">
            <app-pi-account-picker
              [value]="accountId()"
              (valueChange)="accountId.set($event); accountProblem.set(null)"
              (invalidText)="accountProblem.set($event)"
              testId="pi-apps-account"
            />
            <label>
              Decision id
              <input
                class="input"
                name="dec"
                inputmode="numeric"
                autocomplete="off"
                [(ngModel)]="decisionText"
                data-testid="pi-apps-decision"
              />
            </label>
            <label>
              Status
              <select class="input" name="status" [(ngModel)]="status" data-testid="pi-apps-status">
                <option value="">Any status</option>
                @for (st of statuses; track st) {
                  <option [value]="st">{{ st }}</option>
                }
              </select>
            </label>
            <label>
              Kind
              <select class="input" name="kind" [(ngModel)]="kind" data-testid="pi-apps-kind">
                <option value="">Apply or revert</option>
                <option value="Apply">Apply (a decision's change)</option>
                <option value="Revert">Revert</option>
              </select>
            </label>
            <label>
              Failure kind
              <select
                class="input"
                name="failureKind"
                [(ngModel)]="failureKind"
                data-testid="pi-apps-failure-kind"
              >
                <option value="">Any failure kind</option>
                @if (failureKind && !failureKinds.includes(failureKind)) {
                  <option [value]="failureKind">{{ failureListText(failureKind) }}</option>
                }
                @for (fk of failureKinds; track fk) {
                  <option [value]="fk">{{ failureText(fk) }}</option>
                }
              </select>
            </label>
            <button type="submit" class="btn btn-sm" data-testid="pi-apps-filter">Filter</button>
            @if (problem()) {
              <span class="problem" role="alert" data-testid="pi-apps-problem">{{
                problem()
              }}</span>
            }
          </form>

          <app-pi-state
            [state]="na(state())"
            shape="table"
            unavailableTestId="pi-apps-unavailable"
            emptyText="No application matches: an application is created only when a decision with P3 authority proposes a change."
            (retry)="load()"
          />
          @if (rows().length) {
            <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Applications table">
              <table class="rk-table" data-testid="pi-apps-table">
                <caption class="sr-only"> Applications, newest first · times in UTC </caption>
                <thead>
                  <tr>
                    <th scope="col">Application</th>
                    <th scope="col">Kind</th>
                    <th scope="col">Account</th>
                    <th scope="col">Decision</th>
                    <th scope="col">Status</th>
                    <th scope="col" class="num">Claim before → after (of capacity)</th>
                    <th scope="col" class="num">Attempts</th>
                    <th scope="col">Times (UTC)</th>
                    <th scope="col">Failure · refusal (engine's words)</th>
                  </tr>
                </thead>
                <tbody>
                  @for (a of rows(); track a.id) {
                    <tr [attr.data-testid]="'pi-apps-row-' + a.id">
                      <th scope="row">
                        <a [routerLink]="app(a.id)">#{{ a.id }}</a>
                      </th>
                      <td>
                        @if (a.kind === 'Revert' && a.revertsApplicationId) {
                          <a [routerLink]="app(a.revertsApplicationId)">{{ kindText(a) }}</a>
                        } @else {
                          <rk-chip kind="fact" [label]="kindText(a)" size="sm" />
                        }
                        @if (a.revertedByApplicationId) {
                          <div class="small muted">
                            reverted by
                            <a [routerLink]="app(a.revertedByApplicationId)"
                              >#{{ a.revertedByApplicationId }}</a
                            >
                          </div>
                        }
                      </td>
                      <td>
                        <a [routerLink]="allocation(a.tradingAccountId)"
                          >#{{ a.tradingAccountId }}</a
                        >
                        <div class="small muted">allocation</div>
                      </td>
                      <td>
                        @if (a.decisionId) {
                          <a [routerLink]="decision(a.decisionId)">#{{ a.decisionId }}</a>
                        } @else {
                          <span class="muted">{{ a.trigger || 'none' }}</span>
                        }
                      </td>
                      <td>
                        <rk-chip [state]="statusState(a.status)" size="sm" />
                        @if (a.status === 'Applied') {
                          <div class="small" [attr.data-testid]="'pi-apps-live-' + a.id">
                            <span class="live-chip">In effect on the live account</span>
                          </div>
                        }
                      </td>
                      <td class="num" [attr.data-testid]="'pi-apps-claim-' + a.id">
                        <span class="claim"
                          >{{ a.claimBefore.toFixed(4) }} → {{ a.claimAfter.toFixed(4) }}</span
                        >
                        <div class="small muted">
                          {{
                            a.capacity === null || a.capacity === undefined
                              ? 'capacity not sent'
                              : 'of ' + a.capacity.toFixed(4)
                          }}
                          {{ unitText(a) }}
                        </div>
                        @if (a.increasesExposure) {
                          <div><rk-chip tone="warn" label="increases exposure" size="sm" /></div>
                        }
                      </td>
                      <td class="num">{{ a.attempts }}</td>
                      <td>
                        <dl class="times">
                          <dt>proposed</dt>
                          <dd>{{ utc(a.proposedAtUtc) }}</dd>
                          @if (a.status === 'Proposed') {
                            <dt>expires</dt>
                            <dd>{{ utc(a.expiresAtUtc) }}</dd>
                          }
                          @if (a.appliedAtUtc) {
                            <dt>applied</dt>
                            <dd>{{ utc(a.appliedAtUtc) }}</dd>
                          }
                          @if (a.revokedAtUtc) {
                            <dt>revoked</dt>
                            <dd
                              >{{ utc(a.revokedAtUtc)
                              }}{{ a.revokedBy ? ' by ' + a.revokedBy : '' }}</dd
                            >
                          }
                        </dl>
                      </td>
                      <td class="small reason" [attr.data-testid]="'pi-apps-refusal-' + a.id">
                        {{
                          failureText(a.failureKind) === 'none' ? '—' : failureText(a.failureKind)
                        }}
                        @if (refusal(a); as rf) {
                          <div [class.bad]="a.status === 'Refused'">{{ rf.text }}</div>
                        }
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
            <div class="pager" style="padding: 6px 14px">
              <button
                type="button"
                class="btn btn-sm"
                [disabled]="page() <= 1"
                (click)="go(page() - 1)"
              >
                Previous
              </button>
              <span class="small" data-testid="pi-apps-pager">
                {{ from() }}–{{ to() }} of {{ total() }} applications · page {{ page() }} of
                {{ pages() }}
              </span>
              <button
                type="button"
                class="btn btn-sm"
                [disabled]="page() >= pages()"
                (click)="go(page() + 1)"
              >
                Next
              </button>
            </div>
            <p class="small muted" style="margin: 0 14px 10px">
              The claim is the share of the account's capacity the allocation uses (Σ baseline
              weight × multiplier); the capacity beside it is Σ baseline weights of the members the
              target was computed against, in the same unit.
            </p>
          }
        </rk-section>

        <!-- Propose-time refusals (no application row): they follow the account / decision filters above. -->
        <app-pi-proposal-refusals
          [accountId]="filterAccount()"
          [decisionId]="filterDecision()"
          [refreshKey]="refreshKey()"
        />
      </div>
    </rk-page-shell>
  `,
})
export class PiApplicationsPageComponent implements OnInit {
  private readonly api = inject(PiGovernApiService);
  private readonly route = inject(ActivatedRoute, { optional: true });
  private readonly router = inject(Router, { optional: true });
  private readonly activity = inject(PiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly statuses = APPLICATION_STATUSES;
  readonly utc = utc;
  readonly refusal = applicationRefusal;
  readonly statusState = applicationState;
  readonly kindText = applicationKindText;
  readonly failureText = failureKindText;
  readonly failureKinds = FAILURE_KINDS as readonly string[];
  /** "Stale evidence, Capacity exceeded" — a comma list from the URL. */
  failureListText(v: string): string {
    return v
      .split(',')
      .map((k) => failureKindText(k))
      .join(', ');
  }
  /** The claim's unit ("weight"), as the engine names it. */
  unitText(a: PortfolioApplication): string {
    return a.claimUnit ? `(${a.claimUnit})` : '';
  }
  readonly na = withUnavailableText;
  readonly app = (id: number) => piRoute.application(id) ?? [];
  readonly decision = (id: number) => piRoute.decision(id) ?? [];
  readonly allocation = (id: number) => piAccountRoute(id, 'allocation') ?? [];
  /** The account filter (the picker's value). */
  readonly accountId = signal<number | null>(null);
  readonly accountProblem = signal<string | null>(null);
  decisionText = '';
  status = '';
  kind = '';
  /** One failure kind or a comma list ('' = any). */
  failureKind = '';
  readonly problem = signal<string | null>(null);
  readonly page = signal(1);
  /** The filters as applied (the propose-time refusals follow them). */
  readonly filterAccount = signal<number | null>(null);
  readonly filterDecision = signal<number | null>(null);
  /** Bumped by a page refresh: the refusals section re-reads with the page. */
  readonly refreshKey = signal(0);
  readonly loading = signal(false);
  readonly readAt = signal<string | null | undefined>(undefined);
  readonly state = signal<PiState<PortfolioListPage<PortfolioApplication>>>(LOADING);
  readonly rows = computed(() =>
    this.state().status === 'ready' ? (this.state().data?.data ?? []) : [],
  );
  readonly total = computed<number | null>(() =>
    this.state().status === 'ready'
      ? (totalOf(this.state().data?.totals) ??
        this.state().data?.pager?.totalItemCount ??
        this.rows().length)
      : null,
  );
  readonly pages = computed(() => Math.max(1, Math.ceil((this.total() ?? 0) / PAGE)));
  readonly from = computed(() => (this.rows().length ? (this.page() - 1) * PAGE + 1 : 0));
  readonly to = computed(() => (this.page() - 1) * PAGE + this.rows().length);

  /**
   * The engine's totals over the whole filtered list (`totals.byStatus`, `flags.increasesExposure`, contract §9) — never
   * counted over the page shown; without totals (an older engine) a figure reads "—".
   */
  readonly kpis = computed<RkKpi[]>(() => {
    const st = this.state();
    if (st.status !== 'ready') return [];
    const t = st.data?.totals;
    const of = filteredCaption(t);
    const applied = totalIn(t, 'byStatus', 'Applied');
    return [
      {
        label: 'In effect now',
        value: num(applied),
        unit: 'applications',
        caption: `applied to a live account, ${of}`,
        tone: applied ? 'bad' : undefined,
        testId: 'pi-apps-kpi-live',
      },
      {
        label: 'Proposed',
        value: num(totalIn(t, 'byStatus', 'Proposed')),
        unit: 'applications',
        caption: of,
        testId: 'pi-apps-kpi-proposed',
      },
      {
        label: 'Refused',
        value: num(totalIn(t, 'byStatus', 'Refused')),
        unit: 'applications',
        caption: `nothing was changed, ${of}`,
        testId: 'pi-apps-kpi-refused',
      },
      {
        label: 'Revoked / reverted',
        value: num(totalIn(t, 'byStatus', 'Revoked', 'Reverted')),
        unit: 'applications',
        caption: `backed out, ${of}`,
        testId: 'pi-apps-kpi-backed-out',
      },
      {
        label: 'Increase exposure',
        value: num(totalIn(t, 'flags', 'increasesExposure')),
        unit: 'applications',
        caption: of,
        testId: 'pi-apps-kpi-increases',
      },
    ];
  });

  ngOnInit(): void {
    if (this.route) {
      this.accountId.set(queryId(this.route, 'accountId'));
      const d = queryId(this.route, 'decisionId');
      if (d) this.decisionText = String(d);
      const st = queryText(this.route, 'status');
      if ((APPLICATION_STATUSES as readonly string[]).includes(st)) this.status = st;
      const k = queryText(this.route, 'kind');
      if (k === 'Apply' || k === 'Revert') this.kind = k;
      const fk = queryText(this.route, 'failureKind');
      // Only known kinds are kept (the engine refuses an unknown one with -11); a comma list stays as sent.
      if (fk && fk.split(',').every((x) => (FAILURE_KINDS as readonly string[]).includes(x)))
        this.failureKind = fk;
      this.page.set(queryPage(this.route));
    }
    this.load();
    if (this.activity) {
      const sub = this.activity.changes('applications').subscribe(() => this.load(true));
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  /** The filters into the address bar (best effort: a failure to write the URL never stops the read). */
  private syncUrl(values: Record<string, string | number | null>): void {
    if (!this.route || !this.router) return;
    try {
      writeQuery(this.router, this.route, values);
    } catch {
      /* the URL is only where the filters are kept */
    }
  }

  apply(): void {
    this.page.set(1);
    this.load();
  }

  go(p: number): void {
    this.page.set(p);
    this.load();
  }

  load(quiet = false): void {
    const dt = this.decisionText.trim();
    const decisionId = positiveId(dt);
    if (this.accountProblem() || (dt && decisionId === null)) {
      // A bad id is refused in words, never ignored (and nothing is sent).
      this.problem.set('Ids are positive whole numbers.');
      return;
    }
    this.problem.set(null);
    const accountId = this.accountId();
    this.filterAccount.set(accountId);
    this.filterDecision.set(decisionId);
    if (!quiet) this.refreshKey.update((k) => k + 1);
    this.syncUrl({
      accountId,
      decisionId,
      status: this.status,
      kind: this.kind,
      failureKind: this.failureKind,
      page: this.page(),
    });
    this.loading.set(true);
    if (!quiet || this.state().status !== 'ready') this.state.set(LOADING);
    this.api
      .applications({
        accountId,
        decisionId,
        status: this.status || null,
        kind: this.kind || null,
        failureKind: this.failureKind || null,
        currentPage: this.page(),
        itemCountPerPage: PAGE,
      })
      .subscribe({
        next: (r) => {
          this.loading.set(false);
          this.readAt.set(new Date().toISOString());
          this.state.set(
            piEnvelope(r, 'The engine refused the applications.', (x) => !x?.data?.length),
          );
        },
        error: (e) => {
          this.loading.set(false);
          this.state.set(piFailure(e, 'Could not load the applications.'));
        },
      });
  }
}
