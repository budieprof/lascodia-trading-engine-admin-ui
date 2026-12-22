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
import { positiveId, utc } from '../../model/pi-logic';
import { DECISION_STATUS_TONE, DISPOSITION_TEXT, decisionLiveState } from '../../model/pi-observe';
import { PiActivityService } from '../../services/pi-activity.service';
import { PiObserveApiService } from '../../services/pi-observe-api.service';
import {
  DECISION_DISPOSITIONS,
  DECISION_STATUSES,
  type PortfolioDecision,
} from '../../types/pi-observe.types';

const PAGE = 20;

/**
 * PI-5 decisions (FR-P18): every decision the portfolio registered from a completed comparison — keep, defer or shadow —
 * with its status and horizon; the score is on the decision itself. Observe only: nothing is applied to an account.
 */
@Component({
  selector: 'app-pi-decisions',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, RouterLink, PanelStateComponent, RefreshButtonComponent],
  styleUrls: ['../../../research-studio/styles/rs-ops.scss', '../../styles/pi.scss'],
  template: `
    <div class="panel__head">
      <h2>Decisions</h2>
      <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
    </div>
    <p class="small muted" role="note">
      Each decision is registered before its outcome is known, shadowed from a frozen start and
      scored at its horizon. Observing changes nothing; a decision reaches a live account only when
      PI-6 applies it — the <strong>Live account</strong> column says whether and when.
    </p>
    <form class="filters" (ngSubmit)="apply()" aria-label="Filter decisions">
      <label>
        Account id
        <input
          class="input"
          name="acct"
          inputmode="numeric"
          [(ngModel)]="accountText"
          data-testid="pi-dec-account"
        />
      </label>
      <label>
        Disposition
        <select
          class="input"
          name="disp"
          [(ngModel)]="disposition"
          data-testid="pi-dec-disposition"
        >
          <option value="">Any</option>
          @for (d of dispositions; track d) {
            <option [value]="d">{{ d }}</option>
          }
        </select>
      </label>
      <label>
        Status
        <select class="input" name="status" [(ngModel)]="status" data-testid="pi-dec-status">
          <option value="">Any</option>
          @for (s of statuses; track s) {
            <option [value]="s">{{ s }}</option>
          }
        </select>
      </label>
      <label>
        Proposed change
        <select class="input" name="proposed" [(ngModel)]="proposed" data-testid="pi-dec-proposed">
          <option value="">Either</option>
          <option value="true">A change was proposed</option>
          <option value="false">No change proposed</option>
        </select>
      </label>
      <button type="submit" class="btn btn-sm">Apply</button>
      @if (problem()) {
        <span class="small bad" role="alert">{{ problem() }}</span>
      }
    </form>
    @if (state().status === 'unavailable') {
      <p class="unavailable" role="status" data-testid="pi-dec-unavailable">
        <strong>Not available yet.</strong> This engine does not serve Portfolio Intelligence
        decisions (PI-5) yet.
      </p>
    } @else {
      <app-rs-panel-state
        [state]="panel()"
        (retry)="load()"
        emptyText="No decision registered yet."
      />
    }
    @if (rows().length) {
      <div class="tbl-wrap" tabindex="0" role="region" aria-label="Decisions">
        <table class="tbl" data-testid="pi-dec-table">
          <caption class="sr-only">
            Decisions, newest first · times in UTC
          </caption>
          <thead>
            <tr>
              <th scope="col">Decision</th>
              <th scope="col">Disposition</th>
              <th scope="col">Status</th>
              <th scope="col">Live account</th>
              <th scope="col">Horizon</th>
              <th scope="col">Recorded</th>
            </tr>
          </thead>
          <tbody>
            @for (d of rows(); track d.id) {
              <tr [attr.data-testid]="'pi-dec-row-' + d.id">
                <td>
                  <a [routerLink]="['/portfolio-intelligence/decisions', d.id]">#{{ d.id }}</a>
                  <div class="small">
                    account
                    <a [routerLink]="['/portfolio-intelligence/accounts', d.tradingAccountId]"
                      >#{{ d.tradingAccountId }}</a
                    >
                    · comparison
                    <a [routerLink]="['/portfolio-intelligence/comparisons', d.comparisonId]"
                      >#{{ d.comparisonId }}</a
                    >
                  </div>
                </td>
                <td class="small">
                  {{ dispositionText[d.disposition] ?? d.disposition }}
                  @if (d.proposedChange) {
                    <div class="muted">a change was proposed</div>
                  }
                </td>
                <td>
                  <span class="pill" [class]="'pill tone-' + (statusTone[d.status] ?? 'muted')">{{
                    d.status
                  }}</span>
                  @if (d.quantityViolations > 0) {
                    <div class="small bad">{{ d.quantityViolations }} quantity violation(s)</div>
                  }
                </td>
                @let lv = liveState(d);
                <td [attr.data-testid]="'pi-dec-live-' + d.id" [class.live-cell]="lv.live">
                  @if (lv.live) {
                    <strong class="tone-bad">{{ lv.label }}</strong>
                    <div class="small">at {{ lv.at }}</div>
                  } @else {
                    <span class="small muted">{{ lv.label }}</span>
                    @if (lv.at) {
                      <div class="small muted">{{ lv.at }}</div>
                    }
                  }
                </td>
                <td class="small">
                  {{ d.horizonTradingDays }} trading days → {{ utc(d.horizonEndUtc) }}
                </td>
                <td>{{ utc(d.recordedAtUtc) }}</td>
              </tr>
            }
          </tbody>
        </table>
      </div>
      <div class="pager">
        <button type="button" class="btn btn-sm" [disabled]="page() <= 1" (click)="go(page() - 1)">
          Previous
        </button>
        <span class="small">Page {{ page() }} of {{ pages() }} · {{ total() }} decision(s)</span>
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
export class PiDecisionsPageComponent implements OnInit {
  private readonly api = inject(PiObserveApiService);
  private readonly route = inject(ActivatedRoute, { optional: true });
  private readonly activity = inject(PiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly dispositions = DECISION_DISPOSITIONS;
  readonly statuses = DECISION_STATUSES;
  readonly dispositionText = DISPOSITION_TEXT;
  readonly statusTone = DECISION_STATUS_TONE;
  readonly utc = utc;
  readonly liveState = decisionLiveState;
  accountText = '';
  disposition = '';
  status = '';
  proposed = '';
  readonly problem = signal<string | null>(null);
  readonly page = signal(1);
  readonly loading = signal(false);
  readonly state = signal<PiState<PagedData<PortfolioDecision>>>(LOADING);
  readonly panel = computed(() => asPanel(this.state()));
  readonly rows = computed(() =>
    this.state().status === 'ready' ? (this.state().data?.data ?? []) : [],
  );
  readonly total = computed(() =>
    this.state().status === 'ready' ? (this.state().data?.pager?.totalItemCount ?? 0) : 0,
  );
  readonly pages = computed(() => Math.max(1, Math.ceil(this.total() / PAGE)));

  ngOnInit(): void {
    const a = positiveId(this.route?.snapshot.queryParamMap.get('accountId'));
    if (a) this.accountText = String(a);
    this.load();
    if (this.activity) {
      const sub = this.activity.changes('decisions').subscribe(() => this.load(true));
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
    const t = this.accountText.trim();
    const accountId = positiveId(t);
    if (t && accountId === null) {
      this.problem.set('The account id is a positive whole number.');
      return;
    }
    this.problem.set(null);
    this.loading.set(true);
    if (!quiet || this.state().status !== 'ready') this.state.set(LOADING);
    this.api
      .decisions({
        accountId,
        disposition: this.disposition || null,
        status: this.status || null,
        proposed: this.proposed === '' ? null : this.proposed === 'true',
        currentPage: this.page(),
        itemCountPerPage: PAGE,
      })
      .subscribe({
        next: (r) => {
          this.loading.set(false);
          this.state.set(
            piEnvelope(r, 'The engine refused the decisions.', (d) => !d?.data?.length),
          );
        },
        error: (e) => {
          this.loading.set(false);
          this.state.set(piFailure(e, 'Could not load the decisions.'));
        },
      });
  }
}
