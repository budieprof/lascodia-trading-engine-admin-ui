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
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import { PanelStateComponent } from '@features/research-studio/components/panel-state/panel-state.component';
import { LOADING } from '@features/research-studio/model/panel-state';

import { asPanel, piEnvelope, piFailure, type PiState } from '../../model/pi-availability';
import { APPLICATION_STATUS_TONE, applicationRefusal } from '../../model/pi-govern';
import { positiveId, utc } from '../../model/pi-logic';
import { PiActivityService } from '../../services/pi-activity.service';
import { PiGovernApiService } from '../../services/pi-observe-api.service';
import { PiProposalRefusalsComponent } from '../../components/pi-proposal-refusals/pi-proposal-refusals.component';
import { APPLICATION_STATUSES, type PortfolioApplication } from '../../types/pi-govern.types';

const PAGE = 20;

/**
 * PI-6 applications (FR-P21): every governed change of a LIVE account's allocation — an application of a decision's change,
 * or a revert — with its status, failure kind and claim. PI-6 changes allocations, never orders.
 */
@Component({
  selector: 'app-pi-applications',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    PanelStateComponent,
    RefreshButtonComponent,
    PiProposalRefusalsComponent,
  ],
  styleUrls: ['../../../research-studio/styles/rs-ops.scss', '../../styles/pi.scss'],
  template: `
    <div class="panel__head">
      <h2>Applications</h2>
      <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
    </div>
    <p class="notice notice--warn" role="note" data-testid="pi-apps-live">
      <span
        ><strong>Live accounts:</strong> an applied change rewrites the account's allocation
        multipliers (never above 1.0) through the allocation service. It never places or closes an
        order; open positions keep their exits and stops.</span
      >
    </p>
    <form class="filters" (ngSubmit)="apply()" aria-label="Filter applications">
      <label>
        Account id
        <input
          class="input"
          name="acct"
          inputmode="numeric"
          [(ngModel)]="accountText"
          data-testid="pi-apps-account"
        />
      </label>
      <label>
        Decision id
        <input
          class="input"
          name="dec"
          inputmode="numeric"
          [(ngModel)]="decisionText"
          data-testid="pi-apps-decision"
        />
      </label>
      <label>
        Status
        <select class="input" name="status" [(ngModel)]="status" data-testid="pi-apps-status">
          <option value="">Any</option>
          @for (s of statuses; track s) {
            <option [value]="s">{{ s }}</option>
          }
        </select>
      </label>
      <label>
        Kind
        <select class="input" name="kind" [(ngModel)]="kind" data-testid="pi-apps-kind">
          <option value="">Any</option>
          <option value="Apply">Apply</option>
          <option value="Revert">Revert</option>
        </select>
      </label>
      <button type="submit" class="btn btn-sm">Apply</button>
      @if (problem()) {
        <span class="small bad" role="alert">{{ problem() }}</span>
      }
    </form>
    @if (state().status === 'unavailable') {
      <p class="unavailable" role="status" data-testid="pi-apps-unavailable">
        <strong>Not available yet.</strong> This engine does not serve Portfolio Intelligence
        governed application (PI-6) yet.
      </p>
    } @else {
      <app-rs-panel-state [state]="panel()" (retry)="load()" emptyText="No application yet." />
    }
    @if (rows().length) {
      <div class="tbl-wrap" tabindex="0" role="region" aria-label="Applications">
        <table class="tbl" data-testid="pi-apps-table">
          <caption class="sr-only">
            Applications, newest first · times in UTC
          </caption>
          <thead>
            <tr>
              <th scope="col">Application</th>
              <th scope="col">Status</th>
              <th scope="col">Failure · refusal (engine's words)</th>
              <th scope="col">Claim before → after</th>
              <th scope="col">Attempts</th>
              <th scope="col">Proposed</th>
            </tr>
          </thead>
          <tbody>
            @for (a of rows(); track a.id) {
              <tr [attr.data-testid]="'pi-apps-row-' + a.id">
                <td>
                  <a [routerLink]="['/portfolio-intelligence/applications', a.id]"
                    >#{{ a.id }} {{ a.kind }}</a
                  >
                  <div class="small">
                    account
                    <a
                      [routerLink]="[
                        '/portfolio-intelligence/accounts',
                        a.tradingAccountId,
                        'allocation',
                      ]"
                      >#{{ a.tradingAccountId }}</a
                    >
                    @if (a.decisionId) {
                      · decision
                      <a [routerLink]="['/portfolio-intelligence/decisions', a.decisionId]"
                        >#{{ a.decisionId }}</a
                      >
                    }
                  </div>
                </td>
                <td>
                  <span class="pill" [class]="'pill tone-' + (tone[a.status] ?? 'muted')">{{
                    a.status
                  }}</span>
                  @if (a.status === 'Applied') {
                    <div class="small tone-bad" [attr.data-testid]="'pi-apps-live-' + a.id">
                      <strong>In effect on the live account</strong>
                    </div>
                  }
                </td>
                <td class="small" [attr.data-testid]="'pi-apps-refusal-' + a.id">
                  {{ a.failureKind === 'None' ? '—' : a.failureKind }}
                  @if (refusal(a); as rf) {
                    <div [class.bad]="a.status === 'Refused'">
                      {{ rf.text }}
                    </div>
                  }
                </td>
                <td>
                  {{ a.claimBefore.toFixed(4) }} → {{ a.claimAfter.toFixed(4)
                  }}{{ a.increasesExposure ? ' (increase)' : '' }}
                </td>
                <td>{{ a.attempts }}</td>
                <td>{{ utc(a.proposedAtUtc) }}</td>
              </tr>
            }
          </tbody>
        </table>
      </div>
      <div class="pager">
        <button type="button" class="btn btn-sm" [disabled]="page() <= 1" (click)="go(page() - 1)">
          Previous
        </button>
        <span class="small">Page {{ page() }} of {{ pages() }} · {{ total() }} application(s)</span>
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

    <!-- Propose-time refusals (no application row): they follow the account / decision filters above. -->
    <app-pi-proposal-refusals [accountId]="filterAccount()" [decisionId]="filterDecision()" />
  `,
})
export class PiApplicationsPageComponent implements OnInit {
  private readonly api = inject(PiGovernApiService);
  private readonly route = inject(ActivatedRoute, { optional: true });
  private readonly activity = inject(PiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly statuses = APPLICATION_STATUSES;
  readonly tone = APPLICATION_STATUS_TONE;
  readonly utc = utc;
  readonly refusal = applicationRefusal;
  accountText = '';
  decisionText = '';
  status = '';
  kind = '';
  readonly problem = signal<string | null>(null);
  readonly page = signal(1);
  /** The filters as applied (the propose-time refusals follow them). */
  readonly filterAccount = signal<number | null>(null);
  readonly filterDecision = signal<number | null>(null);
  readonly loading = signal(false);
  readonly state = signal<PiState<PagedData<PortfolioApplication>>>(LOADING);
  readonly panel = computed(() => asPanel(this.state()));
  readonly rows = computed(() =>
    this.state().status === 'ready' ? (this.state().data?.data ?? []) : [],
  );
  readonly total = computed(() =>
    this.state().status === 'ready' ? (this.state().data?.pager?.totalItemCount ?? 0) : 0,
  );
  readonly pages = computed(() => Math.max(1, Math.ceil(this.total() / PAGE)));

  ngOnInit(): void {
    const q = this.route?.snapshot.queryParamMap;
    const a = positiveId(q?.get('accountId'));
    if (a) this.accountText = String(a);
    const d = positiveId(q?.get('decisionId'));
    if (d) this.decisionText = String(d);
    this.load();
    if (this.activity) {
      const sub = this.activity.changes('applications').subscribe(() => this.load(true));
      this.destroyRef.onDestroy(() => sub.unsubscribe());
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
    const at = this.accountText.trim();
    const dt = this.decisionText.trim();
    const accountId = positiveId(at);
    const decisionId = positiveId(dt);
    if ((at && accountId === null) || (dt && decisionId === null)) {
      this.problem.set('Ids are positive whole numbers.');
      return;
    }
    this.problem.set(null);
    this.filterAccount.set(accountId);
    this.filterDecision.set(decisionId);
    this.loading.set(true);
    if (!quiet || this.state().status !== 'ready') this.state.set(LOADING);
    this.api
      .applications({
        accountId,
        decisionId,
        status: this.status || null,
        kind: this.kind || null,
        currentPage: this.page(),
        itemCountPerPage: PAGE,
      })
      .subscribe({
        next: (r) => {
          this.loading.set(false);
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
